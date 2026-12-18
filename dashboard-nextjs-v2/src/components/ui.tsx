"use client";

import { useEffect, useRef, useState } from "react";
import { WifiOff, Radio, Clock, Loader2, RefreshCw } from "lucide-react";
import type { LiveKind, LiveState } from "@/lib/liveState";
import { isNum } from "@/lib/safe";
import styles from "./dashboard.module.css";

/** One colour per metric, used by every chart in the app. */
export const METRIC_COLOR = { temperature: "#F97316", humidity: "#3B82F6", soil_moisture: "#059669" } as const;

/** Sensor status vocabulary used on every callout and card. Always a word plus a dot, never colour alone. */
export type SensorStatus = "optimal" | "normal" | "warning" | "critical" | "offline";
export const STATUS_WORD: Record<SensorStatus, string> = { optimal: "Optimal", normal: "Normal", warning: "Warning", critical: "Critical", offline: "Offline" };

/**
 * Status of one metric. `band` is the analysis engine's band; `distance` is how far the value sits outside
 * the target range as a fraction of the range width, so a small miss is a Warning and a large one Critical.
 */
export function sensorStatus(opts: { band?: string; offline?: boolean; value?: number; range?: [number, number] | null }): SensorStatus {
  if (opts.offline) return "offline";
  if (opts.band === "optimal") return "optimal";
  if (opts.band === "above" || opts.band === "below") {
    const r = opts.range;
    if (r && isNum(opts.value)) {
      const width = Math.max(1, r[1] - r[0]);
      const dist = opts.value < r[0] ? r[0] - opts.value : opts.value > r[1] ? opts.value - r[1] : 0;
      if (dist >= width) return "critical";
    }
    return "warning";
  }
  return "normal"; // reading present, no analysis band yet
}

export function StatusChip({ status, label, className = "" }: { status: SensorStatus; label?: string; className?: string }) {
  return (
    <span className={`${styles.chip} ${styles[`chip_${status}`]} ${className}`}>
      <span className={styles.chipDot} aria-hidden="true" />
      {label ?? STATUS_WORD[status]}
    </span>
  );
}

const LIVE_ICON: Record<LiveKind, typeof Radio> = { connecting: Loader2, live: Radio, updating: RefreshCw, stale: Clock, nosignal: WifiOff, offline: WifiOff };

/** LIVE / UPDATING / STALE / NO SIGNAL / SYSTEM OFFLINE badge. Only live and updating pulse. */
export function LiveBadge({ live, size = "md" }: { live: LiveState; size?: "sm" | "md" }) {
  const Icon = LIVE_ICON[live.kind];
  return (
    <span className={`${styles.liveBadge} ${styles[`live_${live.kind}`]} ${size === "sm" ? styles.liveBadgeSm : ""}`} role="status" aria-live="polite" title={live.detail}>
      {live.animated ? <span className={styles.livePulseDot} aria-hidden="true" /> : <Icon size={12} strokeWidth={2.4} aria-hidden="true" className={live.kind === "connecting" ? styles.spin : ""} />}
      {live.badge}
    </span>
  );
}

/** True for `ms` after `key` changes (never on first render): drives the "new reading arrived" feedback. */
export function useFlash(key: unknown, ms = 2400): boolean {
  const prev = useRef<unknown>(key);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (prev.current === key) return;
    const had = prev.current !== null && prev.current !== undefined;
    prev.current = key;
    if (!had || key === null || key === undefined) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return on;
}

/** Tiny SVG trend line from real values. Renders nothing for fewer than two numbers. */
export function Sparkline({ values, color = "currentColor", className = "" }: { values: number[]; color?: string; className?: string }) {
  const v = values.filter(isNum);
  if (v.length < 2) return null;
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const pts = v.map((y, i) => `${((i / (v.length - 1)) * 100).toFixed(2)},${(26 - ((y - min) / span) * 22).toFixed(2)}`).join(" ");
  return (
    <svg className={`${styles.spark} ${className}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/**
 * Signal waveform drawn from real recent readings. It scrolls while the data is live, slows when stale
 * and stands still (dashed, muted) with no signal or when the system is offline.
 */
export function Waveform({ values, kind }: { values: number[]; kind: LiveKind }) {
  const v = values.filter(isNum).slice(-40);
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  // Forward then mirrored, so the loop is seamless: the last point meets the first one again.
  const path = (vals: number[], off: number) => vals.map((y, i) => `${i ? "L" : "M"}${(off + (i / Math.max(1, vals.length - 1)) * 100).toFixed(2)},${(34 - ((y - min) / span) * 28).toFixed(2)}`).join(" ");
  const speed = kind === "live" || kind === "updating" ? "live" : kind === "stale" ? "slow" : "still";
  if (v.length < 2) return <div className={`${styles.wave} ${styles.waveEmpty}`} aria-hidden="true" />;
  return (
    <div className={`${styles.wave} ${styles[`wave_${speed}`]}`} role="img" aria-label={`Signal waveform, ${speed === "live" ? "live" : speed === "slow" ? "slowed, data is stale" : "stopped, no live data"}`}>
      <svg viewBox="0 0 200 40" preserveAspectRatio="none" className={styles.waveSvg}>
        <path d={`${path(v, 0)} ${path([...v].reverse(), 100).replace("M", "L")}`} fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

/** "‹ 2 / 5 ›" pager. Renders nothing when everything fits on one page. */
export function Pager({ page, pages, onPage, className = "" }: { page: number; pages: number; onPage: (p: number) => void; className?: string }) {
  if (pages <= 1) return null;
  return (
    <div className={`${styles.pager} ${className}`} role="group" aria-label="Pages">
      <button type="button" className={styles.pagerBtn} disabled={page <= 0} onClick={() => onPage(page - 1)} aria-label="Previous page">{"\u2039"}</button>
      <span className={styles.pagerNum}>{page + 1} / {pages}</span>
      <button type="button" className={styles.pagerBtn} disabled={page >= pages - 1} onClick={() => onPage(page + 1)} aria-label="Next page">{"\u203a"}</button>
    </div>
  );
}

/** Bright hours in the last 24 h on a 0-24 h scale, with the stage's optimal range clearly marked. */
export function LightGauge({ hours, target }: { hours: number | null | undefined; target?: [number, number] | null }) {
  const h = isNum(hours) ? Math.max(0, Math.min(24, hours)) : null;
  return (
    <div className={styles.lgWrap} role="img" aria-label={`${h === null ? "No" : h.toFixed(1)} bright hours in the last 24 hours${target ? `, optimal ${target[0]} to ${target[1]} hours` : ""}`}>
      <div className={styles.lgTrack}>
        {h !== null && <span className={styles.lgFill} style={{ width: `${(h / 24) * 100}%` }}>{h >= 4 && <b>{h.toFixed(1)} h</b>}</span>}
        {/* A short bar has no room for its label, so the label sits just after it. */}
        {h !== null && h < 4 && <b className={styles.lgOut} style={{ left: `max(${(h / 24) * 100}%, 34px)` }}>{h.toFixed(1)} h</b>}
        {target && <span className={styles.lgBand} style={{ left: `${(target[0] / 24) * 100}%`, width: `${((target[1] - target[0]) / 24) * 100}%` }}><em>Optimal {target[0]}{"\u2013"}{target[1]} h</em></span>}
      </div>
      <div className={styles.lgScale}><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>24 h</span></div>
    </div>
  );
}
