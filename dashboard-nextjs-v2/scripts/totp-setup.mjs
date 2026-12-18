// npm run auth:setup  -> makes a Google-Authenticator secret, saves it in .env.local and shows the QR code to scan.
import crypto from "node:crypto";
import fs from "node:fs";
import QRCode from "qrcode";

const FILE = ".env.local";
const env = fs.existsSync(FILE) ? fs.readFileSync(FILE, "utf8") : "";
if (/^TWINCARE_TOTP_SECRET=.+/m.test(env) && !process.argv.includes("--force")) {
  console.log("A secret already exists in .env.local. Use --force to replace it (the old authenticator entry will stop working).");
  process.exit(0);
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
let bits = 0, val = 0, secret = "";
for (const byte of crypto.randomBytes(20)) {
  val = (val << 8) | byte; bits += 8;
  while (bits >= 5) { secret += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
}
const line = `TWINCARE_TOTP_SECRET=${secret}`;
fs.writeFileSync(FILE, /^TWINCARE_TOTP_SECRET=/m.test(env) ? env.replace(/^TWINCARE_TOTP_SECRET=.*$/m, line) : `${env.replace(/\n*$/, "\n")}\n# Dashboard login (Google Authenticator). Keep secret, never commit.\n${line}\n`);
const uri = `otpauth://totp/TwinCare:owner?secret=${secret}&issuer=TwinCare&period=30&digits=6`;
console.log("\nScan this with Google Authenticator (Add > Scan a QR code):\n");
console.log(await QRCode.toString(uri, { type: "terminal", small: true }));
console.log(`Or enter this key by hand: ${secret}\nSaved to ${FILE}. Restart the dashboard to turn login on.`);
