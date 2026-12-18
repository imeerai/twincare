import { ageLabel, STALE_AFTER_MS } from "./safe";

/**
 * One honest answer to "is this data live?". The device posts about every 5 minutes, so a reading up to
 * LIVE_WITHIN_MS old still counts as live; older readings are STALE (shown with their age), and past
 * STALE_AFTER_MS (one missed reading plus a minute) the device is reported as NO SIGNAL.
 * OFFLINE means the cloud data service itself cannot be reached.
 */
export type LiveKind = "connecting" | "live" | "updating" | "stale" | "nosignal" | "offline";

export const LIVE_WITHIN_MS = 6 * 60_000;

export interface LiveInput {
  loading: boolean;
  /** Kind of the worst data-service problem, if any. */
  issue: "empty" | "offline" | "error" | null;
  hasReading: boolean;
  /** Age of the newest sensor reading in ms. */
  dataAgeMs: number | null;
  /** True for a moment after a new reading arrived (the twin is easing to it). */
  updating: boolean;
}

export interface LiveState {
  kind: LiveKind;
  /** Short badge text, e.g. "LIVE". */
  badge: string;
  /** Header text, e.g. "System Online". */
  system: string;
  /** Detail line, e.g. "Last reading 4 min ago". */
  detail: string;
  /** Only live and updating data may animate as live. */
  animated: boolean;
}

export function liveStateOf(i: LiveInput): LiveState {
  const age = i.dataAgeMs;
  const last = age === null ? "No reading received" : `Last reading ${ageLabel(age)} ago`;
  if (i.loading) return { kind: "connecting", badge: "CONNECTING", system: "Connecting", detail: "Waiting for the first answer", animated: false };
  if (i.issue === "offline" || (i.issue === "error" && !i.hasReading))
    return { kind: "offline", badge: "SYSTEM OFFLINE", system: "System Offline", detail: i.hasReading ? `${last}. Cloud data service unreachable` : "Cloud data service unreachable", animated: false };
  if (!i.hasReading || age === null) return { kind: "nosignal", badge: "NO SIGNAL", system: "No Signal", detail: "The device has not sent a reading yet", animated: false };
  if (age > STALE_AFTER_MS) return { kind: "nosignal", badge: "NO SIGNAL", system: "No Signal", detail: last, animated: false };
  if (age > LIVE_WITHIN_MS) return { kind: "stale", badge: "STALE", system: "Data Stale", detail: last, animated: false };
  if (i.updating) return { kind: "updating", badge: "UPDATING", system: "System Online", detail: "New reading received", animated: true };
  return { kind: "live", badge: "LIVE", system: "System Online", detail: age < 10_000 ? "Updated just now" : `Last reading ${ageLabel(age)} ago`, animated: true };
}
