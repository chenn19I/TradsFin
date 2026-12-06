import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_ASSUMPTIONS } from "@/core/config";
import { evaluatePortfolio } from "@/core/models";
import type { DemoSnapshotBundle } from "@/core/types";
import type { DerivativesSnapshotBundle } from "@/lib/coingecko/derivatives";
import type { MegafilterSnapshotBundle } from "@/lib/coingecko/megafilter";

describe("Real Snapshot Fixture Integrity & Hackathon Readiness", () => {
  it("loads fixtures/demo-snapshots.json with capturedAt and zero missing tokens", () => {
    const filePath = path.resolve(process.cwd(), "fixtures/demo-snapshots.json");
    expect(fs.existsSync(filePath)).toBe(true);
    const bundle = JSON.parse(
      fs.readFileSync(filePath, "utf-8")
    ) as DemoSnapshotBundle;

    expect(Date.parse(bundle.capturedAt)).not.toBeNaN();
    expect(bundle.presets.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(bundle.tokens).length).toBeGreaterThanOrEqual(20);
  });

  it("meets PRD targets: >= 5 calibrated Report Card tokens, >= 1 NOT_ENOUGH_TRADES, >= 2 gated tokens in dao-treasury, and 100% provenance", () => {
    const filePath = path.resolve(process.cwd(), "fixtures/demo-snapshots.json");
    const bundle = JSON.parse(
      fs.readFileSync(filePath, "utf-8")
    ) as DemoSnapshotBundle;

    const allHoldings = Object.values(bundle.tokens).map((t) => ({
      mint: t.mint,
      symbolHint: t.symbol,
      amount: t.priceUsd && t.priceUsd > 0 ? 15_000 / t.priceUsd : 1_000,
    }));

    const port = evaluatePortfolio({
      holdings: allHoldings,
      snapshots: bundle.tokens,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: bundle.capturedAt,
      capturedAt: bundle.capturedAt,
    });

    const calibratedOk = port.valuedPositions.filter(
      (p) => p.reportCard.status === "OK"
    );
    const notEnoughTrades = port.valuedPositions.filter(
      (p) => p.reportCard.status === "NOT_ENOUGH_TRADES"
    );

    expect(calibratedOk.length).toBeGreaterThanOrEqual(5);
    expect(notEnoughTrades.length).toBeGreaterThanOrEqual(1);
    expect(port.unvaluedPositions.length).toBeGreaterThanOrEqual(2);

    for (const p of [...port.valuedPositions, ...port.unvaluedPositions]) {
      expect(p.provenance.markValue).toBeDefined();
      expect(p.provenance.markValue.capturedAt).toBeTruthy();
      expect(p.provenance.markValue.endpoint).toBeTruthy();
    }

    // Verify dao-treasury showcases >= 2 gated positions (BELOW_MIN_LIQ + NO_PRICE)
    const dao = bundle.presets.find((p) => p.id === "dao-treasury")!;
    const daoVal = evaluatePortfolio({
      holdings: dao.holdings,
      snapshots: bundle.tokens,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: bundle.capturedAt,
      capturedAt: bundle.capturedAt,
      externalNftCount: dao.nftCount,
    });
    expect(daoVal.unvaluedPositions.length).toBeGreaterThanOrEqual(2);

    for (const preset of bundle.presets) {
      const pVal = evaluatePortfolio({
        holdings: preset.holdings,
        snapshots: bundle.tokens,
        assumptions: DEFAULT_ASSUMPTIONS,
        mode: "demo",
        nowIso: bundle.capturedAt,
        capturedAt: bundle.capturedAt,
        externalNftCount: preset.nftCount,
      });
      expect(pVal.totalMarkValueUsd).toBeGreaterThan(0);
      expect(pVal.totalExitValueLowUsd).toBeLessThanOrEqual(
        pVal.totalExitValueHighUsd + 1e-6
      );
      expect(pVal.totalExitValueHighUsd).toBeLessThanOrEqual(
        pVal.totalMarkValueUsd + 1e-6
      );
    }
  });

  it("loads valid CoinGecko Pro Megafilter & Derivatives snapshots", () => {
    const mfPath = path.resolve(
      process.cwd(),
      "fixtures/megafilter-snapshot.json"
    );
    const derivPath = path.resolve(
      process.cwd(),
      "fixtures/derivatives-snapshot.json"
    );
    expect(fs.existsSync(mfPath)).toBe(true);
    expect(fs.existsSync(derivPath)).toBe(true);

    const mf = JSON.parse(
      fs.readFileSync(mfPath, "utf-8")
    ) as MegafilterSnapshotBundle;
    expect(Date.parse(mf.capturedAt)).not.toBeNaN();
    expect(mf.presets.length).toBe(4);
    for (const p of mf.presets) {
      expect(p.pools.length).toBeGreaterThan(0);
    }

    const deriv = JSON.parse(
      fs.readFileSync(derivPath, "utf-8")
    ) as DerivativesSnapshotBundle;
    expect(Date.parse(deriv.capturedAt)).not.toBeNaN();
    expect(deriv.tickers.length).toBeGreaterThanOrEqual(50);
  });
});
