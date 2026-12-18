// Starts a free Cloudflare Quick Tunnel to the local dashboard and tells the app its public URL (for the QR code).
// Needs the `cloudflared` binary (Windows: winget install Cloudflare.cloudflared). No Cloudflare account required.
//   npm run share            (dashboard must already be running: npm run dev, or npm run build && npm start)
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const port = process.env.PORT || "3000";
const bin = process.env.CLOUDFLARED || "cloudflared";
const dir = path.join(process.cwd(), ".twincare");
const file = path.join(dir, "public-url");
fs.mkdirSync(dir, { recursive: true });

const child = spawn(bin, ["tunnel", "--no-autoupdate", "--url", `http://localhost:${port}`], { stdio: ["ignore", "pipe", "pipe"] });
child.on("error", (e) => {
  console.error(`Could not start cloudflared (${e.code}). Install it first: winget install Cloudflare.cloudflared`);
  process.exit(1);
});
let found = false;
const scan = (buf) => {
  const text = String(buf);
  // cloudflared's own error lines mention api.trycloudflare.com: that is the Cloudflare API, never the tunnel.
  if (!found && /failed to request quick Tunnel|Method Not Allowed|Error unmarshaling/i.test(text)) {
    console.error("\nCloudflare could not create the tunnel (network/VPN/old cloudflared). Try: winget upgrade Cloudflare.cloudflared, turn off VPN, then run again.\nPhones on the same Wi-Fi still work through the QR code without a tunnel.");
    return child.kill();
  }
  const m = text.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i);
  if (m && !found) {
    found = true;
    fs.writeFileSync(file, m[0]);
    console.log(`\nTwinCare is reachable at ${m[0]}\nOnly devices paired by QR code can open it. Click the Device card (left sidebar, bottom) on this PC to pair one.\nPress Ctrl+C to stop sharing.\n`);
  }
};
child.stdout.on("data", scan);
child.stderr.on("data", scan);
const stop = () => {
  try { fs.rmSync(file, { force: true }); } catch {}
  child.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", () => { try { fs.rmSync(file, { force: true }); } catch {} process.exit(0); });
