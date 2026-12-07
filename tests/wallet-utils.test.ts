import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { SOL_MINT, USDC_MINT } from "@/core/config";
import {
  detectInstalledWallets,
  extractPublicKeyBase58,
  extractTransactionSignature,
  resolveConnectedPublicKey,
  type InjectedSolanaProvider,
} from "@/lib/solana/wallet-utils";

const SAMPLE_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";

describe("Solana Wallet Extraction & Provider Detection", () => {
  it("extracts Base58 public keys from Phantom, string, Uint8Array, and Wallet Standard shapes", () => {
    expect(extractPublicKeyBase58({ toBase58: () => SAMPLE_WALLET })).toBe(
      SAMPLE_WALLET
    );
    expect(
      extractPublicKeyBase58({
        publicKey: { toBase58: () => USDC_MINT },
      })
    ).toBe(USDC_MINT);
    expect(extractPublicKeyBase58(`  ${SOL_MINT}  `)).toBe(SOL_MINT);

    const decodedBytes = bs58.decode(SAMPLE_WALLET);
    expect(extractPublicKeyBase58(decodedBytes)).toBe(SAMPLE_WALLET);
    expect(extractPublicKeyBase58({ toBytes: () => decodedBytes })).toBe(
      SAMPLE_WALLET
    );
    expect(extractPublicKeyBase58({ accounts: [{ address: USDC_MINT }] })).toBe(
      USDC_MINT
    );

    expect(extractPublicKeyBase58(undefined)).toBeNull();
    expect(extractPublicKeyBase58(true)).toBeNull();
    expect(extractPublicKeyBase58({})).toBeNull();
    expect(extractPublicKeyBase58("not-a-solana-key")).toBeNull();
  });

  it("handles Solflare connect() returning true with publicKey stored on the provider (no toBase58 crash)", async () => {
    const solflareProvider: InjectedSolanaProvider = {
      isSolflare: true,
      publicKey: {
        toBase58: () => SAMPLE_WALLET,
        toString: () => SAMPLE_WALLET,
      },
      connect: async () => true,
    };

    const res = await solflareProvider.connect();
    const addr = await resolveConnectedPublicKey(res, solflareProvider, 50);
    expect(addr).toBe(SAMPLE_WALLET);
  });

  it("handles Backpack connect() returning void with string publicKey on the provider", async () => {
    const backpackProvider: InjectedSolanaProvider = {
      isBackpack: true,
      publicKey: SAMPLE_WALLET,
      connect: async () => undefined,
    };

    const res = await backpackProvider.connect();
    const addr = await resolveConnectedPublicKey(res, backpackProvider, 50);
    expect(addr).toBe(SAMPLE_WALLET);
  });

  it("resolves asynchronously when provider fires connect event after connect() resolves to {}", async () => {
    let listener: ((...args: unknown[]) => void) | null = null;
    const asyncProvider: InjectedSolanaProvider = {
      connect: async () => {
        setTimeout(() => {
          asyncProvider.publicKey = { toBase58: () => USDC_MINT };
          listener?.({ toBase58: () => USDC_MINT });
        }, 25);
        return {};
      },
      on: (event, cb) => {
        if (event === "connect") listener = cb;
      },
      off: () => {
        listener = null;
      },
    };

    const res = await asyncProvider.connect();
    const addr = await resolveConnectedPublicKey(res, asyncProvider, 400);
    expect(addr).toBe(USDC_MINT);
  });

  it("rejects cleanly on false rejection or empty provider without throwing toBase58 TypeError", async () => {
    const emptyProvider: InjectedSolanaProvider = {
      connect: async () => ({}),
    };

    await expect(
      resolveConnectedPublicKey(false, emptyProvider, 20)
    ).rejects.toThrow(/rejected/i);

    await expect(
      resolveConnectedPublicKey({}, emptyProvider, 30)
    ).rejects.toThrow(/without exposing a Solana public key/i);
  });

  it("extracts transaction signatures across string, object, Uint8Array, and txid formats", () => {
    expect(extractTransactionSignature("5abcSig")).toBe("5abcSig");
    expect(extractTransactionSignature({ signature: "  5xyzSig  " })).toBe(
      "5xyzSig"
    );
    expect(extractTransactionSignature({ txid: "3txidSig" })).toBe("3txidSig");

    const sigBytes = bs58.decode(SAMPLE_WALLET);
    expect(extractTransactionSignature({ signature: sigBytes })).toBe(
      SAMPLE_WALLET
    );

    expect(extractTransactionSignature(null)).toBeNull();
    expect(extractTransactionSignature({ signature: "" })).toBeNull();
  });

  it("detects Phantom, Solflare, Backpack, OKX, and generic injected Solana providers safely", () => {
    const mockConnect = async () => true;
    const win = {
      phantom: { solana: { isPhantom: true, connect: mockConnect } },
      solflare: { isSolflare: true, connect: mockConnect },
      backpack: { solana: { isBackpack: true, connect: mockConnect } },
      okxwallet: { solana: { isOkxWallet: true, connect: mockConnect } },
    };

    const list = detectInstalledWallets(win);
    expect(list.map((w) => [w.id, w.installed])).toEqual([
      ["phantom", true],
      ["solflare", true],
      ["backpack", true],
      ["okx", true],
    ]);

    const genericWin = {
      solana: { connect: mockConnect },
      backpack: { isBackpack: true, connect: mockConnect },
    };
    const genericList = detectInstalledWallets(genericWin);
    expect(genericList.find((w) => w.id === "backpack")?.installed).toBe(true);
    expect(genericList.find((w) => w.id === "injected")?.installed).toBe(true);
    expect(genericList.find((w) => w.id === "phantom")?.installed).toBe(false);
  });
});
