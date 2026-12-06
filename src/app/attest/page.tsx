"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  XCircle,
} from "lucide-react";
import {
  createSignedSnapshotBundle,
  portfolioToCsv,
  verifyAttestationDocument,
} from "@/core/attestation";
import { TruthCardCanvas } from "@/components/attest/TruthCardCanvas";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { formatUsd } from "@/lib/format";
import { useSolanaWallet } from "@/lib/solana/wallet-provider";

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AttestPage() {
  const { portfolio, activePresetId, sourceLabel } = useTradsFin();
  const wallet = useSolanaWallet();

  const [bundleState, setBundleState] = useState<{
    hashHex: string;
    memoText: string;
    jsonDocument: string;
  } | null>(null);
  const [txStatus, setTxStatus] = useState<{
    submitting: boolean;
    signature: string | null;
    explorerUrl: string | null;
    error: string | null;
  }>({
    submitting: false,
    signature: null,
    explorerUrl: null,
    error: null,
  });

  const [verifyInput, setVerifyInput] = useState("");
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    computedHash: string | null;
    claimedHash: string | null;
    error?: string;
    markValueUsd?: number;
    exitValueLowUsd?: number;
  } | null>(null);

  useEffect(() => {
    if (!portfolio) return;
    let active = true;
    createSignedSnapshotBundle(portfolio).then((res) => {
      if (active) {
        setBundleState({
          hashHex: res.hashHex,
          memoText: res.memoText,
          jsonDocument: res.jsonDocument,
        });
        setVerifyInput(res.jsonDocument);
      }
    });
    return () => {
      active = false;
    };
  }, [portfolio]);

  const handleAttestOnChain = async () => {
    if (!bundleState) return;
    setTxStatus({
      submitting: true,
      signature: null,
      explorerUrl: null,
      error: null,
    });
    try {
      if (!wallet.connected) {
        const pubkey = await wallet.connectReadOnly();
        if (!pubkey) {
          throw new Error("Solana wallet signature required.");
        }
      }
      const res = await wallet.sendMemoAttestation(bundleState.memoText);
      setTxStatus({
        submitting: false,
        signature: res.signature,
        explorerUrl: res.explorerUrl,
        error: null,
      });
    } catch (err) {
      setTxStatus({
        submitting: false,
        signature: null,
        explorerUrl: null,
        error: err instanceof Error ? err.message : "Transaction cancelled.",
      });
    }
  };

  const handleVerify = async (docText = verifyInput) => {
    const res = await verifyAttestationDocument(docText);
    setVerifyResult({
      valid: res.valid,
      computedHash: res.computedHash,
      claimedHash: res.claimedHash,
      error: res.error,
      markValueUsd: res.payload?.totals.markValueUsd,
      exitValueLowUsd: res.payload?.totals.exitValueLowUsd,
    });
  };

  const handleSimulateTamper = async () => {
    if (!bundleState) return;
    const tampered = verifyInput.replace(
      /"markValueUsd":\s*([0-9.]+)/,
      (_, num) => `"markValueUsd": ${(Number(num) + 1000).toFixed(2)}`
    );
    setVerifyInput(tampered);
    await handleVerify(tampered);
  };

  if (!portfolio || !bundleState) {
    return <div className="card h-96 animate-pulse bg-surface" />;
  }

  const blinkPath = `/api/actions/attest?preset=${encodeURIComponent(
    activePresetId || "dao-treasury"
  )}`;

  return (
    <div className="space-y-5">
      {/* Canvas Header + Export Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="title-chunky text-[36px] sm:text-[42px]">Attest</h1>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `tradsfin-audit-${portfolio.capturedAt.slice(0, 10)}.json`,
                bundleState.jsonDocument,
                "application/json"
              )
            }
            className="btn-ink inline-flex h-10 items-center gap-1.5 px-4 text-[13px]"
          >
            <FileJson className="size-4" />
            JSON
          </button>

          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `tradsfin-audit-${portfolio.capturedAt.slice(0, 10)}.csv`,
                portfolioToCsv(portfolio),
                "text/csv"
              )
            }
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-fill px-4 text-[13px] font-semibold text-text transition hover:bg-line"
          >
            <FileSpreadsheet className="size-4" />
            CSV
          </button>
        </div>
      </div>

      {/* Shareable PNG Truth Card */}
      <TruthCardCanvas
        portfolio={portfolio}
        hashHex={bundleState.hashHex}
        presetLabel={sourceLabel}
      />

      {/* Solana Memo Proof + Tamper Verifier */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card flex flex-col justify-between gap-4 p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold">Solana memo proof</h2>
              <a
                href={blinkPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-forest-ink hover:underline"
              >
                Blink JSON
                <ExternalLink className="size-3" />
              </a>
            </div>

            <div className="jelly-surface space-y-2 rounded-[18px] bg-fill p-3.5 text-[11px]">
              <div>
                <p className="font-sans font-semibold text-muted">SHA-256</p>
                <p className="mt-0.5 break-all font-mono text-forest-ink">
                  {bundleState.hashHex}
                </p>
              </div>
              <div>
                <p className="font-sans font-semibold text-muted">Memo</p>
                <p className="mt-0.5 break-all font-mono text-text">
                  {bundleState.memoText}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              disabled={txStatus.submitting}
              onClick={handleAttestOnChain}
              className="btn-forest flex h-11 w-full items-center justify-center text-[14px]"
            >
              {txStatus.submitting
                ? "Awaiting signature..."
                : wallet.connected
                ? "Anchor on Solana"
                : "Connect & anchor"}
            </button>

            {txStatus.signature && (
              <a
                href={txStatus.explorerUrl ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[12px] text-forest-ink underline"
              >
                Confirmed: {txStatus.signature.slice(0, 18)}...
                <ExternalLink className="size-3" />
              </a>
            )}

            {txStatus.error && (
              <p className="text-[12px] text-muted">{txStatus.error}</p>
            )}
          </div>
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[18px] font-bold">Verify integrity</h2>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setVerifyInput(bundleState.jsonDocument);
                  handleVerify(bundleState.jsonDocument);
                }}
                className="cursor-pointer rounded-full bg-fill px-3 py-1 text-[11px] font-semibold hover:bg-line"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={handleSimulateTamper}
                className="cursor-pointer rounded-full bg-fill px-3 py-1 text-[11px] font-semibold hover:bg-line"
              >
                Test tamper
              </button>
            </div>
          </div>

          <textarea
            value={verifyInput}
            onChange={(e) => setVerifyInput(e.target.value)}
            rows={8}
            aria-label="Attestation JSON document"
            className="thin-scrollbar w-full rounded-[18px] bg-fill p-3 font-mono text-[11px] text-text outline-none focus:ring-2 focus:ring-forest/40"
          />

          <button
            type="button"
            onClick={() => handleVerify()}
            className="btn-ink h-11 text-[13px]"
          >
            Verify SHA-256
          </button>

          {verifyResult && (
            <div
              className="rounded-[18px] p-3.5 text-[12px]"
              style={{
                backgroundColor: verifyResult.valid
                  ? "var(--grade-a-bg)"
                  : "var(--grade-d-bg)",
                color: verifyResult.valid
                  ? "var(--grade-a-ink)"
                  : "var(--grade-d-ink)",
              }}
            >
              <div className="flex items-center gap-2 font-bold">
                {verifyResult.valid ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <XCircle className="size-4" />
                )}
                <span>
                  {verifyResult.valid
                    ? "Valid SHA-256 signature"
                    : "Hash mismatch"}
                </span>
              </div>
              {typeof verifyResult.markValueUsd === "number" && (
                <p className="mt-1 font-mono text-[11px]">
                  Mark {formatUsd(verifyResult.markValueUsd)} · Exit{" "}
                  {formatUsd(verifyResult.exitValueLowUsd)}
                </p>
              )}
              {verifyResult.error && (
                <p className="mt-1 text-[11px]">{verifyResult.error}</p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
