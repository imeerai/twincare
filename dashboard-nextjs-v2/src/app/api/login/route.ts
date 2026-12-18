import { AUTH_COOKIE, SESSION_TTL_MS, authEnabled, captchaEnabled, isMobileUA, login, logout, slots, verifyAuth, verifyCaptcha } from "@/lib/auth";
import { describeUA, isSameOriginCall, recordFail, tooManyFails } from "@/lib/pairing";
import { clientKey } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
const NO_STORE = { "cache-control": "no-store" };

/** Public: is login on, and is this browser signed in? (Slot counts are only given to signed-in browsers.) */
export async function GET(req: Request) {
  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)tc_session=([^;]+)/)?.[1];
  const signedIn = authEnabled() && verifyAuth(cookie, req.headers.get("user-agent") ?? "");
  return Response.json({ enabled: authEnabled(), signedIn, ...(signedIn ? slots() : {}) }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  if (!authEnabled()) return Response.json({ error: "Login is not set up on this server." }, { status: 404 });
  if (!isSameOriginCall(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  const ua = req.headers.get("user-agent") ?? "";
  if (isMobileUA(ua)) return Response.json({ error: "mobile", message: "Phones and tablets open TwinCare by scanning the QR code on the computer." }, { status: 403 });

  const key = clientKey(req.headers);
  if (tooManyFails(`login:${key}`, 8) || tooManyFails("login:all", 40)) return Response.json({ error: "locked", message: "Too many wrong attempts. Try again in 10 minutes." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as { code?: unknown; captcha?: unknown };
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  const captcha = typeof body.captcha === "string" ? body.captcha : "";

  // Captcha first: it is the cheap bot filter, and a code is never burned by a bot.
  if (captchaEnabled() && !(await verifyCaptcha(captcha, key.split("|")[0]))) {
    return Response.json({ error: "captcha", message: "Please tick \"I'm not a robot\" and try again." }, { status: 400 });
  }

  const r = login(code, ua, describeUA(ua));
  if (!r.ok) {
    if (r.reason === "invalid") {
      recordFail(`login:${key}`);
      recordFail("login:all");
    }
    const msg = {
      invalid: "That code is wrong or expired.",
      used: "That code was already used. Wait for the next one (it changes every 30 seconds).",
      full: "All login slots are in use. Sign out on another window, then try the next code.",
      config: "Login is not configured correctly on the server.",
    }[r.reason];
    return Response.json({ error: r.reason, message: msg }, { status: r.reason === "full" ? 409 : r.reason === "config" ? 500 : 401, headers: NO_STORE });
  }
  const secure = req.headers.get("x-forwarded-proto") === "https" ? "; Secure" : "";
  return Response.json({ ok: true }, { headers: { ...NO_STORE, "set-cookie": `${AUTH_COOKIE}=${r.cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}` } });
}

export async function DELETE(req: Request) {
  if (!isSameOriginCall(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  logout(req.headers.get("cookie")?.match(/(?:^|;\s*)tc_session=([^;]+)/)?.[1]);
  return Response.json({ ok: true }, { headers: { ...NO_STORE, "set-cookie": `${AUTH_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` } });
}
