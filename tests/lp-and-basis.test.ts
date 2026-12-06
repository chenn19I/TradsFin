import { describe, expect, it } from "vitest";
import { analyzePortfolioHedges, mapSymbolToPerpIndex } from "@/core/basis";
import { DEFAULT_ASSUMPTIONS, SOL_MINT, USDC_MINT } from "@/core/config";
import {
  analyzeLpOpportunities,
  computeClmmMetrics,
  computeFullRangeIL,
} from "@/core/lp-planner";
import { evaluatePortfolio } from "@/core/models";
import { computeDeRiskPlan } from "@/core/optimizer";
import type { OhlcvCandle, RawTokenSnapshot } from "@/core/types";

function makeTrendOhlcv(
  startPrice: number,
  endPrice: number,
  days = 30,
  dailyVolUsd = 80_000
): OhlcvCandle[] {
  return Array.from({ length: days }, (_, i) => {
    const t = i / (days - 1);
    const close = startPrice * (1 - t) + endPrice * t;
    return {
      timestamp: 1_760_000_000 + i * 86_400,
      open: close,
      high: close * 1.01,
      low: close * 0.99,
      close,
      volumeUsd: dailyVolUsd,
    };
  });
}

describe("LP Reality Check, Perp Basis Hedge & Auto-De-Risk Optimizer", () => {
  it("computes exact Full-Range Constant-Product Impermanent Loss", () => {
    expect(computeFullRangeIL(1.0)).toBeCloseTo(0, 8);
    // At 2x price move: 2*sqrt(2)/3 - 1 = -0.057190958...
    expect(computeFullRangeIL(2.0)).toBeCloseTo(-0.057191, 5);
    expect(computeFullRangeIL(0.5)).toBeCloseTo(-0.057191, 5);
  });

  it("computes CLMM time-in-range, efficiency, and out-of-range detection", () => {
    // Linear move from $1.00 to $1.40 across 30 days.
    // ±25% band = [0.75, 1.25] -> stays in range until day ~18 -> ~63% in range, ends outOfRange=true
    const trend = makeTrendOhlcv(1.0, 1.4, 30);
    const clmm = computeClmmMetrics(trend, 0.25);

    expect(clmm.pLow).toBeCloseTo(0.75, 6);
    expect(clmm.pHigh).toBeCloseTo(1.25, 6);
    expect(clmm.outOfRange).toBe(true);
    expect(clmm.timeInRangePct).toBeGreaterThan(50);
    expect(clmm.timeInRangePct).toBeLessThan(80);
    expect(clmm.efficiency).toBeGreaterThan(2);
    expect(clmm.clmmIlPct).toBeLessThan(0);
  });

  it("compares AMM vs CLMM pools in analyzeLpOpportunities and identifies positive net vs IL trap", () => {
    const mint = "LpMint11111111111111111111111111111111111111";
    const snap: RawTokenSnapshot = {
      mint,
      symbol: "LPT",
      name: "LP Token",
      decimals: 6,
      priceUsd: 1.0,
      priceCapturedAt: "2026-12-06T12:00:00.000Z",
      pools: [
        {
          address: "HighVolPool111",
          name: "LPT / USDC",
          dexId: "orca",
          dexName: "orca",
          poolType: "clmm",
          reserveUsd: 100_000,
          volume24hUsd: 250_000, // high 2.5x daily turnover
          baseTokenMint: mint,
          quoteTokenMint: USDC_MINT,
          quoteTokenSymbol: "USDC",
        },
        {
          address: "LowVolAmm111",
          name: "LPT / SOL",
          dexId: "raydium",
          dexName: "raydium",
          poolType: "amm",
          reserveUsd: 100_000,
          volume24hUsd: 5_000, // low 0.05x turnover -> fees < IL
          baseTokenMint: mint,
          quoteTokenMint: SOL_MINT,
          quoteTokenSymbol: "SOL",
        },
      ],
      ohlcv: makeTrendOhlcv(1.0, 1.45, 30, 60_000),
      trades: [],
      primaryPoolAddress: "HighVolPool111",
      holderInfo: null,
      endpointsUsed: ["/onchain/networks/solana/tokens/{address}/pools"],
    };

    const port = evaluatePortfolio({
      holdings: [{ mint, amount: 25_000 }],
      snapshots: { [mint]: snap },
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });

    const report = analyzeLpOpportunities(
      port.valuedPositions[0],
      0.5,
      DEFAULT_ASSUMPTIONS.defaultFee
    );
    expect(report.pools.length).toBe(2);
    expect(report.bestPool?.pool.address).toBe("HighVolPool111");
    expect(report.bestPool?.netLpVsHodlUsd).toBeGreaterThan(0);
    expect(report.pools[1].verdict).toBe("IL_TRAP");
  });

  it("analyzes Perp Hedgeability, Funding Carry, and Unhedgeable Long-Tail tokens", () => {
    expect(mapSymbolToPerpIndex("cbBTC")).toBe("BTC");
    expect(mapSymbolToPerpIndex("$WIF")).toBe("WIF");

    const thinMint = "ThinTail111111111111111111111111111111111111";
    const snapshots: Record<string, RawTokenSnapshot> = {
      [SOL_MINT]: {
        mint: SOL_MINT,
        symbol: "SOL",
        name: "Solana",
        decimals: 9,
        priceUsd: 60,
        priceCapturedAt: "2026-12-06T12:00:00.000Z",
        pools: [
          {
            address: "SolPool",
            name: "SOL / USDC",
            dexId: "raydium",
            dexName: "raydium",
            poolType: "amm",
            reserveUsd: 10_000_000,
            volume24hUsd: 5_000_000,
            baseTokenMint: SOL_MINT,
            quoteTokenMint: USDC_MINT,
            quoteTokenSymbol: "USDC",
          },
        ],
        ohlcv: makeTrendOhlcv(60, 62, 30, 5_000_000),
        trades: [],
        primaryPoolAddress: "SolPool",
        holderInfo: null,
        endpointsUsed: [],
      },
      [thinMint]: {
        mint: thinMint,
        symbol: "TINY",
        name: "Tiny Token",
        decimals: 6,
        priceUsd: 1.0,
        priceCapturedAt: "2026-12-06T12:00:00.000Z",
        pools: [
          {
            address: "TinyPool",
            name: "TINY / USDC",
            dexId: "raydium",
            dexName: "raydium",
            poolType: "amm",
            reserveUsd: 25_000,
            volume24hUsd: 8_000,
            baseTokenMint: thinMint,
            quoteTokenMint: USDC_MINT,
            quoteTokenSymbol: "USDC",
          },
        ],
        ohlcv: makeTrendOhlcv(1.0, 1.05, 30, 8_000),
        trades: [],
        primaryPoolAddress: "TinyPool",
        holderInfo: null,
        endpointsUsed: [],
      },
    };

    const port = evaluatePortfolio({
      holdings: [
        { mint: SOL_MINT, amount: 1_000 }, // $60,000
        { mint: thinMint, amount: 20_000 }, // $20,000 -> ~22.5 days to exit
      ],
      snapshots,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });

    const summary = analyzePortfolioHedges(port, [
      {
        market: "Binance (Futures)",
        symbol: "SOLUSDT",
        indexId: "SOL",
        priceUsd: 62,
        basisPct: 0.08,
        spreadPct: 0.01,
        fundingRate8hPct: 0.01,
        openInterestUsd: 250_000_000,
        volume24hUsd: 900_000_000,
        lastTradedAt: 1_796_565_000,
      },
    ]);

    expect(summary.hedgeableMarkUsd).toBe(60_000);
    expect(summary.unhedgeableMarkUsd).toBe(20_000);
    expect(summary.hedgeableSharePct).toBeCloseTo(75, 1);
    const solHedge = summary.analyses.find((a) => a.symbol === "SOL")!;
    expect(solHedge.hedgeStatus).toBe("HEDGEABLE");
    expect(solHedge.annualizedFundingPct).toBeCloseTo(10.95, 2);
  });

  it("computes Auto-De-Risk rebalance plan that lowers portfolio haircut and rotates trims into USDC", () => {
    const illiquidMint = "Illiq111111111111111111111111111111111111111";
    const snapshots: Record<string, RawTokenSnapshot> = {
      [illiquidMint]: {
        mint: illiquidMint,
        symbol: "ILLQ",
        name: "Illiquid Bag",
        decimals: 6,
        priceUsd: 1.0,
        priceCapturedAt: "2026-12-06T12:00:00.000Z",
        pools: [
          {
            address: "IllqPool",
            name: "ILLQ / USDC",
            dexId: "raydium",
            dexName: "raydium",
            poolType: "amm",
            reserveUsd: 100_000,
            volume24hUsd: 20_000,
            baseTokenMint: illiquidMint,
            quoteTokenMint: USDC_MINT,
            quoteTokenSymbol: "USDC",
          },
        ],
        ohlcv: makeTrendOhlcv(1.0, 1.15, 30, 20_000),
        trades: [],
        primaryPoolAddress: "IllqPool",
        holderInfo: null,
        endpointsUsed: [],
      },
    };

    const plan = computeDeRiskPlan({
      holdings: [{ mint: illiquidMint, amount: 40_000 }], // $40k in $100k pool -> huge haircut & > 15d exit
      snapshots,
      assumptions: DEFAULT_ASSUMPTIONS,
      targets: { maxHaircutPct: 5.0, maxDaysToExit: 5.0 },
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });

    expect(plan.trims.length).toBe(1);
    expect(plan.rotatedToUsdcUsd).toBeGreaterThan(20_000);
    expect(plan.afterPortfolio.totalHaircutPct).toBeLessThan(
      plan.beforePortfolio.totalHaircutPct
    );
    expect(plan.afterPortfolio.totalMarkValueUsd).toBeCloseTo(
      plan.beforePortfolio.totalMarkValueUsd,
      0
    );
    expect(plan.haircutSavedUsd).toBeGreaterThan(0);
  });
});
