import { NextRequest, NextResponse } from "next/server";
import { SOL_MINT } from "@/core/config";
import {
  fetchBatchSolanaPrices,
  fetchLiveTrendingSolanaPools,
  getCoinGeckoSourceStatus,
} from "@/lib/coingecko/client";
import { getMegafilterPools } from "@/lib/coingecko/megafilter";
import { checkIpRateLimit } from "@/lib/coingecko/rate-limiter";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const clientIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const rate = checkIpRateLimit(clientIp, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const cgStatus = getCoinGeckoSourceStatus();

  try {
    const [trending, prices] = await Promise.all([
      fetchLiveTrendingSolanaPools(),
      fetchBatchSolanaPrices([SOL_MINT], { apiCalls: 0 }),
    ]);

    return NextResponse.json({
      capturedAt: trending.capturedAt,
      sourceMode: cgStatus.hasApiKey ? "live-pro" : "public-live",
      endpoint: "/onchain/networks/solana/trending_pools",
      solPriceUsd: prices[SOL_MINT]?.priceUsd ?? null,
      pools: trending.pools,
    });
  } catch {
    const snap = await getMegafilterPools({
      presetId: "deep-leaders",
      live: false,
    });
    return NextResponse.json({
      capturedAt: snap.capturedAt,
      sourceMode: "snapshot-fallback",
      endpoint: "/onchain/pools/megafilter (Snapshot)",
      solPriceUsd: null,
      pools: snap.pools.slice(0, 12).map((p) => ({
        address: p.address,
        name: p.name,
        dexId: p.dexId,
        dexName: p.dexName,
        baseTokenMint: p.baseTokenMint,
        quoteTokenMint: p.quoteTokenMint,
        baseTokenSymbol: p.baseTokenSymbol || p.name.split("/")[0]?.trim() || "TOKEN",
        quoteTokenSymbol: p.quoteTokenSymbol || p.name.split("/")[1]?.trim() || "QUOTE",
        baseTokenLogoUrl: p.baseTokenLogoUrl ?? null,
        quoteTokenLogoUrl: p.quoteTokenLogoUrl ?? null,
        priceUsd: p.baseTokenPriceUsd,
        priceChange24hPct: p.priceChange24hPct,
        reserveUsd: p.reserveUsd,
        volume24hUsd: p.volume24hUsd,
        txCount24h: p.txCount24h,
        volToTvlRatio: p.volToTvlRatio,
      })),
    });
  }
}
