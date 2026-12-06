import { RWA_MINTS } from "./config";
import type { RwaMarketStatus } from "./types";

const US_MARKET_HOLIDAYS_2026 = new Set([
  "2026-01-01",
  "2026-01-19",
  "2026-02-16",
  "2026-04-03",
  "2026-05-25",
  "2026-06-19",
  "2026-07-03",
  "2026-09-07",
  "2026-11-26",
  "2026-12-25",
]);

function getNewYorkParts(date: Date): {
  isoDate: string;
  weekday: string;
  hour: number;
  minute: number;
} {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const rawHour = Number(map.hour ?? "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute ?? "0");
  const isoDate = `${map.year}-${map.month}-${map.day}`;

  return {
    isoDate,
    weekday: map.weekday ?? "Mon",
    hour,
    minute,
  };
}

/**
 * Evaluates whether an on-chain tokenized RWA asset's underlying TradFi reference
 * market (NYSE / NASDAQ / US Treasury desk) is currently open, extended, or closed.
 */
export function getRwaMarketStatus(
  mint: string,
  nowIso: string,
  isRwaOverride?: boolean
): RwaMarketStatus {
  const meta = RWA_MINTS[mint];
  if (!meta && !isRwaOverride) {
    return {
      isRwa: false,
      status: "CRYPTO_24_7",
      flagText: null,
    };
  }

  const assetClass = meta?.assetClass ?? "treasury";
  const marketLabel = meta?.marketLabel ?? "US Reference Market Hours (ET)";
  const date = new Date(nowIso);
  const { isoDate, weekday, hour, minute } = getNewYorkParts(
    Number.isNaN(date.getTime()) ? new Date() : date
  );

  const isWeekend = weekday === "Sat" || weekday === "Sun";
  const isHoliday = US_MARKET_HOLIDAYS_2026.has(isoDate);
  const minsSinceMidnight = hour * 60 + minute;

  if (isWeekend || isHoliday) {
    return {
      isRwa: true,
      assetClass,
      marketLabel,
      status: "CLOSED",
      flagText: `Reference market closed (${weekday} · ${marketLabel}) — DEX pool liquidity may thin and decouple from NAV`,
    };
  }

  // Regular NYSE/NASDAQ session: 09:30 (570) - 16:00 (960)
  if (minsSinceMidnight >= 570 && minsSinceMidnight < 960) {
    return {
      isRwa: true,
      assetClass,
      marketLabel,
      status: "OPEN",
      flagText: `Reference market open (${marketLabel})`,
    };
  }

  // Extended hours: 04:00 (240) - 09:30 (570) or 16:00 (960) - 20:00 (1200)
  if (
    (minsSinceMidnight >= 240 && minsSinceMidnight < 570) ||
    (minsSinceMidnight >= 960 && minsSinceMidnight < 1200)
  ) {
    return {
      isRwa: true,
      assetClass,
      marketLabel,
      status: "EXTENDED",
      flagText: `Reference market in extended hours (${marketLabel}) — primary issuer redemptions paused`,
    };
  }

  return {
    isRwa: true,
    assetClass,
    marketLabel,
    status: "CLOSED",
    flagText: `Reference market closed (overnight ET · ${marketLabel}) — on-chain liquidity only`,
  };
}
