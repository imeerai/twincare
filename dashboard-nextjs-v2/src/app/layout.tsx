import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Inter (variable), bundled locally so the dashboard never depends on a font CDN.
const inter = localFont({ src: "./fonts/Inter.woff2", variable: "--font-inter", display: "swap", weight: "100 900" });

export const metadata: Metadata = {
  title: "TwinCare Dashboard",
  description: "Digital Twin for Smarter Plant Care",
};

// viewport-fit=cover lets the bottom navigation use env(safe-area-inset-bottom) on notched phones.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#064E3B" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
