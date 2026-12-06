import { USD_NUMERAIRE_MINTS } from "./config";
import type { PortfolioValuation } from "./types";

export interface DerivativeTickerSnapshot {
  market: string;
  symbol: string;
  indexId: string;
  priceUsd: number;
  basisPct: number;
  spreadPct: number;
  fundingRate8hPct: number;
  openInterestUsd: number;
  volume24hUsd: number;
  lastTradedAt: number;
}

export type HedgeStatus =
  | "HEDGEABLE"
  | "THIN_PERP"
  | "UNHEDGEABLE_LONG_TAIL";

export interface TokenHedgeAnalysis {
  mint: string;
  symbol: string;
  perpIndexId: string;
  markValueUsd: number;
  daysToExit: number;
  venueCount: number;
  topVenues: DerivativeTickerSnapshot[];
  totalOpenInterestUsd: number;
  totalVolume24hUsd: number;
  avgFundingRate8hPct: number | null;
  annualizedFundingPct: number | null;
  avgBasisPct: number | null;
  maxVenueBasisSpreadPct: number | null;
  hedgeStatus: HedgeStatus;
  /** Positive = short perp collects positive funding over DaysToExit; negative = short pays funding */
  estimatedExitCarryUsd: number | null;
  summary: string;
}

export interface PortfolioHedgeSummary {
  totalNonStableMarkUsd: number;
  hedgeableMarkUsd: number;
  thinPerpMarkUsd: number;
  unhedgeableMarkUsd: number;
  hedgeableSharePct: number;
  totalEstimatedCarryUsd: number;
  analyses: TokenHedgeAnalysis[];
}

const SYMBOL_TO_PERP_INDEX: Record<string, string> = {
  CBBTC: "BTC",
  WBTC: "BTC",
  TBTC: "BTC",
  WETH: "ETH",
  ETH: "ETH",
  $WIF: "WIF",
  WIF: "WIF",
  BONK: "BONK",
  FARTCOIN: "FARTCOIN",
  SOL: "SOL",
  JUP: "JUP",
  RAY: "RAY",
  ORCA: "ORCA",
  PYTH: "PYTH",
  JTO: "JTO",
  KMNO: "KMNO",
  POPCAT: "POPCAT",
  PENGU: "PENGU",
  TRUMP: "TRUMP",
  RENDER: "RENDER",
};

export function mapSymbolToPerpIndex(symbol: string): string {
  const clean = symbol.trim().toUpperCase();
  if (SYMBOL_TO_PERP_INDEX[clean]) {
    return SYMBOL_TO_PERP_INDEX[clean];
  }
  return clean.replace(/^\$/, "");
}

/**
 * Evaluates spot-perp basis, OI depth, and multi-day short hedge funding carry
 * across valued non-stablecoin holdings using CoinGecko Derivatives tickers.
 */
export function analyzePortfolioHedges(
  portfolio: PortfolioValuation,
  tickers: DerivativeTickerSnapshot[]
): PortfolioHedgeSummary {
  const byIndex = new Map<string, DerivativeTickerSnapshot[]>();
  for (const t of tickers) {
    const idx = t.indexId.trim().toUpperCase();
    const list = byIndex.get(idx) ?? [];
    list.push(t);
    byIndex.set(idx, list);
  }

  const nonStablePositions = portfolio.valuedPositions.filter(
    (p) => !USD_NUMERAIRE_MINTS.has(p.mint) && (p.markValueUsd ?? 0) > 0
  );

  let totalNonStableMarkUsd = 0;
  let hedgeableMarkUsd = 0;
  let thinPerpMarkUsd = 0;
  let unhedgeableMarkUsd = 0;
  let totalEstimatedCarryUsd = 0;

  const analyses: TokenHedgeAnalysis[] = nonStablePositions.map((pos) => {
    const Q = pos.markValueUsd ?? 0;
    const days = Math.min(365, Math.max(0, pos.daysToExit ?? 0));
    const perpIndexId = mapSymbolToPerpIndex(pos.symbol);
    totalNonStableMarkUsd += Q;

    const matching = [...(byIndex.get(perpIndexId) ?? [])].sort(
      (a, b) => b.openInterestUsd - a.openInterestUsd
    );

    if (matching.length === 0) {
      unhedgeableMarkUsd += Q;
      return {
        mint: pos.mint,
        symbol: pos.symbol,
        perpIndexId,
        markValueUsd: Q,
        daysToExit: days,
        venueCount: 0,
        topVenues: [],
        totalOpenInterestUsd: 0,
        totalVolume24hUsd: 0,
        avgFundingRate8hPct: null,
        annualizedFundingPct: null,
        avgBasisPct: null,
        maxVenueBasisSpreadPct: null,
        hedgeStatus: "UNHEDGEABLE_LONG_TAIL",
        estimatedExitCarryUsd: null,
        summary: `No perpetual contract for ${perpIndexId} in CoinGecko derivatives feed — 100% unhedgeable spot price risk over ${pos.daysToExitLabel ?? "exit"}.`,
      };
    }

    const totalOpenInterestUsd = matching.reduce(
      (s, t) => s + Math.max(0, t.openInterestUsd),
      0
    );
    const totalVolume24hUsd = matching.reduce(
      (s, t) => s + Math.max(0, t.volume24hUsd),
      0
    );

    const oiWeightTotal =
      totalOpenInterestUsd > 0 ? totalOpenInterestUsd : matching.length;
    const avgFundingRate8hPct =
      totalOpenInterestUsd > 0
        ? matching.reduce(
            (s, t) => s + t.fundingRate8hPct * Math.max(0, t.openInterestUsd),
            0
          ) / oiWeightTotal
        : matching.reduce((s, t) => s + t.fundingRate8hPct, 0) /
          matching.length;

    const avgBasisPct =
      totalOpenInterestUsd > 0
        ? matching.reduce(
            (s, t) => s + t.basisPct * Math.max(0, t.openInterestUsd),
            0
          ) / oiWeightTotal
        : matching.reduce((s, t) => s + t.basisPct, 0) / matching.length;

    const basisVals = matching.map((t) => t.basisPct);
    const maxVenueBasisSpreadPct =
      basisVals.length >= 2
        ? Math.max(...basisVals) - Math.min(...basisVals)
        : 0;

    const annualizedFundingPct = avgFundingRate8hPct * 3 * 365;
    const estimatedExitCarryUsd =
      Q * (avgFundingRate8hPct / 100) * 3 * days;

    const hedgeStatus: HedgeStatus =
      totalOpenInterestUsd >= Q * 10 ? "HEDGEABLE" : "THIN_PERP";

    if (hedgeStatus === "HEDGEABLE") {
      hedgeableMarkUsd += Q;
    } else {
      thinPerpMarkUsd += Q;
    }

    totalEstimatedCarryUsd += estimatedExitCarryUsd;

    return {
      mint: pos.mint,
      symbol: pos.symbol,
      perpIndexId,
      markValueUsd: Q,
      daysToExit: days,
      venueCount: matching.length,
      topVenues: matching.slice(0, 3),
      totalOpenInterestUsd,
      totalVolume24hUsd,
      avgFundingRate8hPct,
      annualizedFundingPct,
      avgBasisPct,
      maxVenueBasisSpreadPct,
      hedgeStatus,
      estimatedExitCarryUsd,
      summary:
        hedgeStatus === "HEDGEABLE"
          ? `Deep perp coverage ($${Math.round(totalOpenInterestUsd / 1e6)}M OI across ${matching.length} venues); shorting neutralizes drift over ${days.toFixed(1)}d.`
          : `Perps exist across ${matching.length} venue(s) ($${Math.round(totalOpenInterestUsd).toLocaleString("en-US")} OI), but depth < 10× your bag.`,
    };
  });

  const hedgeableSharePct =
    totalNonStableMarkUsd > 0
      ? (hedgeableMarkUsd / totalNonStableMarkUsd) * 100
      : 0;

  return {
    totalNonStableMarkUsd,
    hedgeableMarkUsd,
    thinPerpMarkUsd,
    unhedgeableMarkUsd,
    hedgeableSharePct,
    totalEstimatedCarryUsd,
    analyses,
  };
}
