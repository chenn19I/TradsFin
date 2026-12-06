import { NextRequest, NextResponse } from "next/server";
import { getCoinGeckoSourceStatus } from "@/lib/coingecko/client";
import { getDerivativesTickers } from "@/lib/coingecko/derivatives";
import { checkIpRateLimit } from "@/lib/coingecko/rate-limiter";
import { getClientIp, sanitizeServerError } from "@/lib/http/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const rate = checkIpRateLimit(getClientIp(req), 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const liveParam = req.nextUrl.searchParams.get("live");
  const explicitLive = liveParam === "true";
  const live =
    liveParam === "true"
      ? true
      : liveParam === "false"
      ? false
      : getCoinGeckoSourceStatus().hasApiKey;

  try {
    const res = await getDerivativesTickers(live);
    return NextResponse.json(res);
  } catch (err) {
    if (live && !explicitLive) {
      const fallback = await getDerivativesTickers(false);
      return NextResponse.json(fallback);
    }
    return NextResponse.json(
      {
        error: sanitizeServerError(err, "Failed to fetch CoinGecko derivatives."),
      },
      { status: 500 }
    );
  }
}
