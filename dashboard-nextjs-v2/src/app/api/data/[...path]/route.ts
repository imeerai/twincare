import { NextResponse } from "next/server";

/**
 * Server-side relay to the read-only AWS API. The browser only ever talks to this route,
 * so the AWS URL (and the optional API key) never ship to the client, and the login /
 * pairing gate in proxy.ts protects the data too. GET only, three fixed paths.
 */
export const dynamic = "force-dynamic";

const ALLOWED = new Set(["reading/latest", "reading/history", "analysis/latest"]);
const ALLOWED_QUERY = new Set(["device_id", "start", "end", "limit"]);

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const route = path.join("/");
  if (!ALLOWED.has(route)) return NextResponse.json({ error: "not found" }, { status: 404 });

  const base = (process.env.API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/+$/, "");
  if (!base) return NextResponse.json({ error: "API base URL is not configured" }, { status: 500 });

  const inUrl = new URL(req.url);
  const q = new URLSearchParams();
  for (const [k, v] of inUrl.searchParams) if (ALLOWED_QUERY.has(k) && v.length <= 64) q.set(k, v);

  const headers: Record<string, string> = { accept: "application/json" };
  const key = process.env.TWINCARE_API_KEY?.trim();
  if (key) headers["x-api-key"] = key;

  try {
    const r = await fetch(`${base}/${route}?${q}`, { headers, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const body = await r.text();
    return new NextResponse(body, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "upstream unreachable" }, { status: 502 });
  }
}
