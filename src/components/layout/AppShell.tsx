"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Clock,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Pause,
  Play,
  Search,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import { isValidSolanaAddress } from "@/core/solana-parser";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { PositionDrilldownModal } from "@/components/positions/PositionDrilldownModal";
import { CoinGeckoAttribution } from "@/components/ui/CoinGeckoAttribution";
import { JellyIcon } from "@/components/ui/JellyIcon";
import { TokenAvatar } from "@/components/ui/TokenAvatar";
import { WalletConnectModal } from "@/components/wallet/WalletConnectModal";
import { shortenAddress } from "@/lib/format";
import { useSolanaWallet } from "@/lib/solana/wallet-provider";

const PRESET_SHORT_LABELS: Record<string, string> = {
  "dao-treasury": "Solana DAO",
  "long-tail-trader": "Whale Bag",
  "rwa-defi-vault": "RWA Vault",
};

const PRESET_STACK_MINTS: Record<string, Array<{ mint: string; sym: string }>> = {
  "dao-treasury": [
    { mint: "So11111111111111111111111111111111111111112", sym: "SOL" },
    { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", sym: "JUP" },
    { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", sym: "RAY" },
  ],
  "long-tail-trader": [
    { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", sym: "BONK" },
    { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", sym: "FART" },
    { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", sym: "RAY" },
  ],
  "rwa-defi-vault": [
    { mint: "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6", sym: "USDY" },
    { mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1", sym: "CRCL" },
    { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", sym: "USDC" },
  ],
};

const QUICK_MAINNET_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const RECENT_WALLETS_KEY = "tradsfin-recent-wallets";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: "/icons/3d/overview.png" },
  { href: "/positions", label: "Positions", icon: "/icons/3d/positions.png" },
  {
    href: "/simulator",
    label: "Simulate",
    icon: "/icons/3d/simulate.png",
    featured: true,
  },
  { href: "/lp-planner", label: "LP Plan", icon: "/icons/3d/whale.png" },
  { href: "/explore", label: "Explore", icon: "/icons/3d/explore.png" },
  { href: "/report-card", label: "Audit", icon: "/icons/3d/audit.png" },
  { href: "/attest", label: "Attest", icon: "/icons/3d/attest.png" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { preference, cycleTheme } = useTheme();
  const wallet = useSolanaWallet();
  const {
    loading,
    error,
    clearError,
    sourceLabel,
    activePresetId,
    isManualBasket,
    lastPriceSyncAt,
    autoSyncEnabled,
    setAutoSyncEnabled,
    presets,
    tokenDirectory,
    snapshots,
    loadDemoPreset,
    refreshLive,
    analyzeLiveWallet,
  } = useTradsFin();

  const [walletInput, setWalletInput] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [recentWallets, setRecentWallets] = useState<string[]>([]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(RECENT_WALLETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setRecentWallets(
            parsed
              .filter(
                (item): item is string =>
                  typeof item === "string" && isValidSolanaAddress(item)
              )
              .slice(0, 4)
          );
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Record valid scanned wallets into recent history
  useEffect(() => {
    if (!sourceLabel || !isValidSolanaAddress(sourceLabel)) return;
    setRecentWallets((prev) => {
      const next = [
        sourceLabel,
        ...prev.filter((w) => w !== sourceLabel),
      ].slice(0, 4);
      try {
        localStorage.setItem(RECENT_WALLETS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, [sourceLabel]);

  // Press `/` anywhere outside inputs to focus wallet search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close mobile More drawer on Escape or outside click
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [moreOpen]);

  const logoByMint = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const item of tokenDirectory) {
      map.set(item.mint, item.logoUrl);
    }
    for (const [mint, snap] of Object.entries(snapshots)) {
      if (snap.logoUrl) map.set(mint, snap.logoUrl);
    }
    return map;
  }, [snapshots, tokenDirectory]);

  const handleWalletSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = walletInput.trim();
    if (!trimmed) return;
    setSearchFocused(false);
    await analyzeLiveWallet(trimmed, true);
  };

  const handleQuickWalletScan = async (addr: string) => {
    setWalletInput(addr);
    setSearchFocused(false);
    await analyzeLiveWallet(addr, true);
  };

  const ThemeBadgeIcon =
    preference === "dark" ? Moon : preference === "light" ? Sun : Monitor;

  const recentAlternatives = recentWallets.filter(
    (w) => w !== QUICK_MAINNET_WALLET
  );

  return (
    <div className="flex min-h-screen bg-bg text-text">
      {/* Desktop Floating Sidebar Rail */}
      <div className="sticky top-0 hidden h-screen shrink-0 p-3 pr-0 md:block">
        <aside className="flex h-full w-[84px] flex-col items-center rounded-[28px] bg-surface py-5 shadow-[var(--card-shadow)]">
          <Link
            href="/"
            title="TradsFin"
            className="grid size-11 place-items-center transition hover:scale-105"
          >
            <img
              src="/brand/tradsfin-mark.png"
              alt="TradsFin"
              width={34}
              height={34}
              className="object-contain drop-shadow-[0_4px_10px_rgba(12,74,43,0.22)]"
            />
          </Link>

          <nav
            aria-label="Primary"
            className="mt-7 flex flex-col items-center gap-1.5"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              if (item.featured) {
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title="Simulate"
                    aria-current={isActive ? "page" : undefined}
                    className="group my-2 grid size-12 place-items-center rounded-[18px] transition hover:scale-105 active:scale-95"
                  >
                    <JellyIcon src={item.icon} size={40} active={isActive} />
                    <span className="sr-only">{item.label}</span>
                  </Link>
                );
              }

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`group relative isolate flex w-[68px] flex-col items-center gap-1 rounded-[18px] py-2 text-[11px] font-medium transition-colors ${
                    isActive
                      ? "font-semibold text-text"
                      : "text-muted hover:text-text"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="sidebar-active"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      className="jelly-surface absolute inset-0 -z-10 rounded-[18px] bg-fill"
                    />
                  )}
                  <JellyIcon src={item.icon} size={28} active={isActive} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={cycleTheme}
              title={`Theme: ${preference}`}
              aria-label={`Appearance theme: ${preference}`}
              className="jelly-orb relative grid size-10 cursor-pointer place-items-center rounded-full text-muted"
            >
              <JellyIcon src="/icons/3d/theme.png" size={22} />
              <span className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-surface text-muted shadow-[0_0_0_1px_var(--line)]">
                <ThemeBadgeIcon className="size-2.5" aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              onClick={wallet.openWalletModal}
              disabled={wallet.connecting}
              title={
                wallet.connected && wallet.publicKey
                  ? `${wallet.walletName ?? "Wallet"}: ${shortenAddress(wallet.publicKey)}`
                  : "Connect Solana wallet"
              }
              aria-label="Connect Solana wallet"
              className={`relative grid size-10 cursor-pointer place-items-center rounded-full transition ${
                wallet.connected
                  ? "jelly-emerald"
                  : "jelly-orb text-muted hover:text-text"
              }`}
            >
              <Wallet className="size-[18px]" aria-hidden="true" />
              {wallet.connected && (
                <span className="live-pulse absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-surface bg-emerald-400" />
              )}
            </button>

            {wallet.connected && (
              <button
                type="button"
                onClick={() => void wallet.disconnect()}
                title="Disconnect wallet"
                aria-label="Disconnect Solana wallet"
                className="jelly-orb grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </aside>
      </div>

      {/* Main Canvas */}
      <div className="flex min-w-0 flex-1 flex-col pb-28 pl-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] md:px-8 md:pb-8">
        {/* Clean Single-Row Sticky Header */}
        <header className="sticky top-0 z-20 -mx-3 flex flex-wrap items-center gap-2.5 bg-bg/92 px-3 pb-3 pt-3 backdrop-blur-md md:-mx-8 md:flex-nowrap md:px-8">
          <Link href="/" className="md:hidden" aria-label="TradsFin home">
            <img
              src="/brand/tradsfin-mark.png"
              alt="TradsFin"
              width={36}
              height={36}
              className="object-contain"
            />
          </Link>

          {/* Segmented Portfolio Pills with Stacked Crypto Icons */}
          <div className="flex min-w-0 flex-1 items-center">
            <div className="jelly-surface no-scrollbar flex h-11 max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-fill p-1">
              {presets.map((preset) => {
                const selected = !isManualBasket && activePresetId === preset.id;
                const shortLabel = PRESET_SHORT_LABELS[preset.id] ?? preset.name;
                const stack = PRESET_STACK_MINTS[preset.id] ?? [];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      selected ? refreshLive() : loadDemoPreset(preset.id)
                    }
                    className={`relative isolate flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full pl-2 pr-3.5 text-[13px] transition-colors ${
                      selected
                        ? "font-semibold text-text"
                        : "font-medium text-muted hover:text-text"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="preset-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="jelly-surface absolute inset-0 -z-10 rounded-full bg-raised"
                      />
                    )}
                    <span className="flex -space-x-1.5">
                      {stack.map((tok) => (
                        <TokenAvatar
                          key={tok.mint}
                          src={logoByMint.get(tok.mint)}
                          symbol={tok.sym}
                          size={18}
                          className="ring-1 ring-surface"
                        />
                      ))}
                    </span>
                    <span>{shortLabel}</span>
                  </button>
                );
              })}

              {isManualBasket && (
                <span className="jelly-surface relative isolate flex h-9 shrink-0 items-center rounded-full bg-raised px-4 text-[13px] font-semibold text-text">
                  Custom
                </span>
              )}

              {!activePresetId && !isManualBasket && sourceLabel && (
                <span className="jelly-emerald relative isolate flex h-9 shrink-0 items-center rounded-full px-4 text-[13px] font-semibold">
                  {shortenAddress(sourceLabel)}
                </span>
              )}
            </div>
          </div>

          {/* Right Action Cluster: Wallet Search + Connect */}
          <div className="flex w-full items-center gap-2 md:w-auto">
            <form
              onSubmit={handleWalletSubmit}
              className="relative flex-1 md:flex-none"
            >
              <label className="material flex h-11 w-full items-center gap-2 rounded-full px-4 text-muted focus-within:ring-2 focus-within:ring-forest/40 md:w-[250px] lg:w-[285px]">
                <Search className="size-4 shrink-0" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={walletInput}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => setWalletInput(e.target.value)}
                  placeholder="Paste Solana wallet..."
                  aria-label="Solana wallet address"
                  className="w-full bg-transparent text-[14px] text-text outline-none placeholder:text-muted"
                />
                {loading ? (
                  <Loader2
                    className="size-4 shrink-0 animate-spin text-forest-glow"
                    aria-hidden="true"
                  />
                ) : walletInput.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setWalletInput("")}
                    aria-label="Clear wallet input"
                    className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition hover:bg-fill hover:text-text"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <kbd
                    aria-hidden="true"
                    className="hidden shrink-0 rounded-md border border-line bg-fill px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted md:inline-block"
                  >
                    /
                  </kbd>
                )}
              </label>

              {searchFocused && !walletInput.trim() && (
                <div className="material absolute right-0 top-13 z-30 w-full min-w-[270px] space-y-1 rounded-[20px] p-2 shadow-xl">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleQuickWalletScan(QUICK_MAINNET_WALLET)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-[14px] px-3 py-2 text-left text-[12px] transition hover:bg-fill"
                  >
                    <div>
                      <p className="font-semibold text-text">
                        Scan Mainnet Wallet
                      </p>
                      <p className="font-mono text-[10px] text-muted">
                        {shortenAddress(QUICK_MAINNET_WALLET, 6)}
                      </p>
                    </div>
                    <span className="rounded-full bg-forest-tint px-2 py-0.5 text-[10px] font-semibold text-forest-ink">
                      Solana RPC
                    </span>
                  </button>

                  {recentAlternatives.length > 0 && (
                    <div className="border-t border-line-soft pt-1">
                      <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                        Recent
                      </p>
                      {recentAlternatives.map((addr) => (
                        <button
                          key={addr}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleQuickWalletScan(addr)}
                          className="flex w-full cursor-pointer items-center justify-between rounded-[12px] px-3 py-1.5 text-left text-[12px] transition hover:bg-fill"
                        >
                          <span className="inline-flex items-center gap-2 font-mono text-text">
                            <Clock className="size-3 text-muted" aria-hidden="true" />
                            {shortenAddress(addr, 6)}
                          </span>
                          <span className="text-[10px] text-muted">Scan</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>

            <button
              type="button"
              onClick={wallet.openWalletModal}
              disabled={wallet.connecting}
              title={
                wallet.connected && wallet.publicKey
                  ? `${wallet.walletName ?? "Wallet"}: ${wallet.publicKey}`
                  : "Connect Solana wallet"
              }
              className="btn-ink h-11 shrink-0 px-5 text-[14px]"
            >
              {wallet.connected && wallet.publicKey ? (
                <span className="inline-flex items-center gap-2">
                  <span className="live-pulse size-2 rounded-full bg-emerald-400" />
                  <span>{shortenAddress(wallet.publicKey)}</span>
                </span>
              ) : (
                "Connect"
              )}
            </button>
          </div>
        </header>

        {(error || wallet.error) && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-[18px] px-4 py-3 text-[13px]"
            style={{
              color: "var(--grade-d-ink)",
              backgroundColor: "var(--grade-d-bg)",
            }}
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
              <span>{error || wallet.error}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                clearError();
                wallet.clearError();
              }}
              aria-label="Dismiss error"
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition hover:bg-black/10"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <main className="flex-1 pt-2">{children}</main>

        {/* Quiet Attribution Footer */}
        <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 px-1 text-[12px] text-muted">
          <CoinGeckoAttribution compact />
          <div className="flex items-center gap-3">
            {lastPriceSyncAt && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted">
                <span>
                  Synced {lastPriceSyncAt.slice(11, 19)} UTC
                </span>
                <button
                  type="button"
                  onClick={() => setAutoSyncEnabled((v) => !v)}
                  title={
                    autoSyncEnabled
                      ? "Pause 30s background price sync"
                      : "Resume 30s background price sync"
                  }
                  aria-label={
                    autoSyncEnabled
                      ? "Pause auto price sync"
                      : "Resume auto price sync"
                  }
                  className="inline-grid size-5 cursor-pointer place-items-center rounded-full bg-fill text-muted transition hover:text-text"
                >
                  {autoSyncEnabled ? (
                    <Pause className="size-2.5" aria-hidden="true" />
                  ) : (
                    <Play className="size-2.5" aria-hidden="true" />
                  )}
                </button>
              </span>
            )}
            <span>Not financial advice · Read-only Solana</span>
          </div>
        </footer>
      </div>

      {/* Mobile Floating Frosted Pill Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="material fixed inset-x-3 bottom-[max(env(safe-area-inset-bottom),12px)] z-30 grid grid-cols-5 rounded-full p-1.5 md:hidden"
      >
        {NAV_ITEMS.slice(0, 4).map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] font-semibold ${
                isActive ? "text-text" : "text-muted"
              }`}
            >
              {isActive && (
                <span className="jelly-surface absolute inset-0 -z-10 rounded-full bg-fill" />
              )}
              <JellyIcon src={item.icon} size={22} active={isActive} />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          className="relative flex flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] font-semibold text-muted"
        >
          <JellyIcon src="/icons/3d/explore.png" size={22} active={moreOpen} />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          ref={moreRef}
          className="material fixed bottom-24 right-4 z-40 flex w-48 flex-col gap-1 rounded-[22px] p-2 md:hidden"
        >
          <Link
            href="/explore"
            onClick={() => setMoreOpen(false)}
            className="flex items-center gap-2.5 rounded-[14px] px-3 py-2 text-[13px] font-medium hover:bg-fill"
          >
            <JellyIcon src="/icons/3d/explore.png" size={20} />
            Explore
          </Link>
          <Link
            href="/report-card"
            onClick={() => setMoreOpen(false)}
            className="flex items-center gap-2.5 rounded-[14px] px-3 py-2 text-[13px] font-medium hover:bg-fill"
          >
            <JellyIcon src="/icons/3d/audit.png" size={20} />
            Audit
          </Link>
          <Link
            href="/attest"
            onClick={() => setMoreOpen(false)}
            className="flex items-center gap-2.5 rounded-[14px] px-3 py-2 text-[13px] font-medium hover:bg-fill"
          >
            <JellyIcon src="/icons/3d/attest.png" size={20} />
            Attest
          </Link>
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              wallet.openWalletModal();
            }}
            className="flex items-center gap-2.5 rounded-[14px] px-3 py-2 text-left text-[13px] font-medium hover:bg-fill"
          >
            <Wallet className="size-4 text-forest-ink" aria-hidden="true" />
            <span>
              {wallet.connected && wallet.publicKey
                ? shortenAddress(wallet.publicKey)
                : "Wallet"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              cycleTheme();
              setMoreOpen(false);
            }}
            className="flex items-center gap-2.5 rounded-[14px] px-3 py-2 text-left text-[13px] font-medium hover:bg-fill"
          >
            <JellyIcon src="/icons/3d/theme.png" size={20} />
            Theme: {preference}
          </button>
        </div>
      )}

      <PositionDrilldownModal />
      <WalletConnectModal />
    </div>
  );
}
