"use client";

import React, { useState } from "react";

function isUsableLogo(src: string | null | undefined): src is string {
  if (!src) return false;
  const trimmed = src.trim();
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("/")) return false;
  if (trimmed.includes("missing.png")) return false;
  return true;
}

interface TokenAvatarProps {
  src?: string | null;
  symbol: string;
  size?: number;
  className?: string;
}

/**
 * Renders real CoinGecko crypto token artwork with automatic clean fallback only if genuinely absent/broken.
 */
export function TokenAvatar({
  src,
  symbol,
  size = 36,
  className = "",
}: TokenAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const valid = isUsableLogo(src) && failedSrc !== src;

  if (valid && src) {
    return (
      <img
        src={src}
        alt={symbol}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailedSrc(src)}
        className={`shrink-0 rounded-full bg-fill object-cover ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  const fontSize = Math.max(9, Math.round(size * 0.34));
  return (
    <span
      aria-label={symbol}
      className={`grid shrink-0 place-items-center rounded-full bg-forest-tint font-bold text-forest-ink select-none ${className}`}
      style={{ width: size, height: size, fontSize }}
    >
      {symbol.slice(0, 3).toUpperCase()}
    </span>
  );
}

interface PoolPairAvatarsProps {
  baseLogo?: string | null;
  quoteLogo?: string | null;
  baseSymbol: string;
  quoteSymbol: string;
  size?: number;
}

/**
 * Overlapping dual real token icons for DEX liquidity pools.
 */
export function PoolPairAvatars({
  baseLogo,
  quoteLogo,
  baseSymbol,
  quoteSymbol,
  size = 32,
}: PoolPairAvatarsProps) {
  const quoteSize = Math.round(size * 0.78);
  return (
    <span className="inline-flex shrink-0 items-center -space-x-2">
      <TokenAvatar
        src={baseLogo}
        symbol={baseSymbol}
        size={size}
        className="ring-2 ring-surface"
      />
      <TokenAvatar
        src={quoteLogo}
        symbol={quoteSymbol}
        size={quoteSize}
        className="ring-2 ring-surface"
      />
    </span>
  );
}
