export function bandClassName(band: string | undefined): "above" | "optimal" | "below" | "" {
  if (band === "above" || band === "optimal" || band === "below") return band;
  return "";
}

/** Recommendations come back as "[field] action text" - split for display. */
export function parseRecommendation(text: string): { field: string | null; text: string } {
  const match = text.match(/^\[([a-z_]+)]\s*(.*)$/i);
  if (!match) return { field: null, text };
  return { field: match[1], text: match[2] };
}

export function formatRelativeTime(ms: number | null): string {
  if (!ms) return "never";
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 5) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr}h ago`;
}

export function formatClockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Today as yyyy-mm-dd in local time (for <input type="date" max>). */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Plant age in days from a yyyy-mm-dd planting date; planting day = Day 1. null if empty, invalid or in the future. */
export function plantAgeDays(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const now = new Date();
  // UTC calendar-day math, so a DST change can't shift the count.
  const days =
    Math.round(
      (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86_400_000
    ) + 1;
  return days >= 1 ? days : null;
}
