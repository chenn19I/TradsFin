"use client";

import React, { useState } from "react";
import { ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { DEFAULT_ASSUMPTIONS } from "@/core/config";
import { useTradsFin } from "@/components/providers/TradsFinProvider";

interface SliderRowProps {
  label: string;
  valueLabel: string;
  defaultLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
}

function SliderRow({
  label,
  valueLabel,
  defaultLabel,
  min,
  max,
  step,
  value,
  onChange,
}: SliderRowProps) {
  return (
    <div className="space-y-1.5 rounded-[18px] bg-fill p-3.5">
      <div className="flex items-center justify-between gap-2 text-[13px]">
        <span className="font-semibold text-text">{label}</span>
        <span className="font-mono font-semibold text-forest-ink tabular-nums">
          {valueLabel}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="h-1.5 w-full cursor-pointer accent-forest"
      />
      <div className="flex justify-end font-mono text-[10px] text-muted">
        Default {defaultLabel}
      </div>
    </div>
  );
}

/**
 * Compact collapsible assumptions bar — starts collapsed so tables stay above the fold.
 */
export function AssumptionsPanel() {
  const { assumptions, setAssumptions, resetAssumptions } = useTradsFin();
  const [open, setOpen] = useState(false);

  const isModified =
    assumptions.participationRate !== DEFAULT_ASSUMPTIONS.participationRate ||
    assumptions.maxImpact !== DEFAULT_ASSUMPTIONS.maxImpact ||
    assumptions.defaultFee !== DEFAULT_ASSUMPTIONS.defaultFee ||
    assumptions.kMultiplier !== DEFAULT_ASSUMPTIONS.kMultiplier ||
    assumptions.volumeHaircut !== DEFAULT_ASSUMPTIONS.volumeHaircut ||
    assumptions.minLiquidityUsd !== DEFAULT_ASSUMPTIONS.minLiquidityUsd;

  return (
    <section className="card px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted">
          <span className="font-sans text-[12px] font-semibold text-text">
            Assumptions
          </span>
          <span className="rounded-full bg-fill px-2.5 py-0.5">
            p {(assumptions.participationRate * 100).toFixed(0)}%
          </span>
          <span className="rounded-full bg-fill px-2.5 py-0.5">
            I_max {(assumptions.maxImpact * 100).toFixed(1)}%
          </span>
          <span className="rounded-full bg-fill px-2.5 py-0.5">
            Fee {(assumptions.defaultFee * 100).toFixed(2)}%
          </span>
          <span className="hidden rounded-full bg-fill px-2.5 py-0.5 sm:inline">
            k {assumptions.kMultiplier.toFixed(2)}×
          </span>
          <span className="hidden rounded-full bg-fill px-2.5 py-0.5 md:inline">
            Haircut {(assumptions.volumeHaircut * 100).toFixed(0)}%
          </span>
          <span className="hidden rounded-full bg-fill px-2.5 py-0.5 md:inline">
            Min TVL ${assumptions.minLiquidityUsd.toLocaleString("en-US")}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isModified && (
            <button
              type="button"
              onClick={resetAssumptions}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-fill px-3 text-[12px] font-semibold text-muted transition hover:text-text"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              Reset
            </button>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition ${
              open
                ? "bg-forest-tint text-forest-ink"
                : "bg-fill text-text hover:bg-line"
            }`}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            Tune
            <ChevronDown
              className={`size-3.5 transition-transform ${
                open ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-3.5 grid gap-3 border-t border-line-soft pt-3.5 sm:grid-cols-2 lg:grid-cols-3">
          <SliderRow
            label="Volume participation (p)"
            valueLabel={`${(assumptions.participationRate * 100).toFixed(0)}%`}
            defaultLabel={`${(DEFAULT_ASSUMPTIONS.participationRate * 100).toFixed(0)}%`}
            min={0.01}
            max={0.5}
            step={0.01}
            value={assumptions.participationRate}
            onChange={(v) =>
              setAssumptions((prev) => ({ ...prev, participationRate: v }))
            }
          />
          <SliderRow
            label="Max target impact (I_max)"
            valueLabel={`${(assumptions.maxImpact * 100).toFixed(1)}%`}
            defaultLabel={`${(DEFAULT_ASSUMPTIONS.maxImpact * 100).toFixed(1)}%`}
            min={0.005}
            max={0.15}
            step={0.005}
            value={assumptions.maxImpact}
            onChange={(v) =>
              setAssumptions((prev) => ({ ...prev, maxImpact: v }))
            }
          />
          <SliderRow
            label="Fallback DEX fee (f)"
            valueLabel={`${(assumptions.defaultFee * 100).toFixed(2)}%`}
            defaultLabel={`${(DEFAULT_ASSUMPTIONS.defaultFee * 100).toFixed(2)}%`}
            min={0}
            max={0.02}
            step={0.0005}
            value={assumptions.defaultFee}
            onChange={(v) =>
              setAssumptions((prev) => ({ ...prev, defaultFee: v }))
            }
          />
          <SliderRow
            label="Square-root multiplier (k)"
            valueLabel={`${assumptions.kMultiplier.toFixed(2)}×`}
            defaultLabel={`${DEFAULT_ASSUMPTIONS.kMultiplier.toFixed(2)}×`}
            min={0.25}
            max={3.0}
            step={0.05}
            value={assumptions.kMultiplier}
            onChange={(v) =>
              setAssumptions((prev) => ({ ...prev, kMultiplier: v }))
            }
          />
          <SliderRow
            label="Wash-trade volume haircut (h)"
            valueLabel={`${(assumptions.volumeHaircut * 100).toFixed(0)}%`}
            defaultLabel={`${(DEFAULT_ASSUMPTIONS.volumeHaircut * 100).toFixed(0)}%`}
            min={0}
            max={0.75}
            step={0.05}
            value={assumptions.volumeHaircut}
            onChange={(v) =>
              setAssumptions((prev) => ({ ...prev, volumeHaircut: v }))
            }
          />
          <SliderRow
            label="Min pool liquidity gate"
            valueLabel={`$${assumptions.minLiquidityUsd.toLocaleString("en-US")}`}
            defaultLabel={`$${DEFAULT_ASSUMPTIONS.minLiquidityUsd.toLocaleString("en-US")}`}
            min={500}
            max={50000}
            step={500}
            value={assumptions.minLiquidityUsd}
            onChange={(v) =>
              setAssumptions((prev) => ({ ...prev, minLiquidityUsd: v }))
            }
          />
        </div>
      )}
    </section>
  );
}
