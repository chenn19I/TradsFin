import { classifyPoolType } from "@/core/models";
import { RWA_MINTS, SOL_MINT, USDC_MINT, USDT_MINT } from "@/core/config";
import { isValidSolanaAddress } from "@/core/solana-parser";
import type {
  HolderDistribution,
  OhlcvCandle,
  PoolSnapshot,
  PoolTrade,
  RawTokenSnapshot,
} from "@/core/types";
import { sharedCache, TTL_MS } from "./cache";
import {
  cgAuthenticatedLimiter,
  cgPublicFallbackLimiter,
} from "./rate-limiter";
import {
  MultiTokensResponseSchema,
  PoolOhlcvResponseSchema,
  PoolTradesResponseSchema,
  SimpleTokenPriceResponseSchema,
  TokenInfoResponseSchema,
  TokenPoolsResponseSchema,
  TrendingPoolsResponseSchema,
} from "./schemas";

export type ApiSourceMode = "pro" | "demo" | "public-fallback";

const MAJOR_QUOTES = new Set<string>([USDC_MINT, USDT_MINT, SOL_MINT]);

export function sanitizeImageUrl(
  url: string | null | undefined
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith("https://")) return null;
  if (trimmed.includes("missing.png")) return null;
  return trimmed;
}

export function getCoinGeckoSourceStatus(): {
  tier: ApiSourceMode;
  hasApiKey: boolean;
} {
  const key = process.env.COINGECKO_API_KEY?.trim() || "";
  if (!key) {
    return { tier: "public-fallback", hasApiKey: false };
  }
  const tier =
    (process.env.COINGECKO_API_TIER || "pro").toLowerCase() === "demo"
      ? "demo"
      : "pro";
  return { tier, hasApiKey: true };
}

function buildApiRequest(onchainPath: string): {
  url: string;
  headers: Record<string, string>;
  tier: ApiSourceMode;
} {
  const key = process.env.COINGECKO_API_KEY?.trim() || "";
  const headers: Record<string, string> = { Accept: "application/json" };

  if (!key) {
    return {
      url: `https://api.geckoterminal.com/api/v2${onchainPath}`,
      headers,
      tier: "public-fallback",
    };
  }

  const tier =
    (process.env.COINGECKO_API_TIER || "pro").toLowerCase() === "demo"
      ? "demo"
      : "pro";
  const base =
    tier === "demo"
      ? "https://api.coingecko.com/api/v3/onchain"
      : "https://pro-api.coingecko.com/api/v3/onchain";

  headers[tier === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key"] = key;
  return { url: `${base}${onchainPath}`, headers, tier };
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonChecked(
  onchainPath: string,
  telemetry: { apiCalls: number }
): Promise<unknown> {
  const { url, headers, tier } = buildApiRequest(onchainPath);
  const limiter =
    tier === "public-fallback" ? cgPublicFallbackLimiter : cgAuthenticatedLimiter;

  return limiter.schedule(async () => {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      telemetry.apiCalls += 1;
      try {
        const res = await fetch(url, {
          headers,
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        });
        if (res.status === 429 || res.status >= 500) {
          await sleep(1200 * 2 ** attempt);
          continue;
        }
        if (res.status === 404) {
          return null;
        }
        if (!res.ok) {
          throw new Error(`CoinGecko API HTTP ${res.status}`);
        }
        return res.json();
      } catch (err) {
        lastErr = err;
        await sleep(1200 * 2 ** attempt);
      }
    }
    throw lastErr instanceof Error
      ? lastErr
      : new Error("CoinGecko API request failed after retries");
  });
}

function extractMint(relId: string | undefined): string {
  if (!relId) return "";
  return relId.startsWith("solana_") ? relId.slice("solana_".length) : relId;
}

export function parsePairSymbols(poolName: string): {
  baseSymbol: string;
  quoteSymbol: string;
} {
  const parts = poolName.split("/");
  const baseSymbol = parts[0]?.trim().split(" ")[0] || "TOKEN";
  const quoteSymbol = parts[1]?.trim().split(" ")[0] || "QUOTE";
  return { baseSymbol, quoteSymbol };
}

export interface BatchPriceEntry {
  priceUsd: number;
  priceChange24hPct: number | null;
  capturedAt: string;
}

export async function fetchBatchSolanaPrices(
  mints: string[],
  telemetry: { apiCalls: number },
  opts?: { ttlMs?: number; skipCache?: boolean }
): Promise<Record<string, BatchPriceEntry>> {
  const out: Record<string, BatchPriceEntry> = {};
  const uncached: string[] = [];
  const validMints = mints.filter((m) => isValidSolanaAddress(m));
  const ttlMs = opts?.ttlMs ?? TTL_MS.PRICE;

  for (const mint of validMints) {
    if (!opts?.skipCache) {
      const cached = sharedCache.get<BatchPriceEntry>(`cg:price2:${mint}`);
      if (cached) {
        out[mint] = cached;
        continue;
      }
    }
    uncached.push(mint);
  }

  for (let i = 0; i < uncached.length; i += 30) {
    const chunk = uncached.slice(i, i + 30);
    const raw = await fetchJsonChecked(
      `/simple/networks/solana/token_price/${chunk.join(",")}?include_24hr_price_change=true&include_24hr_vol=true`,
      telemetry
    );
    const parsed = SimpleTokenPriceResponseSchema.safeParse(raw);
    const capturedAt = new Date().toISOString();
    if (parsed.success) {
      const attrs = parsed.data.data.attributes;
      const prices = attrs.token_prices;
      const changes = attrs.h24_price_change_percentage ?? {};
      for (const [mint, str] of Object.entries(prices)) {
        const val = str ? Number(str) : NaN;
        if (Number.isFinite(val) && val > 0) {
          const chgRaw = changes[mint];
          const chg = chgRaw !== undefined && chgRaw !== null ? Number(chgRaw) : NaN;
          const item: BatchPriceEntry = {
            priceUsd: val,
            priceChange24hPct: Number.isFinite(chg) ? chg : null,
            capturedAt,
          };
          sharedCache.set(`cg:price2:${mint}`, item, ttlMs);
          out[mint] = item;
        }
      }
    }
  }

  return out;
}

export interface MultiTokenMetaItem {
  symbol: string;
  name: string;
  decimals: number;
  logoUrl: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  totalReserveUsd: number;
  volume24hUsd: number;
}

/**
 * Batch fetches live token metadata, official CoinGecko/GeckoTerminal logos,
 * reserve TVL, and 24h volume for up to 30 Solana mints per request.
 */
export async function fetchBatchMultiTokenMeta(
  mints: string[],
  telemetry: { apiCalls: number }
): Promise<Record<string, MultiTokenMetaItem>> {
  const out: Record<string, MultiTokenMetaItem> = {};
  const uncached: string[] = [];
  const validMints = mints.filter((m) => isValidSolanaAddress(m));

  for (const mint of validMints) {
    const cached = sharedCache.get<MultiTokenMetaItem>(`cg:multi:${mint}`);
    if (cached) {
      out[mint] = cached;
    } else {
      uncached.push(mint);
    }
  }

  for (let i = 0; i < uncached.length; i += 30) {
    const chunk = uncached.slice(i, i + 30);
    try {
      const raw = await fetchJsonChecked(
        `/networks/solana/tokens/multi/${chunk.join(",")}`,
        telemetry
      );
      const parsed = MultiTokensResponseSchema.safeParse(raw);
      if (parsed.success) {
        for (const item of parsed.data.data) {
          const a = item.attributes;
          const priceVal = a.price_usd ? Number(a.price_usd) : NaN;
          const fdvVal = a.fdv_usd ? Number(a.fdv_usd) : NaN;
          const resVal = a.total_reserve_in_usd ? Number(a.total_reserve_in_usd) : 0;
          const volVal = a.volume_usd?.h24 ? Number(a.volume_usd.h24) : 0;

          const meta: MultiTokenMetaItem = {
            symbol: a.symbol || a.address.slice(0, 6),
            name: a.name || a.symbol || a.address.slice(0, 6),
            decimals: a.decimals ?? 6,
            logoUrl: sanitizeImageUrl(a.image_url),
            priceUsd: Number.isFinite(priceVal) && priceVal > 0 ? priceVal : null,
            fdvUsd: Number.isFinite(fdvVal) && fdvVal > 0 ? fdvVal : null,
            totalReserveUsd: Number.isFinite(resVal) ? resVal : 0,
            volume24hUsd: Number.isFinite(volVal) ? volVal : 0,
          };
          sharedCache.set(`cg:multi:${a.address}`, meta, 5 * 60 * 1000);
          out[a.address] = meta;
        }
      }
    } catch {
      // Non-fatal: individual tokens still proceed via /info & /pools
    }
  }

  return out;
}

async function fetchTokenInfo(
  mint: string,
  telemetry: { apiCalls: number }
): Promise<{
  symbol: string;
  name: string;
  decimals: number;
  logoUrl: string | null;
  holderInfo: HolderDistribution | null;
} | null> {
  const cacheKey = `cg:info2:${mint}`;
  const cached = sharedCache.get<{
    symbol: string;
    name: string;
    decimals: number;
    logoUrl: string | null;
    holderInfo: HolderDistribution | null;
  }>(cacheKey);
  if (cached) return cached;

  const raw = await fetchJsonChecked(
    `/networks/solana/tokens/${mint}/info`,
    telemetry
  );
  const parsed = TokenInfoResponseSchema.safeParse(raw);
  if (!parsed.success) return null;

  const attrs = parsed.data.data.attributes;
  const dist = attrs.holders?.distribution_percentage;
  const parsePct = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const hpLower = String(attrs.is_honeypot ?? "").trim().toLowerCase();
  const isHoneypot =
    attrs.is_honeypot === true || hpLower === "yes" || hpLower === "true";

  const freezeLower = String(attrs.freeze_authority ?? "").trim().toLowerCase();
  const hasFreeze =
    Boolean(freezeLower) &&
    !["no", "none", "null", "false"].includes(freezeLower);

  const hasSecurityWarning = isHoneypot || hasFreeze;

  const logoUrl =
    sanitizeImageUrl(attrs.image?.large) ??
    sanitizeImageUrl(attrs.image_url) ??
    sanitizeImageUrl(attrs.image?.small) ??
    sanitizeImageUrl(attrs.image?.thumb);

  const result = {
    symbol: attrs.symbol || mint.slice(0, 6),
    name: attrs.name || attrs.symbol || mint.slice(0, 6),
    decimals: attrs.decimals ?? 6,
    logoUrl,
    holderInfo: {
      holderCount: attrs.holders?.count ?? null,
      top10Pct: parsePct(dist?.top_10),
      top11To20Pct: parsePct(dist?.["11_20"]),
      top21To30Pct: parsePct(dist?.["21_40"]),
      gtScore: attrs.gt_score ?? null,
      gtVerified: attrs.gt_verified ?? null,
      hasSecurityWarning,
      securityNote: hasFreeze
        ? `Freeze authority: ${String(attrs.freeze_authority)}`
        : null,
    },
  };

  sharedCache.set(cacheKey, result, TTL_MS.TOKEN_INFO);
  return result;
}

async function fetchTokenPools(
  mint: string,
  symbol: string,
  telemetry: { apiCalls: number }
): Promise<PoolSnapshot[]> {
  const cacheKey = `cg:pools2:${mint}`;
  const cached = sharedCache.get<PoolSnapshot[]>(cacheKey);
  if (cached) return cached;

  const raw = await fetchJsonChecked(
    `/networks/solana/tokens/${mint}/pools?page=1`,
    telemetry
  );
  const parsed = TokenPoolsResponseSchema.safeParse(raw);
  if (!parsed.success) return [];

  const allPools: PoolSnapshot[] = parsed.data.data.slice(0, 20).map((item) => {
    const dexId = item.relationships?.dex?.data?.id ?? "unknown";
    return {
      address: item.attributes.address,
      name: item.attributes.name ?? `${symbol} / QUOTE`,
      dexId,
      dexName: dexId.replace(/[-_]/g, " "),
      poolType: classifyPoolType(dexId),
      reserveUsd: Number(item.attributes.reserve_in_usd ?? 0) || 0,
      volume24hUsd: Number(item.attributes.volume_usd?.h24 ?? 0) || 0,
      baseTokenMint: extractMint(item.relationships?.base_token?.data?.id),
      quoteTokenMint: extractMint(item.relationships?.quote_token?.data?.id),
      quoteTokenSymbol: parsePairSymbols(item.attributes.name ?? "").quoteSymbol,
      feeTierBps: null,
    };
  });

  // Anti-spoof filter: exclude obscure pools where `mint` (e.g. SOL) is only the quote token of an obscure meme pair
  const nonReverseSpoofs = allPools.filter(
    (p) =>
      !(
        p.baseTokenMint !== mint &&
        p.quoteTokenMint === mint &&
        !MAJOR_QUOTES.has(p.baseTokenMint)
      )
  );
  const working = nonReverseSpoofs.length > 0 ? nonReverseSpoofs : allPools;

  const scorePool = (p: PoolSnapshot): number => {
    const isPrimaryBase = p.baseTokenMint === mint;
    const isMajorQuote = MAJOR_QUOTES.has(p.quoteTokenMint);
    const isSuspectedSpoof =
      p.reserveUsd > 50_000_000 && p.volume24hUsd < p.reserveUsd * 0.002;
    if (isSuspectedSpoof) {
      return p.volume24hUsd * 2;
    }
    const baseBonus = isPrimaryBase && isMajorQuote ? 1_000_000_000 : 0;
    return baseBonus + Math.min(p.reserveUsd, 50_000_000) + p.volume24hUsd * 2;
  };

  const pools = [...working]
    .sort((a, b) => scorePool(b) - scorePool(a))
    .slice(0, 8);

  sharedCache.set(cacheKey, pools, TTL_MS.POOLS);
  return pools;
}

async function fetchPoolOhlcv(
  poolAddress: string,
  targetMint: string,
  telemetry: { apiCalls: number }
): Promise<OhlcvCandle[]> {
  const cacheKey = `cg:ohlcv:${poolAddress}:${targetMint}`;
  const cached = sharedCache.get<OhlcvCandle[]>(cacheKey);
  if (cached) return cached;

  const raw = await fetchJsonChecked(
    `/networks/solana/pools/${poolAddress}/ohlcv/day?limit=35&currency=usd&token=${targetMint}`,
    telemetry
  );
  const parsed = PoolOhlcvResponseSchema.safeParse(raw);
  if (!parsed.success) return [];

  const candles = parsed.data.data.attributes.ohlcv_list
    .map(([timestamp, open, high, low, close, volumeUsd]) => ({
      timestamp,
      open,
      high,
      low,
      close,
      volumeUsd,
    }))
    .filter((c) => Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);

  sharedCache.set(cacheKey, candles, TTL_MS.OHLCV);
  return candles;
}

async function fetchPoolTrades(
  poolAddress: string,
  targetMint: string,
  telemetry: { apiCalls: number }
): Promise<PoolTrade[]> {
  const cacheKey = `cg:trades:${poolAddress}:${targetMint}`;
  const cached = sharedCache.get<PoolTrade[]>(cacheKey);
  if (cached) return cached;

  const raw = await fetchJsonChecked(
    `/networks/solana/pools/${poolAddress}/trades?trade_volume_in_usd_greater_than=0`,
    telemetry
  );
  const parsed = PoolTradesResponseSchema.safeParse(raw);
  if (!parsed.success) return [];

  const trades: PoolTrade[] = parsed.data.data
    .map((item) => {
      const a = item.attributes;
      const timestamp = Math.floor(new Date(a.block_timestamp).getTime() / 1000);
      const volumeUsd = Number(a.volume_in_usd ?? 0);
      let execPrice = 0;
      if (a.to_token_address === targetMint) {
        execPrice = Number(a.price_to_in_usd ?? 0);
      } else if (a.from_token_address === targetMint) {
        execPrice = Number(a.price_from_in_usd ?? 0);
      } else {
        execPrice =
          a.kind === "buy"
            ? Number(a.price_to_in_usd ?? 0)
            : Number(a.price_from_in_usd ?? 0);
      }

      if (
        !Number.isFinite(timestamp) ||
        !Number.isFinite(volumeUsd) ||
        volumeUsd <= 0 ||
        !Number.isFinite(execPrice) ||
        execPrice <= 0
      ) {
        return null;
      }

      return {
        txHash: a.tx_hash,
        timestamp,
        kind: a.kind === "sell" ? "sell" : "buy",
        volumeUsd,
        executionPriceUsd: execPrice,
      } as PoolTrade;
    })
    .filter((t): t is PoolTrade => t !== null);

  sharedCache.set(cacheKey, trades, TTL_MS.TRADES);
  return trades;
}

/**
 * Fetches complete on-chain liquidity, OHLCV, holder, security, real logos, 24h change,
 * and trade data for a list of Solana token mints strictly on the server.
 */
export async function fetchLiveTokenSnapshots(
  mints: string[],
  hints?: Record<
    string,
    {
      symbolHint?: string;
      isToken2022?: boolean;
      hasTransferFeeExtension?: boolean;
      transferFeeBps?: number | null;
    }
  >
): Promise<{
  snapshots: Record<string, RawTokenSnapshot>;
  apiCallsMade: number;
  tier: ApiSourceMode;
}> {
  const telemetry = { apiCalls: 0 };
  const { tier } = getCoinGeckoSourceStatus();
  const uniqueMints = Array.from(new Set(mints));

  const [prices, multiMeta] = await Promise.all([
    fetchBatchSolanaPrices(uniqueMints, telemetry),
    fetchBatchMultiTokenMeta(uniqueMints, telemetry),
  ]);

  const snapshots: Record<string, RawTokenSnapshot> = {};
  const nowIso = new Date().toISOString();

  await Promise.all(
    uniqueMints.map(async (mint) => {
      const hint = hints?.[mint];
      const priceEntry = prices[mint] ?? null;
      const multi = multiMeta[mint] ?? null;
      const endpointsUsed = [
        "/onchain/simple/networks/solana/token_price/{addresses}",
        "/onchain/networks/solana/tokens/multi/{addresses}",
      ];

      try {
        const provisionalSymbol =
          multi?.symbol || hint?.symbolHint || mint.slice(0, 6);
        const [info, rawPools] = await Promise.all([
          fetchTokenInfo(mint, telemetry),
          mint === USDC_MINT
            ? Promise.resolve<PoolSnapshot[]>([])
            : fetchTokenPools(mint, provisionalSymbol, telemetry),
        ]);

        if (info) {
          endpointsUsed.push("/onchain/networks/solana/tokens/{address}/info");
        }

        const symbol = info?.symbol || multi?.symbol || provisionalSymbol;
        const name = info?.name || multi?.name || symbol;
        const logoUrl =
          sanitizeImageUrl(info?.logoUrl) ??
          sanitizeImageUrl(multi?.logoUrl) ??
          null;
        const isRwaOverride = Boolean(RWA_MINTS[mint]);
        const resolvedPrice = priceEntry?.priceUsd ?? multi?.priceUsd ?? null;

        if (mint === USDC_MINT) {
          snapshots[mint] = {
            mint,
            symbol,
            name,
            decimals: info?.decimals ?? multi?.decimals ?? 6,
            logoUrl,
            priceUsd: resolvedPrice ?? 1.0,
            priceChange24hPct: priceEntry?.priceChange24hPct ?? null,
            fdvUsd: multi?.fdvUsd ?? null,
            priceCapturedAt: priceEntry?.capturedAt ?? nowIso,
            isToken2022: hint?.isToken2022,
            hasTransferFeeExtension: hint?.hasTransferFeeExtension,
            transferFeeBps: hint?.transferFeeBps,
            isRwaOverride,
            pools: [],
            ohlcv: [],
            trades: [],
            primaryPoolAddress: null,
            holderInfo: info?.holderInfo ?? null,
            endpointsUsed,
          };
          return;
        }

        const pools = rawPools;
        endpointsUsed.push("/onchain/networks/solana/tokens/{address}/pools");
        const primaryPool = pools[0] ?? null;

        const eligibleCandidates = pools
          .filter((p) => p.reserveUsd >= 1000)
          .slice(0, 4);
        const ohlcvPoolCandidates =
          eligibleCandidates.length > 0
            ? eligibleCandidates
            : primaryPool
            ? [primaryPool]
            : [];

        let selectedStatsPool = ohlcvPoolCandidates[0] ?? primaryPool;
        let ohlcv: OhlcvCandle[] = [];
        let trades: PoolTrade[] = [];

        if (selectedStatsPool) {
          const [firstCandles, firstTrades] = await Promise.all([
            fetchPoolOhlcv(selectedStatsPool.address, mint, telemetry),
            fetchPoolTrades(selectedStatsPool.address, mint, telemetry),
          ]);
          ohlcv = firstCandles;
          trades = firstTrades;

          for (
            let idx = 1;
            idx < ohlcvPoolCandidates.length && ohlcv.length < 7;
            idx += 1
          ) {
            const candidate = ohlcvPoolCandidates[idx];
            const candlesNext = await fetchPoolOhlcv(
              candidate.address,
              mint,
              telemetry
            );
            if (candlesNext.length > ohlcv.length) {
              ohlcv = candlesNext;
              selectedStatsPool = candidate;
              trades = await fetchPoolTrades(candidate.address, mint, telemetry);
            }
          }

          endpointsUsed.push("/onchain/networks/solana/pools/{pool}/ohlcv/day");
          endpointsUsed.push("/onchain/networks/solana/pools/{pool}/trades");
        }

        snapshots[mint] = {
          mint,
          symbol,
          name,
          decimals: info?.decimals ?? multi?.decimals ?? 9,
          logoUrl,
          priceUsd: resolvedPrice,
          priceChange24hPct: priceEntry?.priceChange24hPct ?? null,
          fdvUsd: multi?.fdvUsd ?? null,
          priceCapturedAt: priceEntry?.capturedAt ?? nowIso,
          isToken2022: hint?.isToken2022,
          hasTransferFeeExtension: hint?.hasTransferFeeExtension,
          transferFeeBps: hint?.transferFeeBps,
          isRwaOverride,
          pools,
          ohlcv,
          trades,
          primaryPoolAddress: selectedStatsPool?.address ?? null,
          holderInfo: info?.holderInfo ?? null,
          endpointsUsed,
        };
      } catch (err) {
        snapshots[mint] = {
          mint,
          symbol: multi?.symbol || hint?.symbolHint || mint.slice(0, 6),
          name: multi?.name || hint?.symbolHint || mint.slice(0, 6),
          decimals: multi?.decimals ?? 9,
          logoUrl: sanitizeImageUrl(multi?.logoUrl),
          priceUsd: priceEntry?.priceUsd ?? multi?.priceUsd ?? null,
          priceChange24hPct: priceEntry?.priceChange24hPct ?? null,
          fdvUsd: multi?.fdvUsd ?? null,
          priceCapturedAt: priceEntry?.capturedAt ?? nowIso,
          isToken2022: hint?.isToken2022,
          hasTransferFeeExtension: hint?.hasTransferFeeExtension,
          transferFeeBps: hint?.transferFeeBps,
          pools: [],
          ohlcv: [],
          trades: [],
          primaryPoolAddress: null,
          holderInfo: null,
          endpointsUsed,
          fetchError:
            err instanceof Error
              ? err.message
              : "Failed to query CoinGecko Onchain API",
        };
      }
    })
  );

  return {
    snapshots,
    apiCallsMade: telemetry.apiCalls,
    tier,
  };
}

export interface TrendingPoolItem {
  address: string;
  name: string;
  dexId: string;
  dexName: string;
  baseTokenMint: string;
  quoteTokenMint: string;
  baseTokenSymbol: string;
  quoteTokenSymbol: string;
  baseTokenLogoUrl: string | null;
  quoteTokenLogoUrl: string | null;
  priceUsd: number;
  priceChange24hPct: number;
  reserveUsd: number;
  volume24hUsd: number;
  txCount24h: number;
  volToTvlRatio: number;
}

/**
 * Fetches live trending DEX pools on Solana with real base/quote token icons via CoinGecko Onchain API.
 */
export async function fetchLiveTrendingSolanaPools(): Promise<{
  capturedAt: string;
  tier: ApiSourceMode;
  pools: TrendingPoolItem[];
}> {
  const { tier } = getCoinGeckoSourceStatus();
  const cacheKey = "cg:trending2:solana";
  const cached = sharedCache.get<{
    capturedAt: string;
    pools: TrendingPoolItem[];
  }>(cacheKey);
  if (cached) {
    return { ...cached, tier };
  }

  const telemetry = { apiCalls: 0 };
  const raw = await fetchJsonChecked(
    "/networks/solana/trending_pools?include=base_token,quote_token&page=1",
    telemetry
  );
  const parsed = TrendingPoolsResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("Invalid trending pools payload from CoinGecko.");
  }

  const includedTokens = new Map<
    string,
    { symbol?: string | null; logoUrl: string | null }
  >();
  for (const inc of parsed.data.included ?? []) {
    if (inc.type === "token") {
      includedTokens.set(inc.id, {
        symbol: inc.attributes.symbol,
        logoUrl: sanitizeImageUrl(inc.attributes.image_url),
      });
    }
  }

  const capturedAt = new Date().toISOString();
  const pools: TrendingPoolItem[] = parsed.data.data.slice(0, 18).map((item) => {
    const a = item.attributes;
    const dexId = item.relationships?.dex?.data?.id ?? "unknown";
    const baseId = item.relationships?.base_token?.data?.id;
    const quoteId = item.relationships?.quote_token?.data?.id;
    const baseInc = baseId ? includedTokens.get(baseId) : undefined;
    const quoteInc = quoteId ? includedTokens.get(quoteId) : undefined;
    const pairSyms = parsePairSymbols(a.name ?? "");
    const reserveUsd = Number(a.reserve_in_usd ?? 0) || 0;
    const volume24hUsd = Number(a.volume_usd?.h24 ?? 0) || 0;

    return {
      address: a.address,
      name: a.name ?? "SOLANA POOL",
      dexId,
      dexName: dexId.replace(/[-_]/g, " "),
      baseTokenMint: extractMint(baseId),
      quoteTokenMint: extractMint(quoteId),
      baseTokenSymbol: baseInc?.symbol || pairSyms.baseSymbol,
      quoteTokenSymbol: quoteInc?.symbol || pairSyms.quoteSymbol,
      baseTokenLogoUrl: baseInc?.logoUrl ?? null,
      quoteTokenLogoUrl: quoteInc?.logoUrl ?? null,
      priceUsd: Number(a.base_token_price_usd ?? 0) || 0,
      priceChange24hPct: Number(a.price_change_percentage?.h24 ?? 0) || 0,
      reserveUsd,
      volume24hUsd,
      txCount24h:
        (a.transactions?.h24?.buys ?? 0) + (a.transactions?.h24?.sells ?? 0),
      volToTvlRatio:
        reserveUsd > 0 ? Number((volume24hUsd / reserveUsd).toFixed(2)) : 0,
    };
  });

  sharedCache.set(cacheKey, { capturedAt, pools }, 2 * 60 * 1000);
  return { capturedAt, tier, pools };
}
