import type { Assumptions } from "./config";
import { USDC_MINT } from "./config";
import { computeModelA, computeModelB, evaluatePortfolio } from "./models";
import type {
  DataMode,
  HoldingInput,
  PortfolioValuation,
  RawTokenSnapshot,
} from "./types";

export interface DeRiskTargets {
  /** Maximum acceptable single-position Haircut % (e.g., 5.0 = 5%) */
  maxHaircutPct: number;
  /** Maximum acceptable Days to Exit per position (e.g., 5 days) */
  maxDaysToExit: number;
}

export interface RebalanceTrim {
  mint: string;
  symbol: string;
  beforeMarkUsd: number;
  afterMarkUsd: number;
  trimUsd: number;
  trimPct: number;
  beforeHaircutPct: number;
  beforeDays: number;
  reason: string;
}

export interface DeRiskPlan {
  targets: DeRiskTargets;
  beforePortfolio: PortfolioValuation;
  afterPortfolio: PortfolioValuation;
  trims: RebalanceTrim[];
  rotatedToUsdcUsd: number;
  haircutSavedUsd: number;
  haircutDropPp: number;
  daysReduced: number;
}

function solveMaxQForHaircutTarget(params: {
  L: number;
  V: number;
  sigma: number;
  k: number;
  fee: number;
  targetHaircutFraction: number;
}): number {
  const { L, V, sigma, k, fee, targetHaircutFraction } = params;
  // Target max impact s* such that s* + fee <= targetHaircutFraction
  const targetImpact = Math.max(0.001, targetHaircutFraction - fee);
  const qA =
    L > 0 && targetImpact < 1 ? (targetImpact * (L / 2)) / (1 - targetImpact) : 0;
  const qB =
    sigma <= 0 || k <= 0
      ? Number.POSITIVE_INFINITY
      : V > 0
      ? V * (targetImpact / (k * sigma)) ** 2
      : 0;
  const solved = Math.min(qA, qB);
  // Sanity double-check monotonicity
  if (!Number.isFinite(solved) || solved < 0) return 0;
  const verifyA = computeModelA(solved, L);
  const verifyB = computeModelB(solved, V, sigma, k);
  if (Math.max(verifyA, verifyB) + fee > targetHaircutFraction + 1e-4) {
    return solved * 0.95;
  }
  return solved;
}

/**
 * Pure deterministic Auto-De-Risk Rebalance Optimizer:
 * Identifies positions breaching target Haircut % or Days to Exit caps,
 * computes exact USD trims rotated into liquid USDC, and re-evaluates the portfolio.
 */
export function computeDeRiskPlan(params: {
  holdings: HoldingInput[];
  snapshots: Record<string, RawTokenSnapshot>;
  assumptions: Assumptions;
  targets: DeRiskTargets;
  mode: DataMode;
  nowIso: string;
  capturedAt: string;
  externalNftCount?: number;
}): DeRiskPlan {
  const {
    holdings,
    snapshots,
    assumptions,
    targets,
    mode,
    nowIso,
    capturedAt,
    externalNftCount = 0,
  } = params;

  const beforePortfolio = evaluatePortfolio({
    holdings,
    snapshots,
    assumptions,
    mode,
    nowIso,
    capturedAt,
    externalNftCount,
  });

  const trimByMint = new Map<string, RebalanceTrim>();
  let rotatedToUsdcUsd = 0;

  for (const pos of beforePortfolio.valuedPositions) {
    if (pos.isLiquidReference) continue;
    const Q = pos.markValueUsd ?? 0;
    if (Q <= 0) continue;

    const currentHaircutPct = pos.haircutPct ?? 0;
    const currentDays = pos.daysToExit ?? 0;

    const breachesHaircut = currentHaircutPct > targets.maxHaircutPct;
    const breachesDays = currentDays > targets.maxDaysToExit;

    if (!breachesHaircut && !breachesDays) continue;

    const maxQHaircut = solveMaxQForHaircutTarget({
      L: pos.liquidityUsd,
      V: pos.medianVolumeUsd,
      sigma: pos.dailyVolatility,
      k: assumptions.kMultiplier,
      fee: pos.effectiveFeePct / 100,
      targetHaircutFraction: targets.maxHaircutPct / 100,
    });

    const dailyCapacity =
      assumptions.participationRate *
      pos.medianVolumeUsd *
      Math.max(0, 1 - assumptions.volumeHaircut);
    const maxQDays =
      dailyCapacity > 0 ? (dailyCapacity * targets.maxDaysToExit) / 0.9 : 0;

    const keepUsd = Math.min(Q, Math.max(0, Math.min(maxQHaircut, maxQDays)));
    const trimUsd = Math.max(0, Q - keepUsd);

    if (trimUsd < 1) continue;

    rotatedToUsdcUsd += trimUsd;

    const reasonParts: string[] = [];
    if (breachesHaircut) {
      reasonParts.push(
        `Haircut ${currentHaircutPct.toFixed(1)}% > ${targets.maxHaircutPct.toFixed(1)}%`
      );
    }
    if (breachesDays) {
      reasonParts.push(
        `Exit ${currentDays.toFixed(1)}d > ${targets.maxDaysToExit}d`
      );
    }

    trimByMint.set(pos.mint, {
      mint: pos.mint,
      symbol: pos.symbol,
      beforeMarkUsd: Q,
      afterMarkUsd: keepUsd,
      trimUsd,
      trimPct: (trimUsd / Q) * 100,
      beforeHaircutPct: currentHaircutPct,
      beforeDays: currentDays,
      reason: reasonParts.join(" · "),
    });
  }

  // Construct rebalanced holdings + rotate trimmed USD into USDC
  const nextHoldings: HoldingInput[] = [];
  let usdcFound = false;
  const usdcPrice = snapshots[USDC_MINT]?.priceUsd ?? 1.0;
  const usdcAddedQty = usdcPrice > 0 ? rotatedToUsdcUsd / usdcPrice : rotatedToUsdcUsd;

  for (const h of holdings) {
    if (h.mint === USDC_MINT) {
      usdcFound = true;
      const newAmt = h.amount + usdcAddedQty;
      nextHoldings.push({
        ...h,
        amount: newAmt,
        amountFormatted: newAmt.toFixed(2),
      });
      continue;
    }

    const trim = trimByMint.get(h.mint);
    if (!trim) {
      nextHoldings.push(h);
      continue;
    }

    const keepRatio =
      trim.beforeMarkUsd > 0 ? trim.afterMarkUsd / trim.beforeMarkUsd : 1;
    const newAmt = Math.max(0, h.amount * keepRatio);
    if (newAmt > 0) {
      nextHoldings.push({
        ...h,
        amount: newAmt,
        amountFormatted: newAmt.toFixed(4),
      });
    }
  }

  if (!usdcFound && rotatedToUsdcUsd > 0) {
    nextHoldings.push({
      mint: USDC_MINT,
      symbolHint: "USDC",
      nameHint: "USD Coin",
      amount: usdcAddedQty,
      amountFormatted: usdcAddedQty.toFixed(2),
    });
  }

  // Ensure USDC snapshot is available if portfolio didn't hold USDC initially
  const rebalancedSnapshots: Record<string, RawTokenSnapshot> = snapshots[USDC_MINT]
    ? snapshots
    : {
        ...snapshots,
        [USDC_MINT]: {
          mint: USDC_MINT,
          symbol: "USDC",
          name: "USD Coin",
          decimals: 6,
          priceUsd: 1.0,
          priceCapturedAt: capturedAt,
          pools: [],
          ohlcv: [],
          trades: [],
          primaryPoolAddress: null,
          holderInfo: null,
          endpointsUsed: [
            "/onchain/simple/networks/solana/token_price/{addresses}",
          ],
        },
      };

  const afterPortfolio = evaluatePortfolio({
    holdings: nextHoldings,
    snapshots: rebalancedSnapshots,
    assumptions,
    mode,
    nowIso,
    capturedAt,
    externalNftCount,
  });

  const trims = Array.from(trimByMint.values()).sort(
    (a, b) => b.trimUsd - a.trimUsd
  );

  const haircutSavedUsd = Math.max(
    0,
    beforePortfolio.totalHaircutUsd - afterPortfolio.totalHaircutUsd
  );
  const haircutDropPp = Math.max(
    0,
    beforePortfolio.totalHaircutPct - afterPortfolio.totalHaircutPct
  );
  const daysReduced = Math.max(
    0,
    (beforePortfolio.portfolioDaysToExit ?? 0) -
      (afterPortfolio.portfolioDaysToExit ?? 0)
  );

  return {
    targets,
    beforePortfolio,
    afterPortfolio,
    trims,
    rotatedToUsdcUsd,
    haircutSavedUsd,
    haircutDropPp,
    daysReduced,
  };
}
