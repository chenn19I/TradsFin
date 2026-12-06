import { describe, expect, it } from "vitest";
import { computeConfidenceGrade } from "@/core/confidence";
import { computeModelReportCard } from "@/core/report-card";
import type { PoolTrade } from "@/core/types";

function buildTradeSeries(largeImpactOffsetPct: number, largeCount = 25): PoolTrade[] {
  const trades: PoolTrade[] = [];
  const baseTs = 1_760_000_000;
  let seq = 0;

  for (let i = 0; i < largeCount; i += 1) {
    const tAnchor = baseTs + i * 600;
    // Small trades (< median) in the 5-minute pre-trade window establish refPrice = 1.00
    for (let s = 0; s < 5; s += 1) {
      seq += 1;
      trades.push({
        txHash: `small_${seq}`,
        timestamp: tAnchor + s * 30,
        kind: "buy",
        volumeUsd: 80 + s * 10,
        executionPriceUsd: 1.0,
      });
    }
    // Large trade >= $500 and above P90 size
    seq += 1;
    trades.push({
      txHash: `large_${seq}`,
      timestamp: tAnchor + 200,
      kind: "sell",
      volumeUsd: 10_000,
      executionPriceUsd: 1.0 - largeImpactOffsetPct / 100,
    });
  }
  return trades;
}

describe("Model Report Card & Confidence Grade Calibration", () => {
  it("returns NOT_ENOUGH_TRADES when fewer than 20 large trades exist", () => {
    const smallBatch = buildTradeSeries(2.0, 12);
    const rc = computeModelReportCard({
      trades: smallBatch,
      poolAddress: "Pool111",
      liquidityUsd: 200_000,
      dailyVolatility: 0.05,
      medianVolumeUsd: 50_000,
      kMultiplier: 1.0,
    });
    expect(rc.status).toBe("NOT_ENOUGH_TRADES");
    expect(rc.n).toBe(12);
    expect(rc.modelA).toBeNull();
  });

  it("computes median error, P90 error, and % too optimistic accurately on calibrated trades", () => {
    // At L=200k, Q=10k -> Model A predicts 9.09%, Model B (sigma=0.05, V=50k) predicts 2.24%
    // If realized impact is 12.0%, conservative model (9.09%) is ~2.91pp too optimistic on 100% of trades
    const trades = buildTradeSeries(12.0, 22);
    const rc = computeModelReportCard({
      trades,
      poolAddress: "Pool111",
      liquidityUsd: 200_000,
      dailyVolatility: 0.05,
      medianVolumeUsd: 50_000,
      kMultiplier: 1.0,
    });

    expect(rc.status).toBe("OK");
    expect(rc.n).toBe(22);
    expect(rc.conservative).not.toBeNull();
    expect(rc.conservative!.medianAbsErrorPp).toBeCloseTo(12.0 - 9.0909, 2);
    expect(rc.conservative!.tooOptimisticPct).toBeCloseTo(100, 1);
  });

  it("downgrades Confidence Grade by 1 tier when Report Card median error exceeds 3.0pp", () => {
    // Realized impact = 14.0% vs conservative prediction 9.09% -> error ~ 4.91pp (> 3.0pp)
    const noisyTrades = buildTradeSeries(14.0, 22);
    const rc = computeModelReportCard({
      trades: noisyTrades,
      poolAddress: "Pool111",
      liquidityUsd: 200_000,
      dailyVolatility: 0.05,
      medianVolumeUsd: 50_000,
      kMultiplier: 1.0,
    });

    const grade = computeConfidenceGrade({
      gatePassed: true,
      isUsdNumeraire: false,
      liquidityUsd: 6_000_000,
      eligiblePoolsCount: 3,
      volumeCv: 0.25,
      ohlcvDays: 30,
      priceAgeMinutes: 1,
      mode: "live",
      hasClmmOrUnknownPool: false,
      holderInfo: {
        holderCount: 50_000,
        top10Pct: 15,
        top11To20Pct: 6,
        top21To30Pct: 4,
        gtScore: 95,
        gtVerified: true,
        hasSecurityWarning: false,
      },
      reportCard: rc,
    });

    expect(grade.rawGrade).toBe("A");
    expect(grade.downgradedByReportCard).toBe(true);
    expect(grade.grade).toBe("B");
  });

  it("caps Grade at B for CLMM/unknown pools and drops to C if Report Card also missing", () => {
    const missingRc = computeModelReportCard({
      trades: [],
      poolAddress: "PoolClmm",
      liquidityUsd: 6_000_000,
      dailyVolatility: 0.04,
      medianVolumeUsd: 1_000_000,
      kMultiplier: 1.0,
    });

    const grade = computeConfidenceGrade({
      gatePassed: true,
      isUsdNumeraire: false,
      liquidityUsd: 6_000_000,
      eligiblePoolsCount: 3,
      volumeCv: 0.2,
      ohlcvDays: 30,
      priceAgeMinutes: 1,
      mode: "demo",
      hasClmmOrUnknownPool: true,
      holderInfo: null,
      reportCard: missingRc,
    });

    expect(grade.cappedByClmm).toBe(true);
    expect(grade.downgradedByReportCard).toBe(true);
    expect(grade.unavailableNotes.length).toBe(2);
    expect(grade.grade).toBe("C");
  });
});
