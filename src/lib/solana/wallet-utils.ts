import bs58 from "bs58";
import { isValidSolanaAddress } from "@/core/solana-parser";

export type WalletProviderId =
  | "phantom"
  | "solflare"
  | "backpack"
  | "okx"
  | "injected";

export interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  isOkxWallet?: boolean;
  isConnected?: boolean;
  publicKey?: unknown;
  accounts?: unknown;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<unknown>;
  disconnect?: () => Promise<void> | void;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  off?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (
    event: string,
    listener: (...args: unknown[]) => void
  ) => void;
  signAndSendTransaction?: (
    transaction: unknown,
    options?: unknown
  ) => Promise<unknown>;
  signTransaction?: (transaction: unknown) => Promise<unknown>;
}

export interface DetectedWallet {
  id: WalletProviderId;
  label: string;
  installed: boolean;
  installUrl: string;
  provider?: InjectedSolanaProvider;
}

const MAX_EXTRACT_DEPTH = 3;

function encodeBytesAsSolanaAddress(bytes: Uint8Array): string | null {
  if (bytes.length !== 32) return null;
  try {
    const encoded = bs58.encode(bytes);
    return isValidSolanaAddress(encoded) ? encoded : null;
  } catch {
    return null;
  }
}

/**
 * Safely extracts a canonical Base58 Solana public key from heterogeneous
 * wallet provider responses (PublicKey objects, strings, Uint8Arrays, or Wallet Standard accounts).
 * Never throws on undefined/boolean/malformed inputs.
 */
export function extractPublicKeyBase58(
  candidate: unknown,
  depth = 0
): string | null {
  if (depth > MAX_EXTRACT_DEPTH || candidate === null || candidate === undefined) {
    return null;
  }

  if (
    typeof candidate === "boolean" ||
    typeof candidate === "number" ||
    typeof candidate === "bigint" ||
    typeof candidate === "symbol" ||
    typeof candidate === "function"
  ) {
    return null;
  }

  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    return isValidSolanaAddress(trimmed) ? trimmed : null;
  }

  if (candidate instanceof Uint8Array) {
    return encodeBytesAsSolanaAddress(candidate);
  }

  if (Array.isArray(candidate)) {
    if (
      candidate.length === 32 &&
      candidate.every(
        (n) =>
          typeof n === "number" &&
          Number.isInteger(n) &&
          n >= 0 &&
          n <= 255
      )
    ) {
      return encodeBytesAsSolanaAddress(Uint8Array.from(candidate));
    }
    for (const item of candidate) {
      const found = extractPublicKeyBase58(item, depth + 1);
      if (found) return found;
    }
    return null;
  }

  if (typeof candidate === "object") {
    const obj = candidate as Record<string, unknown>;

    if (typeof obj.toBase58 === "function") {
      try {
        const res = (obj.toBase58 as () => unknown)();
        if (typeof res === "string") {
          const trimmed = res.trim();
          if (isValidSolanaAddress(trimmed)) return trimmed;
        }
      } catch {
        // continue checking other fields
      }
    }

    if (typeof obj.toBytes === "function") {
      try {
        const bytes = (obj.toBytes as () => unknown)();
        if (bytes instanceof Uint8Array) {
          const encoded = encodeBytesAsSolanaAddress(bytes);
          if (encoded) return encoded;
        }
      } catch {
        // continue checking other fields
      }
    }

    if ("publicKey" in obj && obj.publicKey !== undefined) {
      const nested = extractPublicKeyBase58(obj.publicKey, depth + 1);
      if (nested) return nested;
    }

    if ("address" in obj && obj.address !== undefined) {
      const nested = extractPublicKeyBase58(obj.address, depth + 1);
      if (nested) return nested;
    }

    if ("accounts" in obj && obj.accounts !== undefined) {
      const nested = extractPublicKeyBase58(obj.accounts, depth + 1);
      if (nested) return nested;
    }

    if (typeof obj.toString === "function") {
      try {
        const str = String((obj.toString as () => unknown)());
        if (str !== "[object Object]") {
          const trimmed = str.trim();
          if (isValidSolanaAddress(trimmed)) return trimmed;
        }
      } catch {
        // ignore custom toString failures
      }
    }
  }

  return null;
}

/**
 * Resolves a Base58 public key after calling `provider.connect()`.
 * Handles providers like Solflare/Backpack that resolve to `true` or `void` and
 * populate `provider.publicKey` or fire a `connect` event asynchronously.
 */
export async function resolveConnectedPublicKey(
  connectResult: unknown,
  provider: InjectedSolanaProvider,
  timeoutMs = 1200
): Promise<string> {
  if (connectResult === false) {
    throw new Error("Wallet connection was rejected.");
  }

  const readNow = (): string | null =>
    extractPublicKeyBase58(connectResult) ??
    extractPublicKeyBase58(provider.publicKey) ??
    extractPublicKeyBase58(provider.accounts);

  const immediate = readNow();
  if (immediate) return immediate;

  const asyncResolved = await new Promise<string | null>((resolve) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (deadlineTimer) {
        clearTimeout(deadlineTimer);
        deadlineTimer = null;
      }
      try {
        provider.off?.("connect", onConnect);
      } catch {
        // ignore listener cleanup errors
      }
      try {
        provider.removeListener?.("connect", onConnect);
      } catch {
        // ignore listener cleanup errors
      }
    };

    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const onConnect = (arg?: unknown) => {
      const found =
        extractPublicKeyBase58(arg) ??
        extractPublicKeyBase58(provider.publicKey) ??
        extractPublicKeyBase58(provider.accounts);
      if (found) finish(found);
    };

    try {
      provider.on?.("connect", onConnect);
    } catch {
      // ignore providers without standard event emitter
    }

    pollTimer = setInterval(() => {
      const found =
        extractPublicKeyBase58(provider.publicKey) ??
        extractPublicKeyBase58(provider.accounts);
      if (found) finish(found);
    }, 50);

    deadlineTimer = setTimeout(() => {
      const lastCheck =
        extractPublicKeyBase58(provider.publicKey) ??
        extractPublicKeyBase58(provider.accounts);
      finish(lastCheck);
    }, Math.max(0, timeoutMs));
  });

  if (asyncResolved) return asyncResolved;

  throw new Error(
    "Wallet connected without exposing a Solana public key. Unlock your wallet on Solana and try again, or paste your Base58 address directly."
  );
}

/**
 * Safely extracts a transaction signature string from provider `signAndSendTransaction` responses.
 */
export function extractTransactionSignature(result: unknown): string | null {
  if (!result) return null;

  if (typeof result === "string") {
    const trimmed = result.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (typeof result === "object") {
    const obj = result as Record<string, unknown>;
    if (typeof obj.signature === "string") {
      const trimmed = obj.signature.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    if (obj.signature instanceof Uint8Array && obj.signature.length > 0) {
      try {
        return bs58.encode(obj.signature);
      } catch {
        return null;
      }
    }
    if (typeof obj.txid === "string") {
      const trimmed = obj.txid.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  }

  return null;
}

function safeRead<T>(getter: () => T): T | undefined {
  try {
    return getter();
  } catch {
    return undefined;
  }
}

function isProviderLike(value: unknown): value is InjectedSolanaProvider {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as InjectedSolanaProvider).connect === "function"
  );
}

/**
 * Detects installed browser Solana wallet extensions safely without throwing on getter traps.
 */
export function detectInstalledWallets(
  win: Record<string, unknown> | undefined
): DetectedWallet[] {
  const solanaRaw = win ? safeRead(() => win.solana) : undefined;
  const solanaProvider = isProviderLike(solanaRaw) ? solanaRaw : undefined;

  const phantomCandidate = win
    ? safeRead(() => (win.phantom as { solana?: unknown } | undefined)?.solana) ??
      (solanaProvider?.isPhantom ? solanaProvider : undefined)
    : undefined;
  const phantomProvider = isProviderLike(phantomCandidate)
    ? phantomCandidate
    : undefined;

  const solflareCandidate = win
    ? safeRead(() => {
        const raw = win.solflare;
        if (!raw || typeof raw !== "object") return undefined;
        if (isProviderLike(raw)) return raw;
        const nested = (raw as Record<string, unknown>).solana;
        return isProviderLike(nested) ? nested : undefined;
      }) ?? (solanaProvider?.isSolflare ? solanaProvider : undefined)
    : undefined;
  const solflareProvider = isProviderLike(solflareCandidate)
    ? solflareCandidate
    : undefined;

  const backpackCandidate = win
    ? safeRead(() => {
        const raw = win.backpack;
        if (!raw || typeof raw !== "object") return undefined;
        const nested = (raw as Record<string, unknown>).solana;
        if (isProviderLike(nested)) return nested;
        return isProviderLike(raw) ? raw : undefined;
      }) ?? (solanaProvider?.isBackpack ? solanaProvider : undefined)
    : undefined;
  const backpackProvider = isProviderLike(backpackCandidate)
    ? backpackCandidate
    : undefined;

  const okxCandidate = win
    ? safeRead(() => {
        const raw = win.okxwallet;
        if (!raw || typeof raw !== "object") return undefined;
        const nested = (raw as Record<string, unknown>).solana;
        if (isProviderLike(nested)) return nested;
        return isProviderLike(raw) ? raw : undefined;
      }) ?? (solanaProvider?.isOkxWallet ? solanaProvider : undefined)
    : undefined;
  const okxProvider = isProviderLike(okxCandidate) ? okxCandidate : undefined;

  const wallets: DetectedWallet[] = [
    {
      id: "phantom",
      label: "Phantom",
      installed: Boolean(phantomProvider),
      installUrl: "https://phantom.app/",
      provider: phantomProvider,
    },
    {
      id: "solflare",
      label: "Solflare",
      installed: Boolean(solflareProvider),
      installUrl: "https://solflare.com/",
      provider: solflareProvider,
    },
    {
      id: "backpack",
      label: "Backpack",
      installed: Boolean(backpackProvider),
      installUrl: "https://backpack.app/",
      provider: backpackProvider,
    },
    {
      id: "okx",
      label: "OKX Wallet",
      installed: Boolean(okxProvider),
      installUrl: "https://www.okx.com/web3",
      provider: okxProvider,
    },
  ];

  const isAlreadyMatched =
    !solanaProvider ||
    solanaProvider === phantomProvider ||
    solanaProvider === solflareProvider ||
    solanaProvider === backpackProvider ||
    solanaProvider === okxProvider ||
    Boolean(
      solanaProvider.isPhantom ||
        solanaProvider.isSolflare ||
        solanaProvider.isBackpack ||
        solanaProvider.isOkxWallet
    );

  if (solanaProvider && !isAlreadyMatched) {
    wallets.push({
      id: "injected",
      label: "Solana Wallet",
      installed: true,
      installUrl: "https://solana.com/ecosystem/explore?categories=wallet",
      provider: solanaProvider,
    });
  }

  return wallets;
}
