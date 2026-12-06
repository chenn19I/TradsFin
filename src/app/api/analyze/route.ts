import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_ASSUMPTIONS, MAX_ANALYZED_POSITIONS } from "@/core/config";
import { evaluatePortfolio } from "@/core/models";
import { isValidSolanaAddress } from "@/core/solana-parser";
import type { HoldingInput, RawTokenSnapshot } from "@/core/types";
import { sharedCache } from "@/lib/coingecko/cache";
import {
  fetchLiveTokenSnapshots,
  getCoinGeckoSourceStatus,
} from "@/lib/coingecko/client";
import { checkIpRateLimit } from "@/lib/coingecko/rate-limiter";
import {
  fetchJupiterCrossCheck,
  type JupiterCrossCheckQuote,
} from "@/lib/jupiter/crosscheck";
import { AnalyzeRequestSchema } from "@/lib/coingecko/schemas";
import { loadDemoSnapshotBundle } from "@/lib/snapshots/demo-loader";
import { fetchSolanaWalletHoldings } from "@/lib/solana/rpc";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const clientIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const rate = checkIpRateLimit(clientIp);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.`,
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = AnalyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid request parameters.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { mode, presetId, walletAddress, manualHoldings, includeJupiterCheck } =
    parsed.data;
  const bundle = loadDemoSnapshotBundle();
  const cgStatus = getCoinGeckoSourceStatus();
  const effectiveMode =
    mode === "auto" ? (cgStatus.hasApiKey ? "live" : "demo") : mode;
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const nowIso = new Date().toISOString();

  try {
    // 1. DEMO SNAPSHOT MODE (0 API calls, 0 keys, 100% real captured market snapshots)
    if (effectiveMode === "demo" && !walletAddress) {
      let holdings: HoldingInput[] = [];
      let nftCount = 0;
      let label = "Manual Hypothetical Basket (Snapshot Prices)";
      const snapshots: Record<string, RawTokenSnapshot> = {};

      if (manualHoldings && manualHoldings.length > 0) {
        for (const h of manualHoldings) {
          if (!isValidSolanaAddress(h.mint)) {
            return NextResponse.json(
              { error: `Invalid Solana mint address: ${h.mint}` },
              { status: 400 }
            );
          }
        }
        holdings = manualHoldings.map((h) => ({
          mint: h.mint,
          symbolHint: h.symbolHint,
          amount: h.amount,
          amountFormatted: h.amount.toString(),
          isToken2022: bundle.tokens[h.mint]?.isToken2022,
          hasTransferFeeExtension:
            bundle.tokens[h.mint]?.hasTransferFeeExtension,
          transferFeeBps: bundle.tokens[h.mint]?.transferFeeBps,
        }));
        for (const h of holdings) {
          if (bundle.tokens[h.mint]) {
            snapshots[h.mint] = bundle.tokens[h.mint];
          }
        }
      } else {
        const chosen =
          bundle.presets.find((p) => p.id === presetId) ?? bundle.presets[0];
        if (!chosen) {
          return NextResponse.json(
            { error: "No demo presets configured." },
            { status: 500 }
          );
        }
        holdings = chosen.holdings;
        nftCount = chosen.nftCount;
        label = chosen.walletLabel;
        for (const h of holdings) {
          if (bundle.tokens[h.mint]) {
            snapshots[h.mint] = bundle.tokens[h.mint];
          }
        }
      }

      const valuation = evaluatePortfolio({
        holdings,
        snapshots,
        assumptions: DEFAULT_ASSUMPTIONS,
        mode: "demo",
        nowIso,
        capturedAt: bundle.capturedAt,
        externalNftCount: nftCount,
      });

      return NextResponse.json({
        mode: "demo",
        label,
        capturedAt: bundle.capturedAt,
        holdings,
        nftCount,
        snapshots,
        valuation,
        jupiterQuotes: {} as Record<string, JupiterCrossCheckQuote>,
        telemetry: {
          apiCallsMade: 0,
          tier: "snapshot",
        },
      });
    }

    // 2. LIVE MODE (Solana RPC or Preset Basket + CoinGecko Pro API strictly server-side)
    let holdings: HoldingInput[] = [];
    let nftCount = 0;
    let label = "Live Manual Basket";
    let rpcLabel = cgStatus.hasApiKey ? "CoinGecko Pro Live" : "CoinGecko Public";
    let isPresetLive = false;

    if (walletAddress) {
      const trimmed = walletAddress.trim();
      if (!isValidSolanaAddress(trimmed)) {
        return NextResponse.json(
          { error: "Invalid Solana Base58 wallet address." },
          { status: 400 }
        );
      }
      const walletRes = await fetchSolanaWalletHoldings(trimmed);
      holdings = walletRes.holdings;
      nftCount = walletRes.nftCount;
      label = walletRes.walletAddress;
      rpcLabel = walletRes.rpcEndpointLabel;
    } else if (manualHoldings && manualHoldings.length > 0) {
      for (const h of manualHoldings) {
        if (!isValidSolanaAddress(h.mint)) {
          return NextResponse.json(
            { error: `Invalid Solana mint address: ${h.mint}` },
            { status: 400 }
          );
        }
      }
      holdings = manualHoldings.map((h) => ({
        mint: h.mint,
        symbolHint: h.symbolHint,
        amount: h.amount,
        amountFormatted: h.amount.toString(),
        isToken2022: bundle.tokens[h.mint]?.isToken2022,
        hasTransferFeeExtension: bundle.tokens[h.mint]?.hasTransferFeeExtension,
        transferFeeBps: bundle.tokens[h.mint]?.transferFeeBps,
      }));
    } else {
      const chosen =
        bundle.presets.find((p) => p.id === presetId) ?? bundle.presets[0];
      if (!chosen) {
        return NextResponse.json(
          { error: "No presets configured." },
          { status: 500 }
        );
      }
      isPresetLive = true;
      const cacheKey = `analyze:live:preset:${chosen.id}`;
      if (!forceRefresh) {
        const cachedPreset = sharedCache.get<Record<string, unknown>>(cacheKey);
        if (cachedPreset) {
          return NextResponse.json(cachedPreset);
        }
      }
      holdings = chosen.holdings;
      nftCount = chosen.nftCount;
      label = chosen.name;
    }

    const hints: Record<
      string,
      {
        symbolHint?: string;
        isToken2022?: boolean;
        hasTransferFeeExtension?: boolean;
        transferFeeBps?: number | null;
      }
    > = {};
    for (const h of holdings) {
      const ref = bundle.tokens[h.mint];
      hints[h.mint] = {
        symbolHint: h.symbolHint || ref?.symbol,
        isToken2022: h.isToken2022 ?? ref?.isToken2022,
        hasTransferFeeExtension:
          h.hasTransferFeeExtension ?? ref?.hasTransferFeeExtension,
        transferFeeBps: h.transferFeeBps ?? ref?.transferFeeBps,
      };
    }

    try {
      // Analyze top 50 positions to protect API quota (PRD §10)
      const mintsToFetch = holdings.slice(0, MAX_ANALYZED_POSITIONS).map((h) => h.mint);
      const liveData =
        mintsToFetch.length > 0
          ? await fetchLiveTokenSnapshots(mintsToFetch, hints)
          : {
              snapshots: {},
              apiCallsMade: 0,
              tier: cgStatus.tier,
            };

      const valuation = evaluatePortfolio({
        holdings,
        snapshots: liveData.snapshots,
        assumptions: DEFAULT_ASSUMPTIONS,
        mode: "live",
        nowIso,
        capturedAt: nowIso,
        externalNftCount: nftCount,
      });

      const jupiterQuotes: Record<string, JupiterCrossCheckQuote> = {};
      const shouldCheckJupiter =
        includeJupiterCheck !== undefined ? includeJupiterCheck : isPresetLive;
      if (shouldCheckJupiter && valuation.valuedPositions.length > 0) {
        const topCandidates = valuation.valuedPositions.slice(0, 3);
        await Promise.all(
          topCandidates.map(async (pos) => {
            const snap = liveData.snapshots[pos.mint];
            if (!snap || !pos.priceUsd) return;
            const q = await fetchJupiterCrossCheck({
              mint: pos.mint,
              decimals: snap.decimals,
              amount: pos.amount,
              spotPriceUsd: pos.priceUsd,
            });
            if (q) {
              jupiterQuotes[pos.mint] = q;
            }
          })
        );
      }

      const payload = {
        mode: "live" as const,
        label,
        capturedAt: nowIso,
        holdings,
        nftCount,
        snapshots: liveData.snapshots,
        valuation,
        jupiterQuotes,
        telemetry: {
          apiCallsMade: liveData.apiCallsMade,
          tier: liveData.tier,
          rpcHost: rpcLabel,
        },
      };

      if (isPresetLive) {
        const chosenId =
          bundle.presets.find((p) => p.id === presetId)?.id ??
          bundle.presets[0].id;
        sharedCache.set(`analyze:live:preset:${chosenId}`, payload, 60_000);
      }

      return NextResponse.json(payload);
    } catch (liveErr) {
      if (!isPresetLive) {
        throw liveErr;
      }
      // Resilient fallback to captured real snapshot if upstream Pro call fails transiently
      const chosen =
        bundle.presets.find((p) => p.id === presetId) ?? bundle.presets[0];
      const fallbackSnaps: Record<string, RawTokenSnapshot> = {};
      for (const h of chosen.holdings) {
        if (bundle.tokens[h.mint]) {
          fallbackSnaps[h.mint] = bundle.tokens[h.mint];
        }
      }
      const fallbackVal = evaluatePortfolio({
        holdings: chosen.holdings,
        snapshots: fallbackSnaps,
        assumptions: DEFAULT_ASSUMPTIONS,
        mode: "demo",
        nowIso,
        capturedAt: bundle.capturedAt,
        externalNftCount: chosen.nftCount,
      });
      return NextResponse.json({
        mode: "demo",
        label: chosen.name,
        capturedAt: bundle.capturedAt,
        holdings: chosen.holdings,
        nftCount: chosen.nftCount,
        snapshots: fallbackSnaps,
        valuation: fallbackVal,
        jupiterQuotes: {} as Record<string, JupiterCrossCheckQuote>,
        telemetry: {
          apiCallsMade: 0,
          tier: "snapshot-fallback",
        },
      });
    }
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Unexpected failure evaluating portfolio.",
      },
      { status: 500 }
    );
  }
}
