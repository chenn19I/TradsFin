import { describe, expect, it } from "vitest";
import {
  DEFAULT_ASSUMPTIONS,
  SOL_MINT,
  USDC_MINT,
} from "@/core/config";
import {
  computeDaysToExit,
  computeMaxSafeSize,
  computeModelA,
  computeModelB,
  computeVolatilityAndVolume,
  evaluatePortfolio,
  evaluatePosition,
} from "@/core/models";
import { getRwaMarketStatus } from "@/core/rwa-hours";
import type { OhlcvCandle, PoolTrade, RawTokenSnapshot } from "@/core/types";

function makeSyntheticOhlcv(
  days: number,
  dailyVolUsd: number,
  dailyLogRetMagnitude = 0.05
): OhlcvCandle[] {
  const out: OhlcvCandle[] = [];
  let price = 1.0;
  const start = 1_760_000_000;
  for (let i = 0; i < days; i += 1) {
    if (i > 0) {
      const sign = i % 2 === 0 ? 1 : -1;
      price = price * Math.exp(sign * dailyLogRetMagnitude);
    }
    out.push({
      timestamp: start + i * 86_400,
      open: price,
      high: price * 1.02,
      low: price * 0.98,
      close: price,
      volumeUsd: dailyVolUsd,
    });
  }
  return out;
}

function makeHealthySnapshot(
  mint: string,
  symbol: string,
  opts?: {
    priceUsd?: number;
    reserveUsd?: number;
    ohlcv?: OhlcvCandle[];
    poolType?: "amm" | "clmm";
    dexId?: string;
    trades?: PoolTrade[];
    isRwaOverride?: boolean;
  }
): RawTokenSnapshot {
  return {
    mint,
    symbol,
    name: symbol,
    decimals: 6,
    priceUsd: opts?.priceUsd ?? 1.0,
    priceCapturedAt: "2026-12-06T12:00:00.000Z",
    isRwaOverride: opts?.isRwaOverride,
    pools: [
      {
        address: "Pool1111111111111111111111111111111111111111",
        name: `${symbol} / USDC`,
        dexId: opts?.dexId ?? "raydium",
        dexName: opts?.dexId ?? "raydium",
        poolType: opts?.poolType ?? "amm",
        reserveUsd: opts?.reserveUsd ?? 200_000,
        volume24hUsd: 50_000,
        baseTokenMint: mint,
        quoteTokenMint: USDC_MINT,
        quoteTokenSymbol: "USDC",
      },
    ],
    ohlcv: opts?.ohlcv ?? makeSyntheticOhlcv(30, 50_000, 0.048),
    trades: opts?.trades ?? [],
    primaryPoolAddress: "Pool1111111111111111111111111111111111111111",
    holderInfo: {
      holderCount: 15_000,
      top10Pct: 22,
      top11To20Pct: 8,
      top21To30Pct: 5,
      gtScore: 88,
      gtVerified: true,
      hasSecurityWarning: false,
    },
    endpointsUsed: ["/onchain/simple/networks/solana/token_price/{addresses}"],
  };
}

describe("Core Valuation Models & PRD TC-01", () => {
  it("matches PRD TC-01 hand calculations within 1 cent and 0.01%", () => {
    // L = 200,000, Q = 10,000, f = 0.0025, sigma = 0.05, V = 50,000, k = 1, p = 0.10, I_max = 0.02
    const L = 200_000;
    const Q = 10_000;
    const f = 0.0025;
    const sigma = 0.05;
    const V = 50_000;
    const k = 1.0;
    const p = 0.1;
    const h = 0.0;
    const iMax = 0.02;

    const sA = computeModelA(Q, L);
    const sB = computeModelB(Q, V, sigma, k);
    const sStar = Math.max(sA, sB);
    const sMin = Math.min(sA, sB);

    const exitLow = Q * (1 - Math.min(1, sStar + f));
    const exitHigh = Q * (1 - Math.min(1, sMin + f));
    const days = computeDaysToExit(Q, V, p, h);
    const maxSize = computeMaxSafeSize(L, V, sigma, k, iMax);

    expect(sA * 100).toBeCloseTo(9.0909, 3);
    expect(sB * 100).toBeCloseTo(2.2361, 3);
    expect(sStar * 100).toBeCloseTo(9.0909, 3);
    expect(exitLow).toBeCloseTo(9065.91, 2);
    expect(exitHigh).toBeCloseTo(9751.39, 2);
    expect(days.days).toBeCloseTo(1.8, 4);
    expect(days.label).toBe("1.8 days");
    expect(maxSize.qA).toBeCloseTo(2040.82, 2);
    expect(maxSize.qB).toBeCloseTo(8000.0, 2);
    expect(maxSize.qMax).toBeCloseTo(2040.82, 2);
  });

  it("handles zero volatility (sigma = 0) cleanly without NaN or Infinity maxSafeSize", () => {
    const sB = computeModelB(10_000, 50_000, 0, 1.0);
    const maxSize = computeMaxSafeSize(200_000, 50_000, 0, 1.0, 0.02);
    expect(sB).toBe(0);
    expect(Number.isFinite(maxSize.qMax)).toBe(true);
    expect(maxSize.qMax).toBeCloseTo(2040.82, 2);
  });

  it("clamps Exit Value to [0, Mark] even when s* + f > 1", () => {
    const snap = makeHealthySnapshot("TokenHighImpact111111111111111111111111111", "HIMP", {
      reserveUsd: 2_000,
      ohlcv: makeSyntheticOhlcv(30, 5_000, 0.08),
    });
    const res = evaluatePosition({
      holding: { mint: snap.mint, amount: 1_000_000 },
      snapshot: snap,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });

    expect(res.status).toBe("VALUED");
    expect(res.exitValueLowUsd).toBeGreaterThanOrEqual(0);
    expect(res.exitValueHighUsd).toBeGreaterThanOrEqual(res.exitValueLowUsd!);
    expect(res.exitValueHighUsd).toBeLessThanOrEqual(res.markValueUsd!);
  });

  it("formats Days to Exit labels for < 1 day and > 1 year accurately", () => {
    const fast = computeDaysToExit(500, 100_000, 0.1, 0);
    const slow = computeDaysToExit(5_000_000, 20_000, 0.1, 0);
    expect(fast.label).toBe("< 1 day");
    expect(slow.label).toBe("> 1 year");
  });

  it("values USD numeraire stablecoins with zero slippage and liquid reference flag", () => {
    const usdcSnap = makeHealthySnapshot(USDC_MINT, "USDC", { priceUsd: 1.0 });
    usdcSnap.pools = [];
    usdcSnap.ohlcv = [];
    const res = evaluatePosition({
      holding: { mint: USDC_MINT, amount: 50_000 },
      snapshot: usdcSnap,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.status).toBe("VALUED");
    expect(res.exitValueLowUsd).toBe(50_000);
    expect(res.confidence.grade).toBe("A");
    expect(res.flags.some((f) => f.code === "LIQUID_REFERENCE")).toBe(true);
  });

  it("detects RWA reference market OPEN on weekday NY session and CLOSED on Sunday", () => {
    const rwaMint = "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6";
    // Monday Dec 7, 2026 15:00 UTC = 10:00 AM ET (Market Open)
    const openStatus = getRwaMarketStatus(rwaMint, "2026-12-07T15:00:00.000Z");
    expect(openStatus.isRwa).toBe(true);
    expect(openStatus.status).toBe("OPEN");

    // Sunday Dec 6, 2026 15:00 UTC = 10:00 AM ET (Market Closed)
    const closedStatus = getRwaMarketStatus(rwaMint, "2026-12-06T15:00:00.000Z");
    expect(closedStatus.isRwa).toBe(true);
    expect(closedStatus.status).toBe("CLOSED");
  });

  it("flags volume anomaly mirage heuristic when 24h volume > 10x pool liquidity", () => {
    const snap = makeHealthySnapshot("MirageToken1111111111111111111111111111111", "MRG", {
      reserveUsd: 10_000,
    });
    snap.pools[0].volume24hUsd = 250_000; // 25x liquidity
    const res = evaluatePosition({
      holding: { mint: snap.mint, amount: 1_000 },
      snapshot: snap,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.flags.some((f) => f.code === "VOLUME_ANOMALY")).toBe(true);
  });

  it("uses median rather than mean for daily volume so 1 spike candle does not inflate Days capacity", () => {
    const ohlcv = makeSyntheticOhlcv(15, 10_000, 0.02);
    ohlcv[7].volumeUsd = 5_000_000; // 1 giant wash-trade spike
    const stats = computeVolatilityAndVolume(ohlcv, 30);
    expect(stats.medianVolumeUsd).toBe(10_000);
    expect(stats.volumeCv).toBeGreaterThan(1.5);
  });

  it("satisfies mathematical monotonicity invariants across Q and L", () => {
    const qValues = [100, 1_000, 10_000, 100_000, 1_000_000];
    for (let i = 1; i < qValues.length; i += 1) {
      expect(computeModelA(qValues[i], 200_000)).toBeGreaterThan(
        computeModelA(qValues[i - 1], 200_000)
      );
      expect(computeModelB(qValues[i], 50_000, 0.05, 1)).toBeGreaterThanOrEqual(
        computeModelB(qValues[i - 1], 50_000, 0.05, 1)
      );
      expect(computeDaysToExit(qValues[i], 50_000, 0.1, 0).days).toBeGreaterThan(
        computeDaysToExit(qValues[i - 1], 50_000, 0.1, 0).days
      );
    }
    expect(computeModelA(10_000, 1e12)).toBeLessThan(1e-7);
  });

  it("caps portfolio analysis at top 50 positions and sorts valued positions by descending haircut", () => {
    const holdings = [];
    const snapshots: Record<string, RawTokenSnapshot> = {};
    for (let i = 0; i < 55; i += 1) {
      const mint = `TokenMint${String(i).padStart(2, "0")}111111111111111111111111111111111`;
      holdings.push({ mint, amount: 1_000 + i * 200 });
      snapshots[mint] = makeHealthySnapshot(mint, `T${i}`, {
        reserveUsd: i % 2 === 0 ? 100_000 : 20_000,
      });
    }
    const port = evaluatePortfolio({
      holdings,
      snapshots,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });

    expect(port.notAnalyzedCount).toBe(5);
    expect(port.valuedPositions.length).toBe(50);
    for (let i = 1; i < port.valuedPositions.length; i += 1) {
      expect(port.valuedPositions[i - 1].haircutUsd!).toBeGreaterThanOrEqual(
        port.valuedPositions[i].haircutUsd!
      );
    }
  });

  it("aggregates portfolio Exit Value as sum of position exits and Days to Exit as max bottleneck", () => {
    const mA = "MintAlpha1111111111111111111111111111111111";
    const mB = "MintBeta22222222222222222222222222222222222";
    const sA = makeHealthySnapshot(mA, "ALP", {
      reserveUsd: 500_000,
      ohlcv: makeSyntheticOhlcv(30, 100_000, 0.03),
    });
    const sB = makeHealthySnapshot(mB, "BET", {
      reserveUsd: 50_000,
      ohlcv: makeSyntheticOhlcv(30, 10_000, 0.06),
    });
    const port = evaluatePortfolio({
      holdings: [
        { mint: mA, amount: 10_000 },
        { mint: mB, amount: 10_000 },
      ],
      snapshots: { [mA]: sA, [mB]: sB },
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });

    const sumExitLow = port.valuedPositions.reduce(
      (sum, p) => sum + (p.exitValueLowUsd ?? 0),
      0
    );
    const maxDays = Math.max(
      ...port.valuedPositions.map((p) => p.daysToExit ?? 0)
    );
    expect(port.totalExitValueLowUsd).toBeCloseTo(sumExitLow, 6);
    expect(port.portfolioDaysToExit).toBeCloseTo(maxDays, 6);
  });

  it("marks native SOL with liquid reference flag when evaluated via pools", () => {
    const solSnap = makeHealthySnapshot(SOL_MINT, "SOL", {
      priceUsd: 60,
      reserveUsd: 5_000_000,
    });
    const res = evaluatePosition({
      holding: { mint: SOL_MINT, amount: 500 },
      snapshot: solSnap,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.isLiquidReference).toBe(true);
    expect(res.flags.some((f) => f.code === "LIQUID_REFERENCE")).toBe(true);
  });
});
