"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyzePortfolioHedges,
  type DerivativeTickerSnapshot,
} from "@/core/basis";
import { computeDeRiskPlan } from "@/core/optimizer";
import {
  PRESET_STRESS_SCENARIOS,
  generateTwapEscapePlan,
  runWhaleRaceSimulation,
} from "@/core/stress";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { TokenAvatar } from "@/components/ui/TokenAvatar";
import { formatPct, formatTimestampUtc, formatUsd } from "@/lib/format";

type SimTab = "crash" | "whale" | "hedge" | "rebalance";

const TABS: Array<{ id: SimTab; label: string }> = [
  { id: "crash", label: "Crash test" },
  { id: "whale", label: "Whale & TWAP" },
  { id: "hedge", label: "Perp hedge" },
  { id: "rebalance", label: "Rebalance" },
];

export default function SimulatorPage() {
  const {
    portfolio,
    holdings,
    snapshots,
    tokenDirectory,
    mode,
    capturedAt,
    assumptions,
    selectedStressId,
    setSelectedStressId,
    customScenario,
    setCustomScenario,
    stressResult,
  } = useTradsFin();

  const [activeTab, setActiveTab] = useState<SimTab>("crash");
  const [selectedMint, setSelectedMint] = useState<string>("");
  const [whaleSellPct, setWhaleSellPct] = useState(0.25);
  const [customSizeUsd, setCustomSizeUsd] = useState<string>("");

  const [derivLoading, setDerivLoading] = useState(false);
  const [derivError, setDerivError] = useState<string | null>(null);
  const [derivData, setDerivData] = useState<{
    capturedAt: string;
    tickers: DerivativeTickerSnapshot[];
  } | null>(null);

  const [targetMaxHaircutPct, setTargetMaxHaircutPct] = useState(5.0);
  const [targetMaxDays, setTargetMaxDays] = useState(5.0);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const t = new URLSearchParams(window.location.search).get("tab");
      if (t === "crash" || t === "whale" || t === "hedge" || t === "rebalance") {
        setActiveTab(t);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    setDerivLoading(true);
    setDerivError(null);
    fetch("/api/derivatives")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Derivatives fetch failed.");
        if (active) setDerivData(json);
      })
      .catch((err) => {
        if (active)
          setDerivError(
            err instanceof Error ? err.message : "Failed to load derivatives."
          );
      })
      .finally(() => {
        if (active) setDerivLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const logoByMint = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const d of tokenDirectory) map.set(d.mint, d.logoUrl);
    for (const [m, snap] of Object.entries(snapshots)) {
      if (snap.logoUrl) map.set(m, snap.logoUrl);
    }
    for (const p of portfolio?.valuedPositions ?? []) {
      if (p.logoUrl) map.set(p.mint, p.logoUrl);
    }
    return map;
  }, [portfolio, snapshots, tokenDirectory]);

  const valuedCandidates = useMemo(
    () =>
      (portfolio?.valuedPositions ?? []).filter(
        (p) => !p.isLiquidReference || p.liquidityUsd > 0
      ),
    [portfolio]
  );

  const activePos = useMemo(() => {
    if (valuedCandidates.length === 0) return null;
    return (
      valuedCandidates.find((p) => p.mint === selectedMint) ??
      valuedCandidates[0]
    );
  }, [selectedMint, valuedCandidates]);

  const sizedPos = useMemo(() => {
    if (!activePos) return null;
    const override = Number(customSizeUsd);
    if (!customSizeUsd || !Number.isFinite(override) || override <= 0) {
      return activePos;
    }
    return { ...activePos, markValueUsd: override };
  }, [activePos, customSizeUsd]);

  const whaleRace = useMemo(() => {
    if (!sizedPos) return null;
    return runWhaleRaceSimulation({
      position: sizedPos,
      assumptions,
      whaleSellFraction: whaleSellPct,
    });
  }, [assumptions, sizedPos, whaleSellPct]);

  const twapPlan = useMemo(() => {
    if (!sizedPos) return null;
    return generateTwapEscapePlan(sizedPos, assumptions);
  }, [assumptions, sizedPos]);

  const hedgeSummary = useMemo(() => {
    if (!portfolio || !derivData) return null;
    return analyzePortfolioHedges(portfolio, derivData.tickers);
  }, [derivData, portfolio]);

  const deRiskPlan = useMemo(() => {
    if (!portfolio || holdings.length === 0) return null;
    return computeDeRiskPlan({
      holdings,
      snapshots,
      assumptions,
      targets: {
        maxHaircutPct: targetMaxHaircutPct,
        maxDaysToExit: targetMaxDays,
      },
      mode,
      nowIso: mode === "demo" ? capturedAt : new Date().toISOString(),
      capturedAt,
      externalNftCount: portfolio.nftCount,
    });
  }, [
    assumptions,
    capturedAt,
    holdings,
    mode,
    portfolio,
    snapshots,
    targetMaxDays,
    targetMaxHaircutPct,
  ]);

  if (!portfolio || !stressResult) {
    return <div className="card h-96 animate-pulse bg-surface" />;
  }

  const shockChartData = stressResult.positionDeltas.slice(0, 8).map((d) => ({
    symbol: d.symbol,
    normal: Math.round(d.normalExitLowUsd),
    stressed: Math.round(d.stressedExitLowUsd),
  }));

  return (
    <div className="space-y-5">
      {/* Canvas Title + Torch Pill Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="title-chunky text-[36px] sm:text-[42px]">Simulate</h1>

        <div className="jelly-surface no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-full bg-fill p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`shrink-0 cursor-pointer rounded-full px-4 py-1.5 text-[13px] font-semibold transition ${
                activeTab === t.id
                  ? "jelly-surface bg-raised text-text"
                  : "text-muted hover:text-text"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: CRASH TEST */}
      {activeTab === "crash" && (
        <section className="card space-y-5 p-5">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
            {[...PRESET_STRESS_SCENARIOS, customScenario].map((sc) => {
              const active = selectedStressId === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setSelectedStressId(sc.id)}
                  className={`cursor-pointer rounded-[18px] p-3 text-left transition ${
                    active
                      ? "jelly-emerald"
                      : "jelly-surface jelly-surface-interactive bg-fill text-text"
                  }`}
                >
                  <p className="text-[13px] font-bold leading-snug">{sc.name}</p>
                  <p
                    className={`mt-1 font-mono text-[10px] ${
                      active ? "text-white/80" : "text-muted"
                    }`}
                  >
                    SOL −{(sc.solDropPct * 100).toFixed(0)}% · LP −
                    {(sc.liquidityDropPct * 100).toFixed(0)}% ·{" "}
                    {sc.volatilityMultiplier.toFixed(1)}×
                  </p>
                </button>
              );
            })}
          </div>

          {selectedStressId === "custom" && (
            <div className="grid gap-3 rounded-[20px] bg-fill p-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-[12px]">
                <span className="flex justify-between font-semibold">
                  SOL shock{" "}
                  <strong className="font-mono">
                    −{(customScenario.solDropPct * 100).toFixed(0)}%
                  </strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={0.7}
                  step={0.05}
                  value={customScenario.solDropPct}
                  onChange={(e) =>
                    setCustomScenario((s) => ({
                      ...s,
                      solDropPct: Number(e.target.value),
                    }))
                  }
                  className="mt-1.5 w-full accent-forest"
                />
              </label>
              <label className="text-[12px]">
                <span className="flex justify-between font-semibold">
                  LP exodus{" "}
                  <strong className="font-mono">
                    −{(customScenario.liquidityDropPct * 100).toFixed(0)}%
                  </strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={customScenario.liquidityDropPct}
                  onChange={(e) =>
                    setCustomScenario((s) => ({
                      ...s,
                      liquidityDropPct: Number(e.target.value),
                    }))
                  }
                  className="mt-1.5 w-full accent-forest"
                />
              </label>
              <label className="text-[12px]">
                <span className="flex justify-between font-semibold">
                  Vol scale{" "}
                  <strong className="font-mono">
                    {customScenario.volatilityMultiplier.toFixed(2)}×
                  </strong>
                </span>
                <input
                  type="range"
                  min={1}
                  max={3.5}
                  step={0.1}
                  value={customScenario.volatilityMultiplier}
                  onChange={(e) =>
                    setCustomScenario((s) => ({
                      ...s,
                      volatilityMultiplier: Number(e.target.value),
                    }))
                  }
                  className="mt-1.5 w-full accent-forest"
                />
              </label>
              <label className="text-[12px]">
                <span className="flex justify-between font-semibold">
                  Vol drop{" "}
                  <strong className="font-mono">
                    −{(customScenario.volumeDropPct * 100).toFixed(0)}%
                  </strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={0.75}
                  step={0.05}
                  value={customScenario.volumeDropPct}
                  onChange={(e) =>
                    setCustomScenario((s) => ({
                      ...s,
                      volumeDropPct: Number(e.target.value),
                    }))
                  }
                  className="mt-1.5 w-full accent-forest"
                />
              </label>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="jelly-surface rounded-[20px] bg-fill p-4">
              <p className="text-[12px] text-muted">Normal exit</p>
              <p className="mt-1 font-mono text-[22px] font-bold">
                {formatUsd(stressResult.normalPortfolio.totalExitValueLowUsd, {
                  compact: true,
                })}
              </p>
            </div>
            <div className="jelly-surface rounded-[20px] bg-forest-tint p-4 text-forest-ink">
              <p className="text-[12px]">Stressed exit</p>
              <p className="mt-1 font-mono text-[22px] font-bold">
                {formatUsd(stressResult.stressedPortfolio.totalExitValueLowUsd, {
                  compact: true,
                })}
              </p>
            </div>
            <div className="jelly-surface rounded-[20px] bg-fill p-4">
              <p className="text-[12px] text-muted">Crash drag</p>
              <p className="mt-1 font-mono text-[22px] font-bold">
                −{formatUsd(stressResult.additionalHaircutUsd, { compact: true })}{" "}
                ({formatPct(stressResult.exitDropPct, 1)})
              </p>
            </div>
            <div className="jelly-surface rounded-[20px] bg-fill p-4">
              <p className="text-[12px] text-muted">Stressed exit time</p>
              <p className="mt-1 font-mono text-[22px] font-bold">
                {stressResult.stressedPortfolio.portfolioDaysToExitLabel}
              </p>
              <p className="text-[11px] text-muted">
                {stressResult.newlyGatedCount} newly gated
              </p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="jelly-surface rounded-[22px] bg-fill p-4">
              <p className="mb-2 text-[14px] font-bold">Normal vs stressed</p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={shockChartData}>
                    <defs>
                      <linearGradient id="simNormalGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--chart-mark-top)" />
                        <stop offset="100%" stopColor="var(--chart-mark-bottom)" />
                      </linearGradient>
                      <linearGradient id="simStressedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--chart-exit-top)" />
                        <stop offset="100%" stopColor="var(--chart-exit-bottom)" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      vertical={false}
                      strokeDasharray="3 3"
                      stroke="var(--line)"
                    />
                    <XAxis
                      dataKey="symbol"
                      tick={{ fontSize: 11, fill: "var(--muted)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) =>
                        formatUsd(Number(v), { compact: true })
                      }
                      tick={{ fontSize: 10, fill: "var(--muted)" }}
                      width={56}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--raised)",
                        borderColor: "var(--line)",
                        borderRadius: "14px",
                        fontSize: "12px",
                      }}
                      formatter={(v) => formatUsd(Number(v))}
                    />
                    <Bar
                      dataKey="normal"
                      name="Normal"
                      fill="url(#simNormalGrad)"
                      radius={[7, 7, 2, 2]}
                    />
                    <Bar
                      dataKey="stressed"
                      name="Stressed"
                      fill="url(#simStressedGrad)"
                      radius={[7, 7, 2, 2]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="thin-scrollbar max-h-72 overflow-y-auto rounded-[22px] bg-fill p-4">
              <p className="mb-2 text-[14px] font-bold">Impact breakdown</p>
              <div className="space-y-2 text-[12px]">
                {stressResult.positionDeltas.map((d) => (
                  <div
                    key={d.mint}
                    className="flex items-center justify-between rounded-[14px] bg-surface px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <TokenAvatar
                        src={logoByMint.get(d.mint)}
                        symbol={d.symbol}
                        size={28}
                      />
                      <div>
                        <span className="font-bold">{d.symbol}</span>
                        {d.stressedBecameGated && (
                          <span className="ml-2 rounded-full bg-fill px-2 py-0.5 text-[10px] font-semibold">
                            Gated
                          </span>
                        )}
                        <p className="font-mono text-[11px] text-muted">
                          {d.normalDays.toFixed(1)}d →{" "}
                          {d.stressedBecameGated
                            ? "Gated"
                            : `${d.stressedDays.toFixed(1)}d`}
                        </p>
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-bold">
                        {formatUsd(d.stressedExitLowUsd, { compact: true })}
                      </p>
                      <p className="text-[11px] text-muted">
                        −{formatUsd(d.deltaExitUsd, { compact: true })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: WHALE RACE & TWAP */}
      {activeTab === "whale" && (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              {activePos && (
                <TokenAvatar
                  src={activePos.logoUrl}
                  symbol={activePos.symbol}
                  size={34}
                />
              )}
              <select
                value={activePos?.mint ?? ""}
                onChange={(e) => setSelectedMint(e.target.value)}
                aria-label="Select position"
                className="h-10 rounded-full bg-fill px-4 text-[13px] font-semibold outline-none"
              >
                {valuedCandidates.map((p) => (
                  <option key={p.mint} value={p.mint}>
                    {p.symbol} ({formatUsd(p.markValueUsd, { compact: true })})
                  </option>
                ))}
              </select>
            </div>

            <input
              type="number"
              min="0"
              step="1000"
              value={customSizeUsd}
              onChange={(e) => setCustomSizeUsd(e.target.value)}
              placeholder={`Size USD (${Math.round(activePos?.markValueUsd ?? 0)})`}
              aria-label="Position size USD"
              className="h-10 w-48 rounded-full bg-fill px-4 font-mono text-[12px] outline-none"
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {whaleRace && (
              <div className="space-y-3 rounded-[22px] bg-fill p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[16px] font-bold">Whale exit queue</h2>
                  <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-[11px] font-semibold">
                    {whaleRace.top10HolderPct !== null
                      ? `Top-10: ${whaleRace.top10HolderPct.toFixed(1)}%`
                      : "Heuristic"}
                  </span>
                </div>

                <label className="block text-[12px]">
                  <span className="flex justify-between text-muted">
                    <span>Whale sell pressure</span>
                    <strong className="font-mono text-text">
                      {(whaleSellPct * 100).toFixed(0)}%
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={0.05}
                    max={0.75}
                    step={0.05}
                    value={whaleSellPct}
                    onChange={(e) => setWhaleSellPct(Number(e.target.value))}
                    className="mt-1 w-full accent-forest"
                  />
                </label>

                <div className="space-y-2">
                  {whaleRace.steps.map((step, i) => (
                    <div
                      key={step.orderLabel}
                      className={`jelly-surface rounded-[16px] p-3.5 ${
                        i === 0
                          ? "bg-forest-tint text-forest-ink"
                          : "bg-surface text-text"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-bold">
                          {step.orderLabel}
                        </span>
                        <span className="font-mono text-[15px] font-bold">
                          {formatUsd(step.yourExitUsd, { compact: true })}
                        </span>
                      </div>
                      <div className="mt-1 flex justify-between text-[11px] opacity-80">
                        <span>{step.subtitle}</span>
                        <span className="font-mono">
                          {step.yourImpactPct.toFixed(2)}% impact
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {twapPlan && (
              <div className="space-y-3 rounded-[22px] bg-fill p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[16px] font-bold">TWAP slice plan</h2>
                  <span className="jelly-emerald rounded-full px-3 py-0.5 font-mono text-[11px] font-semibold">
                    Saves{" "}
                    {formatUsd(twapPlan.estimatedSlippageSavedUsd, {
                      compact: true,
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="jelly-surface rounded-[14px] bg-surface p-2.5">
                    <p className="text-[10px] text-muted">Safe clip</p>
                    <p className="font-mono text-[14px] font-bold">
                      {formatUsd(twapPlan.maxSafeClipUsd, { compact: true })}
                    </p>
                  </div>
                  <div className="jelly-surface rounded-[14px] bg-surface p-2.5">
                    <p className="text-[10px] text-muted">Schedule</p>
                    <p className="font-mono text-[14px] font-bold">
                      {twapPlan.recommendedTranches}× / {twapPlan.intervalDays}d
                    </p>
                  </div>
                  <div className="jelly-surface rounded-[14px] bg-forest-tint p-2.5 text-forest-ink">
                    <p className="text-[10px]">Expected</p>
                    <p className="font-mono text-[14px] font-bold">
                      {formatUsd(twapPlan.twapExpectedExitUsd, {
                        compact: true,
                      })}
                    </p>
                  </div>
                </div>

                <div className="max-h-56 space-y-1.5 overflow-y-auto text-[12px]">
                  {twapPlan.slices.map((s) => (
                    <div
                      key={s.trancheIndex}
                      className="flex items-center justify-between rounded-[12px] bg-surface px-3 py-2 font-mono"
                    >
                      <span>
                        #{s.trancheIndex} · Day {s.dayOffset.toFixed(1)}
                      </span>
                      <span className="text-muted">
                        {formatUsd(s.clipUsd, { compact: true })} (
                        {s.estimatedImpactPct.toFixed(2)}%)
                      </span>
                      <span className="font-semibold text-forest-ink">
                        {formatUsd(s.estimatedProceedsUsd, { compact: true })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: PERP BASIS HEDGE RADAR */}
      {activeTab === "hedge" && (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[18px] font-bold">Perp funding &amp; basis</h2>
          </div>

          {derivError && (
            <p className="rounded-[14px] bg-fill p-3 text-[12px] text-muted">
              {derivError}
            </p>
          )}

          {derivLoading && !hedgeSummary ? (
            <div className="h-40 animate-pulse rounded-[20px] bg-fill" />
          ) : hedgeSummary ? (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="jelly-surface rounded-[18px] bg-forest-tint p-3.5 text-forest-ink">
                  <p className="text-[11px]">Hedgeable</p>
                  <p className="mt-1 font-mono text-[20px] font-bold">
                    {hedgeSummary.hedgeableSharePct.toFixed(1)}%
                  </p>
                </div>
                <div className="jelly-surface rounded-[18px] bg-fill p-3.5">
                  <p className="text-[11px] text-muted">Thin perp</p>
                  <p className="mt-1 font-mono text-[20px] font-bold">
                    {formatUsd(hedgeSummary.thinPerpMarkUsd, { compact: true })}
                  </p>
                </div>
                <div className="jelly-surface rounded-[18px] bg-fill p-3.5">
                  <p className="text-[11px] text-muted">No perp</p>
                  <p className="mt-1 font-mono text-[20px] font-bold">
                    {formatUsd(hedgeSummary.unhedgeableMarkUsd, {
                      compact: true,
                    })}
                  </p>
                </div>
                <div className="jelly-surface rounded-[18px] bg-fill p-3.5">
                  <p className="text-[11px] text-muted">Short carry</p>
                  <p className="mt-1 font-mono text-[20px] font-bold text-forest-ink">
                    {hedgeSummary.totalEstimatedCarryUsd >= 0 ? "+" : ""}
                    {formatUsd(hedgeSummary.totalEstimatedCarryUsd, {
                      compact: true,
                    })}
                  </p>
                  <p className="font-mono text-[10px] text-muted">
                    {formatTimestampUtc(derivData?.capturedAt)}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-line text-[11px] font-semibold uppercase text-muted">
                      <th className="pb-2.5 pr-3">Token</th>
                      <th className="pb-2.5 pr-3">Status</th>
                      <th className="pb-2.5 pr-3 text-right">Open interest</th>
                      <th className="pb-2.5 pr-3 text-right">Funding / yr</th>
                      <th className="pb-2.5 pr-3 text-right">Basis</th>
                      <th className="pb-2.5 text-right">Carry</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {hedgeSummary.analyses.map((a) => (
                      <tr key={a.mint}>
                        <td className="py-2.5 pr-3 font-bold">
                          <div className="flex items-center gap-2">
                            <TokenAvatar
                              src={logoByMint.get(a.mint)}
                              symbol={a.symbol}
                              size={24}
                            />
                            <span>
                              {a.symbol}{" "}
                              <span className="font-mono text-[10px] font-normal text-muted">
                                {a.perpIndexId}
                              </span>
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor:
                                a.hedgeStatus === "HEDGEABLE"
                                  ? "var(--grade-a-bg)"
                                  : a.hedgeStatus === "THIN_PERP"
                                  ? "var(--grade-c-bg)"
                                  : "var(--grade-gated-bg)",
                              color:
                                a.hedgeStatus === "HEDGEABLE"
                                  ? "var(--grade-a-ink)"
                                  : a.hedgeStatus === "THIN_PERP"
                                  ? "var(--grade-c-ink)"
                                  : "var(--grade-gated-ink)",
                            }}
                          >
                            {a.hedgeStatus === "HEDGEABLE"
                              ? "Hedgeable"
                              : a.hedgeStatus === "THIN_PERP"
                              ? "Thin OI"
                              : "No perp"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {a.venueCount > 0
                            ? formatUsd(a.totalOpenInterestUsd, {
                                compact: true,
                              })
                            : "—"}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {a.annualizedFundingPct !== null
                            ? `${a.annualizedFundingPct >= 0 ? "+" : ""}${a.annualizedFundingPct.toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {a.avgBasisPct !== null
                            ? `${a.avgBasisPct.toFixed(3)}%`
                            : "—"}
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold text-forest-ink">
                          {a.estimatedExitCarryUsd !== null
                            ? `${a.estimatedExitCarryUsd >= 0 ? "+" : ""}${formatUsd(a.estimatedExitCarryUsd)}`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
      )}

      {/* TAB 4: AUTO DE-RISK REBALANCE */}
      {activeTab === "rebalance" && deRiskPlan && (
        <section className="card space-y-4 p-5">
          <div className="grid gap-3 rounded-[20px] bg-fill p-4 sm:grid-cols-2">
            <label className="text-[12px]">
              <span className="flex justify-between font-semibold">
                Max position haircut{" "}
                <strong className="font-mono text-forest-ink">
                  &le; {targetMaxHaircutPct.toFixed(1)}%
                </strong>
              </span>
              <input
                type="range"
                min={1}
                max={20}
                step={0.5}
                value={targetMaxHaircutPct}
                onChange={(e) => setTargetMaxHaircutPct(Number(e.target.value))}
                className="mt-1.5 w-full accent-forest"
              />
            </label>

            <label className="text-[12px]">
              <span className="flex justify-between font-semibold">
                Max days to exit{" "}
                <strong className="font-mono text-forest-ink">
                  &le; {targetMaxDays}d
                </strong>
              </span>
              <input
                type="range"
                min={1}
                max={30}
                step={1}
                value={targetMaxDays}
                onChange={(e) => setTargetMaxDays(Number(e.target.value))}
                className="mt-1.5 w-full accent-forest"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="jelly-surface rounded-[18px] bg-fill p-3.5">
              <p className="text-[11px] text-muted">Before</p>
              <p className="mt-1 font-mono text-[20px] font-bold">
                {formatPct(deRiskPlan.beforePortfolio.totalHaircutPct, 2)}
              </p>
              <p className="font-mono text-[11px] text-muted">
                {deRiskPlan.beforePortfolio.portfolioDaysToExitLabel}
              </p>
            </div>
            <div className="jelly-surface rounded-[18px] bg-forest-tint p-3.5 text-forest-ink">
              <p className="text-[11px]">After trims</p>
              <p className="mt-1 font-mono text-[20px] font-bold">
                {formatPct(deRiskPlan.afterPortfolio.totalHaircutPct, 2)}
              </p>
              <p className="font-mono text-[11px] opacity-85">
                {deRiskPlan.afterPortfolio.portfolioDaysToExitLabel}
              </p>
            </div>
            <div className="jelly-surface rounded-[18px] bg-fill p-3.5">
              <p className="text-[11px] text-muted">Rotate to USDC</p>
              <p className="mt-1 font-mono text-[20px] font-bold">
                {formatUsd(deRiskPlan.rotatedToUsdcUsd, { compact: true })}
              </p>
            </div>
            <div className="jelly-surface rounded-[18px] bg-fill p-3.5">
              <p className="text-[11px] text-muted">Haircut saved</p>
              <p className="mt-1 font-mono text-[20px] font-bold text-forest-ink">
                {formatUsd(deRiskPlan.haircutSavedUsd, { compact: true })}
              </p>
            </div>
          </div>

          {deRiskPlan.trims.length > 0 ? (
            <div className="space-y-2">
              {deRiskPlan.trims.map((t) => (
                <div
                  key={t.mint}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-fill px-4 py-3 text-[12px]"
                >
                  <div className="flex items-center gap-2.5">
                    <TokenAvatar
                      src={logoByMint.get(t.mint)}
                      symbol={t.symbol}
                      size={28}
                    />
                    <div>
                      <span className="font-bold text-text">
                        Trim {t.symbol} −{t.trimPct.toFixed(0)}%
                      </span>
                      <span className="ml-2 text-muted">{t.reason}</span>
                    </div>
                  </div>
                  <strong className="font-mono text-forest-ink">
                    +{formatUsd(t.trimUsd, { compact: true })} USDC
                  </strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-[16px] bg-fill p-4 text-[13px] text-muted">
              Portfolio already meets targets.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
