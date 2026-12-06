import { SOL_MINT, USDC_MINT } from "@/core/config";

export interface JupiterCrossCheckQuote {
  mint: string;
  inputUsd: number;
  quotedOutUsd: number;
  quotedPriceImpactPct: number;
  routeLabels: string[];
  sourceLabel: string;
  fetchedAt: string;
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
  if (mint === USDC_MINT || amount <= 0 || spotPriceUsd <= 0) {
    return null;
  }

  // Query USDC output for selling full position (or SOL for SOL->USDC)
  const rawUnits = BigInt(
    Math.max(1, Math.round(amount * 10 ** Math.min(9, decimals)))
  );
  const inputMint = mint === SOL_MINT ? SOL_MINT : mint;
  const outputMint = USDC_MINT;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${rawUnits.toString()}&slippageBps=100`;
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    clearTimeout(timer);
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
      sourceLabel: "External reference: Jupiter Quote API (not used in TradsFin core model)",
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
