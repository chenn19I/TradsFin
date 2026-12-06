import { computeConfidenceGrade } from "./confidence";
import {
  CLMM_DEX_PATTERNS,
  LIQUID_REFERENCE_MINTS,
  MAX_ANALYZED_POSITIONS,
  MODEL_VERSION,
  SOL_MINT,
  USD_NUMERAIRE_MINTS,
} from "./config";
import type { Assumptions } from "./config";
import { computeModelReportCard, median } from "./report-card";
import { getRwaMarketStatus } from "./rwa-hours";
import type {
  ConfidenceGradeLetter,
  DataMode,
  DustSummary,
  HoldingInput,
  ImpactCurvePoint,
  OhlcvCandle,
  PoolSnapshot,
  PoolStructureType,
  PortfolioValuation,
  PositionValuation,
  ProvenanceEntry,
  RawTokenSnapshot,
  ReasonCode,
  RiskFlag,
} from "./types";

export function classifyPoolType(dexId: string): PoolStructureType {
  const lower = dexId.toLowerCase();
  for (const pattern of CLMM_DEX_PATTERNS) {
    if (lower.includes(pattern)) return "clmm";
  }
  if (
    lower.includes("raydium") &&
    !lower.includes("clmm") &&
    !lower.includes("cpmm")
  ) {
    // Raydium legacy AMM / CPMM is constant-product unless labeled CLMM
    return "amm";
  }
  if (
    lower.includes("cpmm") ||
    lower.includes("pumpswap") ||
    lower.includes("pump-fun") ||
    lower.includes("saros")
  ) {
    return "amm";
  }
  return "unknown";
}

/**
 * Computes daily volatility (std dev of daily log returns) and 30d median daily USD volume.
 * Returns CV (std/mean of daily volumes) for Confidence Grade volume stability scoring.
 */
export function computeVolatilityAndVolume(
  ohlcv: OhlcvCandle[],
  windowDays: number
): {
  sigma: number;
  medianVolumeUsd: number;
  volumeCv: number;
  daysCount: number;
} {
  if (ohlcv.length === 0) {
    return { sigma: 0, medianVolumeUsd: 0, volumeCv: 0, daysCount: 0 };
  }

  const sorted = [...ohlcv]
    .filter((c) => Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);

  const sliced =
    sorted.length > windowDays ? sorted.slice(sorted.length - windowDays) : sorted;

  const daysCount = sliced.length;
  const volumes = sliced
    .map((c) => (Number.isFinite(c.volumeUsd) && c.volumeUsd >= 0 ? c.volumeUsd : 0));

  const medianVolumeUsd = median(volumes);
  const meanVol =
    volumes.length > 0
      ? volumes.reduce((acc, v) => acc + v, 0) / volumes.length
      : 0;

  let volumeCv = 1.0;
  if (meanVol > 0 && volumes.length > 1) {
    const varVol =
      volumes.reduce((acc, v) => acc + (v - meanVol) ** 2, 0) / volumes.length;
    volumeCv = Math.sqrt(varVol) / meanVol;
  }

  const logReturns: number[] = [];
  for (let i = 1; i < sliced.length; i += 1) {
    const prev = sliced[i - 1].close;
    const curr = sliced[i].close;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    }
  }

  if (logReturns.length === 0) {
    return { sigma: 0, medianVolumeUsd, volumeCv, daysCount };
  }

  const meanRet =
    logReturns.reduce((acc, r) => acc + r, 0) / logReturns.length;
  const denom = logReturns.length > 1 ? logReturns.length - 1 : 1;
  const variance =
    logReturns.reduce((acc, r) => acc + (r - meanRet) ** 2, 0) / denom;

  return {
    sigma: Math.sqrt(Math.max(0, variance)),
    medianVolumeUsd,
    volumeCv,
    daysCount,
  };
}

/**
 * Selects pools meeting minimum liquidity threshold and computes aggregate depth L,
 * CLMM exposure, SOL-pair fraction (used by Black Swan simulator), and volume anomaly flag.
 */
export function selectEligiblePools(
  pools: PoolSnapshot[],
  minLiquidityUsd: number,
  volumeAnomalyRatio: number
): {
  eligiblePools: PoolSnapshot[];
  totalLiquidityUsd: number;
  hasClmmOrUnknown: boolean;
  solPairedShare: number;
  volumeAnomaly: boolean;
  primaryPool: PoolSnapshot | null;
} {
  const eligible = pools
    .filter((p) => Number.isFinite(p.reserveUsd) && p.reserveUsd >= minLiquidityUsd)
    .sort((a, b) => b.reserveUsd - a.reserveUsd);

  const totalLiquidityUsd = eligible.reduce((sum, p) => sum + p.reserveUsd, 0);
  const totalVol24h = eligible.reduce((sum, p) => sum + Math.max(0, p.volume24hUsd), 0);

  const hasClmmOrUnknown = eligible.some(
    (p) => p.poolType === "clmm" || p.poolType === "unknown"
  );

  const solPairedUsd = eligible
    .filter(
      (p) =>
        p.quoteTokenMint === SOL_MINT ||
        p.quoteTokenSymbol.toUpperCase() === "SOL" ||
        p.quoteTokenSymbol.toUpperCase() === "WSOL"
    )
    .reduce((sum, p) => sum + p.reserveUsd, 0);

  const solPairedShare =
    totalLiquidityUsd > 0 ? solPairedUsd / totalLiquidityUsd : 0;

  const volumeAnomaly =
    totalLiquidityUsd > 0 && totalVol24h / totalLiquidityUsd > volumeAnomalyRatio;

  return {
    eligiblePools: eligible,
    totalLiquidityUsd,
    hasClmmOrUnknown,
    solPairedShare,
    volumeAnomaly,
    primaryPool: eligible[0] ?? null,
  };
}

/** Model A: Constant-Product AMM price impact s_A = Q / (L/2 + Q) */
export function computeModelA(Q: number, L: number): number {
  if (Q <= 0) return 0;
  if (L <= 0) return 1;
  return Math.min(1, Q / (L / 2 + Q));
}

/** Model B: Market-Impact Square-Root Law s_B = min(1, k * sigma * sqrt(Q / V)) */
export function computeModelB(
  Q: number,
  V: number,
  sigma: number,
  k: number
): number {
  if (Q <= 0) return 0;
  if (sigma <= 0 || k <= 0) return 0;
  if (V <= 0) return 1;
  return Math.min(1, k * sigma * Math.sqrt(Q / V));
}

/**
 * Computes maximum trade size Q_max such that price impact <= I_max under BOTH Model A and Model B.
 */
export function computeMaxSafeSize(
  L: number,
  V: number,
  sigma: number,
  k: number,
  iMax: number
): { qA: number; qB: number; qMax: number } {
  if (iMax <= 0 || iMax >= 1) {
    return { qA: 0, qB: 0, qMax: 0 };
  }
  const qA = L > 0 ? (iMax * (L / 2)) / (1 - iMax) : 0;
  const qB =
    sigma <= 0 || k <= 0
      ? Number.POSITIVE_INFINITY
      : V > 0
      ? V * (iMax / (k * sigma)) ** 2
      : 0;
  const qMax = Math.min(qA, qB);
  return { qA, qB, qMax: Number.isFinite(qMax) ? qMax : qA };
}

/**
 * Computes Days to Exit 90% of position value: (0.9 * Q) / (p * V * (1 - h)).
 */
export function computeDaysToExit(
  Q: number,
  V: number,
  participationRate: number,
  volumeHaircut: number
): { days: number; label: string } {
  if (Q <= 0) return { days: 0, label: "< 1 day" };
  const effectiveDailyCapacity =
    participationRate * V * Math.max(0, 1 - volumeHaircut);
  if (effectiveDailyCapacity <= 0) {
    return { days: 9999, label: "> 1 year" };
  }
  const days = (0.9 * Q) / effectiveDailyCapacity;
  if (days < 1) return { days, label: "< 1 day" };
  if (days > 365) return { days, label: "> 1 year" };
  return { days, label: `${days.toFixed(1)} days` };
}

function buildImpactCurve(
  Q: number,
  L: number,
  V: number,
  sigma: number,
  k: number
): ImpactCurvePoint[] {
  const maxChartQ = Math.max(Q * 2, L * 0.25, 2500);
  const steps = 16;
  const points: ImpactCurvePoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const tradeSizeUsd = Number(((maxChartQ * i) / steps).toFixed(2));
    const sA = computeModelA(tradeSizeUsd, L) * 100;
    const sB = computeModelB(tradeSizeUsd, V, sigma, k) * 100;
    points.push({
      tradeSizeUsd,
      modelAPct: Number(sA.toFixed(2)),
      modelBPct: Number(sB.toFixed(2)),
      conservativePct: Number(Math.max(sA, sB).toFixed(2)),
    });
  }
  return points;
}

function buildAssumptionsSummary(a: Assumptions): string {
  return `p=${(a.participationRate * 100).toFixed(0)}%, I_max=${(a.maxImpact * 100).toFixed(1)}%, fee=${(a.defaultFee * 100).toFixed(2)}%, k=${a.kMultiplier.toFixed(2)}, win=${a.volumeWindowDays}d, h=${(a.volumeHaircut * 100).toFixed(0)}%`;
}

/**
 * Evaluates a single token holding using purely deterministic math and explicit data-honesty gates.
 */
export function evaluatePosition(params: {
  holding: HoldingInput;
  snapshot: RawTokenSnapshot | undefined;
  assumptions: Assumptions;
  mode: DataMode;
  nowIso: string;
}): PositionValuation {
  const { holding, snapshot, assumptions, mode, nowIso } = params;
  const symbol = snapshot?.symbol || holding.symbolHint || holding.mint.slice(0, 6);
  const name = snapshot?.name || holding.nameHint || symbol;
  const amountFormatted = holding.amountFormatted ?? holding.amount.toString();
  const isUsdNumeraire = USD_NUMERAIRE_MINTS.has(holding.mint);
  const isLiquidReference = LIQUID_REFERENCE_MINTS.has(holding.mint);
  const rwaStatus = getRwaMarketStatus(
    holding.mint,
    nowIso,
    snapshot?.isRwaOverride
  );
  const assumptionsSummary = buildAssumptionsSummary(assumptions);

  const capturedAt = snapshot?.priceCapturedAt ?? nowIso;
  const endpointsSummary =
    snapshot?.endpointsUsed.join(", ") ||
    "CoinGecko Onchain API (solana)";

  const makeUnvalued = (
    reasonCode: ReasonCode,
    reasonDetail: string,
    markUsd: number | null,
    priceUsd: number | null,
    extras?: {
      liquidityUsd?: number;
      medianVolumeUsd?: number;
      dailyVolatility?: number;
      volumeCv?: number;
      ohlcvDays?: number;
      eligiblePools?: PoolSnapshot[];
      primaryPool?: PoolSnapshot | null;
    }
  ): PositionValuation => {
    const confidence = computeConfidenceGrade({
      gatePassed: false,
      isUsdNumeraire,
      liquidityUsd: extras?.liquidityUsd ?? 0,
      eligiblePoolsCount: extras?.eligiblePools?.length ?? 0,
      volumeCv: extras?.volumeCv ?? 0,
      ohlcvDays: extras?.ohlcvDays ?? 0,
      priceAgeMinutes: 999,
      mode,
      hasClmmOrUnknownPool: false,
      holderInfo: snapshot?.holderInfo ?? null,
      reportCard: {
        status: "NOT_ENOUGH_TRADES",
        reason: "Position gated by data honesty checks.",
        n: 0,
        minRequired: 20,
        thresholdUsd: 500,
        skippedNoRefCount: 0,
        poolAddress: extras?.primaryPool?.address ?? null,
        modelA: null,
        modelB: null,
        conservative: null,
        samples: [],
        limitations: [],
      },
    });

    return {
      mint: holding.mint,
      symbol,
      name,
      logoUrl: snapshot?.logoUrl ?? null,
      amount: holding.amount,
      amountFormatted,
      priceUsd,
      priceChange24hPct: snapshot?.priceChange24hPct ?? null,
      markValueUsd: markUsd,
      status: "UNVALUED",
      reasonCode,
      reasonDetail,
      exitValueLowUsd: null,
      exitValueHighUsd: null,
      haircutUsd: null,
      haircutPct: null,
      slippageModelAPct: null,
      slippageModelBPct: null,
      slippageConservativePct: null,
      slippageOptimisticPct: null,
      effectiveFeePct: assumptions.defaultFee * 100,
      daysToExit: null,
      daysToExitLabel: null,
      maxSafeSizeUsd: null,
      maxSafeSizeModelAUsd: null,
      maxSafeSizeModelBUsd: null,
      liquidityUsd: extras?.liquidityUsd ?? 0,
      medianVolumeUsd: extras?.medianVolumeUsd ?? 0,
      dailyVolatility: extras?.dailyVolatility ?? 0,
      volumeCv: extras?.volumeCv ?? 0,
      ohlcvDays: extras?.ohlcvDays ?? 0,
      solPairedShare: 0,
      eligiblePools: extras?.eligiblePools ?? [],
      primaryPool: extras?.primaryPool ?? null,
      hasClmmOrUnknownPool: false,
      isLiquidReference,
      rwaStatus,
      confidence,
      reportCard: {
        status: "NOT_ENOUGH_TRADES",
        reason: "Insufficient underlying pool history to audit execution impact.",
        n: 0,
        minRequired: 20,
        thresholdUsd: 500,
        skippedNoRefCount: 0,
        poolAddress: extras?.primaryPool?.address ?? null,
        modelA: null,
        modelB: null,
        conservative: null,
        samples: [],
        limitations: [],
      },
      flags: [],
      impactCurve: [],
      ohlcv: snapshot?.ohlcv ?? [],
      holderInfo: snapshot?.holderInfo ?? null,
      provenance: {
        markValue: {
          metric: "Mark Value & Data Gate",
          source: "CoinGecko Onchain API",
          endpoint: endpointsSummary,
          capturedAt,
          formula: `Gate failed (${reasonCode}): Exit Value & Days to Exit suppressed.`,
          assumptionsSummary,
        },
      },
    };
  };

  if (!snapshot || snapshot.priceUsd === null || snapshot.priceUsd <= 0) {
    return makeUnvalued(
      "NO_PRICE",
      snapshot?.fetchError ||
        "No verifiable CoinGecko on-chain USD price found for this mint.",
      null,
      null
    );
  }

  const priceUsd = snapshot.priceUsd;
  const markValueUsd = holding.amount * priceUsd;

  // Check price age in live mode
  const nowMs = new Date(nowIso).getTime();
  const capturedMs = new Date(capturedAt).getTime();
  const priceAgeMinutes =
    Number.isFinite(nowMs) && Number.isFinite(capturedMs)
      ? Math.max(0, (nowMs - capturedMs) / 60_000)
      : 0;

  if (mode === "live" && priceAgeMinutes > assumptions.maxPriceAgeMinutes) {
    return makeUnvalued(
      "STALE",
      `Quote age (${priceAgeMinutes.toFixed(1)} min) exceeds live freshness threshold (${assumptions.maxPriceAgeMinutes} min).`,
      markValueUsd,
      priceUsd
    );
  }

  // Handle USD Numeraire Stablecoins cleanly per PRD §7
  if (isUsdNumeraire) {
    const reportCard = computeModelReportCard({
      trades: [],
      poolAddress: null,
      liquidityUsd: 0,
      dailyVolatility: 0,
      medianVolumeUsd: 0,
      kMultiplier: assumptions.kMultiplier,
      isUsdNumeraire: true,
    });
    const confidence = computeConfidenceGrade({
      gatePassed: true,
      isUsdNumeraire: true,
      liquidityUsd: 0,
      eligiblePoolsCount: 0,
      volumeCv: 0,
      ohlcvDays: 30,
      priceAgeMinutes,
      mode,
      hasClmmOrUnknownPool: false,
      holderInfo: snapshot.holderInfo,
      reportCard,
    });

    const flags: RiskFlag[] = [
      {
        code: "LIQUID_REFERENCE",
        severity: "info",
        label: "Liquid Reference (USD Numeraire)",
        detail: "Valued at spot USD numeraire without DEX slippage; stablecoin depeg risk is not modeled.",
      },
    ];

    return {
      mint: holding.mint,
      symbol,
      name,
      logoUrl: snapshot.logoUrl ?? null,
      amount: holding.amount,
      amountFormatted,
      priceUsd,
      priceChange24hPct: snapshot.priceChange24hPct ?? null,
      markValueUsd,
      status: "VALUED",
      reasonCode: null,
      reasonDetail: null,
      exitValueLowUsd: markValueUsd,
      exitValueHighUsd: markValueUsd,
      haircutUsd: 0,
      haircutPct: 0,
      slippageModelAPct: 0,
      slippageModelBPct: 0,
      slippageConservativePct: 0,
      slippageOptimisticPct: 0,
      effectiveFeePct: 0,
      daysToExit: 0,
      daysToExitLabel: "< 1 day",
      maxSafeSizeUsd: markValueUsd,
      maxSafeSizeModelAUsd: markValueUsd,
      maxSafeSizeModelBUsd: markValueUsd,
      liquidityUsd: 0,
      medianVolumeUsd: 0,
      dailyVolatility: 0,
      volumeCv: 0,
      ohlcvDays: snapshot.ohlcv.length,
      solPairedShare: 0,
      eligiblePools: [],
      primaryPool: null,
      hasClmmOrUnknownPool: false,
      isLiquidReference: true,
      rwaStatus,
      confidence,
      reportCard,
      flags,
      impactCurve: [],
      ohlcv: snapshot.ohlcv,
      holderInfo: snapshot.holderInfo,
      provenance: {
        markValue: {
          metric: "Mark Value",
          source: "CoinGecko Onchain API",
          endpoint: endpointsSummary,
          capturedAt,
          formula: "amount * spotPriceUsd",
          assumptionsSummary,
        },
        exitValue: {
          metric: "Exit Value",
          source: "CoinGecko Onchain API + TradsFin Reference Rule",
          endpoint: endpointsSummary,
          capturedAt,
          formula: "USD numeraire stablecoin treated as 0% swap exit slippage (depeg risk excluded).",
          assumptionsSummary,
        },
        daysToExit: {
          metric: "Days to Exit",
          source: "TradsFin Reference Rule",
          endpoint: endpointsSummary,
          capturedAt,
          formula: "Immediate settlement reference (< 1 day).",
          assumptionsSummary,
        },
      },
    };
  }

  // Standard pool + OHLCV checks
  if (!snapshot.pools || snapshot.pools.length === 0) {
    return makeUnvalued(
      "NO_POOL",
      "No active Solana DEX pools found on CoinGecko Onchain API.",
      markValueUsd,
      priceUsd
    );
  }

  const {
    eligiblePools,
    totalLiquidityUsd,
    hasClmmOrUnknown,
    solPairedShare,
    volumeAnomaly,
    primaryPool,
  } = selectEligiblePools(
    snapshot.pools,
    assumptions.minLiquidityUsd,
    assumptions.volumeAnomalyRatio
  );

  if (eligiblePools.length === 0 || totalLiquidityUsd < assumptions.minLiquidityUsd) {
    const maxFound = Math.max(0, ...snapshot.pools.map((p) => p.reserveUsd));
    return makeUnvalued(
      "BELOW_MIN_LIQ",
      `Highest pool liquidity ($${maxFound.toFixed(0)}) is below minimum threshold ($${assumptions.minLiquidityUsd.toLocaleString("en-US")}).`,
      markValueUsd,
      priceUsd,
      { liquidityUsd: maxFound }
    );
  }

  const { sigma, medianVolumeUsd, volumeCv, daysCount } =
    computeVolatilityAndVolume(snapshot.ohlcv, assumptions.volumeWindowDays);

  if (daysCount < assumptions.minOhlcvDays) {
    return makeUnvalued(
      "INSUFFICIENT_OHLCV",
      `Only ${daysCount} daily OHLCV candles available (minimum ${assumptions.minOhlcvDays} required).`,
      markValueUsd,
      priceUsd,
      {
        liquidityUsd: totalLiquidityUsd,
        eligiblePools,
        primaryPool,
        ohlcvDays: daysCount,
      }
    );
  }

  if (medianVolumeUsd <= 0) {
    return makeUnvalued(
      "ZERO_VOLUME",
      "30-day median daily pool volume is $0 — cannot estimate Days to Exit or square-root market impact.",
      markValueUsd,
      priceUsd,
      {
        liquidityUsd: totalLiquidityUsd,
        eligiblePools,
        primaryPool,
        ohlcvDays: daysCount,
      }
    );
  }

  // Effective fee (use pool feeTier if provided, otherwise assumptions.defaultFee)
  const effectiveFee =
    primaryPool?.feeTierBps && primaryPool.feeTierBps > 0
      ? primaryPool.feeTierBps / 10_000
      : assumptions.defaultFee;

  const sA = computeModelA(markValueUsd, totalLiquidityUsd);
  const sB = computeModelB(
    markValueUsd,
    medianVolumeUsd,
    sigma,
    assumptions.kMultiplier
  );

  const sConservative = Math.max(sA, sB);
  const sOptimistic = Math.min(sA, sB);

  // Clamp min(1, s + f) so 0 <= Exit_low <= Exit_high <= Mark always holds
  const exitValueLowUsd = Math.max(
    0,
    markValueUsd * (1 - Math.min(1, sConservative + effectiveFee))
  );
  const exitValueHighUsd = Math.max(
    exitValueLowUsd,
    markValueUsd * (1 - Math.min(1, sOptimistic + effectiveFee))
  );

  const haircutUsd = Math.max(0, markValueUsd - exitValueLowUsd);
  const haircutPct = markValueUsd > 0 ? (haircutUsd / markValueUsd) * 100 : 0;

  const { days: daysToExit, label: daysToExitLabel } = computeDaysToExit(
    markValueUsd,
    medianVolumeUsd,
    assumptions.participationRate,
    assumptions.volumeHaircut
  );

  const { qA, qB, qMax } = computeMaxSafeSize(
    totalLiquidityUsd,
    medianVolumeUsd,
    sigma,
    assumptions.kMultiplier,
    assumptions.maxImpact
  );

  const reportCard = computeModelReportCard({
    trades: snapshot.trades,
    poolAddress: primaryPool?.address ?? snapshot.primaryPoolAddress,
    liquidityUsd: totalLiquidityUsd,
    dailyVolatility: sigma,
    medianVolumeUsd,
    kMultiplier: assumptions.kMultiplier,
  });

  const confidence = computeConfidenceGrade({
    gatePassed: true,
    isUsdNumeraire: false,
    liquidityUsd: totalLiquidityUsd,
    eligiblePoolsCount: eligiblePools.length,
    volumeCv,
    ohlcvDays: daysCount,
    priceAgeMinutes,
    mode,
    hasClmmOrUnknownPool: hasClmmOrUnknown,
    holderInfo: snapshot.holderInfo,
    reportCard,
  });

  const flags: RiskFlag[] = [];
  if (isLiquidReference) {
    flags.push({
      code: "LIQUID_REFERENCE",
      severity: "info",
      label: "Liquid Reference Asset",
      detail: "Native SOL reference asset; CEX & multi-route aggregation depth beyond DEX pools may reduce actual execution impact.",
    });
  }
  if (hasClmmOrUnknown) {
    flags.push({
      code: "CLMM_TVL_LIMIT",
      severity: "caution",
      label: "CLMM TVL Depth Uncertainty",
      detail: "Includes concentrated liquidity (Whirlpool/CLMM/DLMM) where pool TVL does not equal uniform active-tick depth; Confidence Grade capped at B.",
    });
  }
  if (volumeAnomaly) {
    flags.push({
      code: "VOLUME_ANOMALY",
      severity: "warning",
      label: "Volume Anomaly (Mirage Heuristic)",
      detail: `24h volume exceeds ${assumptions.volumeAnomalyRatio}x eligible pool liquidity — inspect for wash trading before trusting Days to Exit.`,
    });
  }
  if (holding.hasTransferFeeExtension || snapshot.hasTransferFeeExtension) {
    const bps = holding.transferFeeBps ?? snapshot.transferFeeBps;
    if (bps === null || bps === undefined || bps > 0) {
      flags.push({
        code: "TOKEN_2022_FEE",
        severity: "caution",
        label: "Token-2022 Transfer Fee Not Modeled",
        detail: `Token-2022 transferFeeConfig detected${bps !== null && bps !== undefined ? ` (${(bps / 100).toFixed(2)}%)` : ""}; protocol transfer tax is not deducted from Exit Value.`,
      });
    }
  }
  if (rwaStatus.isRwa && rwaStatus.status !== "OPEN" && rwaStatus.flagText) {
    flags.push({
      code: "RWA_MARKET_CLOSED",
      severity: rwaStatus.status === "CLOSED" ? "warning" : "caution",
      label:
        rwaStatus.status === "CLOSED"
          ? "Reference Market Closed"
          : "Reference Market Extended Hours",
      detail: rwaStatus.flagText,
    });
  }
  if (
    snapshot.holderInfo?.top10Pct !== null &&
    snapshot.holderInfo?.top10Pct !== undefined &&
    snapshot.holderInfo.top10Pct >= 50
  ) {
    flags.push({
      code: "WHALE_CONCENTRATION",
      severity: "warning",
      label: `Top-10 Hold ${snapshot.holderInfo.top10Pct.toFixed(1)}%`,
      detail: "Concentrated supply increases sequential whale exit risk (test in Whale Race Simulator).",
    });
  }
  if (confidence.downgradedByReportCard && confidence.downgradeReason) {
    flags.push({
      code: "REPORT_CARD_DRIFT",
      severity: "caution",
      label: "Report Card Grade Correction",
      detail: confidence.downgradeReason,
    });
  }

  const provenance: Record<string, ProvenanceEntry> = {
    markValue: {
      metric: "Mark Value",
      source: "CoinGecko Onchain API + Solana Balance",
      endpoint: endpointsSummary,
      capturedAt,
      formula: `${amountFormatted} * $${priceUsd.toPrecision(6)}`,
      assumptionsSummary,
    },
    exitValue: {
      metric: "Exit Value Range",
      source: "CoinGecko Onchain Pools & OHLCV",
      endpoint: endpointsSummary,
      capturedAt,
      formula: `Q*(1 - min(1, s* + f)), s_A=Q/(L/2+Q)=${(sA * 100).toFixed(2)}%, s_B=k*σ*sqrt(Q/V)=${(sB * 100).toFixed(2)}%`,
      assumptionsSummary,
    },
    daysToExit: {
      metric: "Days to Exit (90%)",
      source: "CoinGecko Pool 30d Daily OHLCV",
      endpoint: endpointsSummary,
      capturedAt,
      formula: `(0.9 * Q) / (p * V * (1 - h)) with V=$${Math.round(medianVolumeUsd).toLocaleString("en-US")}/day`,
      assumptionsSummary,
    },
    maxSafeSize: {
      metric: "Max Safe Size (Impact <= I_max)",
      source: "CoinGecko Pools & OHLCV",
      endpoint: endpointsSummary,
      capturedAt,
      formula: `min(Q_A, Q_B) where I_max=${(assumptions.maxImpact * 100).toFixed(1)}%`,
      assumptionsSummary,
    },
  };

  return {
    mint: holding.mint,
    symbol,
    name,
    logoUrl: snapshot.logoUrl ?? null,
    amount: holding.amount,
    amountFormatted,
    priceUsd,
    priceChange24hPct: snapshot.priceChange24hPct ?? null,
    markValueUsd,
    status: "VALUED",
    reasonCode: null,
    reasonDetail: null,
    exitValueLowUsd,
    exitValueHighUsd,
    haircutUsd,
    haircutPct,
    slippageModelAPct: sA * 100,
    slippageModelBPct: sB * 100,
    slippageConservativePct: sConservative * 100,
    slippageOptimisticPct: sOptimistic * 100,
    effectiveFeePct: effectiveFee * 100,
    daysToExit,
    daysToExitLabel,
    maxSafeSizeUsd: qMax,
    maxSafeSizeModelAUsd: qA,
    maxSafeSizeModelBUsd: qB,
    liquidityUsd: totalLiquidityUsd,
    medianVolumeUsd,
    dailyVolatility: sigma,
    volumeCv,
    ohlcvDays: daysCount,
    solPairedShare,
    eligiblePools,
    primaryPool,
    hasClmmOrUnknownPool: hasClmmOrUnknown,
    isLiquidReference,
    rwaStatus,
    confidence,
    reportCard,
    flags,
    impactCurve: buildImpactCurve(
      markValueUsd,
      totalLiquidityUsd,
      medianVolumeUsd,
      sigma,
      assumptions.kMultiplier
    ),
    ohlcv: snapshot.ohlcv,
    holderInfo: snapshot.holderInfo,
    provenance,
  };
}

/**
 * Evaluates a full portfolio of Solana holdings:
 * - Excludes NFTs (counted separately)
 * - Caps analysis at top 50 positions by preliminary Mark Value
 * - Groups sub-threshold Dust balances
 * - Separates Unvalued gated positions with explicit reason codes
 * - Computes portfolio Exit Value range and max(Days to Exit)
 */
export function evaluatePortfolio(params: {
  holdings: HoldingInput[];
  snapshots: Record<string, RawTokenSnapshot>;
  assumptions: Assumptions;
  mode: DataMode;
  nowIso: string;
  capturedAt: string;
  externalNftCount?: number;
}): PortfolioValuation {
  const {
    holdings,
    snapshots,
    assumptions,
    mode,
    nowIso,
    capturedAt,
    externalNftCount = 0,
  } = params;

  let nftCount = externalNftCount;
  const fungible: HoldingInput[] = [];

  for (const item of holdings) {
    if (item.isNft) {
      nftCount += 1;
    } else if (item.amount > 0) {
      fungible.push(item);
    }
  }

  // Sort by preliminary Mark Value descending before applying 50-position cap
  const withPrelimMark = fungible.map((item) => {
    const snap = snapshots[item.mint];
    const prelimMark =
      snap?.priceUsd && snap.priceUsd > 0 ? item.amount * snap.priceUsd : -1;
    return { item, prelimMark };
  });

  withPrelimMark.sort((a, b) => b.prelimMark - a.prelimMark);

  const analyzedInputs = withPrelimMark.slice(0, MAX_ANALYZED_POSITIONS);
  const notAnalyzedCount = Math.max(
    0,
    withPrelimMark.length - MAX_ANALYZED_POSITIONS
  );

  const dustItems: DustSummary["mints"] = [];
  const valuedPositions: PositionValuation[] = [];
  const unvaluedPositions: PositionValuation[] = [];

  for (const { item } of analyzedInputs) {
    const snapshot = snapshots[item.mint];
    const valuation = evaluatePosition({
      holding: item,
      snapshot,
      assumptions,
      mode,
      nowIso,
    });

    if (
      valuation.markValueUsd !== null &&
      valuation.markValueUsd < assumptions.dustThresholdUsd
    ) {
      dustItems.push({
        mint: valuation.mint,
        symbol: valuation.symbol,
        markUsd: valuation.markValueUsd,
      });
      continue;
    }

    if (valuation.status === "VALUED") {
      valuedPositions.push(valuation);
    } else {
      unvaluedPositions.push(valuation);
    }
  }

  // Default sort: largest Liquidity Haircut ($) descending (PRD §9)
  valuedPositions.sort(
    (a, b) => (b.haircutUsd ?? 0) - (a.haircutUsd ?? 0)
  );

  const dustSummary: DustSummary = {
    count: dustItems.length,
    totalMarkUsd: dustItems.reduce((sum, d) => sum + d.markUsd, 0),
    mints: dustItems,
  };

  const totalMarkValueUsd = valuedPositions.reduce(
    (sum, p) => sum + (p.markValueUsd ?? 0),
    0
  );
  const totalExitValueLowUsd = valuedPositions.reduce(
    (sum, p) => sum + (p.exitValueLowUsd ?? 0),
    0
  );
  const totalExitValueHighUsd = valuedPositions.reduce(
    (sum, p) => sum + (p.exitValueHighUsd ?? 0),
    0
  );

  const totalHaircutUsd = Math.max(0, totalMarkValueUsd - totalExitValueLowUsd);
  const totalHaircutPct =
    totalMarkValueUsd > 0 ? (totalHaircutUsd / totalMarkValueUsd) * 100 : 0;

  let maxDays: number | null = null;
  for (const p of valuedPositions) {
    if (p.daysToExit !== null) {
      maxDays = maxDays === null ? p.daysToExit : Math.max(maxDays, p.daysToExit);
    }
  }

  let portfolioDaysToExitLabel = "—";
  if (maxDays !== null) {
    if (maxDays < 1) portfolioDaysToExitLabel = "< 1 day";
    else if (maxDays > 365) portfolioDaysToExitLabel = "> 1 year";
    else portfolioDaysToExitLabel = `${maxDays.toFixed(1)} days`;
  }

  const gradeDistribution: Record<ConfidenceGradeLetter, number> = {
    A: 0,
    B: 0,
    C: 0,
    D: 0,
    GATED: unvaluedPositions.length,
  };
  let mirageWarningsCount = 0;

  for (const p of valuedPositions) {
    gradeDistribution[p.confidence.grade] += 1;
    if (
      p.flags.some(
        (f) => f.severity === "warning" || f.code === "VOLUME_ANOMALY"
      )
    ) {
      mirageWarningsCount += 1;
    }
  }

  const portfolioConfidenceSummary =
    valuedPositions.length === 0
      ? "No valued positions passed data gates."
      : `${gradeDistribution.A} Grade A · ${gradeDistribution.B} Grade B · ${gradeDistribution.C} Grade C · ${gradeDistribution.D} Grade D · ${unvaluedPositions.length} Gated`;

  const assumptionsSummary = buildAssumptionsSummary(assumptions);

  const provenance: Record<string, ProvenanceEntry> = {
    totalMarkValue: {
      metric: "Portfolio Mark Value",
      source: "CoinGecko Onchain Token Prices",
      endpoint: "/onchain/simple/networks/solana/token_price/{addresses}",
      capturedAt,
      formula: "Sum(valued positions amount * spot price); excludes Dust & Unvalued",
      assumptionsSummary,
    },
    totalExitValue: {
      metric: "Portfolio Exit Value (Range)",
      source: "CoinGecko Onchain Pools & OHLCV",
      endpoint: "/onchain/networks/solana/tokens/{address}/pools + /ohlcv/day",
      capturedAt,
      formula: "Sum(Exit_i); assumes independent per-position liquidation without cross-asset correlation",
      assumptionsSummary,
    },
    portfolioDaysToExit: {
      metric: "Portfolio Days to Exit (90%)",
      source: "CoinGecko Pool 30d Daily OHLCV",
      endpoint: "/onchain/networks/solana/pools/{pool}/ohlcv/day",
      capturedAt,
      formula: "max(DaysToExit_i); assumes parallel liquidation across distinct pools",
      assumptionsSummary,
    },
  };

  return {
    modelVersion: MODEL_VERSION,
    mode,
    evaluatedAt: nowIso,
    capturedAt,
    assumptions,
    totalMarkValueUsd,
    totalExitValueLowUsd,
    totalExitValueHighUsd,
    totalHaircutUsd,
    totalHaircutPct,
    portfolioDaysToExit: maxDays,
    portfolioDaysToExitLabel,
    valuedPositions,
    unvaluedPositions,
    dustSummary,
    nftCount,
    notAnalyzedCount,
    gradeDistribution,
    portfolioConfidenceSummary,
    mirageWarningsCount,
    provenance,
    limitations: [
      "Concentrated liquidity (CLMM/DLMM) total TVL can overstate depth near spot; per-tick orderbook depth is not modeled.",
      "Portfolio Exit Value sums independent per-token exits and ignores cross-token price correlation.",
      "Wash trading is flagged heuristically when 24h volume > 10x pool liquidity, not cryptographically proven.",
      "Token-2022 transfer fee extensions and stablecoin depeg risks are flagged, not deducted.",
    ],
  };
}
