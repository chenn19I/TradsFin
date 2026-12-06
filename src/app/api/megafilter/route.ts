import { NextRequest, NextResponse } from "next/server";
import { getCoinGeckoSourceStatus } from "@/lib/coingecko/client";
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

  const presetId = req.nextUrl.searchParams.get("preset") || "mirage-traps";
  const dexFilter = req.nextUrl.searchParams.get("dex") || "all";
  const liveParam = req.nextUrl.searchParams.get("live");
  const explicitLive = liveParam === "true";
  const live =
    liveParam === "true"
      ? true
      : liveParam === "false"
      ? false
      : getCoinGeckoSourceStatus().hasApiKey;

  try {
    const res = await getMegafilterPools({ presetId, live, dexFilter });
    return NextResponse.json(res);
  } catch (err) {
    if (live && !explicitLive) {
      const fallback = await getMegafilterPools({
        presetId,
        live: false,
        dexFilter,
      });
      return NextResponse.json(fallback);
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to fetch Megafilter pools.",
      },
      { status: 500 }
    );
  }
}
