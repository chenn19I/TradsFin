"use client";

import React from "react";
import type { PositionValuation } from "@/core/types";
import { TokenAvatar } from "./TokenAvatar";

interface HeroVaultStageProps {
  positions: PositionValuation[];
  onSelectMint: (mint: string) => void;
}

const ORBIT_SLOTS = [
  { pos: "left-4 top-3 sm:left-7 sm:top-4", z: "translateZ(34px)" },
  { pos: "right-4 top-5 sm:right-7 sm:top-5", z: "translateZ(48px)" },
  { pos: "left-6 bottom-3 sm:left-9 sm:bottom-4", z: "translateZ(52px)" },
  { pos: "right-5 bottom-3 sm:right-8 sm:bottom-4", z: "translateZ(28px)" },
] as const;

/**
 * Interactive 3D Liquid-Glass Hero Vault:
 * Sculpted dark forest-emerald jelly dome with specular rim glare, diffused
 * emerald floor shadow, and 4 real orbiting CoinGecko crypto tokens.
 */
export function HeroVaultStage({
  positions,
  onSelectMint,
}: HeroVaultStageProps) {
  const orbiters = [...positions]
    .sort((a, b) => {
      const aLogo = a.logoUrl ? 1 : 0;
      const bLogo = b.logoUrl ? 1 : 0;
      if (aLogo !== bLogo) return bLogo - aLogo;
      return (b.markValueUsd ?? 0) - (a.markValueUsd ?? 0);
    })
    .slice(0, 4);

  return (
    <div className="relative flex h-[236px] w-full max-w-[360px] items-center justify-center [transform-style:preserve-3d]">
      {/* Diffused emerald contact shadow on stage floor */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-2 h-10 w-44 rounded-full bg-forest-glow/25 blur-2xl"
        style={{ transform: "translateZ(-10px)" }}
      />

      {/* Outer faint dashed orbital ring for parallax depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute size-[248px] rounded-full border border-dashed border-forest-glow/20"
        style={{ transform: "translateZ(4px)" }}
      />

      {/* Delicate floating glass orbit ring */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute size-[224px] rounded-full border border-forest/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.3)]"
        style={{ transform: "translateZ(12px)" }}
      />

      {/* Sculpted 3D Liquid-Jelly Forest Glass Medallion */}
      <div
        className="animate-float-slow jelly-emerald relative grid size-[176px] place-items-center overflow-hidden rounded-full border border-white/25"
        style={{ transform: "translateZ(38px)" }}
      >
        {/* Specular dome gloss arc */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 left-3 right-3 h-24 rounded-full opacity-55"
          style={{
            background:
              "radial-gradient(ellipse at 45% 30%, rgba(255, 255, 255, 0.52), transparent 68%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 rounded-full opacity-75"
          style={{
            background:
              "radial-gradient(circle at 35% 30%, rgba(134, 217, 165, 0.3), transparent 65%)",
          }}
        />
        <img
          src="/brand/tradsfin-mark.png"
          alt="TradsFin 3D Crest"
          width={112}
          height={112}
          className="relative select-none drop-shadow-[0_14px_24px_rgba(0,0,0,0.55)]"
        />
      </div>

      {/* 4 Live Orbiting Crypto Coins in Raised Jelly Capsules */}
      {orbiters.map((token, idx) => {
        const slot = ORBIT_SLOTS[idx];
        if (!slot) return null;
        return (
          <button
            key={token.mint}
            type="button"
            title={`${token.symbol} — Inspect depth`}
            aria-label={`Inspect ${token.symbol}`}
            onClick={() => onSelectMint(token.mint)}
            style={{ transform: slot.z }}
            className={`group jelly-orb absolute ${slot.pos} grid size-12 cursor-pointer place-items-center rounded-full p-1`}
          >
            <TokenAvatar
              src={token.logoUrl}
              symbol={token.symbol}
              size={34}
            />
            <span className="pointer-events-none absolute -bottom-5 rounded-full bg-raised/95 px-2 py-0.5 font-mono text-[9px] font-semibold text-text opacity-0 shadow-sm ring-1 ring-line transition group-hover:opacity-100">
              {token.symbol}
            </span>
          </button>
        );
      })}
    </div>
  );
}
