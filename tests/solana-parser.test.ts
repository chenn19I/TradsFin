import { describe, expect, it } from "vitest";
import { DEFAULT_ASSUMPTIONS, USDC_MINT } from "@/core/config";
import { evaluatePortfolio } from "@/core/models";
import {
  classifyTokenAccount,
  isValidSolanaAddress,
  rawAmountToDecimalString,
  TOKEN_2022_PROGRAM_ID_STR,
  TOKEN_PROGRAM_ID_STR,
} from "@/core/solana-parser";
import type { RawTokenSnapshot } from "@/core/types";

describe("Solana RPC Parser, Token-2022 & Dust/NFT Classification", () => {
  it("validates Solana Base58 public keys accurately", () => {
    expect(isValidSolanaAddress("So11111111111111111111111111111111111111112")).toBe(true);
    expect(isValidSolanaAddress(USDC_MINT)).toBe(true);
    expect(isValidSolanaAddress("not-a-valid-address")).toBe(false);
    expect(isValidSolanaAddress("0x1234567890abcdef")).toBe(false);
  });

  it("converts 18-digit BigInt integers to exact decimal strings without float rounding", () => {
    expect(rawAmountToDecimalString("1234567890123456789", 9)).toBe(
      "1234567890.123456789"
    );
    expect(rawAmountToDecimalString("5000000", 6)).toBe("5");
    expect(rawAmountToDecimalString("100", 6)).toBe("0.0001");
    expect(rawAmountToDecimalString("0", 9)).toBe("0");
  });

  it("classifies NFTs (decimals=0, amount=1) and detects Token-2022 transferFeeConfig", () => {
    const nft = classifyTokenAccount({
      programId: TOKEN_PROGRAM_ID_STR,
      mint: "NftMint111111111111111111111111111111111111",
      rawAmount: "1",
      decimals: 0,
    });
    expect(nft.isNft).toBe(true);
    expect(nft.isToken2022).toBe(false);

    const t22FeeToken = classifyTokenAccount({
      programId: TOKEN_2022_PROGRAM_ID_STR,
      mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
      rawAmount: "150000000",
      decimals: 5,
      extensions: [
        {
          extension: "transferFeeConfig",
          state: { newerTransferFee: { transferFeeBasisPoints: 269 } },
        },
      ],
    });
    expect(t22FeeToken.isNft).toBe(false);
    expect(t22FeeToken.isToken2022).toBe(true);
    expect(t22FeeToken.hasTransferFeeExtension).toBe(true);
    expect(t22FeeToken.transferFeeBps).toBe(269);
    expect(t22FeeToken.amountFormatted).toBe("1500");
  });

  it("isolates Dust (< $1) and excludes NFTs from valued portfolio totals", () => {
    const usdcSnap: RawTokenSnapshot = {
      mint: USDC_MINT,
      symbol: "USDC",
      name: "USD Coin",
      decimals: 6,
      priceUsd: 1.0,
      priceCapturedAt: "2026-12-06T12:00:00.000Z",
      pools: [],
      ohlcv: [],
      trades: [],
      primaryPoolAddress: null,
      holderInfo: null,
      endpointsUsed: ["/onchain/simple/networks/solana/token_price/{addresses}"],
    };

    const dustMint = "DustMint111111111111111111111111111111111111";
    const dustSnap: RawTokenSnapshot = {
      ...usdcSnap,
      mint: dustMint,
      symbol: "DUST",
      priceUsd: 0.25,
    };

    const port = evaluatePortfolio({
      holdings: [
        { mint: USDC_MINT, amount: 1000 },
        { mint: dustMint, amount: 2 }, // $0.50 -> Dust
        { mint: "NftMint111111111111111111111111111111111111", amount: 1, isNft: true },
      ],
      snapshots: { [USDC_MINT]: usdcSnap, [dustMint]: dustSnap },
      assumptions: DEFAULT_ASSUMPTIONS,
      mode: "demo",
      nowIso: "2026-12-06T12:00:00.000Z",
      capturedAt: "2026-12-06T12:00:00.000Z",
      externalNftCount: 2,
    });

    expect(port.valuedPositions.length).toBe(1);
    expect(port.dustSummary.count).toBe(1);
    expect(port.dustSummary.totalMarkUsd).toBeCloseTo(0.5, 4);
    expect(port.nftCount).toBe(3);
  });
});
