"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import styles from "./login.module.css";

declare global {
  interface Window {
    grecaptcha?: { render: (el: HTMLElement, o: Record<string, unknown>) => number; reset: (id?: number) => void };
    onTwinCareCaptcha?: () => void;
  }
}

export default function LoginForm({ siteKey, slots }: { siteKey: string; slots: number }) {
  const [code, setCode] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<number | null>(null);

  useEffect(() => {
    if (!siteKey) return;
    const draw = () => {
      if (!box.current || widget.current !== null || !window.grecaptcha) return;
      widget.current = window.grecaptcha.render(box.current, {
        sitekey: siteKey,
        callback: (t: string) => setCaptcha(t),
        "expired-callback": () => setCaptcha(""),
      });
    };
    if (window.grecaptcha?.render) return draw();
    window.onTwinCareCaptcha = draw;
    if (document.getElementById("tc-recaptcha")) return; // script already requested (e.g. after a remount)
    const s = document.createElement("script");
    s.id = "tc-recaptcha";
    s.src = "https://www.google.com/recaptcha/api.js?onload=onTwinCareCaptcha&render=explicit";
    s.async = true;
    s.onerror = () => setError("The \"I'm not a robot\" check could not load. Check the internet connection and reload the page.");
    document.head.appendChild(s);
  }, [siteKey]);

  const ready = /^\d{6}$/.test(code) && (!siteKey || captcha !== "");

  const submit = useCallback(async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, captcha }) });
      if (res.ok) return window.location.replace("/");
      const b = await res.json().catch(() => null);
      setError(b?.message ?? "Could not sign in. Try again.");
    } catch {
      setError("Could not reach the server. Check the connection.");
    }
    setCode("");
    setCaptcha("");
    if (widget.current !== null) window.grecaptcha?.reset(widget.current);
    setBusy(false);
  }, [ready, busy, code, captcha]);

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className={styles.brand}>
          <Image src="/logo.svg" alt="TwinCare logo" width={44} height={44} priority />
          <div>
            <h1>TwinCare</h1>
            <p>Smart plant monitoring</p>
          </div>
        </div>
        <p className={styles.lead}>Open Google Authenticator and type the 6-digit code for TwinCare. Each code works once.</p>
        <label>
          <span className={styles.label}>Authenticator code</span>
          <input
            className={styles.code}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="······"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            autoFocus
            aria-label="6-digit authenticator code"
          />
        </label>
        {siteKey && <div className={styles.captcha} ref={box} />}
        {error && <p className={styles.err} role="alert">{error}</p>}
        <button className={styles.btn} type="submit" disabled={!ready || busy}>{busy ? "Checking…" : "Sign in"}</button>
        <p className={styles.foot}>At most {slots} windows can be signed in at the same time. Phones and tablets use the QR code shown on the computer instead.</p>
      </form>
    </main>
  );
}
