import type { PortfolioValuation } from "./types";

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_ATTESTATION_JSON_BYTES = 256_000;

/**
 * Deterministic canonical JSON serialization (sorted object keys recursively)
 * so SHA-256 verification produces identical digests across browser and Node.js.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJsonStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => !FORBIDDEN_PROTO_KEYS.has(k))
    .sort();
  const entries = keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
  return `{${entries.join(",")}}`;
}

export interface AttestationPayload {
  schema: "tradsfin-attestation-v1";
  modelVersion: string;
  mode: string;
  capturedAt: string;
  evaluatedAt: string;
  assumptions: PortfolioValuation["assumptions"];
  totals: {
    markValueUsd: number;
    exitValueLowUsd: number;
    exitValueHighUsd: number;
    haircutUsd: number;
    haircutPct: number;
    portfolioDaysToExitLabel: string;
    valuedCount: number;
    unvaluedCount: number;
  };
  positions: Array<{
    mint: string;
    symbol: string;
    status: string;
    reasonCode: string | null;
    markValueUsd: number | null;
    exitValueLowUsd: number | null;
    exitValueHighUsd: number | null;
    daysToExitLabel: string | null;
    grade: string;
  }>;
}

export function buildAttestationPayload(
  portfolio: PortfolioValuation
): AttestationPayload {
  return {
    schema: "tradsfin-attestation-v1",
    modelVersion: portfolio.modelVersion,
    mode: portfolio.mode,
    capturedAt: portfolio.capturedAt,
    evaluatedAt: portfolio.evaluatedAt,
    assumptions: portfolio.assumptions,
    totals: {
      markValueUsd: Number(portfolio.totalMarkValueUsd.toFixed(2)),
      exitValueLowUsd: Number(portfolio.totalExitValueLowUsd.toFixed(2)),
      exitValueHighUsd: Number(portfolio.totalExitValueHighUsd.toFixed(2)),
      haircutUsd: Number(portfolio.totalHaircutUsd.toFixed(2)),
      haircutPct: Number(portfolio.totalHaircutPct.toFixed(2)),
      portfolioDaysToExitLabel: portfolio.portfolioDaysToExitLabel,
      valuedCount: portfolio.valuedPositions.length,
      unvaluedCount: portfolio.unvaluedPositions.length,
    },
    positions: [...portfolio.valuedPositions, ...portfolio.unvaluedPositions].map(
      (p) => ({
        mint: p.mint,
        symbol: p.symbol,
        status: p.status,
        reasonCode: p.reasonCode,
        markValueUsd:
          p.markValueUsd !== null ? Number(p.markValueUsd.toFixed(2)) : null,
        exitValueLowUsd:
          p.exitValueLowUsd !== null ? Number(p.exitValueLowUsd.toFixed(2)) : null,
        exitValueHighUsd:
          p.exitValueHighUsd !== null ? Number(p.exitValueHighUsd.toFixed(2)) : null,
        daysToExitLabel: p.daysToExitLabel,
        grade: p.confidence.grade,
      })
    ),
  };
}

/**
 * Computes SHA-256 hex digest using standard WebCrypto (browser + Node 20+).
 */
export async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digestBuffer = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digestBuffer);
  return Array.from(view)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createSignedSnapshotBundle(
  portfolio: PortfolioValuation
): Promise<{
  payload: AttestationPayload;
  hashHex: string;
  memoText: string;
  jsonDocument: string;
}> {
  const payload = buildAttestationPayload(portfolio);
  const canonical = canonicalJsonStringify(payload);
  const hashHex = await computeSha256Hex(canonical);
  const shortHash = hashHex.slice(0, 16);

  const memoText = `TRADSFIN:v1:${shortHash}|mark:${payload.totals.markValueUsd}|exit:${payload.totals.exitValueLowUsd}-${payload.totals.exitValueHighUsd}|ts:${payload.capturedAt}`;

  const jsonDocument = JSON.stringify(
    {
      attestationHashSha256: hashHex,
      memoPreview: memoText,
      disclaimer:
        "Cryptographic hash verifies snapshot data integrity at timestamp only; it does not guarantee future execution proceeds.",
      payload,
    },
    null,
    2
  );

  return {
    payload,
    hashHex,
    memoText,
    jsonDocument,
  };
}

export async function verifyAttestationDocument(rawJson: string): Promise<{
  valid: boolean;
  computedHash: string | null;
  claimedHash: string | null;
  error?: string;
  payload?: AttestationPayload;
}> {
  if (new TextEncoder().encode(rawJson).byteLength > MAX_ATTESTATION_JSON_BYTES) {
    return {
      valid: false,
      computedHash: null,
      claimedHash: null,
      error: "Attestation document exceeds maximum 256 KB limit.",
    };
  }

  try {
    const parsed = JSON.parse(rawJson) as {
      attestationHashSha256?: unknown;
      payload?: AttestationPayload;
    };
    if (
      typeof parsed.attestationHashSha256 !== "string" ||
      !/^[a-f0-9]{64}$/i.test(parsed.attestationHashSha256) ||
      !parsed.payload ||
      parsed.payload.schema !== "tradsfin-attestation-v1"
    ) {
      return {
        valid: false,
        computedHash: null,
        claimedHash: null,
        error: "Invalid TradsFin attestation JSON structure or SHA-256 digest.",
      };
    }

    const canonical = canonicalJsonStringify(parsed.payload);
    const computedHash = await computeSha256Hex(canonical);
    const claimedHash = parsed.attestationHashSha256.toLowerCase();

    return {
      valid: computedHash === claimedHash,
      computedHash,
      claimedHash,
      payload: parsed.payload,
    };
  } catch (err) {
    return {
      valid: false,
      computedHash: null,
      claimedHash: null,
      error: err instanceof Error ? err.message : "Failed to parse JSON.",
    };
  }
}

export function portfolioToCsv(portfolio: PortfolioValuation): string {
  const header = [
    "mint",
    "symbol",
    "name",
    "status",
    "reason_code",
    "amount",
    "price_usd",
    "mark_value_usd",
    "exit_value_low_usd",
    "exit_value_high_usd",
    "haircut_usd",
    "haircut_pct",
    "slippage_model_a_pct",
    "slippage_model_b_pct",
    "days_to_exit",
    "max_safe_size_usd",
    "confidence_grade",
    "confidence_score",
    "report_card_n",
    "flags",
    "captured_at",
    "model_version",
  ].join(",");

  const escapeCsv = (v: string | number | null | undefined): string => {
    if (v === null || v === undefined) return "";
    let str = String(v);
    // Neutralize CSV formula injection (CWE-1236) while keeping genuine numbers intact
    if (
      str.length > 0 &&
      /^[=+\-@\t\r]/.test(str) &&
      !/^-?\d+(\.\d+)?$/.test(str)
    ) {
      str = `'${str}`;
    }
    if (
      str.includes(",") ||
      str.includes('"') ||
      str.includes("\n") ||
      str.includes("\r")
    ) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = [...portfolio.valuedPositions, ...portfolio.unvaluedPositions].map(
    (p) =>
      [
        p.mint,
        p.symbol,
        p.name,
        p.status,
        p.reasonCode ?? "",
        p.amountFormatted,
        p.priceUsd ?? "",
        p.markValueUsd !== null ? p.markValueUsd.toFixed(2) : "",
        p.exitValueLowUsd !== null ? p.exitValueLowUsd.toFixed(2) : "",
        p.exitValueHighUsd !== null ? p.exitValueHighUsd.toFixed(2) : "",
        p.haircutUsd !== null ? p.haircutUsd.toFixed(2) : "",
        p.haircutPct !== null ? p.haircutPct.toFixed(2) : "",
        p.slippageModelAPct !== null ? p.slippageModelAPct.toFixed(3) : "",
        p.slippageModelBPct !== null ? p.slippageModelBPct.toFixed(3) : "",
        p.daysToExitLabel ?? "",
        p.maxSafeSizeUsd !== null ? p.maxSafeSizeUsd.toFixed(2) : "",
        p.confidence.grade,
        p.confidence.numericScore,
        p.reportCard.n,
        p.flags.map((f) => f.label).join("; "),
        portfolio.capturedAt,
        portfolio.modelVersion,
      ]
        .map(escapeCsv)
        .join(",")
  );

  return [header, ...rows].join("\n");
}
