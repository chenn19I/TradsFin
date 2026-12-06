import { describe, expect, it } from "vitest";
import {
  createSignedSnapshotBundle,
  verifyAttestationDocument,
} from "@/core/attestation";
import { DEFAULT_ASSUMPTIONS, SOL_MINT, USDC_MINT } from "@/core/config";
import { evaluatePortfolio } from "@/core/models";
import {
  PRESET_STRESS_SCENARIOS,
  generateTwapEscapePlan,
  runBlackSwanSimulation,
  runWhaleRaceSimulation,
} from "@/core/stress";
import type { OhlcvCandle, RawTokenSnapshot } from "@/core/types";

function makeOhlcv(volUsd = 50_000): OhlcvCandle[] {
  return Array.from({ length: 30 }, (_, i) => ({
    timestamp: 1_760_000_000 + i * 86_400,
    open: 1,
    high: 1.03,
    low: 0.97,
    close: 1 * Math.exp((i % 2 === 0 ? 1 : -1) * 0.04),
    volumeUsd: volUsd,
  }));
}

function buildDemoState() {
  const tokenMint = "AltToken111111111111111111111111111111111111";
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
          address: "SolPool111",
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
      ohlcv: makeOhlcv(5_000_000),
      trades: [],
      primaryPoolAddress: "SolPool111",
      holderInfo: {
        holderCount: 100_000,
        top10Pct: 18,
        top11To20Pct: 5,
        top21To30Pct: 3,
        gtScore: 95,
        gtVerified: true,
        hasSecurityWarning: false,
      },
      endpointsUsed: ["/onchain/networks/solana/tokens/{address}/pools"],
    },
    [tokenMint]: {
      mint: tokenMint,
      symbol: "ALT",
      name: "Long Tail Alt",
      decimals: 6,
      priceUsd: 1.0,
      priceCapturedAt: "2026-12-06T12:00:00.000Z",
      pools: [
        {
          address: "AltPool111",
          name: "ALT / SOL",
          dexId: "raydium",
          dexName: "raydium",
          poolType: "amm",
          reserveUsd: 200_000,
          volume24hUsd: 60_000,
          baseTokenMint: tokenMint,
          quoteTokenMint: SOL_MINT,
          quoteTokenSymbol: "SOL",
        },
      ],
      ohlcv: makeOhlcv(60_000),
      trades: [],
      primaryPoolAddress: "AltPool111",
      holderInfo: {
        holderCount: 4_000,
        top10Pct: 62,
        top11To20Pct: 12,
        top21To30Pct: 6,
        gtScore: 78,
        gtVerified: false,
        hasSecurityWarning: false,
      },
      endpointsUsed: ["/onchain/networks/solana/tokens/{address}/pools"],
    },
  };

  const holdings = [
    { mint: SOL_MINT, amount: 1_000 },
    { mint: tokenMint, amount: 45_000 },
  ];

  const portfolio = evaluatePortfolio({
    holdings,
    snapshots,
    assumptions: DEFAULT_ASSUMPTIONS,
    mode: "demo",
    nowIso: "2026-12-06T12:00:00.000Z",
    capturedAt: "2026-12-06T12:00:00.000Z",
  });

  return { holdings, snapshots, portfolio, tokenMint };
}

describe("Black Swan, Whale Race, TWAP & Cryptographic Attestation", () => {
  it("reduces Exit Value strictly under Black Swan shocks", () => {
    const { holdings, snapshots } = buildDemoState();
    const res = runBlackSwanSimulation({
      holdings,
      snapshots,
      assumptions: DEFAULT_ASSUMPTIONS,
      scenario: PRESET_STRESS_SCENARIOS[4], // black-swan-combo
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });

    expect(res.stressedPortfolio.totalExitValueLowUsd).toBeLessThan(
      res.normalPortfolio.totalExitValueLowUsd
    );
    expect(res.additionalHaircutUsd).toBeGreaterThan(0);
  });

  it("models sequential reserve depletion in Whale Race (1st >= Behind 1 >= Behind 3)", () => {
    const { portfolio, tokenMint } = buildDemoState();
    const altPos = portfolio.valuedPositions.find((p) => p.mint === tokenMint)!;
    const race = runWhaleRaceSimulation({
      position: altPos,
      assumptions: DEFAULT_ASSUMPTIONS,
      whaleSellFraction: 0.3,
    });

    expect(race.dataBackedByHoldersApi).toBe(true);
    expect(race.steps.length).toBe(3);
    expect(race.steps[0].yourExitUsd).toBeGreaterThan(race.steps[1].yourExitUsd);
    expect(race.steps[1].yourExitUsd).toBeGreaterThan(race.steps[2].yourExitUsd);
    expect(race.steps[2].extraLossVsFirstUsd).toBeGreaterThan(0);
  });

  it("produces TWAP escape tranches that save slippage vs single-shot liquidation", () => {
    const { portfolio, tokenMint } = buildDemoState();
    const altPos = portfolio.valuedPositions.find((p) => p.mint === tokenMint)!;
    const plan = generateTwapEscapePlan(altPos, DEFAULT_ASSUMPTIONS);

    expect(plan.recommendedTranches).toBeGreaterThan(1);
    expect(plan.twapExpectedExitUsd).toBeGreaterThan(plan.singleShotExitUsd);
    expect(plan.estimatedSlippageSavedUsd).toBeGreaterThan(0);
  });

  it("creates deterministic SHA-256 attestation bundles and rejects tampered JSON", async () => {
    const { portfolio } = buildDemoState();
    const bundle = await createSignedSnapshotBundle(portfolio);
    expect(bundle.hashHex).toMatch(/^[0-9a-f]{64}$/);
    expect(bundle.memoText).toContain("TRADSFIN:v1:");

    const cleanCheck = await verifyAttestationDocument(bundle.jsonDocument);
    expect(cleanCheck.valid).toBe(true);

    const tampered = bundle.jsonDocument.replace(
      `"markValueUsd": ${bundle.payload.totals.markValueUsd}`,
      `"markValueUsd": ${bundle.payload.totals.markValueUsd + 500}`
    );
    const tamperCheck = await verifyAttestationDocument(tampered);
    expect(tamperCheck.valid).toBe(false);
    expect(tamperCheck.computedHash).not.toBe(tamperCheck.claimedHash);
  });
});
