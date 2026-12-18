import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Dashboard login: Google-Authenticator code (TOTP, RFC 6238) + optional reCAPTCHA, at most MAX_SESSIONS active sessions.
 *
 *  - The shared secret lives only in .env.local (TWINCARE_TOTP_SECRET). No secret = login is off (development default).
 *  - A code can be used ONCE: after a login the server remembers the 30-second step and refuses that step and every older one,
 *    so one code can never open two windows.
 *  - Sessions are random 256-bit cookies (only the hash is stored), bound to the browser's user-agent, valid 12 h, and a
 *    session is released by signing out or when it expires. When all slots are taken the next login is refused.
 */
export const AUTH_COOKIE = "tc_session";
export const MAX_SESSIONS = Math.max(1, Number(process.env.TWINCARE_MAX_SESSIONS) || 3);
export const SESSION_TTL_MS = 12 * 3_600_000;
export const STEP_S = 30;

const DIR = path.join(process.cwd(), ".twincare");
const FILE = path.join(DIR, "auth.json");

interface Session { id: string; sh: string; uaHash: string; name: string; createdAt: number; lastSeen: number }
interface Store { lastStep: number; sessions: Session[] }

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const rand = (n: number) => crypto.randomBytes(n).toString("base64url");
const safeEq = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const authEnabled = () => !!process.env.TWINCARE_TOTP_SECRET?.trim();
/** reCAPTCHA is enforced when the server holds the secret key. */
export const captchaEnabled = () => !!process.env.RECAPTCHA_SECRET_KEY?.trim();

function load(): Store {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, "utf8")) as Store;
    return { lastStep: Number(s.lastStep) || 0, sessions: Array.isArray(s.sessions) ? s.sessions : [] };
  } catch {
    return { lastStep: 0, sessions: [] };
  }
}
function save(s: Store) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
const live = (s: Store, now: number) => (s.sessions = s.sessions.filter((x) => now - x.createdAt < SESSION_TTL_MS));

// ---- TOTP (RFC 6238, HMAC-SHA1, 6 digits, 30 s) ----------------------------------------------------------------------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Decode(s: string): Buffer {
  let bits = 0;
  let val = 0;
  const out: number[] = [];
  for (const ch of s.toUpperCase().replace(/[\s=-]/g, "")) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("bad base32");
    val = (val << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function base32Encode(b: Buffer): string {
  let bits = 0;
  let val = 0;
  let out = "";
  for (const byte of b) {
    val = (val << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(val >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return bits ? out + B32[(val << (5 - bits)) & 31] : out;
}

export function totpAt(secret: string, step: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/** The step the code belongs to (allowing one step of clock drift either way), or null. */
export function matchStep(code: string, secret: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = Math.floor(now / 1000 / STEP_S);
  let found: number | null = null;
  for (const st of [cur - 1, cur, cur + 1]) if (safeEq(totpAt(secret, st), code)) found = st; // no early exit: constant work
  return found;
}

// ---- Login / sessions ---------------------------------------------------------------------------------------------------
export type LoginResult = { ok: true; cookie: string } | { ok: false; reason: "invalid" | "used" | "full" | "config" };

export function login(code: string, userAgent: string, name: string, now = Date.now()): LoginResult {
  const secret = process.env.TWINCARE_TOTP_SECRET?.trim();
  if (!secret) return { ok: false, reason: "config" };
  let step: number | null;
  try {
    step = matchStep(code, secret, now);
  } catch {
    return { ok: false, reason: "config" };
  }
  if (step === null) return { ok: false, reason: "invalid" };
  const s = load();
  if (step <= s.lastStep) return { ok: false, reason: "used" };
  s.lastStep = step; // burned even if the slots turn out to be full
  live(s, now);
  if (s.sessions.length >= MAX_SESSIONS) {
    save(s);
    return { ok: false, reason: "full" };
  }
  const id = rand(6);
  const secretCookie = rand(32);
  s.sessions.push({ id, sh: sha(secretCookie), uaHash: sha(userAgent), name, createdAt: now, lastSeen: now });
  save(s);
  return { ok: true, cookie: `${id}.${secretCookie}` };
}

const parse = (cookie?: string) => {
  if (!cookie || cookie.length > 120) return null;
  const dot = cookie.indexOf(".");
  return dot < 1 ? null : { id: cookie.slice(0, dot), secret: cookie.slice(dot + 1) };
};

export function verifyAuth(cookie: string | undefined, userAgent: string, now = Date.now()): boolean {
  const c = parse(cookie);
  if (!c) return false;
  const s = load();
  const x = s.sessions.find((y) => y.id === c.id);
  if (!x || now - x.createdAt >= SESSION_TTL_MS || !safeEq(x.sh, sha(c.secret)) || !safeEq(x.uaHash, sha(userAgent))) return false;
  if (now - x.lastSeen > 60_000) {
    x.lastSeen = now;
    save(s);
  }
  return true;
}

export function logout(cookie: string | undefined): void {
  const c = parse(cookie);
  if (!c) return;
  const s = load();
  const n = s.sessions.length;
  s.sessions = s.sessions.filter((y) => y.id !== c.id);
  if (s.sessions.length !== n) save(s);
}

export function slots(now = Date.now()): { used: number; max: number } {
  const s = load();
  return { used: live(s, now).length, max: MAX_SESSIONS };
}

/** Phones and tablets must come in through the owner's QR code, never through this login. */
export const isMobileUA = (ua: string) => /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua);

/** Google reCAPTCHA check. `f` is injectable so it can be tested without the network. */
export async function verifyCaptcha(token: string, ip: string, f: typeof fetch = fetch): Promise<boolean> {
  const secret = process.env.RECAPTCHA_SECRET_KEY?.trim();
  if (!secret) return true; // captcha not configured
  if (!token || token.length > 4000) return false;
  try {
    const res = await f("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    return ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    return false; // fail closed
  }
}
