import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Device pairing: one QR code = one device.
 *
 *  - The PC that runs the dashboard (opened as localhost, with no tunnel/proxy headers) is the OWNER. Only the owner
 *    can create QR codes, list devices and revoke them.
 *  - A QR encodes a random single-use token (256 bit, valid 2 min). Only its SHA-256 is stored.
 *  - Scanning it and confirming consumes the token and gives that browser its OWN random secret in an HttpOnly cookie.
 *    The server keeps only the hash of that secret, so a forwarded link is useless (the token is gone) and nothing
 *    in the URL can be replayed.
 *  - Everything else (pages, /api/ask which spends the API key) requires a valid device cookie (see src/proxy.ts).
 *
 * State lives in .twincare/store.json (git-ignored). All reads/writes are synchronous, so each operation is atomic
 * inside the single Node process.
 */

export const COOKIE = "tc_device";
export const TOKEN_TTL_MS = 2 * 60_000;
export const MAX_DEVICES = Math.max(1, Number(process.env.TWINCARE_MAX_DEVICES) || 3);
const MAX_PENDING = 3;
const DIR = path.join(process.cwd(), ".twincare");
const FILE = path.join(DIR, "store.json");

interface Device { id: string; sh: string; name: string; uaHash: string; createdAt: number; lastSeen: number }
interface PendingToken { h: string; exp: number }
interface Store { tokens: PendingToken[]; devices: Device[] }

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const rand = (n: number) => crypto.randomBytes(n).toString("base64url");
const safeEq = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function load(): Store {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, "utf8")) as Store;
    return { tokens: Array.isArray(s.tokens) ? s.tokens : [], devices: Array.isArray(s.devices) ? s.devices : [] };
  } catch {
    return { tokens: [], devices: [] };
  }
}
function save(s: Store) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

// Windows resolves "localhost" to ::1 and reports client addresses as ::1 or ::ffff:127.x.x.x, so normalise before comparing.
const isLoopback = (v: string) => {
  const x = v.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return x === "localhost" || x === "::1" || /^(::ffff:)?127\.\d+\.\d+\.\d+$/.test(x);
};
const hostOnly = (v: string) => v.trim().toLowerCase().replace(/^(\[[^\]]+\]|[^:]+)(:\d+)?$/, "$1");

/**
 * True only for the PC itself: Host is loopback, no Cloudflare/proxy header is present, and any X-Forwarded-*
 * value (which Next.js itself adds from the socket) is loopback too. Tunnel traffic always carries Cf-* headers
 * and a non-loopback client address, so it can never pass.
 */
export function isOwnerRequest(h: Headers): boolean {
  if (!isLoopback(hostOnly(h.get("host") ?? ""))) return false;
  if (["cf-connecting-ip", "cf-ray", "cf-visitor", "cf-ipcountry", "forwarded", "x-real-ip"].some((k) => h.has(k))) return false;
  const xff = h.get("x-forwarded-for");
  if (xff && !xff.split(",").every(isLoopback)) return false;
  const xfh = h.get("x-forwarded-host");
  if (xfh && !xfh.split(",").every((x) => isLoopback(hostOnly(x)))) return false;
  return true;
}

/** CSRF guard for the owner's state-changing calls: only the dashboard's own pages may make them. */
export function isSameOriginCall(h: Headers): boolean {
  const site = h.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = h.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== h.get("host")) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function createPairToken(): { token: string; expiresAt: number } {
  const s = load();
  const now = Date.now();
  s.tokens = s.tokens.filter((t) => t.exp > now).slice(-(MAX_PENDING - 1));
  const token = rand(32);
  const exp = now + TOKEN_TTL_MS;
  s.tokens.push({ h: sha(token), exp });
  save(s);
  return { token, expiresAt: exp };
}

/** Does the token exist and is it fresh? (Does not consume it.) */
export function peekToken(token: string): boolean {
  if (!token || token.length > 100) return false;
  const h = sha(token);
  const now = Date.now();
  return load().tokens.some((t) => t.exp > now && safeEq(t.h, h));
}

export type PairResult = { ok: true; cookie: string } | { ok: false; reason: "invalid" | "full" };

/** Consume the token (single use) and register the calling device. */
export function pairDevice(token: string, userAgent: string): PairResult {
  const s = load();
  const now = Date.now();
  const h = sha(token || "");
  const i = s.tokens.findIndex((t) => t.exp > now && safeEq(t.h, h));
  if (i < 0) return { ok: false, reason: "invalid" };
  s.tokens.splice(i, 1); // consumed even if the device limit rejects it: the owner must show a fresh QR
  if (s.devices.length >= MAX_DEVICES) {
    save(s);
    return { ok: false, reason: "full" };
  }
  const id = rand(6);
  const secret = rand(32);
  s.devices.push({ id, sh: sha(secret), name: describeUA(userAgent), uaHash: sha(userAgent), createdAt: now, lastSeen: now });
  save(s);
  return { ok: true, cookie: `${id}.${secret}` };
}

/** Valid device cookie for this user-agent? Revoked devices fail immediately because the record is gone. */
export function verifySession(cookie: string | undefined, userAgent: string): boolean {
  if (!cookie || cookie.length > 120) return false;
  const dot = cookie.indexOf(".");
  if (dot < 1) return false;
  const id = cookie.slice(0, dot);
  const secret = cookie.slice(dot + 1);
  const s = load();
  const d = s.devices.find((x) => x.id === id);
  if (!d || !safeEq(d.sh, sha(secret)) || !safeEq(d.uaHash, sha(userAgent))) return false;
  const now = Date.now();
  if (now - d.lastSeen > 60_000) {
    d.lastSeen = now;
    save(s);
  }
  return true;
}

export function listDevices() {
  return load().devices.map(({ id, name, createdAt, lastSeen }) => ({ id, name, createdAt, lastSeen }));
}
export function revokeDevice(id: string): boolean {
  const s = load();
  const n = s.devices.length;
  s.devices = s.devices.filter((d) => d.id !== id);
  if (s.devices.length === n) return false;
  save(s);
  return true;
}

export function describeUA(ua: string): string {
  const os_ = /Android/i.test(ua) ? "Android" : /iPhone/i.test(ua) ? "iPhone" : /iPad/i.test(ua) ? "iPad" : /Windows/i.test(ua) ? "Windows" : /Mac OS X/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "browser";
  return `${os_} · ${br}`;
}

/** Where a phone should open the dashboard: tunnel URL if `npm run share` is running, else PUBLIC_URL, else the LAN address. */
export function publicOrigin(port: string, lanOnly = false): { url: string; mode: "tunnel" | "lan" } {
  const env = process.env.PUBLIC_URL?.trim();
  if (!lanOnly && env) return { url: env.replace(/\/$/, ""), mode: "tunnel" };
  if (!lanOnly) try {
    const f = fs.readFileSync(path.join(DIR, "public-url"), "utf8").trim();
    if (/^https:\/\/[a-z0-9.-]+$/i.test(f)) return { url: f, mode: "tunnel" };
  } catch {}
  const ip = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === "IPv4" && !n.internal)?.address ?? "localhost";
  return { url: `http://${ip}:${port}`, mode: "lan" };
}

/** Tiny in-memory limiter for the unauthenticated /pair endpoint: only FAILED attempts count (guessing is the threat). */
const fails = new Map<string, number[]>();
const WINDOW = 10 * 60_000;
const recent = (key: string) => (fails.get(key) ?? []).filter((t) => Date.now() - t < WINDOW);
export function tooManyFails(key: string, max = 10): boolean {
  return recent(key).length >= max;
}
export function recordFail(key: string): void {
  fails.set(key, [...recent(key), Date.now()]);
  if (fails.size > 500) for (const [k] of fails) if (recent(k).length === 0) fails.delete(k);
}
