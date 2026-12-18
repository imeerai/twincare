import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // react-three-fiber creates a raw WebGL context tied to the <canvas>
  // element. React 18 Strict Mode's deliberate dev-only double-mount can
  // race the WebGLRenderer's context creation against the previous
  // mount's context teardown, throwing "Canvas has an existing context of
  // a different type" and leaving the 3D Twin panel blank - a known
  // @react-three/fiber + Next.js App Router dev-mode interaction, not a
  // bug in the model or its data wiring (confirmed this session: the same
  // canvas produces a healthy, populated frame once this is off). Strict
  // Mode's double-invoke behavior only ever ran in dev; it does not affect
  // the production build's correctness.
  reactStrictMode: false,
  // Keep Next's dev badge out of the bottom-left corner, where the device-pairing button lives.
  devIndicators: { position: "bottom-right" },
  // Lets a phone open the dev server through a Cloudflare quick tunnel (production builds don't need this).
  // Also lets a phone on the same Wi-Fi load the dev server's scripts (192.168.x.x / 10.x.x.x / 172.x.x.x). Without this the page
  // arrives as plain HTML and never starts, which looks like a broken half-desktop layout. Production builds don't need it.
  allowedDevOrigins: ["*.trycloudflare.com", "192.168.*.*", "10.*.*.*", "172.*.*.*"],
};

export default nextConfig;
