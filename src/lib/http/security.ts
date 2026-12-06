import type { NextRequest } from "next/server";

const IP_TOKEN_RE = /^[a-fA-F0-9.:]+$/;

/**
 * Extracts caller IP preferring platform-verified proxy headers (Vercel / Nginx)
 * before falling back to X-Forwarded-For and local loopback.
 */
export function getClientIp(req: NextRequest): string {
  const candidates = [
    req.headers.get("x-vercel-forwarded-for"),
    req.headers.get("x-real-ip"),
    req.headers.get("cf-connecting-ip"),
    req.headers.get("x-forwarded-for"),
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const first = raw.split(",")[0]?.trim() ?? "";
    const truncated = first.slice(0, 64);
    if (truncated && IP_TOKEN_RE.test(truncated)) {
      return truncated;
    }
  }

  return "127.0.0.1";
}

/**
 * Strips private API keys, RPC query secrets, and full upstream URLs before
 * returning any upstream error string to HTTP clients.
 */
export function sanitizeServerError(err: unknown, fallback: string): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
      ? err
      : fallback;

  if (!raw || !raw.trim()) return fallback;

  const redacted = raw
    .replace(/([?&](?:api[-_]?key|key|token|secret)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/\bCG-[A-Za-z0-9]{6,}\b/g, "[redacted-key]")
    .replace(/https?:\/\/[^\s]+/gi, "[upstream-endpoint]")
    .trim();

  if (!redacted) return fallback;
  return redacted.length > 180 ? `${redacted.slice(0, 177)}...` : redacted;
}
