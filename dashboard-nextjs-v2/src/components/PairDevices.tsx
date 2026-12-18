"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { Smartphone, X, Trash2, CheckCircle2, ShieldCheck } from "lucide-react";
import styles from "./dashboard.module.css";

interface Device { id: string; name: string; createdAt: number; lastSeen: number }
interface Invite { dataUrl: string; expiresAt: number; mode: "tunnel" | "lan" }

const ago = (t: number) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

/**
 * Bottom-left "Open on phone" button + dialog. It only renders on the owner's PC: the device-list API answers 403
 * to everyone else (phones, tunnel visitors), and then this component shows nothing at all.
 */
export default function PairDevices({ className, children, fallback }: { className?: string; children?: ReactNode; fallback?: ReactNode } = {}) {
  const [owner, setOwner] = useState(false);
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const [max, setMax] = useState(3);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const count = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/pair/devices", { cache: "no-store" });
      if (!r.ok) return setOwner(false);
      const j = (await r.json()) as { devices: Device[]; max: number };
      setOwner(true);
      setMax(j.max);
      if (j.devices.length > count.current && count.current >= 0 && invite) {
        setInvite(null); // the QR was used: it is single-use, so it is gone
        setMsg("Device paired. That QR code can't be used again.");
      }
      count.current = j.devices.length;
      setDevices(j.devices);
    } catch {}
  }, [invite]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!open) return;
    const id = setInterval(refresh, 2500);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, refresh]);
  useEffect(() => {
    if (!invite) return;
    const tick = () => {
      const l = Math.max(0, Math.round((invite.expiresAt - Date.now()) / 1000));
      setLeft(l);
      if (l === 0) setInvite(null);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [invite]);

  async function newQr() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/pair/create", { method: "POST" });
      if (!r.ok) throw new Error("denied");
      const j = (await r.json()) as { url: string; expiresAt: number; mode: "tunnel" | "lan" };
      const dataUrl = await QRCode.toDataURL(j.url, { margin: 1, width: 320, errorCorrectionLevel: "M" });
      count.current = devices.length;
      setInvite({ dataUrl, expiresAt: j.expiresAt, mode: j.mode });
    } catch {
      setMsg("Couldn't create a QR code. Is the dashboard running on this computer?");
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    const r = await fetch(`/api/pair/devices?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (r.ok) {
      setMsg("Device removed. It can no longer open TwinCare.");
      void refresh();
    }
  }

  if (!owner) return <>{fallback}</>;
  const full = devices.length >= max;
  return (
    <>
      <button type="button" className={className ?? styles.pairFab} onClick={() => setOpen(true)} aria-label={children ? undefined : "Open TwinCare on a phone or tablet"} title="Open on phone / tablet">
        {children ?? <Smartphone size={18} strokeWidth={2} />}
      </button>
      {open && (
        <div className={styles.pairBackdrop} onClick={() => setOpen(false)}>
          <div className={styles.pairDialog} role="dialog" aria-modal="true" aria-labelledby="pair-title" onClick={(e) => e.stopPropagation()}>
            <div className={styles.pairHead}>
              <h2 id="pair-title"><ShieldCheck size={18} /> Open on phone or tablet</h2>
              <button type="button" className={styles.pairClose} onClick={() => setOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <p className={styles.pairHint}>Each QR code works once, for 2 minutes, and links to one device. Sharing the link with someone else won&apos;t work.</p>

            {invite ? (
              <div className={styles.pairQrBox}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={invite.dataUrl} alt="QR code to pair one device" width={220} height={220} />
                <span className={styles.pairTimer}>Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
                {invite.mode === "lan" && <span className={styles.pairWarn}>No tunnel is running, so this only works on the same Wi-Fi. Run <code>npm run share</code> to use it from anywhere.</span>}
              </div>
            ) : (
              <button type="button" className={styles.pairPrimary} onClick={newQr} disabled={busy || full}>
                {busy ? "Creating…" : full ? "Device limit reached" : "Show QR code"}
              </button>
            )}
            {msg && <p className={styles.pairMsg} role="status"><CheckCircle2 size={14} /> {msg}</p>}

            <h3 className={styles.pairSub}>Paired devices ({devices.length}/{max})</h3>
            {devices.length === 0 ? (
              <p className={styles.pairHint}>None yet.</p>
            ) : (
              <ul className={styles.pairList}>
                {devices.map((d) => (
                  <li key={d.id}>
                    <span><strong>{d.name}</strong><small>paired {ago(d.createdAt)} · last seen {ago(d.lastSeen)}</small></span>
                    <button type="button" onClick={() => revoke(d.id)} aria-label={`Remove ${d.name}`} title="Remove device"><Trash2 size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}
