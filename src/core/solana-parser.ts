import bs58 from "bs58";

export const TOKEN_PROGRAM_ID_STR =
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID_STR =
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

/**
 * Validates that a string is a canonical 32-byte Solana Base58 public key / mint.
 */
export function isValidSolanaAddress(address: string): boolean {
  const trimmed = address.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  try {
    const decoded = bs58.decode(trimmed);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

/**
 * Converts an unsigned integer token amount string + decimals to an exact
 * decimal string using BigInt arithmetic (avoids floating-point drift on 10^9 / 10^18).
 */
export function rawAmountToDecimalString(
  rawAmount: string | bigint,
  decimals: number
): string {
  const raw = typeof rawAmount === "bigint" ? rawAmount : BigInt(rawAmount);
  if (raw <= 0n) return "0";
  if (decimals <= 0) return raw.toString();

  const divisor = 10n ** BigInt(decimals);
  const whole = raw / divisor;
  const remainder = raw % divisor;

  if (remainder === 0n) {
    return whole.toString();
  }

  const fracPadded = remainder.toString().padStart(decimals, "0");
  const fracTrimmed = fracPadded.replace(/0+$/, "");
  return `${whole.toString()}.${fracTrimmed}`;
}

/**
 * Safely parses a BigInt decimal string into a display/valuation number.
 */
export function decimalStringToNumber(decimalStr: string): number {
  const num = Number(decimalStr);
  return Number.isFinite(num) ? num : 0;
}

export interface ParsedTokenAccountClassification {
  mint: string;
  rawAmount: bigint;
  decimals: number;
  amountFormatted: string;
  amount: number;
  isToken2022: boolean;
  isNft: boolean;
  hasTransferFeeExtension: boolean;
  transferFeeBps: number | null;
}

export interface RawSplAccountLike {
  programId: string;
  mint: string;
  rawAmount: string;
  decimals: number;
  extensions?: Array<{
    extension?: string;
    state?: {
      newerTransferFee?: { transferFeeBasisPoints?: number };
      olderTransferFee?: { transferFeeBasisPoints?: number };
    };
  }>;
}

/**
 * Classifies SPL and Token-2022 accounts into fungible balances, NFTs (decimals=0, amount=1),
 * and Token-2022 transfer-fee flags without silent precision loss.
 */
export function classifyTokenAccount(
  account: RawSplAccountLike
): ParsedTokenAccountClassification {
  const rawAmount = BigInt(account.rawAmount || "0");
  const isToken2022 = account.programId === TOKEN_2022_PROGRAM_ID_STR;
  const isNft = account.decimals === 0 && rawAmount === 1n;
  const amountFormatted = rawAmountToDecimalString(rawAmount, account.decimals);
  const amount = decimalStringToNumber(amountFormatted);

  let hasTransferFeeExtension = false;
  let transferFeeBps: number | null = null;

  if (isToken2022 && Array.isArray(account.extensions)) {
    for (const ext of account.extensions) {
      if (ext.extension === "transferFeeConfig") {
        hasTransferFeeExtension = true;
        const bps =
          ext.state?.newerTransferFee?.transferFeeBasisPoints ??
          ext.state?.olderTransferFee?.transferFeeBasisPoints ??
          null;
        if (typeof bps === "number" && Number.isFinite(bps)) {
          transferFeeBps = bps;
        }
      }
    }
  }

  return {
    mint: account.mint,
    rawAmount,
    decimals: account.decimals,
    amountFormatted,
    amount,
    isToken2022,
    isNft,
    hasTransferFeeExtension,
    transferFeeBps,
  };
}
