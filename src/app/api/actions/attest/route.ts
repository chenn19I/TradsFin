import { NextRequest, NextResponse } from "next/server";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { DEFAULT_ASSUMPTIONS, SOLANA_MEMO_PROGRAM_ID } from "@/core/config";
import { createSignedSnapshotBundle } from "@/core/attestation";
import { evaluatePortfolio } from "@/core/models";
import { isValidSolanaAddress } from "@/core/solana-parser";
import { checkIpRateLimit } from "@/lib/coingecko/rate-limiter";
import { getClientIp, sanitizeServerError } from "@/lib/http/security";
import { loadDemoSnapshotBundle } from "@/lib/snapshots/demo-loader";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BLINK_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.2",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: BLINK_HEADERS });
}

export async function GET(req: NextRequest) {
  const rate = checkIpRateLimit(getClientIp(req), 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { message: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
      { status: 429, headers: BLINK_HEADERS }
    );
  }

  const rawPreset = req.nextUrl.searchParams.get("preset") || "dao-treasury";
  const bundle = loadDemoSnapshotBundle();
  const preset =
    bundle.presets.find((p) => p.id === rawPreset) ?? bundle.presets[0];

  const snapshots = Object.fromEntries(
    preset.holdings
      .map((h) => [h.mint, bundle.tokens[h.mint]])
      .filter(([, s]) => Boolean(s))
  );

  const valuation = evaluatePortfolio({
    holdings: preset.holdings,
    snapshots,
    assumptions: DEFAULT_ASSUMPTIONS,
    mode: "demo",
    nowIso: new Date().toISOString(),
    capturedAt: bundle.capturedAt,
    externalNftCount: preset.nftCount,
  });

  const signed = await createSignedSnapshotBundle(valuation);
  const origin = req.nextUrl.origin;

  return NextResponse.json(
    {
      type: "action",
      icon: `${origin}/brand/hero-vault.png`,
      title: `TradsFin Liquidity Audit · ${preset.name}`,
      description: `Mark: $${Math.round(valuation.totalMarkValueUsd).toLocaleString("en-US")} | Exit (Low-High): $${Math.round(valuation.totalExitValueLowUsd).toLocaleString("en-US")}–$${Math.round(valuation.totalExitValueHighUsd).toLocaleString("en-US")} | Haircut: -$${Math.round(valuation.totalHaircutUsd).toLocaleString("en-US")} (${valuation.totalHaircutPct.toFixed(1)}%) | Max Exit: ${valuation.portfolioDaysToExitLabel}. Attest SHA-256 ${signed.hashHex.slice(0, 12)} on Solana Memo Program. Data powered by CoinGecko.`,
      label: "Attest Snapshot Hash on Solana",
      links: {
        actions: bundle.presets.map((p) => ({
          type: "transaction",
          label: `Attest ${p.name}`,
          href: `${origin}/api/actions/attest?preset=${encodeURIComponent(p.id)}`,
        })),
      },
    },
    { headers: BLINK_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  const rate = checkIpRateLimit(getClientIp(req), 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { message: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
      { status: 429, headers: BLINK_HEADERS }
    );
  }

  let body: { account?: string };
  try {
    body = (await req.json()) as { account?: string };
  } catch {
    return NextResponse.json(
      { message: "Invalid request JSON." },
      { status: 400, headers: BLINK_HEADERS }
    );
  }

  const account = body.account?.trim() || "";
  if (!isValidSolanaAddress(account)) {
    return NextResponse.json(
      { message: "Valid Solana account public key required." },
      { status: 400, headers: BLINK_HEADERS }
    );
  }

  const rawPreset = req.nextUrl.searchParams.get("preset") || "dao-treasury";
  const bundle = loadDemoSnapshotBundle();
  const preset =
    bundle.presets.find((p) => p.id === rawPreset) ?? bundle.presets[0];

  const snapshots = Object.fromEntries(
    preset.holdings
      .map((h) => [h.mint, bundle.tokens[h.mint]])
      .filter(([, s]) => Boolean(s))
  );

  const valuation = evaluatePortfolio({
    holdings: preset.holdings,
    snapshots,
    assumptions: DEFAULT_ASSUMPTIONS,
    mode: "demo",
    nowIso: new Date().toISOString(),
    capturedAt: bundle.capturedAt,
    externalNftCount: preset.nftCount,
  });

  const signed = await createSignedSnapshotBundle(valuation);

  try {
    const rpcUrl =
      process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
    const connection = new Connection(rpcUrl, "confirmed");
    const feePayer = new PublicKey(account);

    const memoIx = new TransactionInstruction({
      keys: [{ pubkey: feePayer, isSigner: true, isWritable: false }],
      programId: new PublicKey(SOLANA_MEMO_PROGRAM_ID),
      data: Buffer.from(signed.memoText, "utf-8"),
    });

    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const tx = new Transaction({
      recentBlockhash: blockhash,
      feePayer,
    }).add(memoIx);

    const rawTxBytes = await tx.serialize({
      requireAllSignatures: false,
      verifySignatures: false,
    });
    const serialized = Buffer.from(rawTxBytes).toString("base64");

    return NextResponse.json(
      {
        type: "transaction",
        transaction: serialized,
        message: `Anchor TradsFin snapshot digest ${signed.hashHex.slice(0, 16)} via Solana Memo Program.`,
      },
      { headers: BLINK_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        message: sanitizeServerError(
          err,
          "Solana RPC temporarily unavailable for transaction construction."
        ),
      },
      { status: 503, headers: BLINK_HEADERS }
    );
  }
}
