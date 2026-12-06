"use client";

import React, { useMemo, useState } from "react";
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTradsFin } from "@/components/providers/TradsFinProvider";
import { GradeBadge } from "@/components/ui/GradeBadge";
import { TokenAvatar } from "@/components/ui/TokenAvatar";
import { formatUsd } from "@/lib/format";

export default function ReportCardPage() {
  const { portfolio, setSelectedPositionMint } = useTradsFin();
  const [selectedMint, setSelectedMint] = useState<string>("");

  const candidates = useMemo(
    () =>
      (portfolio?.valuedPositions ?? []).filter(
        (p) => p.reportCard.status !== "NOT_APPLICABLE"
      ),
    [portfolio]
  );

  const auditedTokens = candidates.filter((p) => p.reportCard.status === "OK");
  const activeAudit =
    auditedTokens.find((p) => p.mint === selectedMint) ??
    auditedTokens[0] ??
    null;

  if (!portfolio) {
    return <div className="card h-96 animate-pulse bg-surface" />;
  }

  const scatterData =
    activeAudit?.reportCard.samples.map((s) => ({
      tradeUsd: Math.round(s.volumeUsd),
      predictedPct: Number(s.predictedConservativePct.toFixed(3)),
      realizedPct: Number(s.realizedImpactPct.toFixed(3)),
    })) ?? [];

  return (
    <div className="space-y-5">
      {/* Canvas Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="title-chunky text-[36px] sm:text-[42px]">Audit</h1>
        <span className="jelly-surface rounded-full bg-forest-tint px-4 py-1.5 font-mono text-[12px] font-semibold text-forest-ink">
          {auditedTokens.length} calibrated ·{" "}
          {candidates.length - auditedTokens.length} low sample
        </span>
      </div>

      {/* Calibration Scatter + Stats */}
      {activeAudit && activeAudit.reportCard.conservative && (
        <section className="card grid gap-5 p-5 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <TokenAvatar
                  src={activeAudit.logoUrl}
                  symbol={activeAudit.symbol}
                  size={30}
                />
                <h2 className="text-[17px] font-bold">
                  Predicted vs realized ({activeAudit.symbol} · n=
                  {activeAudit.reportCard.n})
                </h2>
              </div>
              <select
                value={activeAudit.mint}
                onChange={(e) => setSelectedMint(e.target.value)}
                aria-label="Choose audited token"
                className="jelly-surface h-9 rounded-full bg-fill px-3.5 text-[12px] font-semibold outline-none"
              >
                {auditedTokens.map((p) => (
                  <option key={p.mint} value={p.mint} className="bg-surface text-text">
                    {p.symbol} (n={p.reportCard.n})
                  </option>
                ))}
              </select>
            </div>

            <div className="h-60 w-full rounded-[20px] bg-fill p-3">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                  <XAxis
                    type="number"
                    dataKey="predictedPct"
                    name="Predicted"
                    unit="%"
                    tick={{ fontSize: 10, fill: "var(--muted)" }}
                  />
                  <YAxis
                    type="number"
                    dataKey="realizedPct"
                    name="Realized"
                    unit="%"
                    tick={{ fontSize: 10, fill: "var(--muted)" }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--raised)",
                      borderColor: "var(--line)",
                      borderRadius: "14px",
                      fontSize: "12px",
                    }}
                    formatter={(val, name) => [
                      name === "tradeUsd" ? formatUsd(Number(val)) : `${val}%`,
                      String(name),
                    ]}
                  />
                  <Scatter
                    name="Trades"
                    data={scatterData}
                    fill="var(--forest-glow)"
                  />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="jelly-surface rounded-[18px] bg-fill p-4">
                <p className="text-[11px] text-muted">Model A median err</p>
                <p className="mt-1 font-mono text-[22px] font-bold">
                  {activeAudit.reportCard.modelA?.medianAbsErrorPp.toFixed(2)}{" "}
                  pp
                </p>
              </div>
              <div className="jelly-surface rounded-[18px] bg-fill p-4">
                <p className="text-[11px] text-muted">Model B median err</p>
                <p className="mt-1 font-mono text-[22px] font-bold">
                  {activeAudit.reportCard.modelB?.medianAbsErrorPp.toFixed(2)}{" "}
                  pp
                </p>
              </div>
              <div className="jelly-surface rounded-[18px] bg-fill p-4">
                <p className="text-[11px] text-muted">P90 error</p>
                <p className="mt-1 font-mono text-[22px] font-bold">
                  {activeAudit.reportCard.conservative.p90AbsErrorPp.toFixed(2)}{" "}
                  pp
                </p>
              </div>
              <div className="jelly-surface rounded-[18px] bg-forest-tint p-4 text-forest-ink">
                <p className="text-[11px]">Too optimistic</p>
                <p className="mt-1 font-mono text-[22px] font-bold">
                  {activeAudit.reportCard.conservative.tooOptimisticPct.toFixed(
                    1
                  )}
                  %
                </p>
              </div>
            </div>

            <details className="rounded-[18px] bg-fill px-4 py-3 text-[12px] text-muted">
              <summary className="cursor-pointer font-semibold text-text">
                Calibration method &amp; notes
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                {activeAudit.reportCard.limitations.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </details>
          </div>
        </section>
      )}

      {/* Full Calibration Ledger */}
      <section className="card overflow-hidden p-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wider text-muted">
                <th className="pb-3 pr-3">Token</th>
                <th className="pb-3 pr-3">Sample</th>
                <th className="pb-3 pr-3 text-right">Threshold</th>
                <th className="pb-3 pr-3 text-right">Model A</th>
                <th className="pb-3 pr-3 text-right">Model B</th>
                <th className="pb-3 pr-3 text-right">P90</th>
                <th className="pb-3 pr-3 text-right">Optimistic</th>
                <th className="pb-3">Grade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {candidates.map((pos) => (
                <tr
                  key={pos.mint}
                  onClick={() => setSelectedPositionMint(pos.mint)}
                  className="cursor-pointer transition hover:bg-fill/70"
                >
                  <td className="py-3.5 pr-3 font-bold">
                    <div className="flex items-center gap-2.5">
                      <TokenAvatar
                        src={pos.logoUrl}
                        symbol={pos.symbol}
                        size={26}
                      />
                      <span>{pos.symbol}</span>
                    </div>
                  </td>
                  <td className="py-3.5 pr-3 font-mono text-[12px]">
                    {pos.reportCard.status === "OK" ? (
                      <span className="rounded-full bg-forest-tint px-2.5 py-0.5 font-semibold text-forest-ink">
                        n={pos.reportCard.n}
                      </span>
                    ) : (
                      <span className="rounded-full bg-fill px-2.5 py-0.5 text-muted">
                        Low sample (n={pos.reportCard.n})
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pr-3 text-right font-mono">
                    {formatUsd(pos.reportCard.thresholdUsd)}
                  </td>
                  <td className="py-3.5 pr-3 text-right font-mono">
                    {pos.reportCard.modelA
                      ? `${pos.reportCard.modelA.medianAbsErrorPp.toFixed(2)} pp`
                      : "—"}
                  </td>
                  <td className="py-3.5 pr-3 text-right font-mono">
                    {pos.reportCard.modelB
                      ? `${pos.reportCard.modelB.medianAbsErrorPp.toFixed(2)} pp`
                      : "—"}
                  </td>
                  <td className="py-3.5 pr-3 text-right font-mono">
                    {pos.reportCard.conservative
                      ? `${pos.reportCard.conservative.p90AbsErrorPp.toFixed(2)} pp`
                      : "—"}
                  </td>
                  <td className="py-3.5 pr-3 text-right font-mono">
                    {pos.reportCard.conservative
                      ? `${pos.reportCard.conservative.tooOptimisticPct.toFixed(0)}%`
                      : "—"}
                  </td>
                  <td className="py-3.5">
                    <div className="flex items-center gap-2">
                      <GradeBadge grade={pos.confidence.grade} compact />
                      {pos.confidence.downgradedByReportCard && (
                        <span className="text-[11px] text-muted">
                          {pos.confidence.rawGrade} → {pos.confidence.grade}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
