"use client";

import React from "react";
import { ExternalLink } from "lucide-react";

/**
 * CoinGecko API Attribution Badge & Links per official CoinGecko Brand & API Attribution Guide:
 * - Visible legible text >= 12px ("Data powered by CoinGecko")
 * - Direct links to coingecko.com/en/api and geckoterminal.com
 */
export function CoinGeckoAttribution({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted ${
        compact ? "" : "rounded-full bg-fill px-3.5 py-1.5"
      }`}
    >
      <span className="inline-block size-2 rounded-full bg-forest-glow" aria-hidden="true" />
      <span>Data powered by</span>
      <a
        href="https://www.coingecko.com/en/api"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-0.5 font-semibold text-text underline decoration-line underline-offset-2 hover:text-forest-ink"
      >
        CoinGecko
        <ExternalLink className="size-3" aria-hidden="true" />
      </a>
      <span className="text-faint">·</span>
      <a
        href="https://www.geckoterminal.com"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-0.5 font-medium text-muted underline decoration-line underline-offset-2 hover:text-text"
      >
        GeckoTerminal
        <ExternalLink className="size-3" aria-hidden="true" />
      </a>
    </div>
  );
}
