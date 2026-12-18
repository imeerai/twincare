/** Unit tests for src/lib/pairing.ts. Runs in a temp directory, so it never touches the real .twincare store. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "twincare-pair-"));
process.chdir(tmp);
process.env.TWINCARE_MAX_DEVICES = "2";
delete process.env.PUBLIC_URL;

const rows: [string, string, string, string, boolean][] = [];
const check = (id: string, cond: string, expected: unknown, actual: unknown) =>
  rows.push([id, cond, String(expected), String(actual), JSON.stringify(expected) === JSON.stringify(actual)]);

const UA_PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";
const UA_OTHER = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";
const H = (o: Record<string, string>) => new Headers(o);

(async () => {
  const P = await import("../pairing");
  const realNow = Date.now;

  // Owner detection
  check("PAIR-01", "localhost without proxy headers is the owner", true, P.isOwnerRequest(H({ host: "localhost:3000" })));
  check("PAIR-02", "127.0.0.1 is the owner", true, P.isOwnerRequest(H({ host: "127.0.0.1:3000" })));
  check("PAIR-03", "tunnel host is not the owner", false, P.isOwnerRequest(H({ host: "abc.trycloudflare.com" })));
  check("PAIR-04", "LAN address is not the owner", false, P.isOwnerRequest(H({ host: "192.168.1.20:3000" })));
  check("PAIR-05", "Host: localhost but Cf-Connecting-Ip present (spoofed host through a tunnel) is NOT owner", false, P.isOwnerRequest(H({ host: "localhost:3000", "cf-connecting-ip": "1.2.3.4" })));
  check("PAIR-06", "Host: localhost with X-Forwarded-For is NOT owner", false, P.isOwnerRequest(H({ host: "localhost", "x-forwarded-for": "1.2.3.4" })));

  check("PAIR-06b", "Next's own X-Forwarded-For: 127.0.0.1 (added from the socket) does not break owner detection", true, P.isOwnerRequest(H({ host: "localhost:3000", "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "localhost:3000" })));
  check("PAIR-06c", "X-Forwarded-For with a public address is NOT owner", false, P.isOwnerRequest(H({ host: "localhost:3000", "x-forwarded-for": "9.9.9.9" })));
  check("PAIR-06d", "X-Forwarded-Host pointing at a public name is NOT owner", false, P.isOwnerRequest(H({ host: "localhost:3000", "x-forwarded-host": "abc.trycloudflare.com" })));
  check("PAIR-06e", "same-origin fetch is allowed for owner actions", true, P.isSameOriginCall(H({ host: "localhost:3000", "sec-fetch-site": "same-origin", origin: "http://localhost:3000" })));
  check("PAIR-06f", "cross-site request (CSRF) is refused", false, P.isSameOriginCall(H({ host: "localhost:3000", "sec-fetch-site": "cross-site", origin: "https://evil.example" })));
  check("PAIR-06g", "foreign Origin header is refused even without Sec-Fetch-Site", false, P.isSameOriginCall(H({ host: "localhost:3000", origin: "https://evil.example" })));

  check("PAIR-06h", "Windows IPv6 loopback: Host [::1]:3000 with X-Forwarded-For ::1 is the owner", true, P.isOwnerRequest(H({ host: "[::1]:3000", "x-forwarded-for": "::1", "x-forwarded-host": "[::1]:3000" })));
  check("PAIR-06i", "Windows IPv4-mapped loopback ::ffff:127.0.0.1 is the owner", true, P.isOwnerRequest(H({ host: "localhost:3000", "x-forwarded-for": "::ffff:127.0.0.1" })));
  check("PAIR-06j", "a look-alike host (localhost.evil.com) is not the owner", false, P.isOwnerRequest(H({ host: "localhost.evil.com:3000" })));

  // Token lifecycle
  const a = P.createPairToken();
  check("PAIR-07", "token is long random", true, a.token.length >= 40);
  check("PAIR-08", "token is valid right after creation", true, P.peekToken(a.token));
  check("PAIR-09", "peek does not consume", true, P.peekToken(a.token));
  const stored = fs.readFileSync(path.join(tmp, ".twincare/store.json"), "utf8");
  check("PAIR-10", "the raw token is never stored (only its hash)", false, stored.includes(a.token));
  check("PAIR-11", "a wrong token is rejected", false, P.peekToken(a.token + "x"));
  check("PAIR-12", "empty token is rejected", false, P.peekToken(""));

  const r1 = P.pairDevice(a.token, UA_PHONE);
  check("PAIR-13", "first use pairs the device", true, r1.ok);
  const r1b = P.pairDevice(a.token, UA_OTHER);
  check("PAIR-14", "REUSE of the same QR token is refused (forwarded link)", "invalid", r1b.ok ? "ok" : r1b.reason);
  check("PAIR-15", "token no longer valid after use", false, P.peekToken(a.token));

  const cookie = r1.ok ? r1.cookie : "";
  const storedAfter = fs.readFileSync(path.join(tmp, ".twincare/store.json"), "utf8");
  check("PAIR-16", "device secret is not stored in clear", false, storedAfter.includes(cookie.split(".")[1]));
  check("PAIR-17", "paired device's cookie is accepted", true, P.verifySession(cookie, UA_PHONE));
  check("PAIR-18", "same cookie from a different browser (UA) is rejected", false, P.verifySession(cookie, UA_OTHER));
  check("PAIR-19", "tampered secret is rejected", false, P.verifySession(cookie.slice(0, -2) + "zz", UA_PHONE));
  check("PAIR-20", "unknown device id is rejected", false, P.verifySession("nope." + cookie.split(".")[1], UA_PHONE));
  check("PAIR-21", "empty / malformed cookies are rejected", "false,false,false", [P.verifySession(undefined, UA_PHONE), P.verifySession("", UA_PHONE), P.verifySession("nodot", UA_PHONE)].join(","));

  // Expiry (clock moved forward 2 min 1 s)
  const b = P.createPairToken();
  Date.now = () => realNow() + 121_000;
  check("PAIR-22", "token expires after 2 minutes", false, P.peekToken(b.token));
  const rb = P.pairDevice(b.token, UA_PHONE);
  check("PAIR-23", "expired token cannot pair", "invalid", rb.ok ? "ok" : rb.reason);
  Date.now = realNow;
  check("PAIR-24", "no extra device was created by the expired token", 1, P.listDevices().length);

  // Device limit (max 2) and revocation
  const c = P.createPairToken();
  const rc = P.pairDevice(c.token, UA_OTHER);
  check("PAIR-25", "second device pairs (limit 2)", true, rc.ok);
  const d = P.createPairToken();
  const rd = P.pairDevice(d.token, UA_PHONE);
  check("PAIR-26", "third device is refused at the limit", "full", rd.ok ? "ok" : rd.reason);
  check("PAIR-27", "a refused attempt still burns its QR", false, P.peekToken(d.token));

  const id = P.listDevices().find((x) => x.name.startsWith("Android"))!.id;
  check("PAIR-28", "device names are derived from the user-agent", "Android · Chrome,iPhone · Safari", P.listDevices().map((x) => x.name).join(","));
  check("PAIR-29", "revoke removes the device", true, P.revokeDevice(id));
  check("PAIR-30", "revoked device's cookie stops working immediately", false, P.verifySession(cookie, UA_PHONE));
  check("PAIR-31", "revoking an unknown id is a no-op", false, P.revokeDevice("unknown"));
  const e = P.createPairToken();
  check("PAIR-32", "after revoking, a new QR can pair a new device", true, P.pairDevice(e.token, UA_PHONE).ok);

  // Pending-token cap
  for (let i = 0; i < 6; i++) P.createPairToken();
  check("PAIR-33", "at most 3 unused QR tokens exist at once", true, JSON.parse(fs.readFileSync(path.join(tmp, ".twincare/store.json"), "utf8")).tokens.length <= 3);

  // Public origin
  check("PAIR-34", "without a tunnel the QR falls back to the LAN address", "lan", P.publicOrigin("3000").mode);
  fs.writeFileSync(path.join(tmp, ".twincare/public-url"), "https://abc-def.trycloudflare.com\n");
  check("PAIR-35", "with the tunnel file the QR uses the tunnel URL", "tunnel https://abc-def.trycloudflare.com", (() => { const o = P.publicOrigin("3000"); return `${o.mode} ${o.url}`; })());
  fs.writeFileSync(path.join(tmp, ".twincare/public-url"), "javascript:alert(1)");
  check("PAIR-36", "a malformed public-url file is ignored", "lan", P.publicOrigin("3000").mode);

  // Rate limit (failed attempts only)
  for (let i = 0; i < 10; i++) P.recordFail("1.1.1.1");
  check("PAIR-37", "after 10 failed attempts an address is blocked", true, P.tooManyFails("1.1.1.1"));
  check("PAIR-38", "another address is unaffected", false, P.tooManyFails("2.2.2.2"));
  check("PAIR-38b", "successful use does not count toward the limit", false, (() => { P.pairDevice("x", "ua"); return P.tooManyFails("3.3.3.3"); })());

  console.log("| Test ID | Condition | Expected | Actual | Result |\n|---|---|---|---|---|");
  for (const [id_, cond, exp, act, ok] of rows) console.log(`| ${id_} | ${cond} | ${exp} | ${act} | ${ok ? "PASS" : "FAIL"} |`);
  const failed = rows.filter((r) => !r[4]).length;
  console.log(`\n${rows.length - failed}/${rows.length} passed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
