"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { AssumptionsPanel } from "@/components/assumptions/AssumptionsPanel";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { GradeBadge } from "@/components/ui/GradeBadge";
import { MiniSparkline } from "@/components/ui/MiniSparkline";
import { ProvenancePopover } from "@/components/ui/ProvenancePopover";
import { TokenAvatar } from "@/components/ui/TokenAvatar";
import { formatPct, formatUsd, shortenAddress } from "@/lib/format";

type FilterTab = "all" | "valued" | "unvalued" | "flagged" | "manual";
type SortKey = "mark" | "exit" | "haircut" | "days" | "liquidity" | "score";

export default function PositionsPage() {
  const {
    portfolio,
    tokenDirectory,
    holdings,
    snapshots,
    priceFlashByMint,
    setSelectedPositionMint,
    analyzeManualBasket,
    loading,
  } = useTradsFin();

  const [tab, setTab] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [draftMint, setDraftMint] = useState("");
  const [draftQty, setDraftQty] = useState("10000");
  const [manualItems, setManualItems] = useState<
    Array<{ mint: string; amount: number; symbolHint?: string }>
  >([]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const f = new URLSearchParams(window.location.search).get("filter");
      if (
        f === "all" ||
        f === "valued" ||
        f === "unvalued" ||
        f === "flagged" ||
        f === "manual"
      ) {
        setTab(f);
      }
    }
  }, []);

  useEffect(() => {
    setManualItems(
      holdings.map((h) => ({
        mint: h.mint,
        amount: h.amount,
        symbolHint: snapshots[h.mint]?.symbol ?? h.symbolHint,
      }))
    );
  }, [holdings, snapshots]);

  const handleSortToggle = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const handleAddDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const mint = draftMint.trim();
    const qty = Number(draftQty);
    if (!mint || !Number.isFinite(qty) || qty <= 0) return;
    const found = tokenDirectory.find((t) => t.mint === mint);
    setManualItems((prev) => [
      ...prev.filter((i) => i.mint !== mint),
      { mint, amount: qty, symbolHint: found?.symbol },
    ]);
    setDraftMint("");
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredValuedRows = useMemo(() => {
    if (!portfolio) return [];
    const base =
      tab === "flagged"
        ? portfolio.valuedPositions.filter((p) => p.flags.length > 0)
        : tab === "unvalued"
        ? []
        : portfolio.valuedPositions;

    const searched = normalizedQuery
      ? base.filter(
          (p) =>
            p.symbol.toLowerCase().includes(normalizedQuery) ||
            p.name.toLowerCase().includes(normalizedQuery) ||
            p.mint.toLowerCase().includes(normalizedQuery)
        )
      : base;

    if (!sortKey) return searched;

    const getVal = (p: (typeof searched)[number]): number => {
      switch (sortKey) {
        case "mark":
          return p.markValueUsd ?? 0;
        case "exit":
          return p.exitValueLowUsd ?? 0;
        case "haircut":
          return p.haircutPct ?? 0;
        case "days":
          return p.daysToExit ?? Number.POSITIVE_INFINITY;
        case "liquidity":
          return p.liquidityUsd ?? 0;
        case "score":
          return p.confidence.numericScore ?? 0;
      }
    };

    return [...searched].sort((a, b) => {
      const diff = getVal(a) - getVal(b);
      return sortDir === "asc" ? diff : -diff;
    });
  }, [normalizedQuery, portfolio, sortDir, sortKey, tab]);

  const filteredUnvaluedRows = useMemo(() => {
    if (!portfolio || tab === "valued") return [];
    const base = portfolio.unvaluedPositions;
    if (!normalizedQuery) return base;
    return base.filter(
      (u) =>
        u.symbol.toLowerCase().includes(normalizedQuery) ||
        u.name.toLowerCase().includes(normalizedQuery) ||
        u.mint.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery, portfolio, tab]);

  if (!portfolio) {
    return <div className="card h-96 animate-pulse bg-surface" />;
  }

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) {
      return <ArrowUpDown className="size-3 opacity-55" aria-hidden="true" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="size-3 text-forest-ink" aria-hidden="true" />
    ) : (
      <ArrowDown className="size-3 text-forest-ink" aria-hidden="true" />
    );
  };

  const noFilterMatches =
    tab !== "manual" &&
    filteredValuedRows.length === 0 &&
    filteredUnvaluedRows.length === 0;

  return (
    <div className="space-y-5">
      {/* Canvas Title + Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="title-chunky text-[36px] sm:text-[42px]">Positions</h1>

        <div className="jelly-surface no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-full bg-fill p-1">
          {(
            [
              [
                "all",
                `All (${portfolio.valuedPositions.length + portfolio.unvaluedPositions.length})`,
              ],
              ["valued", `Valued (${portfolio.valuedPositions.length})`],
              ["unvalued", `Gated (${portfolio.unvaluedPositions.length})`],
              ["flagged", "Flagged"],
              ["manual", "Builder"],
            ] as Array<[FilterTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition ${
                tab === id
                  ? "jelly-surface bg-raised text-text"
                  : "text-muted hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Portfolio Summary KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4">
          <p className="text-[11px] font-semibold text-muted">Total mark</p>
          <p className="mt-1 font-mono text-[22px] font-bold tabular-nums">
            {formatUsd(portfolio.totalMarkValueUsd, { compact: true })}
          </p>
        </div>

        <div className="card bg-forest-tint/70 p-4">
          <p className="text-[11px] font-semibold text-forest-ink">Exit floor</p>
          <p className="mt-1 font-mono text-[22px] font-bold text-forest-ink tabular-nums">
            {formatUsd(portfolio.totalExitValueLowUsd, { compact: true })}
          </p>
          <p className="font-mono text-[10px] text-forest-ink/75 tabular-nums">
            to {formatUsd(portfolio.totalExitValueHighUsd, { compact: true })}
          </p>
        </div>

        <div className="card p-4">
          <p className="text-[11px] font-semibold text-muted">Total haircut</p>
          <p className="mt-1 font-mono text-[22px] font-bold tabular-nums">
            −{formatUsd(portfolio.totalHaircutUsd, { compact: true })}
          </p>
          <p className="font-mono text-[10px] text-muted tabular-nums">
            −{formatPct(portfolio.totalHaircutPct, 1)} blended
          </p>
        </div>

        <div className="card p-4">
          <p className="text-[11px] font-semibold text-muted">Max exit time</p>
          <p className="mt-1 font-mono text-[22px] font-bold tabular-nums">
            {portfolio.portfolioDaysToExitLabel}
          </p>
          <p className="text-[10px] text-muted">
            {portfolio.valuedPositions.length} valued ·{" "}
            {portfolio.unvaluedPositions.length} gated
          </p>
        </div>
      </section>

      {/* Collapsible Assumptions Strip */}
      <AssumptionsPanel />

      {/* Search & Quick Sort Controls */}
      {tab !== "manual" && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <label className="material flex h-10 w-full items-center gap-2 rounded-full px-3.5 text-[13px] text-muted focus-within:ring-2 focus-within:ring-forest/40 sm:w-72">
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by symbol or mint..."
              aria-label="Filter positions"
              className="w-full bg-transparent text-[13px] text-text outline-none placeholder:text-muted"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear position filter"
                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:bg-fill hover:text-text"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </label>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-semibold text-muted">Sort:</span>
            {(
              [
                ["mark", "Mark"],
                ["exit", "Exit"],
                ["haircut", "Haircut %"],
                ["days", "Days"],
                ["score", "Grade"],
              ] as Array<[SortKey, string]>
            ).map(([key, label]) => {
              const active = sortKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSortToggle(key)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition ${
                    active
                      ? "bg-forest-tint text-forest-ink"
                      : "jelly-surface bg-fill text-muted hover:text-text"
                  }`}
                >
                  <span>{label}</span>
                  <SortIcon col={key} />
                </button>
              );
            })}
            {sortKey && (
              <button
                type="button"
                onClick={() => setSortKey(null)}
                className="cursor-pointer rounded-full px-2 py-1 text-muted hover:text-text"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      )}

      {/* Custom Basket Builder */}
      {tab === "manual" && (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[18px] font-bold">Custom basket</h2>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={loading || manualItems.length === 0}
                onClick={() => analyzeManualBasket(manualItems, "live")}
                className="btn-forest px-4 py-2 text-[13px]"
              >
                Evaluate Live
              </button>
              <button
                type="button"
                disabled={loading || manualItems.length === 0}
                onClick={() => analyzeManualBasket(manualItems, "demo")}
                className="btn-ink px-4 py-2 text-[13px]"
              >
                Evaluate Snapshot
              </button>
            </div>
          </div>

          <form
            onSubmit={handleAddDraft}
            className="grid gap-2.5 sm:grid-cols-[1fr_150px_auto]"
          >
            <input
              type="text"
              list="solana-directory-mints"
              value={draftMint}
              onChange={(e) => setDraftMint(e.target.value)}
              placeholder="Paste mint address or pick token..."
              className="h-11 rounded-full bg-fill px-4 font-mono text-[13px] outline-none focus:ring-2 focus:ring-forest/40"
            />
            <datalist id="solana-directory-mints">
              {tokenDirectory.map((t) => (
                <option key={t.mint} value={t.mint}>
                  {t.symbol} — {t.name}
                </option>
              ))}
            </datalist>
            <input
              type="number"
              step="any"
              min="0"
              value={draftQty}
              onChange={(e) => setDraftQty(e.target.value)}
              placeholder="Amount"
              className="h-11 rounded-full bg-fill px-4 font-mono text-[13px] outline-none focus:ring-2 focus:ring-forest/40"
            />
            <button
              type="submit"
              className="btn-ink inline-flex h-11 items-center justify-center gap-1.5 px-5 text-[13px]"
            >
              <Plus className="size-4" />
              Add
            </button>
          </form>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {manualItems.map((item) => {
              const logo =
                snapshots[item.mint]?.logoUrl ??
                tokenDirectory.find((t) => t.mint === item.mint)?.logoUrl;
              return (
                <div
                  key={item.mint}
                  className="flex items-center justify-between gap-2 rounded-[16px] bg-fill p-3"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <TokenAvatar
                      src={logo}
                      symbol={item.symbolHint || item.mint.slice(0, 3)}
                      size={28}
                    />
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold">
                        {item.symbolHint || shortenAddress(item.mint)}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted">
                        {shortenAddress(item.mint, 5)}
                      </p>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={item.amount}
                    onChange={(e) => {
                      const nextAmt = Number(e.target.value);
                      setManualItems((prev) =>
                        prev.map((p) =>
                          p.mint === item.mint
                            ? {
                                ...p,
                                amount: Number.isFinite(nextAmt) ? nextAmt : 0,
                              }
                            : p
                        )
                      );
                    }}
                    aria-label={`Amount for ${item.symbolHint || item.mint}`}
                    className="w-24 rounded-full bg-surface px-3 py-1 text-right font-mono text-[12px]"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${item.symbolHint || item.mint}`}
                    onClick={() =>
                      setManualItems((prev) =>
                        prev.filter((p) => p.mint !== item.mint)
                      )
                    }
                    className="rounded-full p-1.5 text-muted hover:bg-surface hover:text-text"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {noFilterMatches && (
        <section className="card flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-[16px] font-bold text-text">
            No matching positions found
          </p>
          <p className="max-w-md text-[13px] text-muted">
            No holdings match your active filter or search term. Try clearing
            the search query or switching back to All positions.
          </p>
          <button
            type="button"
            onClick={() => {
              setTab("all");
              setSearchQuery("");
              setSortKey(null);
            }}
            className="btn-ink h-10 px-5 text-[13px]"
          >
            Reset filters
          </button>
        </section>
      )}

      {/* Valued Positions: Mobile Tactile Cards + Desktop Table */}
      {filteredValuedRows.length > 0 && (
        <>
          <div className="space-y-2.5 md:hidden">
            {filteredValuedRows.map((pos) => (
              <button
                key={pos.mint}
                type="button"
                onClick={() => setSelectedPositionMint(pos.mint)}
                className="card card-interactive flex w-full cursor-pointer flex-col gap-3 p-4 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <TokenAvatar
                      src={pos.logoUrl}
                      symbol={pos.symbol}
                      size={34}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-text">{pos.symbol}</span>
                        <GradeBadge
                          grade={pos.confidence.grade}
                          score={pos.confidence.numericScore}
                          compact
                        />
                      </div>
                      <p className="font-mono text-[11px] text-muted">
                        {formatUsd(pos.priceUsd)} · L{" "}
                        {formatUsd(pos.liquidityUsd, { compact: true })}
                      </p>
                    </div>
                  </div>

                  <div className="text-right font-mono">
                    <p className="text-[15px] font-bold text-forest-ink tabular-nums">
                      {formatUsd(pos.exitValueLowUsd, { compact: true })}
                    </p>
                    <p className="text-[11px] text-muted tabular-nums">
                      Mark {formatUsd(pos.markValueUsd, { compact: true })}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-[14px] bg-fill p-2.5 text-center font-mono text-[11px]">
                  <div>
                    <p className="font-sans text-[10px] text-muted">Haircut</p>
                    <p className="font-semibold text-text">
                      −{formatPct(pos.haircutPct, 1)}
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[10px] text-muted">Exit time</p>
                    <p className="font-semibold text-text">
                      {pos.daysToExitLabel}
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[10px] text-muted">Safe clip</p>
                    <p className="font-semibold text-text">
                      {formatUsd(pos.maxSafeSizeUsd, { compact: true })}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>

          <section className="card hidden overflow-hidden p-5 md:block">
            <div className="thin-scrollbar overflow-x-auto">
              <table className="w-full min-w-[840px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wider text-muted">
                    <th className="pb-3 pr-3">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("liquidity")}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-text"
                      >
                        Token
                        <SortIcon col="liquidity" />
                      </button>
                    </th>
                    <th className="pb-3 pr-3 text-right">Spot / 24h</th>
                    <th className="pb-3 pr-3 text-center">30d</th>
                    <th className="pb-3 pr-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("mark")}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-text"
                      >
                        Mark
                        <SortIcon col="mark" />
                      </button>
                    </th>
                    <th className="pb-3 pr-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("exit")}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-text"
                      >
                        Exit range
                        <SortIcon col="exit" />
                      </button>
                    </th>
                    <th className="pb-3 pr-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("haircut")}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-text"
                      >
                        Haircut
                        <SortIcon col="haircut" />
                      </button>
                    </th>
                    <th className="pb-3 pr-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("days")}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-text"
                      >
                        Exit time
                        <SortIcon col="days" />
                      </button>
                    </th>
                    <th className="pb-3 pr-3 text-right">Safe clip</th>
                    <th className="pb-3">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("score")}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-text"
                      >
                        Grade
                        <SortIcon col="score" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {filteredValuedRows.map((pos) => (
                    <tr
                      key={pos.mint}
                      tabIndex={0}
                      onClick={() => setSelectedPositionMint(pos.mint)}
                      onKeyDown={(e) => {
                        if (
                          e.target === e.currentTarget &&
                          (e.key === "Enter" || e.key === " ")
                        ) {
                          e.preventDefault();
                          setSelectedPositionMint(pos.mint);
                        }
                      }}
                      className="cursor-pointer transition hover:bg-fill/70"
                    >
                      <td className="py-3.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <TokenAvatar
                            src={pos.logoUrl}
                            symbol={pos.symbol}
                            size={32}
                          />
                          <div>
                            <p className="font-bold text-text">{pos.symbol}</p>
                            <p className="font-mono text-[11px] text-muted">
                              L{" "}
                              {formatUsd(pos.liquidityUsd, { compact: true })}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 pr-3 text-right font-mono tabular-nums">
                        <p
                          className={`inline-block rounded px-1 font-medium text-text ${
                            priceFlashByMint[pos.mint] === "up"
                              ? "price-tick-up text-forest-ink"
                              : priceFlashByMint[pos.mint] === "down"
                              ? "price-tick-down"
                              : ""
                          }`}
                        >
                          {formatUsd(pos.priceUsd)}
                        </p>
                        {typeof pos.priceChange24hPct === "number" && (
                          <p
                            className={`text-[11px] ${
                              pos.priceChange24hPct >= 0
                                ? "text-forest-ink"
                                : "text-muted"
                            }`}
                          >
                            {pos.priceChange24hPct >= 0 ? "+" : ""}
                            {pos.priceChange24hPct.toFixed(1)}%
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 pr-3 text-center">
                        <div className="inline-flex justify-center">
                          <MiniSparkline
                            candles={pos.ohlcv}
                            width={54}
                            height={22}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 pr-3 text-right font-mono font-semibold tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          {formatUsd(pos.markValueUsd, { compact: true })}
                          <ProvenancePopover entry={pos.provenance.markValue} />
                        </span>
                      </td>
                      <td className="py-3.5 pr-3 text-right font-mono tabular-nums">
                        <div className="inline-flex items-center gap-1 font-semibold text-forest-ink">
                          {formatUsd(pos.exitValueLowUsd, { compact: true })}
                          <ProvenancePopover entry={pos.provenance.exitValue} />
                        </div>
                        <p className="text-[11px] text-muted">
                          to{" "}
                          {formatUsd(pos.exitValueHighUsd, { compact: true })}
                        </p>
                      </td>
                      <td className="py-3.5 pr-3 text-right font-mono tabular-nums">
                        <p className="font-semibold">
                          −{formatUsd(pos.haircutUsd, { compact: true })}
                        </p>
                        <p className="text-[11px] text-muted">
                          −{formatPct(pos.haircutPct, 1)}
                        </p>
                      </td>
                      <td className="py-3.5 pr-3 text-right font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          {pos.daysToExitLabel}
                          <ProvenancePopover
                            entry={pos.provenance.daysToExit}
                          />
                        </span>
                      </td>
                      <td className="py-3.5 pr-3 text-right font-mono tabular-nums">
                        {formatUsd(pos.maxSafeSizeUsd, { compact: true })}
                      </td>
                      <td className="py-3.5">
                        <GradeBadge
                          grade={pos.confidence.grade}
                          score={pos.confidence.numericScore}
                          compact
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Unvalued / Gated */}
      {filteredUnvaluedRows.length > 0 && (
        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-bold">
              Gated ({filteredUnvaluedRows.length})
            </h2>
            <GradeBadge grade="GATED" />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {filteredUnvaluedRows.map((u) => (
              <button
                key={u.mint}
                type="button"
                onClick={() => setSelectedPositionMint(u.mint)}
                className="jelly-surface jelly-surface-interactive flex w-full cursor-pointer items-center justify-between gap-3 rounded-[18px] bg-fill p-3.5 text-left"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <TokenAvatar src={u.logoUrl} symbol={u.symbol} size={30} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{u.symbol}</span>
                      <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-muted">
                        {u.reasonCode}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-muted">
                      {u.reasonDetail}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[12px] font-semibold text-muted">
                  Insufficient data
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Compact Scope Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12px] text-muted">
        <span className="font-mono">
          Dust: {portfolio.dustSummary.count} (
          {formatUsd(portfolio.dustSummary.totalMarkUsd)}) · NFTs excluded:{" "}
          {portfolio.nftCount} · Cap: 50
        </span>
        <details className="cursor-pointer">
          <summary className="font-semibold text-text">Scope notes</summary>
          <p className="mt-1 max-w-2xl text-[12px] text-muted">
            {portfolio.limitations.join(" · ")}
          </p>
        </details>
      </div>
    </div>
  );
}
