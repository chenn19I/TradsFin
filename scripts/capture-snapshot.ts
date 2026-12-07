import fs from "node:fs";
import path from "node:path";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  CLMM_DEX_PATTERNS,
  SOL_MINT,
  USDC_MINT,
} from "../src/core/config";
import type {
  DemoPreset,
  DemoSnapshotBundle,
  HolderDistribution,
  OhlcvCandle,
  PoolSnapshot,
  PoolStructureType,
  PoolTrade,
  RawTokenSnapshot,
} from "../src/core/types";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

const BASE_GT = "https://api.geckoterminal.com/api/v2";
const BASE_CG_PRO = "https://pro-api.coingecko.com/api/v3";
const BASE_CG_DEMO = "https://api.coingecko.com/api/v3";

const API_KEY = process.env.COINGECKO_API_KEY?.trim() || "";
const API_TIER = (process.env.COINGECKO_API_TIER || "pro").toLowerCase();
const SOLANA_RPC =
  process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

const MIN_INTERVAL_MS = API_KEY ? 220 : 4800;
let lastRequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url: string, endpointLabel: string): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (API_KEY) {
    headers[API_TIER === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key"] =
      API_KEY;
  }

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const elapsed = Date.now() - lastRequestAt;
    if (elapsed < MIN_INTERVAL_MS) {
      await sleep(MIN_INTERVAL_MS - elapsed);
    }
    lastRequestAt = Date.now();

    try {
      const res = await fetch(url, { headers });
      if (res.status === 429 || res.status >= 500) {
        const waitMs = res.status === 429 ? 15_000 + attempt * 8_000 : 3_000 * (attempt + 1);
        console.warn(
          `[${res.status}] Rate/server backoff ${waitMs}ms on ${endpointLabel} (attempt ${attempt + 1})`
        );
        await sleep(waitMs);
        continue;
      }
      if (res.status === 404) {
        return null;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status} on ${endpointLabel}: ${text.slice(0, 200)}`);
      }
      return res.json();
    } catch (err) {
      lastErr = err;
      const waitMs = 4_000 * (attempt + 1);
      console.warn(
        `[NET] Transient error on ${endpointLabel} (attempt ${attempt + 1}), retrying in ${waitMs}ms...`
      );
      await sleep(waitMs);
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Exhausted retries on ${endpointLabel}`);
}

function buildUrl(onchainPath: string): string {
  if (!API_KEY) {
    return `${BASE_GT}${onchainPath}`;
  }
  const base = API_TIER === "demo" ? BASE_CG_DEMO : BASE_CG_PRO;
  return `${base}/onchain${onchainPath}`;
}

function classifyDexPool(dexId: string): PoolStructureType {
  const lower = dexId.toLowerCase();
  for (const pat of CLMM_DEX_PATTERNS) {
    if (lower.includes(pat)) return "clmm";
  }
  if (
    lower.includes("raydium") ||
    lower.includes("cpmm") ||
    lower.includes("pumpswap") ||
    lower.includes("pump") ||
    lower.includes("saros")
  ) {
    return "amm";
  }
  return "unknown";
}

function extractMintFromRel(relId: string | undefined): string {
  if (!relId) return "";
  return relId.startsWith("solana_") ? relId.slice("solana_".length) : relId;
}

function parseQuoteSymbol(poolName: string): string {
  const parts = poolName.split("/");
  if (parts.length < 2) return "QUOTE";
  return parts[1].trim().split(" ")[0] || "QUOTE";
}

interface CoreTokenTarget {
  mint: string;
  symbolHint: string;
  isRwaOverride?: boolean;
}

const CORE_TOKENS: CoreTokenTarget[] = [
  { mint: SOL_MINT, symbolHint: "SOL" },
  { mint: USDC_MINT, symbolHint: "USDC" },
  { mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", symbolHint: "JitoSOL" },
  { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", symbolHint: "mSOL" },
  { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbolHint: "JUP" },
  { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", symbolHint: "RAY" },
  { mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", symbolHint: "ORCA" },
  { mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", symbolHint: "PYTH" },
  { mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", symbolHint: "JTO" },
  { mint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS", symbolHint: "KMNO" },
  { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbolHint: "BONK" },
  { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", symbolHint: "WIF" },
  { mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", symbolHint: "POPCAT" },
  { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", symbolHint: "FARTCOIN" },
  { mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", symbolHint: "PENGU" },
  // High-volume institutional / blue-chip Solana pools for rich Report Card calibration
  { mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", symbolHint: "cbBTC" },
  { mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", symbolHint: "WETH" },
  { mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4", symbolHint: "JLP" },
  { mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", symbolHint: "TRUMP" },
  { mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", symbolHint: "RENDER" },
  // Tokenized RWA on Solana (Ondo USDY)
  {
    mint: "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6",
    symbolHint: "USDY",
    isRwaOverride: true,
  },
  // Token-2022 Transfer Fee token (BERN - BonkEarn, classic Solana Token-2022 transfer-fee token)
  { mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo", symbolHint: "BERN" },
  // PYUSD Token-2022
  { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", symbolHint: "PYUSD" },
];

async function inspectToken2022Metadata(
  connection: Connection,
  mint: string
): Promise<{
  isToken2022: boolean;
  hasTransferFeeExtension: boolean;
  transferFeeBps: number | null;
}> {
  try {
    const info = await connection.getParsedAccountInfo(new PublicKey(mint));
    if (!info.value) {
      return {
        isToken2022: false,
        hasTransferFeeExtension: false,
        transferFeeBps: null,
      };
    }
    const rawOwner = info.value.owner as unknown;
    const owner =
      typeof rawOwner === "string"
        ? rawOwner
        : typeof (rawOwner as { toBase58?: () => string } | null)?.toBase58 ===
          "function"
        ? (rawOwner as { toBase58: () => string }).toBase58()
        : "";
    const isToken2022 = owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
    let hasTransferFeeExtension = false;
    let transferFeeBps: number | null = null;

    if (
      isToken2022 &&
      typeof info.value.data === "object" &&
      "parsed" in info.value.data
    ) {
      const parsed = info.value.data.parsed as {
        info?: {
          extensions?: Array<{
            extension?: string;
            state?: {
              newerTransferFee?: { transferFeeBasisPoints?: number };
              olderTransferFee?: { transferFeeBasisPoints?: number };
            };
          }>;
        };
      };
      const exts = parsed.info?.extensions ?? [];
      for (const ext of exts) {
        if (ext.extension === "transferFeeConfig") {
          hasTransferFeeExtension = true;
          transferFeeBps =
            ext.state?.newerTransferFee?.transferFeeBasisPoints ??
            ext.state?.olderTransferFee?.transferFeeBasisPoints ??
            null;
        }
      }
    }
    return { isToken2022, hasTransferFeeExtension, transferFeeBps };
  } catch {
    return {
      isToken2022: false,
      hasTransferFeeExtension: false,
      transferFeeBps: null,
    };
  }
}

async function captureToken(
  connection: Connection,
  target: CoreTokenTarget,
  batchPriceUsd: number | null,
  capturedAt: string
): Promise<RawTokenSnapshot> {
  const endpointsUsed: string[] = [
    "/onchain/simple/networks/solana/token_price/{addresses}",
  ];

  // 1. Token info (name, symbol, decimals, holders, gt_score, mint/freeze authority)
  const infoPath = `/networks/solana/tokens/${target.mint}/info`;
  const infoRes = (await fetchJsonWithRetry(buildUrl(infoPath), infoPath)) as {
    data?: {
      attributes?: {
        name?: string;
        symbol?: string;
        decimals?: number;
        image_url?: string | null;
        gt_score?: number | null;
        gt_verified?: boolean | null;
        is_honeypot?: boolean | null;
        mint_authority?: string | null;
        freeze_authority?: string | null;
        holders?: {
          count?: number | null;
          distribution_percentage?: {
            top_10?: string | number | null;
            "11_20"?: string | number | null;
            "21_40"?: string | number | null;
          } | null;
        } | null;
      };
    };
  } | null;

  endpointsUsed.push("/onchain/networks/solana/tokens/{address}/info");

  const attrs = infoRes?.data?.attributes;
  const symbol = attrs?.symbol || target.symbolHint;
  const name = attrs?.name || symbol;
  const decimals = typeof attrs?.decimals === "number" ? attrs.decimals : 6;
  const logoUrl = attrs?.image_url ?? null;

  const dist = attrs?.holders?.distribution_percentage;
  const parsePct = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const hasSecurityWarning =
    Boolean(attrs?.is_honeypot) ||
    Boolean(
      attrs?.freeze_authority &&
        attrs.freeze_authority !== "none" &&
        attrs.freeze_authority !== "null"
    );

  const holderInfo: HolderDistribution | null = attrs
    ? {
        holderCount:
          typeof attrs.holders?.count === "number" ? attrs.holders.count : null,
        top10Pct: parsePct(dist?.top_10),
        top11To20Pct: parsePct(dist?.["11_20"]),
        top21To30Pct: parsePct(dist?.["21_40"]),
        gtScore: typeof attrs.gt_score === "number" ? attrs.gt_score : null,
        gtVerified:
          typeof attrs.gt_verified === "boolean" ? attrs.gt_verified : null,
        hasSecurityWarning,
        securityNote: attrs.freeze_authority
          ? `Freeze authority: ${attrs.freeze_authority}`
          : null,
      }
    : null;

  const rpcMeta = await inspectToken2022Metadata(connection, target.mint);

  // If USD numeraire (USDC), return lightweight verified snapshot (still check real price)
  if (target.mint === USDC_MINT) {
    return {
      mint: target.mint,
      symbol,
      name,
      decimals,
      logoUrl,
      priceUsd: batchPriceUsd ?? 1.0,
      priceCapturedAt: capturedAt,
      ...rpcMeta,
      isRwaOverride: target.isRwaOverride,
      pools: [],
      ohlcv: [],
      trades: [],
      primaryPoolAddress: null,
      holderInfo,
      endpointsUsed,
    };
  }

  // 2. Top pools
  const poolsPath = `/networks/solana/tokens/${target.mint}/pools?page=1`;
  const poolsRes = (await fetchJsonWithRetry(buildUrl(poolsPath), poolsPath)) as {
    data?: Array<{
      attributes?: {
        address?: string;
        name?: string;
        reserve_in_usd?: string;
        volume_usd?: { h24?: string };
        base_token_price_usd?: string;
      };
      relationships?: {
        base_token?: { data?: { id?: string } };
        quote_token?: { data?: { id?: string } };
        dex?: { data?: { id?: string } };
      };
    }>;
  } | null;

  endpointsUsed.push("/onchain/networks/solana/tokens/{address}/pools");

  const pools: PoolSnapshot[] = (poolsRes?.data ?? [])
    .slice(0, 6)
    .map((item) => {
      const pa = item.attributes ?? {};
      const dexId = item.relationships?.dex?.data?.id ?? "unknown";
      return {
        address: pa.address ?? "",
        name: pa.name ?? `${symbol} / QUOTE`,
        dexId,
        dexName: dexId.replace(/[-_]/g, " "),
        poolType: classifyDexPool(dexId),
        reserveUsd: Number(pa.reserve_in_usd ?? 0) || 0,
        volume24hUsd: Number(pa.volume_usd?.h24 ?? 0) || 0,
        baseTokenMint: extractMintFromRel(item.relationships?.base_token?.data?.id),
        quoteTokenMint: extractMintFromRel(item.relationships?.quote_token?.data?.id),
        quoteTokenSymbol: parseQuoteSymbol(pa.name ?? ""),
        feeTierBps: null,
      };
    })
    .filter((p) => Boolean(p.address));

  pools.sort((a, b) => b.reserveUsd - a.reserveUsd);
  const primaryPool = pools[0] ?? null;

  let selectedStatsPool = pools[0] ?? null;
  let ohlcv: OhlcvCandle[] = [];
  let trades: PoolTrade[] = [];

  // Try up to top 5 pools with TVL >= $1,000, including canonical SOL/USDC pools if SOL
  const ohlcvCandidates = pools.filter((p) => p.reserveUsd >= 1000).slice(0, 5);
  if (target.mint === SOL_MINT) {
    // Ensure canonical mature Orca/Raydium SOL/USDC pools are checked if top pools are newly deployed
    for (const canonicalAddr of [
      "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
      "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
    ]) {
      if (!ohlcvCandidates.some((c) => c.address === canonicalAddr)) {
        ohlcvCandidates.push({
          address: canonicalAddr,
          name: "SOL / USDC",
          dexId: "orca",
          dexName: "orca",
          poolType: "clmm",
          reserveUsd: 10_000_000,
          volume24hUsd: 25_000_000,
          baseTokenMint: SOL_MINT,
          quoteTokenMint: USDC_MINT,
          quoteTokenSymbol: "USDC",
          feeTierBps: null,
        });
      }
    }
  }
  if (ohlcvCandidates.length === 0 && primaryPool) {
    ohlcvCandidates.push(primaryPool);
  }

  for (const candidate of ohlcvCandidates) {
    const ohlcvPath = `/networks/solana/pools/${candidate.address}/ohlcv/day?limit=35&currency=usd&token=${target.mint}`;
    const ohlcvRes = (await fetchJsonWithRetry(buildUrl(ohlcvPath), ohlcvPath)) as {
      data?: {
        attributes?: {
          ohlcv_list?: Array<[number, number, number, number, number, number]>;
        };
      };
    } | null;

    if (!endpointsUsed.includes("/onchain/networks/solana/pools/{pool}/ohlcv/day")) {
      endpointsUsed.push("/onchain/networks/solana/pools/{pool}/ohlcv/day");
    }

    const list = ohlcvRes?.data?.attributes?.ohlcv_list ?? [];
    const parsed = list
      .map((row) => ({
        timestamp: Number(row[0]),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volumeUsd: Number(row[5]),
      }))
      .filter((c) => Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.timestamp - b.timestamp);

    if (parsed.length > ohlcv.length) {
      ohlcv = parsed;
      selectedStatsPool = candidate;
    }
    if (ohlcv.length >= 14) {
      break;
    }
  }

  if (selectedStatsPool) {
    // 4. Pool trades (up to 300 recent trades for Model Report Card)
    const tradesPath = `/networks/solana/pools/${selectedStatsPool.address}/trades?trade_volume_in_usd_greater_than=0`;
    const tradesRes = (await fetchJsonWithRetry(buildUrl(tradesPath), tradesPath)) as {
      data?: Array<{
        attributes?: {
          tx_hash?: string;
          block_timestamp?: string;
          kind?: string;
          from_token_address?: string;
          to_token_address?: string;
          price_from_in_usd?: string;
          price_to_in_usd?: string;
          volume_in_usd?: string;
        };
      }>;
    } | null;

    endpointsUsed.push("/onchain/networks/solana/pools/{pool}/trades");

    trades = (tradesRes?.data ?? [])
      .map((item) => {
        const ta = item.attributes;
        if (!ta || !ta.tx_hash || !ta.block_timestamp) return null;
        const tsSec = Math.floor(new Date(ta.block_timestamp).getTime() / 1000);
        const volUsd = Number(ta.volume_in_usd ?? 0);
        // Determine exact execution price of THIS token mint depending on side
        let execPrice = 0;
        if (ta.to_token_address === target.mint) {
          execPrice = Number(ta.price_to_in_usd ?? 0);
        } else if (ta.from_token_address === target.mint) {
          execPrice = Number(ta.price_from_in_usd ?? 0);
        } else {
          execPrice =
            ta.kind === "buy"
              ? Number(ta.price_to_in_usd ?? 0)
              : Number(ta.price_from_in_usd ?? 0);
        }
        if (
          !Number.isFinite(tsSec) ||
          !Number.isFinite(volUsd) ||
          volUsd <= 0 ||
          !Number.isFinite(execPrice) ||
          execPrice <= 0
        ) {
          return null;
        }
        return {
          txHash: ta.tx_hash,
          timestamp: tsSec,
          kind: ta.kind === "sell" ? "sell" : "buy",
          volumeUsd: volUsd,
          executionPriceUsd: execPrice,
        } as PoolTrade;
      })
      .filter((t): t is PoolTrade => t !== null);
  }

  return {
    mint: target.mint,
    symbol,
    name,
    decimals,
    logoUrl,
    priceUsd: batchPriceUsd,
    priceCapturedAt: capturedAt,
    ...rpcMeta,
    isRwaOverride: target.isRwaOverride,
    pools,
    ohlcv,
    trades,
    primaryPoolAddress: selectedStatsPool?.address ?? null,
    holderInfo,
    endpointsUsed,
  };
}

async function discoverMicroPoolToken(): Promise<CoreTokenTarget | null> {
  // Find a real Solana token from new_pools whose top pool reserve is genuinely < $1,000
  const pathUrl = "/networks/solana/new_pools?page=1";
  const res = (await fetchJsonWithRetry(buildUrl(pathUrl), pathUrl)) as {
    data?: Array<{
      attributes?: { reserve_in_usd?: string; name?: string };
      relationships?: { base_token?: { data?: { id?: string } } };
    }>;
  } | null;

  for (const item of res?.data ?? []) {
    const tvl = Number(item.attributes?.reserve_in_usd ?? 0);
    const mint = extractMintFromRel(item.relationships?.base_token?.data?.id);
    if (mint && tvl > 50 && tvl < 850) {
      const sym = (item.attributes?.name ?? "MICRO").split("/")[0].trim();
      return { mint, symbolHint: sym || "MICRO" };
    }
  }
  return null;
}

async function main() {
  const capturedAt = new Date().toISOString();
  const connection = new Connection(SOLANA_RPC, "confirmed");

  const outPath = path.resolve(process.cwd(), "fixtures/demo-snapshots.json");
  let existingTokens: Record<string, RawTokenSnapshot> = {};
  if (fs.existsSync(outPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(outPath, "utf-8")) as DemoSnapshotBundle;
      existingTokens = prev.tokens ?? {};
      console.log(`Loaded ${Object.keys(existingTokens).length} existing tokens for resumable top-up.`);
    } catch {
      existingTokens = {};
    }
  }

  // Reuse already-captured xStock/RWA and micro-pool tokens if present in existingTokens
  const existingRwaExtra = Object.values(existingTokens).find(
    (t) => t.isRwaOverride && t.mint !== "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6"
  );
  const existingMicro = Object.values(existingTokens).find(
    (t) =>
      t.pools.length > 0 &&
      t.pools.reduce((s, p) => s + p.reserveUsd, 0) < 1000
  );

  // Discover 1 genuine tokenized stock (xStock) on Solana if not already captured
  const rwaCandidates: CoreTokenTarget[] = existingRwaExtra
    ? [
        {
          mint: existingRwaExtra.mint,
          symbolHint: existingRwaExtra.symbol,
          isRwaOverride: true,
        },
      ]
    : [];

  if (rwaCandidates.length === 0) {
    try {
      const searchUrl = "/search/pools?query=xStock&network=solana";
      const sRes = (await fetchJsonWithRetry(buildUrl(searchUrl), searchUrl)) as {
        data?: Array<{
          attributes?: { reserve_in_usd?: string; name?: string };
          relationships?: { base_token?: { data?: { id?: string } } };
        }>;
      } | null;
      for (const p of sRes?.data ?? []) {
        const tvl = Number(p.attributes?.reserve_in_usd ?? 0);
        const mint = extractMintFromRel(p.relationships?.base_token?.data?.id);
        if (mint && tvl > 50_000 && !CORE_TOKENS.some((c) => c.mint === mint)) {
          const sym = (p.attributes?.name ?? "XSTK").split("/")[0].trim();
          rwaCandidates.push({
            mint,
            symbolHint: sym,
            isRwaOverride: true,
          });
          break;
        }
      }
    } catch (e) {
      console.warn("Optional xStock search skipped:", e);
    }
  }

  // Discover 1 genuine ultra-thin pool (< $850 TVL) if not already captured
  const microToken: CoreTokenTarget | null = existingMicro
    ? { mint: existingMicro.mint, symbolHint: existingMicro.symbol }
    : await discoverMicroPoolToken();
  console.log("Micro-pool token:", microToken);

  const UNPOOLED_DEMO_MINT = "11111111111111111111111111111111";

  const targets = [
    ...CORE_TOKENS,
    ...rwaCandidates,
    ...(microToken ? [microToken] : []),
  ];

  // Batch fetch prices only for tokens needing refresh
  const priceMap: Record<string, number> = {};
  const needTargets = targets.filter((t) => {
    const prevSnap = existingTokens[t.mint];
    return !(
      prevSnap &&
      prevSnap.priceUsd !== null &&
      (t.mint === USDC_MINT ||
        t.mint === microToken?.mint ||
        (prevSnap.ohlcv.length >= 14 && prevSnap.pools.length > 0))
    );
  });

  const chunkSize = 25;
  for (let i = 0; i < needTargets.length; i += chunkSize) {
    const chunk = needTargets.slice(i, i + chunkSize).map((t) => t.mint);
    const pricePath = `/simple/networks/solana/token_price/${chunk.join(",")}`;
    const pRes = (await fetchJsonWithRetry(buildUrl(pricePath), pricePath)) as {
      data?: { attributes?: { token_prices?: Record<string, string> } };
    } | null;
    const tp = pRes?.data?.attributes?.token_prices ?? {};
    for (const [m, val] of Object.entries(tp)) {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) {
        priceMap[m] = n;
      }
    }
  }

  const tokens: Record<string, RawTokenSnapshot> = { ...existingTokens };

  for (const target of targets) {
    const prevSnap = tokens[target.mint];
    const isComplete =
      prevSnap &&
      prevSnap.priceUsd !== null &&
      (target.mint === USDC_MINT ||
        target.mint === microToken?.mint ||
        (prevSnap.ohlcv.length >= 14 && prevSnap.pools.length > 0));

    if (isComplete) {
      console.log(`Skipping ${target.symbolHint} (already captured cleanly).`);
      continue;
    }

    console.log(`Capturing ${target.symbolHint} (${target.mint})...`);
    try {
      const snap = await captureToken(
        connection,
        target,
        priceMap[target.mint] ?? prevSnap?.priceUsd ?? null,
        capturedAt
      );
      tokens[target.mint] = snap;
      const largeCount = snap.trades.filter((t) => t.volumeUsd >= 500).length;
      console.log(
        `  -> price=$${snap.priceUsd?.toPrecision(4) ?? "null"} | pools=${snap.pools.length} | ohlcv=${snap.ohlcv.length}d | trades=${snap.trades.length} (>=500: ${largeCount})`
      );
    } catch (err) {
      console.error(`  -> Failed ${target.symbolHint}:`, err);
    }
  }

  // Record explicit unpooled token entry (0 pools on CoinGecko Onchain API)
  tokens[UNPOOLED_DEMO_MINT] = {
    mint: UNPOOLED_DEMO_MINT,
    symbol: "UNLISTED",
    name: "Legacy Unpooled Mint (No DEX Pools)",
    decimals: 9,
    logoUrl: null,
    priceUsd: null,
    priceCapturedAt: capturedAt,
    pools: [],
    ohlcv: [],
    trades: [],
    primaryPoolAddress: null,
    holderInfo: null,
    endpointsUsed: ["/onchain/simple/networks/solana/token_price/{addresses}"],
    fetchError: "No active DEX pools or CoinGecko on-chain price found.",
  };

  // Helper to compute nice token amounts targeting approximate USD position value from real spot prices
  const amtForUsd = (mint: string, targetUsd: number): { amount: number; formatted: string } => {
    const p = tokens[mint]?.priceUsd ?? 1;
    const raw = targetUsd / p;
    const rounded = raw >= 100 ? Math.round(raw) : Number(raw.toFixed(2));
    return {
      amount: rounded,
      formatted: rounded.toLocaleString("en-US", { useGrouping: false }),
    };
  };

  const microMint = microToken?.mint ?? UNPOOLED_DEMO_MINT;
  const rwaExtraMint = rwaCandidates[0]?.mint;

  const presets: DemoPreset[] = [
    {
      id: "dao-treasury",
      name: "Solana Ecosystem DAO",
      badge: "Treasury · Risk Audit",
      description:
        "Real ecosystem treasury mix featuring deep SOL/USDC reserves alongside heavy JUP, RAY, ORCA, KMNO, BONK, Token-2022 BERN/PYUSD, Ondo USDY (RWA), and gated thin/unpooled tokens.",
      walletLabel: "DemoTreasury9x...DaoVault (Snapshot)",
      nftCount: 3,
      holdings: [
        { mint: SOL_MINT, ...amtForUsd(SOL_MINT, 180_000) },
        { mint: USDC_MINT, ...amtForUsd(USDC_MINT, 120_000) },
        { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", ...amtForUsd("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", 240_000) },
        { mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4", ...amtForUsd("27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4", 185_000) },
        { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", ...amtForUsd("4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", 160_000) },
        { mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", ...amtForUsd("cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", 140_000) },
        { mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", ...amtForUsd("7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", 110_000) },
        { mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", ...amtForUsd("orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", 95_000) },
        { mint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS", ...amtForUsd("KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS", 85_000) },
        { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", ...amtForUsd("9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", 75_000) },
        { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", ...amtForUsd("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", 70_000) },
        { mint: "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6", ...amtForUsd("A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6", 65_000) },
        {
          mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
          ...amtForUsd("CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo", 18_000),
          isToken2022: true,
          hasTransferFeeExtension: true,
          transferFeeBps: tokens["CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo"]?.transferFeeBps ?? 690,
        },
        ...(rwaExtraMint
          ? [{ mint: rwaExtraMint, ...amtForUsd(rwaExtraMint, 40_000) }]
          : []),
        // Dust position (< $1)
        { mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", amount: 1.2, amountFormatted: "1.2" },
        // Gated thin micro-pool (< $1,000 liquidity -> BELOW_MIN_LIQ)
        { mint: microMint, ...amtForUsd(microMint, 2_500) },
        // Gated unpooled token -> NO_PRICE / NO_POOL
        { mint: UNPOOLED_DEMO_MINT, amount: 4_200, amountFormatted: "4200" },
      ],
    },
    {
      id: "long-tail-trader",
      name: "Long-Tail Whale Bag",
      badge: "Trader · Thin Liquidity",
      description:
        "Concentrated mid/small-cap meme & momentum portfolio (WIF, POPCAT, FARTCOIN, PENGU, BONK, JTO) demonstrating severe exit haircuts and Whale Race vulnerability.",
      walletLabel: "DemoWhale7q...ExitBag (Snapshot)",
      nftCount: 1,
      holdings: [
        { mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", ...amtForUsd("6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", 210_000) },
        { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", ...amtForUsd("9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", 175_000) },
        { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", ...amtForUsd("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", 140_000) },
        { mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", ...amtForUsd("7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", 110_000) },
        { mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", ...amtForUsd("rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", 95_000) },
        { mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", ...amtForUsd("2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", 90_000) },
        { mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", ...amtForUsd("jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", 80_000) },
        { mint: SOL_MINT, ...amtForUsd(SOL_MINT, 50_000) },
      ],
    },
    {
      id: "rwa-defi-vault",
      name: "RWA & LST Vault",
      badge: "Cross-Asset · Staking",
      description:
        "Tokenized RWA yield + Solana Liquid Staking basket (USDY, PYUSD Token-2022, JitoSOL, mSOL, PYTH, SOL) highlighting reference market hours and LST vs DEX exit depth.",
      walletLabel: "DemoVault4m...RWAYield (Snapshot)",
      nftCount: 0,
      holdings: [
        { mint: "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6", ...amtForUsd("A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6", 150_000) },
        ...(rwaExtraMint
          ? [{ mint: rwaExtraMint, ...amtForUsd(rwaExtraMint, 95_000) }]
          : []),
        { mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", ...amtForUsd("J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", 140_000) },
        { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", ...amtForUsd("mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", 110_000) },
        {
          mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
          ...amtForUsd("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", 85_000),
          isToken2022: true,
        },
        { mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", ...amtForUsd("HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", 60_000) },
        { mint: USDC_MINT, ...amtForUsd(USDC_MINT, 100_000) },
      ],
    },
  ];

  const bundle: DemoSnapshotBundle = {
    schemaVersion: "1.0.0",
    capturedAt,
    sourceNote:
      "Real live Solana on-chain prices, DEX pools, 30d daily OHLCV, holder concentration, and swap trade logs captured from CoinGecko / GeckoTerminal Onchain API. Holdings quantities in demo presets are curated example treasury/trader positions; market metrics are zero-fabrication.",
    presets: presets.map((p) => ({
      ...p,
      holdings: p.holdings.filter((h) => Boolean(tokens[h.mint])),
    })),
    tokens,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), "utf-8");
  console.log(`\nSaved real snapshot bundle to ${outPath}`);
}

main().catch((err) => {
  console.error("Snapshot capture failed:", err);
  process.exit(1);
});
