"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight, CheckCircle2, RefreshCw } from "lucide-react";
import { isValidSolanaAddress } from "@/core/solana-parser";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { CHART_TOOLTIP_STYLE } from "@/components/ui/ChartTooltip";
import { GradeBadge } from "@/components/ui/GradeBadge";
import { HeroCarousel3D } from "@/components/ui/HeroCarousel3D";
import { JellyIcon } from "@/components/ui/JellyIcon";
import { MiniSparkline } from "@/components/ui/MiniSparkline";
import { ProvenancePopover } from "@/components/ui/ProvenancePopover";
import { TokenAvatar } from "@/components/ui/TokenAvatar";
import {
  formatPct,
  formatTimestampUtc,
  formatUsd,
  shortenAddress,
} from "@/lib/format";

export default function OverviewPage() {
  const {
    portfolio,
    mode,
    sourceLabel,
    setSelectedPositionMint,
    priceFlashByMint,
    syncPricesNow,
    syncingPrices,
    lastPriceSyncAt,
  } = useTradsFin();
  const [listTab, setListTab] = useState<"haircut" | "flagged">("haircut");

  if (!portfolio) {
    return (
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="card h-[440px] animate-pulse bg-surface" />
        <div className="card h-[440px] animate-pulse bg-surface" />
      </div>
    );
  }

  const topChartData = portfolio.valuedPositions.slice(0, 7).map((p) => ({
    symbol: p.symbol,
    mark: Math.round(p.markValueUsd ?? 0),
    exitLow: Math.round(p.exitValueLowUsd ?? 0),
  }));

  const flaggedAndGated = [
    ...portfolio.unvaluedPositions,
    ...portfolio.valuedPositions.filter((p) => p.flags.length > 0),
  ];

  const displayedRows =
    listTab === "haircut"
      ? portfolio.valuedPositions.slice(0, 5)
      : flaggedAndGated.slice(0, 5);

  const gradeASum = portfolio.valuedPositions
    .filter((p) => p.confidence.grade === "A")
    .reduce((s, p) => s + (p.markValueUsd ?? 0), 0);
  const gradeBSum = portfolio.valuedPositions
    .filter((p) => p.confidence.grade === "B")
    .reduce((s, p) => s + (p.markValueUsd ?? 0), 0);
  const gradeCDSum = portfolio.valuedPositions
    .filter((p) => p.confidence.grade === "C" || p.confidence.grade === "D")
    .reduce((s, p) => s + (p.markValueUsd ?? 0), 0);
  const gatedSum = portfolio.unvaluedPositions.reduce(
    (s, p) => s + (p.markValueUsd ?? 0),
    0
  );
  const gatedCount = portfolio.unvaluedPositions.length;
  const totalHoldingsCount = portfolio.valuedPositions.length + gatedCount;

  const realizabilityPct =
    portfolio.totalMarkValueUsd > 0
      ? Math.min(
          100,
          Math.max(
            0,
            (portfolio.totalExitValueLowUsd / portfolio.totalMarkValueUsd) * 100
          )
        )
      : 0;

  const totalMixMark = gradeASum + gradeBSum + gradeCDSum + gatedSum;
  const sharePct = (val: number) =>
    totalMixMark > 0 ? (val / totalMixMark) * 100 : 0;

  const displaySource = isValidSolanaAddress(sourceLabel)
    ? shortenAddress(sourceLabel, 5)
    : sourceLabel;

  const rwaPositions = portfolio.valuedPositions.filter(
    (p) => p.rwaStatus.isRwa
  );
  const extPositions = portfolio.valuedPositions.filter((p) =>
    p.flags.some(
      (f) => f.code === "TOKEN_2022_FEE" || f.code === "VOLUME_ANOMALY"
    )
  );
  const reportAudited = portfolio.valuedPositions.filter(
    (p) => p.reportCard.status === "OK"
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 pb-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      {/* HERO CARD WITH 3D COVERFLOW CAROUSEL & RAISED JELLY ORBS */}
      <section className="card relative isolate flex flex-col items-center justify-between gap-4 overflow-hidden px-5 pb-6 pt-7 text-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 opacity-85"
          style={{
            background:
              "radial-gradient(65% 58% at 50% 42%, var(--forest-tint) 0%, transparent 74%)",
          }}
        />

        <div className="flex flex-col items-center">
          <h1 className="title-chunky text-[48px] sm:text-[56px]">TradsFin</h1>
          <p className="mt-1.5 text-[14px] text-muted">
            Real exit value, not spot illusions.
          </p>
          <div className="jelly-surface mt-3 inline-flex flex-wrap items-center justify-center gap-2 rounded-full bg-fill px-3.5 py-1 text-[11px]">
            <span
              className={`size-2 rounded-full ${
                mode === "live"
                  ? "live-pulse bg-forest-glow"
                  : "bg-muted"
              }`}
              aria-hidden="true"
            />
            <span className="font-semibold text-text">
              {mode === "live" ? "Live RPC / CoinGecko" : "Snapshot"}
            </span>
            <span className="text-faint">·</span>
            <span className="font-medium text-muted">{displaySource}</span>
            <span className="text-faint">·</span>
            <span className="font-mono text-forest-ink">
              {portfolio.valuedPositions.length}/{totalHoldingsCount} valued
            </span>
          </div>
        </div>

        <HeroCarousel3D
          positions={portfolio.valuedPositions}
          onSelectMint={setSelectedPositionMint}
        />

        {/* 4 Tactile 3D Jelly Quick Orbs */}
        <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-7">
          {[
            {
              href: "/positions",
              label: "Positions",
              icon: "/icons/3d/positions.png",
            },
            {
              href: "/simulator",
              label: "Simulate",
              icon: "/icons/3d/simulate.png",
            },
            {
              href: "/lp-planner",
              label: "LP Plan",
              icon: "/icons/3d/whale.png",
            },
            {
              href: "/attest",
              label: "Attest",
              icon: "/icons/3d/attest.png",
            },
          ].map((act) => (
            <Link
              key={act.href}
              href={act.href}
              className="group flex flex-col items-center gap-1.5"
            >
              <span className="jelly-orb grid size-14 place-items-center rounded-full">
                <JellyIcon src={act.icon} size={30} />
              </span>
              <span className="text-[13px] font-medium text-muted transition-colors group-hover:text-text">
                {act.label}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* RIGHT TOP: EXIT TODAY */}
      <section className="card flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[20px] font-bold">Exit today</h2>
            <button
              type="button"
              onClick={() => void syncPricesNow()}
              title={
                lastPriceSyncAt
                  ? `Synced ${formatTimestampUtc(lastPriceSyncAt)}`
                  : "Sync latest prices"
              }
              aria-label="Sync latest prices"
              className="jelly-orb grid size-7 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
            >
              <RefreshCw
                className={`size-3.5 ${
                  syncingPrices ? "animate-spin text-forest-ink" : ""
                }`}
              />
            </button>
          </div>
          <Link
            href="/positions"
            className="text-[13px] font-semibold text-muted transition hover:text-text"
          >
            Tune →
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="jelly-surface rounded-[20px] bg-fill p-3.5">
            <div className="flex items-center justify-between text-[12px] text-muted">
              <span>Mark</span>
              <ProvenancePopover entry={portfolio.provenance.totalMarkValue} />
            </div>
            <p className="mt-1.5 font-mono text-[24px] font-bold tabular-nums">
              {formatUsd(portfolio.totalMarkValueUsd, { compact: true })}
            </p>
          </div>

          <div className="jelly-surface rounded-[20px] bg-forest-tint p-3.5">
            <div className="flex items-center justify-between text-[12px] text-forest-ink">
              <span>Exit floor</span>
              <ProvenancePopover entry={portfolio.provenance.totalExitValue} />
            </div>
            <p className="mt-1.5 font-mono text-[24px] font-bold text-forest-ink tabular-nums">
              {formatUsd(portfolio.totalExitValueLowUsd, { compact: true })}
            </p>
            <p className="font-mono text-[11px] text-forest-ink/75 tabular-nums">
              up to{" "}
              {formatUsd(portfolio.totalExitValueHighUsd, { compact: true })}
            </p>
          </div>

          <div className="jelly-surface rounded-[20px] bg-fill p-3.5">
            <div className="flex items-center justify-between text-[12px] text-muted">
              <span>Exit time</span>
              <ProvenancePopover
                entry={portfolio.provenance.portfolioDaysToExit}
              />
            </div>
            <p className="mt-1.5 font-mono text-[24px] font-bold tabular-nums">
              {portfolio.portfolioDaysToExitLabel}
            </p>
            <p className="text-[11px] text-muted">90% clip</p>
          </div>

          <div className="jelly-surface rounded-[20px] bg-fill p-3.5">
            <div className="flex items-center justify-between text-[12px] text-muted">
              <span>Data gate</span>
            </div>
            <p className="mt-1.5 font-mono text-[24px] font-bold tabular-nums">
              {portfolio.valuedPositions.length} / {totalHoldingsCount}
            </p>
            <p className="text-[11px] text-muted">{gatedCount} gated</p>
          </div>

          <div className="jelly-emerald grain col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-[22px] px-4 py-3.5">
            <div>
              <p className="text-[12px] text-white/75">Haircut</p>
              <p className="mt-0.5 font-mono text-[22px] font-bold tabular-nums">
                −{formatUsd(portfolio.totalHaircutUsd, { compact: true })} (
                {formatPct(portfolio.totalHaircutPct, 1)})
              </p>
            </div>
            <Link
              href="/simulator?tab=rebalance"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-black shadow-sm transition hover:scale-[1.02] hover:opacity-95 active:scale-[0.97]"
            >
              De-Risk
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div>

        {/* Liquidity Composition & Realizability Bar */}
        <div className="jelly-surface rounded-[20px] bg-fill p-3.5">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="font-semibold text-text">Liquidity mix</span>
            <span className="rounded-full bg-forest-tint px-2.5 py-0.5 font-mono text-[11px] font-semibold text-forest-ink tabular-nums">
              {realizabilityPct.toFixed(1)}% realizable
            </span>
          </div>
          <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-surface">
            {sharePct(gradeASum) > 0 && (
              <div
                title={`Grade A: ${sharePct(gradeASum).toFixed(1)}%`}
                style={{
                  width: `${sharePct(gradeASum)}%`,
                  backgroundColor: "var(--chart-exit)",
                }}
              />
            )}
            {sharePct(gradeBSum) > 0 && (
              <div
                title={`Grade B: ${sharePct(gradeBSum).toFixed(1)}%`}
                style={{
                  width: `${sharePct(gradeBSum)}%`,
                  backgroundColor: "var(--grade-b-ink)",
                }}
              />
            )}
            {sharePct(gradeCDSum) > 0 && (
              <div
                title={`Grade C/D: ${sharePct(gradeCDSum).toFixed(1)}%`}
                style={{
                  width: `${sharePct(gradeCDSum)}%`,
                  backgroundColor: "var(--grade-c-ink)",
                }}
              />
            )}
            {sharePct(gatedSum) > 0 && (
              <div
                title={`Gated: ${sharePct(gatedSum).toFixed(1)}%`}
                style={{
                  width: `${sharePct(gatedSum)}%`,
                  backgroundColor: "var(--faint)",
                }}
              />
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted">
            <span className="inline-flex items-center gap-1">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: "var(--chart-exit)" }}
              />
              A {sharePct(gradeASum).toFixed(0)}%
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: "var(--grade-b-ink)" }}
              />
              B {sharePct(gradeBSum).toFixed(0)}%
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: "var(--grade-c-ink)" }}
              />
              C/D {sharePct(gradeCDSum).toFixed(0)}%
            </span>
            {gatedCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: "var(--faint)" }}
                />
                Gated {sharePct(gatedSum).toFixed(0)}%
              </span>
            )}
          </div>
        </div>

        <div className="jelly-surface flex min-h-[140px] flex-1 flex-col gap-2 rounded-[20px] bg-fill p-3.5">
          <div className="flex items-center justify-between text-[13px] font-semibold">
            <span>Mark vs exit</span>
            <div className="flex items-center gap-3 text-[11px] font-normal text-muted">
              <span className="inline-flex items-center gap-1">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: "var(--chart-mark)" }}
                />
                Mark
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: "var(--chart-exit)" }}
                />
                Exit
              </span>
            </div>
          </div>
          <div className="h-28 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topChartData} barGap={3}>
                <defs>
                  <linearGradient id="overviewMarkGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-mark-top)" />
                    <stop offset="100%" stopColor="var(--chart-mark-bottom)" />
                  </linearGradient>
                  <linearGradient id="overviewExitGrad" x1="0" y1="0" x2="0" y2="1">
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
                  tick={{ fontSize: 10, fill: "var(--muted)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis hide />
                <Tooltip
                  {...CHART_TOOLTIP_STYLE}
                  formatter={(v) => formatUsd(Number(v))}
                />
                <Bar
                  dataKey="mark"
                  name="Mark"
                  fill="url(#overviewMarkGrad)"
                  radius={[7, 7, 2, 2]}
                />
                <Bar
                  dataKey="exitLow"
                  name="Exit floor"
                  fill="url(#overviewExitGrad)"
                  radius={[7, 7, 2, 2]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* BOTTOM LEFT: SEGMENTED RANKINGS */}
      <section className="card flex flex-col gap-3 p-5">
        <div className="jelly-surface grid grid-cols-2 gap-1 rounded-full bg-fill p-1">
          <button
            type="button"
            onClick={() => setListTab("haircut")}
            className={`h-10 cursor-pointer rounded-full text-[13px] font-semibold transition ${
              listTab === "haircut"
                ? "jelly-surface bg-raised text-text"
                : "text-muted hover:text-text"
            }`}
          >
            Top haircuts
          </button>
          <button
            type="button"
            onClick={() => setListTab("flagged")}
            className={`h-10 cursor-pointer rounded-full text-[13px] font-semibold transition ${
              listTab === "flagged"
                ? "jelly-surface bg-raised text-text"
                : "text-muted hover:text-text"
            }`}
          >
            Gated &amp; flags ({flaggedAndGated.length})
          </button>
        </div>

        <div className="flex flex-col gap-2.5">
          {listTab === "flagged" && displayedRows.length === 0 ? (
            <div className="jelly-surface flex flex-col items-center justify-center gap-2 rounded-[20px] bg-fill px-5 py-10 text-center">
              <CheckCircle2
                className="size-7 text-forest-ink"
                aria-hidden="true"
              />
              <p className="text-[14px] font-semibold text-text">
                No gated or flagged positions
              </p>
              <p className="max-w-xs text-[12px] text-muted">
                All active holdings passed TradsFin liquidity depth and token
                integrity checks.
              </p>
            </div>
          ) : (
            displayedRows.map((pos) => {
              const flash = priceFlashByMint[pos.mint];
              const haircutRatio =
                pos.status === "VALUED" && pos.haircutPct !== null
                  ? Math.min(100, Math.max(2, pos.haircutPct))
                  : 0;
              return (
                <button
                  key={pos.mint}
                  type="button"
                  onClick={() => setSelectedPositionMint(pos.mint)}
                  className={`jelly-surface jelly-surface-interactive flex w-full cursor-pointer flex-col gap-2 rounded-[20px] bg-fill px-4 py-3 text-left ${
                    flash === "up"
                      ? "price-tick-up"
                      : flash === "down"
                      ? "price-tick-down"
                      : ""
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <TokenAvatar
                        src={pos.logoUrl}
                        symbol={pos.symbol}
                        size={36}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-text">
                            {pos.symbol}
                          </span>
                          <GradeBadge
                            grade={pos.confidence.grade}
                            score={pos.confidence.numericScore}
                            compact
                          />
                        </div>
                        <p className="truncate font-mono text-[11px] text-muted">
                          {pos.status === "UNVALUED"
                            ? pos.reasonCode
                            : `${formatUsd(pos.priceUsd)}${
                                typeof pos.priceChange24hPct === "number"
                                  ? ` (${pos.priceChange24hPct >= 0 ? "+" : ""}${pos.priceChange24hPct.toFixed(1)}%)`
                                  : ""
                              }`}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      {pos.ohlcv.length >= 2 && (
                        <div className="hidden sm:block">
                          <MiniSparkline
                            candles={pos.ohlcv}
                            width={54}
                            height={22}
                          />
                        </div>
                      )}
                      <div className="text-right font-mono">
                        {pos.status === "UNVALUED" ? (
                          <>
                            <p className="text-[13px] font-bold text-muted">
                              Insufficient data
                            </p>
                            <p className="text-[11px] text-faint tabular-nums">
                              Spot{" "}
                              {formatUsd(pos.markValueUsd, { compact: true })}
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-[14px] font-bold text-text tabular-nums">
                              {formatUsd(pos.exitValueLowUsd, {
                                compact: true,
                              })}
                            </p>
                            <p className="text-[11px] text-muted tabular-nums">
                              −{formatPct(pos.haircutPct, 1)} ·{" "}
                              {pos.daysToExitLabel}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {pos.status === "VALUED" && (
                    <div className="h-1 w-full overflow-hidden rounded-full bg-surface/80">
                      <div
                        className="h-full rounded-full bg-forest-glow/65"
                        style={{ width: `${haircutRatio}%` }}
                      />
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        <Link
          href="/positions"
          className="jelly-surface jelly-surface-interactive mt-auto inline-flex items-center justify-center gap-1.5 rounded-full bg-fill py-2.5 text-[13px] font-semibold text-text"
        >
          All positions
          <ArrowRight className="size-3.5" />
        </Link>
      </section>

      {/* BOTTOM RIGHT: RISK TIERS + MODEL AUDIT */}
      <div className="flex flex-col gap-5">
        <section className="card flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[20px] font-bold">Risk tiers</h2>
            <span className="text-[13px] text-muted">6 groups</span>
          </div>

          <div className="grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              {
                title: "Grade A",
                metric: formatUsd(gradeASum, { compact: true }),
                sub: `${portfolio.gradeDistribution.A} deep`,
                bg: "var(--tile-emerald)",
                ink: "var(--tile-emerald-ink)",
                href: "/positions?filter=valued",
              },
              {
                title: "Grade B",
                metric: formatUsd(gradeBSum, { compact: true }),
                sub: `${portfolio.gradeDistribution.B} capped`,
                bg: "var(--tile-slate)",
                ink: "var(--tile-slate-ink)",
                href: "/positions?filter=valued",
              },
              {
                title: "Grade C / D",
                metric: formatUsd(gradeCDSum, { compact: true }),
                sub: `${portfolio.gradeDistribution.C + portfolio.gradeDistribution.D} thin`,
                bg: "var(--tile-sand)",
                ink: "var(--tile-sand-ink)",
                href: "/positions?filter=valued",
              },
              {
                title: "Gated",
                metric: `${gatedCount} hidden`,
                sub: "No guesses",
                bg: "var(--tile-obsidian)",
                ink: "var(--tile-obsidian-ink)",
                href: "/positions?filter=unvalued",
              },
              {
                title: "RWA",
                metric: `${rwaPositions.length} open`,
                sub: rwaPositions[0]?.rwaStatus.status ?? "Market hours",
                bg: "var(--tile-sage)",
                ink: "var(--tile-sage-ink)",
                href: "/explore",
              },
              {
                title: "Token-2022",
                metric: `${extPositions.length} flagged`,
                sub: "Fee / anomaly",
                bg: "var(--tile-chalk)",
                ink: "var(--tile-chalk-ink)",
                href: "/positions?filter=flagged",
              },
            ].map((tile) => (
              <Link
                key={tile.title}
                href={tile.href}
                className="grain jelly-tile relative flex min-h-[136px] flex-col justify-between overflow-hidden rounded-[22px] p-4 text-left"
                style={{ backgroundColor: tile.bg, color: tile.ink }}
              >
                <span className="title-chunky text-[20px] leading-[1.05]">
                  {tile.title}
                </span>
                <div>
                  <span className="block font-mono text-[20px] font-bold tabular-nums leading-none">
                    {tile.metric}
                  </span>
                  <span className="mt-1 block text-[11px] font-medium opacity-70">
                    {tile.sub}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <Link
            href="/report-card"
            className="flex items-center justify-between"
          >
            <h2 className="text-[20px] font-bold">Model audit</h2>
            <span className="text-[13px] font-semibold text-muted hover:text-text">
              Full ledger →
            </span>
          </Link>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {reportAudited.slice(0, 6).map((p) => (
              <button
                key={p.mint}
                type="button"
                onClick={() => setSelectedPositionMint(p.mint)}
                className="jelly-surface jelly-surface-interactive flex shrink-0 cursor-pointer flex-col items-center gap-1.5 rounded-[18px] bg-fill px-3.5 py-2.5"
              >
                <TokenAvatar src={p.logoUrl} symbol={p.symbol} size={38} />
                <span className="text-[12px] font-bold">{p.symbol}</span>
                <span className="font-mono text-[10px] text-muted">
                  {p.reportCard.conservative?.medianAbsErrorPp.toFixed(1)}pp
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* THEME-HARMONIZED BOTTOM BANNER */}
      <section className="cta-banner grain relative flex items-center justify-between gap-6 overflow-hidden rounded-[28px] p-7 xl:col-span-2">
        <div className="max-w-lg">
          <p className="title-chunky text-[36px] sm:text-[42px]">
            Test before you exit
          </p>
          <p
            className="mt-2 text-[15px]"
            style={{ color: "var(--cta-muted)" }}
          >
            Simulate crashes, check LP fees vs IL, or scan active Solana pools.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href="/simulator"
              style={{
                backgroundColor: "var(--cta-btn-bg)",
                color: "var(--cta-btn-ink)",
              }}
              className="inline-flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-semibold shadow-md transition hover:scale-[1.02] hover:opacity-95 active:scale-[0.97]"
            >
              <JellyIcon src="/icons/3d/simulate.png" size={24} />
              Open Simulator
            </Link>
            <Link
              href="/explore"
              style={{
                backgroundColor: "var(--cta-ghost-bg)",
                color: "var(--cta-ghost-ink)",
              }}
              className="inline-flex h-12 items-center gap-2 rounded-full px-5 text-[14px] font-semibold backdrop-blur-sm transition hover:scale-[1.02]"
            >
              Explore pools →
            </Link>
          </div>
        </div>

        <div className="relative hidden shrink-0 items-center md:flex">
          <img
            src="/brand/hero-vault.png"
            alt="TradsFin Vault"
            width={136}
            height={136}
            className="animate-float-slow select-none drop-shadow-[0_16px_28px_rgba(8,53,30,0.34)]"
          />
        </div>
      </section>
    </div>
  );
}
