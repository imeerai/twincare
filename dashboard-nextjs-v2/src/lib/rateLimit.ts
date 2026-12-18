/**
 * Sliding-window limiter, in memory (one dashboard process). `hit` returns false once a key has used its budget.
 * Used by src/proxy.ts, so every page and API call passes through it before any work is done.
 */
const buckets = new Map<string, number[]>();

export function hit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 2000) for (const [k, v] of buckets) if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
  return true;
}

/** Budget per path class, per client: [max calls, window]. The costly or secret-guarding routes are the strictest. */
export function limitFor(pathname: string, method = "GET"): { name: string; max: number; windowMs: number } {
  if (pathname === "/api/login" && method === "POST") return { name: "login", max: 10, windowMs: 10 * 60_000 };
  if (pathname === "/api/ask") return { name: "ask", max: 8, windowMs: 60_000 };
  if (pathname.startsWith("/api/")) return { name: "api", max: 120, windowMs: 60_000 };
  return { name: "page", max: 300, windowMs: 60_000 };
}

/** Client key. Next.js appends the socket address as the LAST x-forwarded-for entry, so that one cannot be spoofed by the caller. */
export function clientKey(h: Headers): string {
  const last = (h.get("x-forwarded-for") ?? "").split(",").pop()?.trim() || "local";
  return `${h.get("cf-connecting-ip") ?? ""}|${last}`;
}
