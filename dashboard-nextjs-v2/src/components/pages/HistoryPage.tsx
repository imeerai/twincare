"use client";

import { useEffect, useMemo, useState } from "react";
import { Thermometer, Droplet, Sprout, Sun, Clock, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { fetchReadingHistory, getDefaultDeviceId, ApiRequestError } from "@/lib/api";
import type { AnalysisResult, Reading } from "@/lib/types";
import { ageLabel, fmt, isNum, STALE_AFTER_MS } from "@/lib/safe";
import { bandOf, STAGE_RULES } from "@/lib/referenceRules";
import { brightHours, findGaps, gapify, lightSegments, shareInBand, spanLabel, yRange } from "@/lib/history";
import ChartLine from "../ChartLine";
import { LightGauge } from "../ui";
import styles from "../dashboard.module.css";

const FETCH_LIMIT = 200; // the most the API hands back in one call (newest first); drawn on real timestamps below
const DAY_MS = 24 * 3_600_000;

/** The last 24 h of readings, oldest first: one call, plus older pages (start/end in ms) while a call comes back full. */
async function fetchLastDay(deviceId: string, signal: AbortSignal): Promise<Reading[]> {
  const first = (await fetchReadingHistory(deviceId, { limit: FETCH_LIMIT }, signal)).items;
  if (!first.length) return [];
  const since = Math.max(...first.map((r) => r.timestamp)) - DAY_MS;
  const out = [...first];
  let page = first;
  while (page.length === FETCH_LIMIT) {
    const oldest = Math.min(...page.map((r) => r.timestamp));
    if (oldest <= since) break;
    page = (await fetchReadingHistory(deviceId, { start: String(since), end: String(oldest - 1), limit: FETCH_LIMIT }, signal)).items;
    out.push(...page);
  }
  return out.filter((r) => r.timestamp >= since).sort((a, b) => a.timestamp - b.timestamp);
}

type RuleKey = "temperature" | "humidity" | "soil_moisture";
const METRICS: { key: RuleKey; label: string; color: string; unit: string; icon: typeof Thermometer; what: string }[] = [
  { key: "temperature", label: "Temperature", color: "#F97316", unit: "°C", icon: Thermometer, what: "Air temperature at the plant." },
  { key: "humidity", label: "Humidity", color: "#3B82F6", unit: "%", icon: Droplet, what: "Relative humidity of the air around the plant." },
  { key: "soil_moisture", label: "Soil moisture", color: "#059669", unit: "%", icon: Sprout, what: "Water content of the soil (0 = bone dry, 100 = saturated)." },
];

const RANGES = [
  { label: "Last hour", ms: 3_600_000 },
  { label: "Last 6 h", ms: 6 * 3_600_000 },
  { label: "Last 24 h", ms: Infinity },
];

const when = (ms: number) => new Date(ms).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function HistoryPage({ deviceId, analysis }: { deviceId?: string; analysis: AnalysisResult | null }) {
  const [all, setAll] = useState<Reading[] | null>(null); // oldest first
  const [error, setError] = useState<string | null>(null);
  const [rangeMs, setRangeMs] = useState<number>(Infinity);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetchLastDay(deviceId ?? getDefaultDeviceId(), controller.signal)
      .then((items) => {
        if (cancelled) return;
        setAll(items);
        setError(null);
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
        setError(err instanceof ApiRequestError ? err.message : "Couldn't load history.");
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [deviceId]);

  const newest = all && all.length ? all[all.length - 1].timestamp : null;
  const fullSpan = all && all.length > 1 ? all[all.length - 1].timestamp - all[0].timestamp : 0;
  const rows = useMemo(() => (all ? all.filter((r) => rangeMs === Infinity || r.timestamp >= all[all.length - 1].timestamp - rangeMs) : []), [all, rangeMs]);
  const xs = rows.map((r) => r.timestamp);
  const span = rows.length > 1 ? xs[xs.length - 1] - xs[0] : 0;
  const gaps = findGaps(xs);
  const replayed = rows.filter((r) => r.replayed).length;
  const stage = analysis?.growth_stage;
  const stageRules = stage ? STAGE_RULES[stage] : undefined;
  const newestAge = newest !== null ? Date.now() - newest : null;
  const segs = lightSegments(rows);
  const brightNow = rows.length ? rows[rows.length - 1].light_status === 1 : null;
  const lightTarget = stageRules?.light?.optimal;
  const lightBand = analysis?.statuses.light;
  const brightCount = rows.filter((r) => r.light_status === 1).length;

  // Old data: say so once as a short pop-up from the top (like the app's other notices), not as a permanent strip.
  const isStale = newestAge !== null && newestAge > STALE_AFTER_MS;
  const [staleToast, setStaleToast] = useState(true);
  useEffect(() => {
    if (!isStale || !staleToast) return;
    const t = setTimeout(() => setStaleToast(false), 6000);
    return () => clearTimeout(t);
  }, [isStale, staleToast]);

  return (
    <div className={styles.tabPage}>
      <section className={styles.panel}>
        <div className={styles.histHead}>
          <div className={styles.panelHead} style={{ margin: 0 }}>
            <p className={styles.panelHint}>
              Every chart below is drawn from readings stored in the cloud, each at the time it was measured. The shaded band is the {stage ?? "growth-stage"} target range.
            </p>
          </div>
          {all && fullSpan > RANGES[0].ms && (
            <div className={styles.rangeChips} role="group" aria-label="Time range">
              {RANGES.filter((r) => r.ms === Infinity || fullSpan > r.ms).map((r) => (
                <button key={r.label} type="button" className={`${styles.rangeChip} ${rangeMs === r.ms ? styles.rangeChipOn : ""}`} aria-pressed={rangeMs === r.ms} onClick={() => setRangeMs(r.ms)}>
                  {r.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {error && <p className={styles.emptyNote}>{error}</p>}
        {!all ? (
          <p className={styles.emptyNote}>Loading{"…"}</p>
        ) : all.length === 0 ? (
          <p className={styles.emptyNote}>No readings stored yet. Once the device reports, its history appears here.</p>
        ) : (
          <>
            <AnimatePresence>
              {isStale && staleToast && (
                <motion.div
                  className={`${styles.errorBanner} ${styles.banner_warn}`}
                  role="status"
                  initial={{ opacity: 0, y: -70, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -40, scale: 0.97 }}
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                >
                  <span className={styles.toastIcon} aria-hidden="true"><Clock size={18} /></span>
                  <span className={styles.toastBody}>
                    <strong>Showing older readings</strong>
                    <span>The newest stored reading is {ageLabel(newestAge!)} old, so this is the last stretch the device reported, not the present.</span>
                  </span>
                  <button type="button" className={styles.toastClose} aria-label="Dismiss" onClick={() => setStaleToast(false)}><X size={16} /></button>
                  <span className={styles.toastTimer} style={{ animationDuration: "6s" }} aria-hidden="true" />
                </motion.div>
              )}
            </AnimatePresence>

            <div className={styles.histStats}>
              <div className={styles.histStat} title="Readings in the selected range.">
                <span className={styles.histStatLabel}>Readings</span>
                <span className={styles.histStatValue}>{rows.length}</span>
                <span className={styles.histStatSub}>over {spanLabel(span)}</span>
              </div>
              <div className={styles.histStat} title="First and last reading in the range.">
                <span className={styles.histStatLabel}>Period</span>
                <span className={styles.histStatValue}>{rows.length ? when(xs[0]) : "—"}</span>
                <span className={styles.histStatSub}>to {rows.length ? when(xs[xs.length - 1]) : "—"}</span>
              </div>
              <div className={styles.histStat} title="The device should report about every 5 minutes. A longer silence is a gap.">
                <span className={styles.histStatLabel}>Connection gaps</span>
                <span className={styles.histStatValue}>{gaps.count === 0 ? "None" : gaps.count}</span>
                <span className={styles.histStatSub}>{gaps.count === 0 ? "every reading on time" : `~${gaps.missing} readings missing, ${spanLabel(gaps.totalMs)} silent`}</span>
              </div>
              <div className={styles.histStat} title="Readings the device stored on its memory card during a Wi-Fi outage and sent later.">
                <span className={styles.histStatLabel}>Sent from backup</span>
                <span className={styles.histStatValue}>{replayed}</span>
                <span className={styles.histStatSub}>{replayed ? "recovered after an outage" : "all sent live"}</span>
              </div>
            </div>

            <div className={styles.histGrid}>
              {METRICS.map((m) => {
                const vals = rows.map((r) => (isNum(r[m.key]) ? r[m.key] : null));
                const valid = vals.filter(isNum);
                const now = [...vals].reverse().find(isNum);
                const band = stageRules?.[m.key]?.optimal ?? null;
                const verdict = band ? bandOf(now, band) : "unknown";
                const g = gapify(xs, vals);
                const range = valid.length > 1 ? yRange(valid, band, m.key === "temperature" ? 4 : 10, m.key === "temperature" ? undefined : 0, m.key === "temperature" ? undefined : 100) : null;
                const inBand = shareInBand(vals, band);
                const Icon = m.icon;
                return (
                  <article key={m.key} className={styles.histCard} title={m.what}>
                    <header className={styles.histCardHead}>
                      <span className={styles.histCardTitle}><Icon size={15} strokeWidth={2.1} /> {m.label}</span>
                      {band && verdict !== "unknown" && (
                        <span className={`${styles.verdict} ${verdict === "optimal" ? styles.verdictOk : styles.verdictWarn}`}>
                          {verdict === "optimal" ? "In range" : verdict === "below" ? "Too low" : "Too high"}
                        </span>
                      )}
                    </header>
                    <div className={styles.histNowRow}>
                      <span className={styles.histNow}>{fmt(now, m.key === "temperature" ? 1 : 0)}<small>{m.unit}</small></span>
                      <span className={styles.histTarget}>{band ? `${stage} target ${band[0]}–${band[1]}${m.unit}` : "no target for this stage"}</span>
                    </div>
                    <div className={styles.histChart}>
                      {range ? (
                        <ChartLine labels={[]} xValues={g.xs} band={band} bandLabel={band ? `Optimal ${band[0]}\u2013${band[1]}${m.unit}` : undefined} yMin={range.yMin} yMax={range.yMax} series={[{ label: `${m.label} ${m.unit}`, color: m.color, values: g.vs }]} ariaLabel={`${m.label} history`} />
                      ) : (
                        <p className={styles.emptyNote}>Not enough readings in this range.</p>
                      )}
                    </div>
                    <div className={styles.metricStatRow}>
                      <span className={styles.metricStat}>min <strong>{valid.length ? fmt(Math.min(...valid), 1) : "—"}</strong></span>
                      <span className={styles.metricStat}>avg <strong>{valid.length ? fmt(valid.reduce((a, b) => a + b, 0) / valid.length, 1) : "—"}</strong></span>
                      <span className={styles.metricStat}>max <strong>{valid.length ? fmt(Math.max(...valid), 1) : "—"}</strong></span>
                      {inBand !== null && <span className={styles.metricStat}>in target <strong>{Math.round(inBand)}%</strong> of the time</span>}
                    </div>
                  </article>
                );
              })}

              {/* Same layout as the other cards: header + verdict, value + target, the visual, then a stats row. */}
              <article className={styles.histCard} title="The light sensor reports only bright or dim, so the cloud counts bright hours per 24 h and that count is compared with the stage target.">
                <header className={styles.histCardHead}>
                  <span className={styles.histCardTitle}><Sun size={15} strokeWidth={2.1} /> Light</span>
                  {lightBand && lightBand !== "unknown" && (
                    <span className={`${styles.verdict} ${lightBand === "optimal" ? styles.verdictOk : styles.verdictWarn}`}>
                      {lightBand === "optimal" ? "In range" : lightBand === "below" ? "Too low" : "Too high"}
                    </span>
                  )}
                </header>
                <div className={styles.histNowRow}>
                  <span className={styles.histNow}>{analysis ? fmt(analysis.light_bright_hours_24h, 1) : "—"}<small>h / 24 h</small></span>
                  <span className={styles.histTarget}>{lightTarget ? `${stage} target ${lightTarget[0]}–${lightTarget[1]} h bright per day` : "no target for this stage"}</span>
                </div>
                <div className={`${styles.histChart} ${styles.histChartGauge}`}>
                  {analysis ? <><LightGauge hours={analysis.light_bright_hours_24h} target={lightTarget ?? null} />{analysis.light_bright_hours_24h === null && <p className={styles.emptyNote}>Bright hours need 20 h of readings; {fmt(analysis.light_coverage_h, 1)} h so far.</p>}</> : <p className={styles.emptyNote}>Waiting for the analysis.</p>}
                </div>
                <div className={styles.metricStatRow}>
                  <span className={styles.metricStat}>now <strong>{brightNow === null ? "—" : brightNow ? "Bright" : "Dim"}</strong></span>
                  <span className={styles.metricStat}>bright readings <strong>{brightCount}/{rows.length}</strong></span>
                  <span className={styles.metricStat}>bright in this range <strong>{fmt(brightHours(segs), 1)} h</strong> of {spanLabel(span)}</span>
                </div>
              </article>
            </div>

            <details className={styles.rawDetails}>
              <summary>Raw readings behind these charts (newest 30)</summary>
              <div className={styles.rawScroll}>
                <table className={styles.rawTable}>
                  <thead>
                    <tr><th>Time</th><th>Temp</th><th>Humidity</th><th>Soil</th><th>Light</th><th>Source</th></tr>
                  </thead>
                  <tbody>
                    {[...rows].reverse().slice(0, 30).map((r) => (
                      <tr key={`${r.timestamp}-${r.reading_no}`}>
                        <td>{when(r.timestamp)}</td>
                        <td>{fmt(r.temperature, 1)}{"°C"}</td>
                        <td>{fmt(r.humidity, 0)}%</td>
                        <td>{fmt(r.soil_moisture, 0)}%</td>
                        <td>{r.light_status === 1 ? "Bright" : "Dim"}</td>
                        <td>{r.replayed ? "backup" : "live"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>
    </div>
  );
}
