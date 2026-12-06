"use client";

import React, { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AssumptionsPanel } from "@/components/assumptions/AssumptionsPanel";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { GradeBadge } from "@/components/ui/GradeBadge";
import { MiniSparkline } from "@/components/ui/MiniSparkline";
import { ProvenancePopover } from "@/components/ui/ProvenancePopover";
import { TokenAvatar } from "@/components/ui/TokenAvatar";
import { formatPct, formatUsd, shortenAddress } from "@/lib/format";

type FilterTab = "all" | "valued" | "unvalued" | "flagged" | "manual";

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

  if (!portfolio) {
    return <div className="card h-96 animate-pulse bg-surface" />;
  }

  const valuedRows =
    tab === "flagged"
      ? portfolio.valuedPositions.filter((p) => p.flags.length > 0)
      : tab === "unvalued"
      ? []
      : portfolio.valuedPositions;

  const unvaluedRows =
    tab === "valued" ? [] : portfolio.unvaluedPositions;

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

      {/* Collapsible Assumptions Strip */}
      <AssumptionsPanel />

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

      {/* Valued Positions Table */}
      {valuedRows.length > 0 && (
        <section className="card overflow-hidden p-5">
          <div className="thin-scrollbar overflow-x-auto">
            <table className="w-full min-w-[840px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wider text-muted">
                  <th className="pb-3 pr-3">Token</th>
                  <th className="pb-3 pr-3 text-right">Spot / 24h</th>
                  <th className="pb-3 pr-3 text-center">30d</th>
                  <th className="pb-3 pr-3 text-right">Mark</th>
                  <th className="pb-3 pr-3 text-right">Exit range</th>
                  <th className="pb-3 pr-3 text-right">Haircut</th>
                  <th className="pb-3 pr-3 text-right">Exit time</th>
                  <th className="pb-3 pr-3 text-right">Safe clip</th>
                  <th className="pb-3">Grade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {valuedRows.map((pos) => (
                  <tr
                    key={pos.mint}
                    onClick={() => setSelectedPositionMint(pos.mint)}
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
                            L {formatUsd(pos.liquidityUsd, { compact: true })}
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
                        <MiniSparkline candles={pos.ohlcv} width={54} height={22} />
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
                        to {formatUsd(pos.exitValueHighUsd, { compact: true })}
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
                        <ProvenancePopover entry={pos.provenance.daysToExit} />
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
      )}

      {/* Unvalued / Gated */}
      {unvaluedRows.length > 0 && (
        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-bold">
              Gated ({unvaluedRows.length})
            </h2>
            <GradeBadge grade="GATED" />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {unvaluedRows.map((u) => (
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
