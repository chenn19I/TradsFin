import type { Assumptions } from "./config";

export type DataMode = "demo" | "live";

export type ReasonCode =
  | "NO_PRICE"
  | "NO_POOL"
  | "BELOW_MIN_LIQ"
  | "STALE"
  | "INSUFFICIENT_OHLCV"
  | "ZERO_VOLUME";

export type ConfidenceGradeLetter = "A" | "B" | "C" | "D" | "GATED";

export type PoolStructureType = "amm" | "clmm" | "unknown";

export interface PoolSnapshot {
  address: string;
  name: string;
  dexId: string;
  dexName: string;
  poolType: PoolStructureType;
  reserveUsd: number;
  volume24hUsd: number;
  baseTokenMint: string;
  quoteTokenMint: string;
  quoteTokenSymbol: string;
  feeTierBps?: number | null;
}

export interface OhlcvCandle {
  /** Unix timestamp in seconds */
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface PoolTrade {
  txHash: string;
  timestamp: number;
  kind: "buy" | "sell";
  volumeUsd: number;
  executionPriceUsd: number;
}

export interface HolderDistribution {
  holderCount: number | null;
  top10Pct: number | null;
  top11To20Pct: number | null;
  top21To30Pct: number | null;
  gtScore: number | null;
  gtVerified: boolean | null;
  hasSecurityWarning: boolean | null;
  securityNote?: string | null;
}

export interface RawTokenSnapshot {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logoUrl?: string | null;
  priceUsd: number | null;
  priceChange24hPct?: number | null;
  fdvUsd?: number | null;
  priceCapturedAt: string | null;
  isToken2022?: boolean;
  hasTransferFeeExtension?: boolean;
  transferFeeBps?: number | null;
  isRwaOverride?: boolean;
  pools: PoolSnapshot[];
  ohlcv: OhlcvCandle[];
  trades: PoolTrade[];
  primaryPoolAddress: string | null;
  holderInfo: HolderDistribution | null;
  endpointsUsed: string[];
  fetchError?: string | null;
}

export interface HoldingInput {
  mint: string;
  symbolHint?: string;
  nameHint?: string;
  /** Human-readable token quantity (parsed from BigInt string on Solana RPC) */
  amount: number;
  /** Exact raw decimal string preserved without float rounding */
  amountFormatted?: string;
  isToken2022?: boolean;
  hasTransferFeeExtension?: boolean;
  transferFeeBps?: number | null;
  isNft?: boolean;
}

export interface ProvenanceEntry {
  metric: string;
  source: string;
  endpoint: string;
  capturedAt: string;
  formula: string;
  assumptionsSummary: string;
}

export interface ReportCardModelStats {
  medianAbsErrorPp: number;
  medianSignedBiasPp: number;
  p90AbsErrorPp: number;
  tooOptimisticPct: number;
  meanPredictedPct: number;
  meanRealizedPct: number;
}

export interface ReportCardTradeSample {
  txHash: string;
  timestamp: number;
  volumeUsd: number;
  executionPriceUsd: number;
  refPriceUsd: number;
  usedFallbackWindow: boolean;
  realizedImpactPct: number;
  predictedModelAPct: number;
  predictedModelBPct: number;
  predictedConservativePct: number;
}

export interface ReportCardResult {
  status: "OK" | "NOT_ENOUGH_TRADES" | "NOT_APPLICABLE";
  reason?: string;
  n: number;
  minRequired: number;
  thresholdUsd: number;
  skippedNoRefCount: number;
  poolAddress: string | null;
  modelA: ReportCardModelStats | null;
  modelB: ReportCardModelStats | null;
  conservative: ReportCardModelStats | null;
  samples: ReportCardTradeSample[];
  limitations: string[];
}

export interface ConfidenceFactorScore {
  key: "liquidity" | "volume" | "history" | "freshness" | "holders" | "security";
  label: string;
  score: number;
  maxScore: number;
  originalWeight: number;
  available: boolean;
  detail: string;
}

export interface ConfidenceGradeResult {
  grade: ConfidenceGradeLetter;
  rawGrade: ConfidenceGradeLetter;
  numericScore: number;
  cappedByClmm: boolean;
  downgradedByReportCard: boolean;
  downgradeReason: string | null;
  unavailableNotes: string[];
  factors: ConfidenceFactorScore[];
  explanation: string[];
}

export interface RwaMarketStatus {
  isRwa: boolean;
  assetClass?: "treasury" | "equity" | "commodity";
  marketLabel?: string;
  status: "OPEN" | "EXTENDED" | "CLOSED" | "CRYPTO_24_7";
  flagText: string | null;
}

export interface ImpactCurvePoint {
  tradeSizeUsd: number;
  modelAPct: number;
  modelBPct: number;
  conservativePct: number;
}

export interface RiskFlag {
  code:
    | "CLMM_TVL_LIMIT"
    | "VOLUME_ANOMALY"
    | "TOKEN_2022_FEE"
    | "RWA_MARKET_CLOSED"
    | "WHALE_CONCENTRATION"
    | "LIQUID_REFERENCE"
    | "REPORT_CARD_DRIFT"
    | "HOLDER_DATA_UNAVAILABLE";
  severity: "info" | "caution" | "warning";
  label: string;
  detail: string;
}

export interface PositionValuation {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  amount: number;
  amountFormatted: string;
  priceUsd: number | null;
  priceChange24hPct?: number | null;
  markValueUsd: number | null;
  status: "VALUED" | "UNVALUED";
  reasonCode: ReasonCode | null;
  reasonDetail: string | null;
  exitValueLowUsd: number | null;
  exitValueHighUsd: number | null;
  haircutUsd: number | null;
  haircutPct: number | null;
  slippageModelAPct: number | null;
  slippageModelBPct: number | null;
  slippageConservativePct: number | null;
  slippageOptimisticPct: number | null;
  effectiveFeePct: number;
  daysToExit: number | null;
  daysToExitLabel: string | null;
  maxSafeSizeUsd: number | null;
  maxSafeSizeModelAUsd: number | null;
  maxSafeSizeModelBUsd: number | null;
  liquidityUsd: number;
  medianVolumeUsd: number;
  dailyVolatility: number;
  volumeCv: number;
  ohlcvDays: number;
  solPairedShare: number;
  eligiblePools: PoolSnapshot[];
  primaryPool: PoolSnapshot | null;
  hasClmmOrUnknownPool: boolean;
  isLiquidReference: boolean;
  rwaStatus: RwaMarketStatus;
  confidence: ConfidenceGradeResult;
  reportCard: ReportCardResult;
  flags: RiskFlag[];
  impactCurve: ImpactCurvePoint[];
  ohlcv: OhlcvCandle[];
  holderInfo: HolderDistribution | null;
  provenance: Record<string, ProvenanceEntry>;
}

export interface DustSummary {
  count: number;
  totalMarkUsd: number;
  mints: Array<{ mint: string; symbol: string; markUsd: number }>;
}

export interface PortfolioValuation {
  modelVersion: string;
  mode: DataMode;
  evaluatedAt: string;
  capturedAt: string;
  assumptions: Assumptions;
  totalMarkValueUsd: number;
  totalExitValueLowUsd: number;
  totalExitValueHighUsd: number;
  totalHaircutUsd: number;
  totalHaircutPct: number;
  portfolioDaysToExit: number | null;
  portfolioDaysToExitLabel: string;
  valuedPositions: PositionValuation[];
  unvaluedPositions: PositionValuation[];
  dustSummary: DustSummary;
  nftCount: number;
  notAnalyzedCount: number;
  gradeDistribution: Record<ConfidenceGradeLetter, number>;
  portfolioConfidenceSummary: string;
  mirageWarningsCount: number;
  provenance: Record<string, ProvenanceEntry>;
  limitations: string[];
}

export interface StressScenario {
  id: string;
  name: string;
  description: string;
  /** Percentage drop in SOL price (e.g., 0.30 = 30% SOL crash hurting SOL-paired pools) */
  solDropPct: number;
  /** Liquidity withdrawal shock across non-stable pools (e.g., 0.50 = 50% TVL exits) */
  liquidityDropPct: number;
  /** Volatility multiplier applied to sigma (e.g., 2.0 = 2x daily volatility) */
  volatilityMultiplier: number;
  /** Daily volume collapse fraction (e.g., 0.40 = 40% volume drops) */
  volumeDropPct: number;
  /** Additional liquidity freeze on RWA tokens when TradFi market is closed */
  rwaLiquidityFreezePct: number;
}

export interface StressPositionDelta {
  mint: string;
  symbol: string;
  normalExitLowUsd: number;
  stressedExitLowUsd: number;
  deltaExitUsd: number;
  normalDays: number;
  stressedDays: number;
  stressedBecameGated: boolean;
}

export interface StressResult {
  scenario: StressScenario;
  normalPortfolio: PortfolioValuation;
  stressedPortfolio: PortfolioValuation;
  additionalHaircutUsd: number;
  exitDropPct: number;
  newlyGatedCount: number;
  positionDeltas: StressPositionDelta[];
}

export interface WhaleRaceStep {
  orderLabel: string;
  subtitle: string;
  priorSellUsd: number;
  effectiveLiquidityUsd: number;
  yourImpactPct: number;
  yourExitUsd: number;
  extraLossVsFirstUsd: number;
}

export interface WhaleRaceResult {
  mint: string;
  symbol: string;
  top10HolderPct: number | null;
  estimatedTopWhaleBagUsd: number | null;
  dataBackedByHoldersApi: boolean;
  steps: WhaleRaceStep[];
  disclaimer: string;
}

export interface TwapSlice {
  trancheIndex: number;
  dayOffset: number;
  clipUsd: number;
  estimatedImpactPct: number;
  estimatedProceedsUsd: number;
}

export interface TwapEscapePlan {
  mint: string;
  symbol: string;
  positionMarkUsd: number;
  maxSafeClipUsd: number;
  recommendedTranches: number;
  intervalDays: number;
  totalPlanDays: number;
  singleShotExitUsd: number;
  twapExpectedExitUsd: number;
  estimatedSlippageSavedUsd: number;
  slices: TwapSlice[];
  note: string;
}

export interface DemoPreset {
  id: string;
  name: string;
  badge: string;
  description: string;
  walletLabel: string;
  holdings: HoldingInput[];
  nftCount: number;
}

export interface DemoSnapshotBundle {
  schemaVersion: string;
  capturedAt: string;
  sourceNote: string;
  presets: DemoPreset[];
  tokens: Record<string, RawTokenSnapshot>;
}
