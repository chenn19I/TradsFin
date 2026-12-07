"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Droplets,
  ExternalLink,
  Flame,
  Layers,
  ShieldCheck,
  X,
} from "lucide-react";
import { generateTwapEscapePlan } from "@/core/stress";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { CHART_TOOLTIP_STYLE } from "@/components/ui/ChartTooltip";
import { CoinGeckoAttribution } from "@/components/ui/CoinGeckoAttribution";
import { GradeBadge } from "@/components/ui/GradeBadge";
import { ProvenancePopover } from "@/components/ui/ProvenancePopover";
import { TokenAvatar } from "@/components/ui/TokenAvatar";
import {
  formatTimestampUtc,
  formatUsd,
  shortenAddress,
} from "@/lib/format";

export function PositionDrilldownModal() {
  const {
    selectedPosition,
    setSelectedPositionMint,
    assumptions,
    jupiterQuotes,
  } = useTradsFin();
  const prefersReduced = useReducedMotion();
  const [copiedMint, setCopiedMint] = useState(false);

  useEffect(() => {
    setCopiedMint(false);
    if (!selectedPosition) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedPositionMint(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedPosition, setSelectedPositionMint]);

  const handleCopyMint = async (mint: string) => {
    try {
      await navigator.clipboard.writeText(mint);
      setCopiedMint(true);
      setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <AnimatePresence>
      {selectedPosition && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedPosition.symbol} Liquidity Audit`}
          onClick={() => setSelectedPositionMint(null)}
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReduced ? undefined : { opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-6"
        >
          {(() => {
            const pos = selectedPosition;
            const twap =
              pos.status === "VALUED"
                ? generateTwapEscapePlan(pos, assumptions)
                : null;
            const jupQuote = jupiterQuotes[pos.mint];

            const ohlcvFormatted = pos.ohlcv.map((c) => ({
              date: new Date(c.timestamp * 1000).toISOString().slice(5, 10),
              close: c.close,
              volumeUsd: Math.round(c.volumeUsd),
            }));

            return (
              <motion.div
                onClick={(e) => e.stopPropagation()}
                initial={
                  prefersReduced ? false : { opacity: 0, scale: 0.96, y: 12 }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  prefersReduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }
                }
                transition={{ type: "spring", stiffness: 360, damping: 28 }}
                className="thin-scrollbar max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-[28px] border border-line-soft bg-surface p-5 shadow-2xl sm:p-7"
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
                  <div className="flex items-center gap-3.5">
                    <TokenAvatar
                      src={pos.logoUrl}
                      symbol={pos.symbol}
                      size={44}
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="title-chunky text-[26px]">
                          {pos.symbol}
                        </h2>
                        <span className="text-[14px] text-muted">
                          {pos.name}
                        </span>
                        <GradeBadge
                          grade={pos.confidence.grade}
                          score={pos.confidence.numericScore}
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[12px] text-muted">
                        <button
                          type="button"
                          onClick={() => void handleCopyMint(pos.mint)}
                          title="Copy mint address"
                          aria-label="Copy token mint address"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-fill px-2 py-0.5 text-[11px] text-text transition hover:bg-line"
                        >
                          <span>{shortenAddress(pos.mint, 6)}</span>
                          {copiedMint ? (
                            <Check className="size-3 text-forest-ink" />
                          ) : (
                            <Copy className="size-3 text-muted" />
                          )}
                        </button>
                        <span>
                          Qty {pos.amountFormatted} · Spot{" "}
                          {formatUsd(pos.priceUsd)}
                          {typeof pos.priceChange24hPct === "number"
                            ? ` (${pos.priceChange24hPct >= 0 ? "+" : ""}${pos.priceChange24hPct.toFixed(1)}% 24h)`
                            : ""}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedPositionMint(null)}
                    aria-label="Close position details"
                    className="jelly-orb grid size-10 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
                  >
                    <X className="size-5" />
                  </button>
                </div>

                {/* Quick Action Links */}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {pos.status === "VALUED" && (
                    <>
                      <Link
                        href={`/simulator?tab=whale&mint=${encodeURIComponent(pos.mint)}`}
                        onClick={() => setSelectedPositionMint(null)}
                        className="jelly-surface jelly-surface-interactive inline-flex items-center gap-1.5 rounded-full bg-fill px-3.5 py-1.5 text-[12px] font-semibold text-text"
                      >
                        <Activity className="size-3.5 text-forest-ink" />
                        Whale &amp; TWAP
                      </Link>
                      {pos.eligiblePools.length > 0 && pos.ohlcv.length >= 7 && (
                        <Link
                          href={`/lp-planner?mint=${encodeURIComponent(pos.mint)}`}
                          onClick={() => setSelectedPositionMint(null)}
                          className="jelly-surface jelly-surface-interactive inline-flex items-center gap-1.5 rounded-full bg-fill px-3.5 py-1.5 text-[12px] font-semibold text-text"
                        >
                          <Droplets className="size-3.5 text-forest-ink" />
                          LP Plan
                        </Link>
                      )}
                    </>
                  )}
                  <Link
                    href="/simulator?tab=crash"
                    onClick={() => setSelectedPositionMint(null)}
                    className="jelly-surface jelly-surface-interactive inline-flex items-center gap-1.5 rounded-full bg-fill px-3.5 py-1.5 text-[12px] font-semibold text-text"
                  >
                    <Flame className="size-3.5 text-forest-ink" />
                    Crash Test
                  </Link>
                </div>

                {pos.status === "UNVALUED" ? (
                  <div className="mt-5 rounded-[22px] bg-fill p-5">
                    <p className="font-mono text-[12px] font-bold text-muted">
                      {pos.reasonCode}
                    </p>
                    <p className="mt-1.5 text-[16px] font-semibold text-text">
                      Insufficient data — exit metrics withheld.
                    </p>
                    <p className="mt-1 text-[13px] text-muted">
                      {pos.reasonDetail}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-3 text-[13px]">
                      <span>
                        Spot mark:{" "}
                        <strong className="font-mono">
                          {formatUsd(pos.markValueUsd)}
                        </strong>
                      </span>
                      <ProvenancePopover entry={pos.provenance.markValue} />
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Headline Metrics Grid */}
                    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="jelly-surface rounded-[20px] bg-fill p-3.5">
                        <div className="flex items-center gap-1 text-[12px] text-muted">
                          Mark Value
                          <ProvenancePopover entry={pos.provenance.markValue} />
                        </div>
                        <p className="mt-1 font-mono text-[20px] font-bold tabular-nums">
                          {formatUsd(pos.markValueUsd)}
                        </p>
                      </div>

                      <div className="jelly-surface rounded-[20px] bg-forest-tint p-3.5">
                        <div className="flex items-center gap-1 text-[12px] text-forest-ink">
                          Exit Value (Range)
                          <ProvenancePopover entry={pos.provenance.exitValue} />
                        </div>
                        <p className="mt-1 font-mono text-[18px] font-bold text-forest-ink tabular-nums">
                          {formatUsd(pos.exitValueLowUsd)}
                        </p>
                        <p className="font-mono text-[11px] text-forest-ink/80 tabular-nums">
                          to {formatUsd(pos.exitValueHighUsd)}
                        </p>
                      </div>

                      <div className="jelly-surface rounded-[20px] bg-fill p-3.5">
                        <div className="flex items-center gap-1 text-[12px] text-muted">
                          Days to Exit (90%)
                          <ProvenancePopover
                            entry={pos.provenance.daysToExit}
                          />
                        </div>
                        <p className="mt-1 font-mono text-[20px] font-bold tabular-nums">
                          {pos.daysToExitLabel}
                        </p>
                        <p className="font-mono text-[11px] text-muted tabular-nums">
                          V_med:{" "}
                          {formatUsd(pos.medianVolumeUsd, { compact: true })}/d
                        </p>
                      </div>

                      <div className="jelly-surface rounded-[20px] bg-fill p-3.5">
                        <div className="flex items-center gap-1 text-[12px] text-muted">
                          Max Safe Size
                          <ProvenancePopover
                            entry={pos.provenance.maxSafeSize}
                          />
                        </div>
                        <p className="mt-1 font-mono text-[20px] font-bold tabular-nums">
                          {formatUsd(pos.maxSafeSizeUsd, { compact: true })}
                        </p>
                        <p className="font-mono text-[11px] text-muted tabular-nums">
                          at &le; {(assumptions.maxImpact * 100).toFixed(1)}%
                          impact
                        </p>
                      </div>
                    </div>

                    {/* Flags */}
                    {pos.flags.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {pos.flags.map((flag) => (
                          <div
                            key={flag.code}
                            title={flag.detail}
                            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-fill px-3 py-1 text-[12px] font-medium"
                          >
                            <AlertTriangle
                              className="size-3.5 shrink-0 text-forest-ink"
                              aria-hidden="true"
                            />
                            <span>{flag.label}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {jupQuote && (
                      <div className="mt-4 rounded-[18px] bg-fill px-4 py-3 text-[12px]">
                        <span className="font-semibold text-text">
                          Jupiter quote:
                        </span>{" "}
                        <span className="font-mono">
                          {formatUsd(jupQuote.quotedOutUsd)} (
                          {jupQuote.quotedPriceImpactPct.toFixed(2)}% via{" "}
                          {jupQuote.routeLabels.join(" + ") || "aggregator"})
                        </span>
                      </div>
                    )}

                    {/* Charts Grid: Impact Curve + 30d OHLCV */}
                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                      {pos.impactCurve.length > 0 && (
                        <div className="jelly-surface rounded-[22px] bg-fill p-4">
                          <h3 className="text-[14px] font-bold">
                            Price Impact vs Trade Size (Model A vs B)
                          </h3>
                          <p className="mb-3 text-[11px] text-muted">
                            Model A: Constant-product · Model B: Square-root
                            volatility law
                          </p>
                          <div className="h-52 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={pos.impactCurve}>
                                <CartesianGrid
                                  strokeDasharray="3 3"
                                  stroke="var(--line)"
                                />
                                <XAxis
                                  dataKey="tradeSizeUsd"
                                  tickFormatter={(v) =>
                                    formatUsd(Number(v), { compact: true })
                                  }
                                  tick={{ fontSize: 10, fill: "var(--muted)" }}
                                />
                                <YAxis
                                  tickFormatter={(v) =>
                                    `${Number(v).toFixed(0)}%`
                                  }
                                  tick={{ fontSize: 10, fill: "var(--muted)" }}
                                />
                                <Tooltip
                                  {...CHART_TOOLTIP_STYLE}
                                  formatter={(val) =>
                                    `${Number(val).toFixed(2)}%`
                                  }
                                  labelFormatter={(l) =>
                                    `Trade Size: ${formatUsd(Number(l))}`
                                  }
                                />
                                <ReferenceLine
                                  x={pos.markValueUsd ?? 0}
                                  stroke="var(--forest-glow)"
                                  strokeDasharray="4 4"
                                  label={{
                                    value: "Your Bag",
                                    fill: "var(--forest-ink)",
                                    fontSize: 10,
                                  }}
                                />
                                <Line
                                  type="monotone"
                                  dataKey="modelAPct"
                                  name="Model A (CPMM)"
                                  stroke="var(--forest)"
                                  strokeWidth={2.5}
                                  dot={false}
                                />
                                <Line
                                  type="monotone"
                                  dataKey="modelBPct"
                                  name="Model B (Sqrt Law)"
                                  stroke="var(--text)"
                                  strokeWidth={2}
                                  strokeDasharray="5 3"
                                  dot={false}
                                />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      )}

                      {ohlcvFormatted.length > 0 && (
                        <div className="jelly-surface rounded-[22px] bg-fill p-4">
                          <h3 className="text-[14px] font-bold">
                            {pos.ohlcvDays}-Day Spot Price &amp; Volatility (σ ={" "}
                            {(pos.dailyVolatility * 100).toFixed(2)}%)
                          </h3>
                          <p className="mb-3 text-[11px] text-muted">
                            Primary pool daily OHLCV candles from CoinGecko
                          </p>
                          <div className="h-52 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={ohlcvFormatted}>
                                <defs>
                                  <linearGradient
                                    id="modalPriceGrad"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1"
                                  >
                                    <stop
                                      offset="0%"
                                      stopColor="var(--chart-exit-top)"
                                      stopOpacity={0.34}
                                    />
                                    <stop
                                      offset="100%"
                                      stopColor="var(--chart-exit-bottom)"
                                      stopOpacity={0.02}
                                    />
                                  </linearGradient>
                                </defs>
                                <CartesianGrid
                                  strokeDasharray="3 3"
                                  stroke="var(--line)"
                                />
                                <XAxis
                                  dataKey="date"
                                  tick={{ fontSize: 10, fill: "var(--muted)" }}
                                />
                                <YAxis
                                  domain={["auto", "auto"]}
                                  tickFormatter={(v) => formatUsd(Number(v))}
                                  tick={{ fontSize: 10, fill: "var(--muted)" }}
                                  width={64}
                                />
                                <Tooltip
                                  {...CHART_TOOLTIP_STYLE}
                                  formatter={(val) => formatUsd(Number(val))}
                                />
                                <Area
                                  type="monotone"
                                  dataKey="close"
                                  name="Daily Close"
                                  stroke="var(--chart-exit)"
                                  fill="url(#modalPriceGrad)"
                                  strokeWidth={2}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Confidence Grade Breakdown + Report Card + TWAP Summary */}
                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                      <div className="rounded-[22px] bg-fill p-4">
                        <div className="flex items-center justify-between">
                          <h3 className="flex items-center gap-2 text-[14px] font-bold">
                            <ShieldCheck className="size-4 text-forest-ink" />
                            Confidence Grade Breakdown (
                            {pos.confidence.numericScore}/100)
                          </h3>
                          <GradeBadge grade={pos.confidence.grade} />
                        </div>
                        <div className="mt-3 space-y-2">
                          {pos.confidence.factors.map((f) => (
                            <div key={f.key} className="space-y-1 text-[12px]">
                              <div className="flex justify-between">
                                <span className="font-medium text-text">
                                  {f.label}
                                </span>
                                <span className="font-mono text-muted">
                                  {f.available
                                    ? `${f.score.toFixed(1)} / ${f.maxScore.toFixed(1)}`
                                    : "Unavailable"}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                                <div
                                  className="h-full rounded-full bg-forest-glow"
                                  style={{
                                    width:
                                      f.maxScore > 0
                                        ? `${Math.min(100, (f.score / f.maxScore) * 100)}%`
                                        : "0%",
                                  }}
                                />
                              </div>
                              <p className="text-[11px] text-muted">
                                {f.detail}
                              </p>
                            </div>
                          ))}
                        </div>
                        {pos.confidence.explanation.map((line, i) => (
                          <p
                            key={i}
                            className="mt-2.5 text-[11px] font-medium text-forest-ink"
                          >
                            • {line}
                          </p>
                        ))}
                      </div>

                      <div className="flex flex-col gap-4">
                        {/* Report Card Inline */}
                        <div className="rounded-[22px] bg-fill p-4">
                          <h3 className="text-[14px] font-bold">
                            Self-Audit Model Report Card
                          </h3>
                          {pos.reportCard.status === "OK" &&
                          pos.reportCard.conservative ? (
                            <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                              <div className="rounded-[14px] bg-surface p-2.5">
                                <p className="text-[11px] text-muted">
                                  Large Trades
                                </p>
                                <p className="font-mono text-[16px] font-bold">
                                  n = {pos.reportCard.n}
                                </p>
                              </div>
                              <div className="rounded-[14px] bg-surface p-2.5">
                                <p className="text-[11px] text-muted">
                                  Median Error
                                </p>
                                <p className="font-mono text-[16px] font-bold">
                                  {pos.reportCard.conservative.medianAbsErrorPp.toFixed(
                                    2
                                  )}{" "}
                                  pp
                                </p>
                              </div>
                              <div className="rounded-[14px] bg-surface p-2.5">
                                <p className="text-[11px] text-muted">
                                  Too Optimistic
                                </p>
                                <p className="font-mono text-[16px] font-bold">
                                  {pos.reportCard.conservative.tooOptimisticPct.toFixed(
                                    0
                                  )}
                                  %
                                </p>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-2 text-[12px] text-muted">
                              {pos.reportCard.reason ||
                                "Not enough large trades"}
                            </p>
                          )}
                        </div>

                        {/* Actionable TWAP Escape Plan */}
                        {twap && (
                          <div className="rounded-[22px] bg-forest-tint p-4 text-forest-ink">
                            <h3 className="text-[14px] font-bold">
                              Recommended TWAP Escape Plan
                            </h3>
                            <p className="mt-1 text-[12px]">
                              Split into{" "}
                              <strong className="font-mono">
                                {twap.recommendedTranches} tranches
                              </strong>{" "}
                              of{" "}
                              <strong className="font-mono">
                                {formatUsd(
                                  twap.positionMarkUsd /
                                    twap.recommendedTranches
                                )}
                              </strong>{" "}
                              over{" "}
                              <strong className="font-mono">
                                {twap.totalPlanDays}d
                              </strong>
                              . Estimated slippage saved vs market dump:{" "}
                              <strong className="font-mono">
                                {formatUsd(twap.estimatedSlippageSavedUsd)}
                              </strong>
                              .
                            </p>
                          </div>
                        )}

                        {/* Eligible DEX Pools */}
                        {pos.eligiblePools.length > 0 && (
                          <div className="rounded-[22px] bg-fill p-4">
                            <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-bold">
                              <Layers className="size-4 text-forest-ink" />
                              Eligible Solana DEX Pools (
                              {pos.eligiblePools.length})
                            </h3>
                            <div className="space-y-1.5 text-[12px]">
                              {pos.eligiblePools.map((pool) => (
                                <div
                                  key={pool.address}
                                  className="flex items-center justify-between gap-2 rounded-[12px] bg-surface px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold">
                                      {pool.name}
                                    </p>
                                    <p className="font-mono text-[10px] text-muted">
                                      {pool.dexName} (
                                      {pool.poolType.toUpperCase()}) ·{" "}
                                      {shortenAddress(pool.address)}
                                    </p>
                                  </div>
                                  <div className="shrink-0 text-right font-mono">
                                    <p className="font-semibold">
                                      {formatUsd(pool.reserveUsd, {
                                        compact: true,
                                      })}{" "}
                                      TVL
                                    </p>
                                    <p className="text-[10px] text-muted">
                                      {formatUsd(pool.volume24hUsd, {
                                        compact: true,
                                      })}{" "}
                                      24h
                                    </p>
                                  </div>
                                  <a
                                    href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool.address)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open ${pool.name} on GeckoTerminal`}
                                    className="text-muted hover:text-text"
                                  >
                                    <ExternalLink className="size-3.5" />
                                  </a>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11px] text-muted">
                  <CoinGeckoAttribution compact />
                  <span className="font-mono">
                    Snapshot:{" "}
                    {formatTimestampUtc(pos.provenance.markValue?.capturedAt)}
                  </span>
                </div>
              </motion.div>
            );
          })()}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
