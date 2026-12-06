"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { LP_RANGE_PRESETS, analyzeLpOpportunities } from "@/core/lp-planner";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { PoolPairAvatars, TokenAvatar } from "@/components/ui/TokenAvatar";
import { formatPct, formatUsd } from "@/lib/format";

export default function LpPlannerPage() {
  const { portfolio, assumptions, tokenDirectory, snapshots } = useTradsFin();
  const [selectedMint, setSelectedMint] = useState<string>("");
  const [rangeId, setRangeId] = useState<"full" | "50" | "25" | "10">("25");

  const logoByMint = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const d of tokenDirectory) map.set(d.mint, d.logoUrl);
    for (const [m, snap] of Object.entries(snapshots)) {
      if (snap.logoUrl) map.set(m, snap.logoUrl);
    }
    return map;
  }, [snapshots, tokenDirectory]);

  const lpCandidates = useMemo(
    () =>
      (portfolio?.valuedPositions ?? []).filter(
        (p) => p.eligiblePools.length > 0 && p.ohlcv.length >= 7
      ),
    [portfolio]
  );

  const activePos = useMemo(() => {
    if (lpCandidates.length === 0) return null;
    return (
      lpCandidates.find((p) => p.mint === selectedMint) ?? lpCandidates[0]
    );
  }, [lpCandidates, selectedMint]);

  const activeRange =
    LP_RANGE_PRESETS.find((r) => r.id === rangeId) ?? LP_RANGE_PRESETS[2];

  const report = useMemo(() => {
    if (!activePos) return null;
    return analyzeLpOpportunities(
      activePos,
      activeRange.widthPct,
      assumptions.defaultFee
    );
  }, [activePos, activeRange.widthPct, assumptions.defaultFee]);

  if (!portfolio) {
    return <div className="card h-96 animate-pulse bg-surface" />;
  }

  if (!activePos || !report) {
    return (
      <div className="card p-6">
        <h1 className="title-chunky text-[36px]">LP Plan</h1>
        <p className="mt-2 text-[14px] text-muted">
          No eligible pools with 7+ days of OHLCV found.
        </p>
      </div>
    );
  }

  const priceSeries = activePos.ohlcv.map((c) => ({
    date: new Date(c.timestamp * 1000).toISOString().slice(5, 10),
    close: c.close,
  }));

  const poolBarData = report.pools.map((opp) => ({
    poolLabel: opp.pool.dexName.slice(0, 12),
    feeUsd: Math.round(opp.estimated30dFeeUsd),
    ilUsd: Math.round(opp.realized30dIlUsd),
  }));

  const best = report.bestPool;

  return (
    <div className="space-y-5">
      {/* Canvas Header + Selectors */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="title-chunky text-[36px] sm:text-[42px]">LP Plan</h1>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="jelly-surface flex items-center gap-2 rounded-full bg-fill pl-2 pr-3">
            <TokenAvatar
              src={activePos.logoUrl}
              symbol={activePos.symbol}
              size={28}
            />
            <select
              value={activePos.mint}
              onChange={(e) => setSelectedMint(e.target.value)}
              aria-label="Select position"
              className="h-10 bg-transparent pr-2 text-[13px] font-semibold outline-none"
            >
              {lpCandidates.map((p) => (
                <option key={p.mint} value={p.mint} className="bg-surface text-text">
                  {p.symbol} ({formatUsd(p.markValueUsd, { compact: true })})
                </option>
              ))}
            </select>
          </div>

          <div className="jelly-surface flex gap-1 rounded-full bg-fill p-1">
            {LP_RANGE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setRangeId(preset.id)}
                className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-semibold transition ${
                  rangeId === preset.id
                    ? "jelly-surface bg-raised text-text"
                    : "text-muted hover:text-text"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 3-Way Decision Strip */}
      <section className="grid gap-4 md:grid-cols-3">
        <div className="card p-5">
          <p className="text-[12px] font-medium text-muted">Instant exit</p>
          <p className="mt-1.5 font-mono text-[26px] font-bold">
            {formatUsd(report.instantExitFloorUsd, { compact: true })}
          </p>
          <p className="mt-1 font-mono text-[12px] text-muted">
            −{formatPct(activePos.haircutPct, 1)} haircut
          </p>
        </div>

        <div className="card p-5">
          <p className="text-[12px] font-medium text-muted">30d HODL</p>
          <p className="mt-1.5 font-mono text-[26px] font-bold">
            {formatUsd(report.hodl30dValueUsd, { compact: true })}
          </p>
          <p className="mt-1 font-mono text-[12px] text-muted">
            {formatUsd(report.pStart)} → {formatUsd(report.pEnd)}
          </p>
        </div>

        <div className="card jelly-emerald grain p-5">
          <p className="text-[12px] text-white/75">
            Best 30d LP · {best?.pool.dexName ?? "—"}
          </p>
          <p className="mt-1.5 font-mono text-[26px] font-bold">
            {best
              ? formatUsd(best.lp30dTotalValueUsd, { compact: true })
              : "—"}
          </p>
          <p className="mt-1 font-mono text-[12px] text-white/85">
            {best
              ? `${best.netLpVsHodlUsd >= 0 ? "+" : ""}${formatUsd(best.netLpVsHodlUsd, { compact: true })} vs HODL`
              : "—"}
          </p>
        </div>
      </section>

      {/* Dual Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold">30d price &amp; range</h2>
            <span className="font-mono text-[12px] text-muted">
              {activeRange.widthPct === null
                ? "100% active"
                : `${best?.timeInRangePct ?? 0}% in range`}
            </span>
          </div>

          <div className="h-60 w-full rounded-[20px] bg-fill p-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={priceSeries}>
                <defs>
                  <linearGradient id="lpPriceGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-exit-top)" stopOpacity={0.34} />
                    <stop offset="100%" stopColor="var(--chart-exit-bottom)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10, fill: "var(--muted)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tickFormatter={(v) => formatUsd(Number(v))}
                  tick={{ fontSize: 10, fill: "var(--muted)" }}
                  width={62}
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
                {activeRange.widthPct !== null &&
                  Number.isFinite(report.pLow) &&
                  Number.isFinite(report.pHigh) && (
                    <ReferenceArea
                      y1={report.pLow}
                      y2={report.pHigh}
                      fill="var(--forest-glow)"
                      fillOpacity={0.16}
                      stroke="var(--forest-glow)"
                      strokeDasharray="3 3"
                    />
                  )}
                <Area
                  type="monotone"
                  dataKey="close"
                  name="Close"
                  stroke="var(--chart-exit)"
                  fill="url(#lpPriceGrad)"
                  strokeWidth={2.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold">Fees vs IL</h2>
            <span className="font-mono text-[12px] text-muted">
              {report.pools.length} pools
            </span>
          </div>

          <div className="h-60 w-full rounded-[20px] bg-fill p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={poolBarData}>
                <defs>
                  <linearGradient id="lpFeeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-exit-top)" />
                    <stop offset="100%" stopColor="var(--chart-exit-bottom)" />
                  </linearGradient>
                  <linearGradient id="lpIlGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-mark-top)" />
                    <stop offset="100%" stopColor="var(--chart-mark-bottom)" />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 3"
                  stroke="var(--line)"
                />
                <XAxis
                  dataKey="poolLabel"
                  tick={{ fontSize: 10, fill: "var(--muted)" }}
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
                  dataKey="feeUsd"
                  name="30d Fees"
                  fill="url(#lpFeeGrad)"
                  radius={[7, 7, 2, 2]}
                />
                <Bar
                  dataKey="ilUsd"
                  name="30d IL"
                  fill="url(#lpIlGrad)"
                  radius={[7, 7, 2, 2]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Pools Table with Real Base+Quote Pair Avatars */}
      <section className="card overflow-hidden p-5">
        <div className="thin-scrollbar overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wider text-muted">
                <th className="pb-3 pr-3">Pool</th>
                <th className="pb-3 pr-3">Mode</th>
                <th className="pb-3 pr-3 text-right">TVL / 24h</th>
                <th className="pb-3 pr-3 text-right">In range</th>
                <th className="pb-3 pr-3 text-right">APR</th>
                <th className="pb-3 pr-3 text-right">30d Fees / IL</th>
                <th className="pb-3 pr-3 text-right">Net</th>
                <th className="pb-3">Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {report.pools.map((opp) => {
                const pairParts = opp.pool.name.split("/");
                const bSym = pairParts[0]?.trim().split(" ")[0] || activePos.symbol;
                const qSym =
                  pairParts[1]?.trim().split(" ")[0] || opp.pool.quoteTokenSymbol;
                const bLogo =
                  logoByMint.get(opp.pool.baseTokenMint) ?? activePos.logoUrl;
                const qLogo = logoByMint.get(opp.pool.quoteTokenMint) ?? null;

                return (
                  <tr key={opp.pool.address}>
                    <td className="py-3.5 pr-3">
                      <div className="flex items-center gap-3">
                        <PoolPairAvatars
                          baseLogo={bLogo}
                          quoteLogo={qLogo}
                          baseSymbol={bSym}
                          quoteSymbol={qSym}
                          size={28}
                        />
                        <div>
                          <p className="font-bold">{opp.pool.name}</p>
                          <p className="font-mono text-[11px] text-muted">
                            {opp.pool.dexName}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 pr-3 font-mono text-[12px]">
                      {opp.effectiveRangeMode === "FULL_RANGE_AMM"
                        ? "AMM 1×"
                        : `CLMM ${opp.efficiencyMultiplier}×`}
                    </td>
                    <td className="py-3.5 pr-3 text-right font-mono text-[12px]">
                      <p>{formatUsd(opp.pool.reserveUsd, { compact: true })}</p>
                      <p className="text-muted">
                        {formatUsd(opp.pool.volume24hUsd, { compact: true })}
                      </p>
                    </td>
                    <td className="py-3.5 pr-3 text-right font-mono">
                      {opp.timeInRangePct.toFixed(0)}%
                    </td>
                    <td className="py-3.5 pr-3 text-right font-mono font-semibold text-forest-ink">
                      {opp.estimated30dFeeAprPct.toFixed(1)}%
                    </td>
                    <td className="py-3.5 pr-3 text-right font-mono text-[12px]">
                      <p className="text-forest-ink">
                        +{formatUsd(opp.estimated30dFeeUsd, { compact: true })}
                      </p>
                      <p className="text-muted">
                        −{formatUsd(Math.abs(opp.realized30dIlUsd), { compact: true })}
                      </p>
                    </td>
                    <td className="py-3.5 pr-3 text-right font-mono font-bold">
                      {opp.netLpVsHodlUsd >= 0 ? "+" : ""}
                      {formatUsd(opp.netLpVsHodlUsd, { compact: true })}
                    </td>
                    <td className="py-3.5">
                      <span
                        className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor:
                            opp.verdict === "BEATS_EXIT_HAIRCUT"
                              ? "var(--grade-a-bg)"
                              : opp.verdict === "POSITIVE_NET_YIELD"
                              ? "var(--grade-b-bg)"
                              : "var(--grade-c-bg)",
                          color:
                            opp.verdict === "BEATS_EXIT_HAIRCUT"
                              ? "var(--grade-a-ink)"
                              : opp.verdict === "POSITIVE_NET_YIELD"
                              ? "var(--grade-b-ink)"
                              : "var(--grade-c-ink)",
                        }}
                      >
                        {opp.verdict === "BEATS_EXIT_HAIRCUT"
                          ? "Beats exit"
                          : opp.verdict === "POSITIVE_NET_YIELD"
                          ? "Positive"
                          : "IL trap"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
