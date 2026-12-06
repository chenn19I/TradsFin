import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sharedCache } from "./cache";
import {
  getCoinGeckoSourceStatus,
  parsePairSymbols,
  sanitizeImageUrl,
} from "./client";
import {
  cgAuthenticatedLimiter,
  cgPublicFallbackLimiter,
} from "./rate-limiter";
import { IncludedTokenSchema } from "./schemas";

export interface MegafilterPoolEntry {
  address: string;
  name: string;
  dexId: string;
  dexName: string;
  baseTokenMint: string;
  quoteTokenMint: string;
  baseTokenSymbol?: string;
  quoteTokenSymbol?: string;
  baseTokenLogoUrl?: string | null;
  quoteTokenLogoUrl?: string | null;
  baseTokenPriceUsd: number;
  reserveUsd: number;
  volume24hUsd: number;
  txCount24h: number;
  priceChange24hPct: number;
  poolCreatedAt: string | null;
  ageHours: number | null;
  volToTvlRatio: number;
  trapFlags: string[];
}

export interface MegafilterPresetResult {
  id: string;
  label: string;
  description: string;
  queryParams: string;
  pools: MegafilterPoolEntry[];
}

export interface MegafilterSnapshotBundle {
  schemaVersion: string;
  capturedAt: string;
  sourceEndpoint: string;
  presets: MegafilterPresetResult[];
}

export const MEGAFILTER_PRESET_META: Record<
  string,
  { label: string; description: string; queryParams: string }
> = {
  "mirage-traps": {
    label: "Liquidity Mirage Traps",
    description:
      "Solana pools with >$100K 24h volume yet <=$50K reserve TVL — classic wash-trade or high-slippage trap pools.",
    queryParams:
      "networks=solana&h24_volume_usd_min=100000&reserve_in_usd_max=50000&sort=h24_volume_usd_desc&page=1",
  },
  "fresh-launches": {
    label: "Fresh Launches (<48h)",
    description:
      "Newly created Solana DEX pools under 48 hours old (fail TradsFin's 7-day OHLCV data-honesty gate).",
    queryParams:
      "networks=solana&pool_created_hour_max=48&sort=h24_volume_usd_desc&page=1",
  },
  "deep-leaders": {
    label: "Deep DEX Leaders",
    description:
      "Established Solana pools with >=$250K reserve depth sorted by 24h trading volume.",
    queryParams:
      "networks=solana&reserve_in_usd_min=250000&sort=h24_volume_usd_desc&page=1",
  },
  "thin-tail": {
    label: "Thin Long-Tail Active",
    description:
      "Micro-cap active Solana pools ($500–$10K TVL) sorted by 24h transaction velocity.",
    queryParams:
      "networks=solana&reserve_in_usd_min=500&reserve_in_usd_max=10000&sort=h24_tx_count_desc&page=1",
  },
};

const MegafilterApiResponseSchema = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        address: z.string(),
        name: z.string().optional(),
        base_token_price_usd: z.string().nullable().optional(),
        reserve_in_usd: z.string().nullable().optional(),
        pool_created_at: z.string().nullable().optional(),
        volume_usd: z.object({ h24: z.string().nullable().optional() }).optional(),
        price_change_percentage: z
          .object({ h24: z.string().nullable().optional() })
          .optional(),
        transactions: z
          .object({
            h24: z
              .object({
                buys: z.number().optional(),
                sells: z.number().optional(),
              })
              .optional(),
          })
          .optional(),
      }),
      relationships: z
        .object({
          base_token: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
          quote_token: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
          dex: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
        })
        .optional(),
    })
  ),
  included: z.array(IncludedTokenSchema).optional(),
});

let cachedFixture: MegafilterSnapshotBundle | null = null;

export function loadMegafilterSnapshot(): MegafilterSnapshotBundle {
  if (cachedFixture) return cachedFixture;
  const p = path.resolve(process.cwd(), "fixtures/megafilter-snapshot.json");
  cachedFixture = JSON.parse(fs.readFileSync(p, "utf-8")) as MegafilterSnapshotBundle;
  return cachedFixture;
}

function extractMint(relId: string | undefined): string {
  if (!relId) return "";
  return relId.startsWith("solana_") ? relId.slice("solana_".length) : relId;
}

export async function getMegafilterPools(params: {
  presetId: string;
  live: boolean;
  dexFilter?: string;
}): Promise<{
  presetId: string;
  label: string;
  description: string;
  capturedAt: string;
  sourceMode: "snapshot" | "live-pro";
  endpoint: string;
  pools: MegafilterPoolEntry[];
}> {
  const { presetId, live, dexFilter } = params;
  const meta =
    MEGAFILTER_PRESET_META[presetId] ?? MEGAFILTER_PRESET_META["mirage-traps"];
  const effectiveId = MEGAFILTER_PRESET_META[presetId]
    ? presetId
    : "mirage-traps";

  const filterByDex = (list: MegafilterPoolEntry[]) => {
    if (!dexFilter || dexFilter === "all") return list;
    const needle = dexFilter.toLowerCase();
    return list.filter((p) => p.dexId.toLowerCase().includes(needle));
  };

  if (!live) {
    const bundle = loadMegafilterSnapshot();
    const found =
      bundle.presets.find((p) => p.id === effectiveId) ?? bundle.presets[0];
    const normalized = found.pools.map((p) => {
      const syms = parsePairSymbols(p.name);
      return {
        ...p,
        baseTokenSymbol: p.baseTokenSymbol || syms.baseSymbol,
        quoteTokenSymbol: p.quoteTokenSymbol || syms.quoteSymbol,
        baseTokenLogoUrl: p.baseTokenLogoUrl ?? null,
        quoteTokenLogoUrl: p.quoteTokenLogoUrl ?? null,
      };
    });
    return {
      presetId: found.id,
      label: found.label,
      description: found.description,
      capturedAt: bundle.capturedAt,
      sourceMode: "snapshot",
      endpoint: "/onchain/pools/megafilter (Snapshot)",
      pools: filterByDex(normalized),
    };
  }

  const cacheKey = `cg:megafilter2:${effectiveId}`;
  const cached = sharedCache.get<{
    capturedAt: string;
    pools: MegafilterPoolEntry[];
  }>(cacheKey);

  if (cached) {
    return {
      presetId: effectiveId,
      label: meta.label,
      description: meta.description,
      capturedAt: cached.capturedAt,
      sourceMode: "live-pro",
      endpoint: `/onchain/pools/megafilter?${meta.queryParams}`,
      pools: filterByDex(cached.pools),
    };
  }

  const key = process.env.COINGECKO_API_KEY?.trim() || "";
  const status = getCoinGeckoSourceStatus();
  if (!key) {
    throw new Error(
      "Live Onchain Megafilter requires a CoinGecko Analyst/Pro API key in server .env.local."
    );
  }

  const base =
    status.tier === "demo"
      ? "https://api.coingecko.com/api/v3/onchain"
      : "https://pro-api.coingecko.com/api/v3/onchain";
  const headers: Record<string, string> = {
    Accept: "application/json",
    [status.tier === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key"]: key,
  };

  const limiter =
    status.tier === "public-fallback"
      ? cgPublicFallbackLimiter
      : cgAuthenticatedLimiter;

  const rawJson = await limiter.schedule(async () => {
    const res = await fetch(
      `${base}/pools/megafilter?${meta.queryParams}&include=base_token,quote_token`,
      {
        headers,
        cache: "no-store",
      }
    );
    if (!res.ok) {
      throw new Error(`CoinGecko Megafilter HTTP ${res.status}`);
    }
    return res.json();
  });

  const parsed = MegafilterApiResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new Error("Invalid Megafilter response shape from CoinGecko.");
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

  const nowMs = Date.now();
  const capturedAt = new Date(nowMs).toISOString();
  const pools: MegafilterPoolEntry[] = parsed.data.data.map((item) => {
    const a = item.attributes;
    const dexId = item.relationships?.dex?.data?.id ?? "unknown";
    const baseId = item.relationships?.base_token?.data?.id;
    const quoteId = item.relationships?.quote_token?.data?.id;
    const baseInc = baseId ? includedTokens.get(baseId) : undefined;
    const quoteInc = quoteId ? includedTokens.get(quoteId) : undefined;
    const syms = parsePairSymbols(a.name ?? "POOL");

    const reserveUsd = Number(a.reserve_in_usd ?? 0) || 0;
    const volume24hUsd = Number(a.volume_usd?.h24 ?? 0) || 0;
    const volToTvlRatio = reserveUsd > 0 ? volume24hUsd / reserveUsd : 0;
    const createdAt = a.pool_created_at ?? null;
    const createdMs = createdAt ? Date.parse(createdAt) : NaN;
    const ageHours =
      Number.isFinite(createdMs) && nowMs >= createdMs
        ? Number(((nowMs - createdMs) / 3_600_000).toFixed(1))
        : null;

    const trapFlags: string[] = [];
    if (volToTvlRatio > 10) trapFlags.push("MIRAGE_VOL_TVL");
    if (ageHours !== null && ageHours < 168) trapFlags.push("UNDER_7D_OHLCV_RISK");
    if (reserveUsd < 1000) trapFlags.push("BELOW_1K_GATE");
    const lowerDex = dexId.toLowerCase();
    if (
      lowerDex.includes("whirlpool") ||
      lowerDex.includes("clmm") ||
      lowerDex.includes("dlmm") ||
      lowerDex.includes("orca") ||
      lowerDex.includes("meteora")
    ) {
      trapFlags.push("CLMM_DEPTH_LIMIT");
    }

    return {
      address: a.address,
      name: a.name ?? "POOL",
      dexId,
      dexName: dexId.replace(/[-_]/g, " "),
      baseTokenMint: extractMint(baseId),
      quoteTokenMint: extractMint(quoteId),
      baseTokenSymbol: baseInc?.symbol || syms.baseSymbol,
      quoteTokenSymbol: quoteInc?.symbol || syms.quoteSymbol,
      baseTokenLogoUrl: baseInc?.logoUrl ?? null,
      quoteTokenLogoUrl: quoteInc?.logoUrl ?? null,
      baseTokenPriceUsd: Number(a.base_token_price_usd ?? 0) || 0,
      reserveUsd,
      volume24hUsd,
      txCount24h:
        (a.transactions?.h24?.buys ?? 0) + (a.transactions?.h24?.sells ?? 0),
      priceChange24hPct: Number(a.price_change_percentage?.h24 ?? 0) || 0,
      poolCreatedAt: createdAt,
      ageHours,
      volToTvlRatio: Number(volToTvlRatio.toFixed(2)),
      trapFlags,
    };
  });

  sharedCache.set(cacheKey, { capturedAt, pools }, 2 * 60 * 1000);

  return {
    presetId: effectiveId,
    label: meta.label,
    description: meta.description,
    capturedAt,
    sourceMode: "live-pro",
    endpoint: `/onchain/pools/megafilter?${meta.queryParams}`,
    pools: filterByDex(pools),
  };
}
