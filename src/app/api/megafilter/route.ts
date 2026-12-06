import { NextRequest, NextResponse } from "next/server";
import { getCoinGeckoSourceStatus } from "@/lib/coingecko/client";
import {
  getMegafilterPools,
  MEGAFILTER_PRESET_META,
} from "@/lib/coingecko/megafilter";
import { checkIpRateLimit } from "@/lib/coingecko/rate-limiter";
import { getClientIp, sanitizeServerError } from "@/lib/http/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_DEX_FILTERS = new Set([
  "all",
  "raydium",
  "orca",
  "meteora",
  "pump",
]);

export async function GET(req: NextRequest) {
  const rate = checkIpRateLimit(getClientIp(req), 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const rawPreset = req.nextUrl.searchParams.get("preset") || "mirage-traps";
  const rawDex = req.nextUrl.searchParams.get("dex") || "all";
  const presetId =
    rawPreset in MEGAFILTER_PRESET_META ? rawPreset : "mirage-traps";
  const dexFilter = ALLOWED_DEX_FILTERS.has(rawDex) ? rawDex : "all";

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
        error: sanitizeServerError(err, "Failed to fetch Megafilter pools."),
      },
      { status: 500 }
    );
  }
}
