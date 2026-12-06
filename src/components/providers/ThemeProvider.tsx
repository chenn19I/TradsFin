"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ThemePreference = "auto" | "light" | "dark";

interface ThemeContextValue {
  preference: ThemePreference;
  cycleTheme: () => void;
  setPreference: (pref: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>("auto");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("tradsfin-theme");
      if (saved === "light" || saved === "dark" || saved === "auto") {
        setPreferenceState(saved);
        if (saved === "auto") {
          document.documentElement.removeAttribute("data-theme");
        } else {
          document.documentElement.setAttribute("data-theme", saved);
        }
      }
    } catch {
      // ignore storage unavailable
    }
  }, []);

  const setPreference = useCallback((pref: ThemePreference) => {
    setPreferenceState(pref);
    try {
      if (pref === "auto") {
        localStorage.removeItem("tradsfin-theme");
        document.documentElement.removeAttribute("data-theme");
      } else {
        localStorage.setItem("tradsfin-theme", pref);
        document.documentElement.setAttribute("data-theme", pref);
      }
    } catch {
      // ignore
    }
  }, []);

  const cycleTheme = useCallback(() => {
    setPreference(
      preference === "auto"
        ? "dark"
        : preference === "dark"
        ? "light"
        : "auto"
    );
  }, [preference, setPreference]);

  return (
    <ThemeContext.Provider value={{ preference, cycleTheme, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
