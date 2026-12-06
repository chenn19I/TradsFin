import {
  CONFIDENCE_WEIGHTS,
  GRADE_THRESHOLDS,
  REPORT_CARD_CONFIG,
} from "./config";
import type {
  ConfidenceFactorScore,
  ConfidenceGradeLetter,
  ConfidenceGradeResult,
  DataMode,
  HolderDistribution,
  ReportCardResult,
} from "./types";

function scoreToGrade(score: number): ConfidenceGradeLetter {
  if (score >= GRADE_THRESHOLDS.A) return "A";
  if (score >= GRADE_THRESHOLDS.B) return "B";
  if (score >= GRADE_THRESHOLDS.C) return "C";
  return "D";
}

function downgradeOneGrade(grade: ConfidenceGradeLetter): ConfidenceGradeLetter {
  switch (grade) {
    case "A":
      return "B";
    case "B":
      return "C";
    case "C":
    case "D":
      return "D";
    default:
      return grade;
  }
}

export function computeConfidenceGrade(params: {
  gatePassed: boolean;
  isUsdNumeraire: boolean;
  liquidityUsd: number;
  eligiblePoolsCount: number;
  volumeCv: number;
  ohlcvDays: number;
  priceAgeMinutes: number;
  mode: DataMode;
  hasClmmOrUnknownPool: boolean;
  holderInfo: HolderDistribution | null;
  reportCard: ReportCardResult;
}): ConfidenceGradeResult {
  const {
    gatePassed,
    isUsdNumeraire,
    liquidityUsd,
    eligiblePoolsCount,
    volumeCv,
    ohlcvDays,
    priceAgeMinutes,
    mode,
    hasClmmOrUnknownPool,
    holderInfo,
    reportCard,
  } = params;

  if (!gatePassed) {
    return {
      grade: "GATED",
      rawGrade: "GATED",
      numericScore: 0,
      cappedByClmm: false,
      downgradedByReportCard: false,
      downgradeReason: null,
      unavailableNotes: [],
      factors: [],
      explanation: [
        "Hard data-honesty gate failed. Exit Value and Days to Exit are suppressed rather than guessed.",
      ],
    };
  }

  if (isUsdNumeraire) {
    const factors: ConfidenceFactorScore[] = [
      {
        key: "liquidity",
        label: "Liquidity Depth & Pools",
        score: 25,
        maxScore: 25,
        originalWeight: 25,
        available: true,
        detail: "USD numeraire settlement asset; primary exit quote unit.",
      },
      {
        key: "volume",
        label: "Volume Stability",
        score: 20,
        maxScore: 20,
        originalWeight: 20,
        available: true,
        detail: "Reference stablecoin treated as zero-slippage numeraire.",
      },
      {
        key: "history",
        label: "OHLCV History Length",
        score: 15,
        maxScore: 15,
        originalWeight: 15,
        available: true,
        detail: "Reference asset exempt from thin-pool history gate.",
      },
      {
        key: "freshness",
        label: "Data Freshness",
        score: 10,
        maxScore: 10,
        originalWeight: 10,
        available: true,
        detail:
          mode === "demo"
            ? "Verified real market snapshot captured_at."
            : `Price age ${priceAgeMinutes.toFixed(1)} min.`,
      },
      {
        key: "holders",
        label: "Holder Concentration",
        score: 15,
        maxScore: 15,
        originalWeight: 15,
        available: true,
        detail: "Depeg / issuer counterparty risk is excluded from DEX liquidity model.",
      },
      {
        key: "security",
        label: "Token Security Signals",
        score: 15,
        maxScore: 15,
        originalWeight: 15,
        available: true,
        detail: "Canonical verified Solana stablecoin mint.",
      },
    ];
    return {
      grade: "A",
      rawGrade: "A",
      numericScore: 100,
      cappedByClmm: false,
      downgradedByReportCard: false,
      downgradeReason: null,
      unavailableNotes: [],
      factors,
      explanation: [
        "USD numeraire liquid reference asset (Grade A; stablecoin depeg risk not modeled).",
      ],
    };
  }

  // 1. Liquidity depth + pool count (weight 25)
  let liqRatio = 0.25;
  if (liquidityUsd >= 5_000_000) liqRatio = 0.85;
  else if (liquidityUsd >= 1_000_000) liqRatio = 0.72;
  else if (liquidityUsd >= 250_000) liqRatio = 0.56;
  else if (liquidityUsd >= 50_000) liqRatio = 0.4;
  else if (liquidityUsd >= 10_000) liqRatio = 0.28;
  else liqRatio = 0.15;

  const poolBonus = Math.min(0.15, Math.max(0, eligiblePoolsCount - 1) * 0.05);
  const liquidityNorm = Math.min(1, liqRatio + poolBonus);

  // 2. Volume coverage & stability (CV of daily volume, weight 20)
  let volumeNorm = 0.4;
  if (volumeCv <= 0.35) volumeNorm = 1.0;
  else if (volumeCv <= 0.65) volumeNorm = 0.82;
  else if (volumeCv <= 1.0) volumeNorm = 0.65;
  else if (volumeCv <= 1.5) volumeNorm = 0.48;
  else volumeNorm = 0.28;

  // 3. OHLCV history length (weight 15)
  const historyNorm = Math.min(1, Math.max(0.25, ohlcvDays / 30));

  // 4. Data freshness (weight 10)
  let freshnessNorm = 1.0;
  if (mode === "demo") {
    freshnessNorm = 0.9; // Snapshot is frozen at capturedAt
  } else if (priceAgeMinutes <= 2) {
    freshnessNorm = 1.0;
  } else if (priceAgeMinutes <= 5) {
    freshnessNorm = 0.9;
  } else if (priceAgeMinutes <= 10) {
    freshnessNorm = 0.75;
  } else {
    freshnessNorm = 0.6;
  }

  // 5. Holder concentration (weight 15, optional from API)
  const holdersAvailable =
    holderInfo !== null &&
    typeof holderInfo.top10Pct === "number" &&
    Number.isFinite(holderInfo.top10Pct);

  let holdersNorm = 0;
  if (holdersAvailable && holderInfo?.top10Pct !== null) {
    const t10 = holderInfo.top10Pct;
    if (t10 <= 20) holdersNorm = 1.0;
    else if (t10 <= 35) holdersNorm = 0.82;
    else if (t10 <= 50) holdersNorm = 0.62;
    else if (t10 <= 70) holdersNorm = 0.4;
    else holdersNorm = 0.18;
  }

  // 6. Token security signals (weight 15, optional from API)
  const securityAvailable =
    holderInfo !== null &&
    (typeof holderInfo.gtScore === "number" ||
      typeof holderInfo.gtVerified === "boolean");

  let securityNorm = 0;
  if (securityAvailable && holderInfo) {
    if (holderInfo.hasSecurityWarning) {
      securityNorm = 0.25;
    } else if (typeof holderInfo.gtScore === "number") {
      securityNorm = Math.min(1, Math.max(0.2, holderInfo.gtScore / 100));
    } else {
      securityNorm = holderInfo.gtVerified ? 0.9 : 0.65;
    }
  }

  // Redistribute weights if holder or security data unavailable (PRD §7)
  const rawEntries: Array<{
    key: ConfidenceFactorScore["key"];
    label: string;
    originalWeight: number;
    available: boolean;
    norm: number;
    detail: string;
  }> = [
    {
      key: "liquidity",
      label: "Liquidity Depth & Pools",
      originalWeight: CONFIDENCE_WEIGHTS.liquidity,
      available: true,
      norm: liquidityNorm,
      detail: `$${Math.round(liquidityUsd).toLocaleString("en-US")} across ${eligiblePoolsCount} eligible pool(s)`,
    },
    {
      key: "volume",
      label: "Volume Stability",
      originalWeight: CONFIDENCE_WEIGHTS.volume,
      available: true,
      norm: volumeNorm,
      detail: `Daily volume CV ${volumeCv.toFixed(2)} (lower = steadier liquidity)`,
    },
    {
      key: "history",
      label: "OHLCV History Length",
      originalWeight: CONFIDENCE_WEIGHTS.history,
      available: true,
      norm: historyNorm,
      detail: `${ohlcvDays} daily candles in lookback window`,
    },
    {
      key: "freshness",
      label: "Data Freshness",
      originalWeight: CONFIDENCE_WEIGHTS.freshness,
      available: true,
      norm: freshnessNorm,
      detail:
        mode === "demo"
          ? "Real captured snapshot mode (timestamped at capture)"
          : `Live quote age ${priceAgeMinutes.toFixed(1)}m`,
    },
    {
      key: "holders",
      label: "Holder Concentration",
      originalWeight: CONFIDENCE_WEIGHTS.holders,
      available: holdersAvailable,
      norm: holdersNorm,
      detail: holdersAvailable
        ? `Top-10 holders control ${holderInfo?.top10Pct?.toFixed(1)}%`
        : "holder data unavailable — weight redistributed",
    },
    {
      key: "security",
      label: "Token Security Signals",
      originalWeight: CONFIDENCE_WEIGHTS.security,
      available: securityAvailable,
      norm: securityNorm,
      detail: securityAvailable
        ? `GT Score ${holderInfo?.gtScore?.toFixed(0) ?? "n/a"}${holderInfo?.gtVerified ? " · Verified" : ""}`
        : "security data unavailable — weight redistributed",
    },
  ];

  const availableWeightSum = rawEntries
    .filter((e) => e.available)
    .reduce((acc, e) => acc + e.originalWeight, 0);

  const scaleFactor = availableWeightSum > 0 ? 100 / availableWeightSum : 1;

  const factors: ConfidenceFactorScore[] = rawEntries.map((entry) => {
    const effectiveMax = entry.available
      ? Number((entry.originalWeight * scaleFactor).toFixed(2))
      : 0;
    const score = entry.available
      ? Number((entry.norm * effectiveMax).toFixed(2))
      : 0;
    return {
      key: entry.key,
      label: entry.label,
      score,
      maxScore: effectiveMax,
      originalWeight: entry.originalWeight,
      available: entry.available,
      detail: entry.detail,
    };
  });

  const numericScore = Math.min(
    100,
    Math.round(factors.reduce((sum, f) => sum + f.score, 0))
  );

  const unavailableNotes: string[] = [];
  if (!holdersAvailable) unavailableNotes.push("holder data unavailable");
  if (!securityAvailable) unavailableNotes.push("security data unavailable");

  const explanation: string[] = [];
  const rawGrade = scoreToGrade(numericScore);
  let grade = rawGrade;

  let cappedByClmm = false;
  if (hasClmmOrUnknownPool && grade === "A") {
    grade = "B";
    cappedByClmm = true;
    explanation.push(
      "Grade capped at B because eligible liquidity includes CLMM/DLMM or unknown pool structure where total TVL overstates active tick depth."
    );
  }

  let downgradedByReportCard = false;
  let downgradeReason: string | null = null;

  if (reportCard.status !== "OK") {
    grade = downgradeOneGrade(grade);
    downgradedByReportCard = true;
    downgradeReason =
      "Report Card unavailable (fewer than 20 large historical trades) — grade lowered by 1 tier.";
    explanation.push(downgradeReason);
  } else if (
    reportCard.conservative &&
    reportCard.conservative.medianAbsErrorPp >
      REPORT_CARD_CONFIG.maxMedianErrorPp
  ) {
    grade = downgradeOneGrade(grade);
    downgradedByReportCard = true;
    downgradeReason = `Report Card median error (${reportCard.conservative.medianAbsErrorPp.toFixed(2)} pp) exceeds ${REPORT_CARD_CONFIG.maxMedianErrorPp.toFixed(1)} pp — grade lowered by 1 tier.`;
    explanation.push(downgradeReason);
  } else if (reportCard.conservative) {
    explanation.push(
      `Model Report Card calibrated across ${reportCard.n} large trades (median error ${reportCard.conservative.medianAbsErrorPp.toFixed(2)} pp).`
    );
  }

  if (unavailableNotes.length > 0) {
    explanation.push(
      `Weights redistributed evenly across available dimensions (${unavailableNotes.join(", ")}).`
    );
  }

  return {
    grade,
    rawGrade,
    numericScore,
    cappedByClmm,
    downgradedByReportCard,
    downgradeReason,
    unavailableNotes,
    factors,
    explanation,
  };
}
