/**
 * Small, pure helpers behind the History tab. They only reshape real readings: they find where the device went
 * quiet, how long the plant spent inside its target band, and when the light was on. No numbers are made up.
 */
import { isNum } from "./safe";

/** The device normally posts about every 5 minutes. */
export const CADENCE_MS = 5 * 60_000;
/** A silence longer than 1.5 cadences counts as a gap. */
export const GAP_MS = CADENCE_MS * 1.5;

/** Inserts a null point inside every silence so the chart line breaks there instead of drawing a false straight line. */
export function gapify(xs: number[], vs: (number | null)[]): { xs: number[]; vs: (number | null)[] } {
  const ox: number[] = [];
  const ov: (number | null)[] = [];
  xs.forEach((x, i) => {
    if (i > 0 && x - xs[i - 1] > GAP_MS) {
      ox.push(xs[i - 1] + 1);
      ov.push(null);
    }
    ox.push(x);
    ov.push(vs[i]);
  });
  return { xs: ox, vs: ov };
}

/** Silences between consecutive readings (xs ascending): how many, how many readings are missing, how long in total. */
export function findGaps(xs: number[]): { count: number; missing: number; totalMs: number } {
  let count = 0;
  let missing = 0;
  let totalMs = 0;
  for (let i = 1; i < xs.length; i++) {
    const d = xs[i] - xs[i - 1];
    if (d > GAP_MS) {
      count++;
      missing += Math.max(1, Math.round(d / CADENCE_MS) - 1);
      totalMs += d;
    }
  }
  return { count, missing, totalMs };
}

/** Percent (0-100) of valid readings that sit inside the inclusive band; null when there is nothing to judge. */
export function shareInBand(vs: (number | null)[], band: [number, number] | null | undefined): number | null {
  if (!band) return null;
  const valid = vs.filter(isNum);
  if (!valid.length) return null;
  return (valid.filter((v) => v >= band[0] && v <= band[1]).length / valid.length) * 100;
}

export interface LightSegment {
  start: number;
  end: number;
  bright: boolean;
}

/** Each reading holds its light state until the next reading, but never longer than one gap threshold. */
export function lightSegments(rows: { timestamp: number; light_status: number }[]): LightSegment[] {
  const out: LightSegment[] = [];
  rows.forEach((r, i) => {
    const next = i + 1 < rows.length ? rows[i + 1].timestamp : r.timestamp + CADENCE_MS;
    out.push({ start: r.timestamp, end: Math.min(next, r.timestamp + GAP_MS), bright: r.light_status === 1 });
  });
  return out;
}

export function brightHours(segs: LightSegment[]): number {
  return segs.filter((s) => s.bright).reduce((a, s) => a + (s.end - s.start), 0) / 3_600_000;
}

/** "17 h 30 min" / "45 min" / "3 days 2 h". */
export function spanLabel(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} days ${h % 24} h` : `${d} days`;
}

/** y-axis range that always contains the data and the target band, with a little air. */
export function yRange(values: number[], band: [number, number] | null, minSpan: number, floor?: number, ceil?: number): { yMin: number; yMax: number } {
  const all = band ? [...values, band[0], band[1]] : values;
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const pad = (hi - lo) * 0.12;
  return { yMin: floor !== undefined ? Math.max(floor, lo - pad) : lo - pad, yMax: ceil !== undefined ? Math.min(ceil, hi + pad) : hi + pad };
}

/**
 * The newest unbroken stretch of readings (ascending input): walk back from the newest reading until two neighbours are
 * more than maxGapMs apart, and never go further back than maxSpanMs. Old readings from before the device went quiet
 * (hours or days earlier) are left out, so a chart of "now" is never stretched across a long silence.
 */
export function recentRun<T extends { timestamp: number }>(asc: T[], maxGapMs = 30 * 60_000, maxSpanMs = 8 * 3_600_000): T[] {
  if (!asc.length) return [];
  const end = asc[asc.length - 1].timestamp;
  let from = asc.length - 1;
  while (from > 0 && asc[from].timestamp - asc[from - 1].timestamp <= maxGapMs && end - asc[from - 1].timestamp <= maxSpanMs) from--;
  return asc.slice(from);
}
