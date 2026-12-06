"use client";

import React from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Info,
  ShieldAlert,
} from "lucide-react";
import type { ConfidenceGradeLetter } from "@/core/types";

interface GradeBadgeProps {
  grade: ConfidenceGradeLetter;
  score?: number;
  compact?: boolean;
}

const GRADE_STYLES: Record<
  ConfidenceGradeLetter,
  {
    bgVar: string;
    inkVar: string;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  A: {
    bgVar: "var(--grade-a-bg)",
    inkVar: "var(--grade-a-ink)",
    label: "Grade A",
    Icon: CheckCircle2,
  },
  B: {
    bgVar: "var(--grade-b-bg)",
    inkVar: "var(--grade-b-ink)",
    label: "Grade B",
    Icon: Info,
  },
  C: {
    bgVar: "var(--grade-c-bg)",
    inkVar: "var(--grade-c-ink)",
    label: "Grade C",
    Icon: AlertTriangle,
  },
  D: {
    bgVar: "var(--grade-d-bg)",
    inkVar: "var(--grade-d-ink)",
    label: "Grade D",
    Icon: ShieldAlert,
  },
  GATED: {
    bgVar: "var(--grade-gated-bg)",
    inkVar: "var(--grade-gated-ink)",
    label: "Insufficient data",
    Icon: Ban,
  },
};

export function GradeBadge({ grade, score, compact = false }: GradeBadgeProps) {
  const cfg = GRADE_STYLES[grade];
  const { Icon } = cfg;

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-tight tabular-nums"
      style={{ backgroundColor: cfg.bgVar, color: cfg.inkVar }}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>{compact ? (grade === "GATED" ? "Gated" : grade) : cfg.label}</span>
      {typeof score === "number" && grade !== "GATED" && !compact && (
        <span className="opacity-70">· {score}</span>
      )}
    </span>
  );
}
