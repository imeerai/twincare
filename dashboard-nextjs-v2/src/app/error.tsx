"use client";

import { useEffect } from "react";

// Last line of defence: if anything in the page throws, show a calm message and retry on its own,
// so a monitor left running never stays on a broken screen.
export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("[TwinCare] page error", error);
    const t = setTimeout(retry, 5000);
    return () => clearTimeout(t);
  }, [error, retry]);

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f4f8f5", color: "#064e3b", font: "16px system-ui", textAlign: "center", padding: 24 }}>
      <div>
        <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>TwinCare is reconnecting</h1>
        <p style={{ margin: "0 0 16px", color: "#4a5f50" }}>Something interrupted the dashboard. It will reload by itself in a few seconds.</p>
        <button onClick={() => retry()} style={{ font: "600 15px system-ui", padding: "10px 20px", border: 0, borderRadius: 999, background: "#064e3b", color: "#fff", cursor: "pointer" }}>Reload now</button>
      </div>
    </main>
  );
}
