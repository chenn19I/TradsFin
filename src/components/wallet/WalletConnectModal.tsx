"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { isValidSolanaAddress } from "@/core/solana-parser";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { shortenAddress } from "@/lib/format";
import {
  useSolanaWallet,
  type WalletProviderId,
} from "@/lib/solana/wallet-provider";

const DEMO_MAINNET_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";

function WalletBrandIcon({ id }: { id: WalletProviderId }) {
  if (id === "phantom") {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-[#ab9ff2]/20">
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          <path
            fill="#8b7ef8"
            d="M12 3C6.8 3 3 7.2 3 12.6c0 4.3 2.5 7.4 5.9 7.4 1.8 0 2.9-.8 3.6-1.8.4.8 1.2 1.4 2.3 1.4 1.9 0 3.3-1.4 4.1-3.3.5-1.2 1.1-3.5 1.1-5.6C20 6.1 16.6 3 12 3zm-2.3 8.8c-.7 0-1.2-.6-1.2-1.4s.5-1.4 1.2-1.4 1.2.6 1.2 1.4-.5 1.4-1.2 1.4zm4.3 0c-.7 0-1.2-.6-1.2-1.4s.5-1.4 1.2-1.4 1.2.6 1.2 1.4-.5 1.4-1.2 1.4z"
          />
        </svg>
      </span>
    );
  }

  if (id === "solflare") {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-[#fc822b]/18">
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          <path
            fill="#f97316"
            d="M12 2.5 16.5 8 12 11.4 7.5 8 12 2.5Zm0 19L7.5 16l4.5-3.4L16.5 16 12 21.5Zm-8-9.5L8.2 9l2.4 3-2.4 3L4 12Zm16 0-4.2 3-2.4-3 2.4-3L20 12Z"
          />
        </svg>
      </span>
    );
  }

  if (id === "backpack") {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-[#e33e3f]/16">
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          <path
            fill="#e33e3f"
            d="M9 4.5A3 3 0 0 1 12 2a3 3 0 0 1 3 2.5h1.5A3.5 3.5 0 0 1 20 8v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3.5 3.5 0 0 1 3.5-3.5H9Zm1.5 0h3A1.5 1.5 0 0 0 12 3.2a1.5 1.5 0 0 0-1.5 1.3ZM8.5 11a2 2 0 1 0 0 4h7a2 2 0 1 0 0-4h-7Z"
          />
        </svg>
      </span>
    );
  }

  if (id === "okx") {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-ink/10">
        <svg viewBox="0 0 24 24" className="size-4 fill-text" aria-hidden="true">
          <rect x="4" y="4" width="5" height="5" rx="1" />
          <rect x="15" y="4" width="5" height="5" rx="1" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
          <rect x="4" y="15" width="5" height="5" rx="1" />
          <rect x="15" y="15" width="5" height="5" rx="1" />
        </svg>
      </span>
    );
  }

  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-forest-tint text-forest-ink">
      <Wallet className="size-4" aria-hidden="true" />
    </span>
  );
}

export function WalletConnectModal() {
  const wallet = useSolanaWallet();
  const { analyzeLiveWallet, loading } = useTradsFin();
  const prefersReduced = useReducedMotion();

  const [manualAddress, setManualAddress] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!wallet.modalOpen) return;
    setPasteError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") wallet.closeWalletModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wallet]);

  const handleSelectWallet = async (providerId: WalletProviderId) => {
    setPasteError(null);
    const pubkey = await wallet.connectReadOnly(providerId);
    if (pubkey) {
      wallet.closeWalletModal();
      void analyzeLiveWallet(pubkey, true);
    }
  };

  const handleCopyAddress = async () => {
    if (!wallet.publicKey) return;
    try {
      await navigator.clipboard.writeText(wallet.publicKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleScanAddress = async (address: string) => {
    const trimmed = address.trim();
    if (!isValidSolanaAddress(trimmed)) {
      setPasteError("Enter a valid Solana Base58 public address (32 bytes).");
      return;
    }
    setPasteError(null);
    wallet.closeWalletModal();
    await analyzeLiveWallet(trimmed, true);
  };

  const otherInstalledWallets = wallet.availableWallets.filter(
    (w) => w.installed && w.id !== wallet.walletId
  );

  return (
    <AnimatePresence>
      {wallet.modalOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Solana wallet connection"
          onClick={wallet.closeWalletModal}
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReduced ? undefined : { opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-5"
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={
              prefersReduced ? false : { opacity: 0, scale: 0.96, y: 10 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }
            }
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            className="thin-scrollbar max-h-[90vh] w-full max-w-md overflow-y-auto rounded-[28px] border border-line-soft bg-surface p-5 shadow-2xl sm:p-6"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="title-chunky text-[24px] text-text">
                  {wallet.connected ? "Connected Wallet" : "Connect Wallet"}
                </h2>
                <p className="mt-1 text-[12px] text-muted">
                  Read-only public key lookup — never requests a signature on
                  connect.
                </p>
              </div>
              <button
                type="button"
                onClick={wallet.closeWalletModal}
                aria-label="Close wallet dialog"
                className="jelly-orb grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
              >
                <X className="size-4" />
              </button>
            </div>

            {(wallet.error || pasteError) && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-[18px] px-3.5 py-2.5 text-[12px]"
                style={{
                  backgroundColor: "var(--grade-d-bg)",
                  color: "var(--grade-d-ink)",
                }}
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{pasteError || wallet.error}</span>
              </div>
            )}

            {wallet.connected && wallet.publicKey ? (
              <div className="mt-5 space-y-4">
                <div className="jelly-emerald grain rounded-[22px] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-[12px] font-semibold text-white/90">
                      <span className="live-pulse size-2 rounded-full bg-emerald-300" />
                      {wallet.walletName || "Solana Wallet"}
                    </span>
                    <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white">
                      Read-only
                    </span>
                  </div>

                  <p className="mt-2 font-mono text-[20px] font-bold text-white">
                    {shortenAddress(wallet.publicKey, 6)}
                  </p>
                  <p className="mt-1 break-all font-mono text-[11px] text-white/75">
                    {wallet.publicKey}
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyAddress()}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white/16 px-3.5 text-[12px] font-semibold text-white transition hover:bg-white/24"
                    >
                      {copied ? (
                        <Check className="size-3.5" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                      {copied ? "Copied" : "Copy Address"}
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleScanAddress(wallet.publicKey!)}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 text-[12px] font-semibold text-black shadow-sm transition hover:opacity-95 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`size-3.5 ${loading ? "animate-spin" : ""}`}
                      />
                      Scan My Wallet
                    </button>

                    <button
                      type="button"
                      onClick={() => void wallet.disconnect()}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-black/25 px-3.5 text-[12px] font-semibold text-white/90 transition hover:bg-black/40"
                    >
                      <LogOut className="size-3.5" />
                      Disconnect
                    </button>
                  </div>
                </div>

                {otherInstalledWallets.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      Switch Wallet
                    </p>
                    <div className="grid gap-2">
                      {otherInstalledWallets.map((w) => {
                        const busy =
                          wallet.connecting && wallet.connectingWalletId === w.id;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            disabled={wallet.connecting}
                            onClick={() => void handleSelectWallet(w.id)}
                            className="jelly-surface jelly-surface-interactive flex w-full cursor-pointer items-center justify-between rounded-[18px] bg-fill px-3.5 py-2.5 text-left transition disabled:opacity-60"
                          >
                            <span className="flex items-center gap-3">
                              <WalletBrandIcon id={w.id} />
                              <span className="text-[13px] font-semibold text-text">
                                {w.label}
                              </span>
                            </span>
                            {busy ? (
                              <Loader2 className="size-4 animate-spin text-forest-glow" />
                            ) : (
                              <span className="rounded-full bg-forest-tint px-2.5 py-0.5 text-[11px] font-semibold text-forest-ink">
                                Switch
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="space-y-2">
                  {wallet.availableWallets.map((w) => {
                    const busy =
                      wallet.connecting && wallet.connectingWalletId === w.id;

                    if (w.installed) {
                      return (
                        <button
                          key={w.id}
                          type="button"
                          disabled={wallet.connecting}
                          onClick={() => void handleSelectWallet(w.id)}
                          className="jelly-surface jelly-surface-interactive flex w-full cursor-pointer items-center justify-between rounded-[18px] bg-fill px-3.5 py-2.5 text-left transition disabled:opacity-60"
                        >
                          <span className="flex items-center gap-3">
                            <WalletBrandIcon id={w.id} />
                            <span>
                              <span className="block text-[14px] font-semibold text-text">
                                {w.label}
                              </span>
                              <span className="block text-[11px] text-muted">
                                Browser extension ready
                              </span>
                            </span>
                          </span>
                          {busy ? (
                            <Loader2 className="size-4 animate-spin text-forest-glow" />
                          ) : (
                            <span className="rounded-full bg-forest-tint px-2.5 py-1 text-[11px] font-semibold text-forest-ink">
                              Detected
                            </span>
                          )}
                        </button>
                      );
                    }

                    return (
                      <div
                        key={w.id}
                        className="flex items-center justify-between rounded-[18px] border border-line-soft bg-fill/60 px-3.5 py-2.5"
                      >
                        <span className="flex items-center gap-3 opacity-75">
                          <WalletBrandIcon id={w.id} />
                          <span>
                            <span className="block text-[14px] font-semibold text-text">
                              {w.label}
                            </span>
                            <span className="block text-[11px] text-muted">
                              Not detected
                            </span>
                          </span>
                        </span>
                        <a
                          href={w.installUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1 text-[11px] font-semibold text-muted transition hover:text-text"
                        >
                          Install
                          <ExternalLink className="size-3" />
                        </a>
                      </div>
                    );
                  })}
                </div>

                {/* Paste Public Address Fallback */}
                <div className="space-y-2.5 border-t border-line-soft pt-4">
                  <p className="text-[12px] font-semibold text-text">
                    Or inspect any public Solana address
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleScanAddress(manualAddress);
                    }}
                    className="flex gap-2"
                  >
                    <label className="material flex h-10 flex-1 items-center gap-2 rounded-full px-3.5 text-muted focus-within:ring-2 focus-within:ring-forest/40">
                      <Search className="size-3.5 shrink-0" aria-hidden="true" />
                      <input
                        type="text"
                        value={manualAddress}
                        onChange={(e) => {
                          setManualAddress(e.target.value);
                          if (pasteError) setPasteError(null);
                        }}
                        placeholder="Paste Base58 address..."
                        aria-label="Paste public Solana wallet address"
                        className="w-full bg-transparent font-mono text-[12px] text-text outline-none placeholder:text-muted"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={loading || !manualAddress.trim()}
                      className="btn-ink h-10 shrink-0 px-4 text-[12px]"
                    >
                      Scan
                    </button>
                  </form>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleScanAddress(DEMO_MAINNET_WALLET)}
                    className="jelly-surface jelly-surface-interactive flex w-full cursor-pointer items-center justify-between rounded-[16px] bg-fill px-3.5 py-2 text-left text-[12px]"
                  >
                    <span className="font-semibold text-text">
                      Scan Mainnet Demo Wallet
                    </span>
                    <span className="font-mono text-[11px] text-forest-ink">
                      {shortenAddress(DEMO_MAINNET_WALLET, 5)}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4 flex items-center gap-2 border-t border-line-soft pt-3 text-[11px] text-muted">
              <ShieldCheck
                className="size-3.5 shrink-0 text-forest-ink"
                aria-hidden="true"
              />
              <span>
                TradsFin never requests private keys, seed phrases, or blind
                signatures.
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
