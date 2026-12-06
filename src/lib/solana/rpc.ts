import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { SOL_MINT } from "@/core/config";
import {
  classifyTokenAccount,
  isValidSolanaAddress,
  rawAmountToDecimalString,
  TOKEN_2022_PROGRAM_ID_STR,
  TOKEN_PROGRAM_ID_STR,
} from "@/core/solana-parser";
import type { HoldingInput } from "@/core/types";
import { sharedCache, TTL_MS } from "../coingecko/cache";

const TOKEN_PROGRAM_PUBKEY = new PublicKey(TOKEN_PROGRAM_ID_STR);
const TOKEN_2022_PROGRAM_PUBKEY = new PublicKey(TOKEN_2022_PROGRAM_ID_STR);

export interface WalletReadResult {
  walletAddress: string;
  holdings: HoldingInput[];
  nftCount: number;
  rpcEndpointLabel: string;
}

function getRpcUrl(): string {
  return (
    process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com"
  );
}

interface ParsedAccountData {
  programId: PublicKey;
  parsedInfo: {
    mint: string;
    tokenAmount?: {
      amount: string;
      decimals: number;
    };
    extensions?: Array<{
      extension?: string;
      state?: {
        newerTransferFee?: { transferFeeBasisPoints?: number };
        olderTransferFee?: { transferFeeBasisPoints?: number };
      };
    }>;
  };
}

/**
 * Reads native SOL + SPL Token + Token-2022 balances for a public Solana address.
 * Never requests or accepts private keys. Uses BigInt decimals for precision.
 */
export async function fetchSolanaWalletHoldings(
  walletAddress: string
): Promise<WalletReadResult> {
  const trimmed = walletAddress.trim();
  if (!isValidSolanaAddress(trimmed)) {
    throw new Error("Invalid Solana Base58 wallet address.");
  }

  const cacheKey = `sol:wallet:${trimmed}`;
  const cached = sharedCache.get<WalletReadResult>(cacheKey);
  if (cached) return cached;

  const rpcUrl = getRpcUrl();
  const connection = new Connection(rpcUrl, "confirmed");
  const ownerPubkey = new PublicKey(trimmed);

  let lamports = 0n;
  let splAccounts: ParsedAccountData[] = [];
  let token2022Accounts: ParsedAccountData[] = [];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const [solBal, splRes, t22Res] = await Promise.all([
        connection.getBalance(ownerPubkey),
        connection.getParsedTokenAccountsByOwner(ownerPubkey, {
          programId: TOKEN_PROGRAM_PUBKEY,
        }),
        connection.getParsedTokenAccountsByOwner(ownerPubkey, {
          programId: TOKEN_2022_PROGRAM_PUBKEY,
        }),
      ]);
      lamports = solBal;
      splAccounts = splRes.value.map((v) => ({
        programId: TOKEN_PROGRAM_PUBKEY,
        parsedInfo: (v.account.data as { parsed?: { info?: ParsedAccountData["parsedInfo"] } })
          .parsed?.info ?? { mint: "" },
      }));
      token2022Accounts = t22Res.value.map((v) => ({
        programId: TOKEN_2022_PROGRAM_PUBKEY,
        parsedInfo: (v.account.data as { parsed?: { info?: ParsedAccountData["parsedInfo"] } })
          .parsed?.info ?? { mint: "" },
      }));
      break;
    } catch (err) {
      if (attempt === 1) {
        throw new Error(
          err instanceof Error
            ? `Solana RPC error: ${err.message}`
            : "Solana RPC request failed."
        );
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  const holdingsMap = new Map<string, HoldingInput>();
  let nftCount = 0;

  if (lamports > 0n) {
    const solFormatted = rawAmountToDecimalString(lamports, 9);
    holdingsMap.set(SOL_MINT, {
      mint: SOL_MINT,
      symbolHint: "SOL",
      nameHint: "Solana",
      amount: Number(lamports) / LAMPORTS_PER_SOL,
      amountFormatted: solFormatted,
      isToken2022: false,
      isNft: false,
    });
  }

  for (const acc of [...splAccounts, ...token2022Accounts]) {
    const info = acc.parsedInfo;
    if (!info.mint || !info.tokenAmount) continue;
    const raw = info.tokenAmount.amount;
    if (!raw || raw === "0") continue;

    const classified = classifyTokenAccount({
      programId: acc.programId.toBase58(),
      mint: info.mint,
      rawAmount: raw,
      decimals: info.tokenAmount.decimals,
      extensions: info.extensions,
    });

    if (classified.isNft) {
      nftCount += 1;
      continue;
    }

    if (classified.amount <= 0) continue;

    const existing = holdingsMap.get(classified.mint);
    if (existing) {
      const mergedAmount = existing.amount + classified.amount;
      holdingsMap.set(classified.mint, {
        ...existing,
        amount: mergedAmount,
        amountFormatted: mergedAmount.toString(),
        isToken2022: existing.isToken2022 || classified.isToken2022,
        hasTransferFeeExtension:
          existing.hasTransferFeeExtension || classified.hasTransferFeeExtension,
        transferFeeBps: existing.transferFeeBps ?? classified.transferFeeBps,
      });
    } else {
      holdingsMap.set(classified.mint, {
        mint: classified.mint,
        amount: classified.amount,
        amountFormatted: classified.amountFormatted,
        isToken2022: classified.isToken2022,
        hasTransferFeeExtension: classified.hasTransferFeeExtension,
        transferFeeBps: classified.transferFeeBps,
        isNft: false,
      });
    }
  }

  const result: WalletReadResult = {
    walletAddress: trimmed,
    holdings: Array.from(holdingsMap.values()),
    nftCount,
    rpcEndpointLabel: new URL(rpcUrl).hostname,
  };

  sharedCache.set(cacheKey, result, TTL_MS.SOLANA_BALANCE);
  return result;
}
