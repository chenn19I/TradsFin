"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { DEFAULT_ASSUMPTIONS, type Assumptions } from "@/core/config";
import { evaluatePortfolio } from "@/core/models";
import {
  PRESET_STRESS_SCENARIOS,
  runBlackSwanSimulation,
} from "@/core/stress";
import type {
  DataMode,
  DemoPreset,
  HoldingInput,
  PortfolioValuation,
  PositionValuation,
  RawTokenSnapshot,
  StressResult,
  StressScenario,
} from "@/core/types";
import type { JupiterCrossCheckQuote } from "@/lib/jupiter/crosscheck";

export interface TokenDirectoryItem {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  priceUsd: number | null;
  priceChange24hPct?: number | null;
  volume24hUsd?: number | null;
  poolsCount: number;
  liquidityUsd: number;
  isRwaOverride: boolean;
  isToken2022: boolean;
  tradesCount: number;
}

interface AnalyzeApiResponse {
  mode: DataMode;
  label: string;
  capturedAt: string;
  holdings: HoldingInput[];
  nftCount: number;
  snapshots: Record<string, RawTokenSnapshot>;
  valuation: PortfolioValuation;
  jupiterQuotes?: Record<string, JupiterCrossCheckQuote>;
  telemetry: {
    apiCallsMade: number;
    tier: string;
    rpcHost?: string;
  };
  error?: string;
}

interface TradsFinContextValue {
  loading: boolean;
  error: string | null;
  mode: DataMode;
  liveAvailable: boolean;
  sourceLabel: string;
  activePresetId: string | null;
  isManualBasket: boolean;
  capturedAt: string;
  presets: DemoPreset[];
  tokenDirectory: TokenDirectoryItem[];
  holdings: HoldingInput[];
  snapshots: Record<string, RawTokenSnapshot>;
  assumptions: Assumptions;
  portfolio: PortfolioValuation | null;
  jupiterQuotes: Record<string, JupiterCrossCheckQuote>;
  telemetry: { apiCallsMade: number; tier: string; rpcHost?: string };
  selectedPosition: PositionValuation | null;
  selectedStressId: string;
  customScenario: StressScenario;
  stressResult: StressResult | null;
  setAssumptions: React.Dispatch<React.SetStateAction<Assumptions>>;
  resetAssumptions: () => void;
  setSelectedPositionMint: (mint: string | null) => void;
  setSelectedStressId: (id: string) => void;
  setCustomScenario: React.Dispatch<React.SetStateAction<StressScenario>>;
  loadDemoPreset: (presetId: string, refresh?: boolean) => Promise<void>;
  refreshLive: () => Promise<void>;
  analyzeLiveWallet: (walletAddress: string, includeJupiter?: boolean) => Promise<void>;
  analyzeManualBasket: (
    items: Array<{ mint: string; amount: number; symbolHint?: string }>,
    targetMode: DataMode
  ) => Promise<void>;
  addTokenToManualBasket: (
    mint: string,
    symbolHint: string,
    amountUsdTarget?: number
  ) => Promise<void>;
}

const TradsFinContext = createContext<TradsFinContextValue | null>(null);

export function TradsFinProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<DataMode>("live");
  const [liveAvailable, setLiveAvailable] = useState<boolean>(true);
  const [sourceLabel, setSourceLabel] = useState("Solana Ecosystem DAO");
  const [activePresetId, setActivePresetId] = useState<string | null>("dao-treasury");
  const [isManualBasket, setIsManualBasket] = useState(false);
  const [capturedAt, setCapturedAt] = useState<string>(new Date().toISOString());
  const [presets, setPresets] = useState<DemoPreset[]>([]);
  const [tokenDirectory, setTokenDirectory] = useState<TokenDirectoryItem[]>([]);
  const [holdings, setHoldings] = useState<HoldingInput[]>([]);
  const [nftCount, setNftCount] = useState(0);
  const [snapshots, setSnapshots] = useState<Record<string, RawTokenSnapshot>>({});
  const [assumptions, setAssumptions] = useState<Assumptions>(DEFAULT_ASSUMPTIONS);
  const [jupiterQuotes, setJupiterQuotes] = useState<
    Record<string, JupiterCrossCheckQuote>
  >({});
  const [telemetry, setTelemetry] = useState<{
    apiCallsMade: number;
    tier: string;
    rpcHost?: string;
  }>({ apiCallsMade: 0, tier: "snapshot" });
  const [selectedPositionMint, setSelectedPositionMint] = useState<string | null>(null);
  const [selectedStressId, setSelectedStressId] = useState<string>(
    PRESET_STRESS_SCENARIOS[0].id
  );
  const [customScenario, setCustomScenario] = useState<StressScenario>({
    id: "custom",
    name: "Custom Shock Matrix",
    description: "User-calibrated shock multipliers.",
    solDropPct: 0.25,
    liquidityDropPct: 0.35,
    volatilityMultiplier: 1.75,
    volumeDropPct: 0.3,
    rwaLiquidityFreezePct: 0.5,
  });

  const applyResponse = useCallback(
    (
      data: AnalyzeApiResponse,
      opts: { presetId: string | null; manual: boolean }
    ) => {
      setMode(data.mode);
      setSourceLabel(data.label);
      setCapturedAt(data.capturedAt);
      setHoldings(data.holdings);
      setNftCount(data.nftCount ?? 0);
      setSnapshots(data.snapshots);
      setJupiterQuotes(data.jupiterQuotes ?? {});
      setTelemetry(data.telemetry);
      setActivePresetId(opts.presetId);
      setIsManualBasket(opts.manual);
    },
    []
  );

  const loadDemoPreset = useCallback(
    async (presetId: string, refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const url = refresh ? "/api/analyze?refresh=1" : "/api/analyze";
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "auto",
            presetId,
            includeJupiterCheck: true,
          }),
        });
        const data = (await res.json()) as AnalyzeApiResponse;
        if (!res.ok) {
          throw new Error(data.error || "Failed to load portfolio.");
        }
        applyResponse(data, { presetId, manual: false });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load preset.");
      } finally {
        setLoading(false);
      }
    },
    [applyResponse]
  );

  const analyzeLiveWallet = useCallback(
    async (walletAddress: string, includeJupiter = false) => {
      const trimmed = walletAddress.trim();
      if (!trimmed) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "live",
            walletAddress: trimmed,
            includeJupiterCheck: includeJupiter,
          }),
        });
        const data = (await res.json()) as AnalyzeApiResponse;
        if (!res.ok) {
          throw new Error(data.error || "Failed to analyze wallet.");
        }
        applyResponse(data, { presetId: null, manual: false });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Live wallet analysis failed."
        );
      } finally {
        setLoading(false);
      }
    },
    [applyResponse]
  );

  const analyzeManualBasket = useCallback(
    async (
      items: Array<{ mint: string; amount: number; symbolHint?: string }>,
      targetMode: DataMode
    ) => {
      if (items.length === 0) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: targetMode,
            manualHoldings: items,
          }),
        });
        const data = (await res.json()) as AnalyzeApiResponse;
        if (!res.ok) {
          throw new Error(data.error || "Failed to evaluate manual basket.");
        }
        applyResponse(data, { presetId: null, manual: true });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Manual basket analysis failed."
        );
      } finally {
        setLoading(false);
      }
    },
    [applyResponse]
  );

  const addTokenToManualBasket = useCallback(
    async (mint: string, symbolHint: string, amountUsdTarget = 25_000) => {
      const dirItem = tokenDirectory.find((t) => t.mint === mint);
      const estPrice = snapshots[mint]?.priceUsd ?? dirItem?.priceUsd ?? 1;
      const qty = Math.max(1, Number((amountUsdTarget / estPrice).toFixed(2)));
      const nextHoldings = [
        ...holdings.filter((h) => h.mint !== mint).map((h) => ({
          mint: h.mint,
          amount: h.amount,
          symbolHint: h.symbolHint,
        })),
        { mint, amount: qty, symbolHint },
      ];
      await analyzeManualBasket(
        nextHoldings,
        mode === "live" || liveAvailable ? "live" : "demo"
      );
    },
    [analyzeManualBasket, holdings, liveAvailable, mode, snapshots, tokenDirectory]
  );

  const refreshLive = useCallback(async () => {
    if (isManualBasket && holdings.length > 0) {
      await analyzeManualBasket(
        holdings.map((h) => ({
          mint: h.mint,
          amount: h.amount,
          symbolHint: h.symbolHint,
        })),
        liveAvailable ? "live" : "demo"
      );
      return;
    }
    if (activePresetId) {
      await loadDemoPreset(activePresetId, true);
      return;
    }
    if (sourceLabel && !sourceLabel.includes(" ")) {
      await analyzeLiveWallet(sourceLabel, true);
    }
  }, [
    activePresetId,
    analyzeLiveWallet,
    analyzeManualBasket,
    holdings,
    isManualBasket,
    liveAvailable,
    loadDemoPreset,
    sourceLabel,
  ]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [presetsRes, analyzeRes] = await Promise.all([
          fetch("/api/presets"),
          fetch("/api/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "auto",
              presetId: "dao-treasury",
              includeJupiterCheck: true,
            }),
          }),
        ]);
        if (!mounted) return;
        if (presetsRes.ok) {
          const pData = (await presetsRes.json()) as {
            presets: DemoPreset[];
            liveAvailable?: boolean;
            tokenDirectory: TokenDirectoryItem[];
          };
          setPresets(pData.presets ?? []);
          setTokenDirectory(pData.tokenDirectory ?? []);
          if (typeof pData.liveAvailable === "boolean") {
            setLiveAvailable(pData.liveAvailable);
          }
        }
        if (analyzeRes.ok) {
          const aData = (await analyzeRes.json()) as AnalyzeApiResponse;
          applyResponse(aData, { presetId: "dao-treasury", manual: false });
        }
      } catch (err) {
        if (mounted) {
          setError(
            err instanceof Error ? err.message : "Failed to initialize TradsFin."
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [applyResponse]);

  const resetAssumptions = useCallback(() => {
    setAssumptions(DEFAULT_ASSUMPTIONS);
  }, []);

  // Zero-API client-side reactive recalculation via pure src/core engine
  const portfolio = useMemo<PortfolioValuation | null>(() => {
    if (holdings.length === 0 && Object.keys(snapshots).length === 0) {
      return null;
    }
    return evaluatePortfolio({
      holdings,
      snapshots,
      assumptions,
      mode,
      nowIso: mode === "demo" ? capturedAt : new Date().toISOString(),
      capturedAt,
      externalNftCount: nftCount,
    });
  }, [assumptions, capturedAt, holdings, mode, nftCount, snapshots]);

  const selectedPosition = useMemo<PositionValuation | null>(() => {
    if (!selectedPositionMint || !portfolio) return null;
    return (
      portfolio.valuedPositions.find((p) => p.mint === selectedPositionMint) ??
      portfolio.unvaluedPositions.find((p) => p.mint === selectedPositionMint) ??
      null
    );
  }, [portfolio, selectedPositionMint]);

  const stressResult = useMemo<StressResult | null>(() => {
    if (!portfolio || holdings.length === 0) return null;
    const scenario =
      selectedStressId === "custom"
        ? customScenario
        : PRESET_STRESS_SCENARIOS.find((s) => s.id === selectedStressId) ??
          PRESET_STRESS_SCENARIOS[0];

    return runBlackSwanSimulation({
      holdings,
      snapshots,
      assumptions,
      scenario,
      mode,
      nowIso: mode === "demo" ? capturedAt : new Date().toISOString(),
      capturedAt,
      externalNftCount: nftCount,
    });
  }, [
    assumptions,
    capturedAt,
    customScenario,
    holdings,
    mode,
    nftCount,
    portfolio,
    selectedStressId,
    snapshots,
  ]);

  return (
    <TradsFinContext.Provider
      value={{
        loading,
        error,
        mode,
        liveAvailable,
        sourceLabel,
        activePresetId,
        isManualBasket,
        capturedAt,
        presets,
        tokenDirectory,
        holdings,
        snapshots,
        assumptions,
        portfolio,
        jupiterQuotes,
        telemetry,
        selectedPosition,
        selectedStressId,
        customScenario,
        stressResult,
        setAssumptions,
        resetAssumptions,
        setSelectedPositionMint,
        setSelectedStressId,
        setCustomScenario,
        loadDemoPreset,
        refreshLive,
        analyzeLiveWallet,
        analyzeManualBasket,
        addTokenToManualBasket,
      }}
    >
      {children}
    </TradsFinContext.Provider>
  );
}

export function useTradsFin(): TradsFinContextValue {
  const ctx = useContext(TradsFinContext);
  if (!ctx) {
    throw new Error("useTradsFin must be used inside TradsFinProvider");
  }
  return ctx;
}
