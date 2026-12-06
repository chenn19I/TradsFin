import type { OhlcvCandle, PoolSnapshot, PositionValuation } from "./types";

export interface LpRangePreset {
  id: "full" | "50" | "25" | "10";
  label: string;
  widthPct: number | null;
}

export const LP_RANGE_PRESETS: LpRangePreset[] = [
  { id: "full", label: "Full Range", widthPct: null },
  { id: "50", label: "±50% Wide", widthPct: 0.5 },
  { id: "25", label: "±25% Balanced", widthPct: 0.25 },
  { id: "10", label: "±10% Tight", widthPct: 0.1 },
];

export interface ClmmRangeMetrics {
  pStart: number;
  pEnd: number;
  pLow: number;
  pHigh: number;
  timeInRangePct: number;
  efficiency: number;
  outOfRange: boolean;
  clmmIlPct: number;
}

export interface LpPoolOpportunity {
  pool: PoolSnapshot;
  effectiveRangeMode: "FULL_RANGE_AMM" | "CONCENTRATED_CLMM";
  feeRateBps: number;
  efficiencyMultiplier: number;
  timeInRangePct: number;
  outOfRange: boolean;
  estimated30dFeeAprPct: number;
  estimated30dFeeUsd: number;
  realized30dIlPct: number;
  realized30dIlUsd: number;
  netLpVsHodlUsd: number;
  lp30dTotalValueUsd: number;
  hodl30dTotalValueUsd: number;
  breakEvenDaysForExitHaircut: number | null;
  verdict: "BEATS_EXIT_HAIRCUT" | "POSITIVE_NET_YIELD" | "IL_TRAP";
}

export interface LpRealityReport {
  mint: string;
  symbol: string;
  positionMarkUsd: number;
  instantExitFloorUsd: number;
  exitHaircutUsd: number;
  pStart: number;
  pEnd: number;
  pLow: number;
  pHigh: number;
  hodl30dValueUsd: number;
  fullRangeIlPct: number;
  pools: LpPoolOpportunity[];
  bestPool: LpPoolOpportunity | null;
  note: string;
}

/**
 * Standard Constant-Product (Full-Range) Impermanent Loss relative to HODL:
 * IL(r) = 2 * sqrt(r) / (1 + r) - 1  (always <= 0)
 */
export function computeFullRangeIL(priceRatio: number): number {
  if (!Number.isFinite(priceRatio) || priceRatio <= 0) return -1;
  return (2 * Math.sqrt(priceRatio)) / (1 + priceRatio) - 1;
}

/**
 * Exact Uniswap v3 / Orca Whirlpool / Raydium CLMM concentrated-range metrics over 30d OHLCV:
 * Computes range [P_a, P_b], actual % of days in range, capital efficiency multiplier,
 * out-of-range flag, and exact CLMM Impermanent Loss vs starting 50/50 HODL portfolio.
 */
export function computeClmmMetrics(
  ohlcv: OhlcvCandle[],
  widthPct: number | null
): ClmmRangeMetrics {
  const sorted = [...ohlcv]
    .filter((c) => Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);

  if (sorted.length < 2) {
    const p = sorted[0]?.close ?? 0;
    return {
      pStart: p,
      pEnd: p,
      pLow: 0,
      pHigh: Number.POSITIVE_INFINITY,
      timeInRangePct: sorted.length > 0 ? 100 : 0,
      efficiency: 1,
      outOfRange: false,
      clmmIlPct: 0,
    };
  }

  const pStart = sorted[0].close;
  const pEnd = sorted[sorted.length - 1].close;

  if (widthPct === null || widthPct >= 0.99) {
    return {
      pStart,
      pEnd,
      pLow: 0,
      pHigh: Number.POSITIVE_INFINITY,
      timeInRangePct: 100,
      efficiency: 1,
      outOfRange: false,
      clmmIlPct: computeFullRangeIL(pEnd / pStart) * 100,
    };
  }

  const pLow = Math.max(1e-12, pStart * (1 - widthPct));
  const pHigh = pStart * (1 + widthPct);

  const inRangeDays = sorted.filter(
    (c) => c.close >= pLow && c.close <= pHigh
  ).length;
  const timeInRangePct = (inRangeDays / sorted.length) * 100;

  const sqrtRatio = Math.sqrt(pLow / pHigh);
  const rawEff = 1 / Math.max(0.05, 1 - sqrtRatio);
  const efficiency = Math.min(8, Math.max(1, rawEff));

  // Initial concentrated liquidity normalization (V_0 = 1.0 at P_0 = pStart)
  const sqrtP0 = Math.sqrt(pStart);
  const sqrtPa = Math.sqrt(pLow);
  const sqrtPb = Math.sqrt(pHigh);

  const alpha = 1 / sqrtP0 - 1 / sqrtPb;
  const beta = sqrtP0 - sqrtPa;
  const denom = alpha * pStart + beta;
  const lv = denom > 0 ? 1 / denom : 0;

  const x0 = lv * alpha;
  const y0 = lv * beta;

  let x1 = 0;
  let y1 = 0;
  if (pEnd <= pLow) {
    x1 = lv * (1 / sqrtPa - 1 / sqrtPb);
    y1 = 0;
  } else if (pEnd >= pHigh) {
    x1 = 0;
    y1 = lv * (sqrtPb - sqrtPa);
  } else {
    const sqrtP1 = Math.sqrt(pEnd);
    x1 = lv * (1 / sqrtP1 - 1 / sqrtPb);
    y1 = lv * (sqrtP1 - sqrtPa);
  }

  const vLp = x1 * pEnd + y1;
  const vHodl = x0 * pEnd + y0;
  const il = vHodl > 0 ? (vLp - vHodl) / vHodl : 0;

  return {
    pStart,
    pEnd,
    pLow,
    pHigh,
    timeInRangePct,
    efficiency,
    outOfRange: pEnd < pLow || pEnd > pHigh,
    clmmIlPct: Math.min(0, il * 100),
  };
}

/**
 * Evaluates LP Reality Check opportunities across all eligible pools for a valued position,
 * comparing Instant Exit vs 30d HODL vs 30d LP (Fees + Realized Impermanent Loss).
 */
export function analyzeLpOpportunities(
  position: PositionValuation,
  widthPct: number | null,
  fallbackFeeRate: number
): LpRealityReport {
  const Q = position.markValueUsd ?? 0;
  const instantExitFloorUsd = position.exitValueLowUsd ?? Q;
  const exitHaircutUsd = position.haircutUsd ?? 0;

  const fullMetrics = computeClmmMetrics(position.ohlcv, null);
  const selectedMetrics = computeClmmMetrics(position.ohlcv, widthPct);

  // Value of 50% token + 50% quote USDC portfolio if held for the 30d window
  const priceRatio =
    fullMetrics.pStart > 0 ? fullMetrics.pEnd / fullMetrics.pStart : 1;
  const hodl30dValueUsd = Q * (0.5 * priceRatio + 0.5);

  const opportunities: LpPoolOpportunity[] = position.eligiblePools.map(
    (pool) => {
      const isAmmFullRangeOnly = pool.poolType === "amm";
      const metrics = isAmmFullRangeOnly ? fullMetrics : selectedMetrics;
      const effectiveRangeMode = isAmmFullRangeOnly
        ? "FULL_RANGE_AMM"
        : "CONCENTRATED_CLMM";

      const feeRate =
        pool.feeTierBps && pool.feeTierBps > 0
          ? pool.feeTierBps / 10_000
          : fallbackFeeRate;
      const feeRateBps = Math.round(feeRate * 10_000);

      const dailyPoolYieldRate =
        pool.reserveUsd > 0 ? (pool.volume24hUsd * feeRate) / pool.reserveUsd : 0;
      const effectiveDailyYieldRate =
        dailyPoolYieldRate *
        metrics.efficiency *
        (metrics.timeInRangePct / 100);

      const estimated30dFeeAprPct = effectiveDailyYieldRate * 365 * 100;
      const estimated30dFeeUsd = Q * effectiveDailyYieldRate * 30;

      const realized30dIlPct = metrics.clmmIlPct;
      const realized30dIlUsd = hodl30dValueUsd * (realized30dIlPct / 100);

      const netLpVsHodlUsd = estimated30dFeeUsd + realized30dIlUsd;
      const lp30dTotalValueUsd = Math.max(0, hodl30dValueUsd + netLpVsHodlUsd);

      const netDailyUsd = netLpVsHodlUsd / 30;
      const breakEvenDaysForExitHaircut =
        netDailyUsd > 0 && exitHaircutUsd > 0
          ? Number((exitHaircutUsd / netDailyUsd).toFixed(1))
          : null;

      let verdict: LpPoolOpportunity["verdict"] = "IL_TRAP";
      if (netLpVsHodlUsd > exitHaircutUsd && exitHaircutUsd > 0) {
        verdict = "BEATS_EXIT_HAIRCUT";
      } else if (netLpVsHodlUsd > 0) {
        verdict = "POSITIVE_NET_YIELD";
      }

      return {
        pool,
        effectiveRangeMode,
        feeRateBps,
        efficiencyMultiplier: Number(metrics.efficiency.toFixed(2)),
        timeInRangePct: Number(metrics.timeInRangePct.toFixed(1)),
        outOfRange: metrics.outOfRange,
        estimated30dFeeAprPct: Number(estimated30dFeeAprPct.toFixed(1)),
        estimated30dFeeUsd,
        realized30dIlPct: Number(realized30dIlPct.toFixed(2)),
        realized30dIlUsd,
        netLpVsHodlUsd,
        lp30dTotalValueUsd,
        hodl30dTotalValueUsd: hodl30dValueUsd,
        breakEvenDaysForExitHaircut,
        verdict,
      };
    }
  );

  opportunities.sort((a, b) => b.netLpVsHodlUsd - a.netLpVsHodlUsd);

  return {
    mint: position.mint,
    symbol: position.symbol,
    positionMarkUsd: Q,
    instantExitFloorUsd,
    exitHaircutUsd,
    pStart: selectedMetrics.pStart,
    pEnd: selectedMetrics.pEnd,
    pLow: selectedMetrics.pLow,
    pHigh: selectedMetrics.pHigh,
    hodl30dValueUsd,
    fullRangeIlPct: Number(fullMetrics.clmmIlPct.toFixed(2)),
    pools: opportunities,
    bestPool: opportunities[0] ?? null,
    note: "Simulates deploying 50/50 asset+quote value across the past 30d OHLCV trajectory using current pool TVL & 24h volume; omits future volume decay and pool-dilution from adding Q.",
  };
}
