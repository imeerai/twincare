/**
 * Short-term forecast for the Analytics page. The History page shows what was measured; this file looks ahead.
 *
 * For one metric it fits a least-squares line to the newest unbroken run of real readings (the same run the trend
 * analyser uses) and continues that slope from the newest reading a few hours ahead, with a 95 % prediction interval
 * from the same fit around it. Starting from the newest reading keeps the projection, the exit time and the outlook
 * sentence of the dashboard (Equation 3.8 of the thesis: time left = distance to the band edge / slope) in agreement. It also says when the projected line leaves the target band. Nothing is projected from too little
 * data (under one hour of readings) or across a silence in the record.
 */
import type { Reading } from "./types";
import type { MetricKey } from "./trend";
import { recentRun } from "./history";
import { isNum } from "./safe";

const HOUR = 3_600_000;
/** At least one hour of 5-minute readings, the same minimum the cloud trend uses. */
export const MIN_POINTS = 12;
export const HORIZON_H = 3;
const STEP_MS = 15 * 60_000;

// Two-sided 95 % quantiles of Student's t for the residual degrees of freedom (n - 2).
const T95: [number, number][] = [[10, 2.228], [12, 2.179], [15, 2.131], [20, 2.086], [25, 2.06], [30, 2.042], [40, 2.021], [60, 2.0], [120, 1.98]];
export function t95(df: number): number {
  if (df < 10) return T95[0][1];
  let q = 1.96;
  for (const [d, v] of T95) if (df >= d) q = v;
  return q;
}

const LIMITS: Record<MetricKey, [number, number]> = { temperature: [-20, 60], humidity: [0, 100], soil_moisture: [0, 100] };

export interface Forecast {
  key: MetricKey;
  /** Slope of the fitted line, units per hour. */
  perHour: number;
  /** Time of the newest reading and the end of the projection (epoch ms). */
  from: number;
  to: number;
  /** Projected points every 15 min from the newest reading to the horizon. */
  xs: number[];
  mid: number[];
  lo: number[];
  hi: number[];
  /** Projected value at the horizon. */
  atHorizon: number;
  /** Hours until the projected line crosses out of the band; null if it stays inside, or is already outside. */
  exitInH: number | null;
  exitSide: "below" | "above" | null;
  n: number;
  spanH: number;
}

const clamp = (v: number, [a, b]: [number, number]) => Math.min(b, Math.max(a, v));

export function forecastMetric(items: Reading[], key: MetricKey, band: [number, number] | null, horizonH = HORIZON_H): Forecast | null {
  const asc = [...items].sort((a, b) => a.timestamp - b.timestamp);
  const run = recentRun(asc).filter((r) => isNum(r[key]) && (key !== "soil_moisture" || (r[key] as number) > 0));
  if (run.length < MIN_POINTS) return null;
  const t0 = run[0].timestamp;
  const xs = run.map((r) => (r.timestamp - t0) / HOUR);
  const ys = run.map((r) => r[key] as number);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  if (sxx === 0) return null;
  const b = sxy / sxx;
  const a = my - b * mx; // intercept, used for the residuals only
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i] - (a + b * xs[i])) ** 2;
  const s = Math.sqrt(sse / (n - 2));
  const q = t95(n - 2);
  const from = run[run.length - 1].timestamp;
  const to = from + horizonH * HOUR;
  const out: Forecast = { key, perHour: b, from, to, xs: [], mid: [], lo: [], hi: [], atHorizon: 0, exitInH: null, exitSide: null, n, spanH: xs[n - 1] };
  const xEnd = (from - t0) / HOUR;
  const yEnd = ys[n - 1];
  for (let t = from; t <= to + 1; t += STEP_MS) {
    const x = (t - t0) / HOUR;
    const y = yEnd + b * (x - xEnd);
    const half = q * s * Math.sqrt(1 + 1 / n + (x - mx) ** 2 / sxx);
    out.xs.push(t);
    out.mid.push(clamp(y, LIMITS[key]));
    out.lo.push(clamp(y - half, LIMITS[key]));
    out.hi.push(clamp(y + half, LIMITS[key]));
  }
  out.atHorizon = out.mid[out.mid.length - 1];
  if (band && yEnd >= band[0] && yEnd <= band[1] && b !== 0) {
    const edge = b < 0 ? band[0] : band[1];
    const h = (edge - yEnd) / b;
    if (h >= 0 && h <= horizonH) {
      out.exitInH = h;
      out.exitSide = b < 0 ? "below" : "above";
    }
  }
  return out;
}

/** One plain sentence about the projection. */
export function forecastSentence(f: Forecast, unit: string, digits: number, band: [number, number] | null): string {
  const v = `${f.atHorizon.toFixed(digits)}${unit}`;
  if (f.exitInH !== null) {
    const mins = Math.round(f.exitInH * 60);
    const when = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
    return `Expected to go ${f.exitSide} the target in about ${when}; about ${v} in ${HORIZON_H} h`;
  }
  const inside = band ? f.atHorizon >= band[0] && f.atHorizon <= band[1] : null;
  return `About ${v} in ${HORIZON_H} h${inside === null ? "" : inside ? ", still inside the target" : ", outside the target"}`;
}
