import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, isOwnerRequest, verifySession } from "@/lib/pairing";
import { AUTH_COOKIE, authEnabled, verifyAuth } from "@/lib/auth";
import { clientKey, hit, limitFor } from "@/lib/rateLimit";

/**
 * Gate for the whole app. The PC running it (localhost) is the owner. Anyone else, e.g. through the Cloudflare
 * tunnel or the Wi-Fi address, needs a device cookie that was issued by scanning a single-use QR code.
 */
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
} as const;

// Reachable without logging in: the login page and its API, the paired-device handshake, and static files.
const OPEN = /^\/(_next\/|logo\.svg$|favicon\.ico$|icon\.svg$|apple-icon\.png$|login$|api\/login$|pair$)/;

const DENIED_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TwinCare</title>
<body style="font:16px system-ui;margin:0;min-height:100vh;display:grid;place-items:center;background:#eef3ee;color:#16261b"><main style="max-width:380px;padding:24px;text-align:center">
<h1 style="font-size:20px">This device isn't paired</h1><p style="color:#4a5f50">Open TwinCare on the computer that runs it, click the Device card in the left sidebar and scan the QR code with this device.</p></main>`;

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const owner = isOwnerRequest(req.headers);
  const res = (r: NextResponse) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
    if (!pathname.startsWith("/_next/")) r.headers.set("Cache-Control", "no-store"); // a revoked phone must not reopen the dashboard from its cache
    return r;
  };

  // Rate limit first, before any other work: a flood is answered cheaply.
  const lim = limitFor(pathname, req.method);
  if (!hit(`${lim.name}:${clientKey(req.headers)}`, lim.max, lim.windowMs)) {
    return res(NextResponse.json({ error: "Too many requests. Slow down." }, { status: 429, headers: { "retry-after": String(Math.ceil(lim.windowMs / 1000)) } }));
  }

  // Owner-only management API: never reachable from a tunnel, even with a valid device cookie.
  if (pathname.startsWith("/api/pair") && !owner) return res(NextResponse.json({ error: "forbidden" }, { status: 403 }));
  const ua = req.headers.get("user-agent") ?? "";

  if (authEnabled()) {
    // Login is on: everyone (the owner's PC included) needs a signed-in session, except phones paired through the QR code.
    if (OPEN.test(pathname)) return res(NextResponse.next());
    if (verifyAuth(req.cookies.get(AUTH_COOKIE)?.value, ua)) return res(NextResponse.next());
    if (!pathname.startsWith("/api/pair") && verifySession(req.cookies.get(COOKIE)?.value, ua)) return res(NextResponse.next());
    if (pathname.startsWith("/api/")) return res(NextResponse.json({ error: "login required" }, { status: 401 }));
    return res(NextResponse.redirect(new URL("/login", req.url)));
  }

  if (owner || pathname === "/pair") return res(NextResponse.next());

  if (verifySession(req.cookies.get(COOKIE)?.value, ua)) return res(NextResponse.next());

  if (pathname.startsWith("/api/")) return res(NextResponse.json({ error: "device not paired" }, { status: 401 }));
  return res(new NextResponse(DENIED_HTML, { status: 401, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }));
}
