import { REPORT_CARD_CONFIG } from "./config";
import type {
  PoolTrade,
  ReportCardModelStats,
  ReportCardResult,
  ReportCardTradeSample,
} from "./types";

export function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const pos = (sortedAsc.length - 1) * q;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sortedAsc[lower];
  const weight = pos - lower;
  return sortedAsc[lower] * (1 - weight) + sortedAsc[upper] * weight;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return quantile(sorted, 0.5);
}

function summarizeErrors(
  samples: ReportCardTradeSample[],
  pickPredictedPct: (s: ReportCardTradeSample) => number
): ReportCardModelStats {
  const absErrors: number[] = [];
  const signedBiases: number[] = [];
  let tooOptimisticCount = 0;
  let sumPred = 0;
  let sumReal = 0;

  for (const sample of samples) {
    const pred = pickPredictedPct(sample);
    const real = sample.realizedImpactPct;
    const absErr = Math.abs(real - pred);
    const signedBias = real - pred; // positive => model predicted LESS slippage than realized
    absErrors.push(absErr);
    signedBiases.push(signedBias);
    if (real > pred) {
      tooOptimisticCount += 1;
    }
    sumPred += pred;
    sumReal += real;
  }

  const sortedAbs = [...absErrors].sort((a, b) => a - b);
  const sortedSigned = [...signedBiases].sort((a, b) => a - b);
  const count = samples.length;

  return {
    medianAbsErrorPp: quantile(sortedAbs, 0.5),
    medianSignedBiasPp: quantile(sortedSigned, 0.5),
    p90AbsErrorPp: quantile(sortedAbs, 0.9),
    tooOptimisticPct: count > 0 ? (tooOptimisticCount / count) * 100 : 0,
    meanPredictedPct: count > 0 ? sumPred / count : 0,
    meanRealizedPct: count > 0 ? sumReal / count : 0,
  };
}

/**
 * Computes TradsFin's self-audit Model Report Card for a token's primary pool.
 * Evaluates Model A (constant-product) and Model B (square-root law) against
 * historical large on-chain trades without filtering out poor accuracy.
 */
export function computeModelReportCard(params: {
  trades: PoolTrade[];
  poolAddress: string | null;
  liquidityUsd: number;
  dailyVolatility: number;
  medianVolumeUsd: number;
  kMultiplier: number;
  isUsdNumeraire?: boolean;
}): ReportCardResult {
  const {
    trades,
    poolAddress,
    liquidityUsd,
    dailyVolatility,
    medianVolumeUsd,
    kMultiplier,
    isUsdNumeraire = false,
  } = params;

  const baseLimitations = [
    "Historical pool reserve depth (L) at exact trade timestamps is unavailable; predictions evaluate against current L, σ, and V.",
    "Realized impact includes contemporaneous market price drift during the 5-minute pre-trade window.",
    "Report Card is a calibration indicator, never a guarantee of future execution.",
  ];

  if (isUsdNumeraire) {
    return {
      status: "NOT_APPLICABLE",
      reason: "USD numeraire stablecoin — exit slippage modeled as 0% reference.",
      n: 0,
      minRequired: REPORT_CARD_CONFIG.minLargeTrades,
      thresholdUsd: REPORT_CARD_CONFIG.minTradeUsd,
      skippedNoRefCount: 0,
      poolAddress,
      modelA: null,
      modelB: null,
      conservative: null,
      samples: [],
      limitations: baseLimitations,
    };
  }

  if (trades.length === 0 || liquidityUsd <= 0 || medianVolumeUsd <= 0) {
    return {
      status: "NOT_ENOUGH_TRADES",
      reason: "Insufficient trade or pool metrics to backtest execution impact.",
      n: 0,
      minRequired: REPORT_CARD_CONFIG.minLargeTrades,
      thresholdUsd: REPORT_CARD_CONFIG.minTradeUsd,
      skippedNoRefCount: 0,
      poolAddress,
      modelA: null,
      modelB: null,
      conservative: null,
      samples: [],
      limitations: baseLimitations,
    };
  }

  const validTrades = trades
    .filter(
      (t) =>
        Number.isFinite(t.volumeUsd) &&
        t.volumeUsd > 0 &&
        Number.isFinite(t.executionPriceUsd) &&
        t.executionPriceUsd > 0
    )
    .sort((a, b) => a.timestamp - b.timestamp);

  const sizesSorted = validTrades.map((t) => t.volumeUsd).sort((a, b) => a - b);
  const medianSizeUsd = quantile(sizesSorted, 0.5);
  const p90SizeUsd = quantile(sizesSorted, REPORT_CARD_CONFIG.percentile);
  const thresholdUsd = Math.max(p90SizeUsd, REPORT_CARD_CONFIG.minTradeUsd);

  const largeTrades = validTrades.filter((t) => t.volumeUsd >= thresholdUsd);
  const samples: ReportCardTradeSample[] = [];
  let skippedNoRefCount = 0;

  for (const trade of largeTrades) {
    const windowStart = trade.timestamp - REPORT_CARD_CONFIG.refWindowSeconds;
    const smallBefore = validTrades.filter(
      (t) =>
        t.timestamp >= windowStart &&
        t.timestamp < trade.timestamp &&
        t.volumeUsd < medianSizeUsd
    );

    let refPrices: number[] = [];
    let usedFallbackWindow = false;

    if (smallBefore.length > 0) {
      refPrices = smallBefore.map((t) => t.executionPriceUsd);
    } else {
      // Honest fallback: any preceding trade within the 5-minute window before this trade
      const anyBefore = validTrades.filter(
        (t) =>
          t.timestamp >= windowStart &&
          t.timestamp < trade.timestamp &&
          t.txHash !== trade.txHash
      );
      if (anyBefore.length > 0) {
        refPrices = anyBefore.map((t) => t.executionPriceUsd);
        usedFallbackWindow = true;
      }
    }

    if (refPrices.length === 0) {
      skippedNoRefCount += 1;
      continue;
    }

    const refPriceUsd = median(refPrices);
    if (refPriceUsd <= 0) {
      skippedNoRefCount += 1;
      continue;
    }

    const realizedImpactPct =
      (Math.abs(trade.executionPriceUsd - refPriceUsd) / refPriceUsd) * 100;

    const q = trade.volumeUsd;
    const sA = q / (liquidityUsd / 2 + q);
    const sB =
      dailyVolatility <= 0 || kMultiplier <= 0
        ? 0
        : Math.min(1, kMultiplier * dailyVolatility * Math.sqrt(q / medianVolumeUsd));
    const sStar = Math.max(sA, sB);

    samples.push({
      txHash: trade.txHash,
      timestamp: trade.timestamp,
      volumeUsd: q,
      executionPriceUsd: trade.executionPriceUsd,
      refPriceUsd,
      usedFallbackWindow,
      realizedImpactPct,
      predictedModelAPct: sA * 100,
      predictedModelBPct: sB * 100,
      predictedConservativePct: sStar * 100,
    });
  }

  if (samples.length < REPORT_CARD_CONFIG.minLargeTrades) {
    return {
      status: "NOT_ENOUGH_TRADES",
      reason: `Not enough large trades (${samples.length} evaluated with pre-trade benchmark; minimum ${REPORT_CARD_CONFIG.minLargeTrades} required above $${thresholdUsd.toFixed(0)}).`,
      n: samples.length,
      minRequired: REPORT_CARD_CONFIG.minLargeTrades,
      thresholdUsd,
      skippedNoRefCount,
      poolAddress,
      modelA: null,
      modelB: null,
      conservative: null,
      samples,
      limitations: baseLimitations,
    };
  }

  return {
    status: "OK",
    n: samples.length,
    minRequired: REPORT_CARD_CONFIG.minLargeTrades,
    thresholdUsd,
    skippedNoRefCount,
    poolAddress,
    modelA: summarizeErrors(samples, (s) => s.predictedModelAPct),
    modelB: summarizeErrors(samples, (s) => s.predictedModelBPct),
    conservative: summarizeErrors(samples, (s) => s.predictedConservativePct),
    samples,
    limitations: baseLimitations,
  };
}
