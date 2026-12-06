"use client";

import React, { useId } from "react";
import type { OhlcvCandle } from "@/core/types";

interface MiniSparklineProps {
  candles: OhlcvCandle[];
  width?: number;
  height?: number;
  className?: string;
}

/**
 * Clean 30d spot trajectory sparkline rendered from real CoinGecko OHLCV daily closes.
 */
export function MiniSparkline({
  candles,
  width = 58,
  height = 22,
  className = "",
}: MiniSparklineProps) {
  const gradId = useId();
  const closes = candles
    .map((c) => c.close)
    .filter((v) => Number.isFinite(v) && v > 0);

  if (closes.length < 2) return null;

  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || max * 0.01 || 1;
  const padY = 2;
  const innerH = height - padY * 2;

  const points = closes.map((val, idx) => {
    const x = (idx / (closes.length - 1)) * width;
    const y = padY + innerH - ((val - min) / span) * innerH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });

  const polyline = points.map(([x, y]) => `${x},${y}`).join(" ");
  const area = `0,${height} ${polyline} ${width},${height}`;
  const isUpOrFlat = closes[closes.length - 1] >= closes[0];
  const strokeColor = isUpOrFlat ? "var(--forest-glow)" : "var(--muted)";

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity={0.22} />
          <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${gradId})`} />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
    </svg>
  );
}
