"use client";

import React, { useEffect, useRef } from "react";
import { Download } from "lucide-react";
import type { PortfolioValuation } from "@/core/types";
import { formatPct, formatTimestampUtc, formatUsd } from "@/lib/format";

interface TruthCardCanvasProps {
  portfolio: PortfolioValuation;
  hashHex: string;
  presetLabel: string;
}

/**
 * Renders a crisp 1200x630 shareable PNG "Liquidity Truth Receipt" card
 * in TradsFin's Dark Forest Green + Obsidian Glass visual system.
 */
export function TruthCardCanvas({
  portfolio,
  hashHex,
  presetLabel,
}: TruthCardCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 1200;
    const H = 630;
    canvas.width = W;
    canvas.height = H;

    // Background obsidian gradient + forest emerald glow
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#060907");
    bg.addColorStop(0.55, "#0B1610");
    bg.addColorStop(1, "#08351E");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Soft radial emerald spotlight
    const rad = ctx.createRadialGradient(930, 140, 20, 930, 140, 420);
    rad.addColorStop(0, "rgba(46, 139, 87, 0.38)");
    rad.addColorStop(1, "rgba(46, 139, 87, 0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, W, H);

    // Outer subtle rounded card frame
    ctx.strokeStyle = "rgba(134, 217, 165, 0.22)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(28, 28, W - 56, H - 56, 32);
    ctx.stroke();

    // Header badge
    ctx.fillStyle = "rgba(20, 83, 45, 0.72)";
    ctx.beginPath();
    ctx.roundRect(64, 62, 310, 40, 20);
    ctx.fill();
    ctx.fillStyle = "#86D9A5";
    ctx.font = "600 16px system-ui, -apple-system, sans-serif";
    ctx.fillText("TRADSFIN · SOLANA LIQUIDITY AUDIT", 86, 88);

    // Portfolio Title & Timestamp
    ctx.fillStyle = "#F5F7F5";
    ctx.font = "800 44px system-ui, -apple-system, sans-serif";
    ctx.fillText(presetLabel, 64, 158);

    ctx.fillStyle = "#96A69B";
    ctx.font = "500 18px monospace";
    ctx.fillText(
      `Snapshot: ${formatTimestampUtc(portfolio.capturedAt)} · Mode: ${portfolio.mode.toUpperCase()}`,
      64,
      194
    );

    // 3 Core Numbers Bento Tiles
    const tiles = [
      {
        label: "SPOT MARK VALUE",
        value: formatUsd(portfolio.totalMarkValueUsd, { compact: true }),
        sub: formatUsd(portfolio.totalMarkValueUsd),
        bg: "#101613",
        fg: "#F5F7F5",
        accent: "#96A69B",
      },
      {
        label: "EXIT VALUE FLOOR",
        value: formatUsd(portfolio.totalExitValueLowUsd, { compact: true }),
        sub: `Up to ${formatUsd(portfolio.totalExitValueHighUsd, { compact: true })}`,
        bg: "#0D4A2B",
        fg: "#FFFFFF",
        accent: "#A3E4BC",
      },
      {
        label: "LIQUIDITY HAIRCUT",
        value: `−${formatPct(portfolio.totalHaircutPct, 1)}`,
        sub: `−${formatUsd(portfolio.totalHaircutUsd, { compact: true })} · ${portfolio.portfolioDaysToExitLabel}`,
        bg: "#161E19",
        fg: "#86D9A5",
        accent: "#96A69B",
      },
    ];

    tiles.forEach((tile, idx) => {
      const tx = 64 + idx * 364;
      const ty = 236;
      const tw = 342;
      const th = 165;

      ctx.fillStyle = tile.bg;
      ctx.beginPath();
      ctx.roundRect(tx, ty, tw, th, 24);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = tile.accent;
      ctx.font = "700 14px system-ui, sans-serif";
      ctx.fillText(tile.label, tx + 24, ty + 38);

      ctx.fillStyle = tile.fg;
      ctx.font = "800 44px monospace";
      ctx.fillText(tile.value, tx + 24, ty + 98);

      ctx.fillStyle = tile.accent;
      ctx.font = "500 16px monospace";
      ctx.fillText(tile.sub, tx + 24, ty + 136);
    });

    // Bottom Strip: Top Haircut Holdings + SHA-256 + CoinGecko Attribution
    ctx.fillStyle = "#101613";
    ctx.beginPath();
    ctx.roundRect(64, 428, W - 128, 128, 22);
    ctx.fill();

    const top3 = portfolio.valuedPositions
      .slice(0, 3)
      .map(
        (p) =>
          `${p.symbol} (${formatPct(p.haircutPct, 1)} haircut · Grade ${p.confidence.grade})`
      )
      .join("   |   ");

    ctx.fillStyle = "#F5F7F5";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText(
      top3 || "All positions verified.",
      90,
      468
    );

    ctx.fillStyle = "#86D9A5";
    ctx.font = "500 15px monospace";
    ctx.fillText(`SHA-256 Proof: ${hashHex}`, 90, 504);

    ctx.fillStyle = "#96A69B";
    ctx.font = "500 15px system-ui, sans-serif";
    ctx.fillText(
      `Data powered by CoinGecko (Onchain Solana API)  ·  ${portfolio.valuedPositions.length} Valued  ·  ${portfolio.unvaluedPositions.length} Gated (Insufficient Data)  ·  Not financial advice`,
      90,
      534
    );
  }, [hashHex, portfolio, presetLabel]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `tradsfin-truth-card-${portfolio.capturedAt.slice(0, 10)}.png`;
    a.click();
  };

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[18px] font-bold">Truth Card · 1200×630</h2>
        <button
          type="button"
          onClick={handleDownloadPng}
          className="btn-forest inline-flex h-10 items-center gap-2 px-5 text-[13px]"
        >
          <Download className="size-4" />
          Download PNG
        </button>
      </div>

      <div className="overflow-hidden rounded-[22px] border border-line bg-black">
        <canvas
          ref={canvasRef}
          className="h-auto w-full"
          aria-label="Generated TradsFin Liquidity Truth Card Preview"
        />
      </div>
    </section>
  );
}
