import { NextResponse } from "next/server";
import { getCoinGeckoSourceStatus } from "@/lib/coingecko/client";
import { loadDemoSnapshotBundle } from "@/lib/snapshots/demo-loader";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const cgStatus = getCoinGeckoSourceStatus();
  const bundle = loadDemoSnapshotBundle();

  return NextResponse.json({
    ok: true,
    service: "tradsfin",
    coingeckoTier: cgStatus.tier,
    hasServerApiKey: cgStatus.hasApiKey,
    snapshotCapturedAt: bundle.capturedAt,
    snapshotTokenCount: Object.keys(bundle.tokens).length,
    presetCount: bundle.presets.length,
  });
}
