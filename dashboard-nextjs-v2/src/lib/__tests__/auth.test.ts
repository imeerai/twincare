/** npm run test:auth - login (TOTP, one-time codes, 3 slots, sessions, captcha) and the rate limiter. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "twincare-auth-")));
process.env.TWINCARE_TOTP_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // RFC 6238 test secret "12345678901234567890"
delete process.env.RECAPTCHA_SECRET_KEY;

let failed = 0;
const eq = (id: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
};

(async () => {
  const A = await import("../auth");
  const R = await import("../rateLimit");
  const S = process.env.TWINCARE_TOTP_SECRET!;
  const UA = "Mozilla/5.0 (Windows NT 10.0) Chrome/120";
  const t0 = 1_700_000_000_000;
  const code = (now: number) => A.totpAt(S, Math.floor(now / 30_000));
  const at = (n: number) => t0 + n * 30_000;

  // RFC 6238 appendix B vectors (6-digit tail of the published 8-digit codes)
  eq("AUTH-01 RFC6238 t=59 -> 287082", A.totpAt(S, Math.floor(59 / 30)), "287082");
  eq("AUTH-02 RFC6238 t=1111111109 -> 081804", A.totpAt(S, Math.floor(1111111109 / 30)), "081804");
  eq("AUTH-03 base32 round trip", A.base32Encode(A.base32Decode(S)), S);
  eq("AUTH-04 code from 1 step ago is accepted (clock drift)", A.matchStep(code(t0 - 30_000), S, t0), Math.floor(t0 / 30_000) - 1);
  eq("AUTH-05 code from 3 steps ago is rejected", A.matchStep(code(t0 - 90_000), S, t0), null);
  eq("AUTH-06 non-numeric / short codes are rejected", [A.matchStep("abcdef", S, t0), A.matchStep("12345", S, t0)], [null, null]);

  const r1 = A.login(code(at(0)), UA, "Windows · Chrome", at(0));
  eq("AUTH-07 valid code logs in", r1.ok, true);
  eq("AUTH-08 the SAME code cannot be used again (second window)", (A.login(code(at(0)), UA, "x", at(0)) as { reason?: string }).reason, "used");
  eq("AUTH-09 an older code than the last used one is refused", (A.login(code(at(0) - 30_000), UA, "x", at(0)) as { reason?: string }).reason, "used");
  eq("AUTH-10 wrong code is invalid", (A.login("000000", UA, "x", at(1)) as { reason?: string }).reason, "invalid");

  const cookies: string[] = [r1.ok ? r1.cookie : ""];
  for (const n of [1, 2]) {
    const r = A.login(code(at(n)), UA, "x", at(n));
    if (r.ok) cookies.push(r.cookie);
  }
  eq("AUTH-11 three sessions fit", cookies.length, 3);
  eq("AUTH-12 the 4th login is refused: slots full", (A.login(code(at(3)), UA, "x", at(3)) as { reason?: string }).reason, "full");
  eq("AUTH-13 a refused login still burns its code", (A.login(code(at(3)), UA, "x", at(3)) as { reason?: string }).reason, "used");
  eq("AUTH-14 slots report 3 of 3", A.slots(at(3)), { used: 3, max: 3 });

  eq("AUTH-15 session cookie is valid for its browser", A.verifyAuth(cookies[0], UA, at(3)), true);
  eq("AUTH-16 same cookie from another browser is rejected", A.verifyAuth(cookies[0], "curl/8", at(3)), false);
  eq("AUTH-17 tampered secret is rejected", A.verifyAuth(cookies[0].slice(0, -2) + "xx", UA, at(3)), false);
  eq("AUTH-18 garbage cookies are rejected", [A.verifyAuth(undefined, UA), A.verifyAuth("", UA), A.verifyAuth("nodot", UA)], [false, false, false]);

  A.logout(cookies[0]);
  eq("AUTH-19 signing out invalidates the session at once", A.verifyAuth(cookies[0], UA, at(4)), false);
  eq("AUTH-20 signing out frees a slot", A.login(code(at(4)), UA, "x", at(4)).ok, true);
  eq("AUTH-21 sessions expire after 12 h (and free their slot)", A.verifyAuth(cookies[1], UA, at(4) + A.SESSION_TTL_MS + 1), false);
  eq("AUTH-22 expired sessions no longer count toward the slots", A.slots(at(4) + A.SESSION_TTL_MS + 1).used, 0);

  eq("AUTH-23 phones/tablets are recognised", [A.isMobileUA("Mozilla/5.0 (iPhone; CPU iPhone OS 17)"), A.isMobileUA("Mozilla/5.0 (Linux; Android 14) Mobile"), A.isMobileUA(UA)], [true, true, false]);

  // reCAPTCHA (network injected)
  eq("AUTH-24 captcha not configured -> not required", await A.verifyCaptcha("", ""), true);
  process.env.RECAPTCHA_SECRET_KEY = "secret";
  const ok = (async () => ({ json: async () => ({ success: true }) })) as unknown as typeof fetch;
  const no = (async () => ({ json: async () => ({ success: false }) })) as unknown as typeof fetch;
  const boom = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
  eq("AUTH-25 captcha accepted when Google says success", await A.verifyCaptcha("tok", "1.2.3.4", ok), true);
  eq("AUTH-26 captcha rejected when Google says no", await A.verifyCaptcha("tok", "1.2.3.4", no), false);
  eq("AUTH-27 missing captcha token is rejected", await A.verifyCaptcha("", "", ok), false);
  eq("AUTH-28 captcha fails closed when Google is unreachable", await A.verifyCaptcha("tok", "", boom), false);

  // rate limiter
  const now = 5_000_000;
  const seq = Array.from({ length: 5 }, () => R.hit("k1", 3, 1000, now));
  eq("RATE-01 allows the budget then blocks", seq, [true, true, true, false, false]);
  eq("RATE-02 other clients are unaffected", R.hit("k2", 3, 1000, now), true);
  eq("RATE-03 budget returns after the window", R.hit("k1", 3, 1000, now + 1001), true);
  eq("RATE-04 login is the strictest route, ask is next", [R.limitFor("/api/login", "POST").max, R.limitFor("/api/ask").max, R.limitFor("/api/pair/create").max, R.limitFor("/").max], [10, 8, 120, 300]);
  eq("RATE-04b checking login status (GET) is not counted as a login attempt", R.limitFor("/api/login", "GET").name, "api");
  eq("RATE-05 client key uses the last (unspoofable) forwarded address", R.clientKey(new Headers({ "x-forwarded-for": "6.6.6.6, 10.0.0.9" })), "|10.0.0.9");

  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exit(failed ? 1 : 0);
})();
