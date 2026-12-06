import { NextRequest, NextResponse } from "next/server";
import { isValidSolanaAddress } from "@/core/solana-parser";
import { TTL_MS } from "@/lib/coingecko/cache";
import {
  fetchBatchSolanaPrices,
  getCoinGeckoSourceStatus,
} from "@/lib/coingecko/client";
import { checkIpRateLimit } from "@/lib/coingecko/rate-limiter";
import { PricesRequestSchema } from "@/lib/coingecko/schemas";
import { getClientIp, sanitizeServerError } from "@/lib/http/security";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const rate = checkIpRateLimit(getClientIp(req), 40, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = PricesRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid mints payload." },
      { status: 400 }
    );
  }

  const validMints = Array.from(
    new Set(parsed.data.mints.map((m) => m.trim()).filter(isValidSolanaAddress))
  ).slice(0, 50);

  if (validMints.length === 0) {
    return NextResponse.json(
      { error: "No valid Base58 Solana mints provided." },
      { status: 400 }
    );
  }

  const cgStatus = getCoinGeckoSourceStatus();
  const capturedAt = new Date().toISOString();

  if (!cgStatus.hasApiKey) {
    return NextResponse.json({
      mode: "snapshot",
      tier: cgStatus.tier,
      prices: {},
      capturedAt,
      apiCallsMade: 0,
    });
  }

  try {
    const telemetry = { apiCalls: 0 };
    const prices = await fetchBatchSolanaPrices(validMints, telemetry, {
      ttlMs: TTL_MS.PRICE_TICK,
    });
    return NextResponse.json({
      mode: "live",
      tier: cgStatus.tier,
      prices,
      capturedAt,
      apiCallsMade: telemetry.apiCalls,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: sanitizeServerError(err, "Failed to fetch live prices."),
      },
      { status: 500 }
    );
  }
}
