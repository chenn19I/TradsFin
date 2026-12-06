import { describe, expect, it } from "vitest";
import {
  canonicalJsonStringify,
  createSignedSnapshotBundle,
  portfolioToCsv,
  verifyAttestationDocument,
} from "@/core/attestation";
import { DEFAULT_ASSUMPTIONS, SOL_MINT, USDC_MINT } from "@/core/config";
import { evaluatePortfolio } from "@/core/models";
import type { OhlcvCandle, RawTokenSnapshot } from "@/core/types";
import { checkIpRateLimit } from "@/lib/coingecko/rate-limiter";
import { formatCompactMultiple, formatUsd } from "@/lib/format";
import { sanitizeServerError } from "@/lib/http/security";

function makeCandles(volUsd = 100_000): OhlcvCandle[] {
  return Array.from({ length: 14 }, (_, i) => ({
    timestamp: 1_760_000_000 + i * 86_400,
    open: 1,
    high: 1.02,
    low: 0.98,
    close: 1 + (i % 2 === 0 ? 0.01 : -0.01),
    volumeUsd: volUsd,
  }));
}

function makeSnapshots(
  symbolOverride: string,
  nameOverride: string
): Record<string, RawTokenSnapshot> {
  return {
    [SOL_MINT]: {
      mint: SOL_MINT,
      symbol: symbolOverride,
      name: nameOverride,
      decimals: 9,
      priceUsd: 60,
      priceCapturedAt: "2026-12-06T12:00:00.000Z",
      pools: [
        {
          address: "SolPoolSafe111",
          name: "SOL / USDC",
          dexId: "raydium",
          dexName: "raydium",
          poolType: "amm",
          reserveUsd: 5_000_000,
          volume24hUsd: 2_000_000,
          baseTokenMint: SOL_MINT,
          quoteTokenMint: USDC_MINT,
          quoteTokenSymbol: "USDC",
        },
      ],
      ohlcv: makeCandles(2_000_000),
      trades: [],
      primaryPoolAddress: "SolPoolSafe111",
      holderInfo: {
        holderCount: 100_000,
        top10Pct: 18,
        top11To20Pct: 5,
        top21To30Pct: 3,
        gtScore: 95,
        gtVerified: true,
        hasSecurityWarning: false,
      },
      endpointsUsed: ["/onchain/simple/networks/solana/token_price/{addresses}"],
    },
  };
}

describe("Security Hardening & Edge Formatters", () => {
  it("neutralizes CSV formula injection payloads while keeping genuine numbers untouched", () => {
    const snapshots = makeSnapshots(
      '=HYPERLINK("https://evil.test","click")',
      "+cmd|' /C calc'!A0"
    );
    const val = evaluatePortfolio({
      holdings: [{ mint: SOL_MINT, amount: 100, amountFormatted: "100" }],
      snapshots,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });

    const csv = portfolioToCsv(val);
    const lines = csv.split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    // Formula-prefixed symbol and name must be apostrophe-escaped
    expect(lines[1]).toContain("'=HYPERLINK");
    expect(lines[1]).toContain("'+cmd|");
    // Numeric Mark Value 6000.00 remains plain numeric without leading apostrophe
    expect(lines[1]).toContain(",6000.00,");

    // Also test -1+1 vs genuine negative number via @SUM and -1+1
    const snapshots2 = makeSnapshots("-1+1", "@SUM(1+1)");
    const val2 = evaluatePortfolio({
      holdings: [{ mint: SOL_MINT, amount: 10, amountFormatted: "-12.5" }],
      snapshots: snapshots2,
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });
    const csv2 = portfolioToCsv(val2);
    expect(csv2).toContain("'-1+1");
    expect(csv2).toContain("'@SUM(1+1)");
    expect(csv2).toContain(",-12.5,");
  });

  it("rejects oversized attestation JSON, malformed SHA-256 digests, and prototype keys", async () => {
    const oversized = "x".repeat(260_000);
    const overRes = await verifyAttestationDocument(oversized);
    expect(overRes.valid).toBe(false);
    expect(overRes.error).toContain("256 KB");

    const val = evaluatePortfolio({
      holdings: [{ mint: SOL_MINT, amount: 10, amountFormatted: "10" }],
      snapshots: makeSnapshots("SOL", "Solana"),
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
    });
    const bundle = await createSignedSnapshotBundle(val);
    const parsed = JSON.parse(bundle.jsonDocument) as Record<string, unknown>;
    parsed.attestationHashSha256 = "not-a-valid-hex-hash";
    const badHashRes = await verifyAttestationDocument(JSON.stringify(parsed));
    expect(badHashRes.valid).toBe(false);

    // Prototype pollution key omission in canonical JSON
    const malicious = JSON.parse('{"a":1,"__proto__":{"polluted":true},"constructor":2}');
    const canonical = canonicalJsonStringify(malicious);
    expect(canonical).toBe('{"a":1}');
  });

  it("bounds per-IP rate limiter memory under unique spoofed IP floods and enforces limits", () => {
    for (let i = 0; i < 2300; i += 1) {
      checkIpRateLimit(`198.51.${Math.floor(i / 256)}.${i % 256}`, 10, 60_000);
    }
    const targetIp = "203.0.113.77";
    expect(checkIpRateLimit(targetIp, 3, 60_000).allowed).toBe(true);
    expect(checkIpRateLimit(targetIp, 3, 60_000).allowed).toBe(true);
    expect(checkIpRateLimit(targetIp, 3, 60_000).allowed).toBe(true);
    const blocked = checkIpRateLimit(targetIp, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it("redacts private RPC API keys and secrets from upstream errors", () => {
    const err = new Error(
      "Fetch failed at https://mainnet.helius-rpc.com/?api-key=secret123 using CG-AbCdEf123456"
    );
    const sanitized = sanitizeServerError(err, "Upstream error");
    expect(sanitized).not.toContain("secret123");
    expect(sanitized).not.toContain("CG-AbCdEf123456");
    expect(sanitized).not.toContain("helius-rpc.com");
  });

  it("formats zero USD, dust USD, and extreme Vol/TVL multiples cleanly", () => {
    expect(formatUsd(0, { compact: true })).toBe("$0");
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.000002, { compact: true })).toBe("<$0.01");
    expect(formatUsd(-0.0001, { compact: true })).toBe("-<$0.01");
    expect(formatCompactMultiple(21_244_461_268_020.9)).toBe("21.2T×");
    expect(formatCompactMultiple(558_412)).toBe("558.4K×");
    expect(formatCompactMultiple(126.49)).toBe("126.5×");
  });
});
