"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { HelpCircle, X } from "lucide-react";
import type { ProvenanceEntry } from "@/core/types";
import { formatTimestampUtc } from "@/lib/format";

interface ProvenancePopoverProps {
  entry?: ProvenanceEntry | null;
  label?: string;
}

/**
 * Accessible "How is this calculated?" popover exposing source, endpoint,
 * timestamp, exact math formula, and active assumptions for every metric.
 */
export function ProvenancePopover({
  entry,
  label = "How is this calculated?",
}: ProvenancePopoverProps) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const panelId = useId();
  const containerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  if (!entry) return null;

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && containerRef.current && typeof window !== "undefined") {
      const rect = containerRef.current.getBoundingClientRect();
      const panelWidth = 336;
      const overflowsRight = rect.left + panelWidth > window.innerWidth - 16;
      const canAlignRight = rect.right - panelWidth >= 16;
      setAlignRight(overflowsRight && canAlignRight);
    }
    setOpen((v) => !v);
  };

  return (
    <span ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${label}: ${entry.metric}`}
        onClick={handleToggle}
        className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-fill hover:text-text focus-visible:outline-2 focus-visible:outline-forest"
        title={label}
      >
        <HelpCircle className="size-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`Provenance for ${entry.metric}`}
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-7 z-50 w-72 rounded-[20px] border border-line bg-raised p-3.5 text-left text-[12px] text-text shadow-xl sm:w-80 ${
            alignRight ? "right-0" : "left-0"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="font-bold text-text">{entry.metric}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close calculation details"
              className="rounded-full p-0.5 text-muted hover:bg-fill hover:text-text"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <dl className="mt-2.5 space-y-1.5 text-[11px]">
            <div>
              <dt className="font-semibold text-muted">Source</dt>
              <dd className="text-text">{entry.source}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted">Endpoint</dt>
              <dd className="font-mono break-all text-forest-ink">
                {entry.endpoint}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-muted">Captured At</dt>
              <dd className="font-mono text-text">
                {formatTimestampUtc(entry.capturedAt)}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-muted">Formula</dt>
              <dd className="font-mono text-text">{entry.formula}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted">Assumptions</dt>
              <dd className="font-mono text-muted">{entry.assumptionsSummary}</dd>
            </div>
          </dl>
        </div>
      )}
    </span>
  );
}
