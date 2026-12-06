import { SOL_MINT, USDC_MINT } from "@/core/config";
import { isValidSolanaAddress } from "@/core/solana-parser";

export interface JupiterCrossCheckQuote {
  mint: string;
  inputUsd: number;
  quotedOutUsd: number;
  quotedPriceImpactPct: number;
  routeLabels: string[];
  sourceLabel: string;
  fetchedAt: string;
}

const U64_MAX = 18_446_744_073_709_551_615n;

/**
 * Converts a finite decimal amount to raw integer units using pure string math
 * so huge token quantities cannot overflow JS Number precision or throw RangeError in BigInt().
 */
function decimalToRawBigInt(amount: number, decimals: number): bigint {
  const cappedDecimals = Math.max(0, Math.min(9, Math.trunc(decimals)));
  const fixed = amount.toFixed(cappedDecimals);
  const digitsOnly = fixed.replace(".", "").replace(/^0+/, "") || "0";
  const scaled = BigInt(digitsOnly);
  if (scaled <= 0n) return 1n;
  return scaled > U64_MAX ? U64_MAX : scaled;
}

/**
 * Optional FR-17 External Cross-Check via Jupiter Swap Quote API (v1).
 * Never mutates TradsFin's core Model A / Model B calculations; strictly an external reference.
 */
export async function fetchJupiterCrossCheck(params: {
  mint: string;
  decimals: number;
  amount: number;
  spotPriceUsd: number;
}): Promise<JupiterCrossCheckQuote | null> {
  const { mint, decimals, amount, spotPriceUsd } = params;
  if (
    !isValidSolanaAddress(mint) ||
    mint === USDC_MINT ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isFinite(spotPriceUsd) ||
    spotPriceUsd <= 0
  ) {
    return null;
  }

  const rawUnits = decimalToRawBigInt(amount, decimals);
  const inputMint = mint === SOL_MINT ? SOL_MINT : mint;

  try {
    const query = new URLSearchParams({
      inputMint,
      outputMint: USDC_MINT,
      amount: rawUnits.toString(),
      slippageBps: "100",
    });
    const url = `https://lite-api.jup.ag/swap/v1/quote?${query.toString()}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      outAmount?: string;
      priceImpactPct?: string;
      routePlan?: Array<{ swapInfo?: { label?: string } }>;
    };

    const outUsdc = Number(json.outAmount ?? 0) / 1e6;
    const impactPct = Math.abs(Number(json.priceImpactPct ?? 0)) * 100;
    const routes = Array.from(
      new Set(
        (json.routePlan ?? [])
          .map((r) => r.swapInfo?.label)
          .filter((l): l is string => Boolean(l))
      )
    );

    if (!Number.isFinite(outUsdc) || outUsdc <= 0) return null;

    return {
      mint,
      inputUsd: amount * spotPriceUsd,
      quotedOutUsd: outUsdc,
      quotedPriceImpactPct: impactPct,
      routeLabels: routes.slice(0, 4),
      sourceLabel:
        "External reference: Jupiter Quote API (not used in TradsFin core model)",
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
