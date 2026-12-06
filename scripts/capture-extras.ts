import fs from "node:fs";
import path from "node:path";
import type { DerivativeTickerSnapshot } from "../src/core/basis";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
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

const API_KEY = process.env.COINGECKO_API_KEY?.trim() || "";
const API_TIER = (process.env.COINGECKO_API_TIER || "pro").toLowerCase();

export interface MegafilterPoolEntry {
  address: string;
  name: string;
  dexId: string;
  dexName: string;
  baseTokenMint: string;
  quoteTokenMint: string;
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

export interface DerivativesSnapshotBundle {
  schemaVersion: string;
  capturedAt: string;
  sourceEndpoint: string;
  tickers: DerivativeTickerSnapshot[];
}

const MEGAFILTER_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  queryParams: string;
}> = [
  {
    id: "mirage-traps",
    label: "Liquidity Mirage Traps",
    description:
      "Solana pools with >$100K 24h volume yet <=$50K reserve TVL — classic wash-trade or high-slippage trap pools.",
    queryParams:
      "networks=solana&h24_volume_usd_min=100000&reserve_in_usd_max=50000&sort=h24_volume_usd_desc&page=1",
  },
  {
    id: "fresh-launches",
    label: "Fresh Launches (<48h)",
    description:
      "Newly created Solana DEX pools under 48 hours old (fail TradsFin's 7-day OHLCV data-honesty gate).",
    queryParams:
      "networks=solana&pool_created_hour_max=48&sort=h24_volume_usd_desc&page=1",
  },
  {
    id: "deep-leaders",
    label: "Deep DEX Leaders",
    description:
      "Established Solana pools with >=$250K reserve depth sorted by 24h trading volume.",
    queryParams:
      "networks=solana&reserve_in_usd_min=250000&sort=h24_volume_usd_desc&page=1",
  },
  {
    id: "thin-tail",
    label: "Thin Long-Tail Active",
    description:
      "Micro-cap active Solana pools ($500–$10K TVL) sorted by 24h transaction velocity.",
    queryParams:
      "networks=solana&reserve_in_usd_min=500&reserve_in_usd_max=10000&sort=h24_tx_count_desc&page=1",
  },
];

async function fetchCgPro(pathWithQuery: string): Promise<unknown> {
  if (!API_KEY) {
    throw new Error("COINGECKO_API_KEY is required in .env.local to capture Pro megafilter & derivatives.");
  }
  const base =
    API_TIER === "demo"
      ? "https://api.coingecko.com/api/v3"
      : "https://pro-api.coingecko.com/api/v3";
  const headers: Record<string, string> = {
    Accept: "application/json",
    [API_TIER === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key"]: API_KEY,
  };
  const res = await fetch(`${base}${pathWithQuery}`, { headers });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} on ${pathWithQuery}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

function extractMint(relId: string | undefined): string {
  if (!relId) return "";
  return relId.startsWith("solana_") ? relId.slice("solana_".length) : relId;
}

function parseMegafilterPool(
  item: {
    attributes?: {
      address?: string;
      name?: string;
      base_token_price_usd?: string | null;
      reserve_in_usd?: string | null;
      pool_created_at?: string | null;
      volume_usd?: { h24?: string | null };
      price_change_percentage?: { h24?: string | null };
      transactions?: { h24?: { buys?: number; sells?: number } };
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  },
  nowMs: number
): MegafilterPoolEntry | null {
  const a = item.attributes;
  if (!a?.address) return null;
  const dexId = item.relationships?.dex?.data?.id ?? "unknown";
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

  const buys = a.transactions?.h24?.buys ?? 0;
  const sells = a.transactions?.h24?.sells ?? 0;

  return {
    address: a.address,
    name: a.name ?? "POOL",
    dexId,
    dexName: dexId.replace(/[-_]/g, " "),
    baseTokenMint: extractMint(item.relationships?.base_token?.data?.id),
    quoteTokenMint: extractMint(item.relationships?.quote_token?.data?.id),
    baseTokenPriceUsd: Number(a.base_token_price_usd ?? 0) || 0,
    reserveUsd,
    volume24hUsd,
    txCount24h: buys + sells,
    priceChange24hPct: Number(a.price_change_percentage?.h24 ?? 0) || 0,
    poolCreatedAt: createdAt,
    ageHours,
    volToTvlRatio: Number(volToTvlRatio.toFixed(2)),
    trapFlags,
  };
}

async function main() {
  const capturedAt = new Date().toISOString();
  const nowMs = Date.now();

  const presetResults: MegafilterPresetResult[] = [];
  for (const preset of MEGAFILTER_PRESETS) {
    console.log(`Capturing Megafilter preset: ${preset.id}...`);
    const raw = (await fetchCgPro(
      `/onchain/pools/megafilter?${preset.queryParams}`
    )) as { data?: Parameters<typeof parseMegafilterPool>[0][] };
    const pools = (raw.data ?? [])
      .map((item) => parseMegafilterPool(item, nowMs))
      .filter((p): p is MegafilterPoolEntry => p !== null);
    console.log(`  -> ${pools.length} pools`);
    presetResults.push({
      ...preset,
      pools,
    });
  }

  const megafilterOut = path.resolve(
    process.cwd(),
    "fixtures/megafilter-snapshot.json"
  );
  const mfBundle: MegafilterSnapshotBundle = {
    schemaVersion: "1.0.0",
    capturedAt,
    sourceEndpoint: "/onchain/pools/megafilter",
    presets: presetResults,
  };
  fs.writeFileSync(megafilterOut, JSON.stringify(mfBundle, null, 2), "utf-8");
  console.log(`Saved ${megafilterOut}`);

  // Derivatives snapshot
  console.log("Capturing CoinGecko Derivatives perpetual tickers...");
  const rawDeriv = (await fetchCgPro(
    "/derivatives?include_tickers=unexpired"
  )) as Array<{
    market?: string;
    symbol?: string;
    index_id?: string | null;
    price?: string | number | null;
    basis?: number | null;
    spread?: number | null;
    funding_rate?: number | null;
    open_interest?: number | null;
    volume_24h?: number | null;
    contract_type?: string | null;
    last_traded_at?: number | null;
  }>;

  const tickers: DerivativeTickerSnapshot[] = (Array.isArray(rawDeriv)
    ? rawDeriv
    : []
  )
    .filter(
      (d) =>
        d.contract_type === "perpetual" &&
        typeof d.index_id === "string" &&
        d.index_id.length > 0 &&
        typeof d.open_interest === "number" &&
        d.open_interest > 0
    )
    .map((d) => ({
      market: d.market ?? "Unknown",
      symbol: d.symbol ?? "",
      indexId: (d.index_id ?? "").toUpperCase(),
      priceUsd: Number(d.price ?? 0) || 0,
      basisPct: Number(d.basis ?? 0) || 0,
      spreadPct: Number(d.spread ?? 0) || 0,
      fundingRate8hPct: Number(d.funding_rate ?? 0) || 0,
      openInterestUsd: Number(d.open_interest ?? 0) || 0,
      volume24hUsd: Number(d.volume_24h ?? 0) || 0,
      lastTradedAt: Number(d.last_traded_at ?? 0) || 0,
    }))
    .sort((a, b) => b.openInterestUsd - a.openInterestUsd)
    .slice(0, 600);

  const derivOut = path.resolve(
    process.cwd(),
    "fixtures/derivatives-snapshot.json"
  );
  const derivBundle: DerivativesSnapshotBundle = {
    schemaVersion: "1.0.0",
    capturedAt,
    sourceEndpoint: "/derivatives?include_tickers=unexpired",
    tickers,
  };
  fs.writeFileSync(derivOut, JSON.stringify(derivBundle, null, 2), "utf-8");
  console.log(`Saved ${derivOut} (${tickers.length} perpetual tickers)`);
}

main().catch((err) => {
  console.error("Extras capture failed:", err);
  process.exit(1);
});
