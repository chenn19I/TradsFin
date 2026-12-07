"use client";

import React from "react";

export const CHART_TOOLTIP_STYLE = {
  contentStyle: {
    backgroundColor: "var(--raised)",
    borderColor: "var(--line)",
    borderRadius: "14px",
    fontSize: "12px",
    color: "var(--text)",
    boxShadow: "0 12px 28px -10px rgba(0, 0, 0, 0.35)",
  } satisfies React.CSSProperties,
  labelStyle: {
    color: "var(--muted)",
    fontWeight: 600,
    marginBottom: "4px",
  } satisfies React.CSSProperties,
  itemStyle: {
    color: "var(--text)",
    fontFamily: "var(--font-mono)",
  } satisfies React.CSSProperties,
};
