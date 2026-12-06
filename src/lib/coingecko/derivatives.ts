import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { DerivativeTickerSnapshot } from "@/core/basis";
import { sharedCache } from "./cache";
import { getCoinGeckoSourceStatus } from "./client";
import {
  cgAuthenticatedLimiter,
  cgPublicFallbackLimiter,
} from "./rate-limiter";

export interface DerivativesSnapshotBundle {
  schemaVersion: string;
  capturedAt: string;
  sourceEndpoint: string;
  tickers: DerivativeTickerSnapshot[];
}

const DerivativesResponseSchema = z.array(
  z.object({
    market: z.string().optional(),
    symbol: z.string().optional(),
    index_id: z.string().nullable().optional(),
    price: z.union([z.string(), z.number()]).nullable().optional(),
    basis: z.number().nullable().optional(),
    spread: z.number().nullable().optional(),
    funding_rate: z.number().nullable().optional(),
    open_interest: z.number().nullable().optional(),
    volume_24h: z.number().nullable().optional(),
    contract_type: z.string().nullable().optional(),
    last_traded_at: z.number().nullable().optional(),
  })
);

let cachedDerivFixture: DerivativesSnapshotBundle | null = null;

export function loadDerivativesSnapshot(): DerivativesSnapshotBundle {
  if (cachedDerivFixture) return cachedDerivFixture;
  const p = path.resolve(process.cwd(), "fixtures/derivatives-snapshot.json");
  cachedDerivFixture = JSON.parse(
    fs.readFileSync(p, "utf-8")
  ) as DerivativesSnapshotBundle;
  return cachedDerivFixture;
}

export async function getDerivativesTickers(live: boolean): Promise<{
  capturedAt: string;
  sourceMode: "snapshot" | "live-pro";
  endpoint: string;
  tickers: DerivativeTickerSnapshot[];
}> {
  if (!live) {
    const bundle = loadDerivativesSnapshot();
    return {
      capturedAt: bundle.capturedAt,
      sourceMode: "snapshot",
      endpoint: "/derivatives?include_tickers=unexpired (Snapshot)",
      tickers: bundle.tickers,
    };
  }

  const cacheKey = "cg:derivatives:unexpired";
  const cached = sharedCache.get<{
    capturedAt: string;
    tickers: DerivativeTickerSnapshot[];
  }>(cacheKey);

  if (cached) {
    return {
      capturedAt: cached.capturedAt,
      sourceMode: "live-pro",
      endpoint: "/derivatives?include_tickers=unexpired",
      tickers: cached.tickers,
    };
  }

  const key = process.env.COINGECKO_API_KEY?.trim() || "";
  const status = getCoinGeckoSourceStatus();
  const base = !key
    ? "https://api.coingecko.com/api/v3"
    : status.tier === "demo"
    ? "https://api.coingecko.com/api/v3"
    : "https://pro-api.coingecko.com/api/v3";

  const headers: Record<string, string> = { Accept: "application/json" };
  if (key) {
    headers[status.tier === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key"] =
      key;
  }

  const limiter =
    status.tier === "public-fallback"
      ? cgPublicFallbackLimiter
      : cgAuthenticatedLimiter;

  const rawJson = await limiter.schedule(async () => {
    const res = await fetch(`${base}/derivatives?include_tickers=unexpired`, {
      headers,
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`CoinGecko Derivatives HTTP ${res.status}`);
    }
    return res.json();
  });

  const parsed = DerivativesResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new Error("Invalid Derivatives response shape from CoinGecko.");
  }

  const capturedAt = new Date().toISOString();
  const tickers: DerivativeTickerSnapshot[] = parsed.data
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

  sharedCache.set(cacheKey, { capturedAt, tickers }, 5 * 60 * 1000);

  return {
    capturedAt,
    sourceMode: "live-pro",
    endpoint: "/derivatives?include_tickers=unexpired",
    tickers,
  };
}
