import { describe, expect, it } from "vitest";
import { DEFAULT_ASSUMPTIONS, USDC_MINT } from "@/core/config";
import { evaluatePosition } from "@/core/models";
import type { OhlcvCandle, RawTokenSnapshot } from "@/core/types";

function makeCandles(days: number, vol: number): OhlcvCandle[] {
  return Array.from({ length: days }, (_, i) => ({
    timestamp: 1_760_000_000 + i * 86_400,
    open: 1,
    high: 1.02,
    low: 0.98,
    close: 1 + (i % 2 === 0 ? 0.02 : -0.02),
    volumeUsd: vol,
  }));
}

function baseSnap(overrides?: Partial<RawTokenSnapshot>): RawTokenSnapshot {
  return {
    mint: "GateTestMint1111111111111111111111111111111",
    symbol: "GATE",
    name: "Gate Test",
    decimals: 6,
    priceUsd: 2.0,
    priceCapturedAt: "2026-12-06T12:00:00.000Z",
    pools: [
      {
        address: "PoolGate11111111111111111111111111111111111",
        name: "GATE / USDC",
        dexId: "raydium",
        dexName: "raydium",
        poolType: "amm",
        reserveUsd: 100_000,
        volume24hUsd: 20_000,
        baseTokenMint: "GateTestMint1111111111111111111111111111111",
        quoteTokenMint: USDC_MINT,
        quoteTokenSymbol: "USDC",
      },
    ],
    ohlcv: makeCandles(20, 25_000),
    trades: [],
    primaryPoolAddress: "PoolGate11111111111111111111111111111111111",
    holderInfo: null,
    endpointsUsed: ["/onchain/simple/networks/solana/token_price/{addresses}"],
    ...overrides,
  };
}

describe("Hard Data-Honesty Gate (Insufficient Data)", () => {
  it("gates NO_PRICE when snapshot or spot price is missing", () => {
    const res = evaluatePosition({
      holding: { mint: "MissingMint1111111111111111111111111111111", amount: 1000 },
      snapshot: undefined,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.status).toBe("UNVALUED");
    expect(res.reasonCode).toBe("NO_PRICE");
    expect(res.exitValueLowUsd).toBeNull();
    expect(res.exitValueHighUsd).toBeNull();
    expect(res.daysToExit).toBeNull();
    expect(res.confidence.grade).toBe("GATED");
    expect(res.provenance.markValue).toBeDefined();
  });

  it("gates NO_POOL when no DEX pools exist", () => {
    const res = evaluatePosition({
      holding: { mint: "GateTestMint1111111111111111111111111111111", amount: 1000 },
      snapshot: baseSnap({ pools: [] }),
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.status).toBe("UNVALUED");
    expect(res.reasonCode).toBe("NO_POOL");
    expect(res.exitValueLowUsd).toBeNull();
    expect(res.daysToExit).toBeNull();
  });

  it("gates BELOW_MIN_LIQ when highest pool reserve is below $1,000", () => {
    const snap = baseSnap();
    snap.pools[0].reserveUsd = 420;
    const res = evaluatePosition({
      holding: { mint: snap.mint, amount: 1000 },
      snapshot: snap,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.status).toBe("UNVALUED");
    expect(res.reasonCode).toBe("BELOW_MIN_LIQ");
    expect(res.markValueUsd).toBe(2000);
    expect(res.exitValueLowUsd).toBeNull();
    expect(res.daysToExit).toBeNull();
  });

  it("gates STALE in live mode when price age exceeds 15 minutes", () => {
    const res = evaluatePosition({
      holding: { mint: "GateTestMint1111111111111111111111111111111", amount: 1000 },
      snapshot: baseSnap({ priceCapturedAt: "2026-12-06T11:30:00.000Z" }),
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "live",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.status).toBe("UNVALUED");
    expect(res.reasonCode).toBe("STALE");
    expect(res.exitValueLowUsd).toBeNull();
    expect(res.daysToExit).toBeNull();
  });

  it("gates INSUFFICIENT_OHLCV when daily candle count < 7", () => {
    const res = evaluatePosition({
      holding: { mint: "GateTestMint1111111111111111111111111111111", amount: 1000 },
      snapshot: baseSnap({ ohlcv: makeCandles(4, 15_000) }),
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.status).toBe("UNVALUED");
    expect(res.reasonCode).toBe("INSUFFICIENT_OHLCV");
    expect(res.exitValueLowUsd).toBeNull();
    expect(res.daysToExit).toBeNull();
  });

  it("gates ZERO_VOLUME when 30d median daily pool volume is 0", () => {
    const res = evaluatePosition({
      holding: { mint: "GateTestMint1111111111111111111111111111111", amount: 1000 },
      snapshot: baseSnap({ ohlcv: makeCandles(20, 0) }),
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    expect(res.status).toBe("UNVALUED");
    expect(res.reasonCode).toBe("ZERO_VOLUME");
    expect(res.exitValueLowUsd).toBeNull();
    expect(res.daysToExit).toBeNull();
  });
});
