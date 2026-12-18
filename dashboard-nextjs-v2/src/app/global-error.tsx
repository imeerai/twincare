"use client";

import { useEffect } from "react";

// Replaces the root layout if it ever fails, so it brings its own <html>/<body>.
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    const t = setTimeout(retry, 5000);
    return () => clearTimeout(t);
  }, [retry]);

  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#f4f8f5", color: "#064e3b", font: "16px system-ui", textAlign: "center" }}>
        <div>
          <h1 style={{ fontSize: 20 }}>TwinCare is reconnecting</h1>
          <p style={{ color: "#4a5f50" }}>It will reload by itself in a few seconds.</p>
          <button onClick={() => retry()} style={{ font: "600 15px system-ui", padding: "10px 20px", border: 0, borderRadius: 999, background: "#064e3b", color: "#fff", cursor: "pointer" }}>Reload now</button>
        </div>
      </body>
    </html>
  );
}
