"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Plus, Search } from "lucide-react";
import { getRwaMarketStatus } from "@/core/rwa-hours";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { PoolPairAvatars, TokenAvatar } from "@/components/ui/TokenAvatar";
import {
  formatCompactMultiple,
  formatPct,
  formatUsd,
  shortenAddress,
} from "@/lib/format";
import type { MegafilterPoolEntry } from "@/lib/coingecko/megafilter";
import type { TrendingPoolItem } from "@/lib/coingecko/client";

type ExploreView = "megafilter" | "trending" | "directory";
type DirFilter = "all" | "rwa" | "token2022" | "thin";

const MF_PRESETS = [
  { id: "mirage-traps", label: "Mirage traps" },
  { id: "fresh-launches", label: "Fresh <48h" },
  { id: "deep-leaders", label: "Deep leaders" },
  { id: "thin-tail", label: "Thin tail" },
];

const DEX_FILTERS = [
  { id: "all", label: "All" },
  { id: "raydium", label: "Raydium" },
  { id: "orca", label: "Orca" },
  { id: "meteora", label: "Meteora" },
  { id: "pump", label: "PumpSwap" },
];

export default function ExplorePage() {
  const router = useRouter();
  const {
    tokenDirectory,
    snapshots,
    addTokenToManualBasket,
    analyzeManualBasket,
    loading,
  } = useTradsFin();

  const [view, setView] = useState<ExploreView>("megafilter");

  // Megafilter State (auto CoinGecko Pro server-side)
  const [mfPreset, setMfPreset] = useState("mirage-traps");
  const [mfDex, setMfDex] = useState("all");
  const [mfLoading, setMfLoading] = useState(false);
  const [mfError, setMfError] = useState<string | null>(null);
  const [mfData, setMfData] = useState<{
    pools: MegafilterPoolEntry[];
  } | null>(null);

  // Trending Pools State
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendData, setTrendData] = useState<{
    solPriceUsd: number | null;
    pools: TrendingPoolItem[];
  } | null>(null);

  // Token Directory State
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DirFilter>("all");
  const nowIso = new Date().toISOString();

  const dirLogoByMint = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const d of tokenDirectory) map.set(d.mint, d.logoUrl);
    for (const [m, snap] of Object.entries(snapshots)) {
      if (snap.logoUrl) map.set(m, snap.logoUrl);
    }
    return map;
  }, [snapshots, tokenDirectory]);

  useEffect(() => {
    let active = true;
    setMfLoading(true);
    setMfError(null);
    fetch(
      `/api/megafilter?preset=${encodeURIComponent(mfPreset)}&dex=${encodeURIComponent(mfDex)}`
    )
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Megafilter failed.");
        if (active) setMfData(json);
      })
      .catch((err) => {
        if (active)
          setMfError(
            err instanceof Error ? err.message : "Megafilter fetch failed."
          );
      })
      .finally(() => {
        if (active) setMfLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mfPreset, mfDex]);

  useEffect(() => {
    if (view !== "trending" || trendData) return;
    let active = true;
    setTrendLoading(true);
    fetch("/api/market-pulse")
      .then((res) => res.json())
      .then((json) => {
        if (active) setTrendData(json);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setTrendLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trendData, view]);

  const filteredDir = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tokenDirectory.filter((item) => {
      if (filter === "rwa" && !item.isRwaOverride) return false;
      if (filter === "token2022" && !item.isToken2022) return false;
      if (filter === "thin" && item.liquidityUsd >= 1_000_000) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.mint.toLowerCase().includes(q)
      );
    });
  }, [filter, query, tokenDirectory]);

  const handleAuditPoolMint = async (
    baseTokenMint: string,
    priceUsd: number,
    poolName: string
  ) => {
    if (!baseTokenMint) return;
    const estPrice = priceUsd > 0 ? priceUsd : 1;
    const qty = Math.max(1, Number((25_000 / estPrice).toFixed(2)));
    const sym = poolName.split("/")[0]?.trim() || "TOKEN";
    await analyzeManualBasket(
      [{ mint: baseTokenMint, amount: qty, symbolHint: sym }],
      "live"
    );
    router.push("/positions");
  };

  const handleAddDirectoryToken = async (mint: string, symbol: string) => {
    await addTokenToManualBasket(mint, symbol, 25_000);
    router.push("/positions?filter=manual");
  };

  return (
    <div className="space-y-5">
      {/* Canvas Header + Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="title-chunky text-[36px] sm:text-[42px]">Explore</h1>
          {view === "trending" && trendData?.solPriceUsd && (
            <span className="jelly-surface rounded-full bg-fill px-3.5 py-1 font-mono text-[12px] font-semibold text-forest-ink">
              SOL {formatUsd(trendData.solPriceUsd)}
            </span>
          )}
        </div>

        <div className="jelly-surface flex gap-1 rounded-full bg-fill p-1">
          {(
            [
              ["megafilter", "Megafilter"],
              ["trending", "Trending"],
              ["directory", `Directory (${tokenDirectory.length})`],
            ] as Array<[ExploreView, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`cursor-pointer rounded-full px-4 py-1.5 text-[13px] font-semibold transition ${
                view === id
                  ? "jelly-surface bg-raised text-text"
                  : "text-muted hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* VIEW 1: MEGAFILTER */}
      {view === "megafilter" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap gap-1.5">
              {MF_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setMfPreset(p.id)}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition ${
                    mfPreset === p.id
                      ? "jelly-emerald"
                      : "jelly-surface bg-fill text-text hover:bg-forest-tint/60"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {DEX_FILTERS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setMfDex(d.id)}
                  className={`cursor-pointer rounded-full px-3 py-1.5 text-[12px] font-medium transition ${
                    mfDex === d.id
                      ? "bg-ink text-on-ink"
                      : "jelly-surface bg-fill text-muted hover:text-text"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          {mfError && (
            <p className="rounded-[16px] bg-surface p-3.5 text-[12px] text-muted">
              {mfError}
            </p>
          )}

          {mfLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="card h-52 animate-pulse bg-surface" />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(mfData?.pools ?? []).map((pool) => {
                const pairParts = pool.name.split("/");
                const bSym =
                  pool.baseTokenSymbol ||
                  pairParts[0]?.trim().split(" ")[0] ||
                  "TKN";
                const qSym =
                  pool.quoteTokenSymbol ||
                  pairParts[1]?.trim().split(" ")[0] ||
                  "SOL";
                const bLogo =
                  pool.baseTokenLogoUrl ??
                  dirLogoByMint.get(pool.baseTokenMint) ??
                  null;
                const qLogo =
                  pool.quoteTokenLogoUrl ??
                  dirLogoByMint.get(pool.quoteTokenMint) ??
                  null;

                return (
                  <article
                    key={pool.address}
                    className="card card-interactive flex flex-col justify-between gap-3.5 p-5"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <PoolPairAvatars
                          baseLogo={bLogo}
                          quoteLogo={qLogo}
                          baseSymbol={bSym}
                          quoteSymbol={qSym}
                          size={34}
                        />
                        <div className="min-w-0">
                          <h2 className="truncate text-[16px] font-bold">
                            {pool.name}
                          </h2>
                          <p className="font-mono text-[11px] text-muted">
                            {pool.dexName} · {formatUsd(pool.baseTokenPriceUsd)}
                          </p>
                        </div>
                      </div>
                      <a
                        href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool.address)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${pool.name}`}
                        className="jelly-orb grid size-7 place-items-center rounded-full text-muted hover:text-text"
                      >
                        <ExternalLink className="size-3.5" />
                      </a>
                    </div>

                    <div className="jelly-surface grid grid-cols-3 gap-2 rounded-[16px] bg-fill p-3 text-center text-[11px]">
                      <div>
                        <p className="text-muted">TVL</p>
                        <p className="mt-0.5 font-mono font-bold text-text">
                          {formatUsd(pool.reserveUsd, { compact: true })}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted">24h Vol</p>
                        <p className="mt-0.5 font-mono font-bold text-text">
                          {formatUsd(pool.volume24hUsd, { compact: true })}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted">Vol / TVL</p>
                        <p className="mt-0.5 font-mono font-bold text-forest-ink">
                          {formatCompactMultiple(pool.volToTvlRatio)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="rounded-full bg-fill px-2.5 py-0.5 font-mono text-muted">
                        {pool.ageHours !== null
                          ? pool.ageHours < 48
                            ? `${pool.ageHours}h old`
                            : `${Math.round(pool.ageHours / 24)}d old`
                          : formatPct(pool.priceChange24hPct, 1)}
                      </span>
                      {pool.trapFlags[0] && (
                        <span
                          className="rounded-full px-2.5 py-0.5 font-semibold"
                          style={{
                            backgroundColor: "var(--grade-c-bg)",
                            color: "var(--grade-c-ink)",
                          }}
                        >
                          {pool.trapFlags[0].replace(/_/g, " ")}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={loading || !pool.baseTokenMint}
                      onClick={() =>
                        handleAuditPoolMint(
                          pool.baseTokenMint,
                          pool.baseTokenPriceUsd,
                          pool.name
                        )
                      }
                      className="btn-ink inline-flex h-10 w-full items-center justify-center gap-1.5 text-[13px]"
                    >
                      <Plus className="size-4" />
                      Audit $25K
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: TRENDING POOLS */}
      {view === "trending" && (
        <div className="space-y-4">
          {trendLoading && !trendData ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="card h-48 animate-pulse bg-surface" />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(trendData?.pools ?? []).map((pool) => (
                <article
                  key={pool.address}
                  className="card card-interactive flex flex-col justify-between gap-3.5 p-5"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <PoolPairAvatars
                        baseLogo={
                          pool.baseTokenLogoUrl ??
                          dirLogoByMint.get(pool.baseTokenMint)
                        }
                        quoteLogo={
                          pool.quoteTokenLogoUrl ??
                          dirLogoByMint.get(pool.quoteTokenMint)
                        }
                        baseSymbol={pool.baseTokenSymbol || "TKN"}
                        quoteSymbol={pool.quoteTokenSymbol || "SOL"}
                        size={34}
                      />
                      <div className="min-w-0">
                        <h2 className="truncate text-[16px] font-bold">
                          {pool.name}
                        </h2>
                        <p className="font-mono text-[11px] text-muted">
                          {pool.dexName} · {formatUsd(pool.priceUsd)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[12px] font-semibold ${
                        pool.priceChange24hPct >= 0
                          ? "text-forest-ink"
                          : "text-muted"
                      }`}
                    >
                      {pool.priceChange24hPct >= 0 ? "+" : ""}
                      {pool.priceChange24hPct.toFixed(1)}%
                    </span>
                  </div>

                  <div className="jelly-surface grid grid-cols-3 gap-2 rounded-[16px] bg-fill p-3 text-center text-[11px]">
                    <div>
                      <p className="text-muted">TVL</p>
                      <p className="mt-0.5 font-mono font-bold text-text">
                        {formatUsd(pool.reserveUsd, { compact: true })}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted">24h Vol</p>
                      <p className="mt-0.5 font-mono font-bold text-text">
                        {formatUsd(pool.volume24hUsd, { compact: true })}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted">Tx 24h</p>
                      <p className="mt-0.5 font-mono font-bold text-forest-ink">
                        {pool.txCount24h.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={loading || !pool.baseTokenMint}
                    onClick={() =>
                      handleAuditPoolMint(
                        pool.baseTokenMint,
                        pool.priceUsd,
                        pool.name
                      )
                    }
                    className="btn-ink inline-flex h-10 w-full items-center justify-center gap-1.5 text-[13px]"
                  >
                    <Plus className="size-4" />
                    Audit $25K
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: TOKEN DIRECTORY */}
      {view === "directory" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <label className="material flex h-10 items-center gap-2 rounded-full px-3.5 text-[13px]">
              <Search className="size-4 text-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter token or mint..."
                className="w-48 bg-transparent outline-none"
              />
            </label>
            <div className="jelly-surface flex flex-wrap gap-1 rounded-full bg-fill p-1">
              {(
                [
                  ["all", "All"],
                  ["rwa", "RWA"],
                  ["token2022", "Token-2022"],
                  ["thin", "Thin"],
                ] as Array<[DirFilter, string]>
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-semibold transition ${
                    filter === id
                      ? "jelly-surface bg-raised text-text"
                      : "text-muted hover:text-text"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredDir.map((item) => {
              const rwa = getRwaMarketStatus(
                item.mint,
                nowIso,
                item.isRwaOverride
              );
              return (
                <article
                  key={item.mint}
                  className="card flex flex-col justify-between gap-4 p-5 transition hover:-translate-y-0.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <TokenAvatar
                        src={item.logoUrl}
                        symbol={item.symbol}
                        size={40}
                      />
                      <div>
                        <h2 className="text-[17px] font-bold">{item.symbol}</h2>
                        <p className="text-[12px] text-muted">{item.name}</p>
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <p className="text-[14px] font-bold">
                        {formatUsd(item.priceUsd)}
                      </p>
                      {typeof item.priceChange24hPct === "number" && (
                        <p
                          className={`text-[11px] font-semibold ${
                            item.priceChange24hPct >= 0
                              ? "text-forest-ink"
                              : "text-muted"
                          }`}
                        >
                          {item.priceChange24hPct >= 0 ? "+" : ""}
                          {item.priceChange24hPct.toFixed(1)}%
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="jelly-surface grid grid-cols-3 gap-2 rounded-[16px] bg-fill p-3 text-center text-[11px]">
                    <div>
                      <p className="text-muted">Depth</p>
                      <p className="mt-0.5 font-mono font-bold text-text">
                        {formatUsd(item.liquidityUsd, { compact: true })}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted">24h Vol</p>
                      <p className="mt-0.5 font-mono font-bold text-text">
                        {item.volume24hUsd
                          ? formatUsd(item.volume24hUsd, { compact: true })
                          : `${item.poolsCount} pools`}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted">Trades</p>
                      <p className="mt-0.5 font-mono font-bold text-text">
                        {item.tradesCount}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-muted">
                      {shortenAddress(item.mint)}
                    </span>
                    {rwa.isRwa ? (
                      <span className="rounded-full bg-forest-tint px-2.5 py-0.5 font-semibold text-forest-ink">
                        RWA · {rwa.status}
                      </span>
                    ) : item.isToken2022 ? (
                      <span className="rounded-full bg-fill px-2.5 py-0.5 font-semibold text-text">
                        Token-2022
                      </span>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      handleAddDirectoryToken(item.mint, item.symbol)
                    }
                    className="btn-ink inline-flex h-10 w-full items-center justify-center gap-1.5 text-[13px]"
                  >
                    <Plus className="size-4" />
                    Add $25K
                  </button>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
