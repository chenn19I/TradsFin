"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { SOLANA_MEMO_PROGRAM_ID } from "@/core/config";
import { isValidSolanaAddress } from "@/core/solana-parser";
import {
  detectInstalledWallets,
  extractPublicKeyBase58,
  extractTransactionSignature,
  resolveConnectedPublicKey,
  type DetectedWallet,
  type InjectedSolanaProvider,
  type WalletProviderId,
} from "./wallet-utils";

export type { WalletProviderId };

export interface AvailableWalletOption {
  id: WalletProviderId;
  label: string;
  installed: boolean;
  installUrl: string;
}

interface WalletContextValue {
  connected: boolean;
  connecting: boolean;
  connectingWalletId: WalletProviderId | null;
  publicKey: string | null;
  walletId: WalletProviderId | null;
  walletName: string | null;
  availableWallets: AvailableWalletOption[];
  error: string | null;
  modalOpen: boolean;
  openWalletModal: () => void;
  closeWalletModal: () => void;
  clearError: () => void;
  connectReadOnly: (providerId?: WalletProviderId) => Promise<string | null>;
  disconnect: () => Promise<void>;
  sendMemoAttestation: (
    memoText: string,
    signerOverride?: string
  ) => Promise<{
    signature: string;
    explorerUrl: string;
  }>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function getWindowRecord(): Record<string, unknown> | undefined {
  return typeof window === "undefined"
    ? undefined
    : (window as unknown as Record<string, unknown>);
}

function toAvailableOptions(
  detected: DetectedWallet[]
): AvailableWalletOption[] {
  return detected.map(({ id, label, installed, installUrl }) => ({
    id,
    label,
    installed,
    installUrl,
  }));
}

export function SolanaWalletProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [walletId, setWalletId] = useState<WalletProviderId | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectingWalletId, setConnectingWalletId] =
    useState<WalletProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [availableWallets, setAvailableWallets] = useState<
    AvailableWalletOption[]
  >(() => toAvailableOptions(detectInstalledWallets(undefined)));

  const activeProviderRef = useRef<{
    id: WalletProviderId;
    label: string;
    provider: InjectedSolanaProvider;
  } | null>(null);
  const publicKeyRef = useRef<string | null>(null);
  const detachListenersRef = useRef<(() => void) | null>(null);

  const clearConnectionState = useCallback(() => {
    detachListenersRef.current?.();
    detachListenersRef.current = null;
    activeProviderRef.current = null;
    publicKeyRef.current = null;
    setPublicKey(null);
    setWalletId(null);
    setWalletName(null);
  }, []);

  const refreshDetectedWallets = useCallback(() => {
    const detected = detectInstalledWallets(getWindowRecord());
    setAvailableWallets(toAvailableOptions(detected));
    return detected;
  }, []);

  useEffect(() => {
    refreshDetectedWallets();
    const timerFast = setTimeout(refreshDetectedWallets, 400);
    const timerSlow = setTimeout(refreshDetectedWallets, 1200);

    const onReady = () => refreshDetectedWallets();
    window.addEventListener("solana#initialized", onReady);
    window.addEventListener("wallet-standard:app-ready", onReady);

    return () => {
      clearTimeout(timerFast);
      clearTimeout(timerSlow);
      window.removeEventListener("solana#initialized", onReady);
      window.removeEventListener("wallet-standard:app-ready", onReady);
      detachListenersRef.current?.();
      detachListenersRef.current = null;
    };
  }, [refreshDetectedWallets]);

  const openWalletModal = useCallback(() => {
    refreshDetectedWallets();
    setError(null);
    setModalOpen(true);
  }, [refreshDetectedWallets]);

  const closeWalletModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const attachProviderListeners = useCallback(
    (provider: InjectedSolanaProvider) => {
      detachListenersRef.current?.();

      const onAccountChanged = (nextKey: unknown) => {
        const nextAddr =
          extractPublicKeyBase58(nextKey) ??
          extractPublicKeyBase58(provider.publicKey) ??
          extractPublicKeyBase58(provider.accounts);
        if (nextAddr) {
          publicKeyRef.current = nextAddr;
          setPublicKey(nextAddr);
        } else {
          clearConnectionState();
        }
      };

      const onDisconnect = () => {
        clearConnectionState();
      };

      try {
        provider.on?.("accountChanged", onAccountChanged);
        provider.on?.("disconnect", onDisconnect);
      } catch {
        // ignore providers without event emitters
      }

      detachListenersRef.current = () => {
        try {
          provider.off?.("accountChanged", onAccountChanged);
          provider.off?.("disconnect", onDisconnect);
          provider.removeListener?.("accountChanged", onAccountChanged);
          provider.removeListener?.("disconnect", onDisconnect);
        } catch {
          // ignore listener cleanup errors
        }
      };
    },
    [clearConnectionState]
  );

  const connectReadOnly = useCallback(
    async (providerId?: WalletProviderId) => {
      setError(null);
      const detected = refreshDetectedWallets();
      const target = providerId
        ? detected.find((w) => w.id === providerId && w.installed && w.provider)
        : detected.find((w) => w.installed && w.provider);

      if (!target || !target.provider) {
        if (providerId) {
          const requestedLabel =
            detected.find((w) => w.id === providerId)?.label ?? providerId;
          setError(
            `${requestedLabel} wallet extension was not detected. Install ${requestedLabel} or paste any public Base58 wallet address directly.`
          );
        } else {
          setError(
            "No Solana browser wallet detected (Phantom, Solflare, Backpack, or OKX). You can paste any public Base58 wallet address directly in the top bar without connecting a wallet."
          );
        }
        return null;
      }

      setConnecting(true);
      setConnectingWalletId(target.id);
      try {
        // Read-only publicKey retrieval — never asks for a signature on connect
        const res = await target.provider.connect();
        const addr = await resolveConnectedPublicKey(res, target.provider);

        activeProviderRef.current = {
          id: target.id,
          label: target.label,
          provider: target.provider,
        };
        publicKeyRef.current = addr;
        attachProviderListeners(target.provider);

        setPublicKey(addr);
        setWalletId(target.id);
        setWalletName(target.label);
        return addr;
      } catch (err) {
        const message =
          err instanceof Error && err.message.trim().length > 0
            ? err.message
            : "Wallet connection cancelled.";
        setError(message);
        return null;
      } finally {
        setConnecting(false);
        setConnectingWalletId(null);
      }
    },
    [attachProviderListeners, refreshDetectedWallets]
  );

  const disconnect = useCallback(async () => {
    const activeProvider = activeProviderRef.current?.provider;
    try {
      await activeProvider?.disconnect?.();
    } catch {
      // ignore disconnect errors
    }
    clearConnectionState();
    setError(null);
  }, [clearConnectionState]);

  const sendMemoAttestation = useCallback(
    async (memoText: string, signerOverride?: string) => {
      const activeSigner =
        (signerOverride ?? publicKeyRef.current ?? publicKey)?.trim() || "";
      const detected = detectInstalledWallets(getWindowRecord());
      const activeEntry =
        activeProviderRef.current ??
        detected.find((w) => w.installed && w.provider) ??
        null;

      if (
        !activeEntry?.provider ||
        !activeSigner ||
        !isValidSolanaAddress(activeSigner)
      ) {
        throw new Error(
          "Connect a Solana wallet first to sign the Memo attestation."
        );
      }

      const rpcUrl =
        process.env.NEXT_PUBLIC_SOLANA_RPC_PUBLIC ||
        "https://api.mainnet-beta.solana.com";
      const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "mainnet-beta";
      const connection = new Connection(rpcUrl, "confirmed");
      const signer = new PublicKey(activeSigner);

      const memoIx = new TransactionInstruction({
        keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
        programId: new PublicKey(SOLANA_MEMO_PROGRAM_ID),
        data: new TextEncoder().encode(memoText),
      });

      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({
        recentBlockhash: blockhash,
        feePayer: signer,
      }).add(memoIx);

      let signature: string;
      if (activeEntry.provider.signAndSendTransaction) {
        const res = await activeEntry.provider.signAndSendTransaction(tx);
        const extracted = extractTransactionSignature(res);
        if (!extracted) {
          throw new Error("Wallet returned an empty transaction signature.");
        }
        signature = extracted;
      } else if (activeEntry.provider.signTransaction) {
        const signed = await activeEntry.provider.signTransaction(tx);
        const serializedBytes =
          signed instanceof Uint8Array
            ? signed
            : await (
                signed as { serialize: () => Uint8Array | Promise<Uint8Array> }
              ).serialize();
        signature = await connection.sendRawTransaction(serializedBytes);
      } else {
        throw new Error(
          "Connected wallet does not support transaction signing."
        );
      }

      const clusterQuery = cluster === "devnet" ? "?cluster=devnet" : "";
      return {
        signature,
        explorerUrl: `https://solscan.io/tx/${signature}${clusterQuery}`,
      };
    },
    [publicKey]
  );

  return (
    <WalletContext.Provider
      value={{
        connected: Boolean(publicKey),
        connecting,
        connectingWalletId,
        publicKey,
        walletId,
        walletName,
        availableWallets,
        error,
        modalOpen,
        openWalletModal,
        closeWalletModal,
        clearError,
        connectReadOnly,
        disconnect,
        sendMemoAttestation,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useSolanaWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useSolanaWallet must be used inside SolanaWalletProvider");
  }
  return ctx;
}
