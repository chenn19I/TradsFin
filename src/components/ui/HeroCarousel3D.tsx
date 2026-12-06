"use client";

import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PositionValuation } from "@/core/types";
import { formatPct, formatUsd } from "@/lib/format";
import { GradeBadge } from "./GradeBadge";
import { HeroVaultStage } from "./HeroVaultStage";
import { TiltStage } from "./TiltStage";
import { TokenAvatar } from "./TokenAvatar";

interface HeroCarousel3DProps {
  positions: PositionValuation[];
  onSelectMint: (mint: string) => void;
}

type SlideItem =
  | { kind: "vault"; id: string }
  | { kind: "position"; id: string; pos: PositionValuation };

function MiniVaultPeekCard() {
  return (
    <div className="jelly-emerald relative flex h-[196px] w-[240px] flex-col items-center justify-center overflow-hidden rounded-[28px] border border-white/20 p-5 select-none">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 left-4 right-4 h-24 rounded-full opacity-40"
        style={{
          background:
            "radial-gradient(ellipse at 50% 35%, rgba(255,255,255,0.45), transparent 70%)",
        }}
      />
      <img
        src="/brand/tradsfin-mark.png"
        alt="TradsFin Crest"
        width={84}
        height={84}
        className="drop-shadow-[0_12px_20px_rgba(0,0,0,0.45)]"
      />
      <p className="mt-2 font-mono text-[11px] font-semibold tracking-wider text-white/75 uppercase">
        Liquidity Vault
      </p>
    </div>
  );
}

function SpotlightPositionCard({
  pos,
  compactPeek = false,
}: {
  pos: PositionValuation;
  compactPeek?: boolean;
}) {
  return (
    <div
      className={`jelly-emerald relative flex flex-col justify-between overflow-hidden rounded-[28px] border border-white/20 p-5 text-left select-none ${
        compactPeek ? "h-[196px] w-[240px]" : "h-[214px] w-[274px]"
      }`}
    >
      {/* Top glass specular reflection curve */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-8 -top-12 h-36 w-48 rotate-12 rounded-full opacity-35"
        style={{
          background:
            "radial-gradient(ellipse at 50% 45%, rgba(255,255,255,0.52), transparent 70%)",
        }}
      />

      <div className="relative flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="shrink-0 rounded-full bg-white/15 p-0.5 ring-1 ring-white/25">
            <TokenAvatar src={pos.logoUrl} symbol={pos.symbol} size={36} />
          </div>
          <div className="min-w-0">
            <span className="title-chunky block truncate text-[21px] text-white">
              {pos.symbol}
            </span>
            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-white/80 tabular-nums">
              <span className="truncate">{formatUsd(pos.priceUsd)}</span>
              {typeof pos.priceChange24hPct === "number" && (
                <span className="shrink-0 rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {pos.priceChange24hPct >= 0 ? "+" : ""}
                  {pos.priceChange24hPct.toFixed(1)}%
                </span>
              )}
            </div>
          </div>
        </div>
        <GradeBadge grade={pos.confidence.grade} compact />
      </div>

      <div className="relative">
        <p className="text-[11px] text-white/70">Exit floor</p>
        <p className="mt-0.5 font-mono text-[26px] font-bold text-white tabular-nums">
          {formatUsd(pos.exitValueLowUsd, { compact: true })}
        </p>
        <p className="mt-1 truncate font-mono text-[12px] text-white/80 tabular-nums">
          {compactPeek
            ? `Mark ${formatUsd(pos.markValueUsd, { compact: true })} · −${formatPct(pos.haircutPct, 1)}`
            : `Mark ${formatUsd(pos.markValueUsd, { compact: true })} · −${formatPct(pos.haircutPct, 1)} · ${pos.daysToExitLabel}`}
        </p>
      </div>
    </div>
  );
}

/**
 * True 3D Coverflow / Stacked Deck Hero Carousel:
 * Left & right cards peek in 3D perspective and spring smoothly into center focus.
 */
export function HeroCarousel3D({
  positions,
  onSelectMint,
}: HeroCarousel3DProps) {
  const prefersReduced = useReducedMotion();
  const [activeIdx, setActiveIdx] = useState(0);

  const spotlight = positions.slice(0, 3);
  const slides: SlideItem[] = [
    { kind: "vault", id: "vault-home" },
    ...spotlight.map((pos) => ({ kind: "position" as const, id: pos.mint, pos })),
  ];

  const total = slides.length;
  const current = activeIdx % total;
  const prevIdx = (current - 1 + total) % total;
  const nextIdx = (current + 1) % total;

  const prevSlide = slides[prevIdx];
  const currentSlide = slides[current];
  const nextSlide = slides[nextIdx];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + total) % total);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % total);
    }
  };

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Liquidity vault and top slippage positions"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="relative flex w-full max-w-[620px] flex-col items-center gap-2 outline-none"
    >
      <div className="relative flex h-[252px] w-full items-center justify-center [perspective:1200px]">
        {/* Ambient radial emerald glow behind active slide */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-48 w-64 rounded-full bg-forest-glow/20 blur-3xl"
        />

        {/* Left Navigation Orb */}
        <button
          type="button"
          aria-label="Previous 3D slide"
          onClick={() => setActiveIdx((i) => (i - 1 + total) % total)}
          className="jelly-orb z-30 grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-text"
        >
          <ChevronLeft className="size-4" />
        </button>

        {/* 3D Coverflow Viewport */}
        <div className="relative flex h-full flex-1 items-center justify-center [transform-style:preserve-3d]">
          {/* Previous Peeking Card (Desktop / Tablet) */}
          {total > 1 && prevSlide && (
            <motion.button
              key={`left-${prevSlide.id}-${current}`}
              type="button"
              aria-label="Bring previous card to focus"
              onClick={() => setActiveIdx(prevIdx)}
              initial={prefersReduced ? false : { opacity: 0.35, scale: 0.72 }}
              animate={{
                x: -176,
                scale: 0.76,
                rotateY: prefersReduced ? 0 : 22,
                opacity: 0.56,
              }}
              whileHover={prefersReduced ? undefined : { opacity: 0.84, scale: 0.8 }}
              transition={{ type: "spring", stiffness: 260, damping: 26 }}
              className="absolute z-10 hidden cursor-pointer sm:block"
            >
              {prevSlide.kind === "vault" ? (
                <MiniVaultPeekCard />
              ) : (
                <SpotlightPositionCard pos={prevSlide.pos} compactPeek />
              )}
            </motion.button>
          )}

          {/* Active Center Stage */}
          <motion.div
            key={`center-${currentSlide.id}`}
            initial={prefersReduced ? false : { opacity: 0.65, scale: 0.9 }}
            animate={{ x: 0, scale: 1, rotateY: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            className="relative z-20 flex items-center justify-center"
          >
            <TiltStage
              showGlare={currentSlide.kind === "position"}
              className="h-[244px] w-[280px] sm:w-[320px]"
            >
              {currentSlide.kind === "vault" ? (
                <HeroVaultStage
                  positions={positions}
                  onSelectMint={onSelectMint}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectMint(currentSlide.pos.mint)}
                  className="cursor-pointer transition active:scale-[0.98]"
                >
                  <SpotlightPositionCard pos={currentSlide.pos} />
                </button>
              )}
            </TiltStage>
          </motion.div>

          {/* Next Peeking Card (Desktop / Tablet) */}
          {total > 2 && nextSlide && (
            <motion.button
              key={`right-${nextSlide.id}-${current}`}
              type="button"
              aria-label="Bring next card to focus"
              onClick={() => setActiveIdx(nextIdx)}
              initial={prefersReduced ? false : { opacity: 0.35, scale: 0.72 }}
              animate={{
                x: 176,
                scale: 0.76,
                rotateY: prefersReduced ? 0 : -22,
                opacity: 0.56,
              }}
              whileHover={prefersReduced ? undefined : { opacity: 0.84, scale: 0.8 }}
              transition={{ type: "spring", stiffness: 260, damping: 26 }}
              className="absolute z-10 hidden cursor-pointer sm:block"
            >
              {nextSlide.kind === "vault" ? (
                <MiniVaultPeekCard />
              ) : (
                <SpotlightPositionCard pos={nextSlide.pos} compactPeek />
              )}
            </motion.button>
          )}
        </div>

        {/* Right Navigation Orb */}
        <button
          type="button"
          aria-label="Next 3D slide"
          onClick={() => setActiveIdx((i) => (i + 1) % total)}
          className="jelly-orb z-30 grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-text"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      {/* Minimal Slide Indicators */}
      <div className="flex items-center gap-1.5">
        {slides.map((s, idx) => (
          <button
            key={s.id}
            type="button"
            aria-label={`Slide ${idx + 1}`}
            onClick={() => setActiveIdx(idx)}
            className={`h-1.5 cursor-pointer rounded-full transition-all ${
              current === idx
                ? "w-6 bg-forest-glow"
                : "w-1.5 bg-line hover:bg-muted"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
