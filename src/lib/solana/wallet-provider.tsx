"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { SOLANA_MEMO_PROGRAM_ID } from "@/core/config";

export type WalletProviderId = "phantom" | "solflare" | "backpack";

interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  publicKey?: { toBase58(): string; toString(): string } | null;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{
    publicKey: { toBase58(): string; toString(): string };
  }>;
  disconnect: () => Promise<void>;
  signAndSendTransaction?: (
    transaction: Transaction
  ) => Promise<{ signature: string }>;
  signTransaction?: (transaction: Transaction) => Promise<Transaction>;
}

declare global {
  interface Window {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider } | InjectedSolanaProvider;
    solana?: InjectedSolanaProvider;
  }
}

interface WalletContextValue {
  connected: boolean;
  connecting: boolean;
  publicKey: string | null;
  walletName: string | null;
  availableWallets: Array<{ id: WalletProviderId; label: string; installed: boolean }>;
  error: string | null;
  connectReadOnly: (providerId?: WalletProviderId) => Promise<string | null>;
  disconnect: () => Promise<void>;
  sendMemoAttestation: (memoText: string) => Promise<{
    signature: string;
    explorerUrl: string;
  }>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function resolveInjectedProvider(
  preferred?: WalletProviderId
): { provider: InjectedSolanaProvider; name: string } | null {
  if (typeof window === "undefined") return null;

  const phantom = window.phantom?.solana ?? (window.solana?.isPhantom ? window.solana : undefined);
  const solflare = window.solflare?.isSolflare ? window.solflare : undefined;
  const backpackRaw = window.backpack;
  const backpack =
    backpackRaw && "solana" in backpackRaw ? backpackRaw.solana : (backpackRaw as InjectedSolanaProvider | undefined);

  if (preferred === "phantom" && phantom) return { provider: phantom, name: "Phantom" };
  if (preferred === "solflare" && solflare) return { provider: solflare, name: "Solflare" };
  if (preferred === "backpack" && backpack) return { provider: backpack, name: "Backpack" };

  if (phantom) return { provider: phantom, name: "Phantom" };
  if (solflare) return { provider: solflare, name: "Solflare" };
  if (backpack) return { provider: backpack, name: "Backpack" };
  if (window.solana) return { provider: window.solana, name: "Solana Wallet" };
  return null;
}

export function SolanaWalletProvider({ children }: { children: React.ReactNode }) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availableWallets, setAvailableWallets] = useState<
    Array<{ id: WalletProviderId; label: string; installed: boolean }>
  >([
    { id: "phantom", label: "Phantom", installed: false },
    { id: "solflare", label: "Solflare", installed: false },
    { id: "backpack", label: "Backpack", installed: false },
  ]);

  useEffect(() => {
    const checkInstalled = () => {
      setAvailableWallets([
        {
          id: "phantom",
          label: "Phantom",
          installed: Boolean(window.phantom?.solana || window.solana?.isPhantom),
        },
        {
          id: "solflare",
          label: "Solflare",
          installed: Boolean(window.solflare?.isSolflare),
        },
        {
          id: "backpack",
          label: "Backpack",
          installed: Boolean(window.backpack),
        },
      ]);
    };
    checkInstalled();
    const timer = setTimeout(checkInstalled, 600);
    return () => clearTimeout(timer);
  }, []);

  const connectReadOnly = useCallback(async (providerId?: WalletProviderId) => {
    setError(null);
    const resolved = resolveInjectedProvider(providerId);
    if (!resolved) {
      setError(
        "No Solana browser wallet detected (Phantom, Solflare, or Backpack). You can paste any public Base58 wallet address directly in the top bar without connecting a wallet."
      );
      return null;
    }

    setConnecting(true);
    try {
      // Read-only publicKey retrieval — never asks for a signature on connect
      const res = await resolved.provider.connect();
      const addr = res.publicKey.toBase58();
      setPublicKey(addr);
      setWalletName(resolved.name);
      return addr;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Wallet connection cancelled."
      );
      return null;
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    const resolved = resolveInjectedProvider();
    try {
      await resolved?.provider.disconnect();
    } catch {
      // ignore disconnect errors
    }
    setPublicKey(null);
    setWalletName(null);
    setError(null);
  }, []);

  const sendMemoAttestation = useCallback(
    async (memoText: string) => {
      const resolved = resolveInjectedProvider();
      if (!resolved || !publicKey) {
        throw new Error("Connect a Solana wallet first to sign the Memo attestation.");
      }

      const rpcUrl =
        process.env.NEXT_PUBLIC_SOLANA_RPC_PUBLIC ||
        "https://api.mainnet-beta.solana.com";
      const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "mainnet-beta";
      const connection = new Connection(rpcUrl, "confirmed");
      const signer = new PublicKey(publicKey);

      const memoIx = new TransactionInstruction({
        keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
        programId: new PublicKey(SOLANA_MEMO_PROGRAM_ID),
        data: Buffer.from(memoText, "utf-8"),
      });

      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({
        recentBlockhash: blockhash,
        feePayer: signer,
      }).add(memoIx);

      let signature: string;
      if (resolved.provider.signAndSendTransaction) {
        const res = await resolved.provider.signAndSendTransaction(tx);
        signature = res.signature;
      } else if (resolved.provider.signTransaction) {
        const signed = await resolved.provider.signTransaction(tx);
        const serializedBytes = await signed.serialize();
        signature = await connection.sendRawTransaction(serializedBytes);
      } else {
        throw new Error("Connected wallet does not support transaction signing.");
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
        publicKey,
        walletName,
        availableWallets,
        error,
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
