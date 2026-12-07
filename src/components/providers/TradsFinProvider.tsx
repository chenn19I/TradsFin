"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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

const SYNTHETIC_UNLISTED_MINT = "11111111111111111111111111111111";
const AUTO_SYNC_INTERVAL_MS = 30_000;
const VISIBILITY_STALE_MS = 45_000;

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

interface PricesApiResponse {
  mode: "live" | "snapshot";
  tier: string;
  capturedAt: string;
  apiCallsMade: number;
  prices: Record<
    string,
    {
      priceUsd: number;
      priceChange24hPct: number | null;
      capturedAt: string;
    }
  >;
}

interface TradsFinContextValue {
  loading: boolean;
  syncingPrices: boolean;
  error: string | null;
  clearError: () => void;
  mode: DataMode;
  liveAvailable: boolean;
  sourceLabel: string;
  activePresetId: string | null;
  isManualBasket: boolean;
  capturedAt: string;
  lastPriceSyncAt: string | null;
  priceFlashByMint: Record<string, "up" | "down">;
  autoSyncEnabled: boolean;
  setAutoSyncEnabled: React.Dispatch<React.SetStateAction<boolean>>;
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
  syncPricesNow: () => Promise<void>;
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
  const [syncingPrices, setSyncingPrices] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<DataMode>("live");
  const [liveAvailable, setLiveAvailable] = useState<boolean>(true);
  const [sourceLabel, setSourceLabel] = useState("Solana Ecosystem DAO");
  const [activePresetId, setActivePresetId] = useState<string | null>("dao-treasury");
  const [isManualBasket, setIsManualBasket] = useState(false);
  const [capturedAt, setCapturedAt] = useState<string>(new Date().toISOString());
  const [lastPriceSyncAt, setLastPriceSyncAt] = useState<string | null>(null);
  const [priceFlashByMint, setPriceFlashByMint] = useState<
    Record<string, "up" | "down">
  >({});
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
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

  // Race-condition & cleanup refs
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTickMsRef = useRef<number>(Date.now());
  const snapshotsRef = useRef(snapshots);
  snapshotsRef.current = snapshots;

  const beginRequest = useCallback(() => {
    requestIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    return { requestId: requestIdRef.current, signal: controller.signal };
  }, []);

  const applyResponse = useCallback(
    (
      data: AnalyzeApiResponse,
      opts: { presetId: string | null; manual: boolean }
    ) => {
      setMode(data.mode);
      setSourceLabel(data.label);
      setCapturedAt(data.capturedAt);
      setLastPriceSyncAt(data.mode === "live" ? data.capturedAt : null);
      lastTickMsRef.current = Date.now();
      setPriceFlashByMint({});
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
      const { requestId, signal } = beginRequest();
      setLoading(true);
      setError(null);
      try {
        const url = refresh ? "/api/analyze?refresh=1" : "/api/analyze";
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            mode: "auto",
            presetId,
            includeJupiterCheck: true,
          }),
        });
        const data = (await res.json()) as AnalyzeApiResponse;
        if (requestId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || "Failed to load portfolio.");
        }
        applyResponse(data, { presetId, manual: false });
      } catch (err) {
        if (
          err instanceof DOMException &&
          err.name === "AbortError"
        ) {
          return;
        }
        if (requestId === requestIdRef.current) {
          setError(err instanceof Error ? err.message : "Failed to load preset.");
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [applyResponse, beginRequest]
  );

  const analyzeLiveWallet = useCallback(
    async (walletAddress: string, includeJupiter = false) => {
      const trimmed = walletAddress.trim();
      if (!trimmed) return;
      const { requestId, signal } = beginRequest();
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            mode: "live",
            walletAddress: trimmed,
            includeJupiterCheck: includeJupiter,
          }),
        });
        const data = (await res.json()) as AnalyzeApiResponse;
        if (requestId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || "Failed to analyze wallet.");
        }
        applyResponse(data, { presetId: null, manual: false });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (requestId === requestIdRef.current) {
          setError(
            err instanceof Error ? err.message : "Live wallet analysis failed."
          );
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [applyResponse, beginRequest]
  );

  const analyzeManualBasket = useCallback(
    async (
      items: Array<{ mint: string; amount: number; symbolHint?: string }>,
      targetMode: DataMode
    ) => {
      if (items.length === 0) return;
      const { requestId, signal } = beginRequest();
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            mode: targetMode,
            manualHoldings: items,
          }),
        });
        const data = (await res.json()) as AnalyzeApiResponse;
        if (requestId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || "Failed to evaluate manual basket.");
        }
        applyResponse(data, { presetId: null, manual: true });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (requestId === requestIdRef.current) {
          setError(
            err instanceof Error ? err.message : "Manual basket analysis failed."
          );
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [applyResponse, beginRequest]
  );

  const addTokenToManualBasket = useCallback(
    async (mint: string, symbolHint: string, amountUsdTarget = 25_000) => {
      const dirItem = tokenDirectory.find((t) => t.mint === mint);
      const estPrice = snapshots[mint]?.priceUsd ?? dirItem?.priceUsd ?? 1;
      const qty = Math.max(1, Number((amountUsdTarget / estPrice).toFixed(2)));
      const nextHoldings = [
        ...holdings
          .filter((h) => h.mint !== mint)
          .map((h) => ({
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

  const syncPricesNow = useCallback(async () => {
    if (mode !== "live" || !liveAvailable || loading || holdings.length === 0) {
      return;
    }

    const mints = Array.from(
      new Set(
        holdings
          .map((h) => h.mint)
          .filter((m) => m !== SYNTHETIC_UNLISTED_MINT)
      )
    ).slice(0, 50);

    if (mints.length === 0) return;

    const syncEpoch = requestIdRef.current;
    setSyncingPrices(true);
    try {
      const res = await fetch("/api/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mints }),
      });
      if (!res.ok || requestIdRef.current !== syncEpoch) return;

      const data = (await res.json()) as PricesApiResponse;
      if (data.mode !== "live" || !data.prices) return;

      const prevSnaps = snapshotsRef.current;
      const flashes: Record<string, "up" | "down"> = {};
      const nextSnaps: Record<string, RawTokenSnapshot> = { ...prevSnaps };
      let updatedCount = 0;

      for (const [mint, entry] of Object.entries(data.prices)) {
        const existing = nextSnaps[mint];
        if (!existing || !Number.isFinite(entry.priceUsd) || entry.priceUsd <= 0) {
          continue;
        }
        updatedCount += 1;
        const oldPrice = existing.priceUsd;
        if (oldPrice && oldPrice > 0) {
          const relDelta = (entry.priceUsd - oldPrice) / oldPrice;
          if (relDelta > 1e-6) flashes[mint] = "up";
          else if (relDelta < -1e-6) flashes[mint] = "down";
        }
        nextSnaps[mint] = {
          ...existing,
          priceUsd: entry.priceUsd,
          priceChange24hPct:
            entry.priceChange24hPct ?? existing.priceChange24hPct,
          priceCapturedAt: entry.capturedAt,
        };
      }

      if (updatedCount > 0 && requestIdRef.current === syncEpoch) {
        setSnapshots(nextSnaps);
        setTokenDirectory((prev) =>
          prev.map((item) => {
            const p = data.prices[item.mint];
            if (!p) return item;
            return {
              ...item,
              priceUsd: p.priceUsd,
              priceChange24hPct: p.priceChange24hPct ?? item.priceChange24hPct,
            };
          })
        );
        setCapturedAt(data.capturedAt);
        setLastPriceSyncAt(data.capturedAt);
        lastTickMsRef.current = Date.now();

        if (Object.keys(flashes).length > 0) {
          if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
          setPriceFlashByMint(flashes);
          flashTimerRef.current = setTimeout(() => {
            setPriceFlashByMint({});
          }, 1300);
        }
      }
    } catch {
      // Quiet auto-sync failure never interrupts user workflow
    } finally {
      if (requestIdRef.current === syncEpoch) {
        setSyncingPrices(false);
      }
    }
  }, [holdings, liveAvailable, loading, mode]);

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

  // Initial load with cancellation protection
  useEffect(() => {
    const { requestId, signal } = beginRequest();
    (async () => {
      try {
        const [presetsRes, analyzeRes] = await Promise.all([
          fetch("/api/presets", { signal }),
          fetch("/api/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              mode: "auto",
              presetId: "dao-treasury",
              includeJupiterCheck: true,
            }),
          }),
        ]);
        if (requestId !== requestIdRef.current) return;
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
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (requestId === requestIdRef.current) {
          setError(
            err instanceof Error ? err.message : "Failed to initialize TradsFin."
          );
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    })();

    return () => {
      abortControllerRef.current?.abort();
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, [applyResponse, beginRequest]);

  // Tab-visibility-aware 30s real-time server batch price polling (~2 RPM max)
  useEffect(() => {
    if (
      mode !== "live" ||
      !liveAvailable ||
      !autoSyncEnabled ||
      holdings.length === 0
    ) {
      return;
    }

    const interval = setInterval(() => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        !loading
      ) {
        void syncPricesNow();
      }
    }, AUTO_SYNC_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        !loading &&
        Date.now() - lastTickMsRef.current > VISIBILITY_STALE_MS
      ) {
        void syncPricesNow();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [autoSyncEnabled, holdings.length, liveAvailable, loading, mode, syncPricesNow]);

  const resetAssumptions = useCallback(() => {
    setAssumptions(DEFAULT_ASSUMPTIONS);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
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
        syncingPrices,
        error,
        clearError,
        mode,
        liveAvailable,
        sourceLabel,
        activePresetId,
        isManualBasket,
        capturedAt,
        lastPriceSyncAt,
        priceFlashByMint,
        autoSyncEnabled,
        setAutoSyncEnabled,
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
        syncPricesNow,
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
