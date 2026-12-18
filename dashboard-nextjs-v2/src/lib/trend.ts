/**
 * Trend analyzer: looks at the newest 8 hours of stored readings (counted back from the newest reading, not from
 * "now", so old data is never presented as current) and says, per metric, which way it is moving and how fast.
 * Pure functions over real readings. Nothing is guessed: with too few points it returns null.
 */
import type { Reading } from "./types";
import { recentRun } from "./history";

export const WINDOW_H = 8;
const HOUR = 3_600_000;

export type MetricKey = "soil_moisture" | "temperature" | "humidity";
export type Direction = "up" | "down" | "flat";

export interface MetricTrend {
  key: MetricKey;
  label: string;
  unit: string;
  dir: Direction;
  /** Least-squares slope, units per hour. */
  perHour: number;
  /** Total move over the analysed span. */
  change: number;
  /** Hours the metric has kept moving the same way (whole-hour averages, newest backwards). */
  streakH: number;
  spanH: number;
  n: number;
}

// A move smaller than this over the window counts as "steady" (sensor noise).
const MIN_MOVE: Record<MetricKey, number> = { soil_moisture: 3, temperature: 1, humidity: 4 };
const META: Record<MetricKey, { label: string; unit: string }> = {
  soil_moisture: { label: "Soil moisture", unit: "%" },
  temperature: { label: "Temperature", unit: "°C" },
  humidity: { label: "Humidity", unit: "%" },
};

function slope(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

/** Consecutive whole hours (newest first) in which the hourly average kept falling (-1) or rising (+1). */
export function streakHours(ts: number[], vs: number[], sign: 1 | -1, tol = 0.3): number {
  if (!ts.length) return 0;
  const end = ts[ts.length - 1];
  const buckets: number[][] = [];
  ts.forEach((t, i) => (buckets[Math.floor((end - t) / HOUR)] ??= []).push(vs[i]));
  const means: number[] = [];
  for (let h = 0; h < buckets.length; h++) {
    if (!buckets[h]?.length) break; // a silent hour ends the streak: no guessing across gaps
    means.push(buckets[h].reduce((a, b) => a + b, 0) / buckets[h].length);
  }
  let streak = 0;
  for (let h = 0; h + 1 < means.length; h++) {
    if ((means[h] - means[h + 1]) * sign > tol) streak++;
    else break;
  }
  return streak;
}

export function metricTrends(items: Reading[], windowH = WINDOW_H): MetricTrend[] | null {
  const rows = [...items].sort((a, b) => a.timestamp - b.timestamp);
  if (!rows.length) return null;
  const end = rows[rows.length - 1].timestamp;
  const win = recentRun(rows, 30 * 60_000, windowH * HOUR); // never regress across a long silence
  if (win.length < 4) return null;
  const spanH = (end - win[0].timestamp) / HOUR;
  if (spanH < 0.4) return null; // under ~25 min is too short to call a direction
  const xs = win.map((r) => (r.timestamp - win[0].timestamp) / HOUR);
  return (Object.keys(META) as MetricKey[]).map((key) => {
    const ys = win.map((r) => r[key]);
    const perHour = slope(xs, ys);
    const change = perHour * spanH;
    const dir: Direction = Math.abs(change) < MIN_MOVE[key] ? "flat" : change > 0 ? "up" : "down";
    const streakH = dir === "flat" ? 0 : streakHours(win.map((r) => r.timestamp), ys, dir === "up" ? 1 : -1);
    return { key, ...META[key], dir, perHour, change, streakH, spanH, n: win.length };
  });
}

const fmt1 = (n: number) => (Math.abs(n) >= 10 ? n.toFixed(0) : n.toFixed(1));

/** One plain sentence for a metric that is moving. */
export function trendSentence(t: MetricTrend): string {
  const dir = t.dir === "up" ? "rising" : t.dir === "down" ? "falling" : "steady";
  if (t.dir === "flat") return `${t.label} is steady.`;
  const run = t.streakH >= 2 ? ` for ${t.streakH} h in a row` : "";
  return `${t.label} is ${dir}${run} (${t.perHour > 0 ? "+" : "-"}${fmt1(Math.abs(t.perHour))} ${t.unit}/h).`;
}

/** Proactive warnings: a metric that is still inside its band but has been moving steadily (the engine's own band decides "inside"). */
export function earlyWarnings(trends: MetricTrend[] | null, statuses: Record<string, string> | undefined): string[] {
  if (!trends || !statuses) return [];
  return trends
    .filter((t) => t.dir !== "flat" && statuses[t.key] === "optimal" && (t.streakH >= 3 || Math.abs(t.change) >= 2 * ({ soil_moisture: 3, temperature: 1, humidity: 4 }[t.key])))
    .map((t) => `${trendSentence(t)} Still in range, so act before it leaves it.`);
}
