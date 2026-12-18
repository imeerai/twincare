import { COOKIE, pairDevice, peekToken, recordFail, tooManyFails } from "@/lib/pairing";

export const dynamic = "force-dynamic";

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="font:16px system-ui;margin:0;min-height:100vh;display:grid;place-items:center;background:#eef3ee;color:#16261b"><main style="max-width:380px;padding:24px;text-align:center">${body}</main>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY" } },
  );
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const who = (req: Request) => req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "local";
const bad = () => page("Link not valid", `<h1 style="font-size:20px">This QR link can't be used</h1><p style="color:#4a5f50">It is expired, already used, or invalid. Ask the owner to show a new QR code on the TwinCare dashboard.</p>`, 403);

/** Step 1: validate the token WITHOUT consuming it and ask for confirmation, so link-preview bots can't burn it. */
export async function GET(req: Request) {
  if (tooManyFails(who(req))) return page("Too many tries", "<h1>Too many attempts</h1><p>Try again in a few minutes.</p>", 429);
  const t = new URL(req.url).searchParams.get("t") ?? "";
  if (!peekToken(t)) {
    recordFail(who(req));
    return bad();
  }
  return page(
    "Pair this device",
    `<h1 style="font-size:20px">Pair this device with TwinCare?</h1><p style="color:#4a5f50">Only continue if you just scanned this code from your own dashboard.</p>
<form method="post"><input type="hidden" name="t" value="${esc(t)}"><button style="font:600 16px system-ui;padding:12px 22px;border:0;border-radius:999px;background:#105133;color:#fff">Pair this device</button></form>`,
  );
}

/** Step 2: consume the token and hand this browser its own secret cookie. */
export async function POST(req: Request) {
  if (tooManyFails(who(req))) return page("Too many tries", "<h1>Too many attempts</h1><p>Try again in a few minutes.</p>", 429);
  const t = String((await req.formData()).get("t") ?? "");
  const r = pairDevice(t, req.headers.get("user-agent") ?? "");
  if (!r.ok) {
    if (r.reason === "invalid") recordFail(who(req));
    return r.reason === "full"
      ? page("Device limit", `<h1 style="font-size:20px">Device limit reached</h1><p style="color:#4a5f50">Ask the owner to remove a device on the dashboard, then scan a new QR code.</p>`, 403)
      : bad();
  }
  // HTTPS through the tunnel (Cloudflare reports the visitor's scheme) => Secure cookie. Plain http (LAN) => not Secure,
  // otherwise the browser would drop it.
  let scheme = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  try {
    const v = req.headers.get("cf-visitor");
    if (v) scheme = JSON.parse(v).scheme ?? scheme;
  } catch {}
  const secure = scheme === "https";
  const res = new Response(null, { status: 303, headers: { location: "/", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  res.headers.append("set-cookie", `${COOKIE}=${r.cookie}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${60 * 60 * 24 * 90}${secure ? "; Secure" : ""}`);
  return res;
}
