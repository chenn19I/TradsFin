import { NextResponse } from "next/server";
import {
  fetchBatchMultiTokenMeta,
  fetchBatchSolanaPrices,
  getCoinGeckoSourceStatus,
  sanitizeImageUrl,
  type BatchPriceEntry,
  type MultiTokenMetaItem,
} from "@/lib/coingecko/client";
import { loadDemoSnapshotBundle } from "@/lib/snapshots/demo-loader";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const bundle = loadDemoSnapshotBundle();
  const cgStatus = getCoinGeckoSourceStatus();

  let livePrices: Record<string, BatchPriceEntry> = {};
  let liveMeta: Record<string, MultiTokenMetaItem> = {};

  if (cgStatus.hasApiKey) {
    try {
      const mints = Object.keys(bundle.tokens);
      const telemetry = { apiCalls: 0 };
      [livePrices, liveMeta] = await Promise.all([
        fetchBatchSolanaPrices(mints, telemetry),
        fetchBatchMultiTokenMeta(mints, telemetry),
      ]);
    } catch {
      // Fallback cleanly to fixture prices/icons if live batch fails
    }
  }

  const tokenDirectory = Object.values(bundle.tokens).map((t) => {
    const lp = livePrices[t.mint];
    const lm = liveMeta[t.mint];
    const fixtureLiquidity = t.pools.reduce((s, p) => s + p.reserveUsd, 0);
    const liveReserve =
      lm && lm.totalReserveUsd > 0 && lm.totalReserveUsd < 500_000_000
        ? lm.totalReserveUsd
        : fixtureLiquidity;

    return {
      mint: t.mint,
      symbol: lm?.symbol || t.symbol,
      name: lm?.name || t.name,
      logoUrl:
        sanitizeImageUrl(lm?.logoUrl) ?? sanitizeImageUrl(t.logoUrl) ?? null,
      priceUsd: lp?.priceUsd ?? lm?.priceUsd ?? t.priceUsd,
      priceChange24hPct: lp?.priceChange24hPct ?? null,
      volume24hUsd: lm?.volume24hUsd ?? null,
      poolsCount: t.pools.length,
      liquidityUsd: liveReserve,
      isRwaOverride: Boolean(t.isRwaOverride),
      isToken2022: Boolean(t.isToken2022),
      tradesCount: t.trades.length,
    };
  });

  return NextResponse.json({
    capturedAt: bundle.capturedAt,
    liveAvailable: cgStatus.hasApiKey,
    tier: cgStatus.tier,
    sourceNote: bundle.sourceNote,
    presets: bundle.presets,
    tokenDirectory,
  });
}
