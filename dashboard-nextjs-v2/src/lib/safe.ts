/**
 * Safe display helpers. Sensor payloads can arrive with a field missing or null (a sensor that
 * failed to report), so UI code must never call .toFixed() on a raw value.
 */

export function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** "22.4" / "—" for missing or invalid. */
/** The engine marks its health score ready after an hour of unbroken readings; before that it is only a first guess. */
export function healthPending(a?: { health_ready?: boolean } | null): boolean {
  return a?.health_ready === false;
}
export function healthWait(a?: { health_history_min?: number } | null): string {
  return `collecting readings (${Math.min(60, Math.round(a?.health_history_min ?? 0))} of 60 min)`;
}

export function fmt(v: unknown, digits = 0): string {
  return isNum(v) ? v.toFixed(digits) : "—";
}

/** "22.4°C" / "—": the unit is never shown next to a missing value. */
export function fmtUnit(v: unknown, digits: number, unit: string): string {
  return isNum(v) ? `${v.toFixed(digits)}${unit}` : "—";
}

/** No reading for this long = the device is offline. It posts every 5 minutes, so this is one missed reading
 * plus one minute of grace for network and polling delay (the dashboard polls every 30 s). */
export const STALE_AFTER_MS = 6 * 60_000;

export function ageLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}
