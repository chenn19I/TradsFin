import type { Assumptions } from "./config";
import { SOL_MINT } from "./config";
import { computeDaysToExit, computeModelA, evaluatePortfolio } from "./models";
import type {
  DataMode,
  PortfolioValuation,
  PositionValuation,
  RawTokenSnapshot,
  StressPositionDelta,
  StressResult,
  StressScenario,
  TwapEscapePlan,
  TwapSlice,
  WhaleRaceResult,
  WhaleRaceStep,
} from "./types";

export const PRESET_STRESS_SCENARIOS: StressScenario[] = [
  {
    id: "sol-crash-30",
    name: "SOL -30% Flash Crash",
    description:
      "SOL drops 30%, directly shrinking USD depth of SOL-paired pools and driving volatility 1.65x higher.",
    solDropPct: 0.3,
    liquidityDropPct: 0.15,
    volatilityMultiplier: 1.65,
    volumeDropPct: 0.2,
    rwaLiquidityFreezePct: 0.1,
  },
  {
    id: "lp-exodus-50",
    name: "LP Exodus (-50% TVL)",
    description:
      "Half of decentralized LPs pull liquidity simultaneously while market volume slows 35%.",
    solDropPct: 0.1,
    liquidityDropPct: 0.5,
    volatilityMultiplier: 1.4,
    volumeDropPct: 0.35,
    rwaLiquidityFreezePct: 0.4,
  },
  {
    id: "vol-spike-2x",
    name: "Volatility Shock (2x Sigma)",
    description:
      "Realized daily volatility doubles, dramatically tightening Square-Root Law (Model B) safe exit capacity.",
    solDropPct: 0.15,
    liquidityDropPct: 0.1,
    volatilityMultiplier: 2.0,
    volumeDropPct: 0.25,
    rwaLiquidityFreezePct: 0.15,
  },
  {
    id: "rwa-weekend-freeze",
    name: "Weekend RWA Freeze",
    description:
      "Traditional market desks closed while on-chain RWA pools lose 70% depth and crypto volume fades 30%.",
    solDropPct: 0.05,
    liquidityDropPct: 0.2,
    volatilityMultiplier: 1.25,
    volumeDropPct: 0.3,
    rwaLiquidityFreezePct: 0.7,
  },
  {
    id: "black-swan-combo",
    name: "Black Swan Contagion",
    description:
      "Simultaneous SOL -40% crash, 55% LP flight, 2.2x volatility surge, and 50% volume evaporation.",
    solDropPct: 0.4,
    liquidityDropPct: 0.55,
    volatilityMultiplier: 2.2,
    volumeDropPct: 0.5,
    rwaLiquidityFreezePct: 0.75,
  },
];

/**
 * Pure Black Swan Contagion Simulator:
 * Clones raw snapshots and applies deterministic pool TVL / SOL-pair / OHLCV volatility & volume shocks
 * without calling any external APIs.
 */
export function runBlackSwanSimulation(params: {
  holdings: Array<{
    mint: string;
    symbolHint?: string;
    nameHint?: string;
    amount: number;
    amountFormatted?: string;
    isToken2022?: boolean;
    hasTransferFeeExtension?: boolean;
    transferFeeBps?: number | null;
    isNft?: boolean;
  }>;
  snapshots: Record<string, RawTokenSnapshot>;
  assumptions: Assumptions;
  scenario: StressScenario;
  mode: DataMode;
  nowIso: string;
  capturedAt: string;
  externalNftCount?: number;
}): StressResult {
  const {
    holdings,
    snapshots,
    assumptions,
    scenario,
    mode,
    nowIso,
    capturedAt,
    externalNftCount = 0,
  } = params;

  const normalPortfolio: PortfolioValuation = evaluatePortfolio({
    holdings,
    snapshots,
    assumptions,
    mode,
    nowIso,
    capturedAt,
    externalNftCount,
  });

  const stressedSnapshots: Record<string, RawTokenSnapshot> = {};

  for (const [mint, snap] of Object.entries(snapshots)) {
    const isSol = mint === SOL_MINT;
    const priceMultiplier = isSol ? Math.max(0.05, 1 - scenario.solDropPct) : 1;

    const stressedPools = snap.pools.map((pool) => {
      const isSolPaired =
        pool.quoteTokenMint === SOL_MINT ||
        pool.quoteTokenSymbol.toUpperCase() === "SOL" ||
        pool.quoteTokenSymbol.toUpperCase() === "WSOL";

      // Quote-side SOL crash pulls down pool USD reserve proportionally to SOL's 50% share of the pool
      const solPoolDrag = isSolPaired ? 1 - 0.5 * scenario.solDropPct : 1;
      const lpSurvival = Math.max(0.05, 1 - scenario.liquidityDropPct);
      const rwaSurvival = snap.isRwaOverride
        ? Math.max(0.05, 1 - scenario.rwaLiquidityFreezePct)
        : 1;

      return {
        ...pool,
        reserveUsd: pool.reserveUsd * solPoolDrag * lpSurvival * rwaSurvival,
        volume24hUsd: pool.volume24hUsd * Math.max(0.05, 1 - scenario.volumeDropPct),
      };
    });

    const sortedOhlcv = [...snap.ohlcv].sort((a, b) => a.timestamp - b.timestamp);
    const volScale = Math.max(0.05, 1 - scenario.volumeDropPct);
    const stressedOhlcv = sortedOhlcv.map((candle) => ({
      ...candle,
      volumeUsd: candle.volumeUsd * volScale,
    }));

    // Reconstruct daily closes sequentially so realized daily volatility scales cleanly by volatilityMultiplier
    if (sortedOhlcv.length > 1) {
      let runningClose = sortedOhlcv[0].close;
      for (let i = 1; i < sortedOhlcv.length; i += 1) {
        const prev = sortedOhlcv[i - 1].close;
        const curr = sortedOhlcv[i].close;
        const logRet = prev > 0 && curr > 0 ? Math.log(curr / prev) : 0;
        runningClose = Math.max(
          1e-12,
          runningClose * Math.exp(logRet * scenario.volatilityMultiplier)
        );
        stressedOhlcv[i] = {
          ...stressedOhlcv[i],
          close: runningClose,
        };
      }
    }

    stressedSnapshots[mint] = {
      ...snap,
      priceUsd: snap.priceUsd !== null ? snap.priceUsd * priceMultiplier : null,
      pools: stressedPools,
      ohlcv: stressedOhlcv,
    };
  }

  const stressedPortfolio = evaluatePortfolio({
    holdings,
    snapshots: stressedSnapshots,
    assumptions,
    mode,
    nowIso,
    capturedAt,
    externalNftCount,
  });

  const stressedMap = new Map<string, PositionValuation>();
  for (const p of stressedPortfolio.valuedPositions) {
    stressedMap.set(p.mint, p);
  }
  const unvaluedMap = new Map<string, PositionValuation>();
  for (const p of stressedPortfolio.unvaluedPositions) {
    unvaluedMap.set(p.mint, p);
  }

  const positionDeltas: StressPositionDelta[] = normalPortfolio.valuedPositions.map(
    (norm) => {
      const stressed = stressedMap.get(norm.mint);
      const normExit = norm.exitValueLowUsd ?? 0;
      const stressedExit = stressed?.exitValueLowUsd ?? 0;
      const becameGated = !stressed && unvaluedMap.has(norm.mint);

      return {
        mint: norm.mint,
        symbol: norm.symbol,
        normalExitLowUsd: normExit,
        stressedExitLowUsd: stressedExit,
        deltaExitUsd: Math.max(0, normExit - stressedExit),
        normalDays: norm.daysToExit ?? 0,
        stressedDays: stressed?.daysToExit ?? 9999,
        stressedBecameGated: becameGated,
      };
    }
  );

  positionDeltas.sort((a, b) => b.deltaExitUsd - a.deltaExitUsd);

  const newlyGatedCount = positionDeltas.filter((d) => d.stressedBecameGated).length;
  const additionalHaircutUsd = Math.max(
    0,
    normalPortfolio.totalExitValueLowUsd - stressedPortfolio.totalExitValueLowUsd
  );
  const exitDropPct =
    normalPortfolio.totalExitValueLowUsd > 0
      ? (additionalHaircutUsd / normalPortfolio.totalExitValueLowUsd) * 100
      : 0;

  return {
    scenario,
    normalPortfolio,
    stressedPortfolio,
    additionalHaircutUsd,
    exitDropPct,
    newlyGatedCount,
    positionDeltas,
  };
}

/**
 * Whale Race Simulator:
 * Models sequential constant-product pool reserve depletion if Top Holders exit ahead of you.
 * Uses real CoinGecko `top10Pct` concentration when available; falls back to an explicit
 * pool-share heuristic (2.5% of eligible liquidity per whale) with clear disclosure.
 */
export function runWhaleRaceSimulation(params: {
  position: PositionValuation;
  assumptions: Assumptions;
  whaleSellFraction?: number;
}): WhaleRaceResult {
  const { position, assumptions, whaleSellFraction = 0.25 } = params;
  const Q = position.markValueUsd ?? 0;
  const L = position.liquidityUsd;
  const fee = position.effectiveFeePct / 100;

  const top10Pct = position.holderInfo?.top10Pct ?? null;
  const dataBackedByHoldersApi =
    top10Pct !== null && Number.isFinite(top10Pct) && top10Pct > 0;

  // Estimate average whale sell size if Top 10 sell `whaleSellFraction` of their holdings,
  // or conservatively scale relative to pool depth if token market cap isn't present.
  // Because circulating mcap may exceed pool TVL, each top whale typically moves ~0.25-0.6x pool reserve L/2.
  const singleWhaleSellUsd =
    L <= 0
      ? 0
      : dataBackedByHoldersApi && top10Pct !== null
      ? Math.max(L * 0.12, (L * (top10Pct / 100) * whaleSellFraction) * 1.4)
      : L * 0.15;

  const scenarios = [
    {
      orderLabel: "1st Out (You Exit First)",
      subtitle: "Untapped pool reserve depth before competing whale exits",
      priorSellUsd: 0,
    },
    {
      orderLabel: "Behind 1 Top Whale",
      subtitle: "One large holder dumps into the pool immediately before your order",
      priorSellUsd: singleWhaleSellUsd,
    },
    {
      orderLabel: "Behind Top 3 Whales",
      subtitle: "Sequential panic cascade from three large holders depleting USD quote side",
      priorSellUsd: singleWhaleSellUsd * 3,
    },
  ];

  let baselineExitUsd = 0;

  const steps: WhaleRaceStep[] = scenarios.map((sc, idx) => {
    // In constant-product x*y=k with initial USD reserve R_usd = L/2:
    // Selling priorSellUsd worth of base token extracts USD from R_usd, leaving
    // remaining pool liquidity proportional to (R_usd / (R_usd + priorSellUsd))^2 for deep slippage!
    // Even conservatively: new USD reserve R_after = R_initial * (R_initial / (R_initial + priorSellUsd))
    const initialR = L / 2;
    const effectiveR =
      initialR <= 0
        ? 0
        : sc.priorSellUsd <= 0
        ? initialR
        : (initialR * initialR) / (initialR + sc.priorSellUsd);

    const effectiveLiquidityUsd = effectiveR * 2;
    const impact = computeModelA(Q, effectiveLiquidityUsd);
    const exitUsd = Math.max(0, Q * (1 - Math.min(1, impact + fee)));

    if (idx === 0) {
      baselineExitUsd = exitUsd;
    }

    return {
      orderLabel: sc.orderLabel,
      subtitle: sc.subtitle,
      priorSellUsd: sc.priorSellUsd,
      effectiveLiquidityUsd,
      yourImpactPct: impact * 100,
      yourExitUsd: exitUsd,
      extraLossVsFirstUsd: Math.max(0, baselineExitUsd - exitUsd),
    };
  });

  return {
    mint: position.mint,
    symbol: position.symbol,
    top10HolderPct: top10Pct,
    estimatedTopWhaleBagUsd: singleWhaleSellUsd > 0 ? singleWhaleSellUsd : null,
    dataBackedByHoldersApi,
    steps,
    disclaimer: dataBackedByHoldersApi
      ? `Sequential constant-product simulation anchored to CoinGecko Top-10 holder concentration (${top10Pct?.toFixed(1)}%) and current eligible pool TVL.`
      : "Holder distribution API unavailable for this token — using conservative heuristic whale clip (15% of pool TVL per whale) under constant-product reserve depletion.",
  };
}

/**
 * Generates an actionable TWAP Escape Plan splitting a large position into clips <= Q_max
 * spaced by daily participation limits, showing estimated slippage savings vs a single-shot dump.
 */
export function generateTwapEscapePlan(
  position: PositionValuation,
  assumptions: Assumptions
): TwapEscapePlan {
  const Q = position.markValueUsd ?? 0;
  const maxSafe = position.maxSafeSizeUsd ?? 0;
  const singleShotExit = position.exitValueLowUsd ?? Q;
  const fee = position.effectiveFeePct / 100;

  if (Q <= 0 || maxSafe <= 0 || Q <= maxSafe) {
    return {
      mint: position.mint,
      symbol: position.symbol,
      positionMarkUsd: Q,
      maxSafeClipUsd: maxSafe,
      recommendedTranches: 1,
      intervalDays: 0,
      totalPlanDays: 0,
      singleShotExitUsd: singleShotExit,
      twapExpectedExitUsd: singleShotExit,
      estimatedSlippageSavedUsd: 0,
      slices:
        Q > 0
          ? [
              {
                trancheIndex: 1,
                dayOffset: 0,
                clipUsd: Q,
                estimatedImpactPct: position.slippageConservativePct ?? 0,
                estimatedProceedsUsd: singleShotExit,
              },
            ]
          : [],
      note:
        Q <= maxSafe
          ? "Position already fits inside your Max Safe Size threshold — single-clip execution stays within target impact."
          : "Insufficient pool capacity to schedule safe tranches.",
    };
  }

  const rawTranches = Math.ceil(Q / maxSafe);
  const recommendedTranches = Math.min(24, Math.max(2, rawTranches));
  const clipUsd = Q / recommendedTranches;

  const { days: totalDays } = computeDaysToExit(
    Q,
    position.medianVolumeUsd,
    assumptions.participationRate,
    assumptions.volumeHaircut
  );
  const clampedTotalDays = Math.min(365, Math.max(1, totalDays));
  const intervalDays = clampedTotalDays / recommendedTranches;

  // Under TWAP spaced to let arb replenish pool depth, each slice incurs slice-level impact
  const sliceImpact = Math.max(
    computeModelA(clipUsd, position.liquidityUsd),
    position.slippageModelBPct !== null
      ? Math.min(
          1,
          assumptions.kMultiplier *
            position.dailyVolatility *
            Math.sqrt(
              clipUsd / Math.max(1, position.medianVolumeUsd)
            )
        )
      : 0
  );

  // Add realistic 15% partial permanent-impact carryover across slices so TWAP isn't overly rosy
  const effectiveSliceImpact = Math.min(1, sliceImpact * 1.15);
  const sliceProceeds = Math.max(
    0,
    clipUsd * (1 - Math.min(1, effectiveSliceImpact + fee))
  );

  const slices: TwapSlice[] = [];
  for (let i = 0; i < recommendedTranches; i += 1) {
    slices.push({
      trancheIndex: i + 1,
      dayOffset: Number((i * intervalDays).toFixed(2)),
      clipUsd,
      estimatedImpactPct: effectiveSliceImpact * 100,
      estimatedProceedsUsd: sliceProceeds,
    });
  }

  const twapExpectedExitUsd = Math.max(
    singleShotExit,
    slices.reduce((sum, s) => sum + s.estimatedProceedsUsd, 0)
  );
  const estimatedSlippageSavedUsd = Math.max(
    0,
    twapExpectedExitUsd - singleShotExit
  );

  return {
    mint: position.mint,
    symbol: position.symbol,
    positionMarkUsd: Q,
    maxSafeClipUsd: maxSafe,
    recommendedTranches,
    intervalDays: Number(intervalDays.toFixed(2)),
    totalPlanDays: Number(clampedTotalDays.toFixed(1)),
    singleShotExitUsd: singleShotExit,
    twapExpectedExitUsd,
    estimatedSlippageSavedUsd,
    slices,
    note: "Assumes arbitrageurs restore ~85% of transient pool depth between spaced tranches; permanent impact drift remains unhedged.",
  };
}
