export const MODEL_VERSION = "tradsfin-core-1.0.0";

export const SOLANA_MEMO_PROGRAM_ID =
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

export const USD_NUMERAIRE_MINTS = new Set<string>([USDC_MINT, USDT_MINT]);

export const LIQUID_REFERENCE_MINTS = new Set<string>([
  SOL_MINT,
  USDC_MINT,
  USDT_MINT,
]);

/**
 * Known DEX identifiers on Solana that use concentrated liquidity (CLMM/DLMM)
 * where TVL (L) does not equal uniform constant-product depth around spot price.
 */
export const CLMM_DEX_PATTERNS = [
  "whirlpool",
  "orca",
  "clmm",
  "dlmm",
  "meteora",
  "raydium-clmm",
  "raydium_clmm",
  "concentrated",
] as const;

export const AMM_DEX_PATTERNS = [
  "raydium",
  "cpmm",
  "amm",
  "pumpswap",
  "pump-fun",
  "saros",
  "aldrin",
  "lifinity",
] as const;

/**
 * Curated real-world tokenized asset (RWA) mints on Solana whose underlying
 * reference markets observe TradFi market hours (US equities / Treasuries / Gold).
 */
export const RWA_MINTS: Record<
  string,
  { assetClass: "treasury" | "equity" | "commodity"; marketLabel: string }
> = {
  // Ondo US Dollar Yield (Solana)
  A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6: {
    assetClass: "treasury",
    marketLabel: "US Treasury / Equity Hours (NYSE)",
  },
  // Ondo Short-Term US Government Bond / OUSG (Solana)
  i7u4r16TcsJTgq1kAG8opmVZyVnAKBwLKu6ZPMwzxNc: {
    assetClass: "treasury",
    marketLabel: "US Bond Market Hours (NYSE)",
  },
  // Backed / xStocks or tokenized ETFs on Solana if present
  XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB: {
    assetClass: "equity",
    marketLabel: "US Equity Market Hours (NASDAQ/NYSE)",
  },
  XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W: {
    assetClass: "equity",
    marketLabel: "US Equity Market Hours (NASDAQ/NYSE)",
  },
  Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ: {
    assetClass: "equity",
    marketLabel: "US Equity Market Hours (NASDAQ/NYSE)",
  },
  // Circle Internet xStock on Solana
  XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1: {
    assetClass: "equity",
    marketLabel: "US Equity Market Hours (NYSE: CRCL)",
  },
};

export interface Assumptions {
  /** Fraction of 30d median daily pool volume executed per day (0.01 - 0.50). Default: 0.10 */
  participationRate: number;
  /** Target max acceptable price impact for Safe Exit Sizing (0.005 - 0.25). Default: 0.02 */
  maxImpact: number;
  /** Default DEX swap fee applied when pool fee tier is unavailable (0 - 0.03). Default: 0.0025 */
  defaultFee: number;
  /** Empirical square-root law multiplier k (0.25 - 3.0). Default: 1.0 */
  kMultiplier: number;
  /** Lookback days for OHLCV median volume & volatility (7 - 30). Default: 30 */
  volumeWindowDays: number;
  /** Conservative haircut on daily volume (0 - 0.75). Default: 0.0 */
  volumeHaircut: number;
  /** Minimum pool liquidity USD to be considered eligible. Default: 1000 */
  minLiquidityUsd: number;
  /** Maximum live price age in minutes before data becomes STALE. Default: 15 */
  maxPriceAgeMinutes: number;
  /** Minimum OHLCV daily candles required for statistical validity. Default: 7 */
  minOhlcvDays: number;
  /** Positions below this Mark USD are grouped into Dust. Default: 1.0 */
  dustThresholdUsd: number;
  /** Heuristic ratio Vol24h / LiquidityUsd triggering Mirage anomaly flag. Default: 10 */
  volumeAnomalyRatio: number;
}

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  participationRate: 0.1,
  maxImpact: 0.02,
  defaultFee: 0.0025,
  kMultiplier: 1.0,
  volumeWindowDays: 30,
  volumeHaircut: 0.0,
  minLiquidityUsd: 1000,
  maxPriceAgeMinutes: 15,
  minOhlcvDays: 7,
  dustThresholdUsd: 1.0,
  volumeAnomalyRatio: 10,
};

export const REPORT_CARD_CONFIG = {
  minTradeUsd: 500,
  percentile: 0.9,
  minLargeTrades: 20,
  refWindowSeconds: 300,
  maxMedianErrorPp: 3.0,
} as const;

export const CONFIDENCE_WEIGHTS = {
  liquidity: 25,
  volume: 20,
  history: 15,
  freshness: 10,
  holders: 15,
  security: 15,
} as const;

export const GRADE_THRESHOLDS = {
  A: 80,
  B: 65,
  C: 50,
  D: 0,
} as const;

export const MAX_ANALYZED_POSITIONS = 50;
