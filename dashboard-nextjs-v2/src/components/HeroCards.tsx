"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Sun, Sprout, Droplet, Leaf, Check, ArrowRight, ChevronRight, Flower2, Apple, Cherry, CircleDot,
  TrendingUp, TrendingDown, Minus, Activity, Lightbulb, Radio, ShieldAlert, CalendarClock, Timer, Wheat,
} from "lucide-react";
import type { AnalysisResult, Reading, ReadingHistoryResponse } from "@/lib/types";
import type { LiveState } from "@/lib/liveState";
import { ageLabel, fmt, healthPending, healthWait, isNum } from "@/lib/safe";
import { formatClockTime, parseRecommendation } from "@/lib/format";
import { recentRun } from "@/lib/history";
import { STAGE_RULES } from "@/lib/referenceRules";
import { daysUntil, etaAge, etaLabel, stageMismatch, harvestOutlook, paceText, type Outlook } from "@/lib/outlook";
import type { MetricTrend } from "@/lib/trend";
import ChartLine from "./ChartLine";
import { LiveBadge, METRIC_COLOR, StatusChip, Waveform, type SensorStatus } from "./ui";
import styles from "./dashboard.module.css";

const BAND_WORD: Record<string, string> = { below: "Low", above: "High", optimal: "OK" };

function soilHealthLabel(band?: string): string {
  if (band === "below") return "Dry";
  if (band === "above") return "Waterlogged";
  if (band === "optimal") return "Balanced";
  return "—";
}

/** Chronological readings (the API returns newest first). */
export const chrono = (h: ReadingHistoryResponse | null) => (h ? [...h.items].reverse() : []);

export const STAGES = ["Germination", "Seedling", "Vegetative", "Flowering", "Fruiting", "Ripening"];
export const STAGE_ICON = { Germination: CircleDot, Seedling: Sprout, Vegetative: Leaf, Flowering: Flower2, Fruiting: Apple, Ripening: Cherry } as const;
const AXIS_DAYS = 70; // the latest typical start of Ripening (reference dataset: 8-10 weeks from sowing)

/** Rule-based plant stress level from the cloud health score and the number of active alerts. Not a prediction model. */
export type StressLevel = "Low" | "Moderate" | "High" | "Critical";
export function stressLevel(analysis: AnalysisResult | null): { level: StressLevel; tone: SensorStatus } | null {
  if (!analysis || healthPending(analysis)) return null;
  const s = analysis.health_score;
  const n = analysis.stress_predictions.length;
  if (s < 40) return { level: "Critical", tone: "critical" };
  if (s < 55) return { level: "High", tone: "warning" };
  if (s < 75 || n > 0) return { level: "Moderate", tone: "warning" };
  return { level: "Low", tone: "optimal" };
}

const fadeUp = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

// ---------------------------------------------------------------------------------------------
// Plant identity
// ---------------------------------------------------------------------------------------------
export function PlantIdentity({ reading, analysis, live }: { reading: Reading | null; analysis: AnalysisResult | null; live: LiveState }) {
  return (
    <div className={styles.identity}>
      <span className={styles.identityIcon} aria-hidden="true"><Leaf size={26} strokeWidth={2} /></span>
      <div className={styles.identityText}>
        <h2 className={styles.identityTitle}>Tomato Plant</h2>
        <p className={styles.identitySub}>
          ESP32-WROOM{reading?.device_id ? ` · ${reading.device_id}` : ""}{analysis ? ` · ${analysis.growth_stage} stage` : ""}
        </p>
      </div>
      <div className={styles.identityLive}>
        <LiveBadge live={live} />
        <span className={styles.identityDetail}>{live.detail}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Growth Analysis (dark panel)
// ---------------------------------------------------------------------------------------------
export function GrowthPanel({
  analysis, outlook, trends = null, stale = false, ageDays = null, ageIsEstimate = false, onOpen, compact = false,
}: {
  analysis: AnalysisResult | null;
  outlook: Outlook;
  trends?: MetricTrend[] | null;
  stale?: boolean;
  ageDays?: number | null;
  ageIsEstimate?: boolean;
  onOpen?: () => void;
  /** Phone layout: current and next stage only, no full timeline. */
  compact?: boolean;
}) {
  const stage = analysis?.growth_stage;
  const cur = stage ? STAGES.indexOf(stage) : -1;
  const next = cur >= 0 && cur < STAGES.length - 1 ? STAGES[cur + 1] : null;
  const pct = isNum(ageDays) ? Math.max(0, Math.min(100, (ageDays / AXIS_DAYS) * 100)) : null;
  const mismatch = stageMismatch(stage, ageIsEstimate ? null : ageDays);
  const pace = analysis?.development_pace;
  const paceLine = paceText(pace, stage);
  const ea = ageIsEstimate ? ageDays : etaAge(stage, ageDays);
  const harvest = harvestOutlook(stage, ea);
  const eta = next && isNum(ea) ? daysUntil(next, ea) : null;
  const etaText = eta ? etaLabel(eta) : "—";
  const stress = stressLevel(analysis);
  const firstReco = analysis?.recommendations[0] ? parseRecommendation(analysis.recommendations[0]) : null;
  const NextIcon = next ? STAGE_ICON[next as keyof typeof STAGE_ICON] : Wheat;

  if (compact) {
    return (
      <motion.div className={styles.stageDuo} {...fadeUp} transition={{ duration: 0.3 }}>
        <div className={styles.stageDuoCell}>
          <span className={styles.stageDuoIcon}><Sprout size={20} /></span>
          <span className={styles.stageDuoText}>
            <small>Current stage</small>
            <strong>{stage ?? "—"}</strong>
            <small>{isNum(ageDays) ? `Day ${ageDays}${ageIsEstimate ? " (est.)" : ""}` : "Age unknown"}</small>
          </span>
        </div>
        <button type="button" className={`${styles.stageDuoCell} ${styles.stageDuoNext}`} onClick={onOpen}>
          <span className={styles.stageDuoIcon}><NextIcon size={20} /></span>
          <span className={styles.stageDuoText}>
            <small>Next stage</small>
            <strong>{next ?? "Final stage"}</strong>
            <small>{next ? (eta ? (eta.hi === 0 ? etaText.toLowerCase() : `in ${etaText}`) : "needs plant age") : "harvest window open"}</small>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button type="button" className={styles.journeyLink} onClick={onOpen}>View Growth Journey <ArrowRight size={14} /></button>
      </motion.div>
    );
  }

  return (
    <motion.section className={`${styles.darkCard} ${styles.growthPanel}`} {...fadeUp} transition={{ duration: 0.35 }} aria-label="Growth analysis">
      <header className={styles.darkHead}>
        <span className={styles.darkIcon}><Sprout size={22} /></span>
        <div className={styles.darkHeadText}>
          <h3>Growth Analysis</h3>
          <p className={pace?.status === "slow" || (!pace && mismatch) ? styles.dkMismatch : undefined} title={paceLine ?? mismatch ?? undefined}>{paceLine ?? (mismatch ? "Stage from the cloud engine: it does not have your planting date yet" : "Current stage and next steps from real sensor data")}</p>
        </div>
        {onOpen && <button type="button" className={styles.ghostBtn} onClick={onOpen}>View Details <ArrowRight size={14} /></button>}
      </header>

      <div className={styles.timelineBox} role="img" aria-label={`Growth timeline: ${stage ?? "stage unknown"}${isNum(ageDays) ? `, day ${ageDays}` : ""}`}>
        <ol className={styles.timeline}>
          {STAGES.map((st, i) => {
            const Icon = STAGE_ICON[st as keyof typeof STAGE_ICON];
            const state = i < cur ? "done" : i === cur ? "now" : "todo";
            const d = i > cur && cur >= 0 && isNum(ea) ? daysUntil(st, ea) : null;
            return (
              <li key={st} className={`${styles.tlStep} ${styles[`tl_${state}`]}`}>
                <span className={styles.tlNode}>{state === "done" ? <Check size={16} strokeWidth={3} /> : <Icon size={16} />}</span>
                <span className={styles.tlName}>{st}</span>
                <span className={styles.tlSub}>{state === "now" ? "Now" : state === "done" ? "Done" : d ? (d.hi === 0 ? "expected by now" : `in ~${d.lo}–${d.hi}d`.replace(/~(\d+)–\1d/, "~$1d")) : " "}</span>
              </li>
            );
          })}
        </ol>
        <div className={styles.tlTrack} aria-hidden="true">
          <span className={styles.tlFill} style={{ width: `${pct ?? 0}%` }} />
          {pct !== null && <span className={styles.tlMarker} style={{ left: `${pct}%` }}><em>{ageIsEstimate ? "~" : ""}Day {ageDays}</em></span>}
        </div>
      </div>

      <dl className={styles.factRow}>
        <div className={styles.fact}>
          <span className={styles.factIcon}><CalendarClock size={18} /></span>
          <dt>Next stage</dt>
          <dd>{next ?? (stage ? "Final stage" : "—")}</dd>
        </div>
        <div className={styles.fact}>
          <span className={styles.factIcon}><Timer size={18} /></span>
          <dt>Estimated time</dt>
          <dd title={ageIsEstimate ? "Estimate from the stage's typical start. Set the planting date for an exact count." : undefined}>{next ? etaText : "—"}</dd>
        </div>
        <div className={styles.fact}>
          <span className={styles.factIcon}><Wheat size={18} /></span>
          <dt>Harvest estimate</dt>
          <dd title={harvest.sub}>{harvest.value}</dd>
        </div>
        <div className={styles.fact}>
          <span className={styles.factIcon}><ShieldAlert size={18} /></span>
          <dt>Plant stress</dt>
          <dd>{stress ? <StatusChip status={stress.tone} className={styles.chipOnDark} /> : "—"}{stress && <span className={styles.factWord}>{stress.level}</span>}</dd>
        </div>
      </dl>

      <ol className={styles.cta} aria-label="Current, trend, prediction, action">
        <li><b>Current</b><span>{analysis ? `${stage} · health ${healthPending(analysis) ? healthWait(analysis) : `${Math.round(analysis.health_score)}/100`}` : "Waiting for analysis"}{stale ? " (last reading)" : ""}</span></li>
        <li>
          <b>Trend</b>
          <span className={styles.ctaChips}>
            {trends && trends.length ? trends.map((t) => (
              <span key={t.key} className={styles.trendChip}>
                {t.dir === "up" ? <TrendingUp size={11} strokeWidth={2.4} /> : t.dir === "down" ? <TrendingDown size={11} strokeWidth={2.4} /> : <Minus size={11} strokeWidth={2.4} />}
                {t.label.split(" ")[0]} {t.dir === "flat" ? "steady" : `${t.perHour > 0 ? "+" : "-"}${Math.abs(t.perHour).toFixed(Math.abs(t.perHour) >= 10 ? 0 : 1)}${t.unit}/h`}
              </span>
            )) : "Not enough readings yet"}
          </span>
        </li>
        <li><b>Prediction</b><span>{outlook.headline}</span></li>
        <li><b>Action</b><span>{firstReco ? `${firstReco.field ? firstReco.field.replace("_", " ") + ": " : ""}${firstReco.text}` : outlook.tone === "stale" ? "Check the device's power and Wi-Fi" : "No action needed right now"}</span></li>
      </ol>
    </motion.section>
  );
}

// ---------------------------------------------------------------------------------------------
// Plant details
// ---------------------------------------------------------------------------------------------
export function PlantDetailsCard({
  reading, analysis, dataAge, stale,
}: {
  reading: Reading | null;
  analysis: AnalysisResult | null;
  dataAge: number | null;
  stale: boolean;
}) {
  const stage = analysis?.growth_stage;
  const rules = stage ? STAGE_RULES[stage] : undefined;
  const range = (m: "humidity" | "soil_moisture" | "light", unit: string) => {
    const o = rules?.[m]?.optimal;
    return o ? `${o[0]}–${o[1]}${unit}` : null;
  };
  const brightH = analysis?.light_bright_hours_24h;
  const lightTarget = range("light", " h");
  const humBand = analysis?.statuses.humidity;
  const soilBand = analysis?.statuses.soil_moisture;
  const score = analysis?.health_score;

  const cells = [
    {
      icon: <Sun size={16} strokeWidth={2} />, label: "Light",
      value: reading ? (reading.light_status === 1 ? "Bright" : "Dim") : "—",
      note: isNum(brightH) ? `${fmt(brightH, 1)} h bright today${lightTarget ? `, needs ${lightTarget}` : ""}` : "bright hours unknown",
      tip: "Light now (sensor), and the bright hours counted over the last 24 h against what this stage needs.",
    },
    {
      icon: <Sprout size={16} strokeWidth={2} />, label: "Soil health", value: soilHealthLabel(soilBand),
      note: reading ? `${fmt(reading.soil_moisture, 0)}%${range("soil_moisture", "%") ? `, needs ${range("soil_moisture", "%")}` : ""}` : "no reading",
      tip: `Soil moisture compared with the ${stage ?? "current stage"} target range.`,
    },
    {
      icon: <Droplet size={16} strokeWidth={2} />, label: "Humidity",
      value: reading ? `${fmt(reading.humidity, 0)}% · ${BAND_WORD[humBand ?? ""] ?? "—"}` : "—",
      note: range("humidity", "%") ? `needs ${range("humidity", "%")}` : "no target for this stage",
      tip: `Air humidity compared with the ${stage ?? "current stage"} target range.`,
    },
    {
      icon: <Leaf size={16} strokeWidth={2} />, label: "Plant health",
      value: healthPending(analysis) ? "Collecting" : score === undefined ? "—" : score >= 70 ? "Healthy" : score >= 40 ? "Stressed" : "Critical",
      note: healthPending(analysis) ? healthWait(analysis) : analysis ? `score ${Math.round(analysis.health_score)}/100, ${analysis.stress_predictions.length} alert${analysis.stress_predictions.length === 1 ? "" : "s"}` : "no analysis yet",
      tip: "Overall score from the cloud analysis: it falls while a metric stays outside its stage target and recovers slowly. It needs an hour of readings first.",
    },
  ];

  return (
    <motion.section className={styles.card} {...fadeUp} transition={{ duration: 0.35, delay: 0.05 }} aria-label="Plant details">
      <header className={styles.cardHead}>
        <div>
          <h3>Plant Details</h3>
          <p className={`${styles.cardSub} ${stale ? styles.subWarn : ""}`}>
            {stale && dataAge !== null ? `Last reading ${ageLabel(dataAge)} ago` : `Live conditions vs ${stage ?? "stage"} targets`}
          </p>
        </div>
      </header>
      <div className={styles.detailsGrid}>
        {cells.map((c) => (
          <div key={c.label} className={styles.detailsCell} title={c.tip}>
            <div className={styles.detailsCellTop}>
              <span className={styles.detailsCellIcon}>{c.icon}</span>
              <span className={styles.detailsCellLabel}>{c.label}</span>
            </div>
            <div className={styles.detailsCellValue}>{c.value}</div>
            <div className={styles.detailsCellNote}>{c.note}</div>
          </div>
        ))}
      </div>
    </motion.section>
  );
}

// ---------------------------------------------------------------------------------------------
// Live signal
// ---------------------------------------------------------------------------------------------
const EXPECTED_EVERY_MS = 5 * 60_000; // the device posts a reading about every 5 minutes

export function SignalCard({
  history, dataAge, live, onOpenTrends,
}: {
  history: ReadingHistoryResponse | null;
  dataAge: number | null;
  live: LiveState;
  onOpenTrends?: () => void;
}) {
  const items = recentRun(chrono(history).filter((r) => isNum(r.temperature)));
  const values = items.map((r) => r.temperature);
  const nextIn = dataAge !== null ? Math.max(0, Math.round((EXPECTED_EVERY_MS - dataAge) / 60_000)) : null;
  const running = live.kind === "live" || live.kind === "updating";
  const sub =
    live.kind === "offline" || live.kind === "nosignal" ? live.detail
    : live.kind === "stale" ? `${live.detail}. Waiting for the next one`
    : live.kind === "updating" ? "Updating sensors…"
    : nextIn !== null && nextIn > 0 ? `All sensors reporting · next in ~${nextIn} min` : "All sensors reporting";
  return (
    <motion.section className={`${styles.card} ${styles.signalCard2}`} {...fadeUp} transition={{ duration: 0.35, delay: 0.1 }} aria-label="Live signal">
      <header className={styles.cardHead}>
        <span className={`${styles.cardIcon} ${running ? "" : styles.cardIconMuted}`}><Activity size={18} /></span>
        <div className={styles.cardHeadText}>
          <h3>Live Reading</h3>
          <p className={styles.cardSub}>{sub}</p>
        </div>
        <LiveBadge live={live} size="sm" />
      </header>
      <Waveform values={values} kind={live.kind} />
      <footer className={styles.signalFoot}>
        <span>{values.length > 1 ? `${formatClockTime(items[0].timestamp)}–${formatClockTime(items[items.length - 1].timestamp)} · temperature` : "no readings"}</span>
        {onOpenTrends && <button type="button" className={styles.linkBtn} onClick={onOpenTrends}>Open Analytics <ArrowRight size={12} /></button>}
      </footer>
    </motion.section>
  );
}

// ---------------------------------------------------------------------------------------------
// Trends & predictions
// ---------------------------------------------------------------------------------------------
export const SERIES = [
  { key: "temperature" as const, label: "Temperature °C", short: "Temp", color: METRIC_COLOR.temperature },
  { key: "humidity" as const, label: "Humidity %", short: "Humidity", color: METRIC_COLOR.humidity },
  { key: "soil_moisture" as const, label: "Soil moisture %", short: "Soil", color: METRIC_COLOR.soil_moisture },
];
export const RANGES = [
  { label: "1 h", ms: 3_600_000 },
  { label: "6 h", ms: 6 * 3_600_000 },
  { label: "All loaded", ms: Infinity },
];

export function TrendsPanel({
  history, trends, outlook, stale, onOpen, compact = false,
}: {
  history: ReadingHistoryResponse | null;
  trends: MetricTrend[] | null;
  outlook: Outlook;
  stale: boolean;
  onOpen?: () => void;
  compact?: boolean;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [rangeMs, setRangeMs] = useState<number>(Infinity);
  const all = useMemo(() => recentRun(chrono(history)), [history]);
  const newest = all.length ? all[all.length - 1].timestamp : 0;
  const span = all.length > 1 ? newest - all[0].timestamp : 0;
  const rows = useMemo(() => all.filter((r) => rangeMs === Infinity || r.timestamp >= newest - rangeMs), [all, rangeMs, newest]);
  const xs = useMemo(() => rows.map((r) => r.timestamp), [rows]);
  const series = useMemo(
    () => SERIES.filter((s) => !hidden.includes(s.key)).map((s) => ({ label: s.label, color: s.color, values: rows.map((r) => (isNum(r[s.key]) ? r[s.key] : null)), fill: false })),
    [rows, hidden]
  );
  const toggle = (k: string) => setHidden((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k]));
  const tiles = trends?.slice(0, 3) ?? [];

  return (
    <motion.section className={styles.card} {...fadeUp} transition={{ duration: 0.35, delay: 0.08 }} aria-label="Trends and predictions">
      <header className={styles.cardHead}>
        <span className={styles.cardIcon}><TrendingUp size={18} /></span>
        <div className={styles.cardHeadText}>
          <h3>{compact ? "Environmental Trends" : "Trends & Predictions"}</h3>
          <p className={styles.cardSub}>Stored readings{stale ? " (the last ones the device sent)" : ""}</p>
        </div>
        {span > RANGES[0].ms && (
          <div className={styles.rangeChips} role="group" aria-label="Chart range">
            {RANGES.filter((r) => r.ms === Infinity || span > r.ms).map((r) => (
              <button key={r.label} type="button" aria-pressed={rangeMs === r.ms} className={`${styles.rangeChip} ${rangeMs === r.ms ? styles.rangeChipOn : ""}`} onClick={() => setRangeMs(r.ms)}>{r.label}</button>
            ))}
          </div>
        )}
      </header>
      {rows.length > 1 ? (
        <div className={styles.trendsBody}>
          <div className={styles.trendsChartCol}>
            <div className={styles.legend} role="group" aria-label="Series">
              {SERIES.map((s) => (
                <button key={s.key} type="button" aria-pressed={!hidden.includes(s.key)} className={`${styles.legendBtn} ${hidden.includes(s.key) ? styles.legendOff : ""}`} onClick={() => toggle(s.key)}>
                  <span className={styles.legendDot} style={{ background: s.color }} />{s.short}
                </button>
              ))}
            </div>
            <div className={styles.trendsChart}>
              <ChartLine labels={[]} xValues={xs} series={series} ariaLabel="Temperature, humidity and soil moisture over the loaded readings" />
            </div>
          </div>
          {!compact && (
            <div className={styles.trendTiles}>
              {tiles.map((t) => (
                <div key={t.key} className={styles.trendTile}>
                  <span className={`${styles.trendTileIcon} ${t.dir === "flat" ? "" : t.dir === "up" ? styles.tileUp : styles.tileDown}`}>
                    {t.dir === "up" ? <TrendingUp size={16} /> : t.dir === "down" ? <TrendingDown size={16} /> : <Minus size={16} />}
                  </span>
                  <span className={styles.trendTileText}>
                    <small>{t.label}</small>
                    <strong>{t.dir === "flat" ? "Steady" : `${t.perHour > 0 ? "+" : "−"}${Math.abs(t.perHour).toFixed(Math.abs(t.perHour) >= 10 ? 0 : 1)}${t.unit}/h`}</strong>
                    <small>last {t.spanH.toFixed(1)} h</small>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className={styles.emptyNote}>Not enough stored readings to draw a trend yet. The chart appears after the next reading.</p>
      )}
      <p className={styles.predLine}><Lightbulb size={14} aria-hidden="true" /> <span><b>Prediction:</b> {outlook.headline}</span></p>
      {onOpen && <button type="button" className={styles.linkBtn} onClick={onOpen}>Full analysis <ArrowRight size={12} /></button>}
    </motion.section>
  );
}

// ---------------------------------------------------------------------------------------------
// Task suggestions (the engine's own recommendations; every button opens a real page)
// ---------------------------------------------------------------------------------------------
const FIELD_ICON: Record<string, typeof Sun> = { light: Sun, soil_moisture: Sprout, humidity: Droplet };

export function TaskSuggestions({ analysis, onOpen, compact = false }: { analysis: AnalysisResult | null; onOpen: (field: string | null) => void; compact?: boolean }) {
  const recos = (analysis?.recommendations ?? []).map(parseRecommendation).slice(0, compact ? 2 : 3);
  return (
    <motion.section className={`${styles.darkCard} ${styles.tasks}`} {...fadeUp} transition={{ duration: 0.35, delay: 0.12 }} aria-label="Alerts and recommendations">
      <header className={styles.darkHead}>
        <span className={styles.darkIcon}><Leaf size={20} /></span>
        <div className={styles.darkHeadText}>
          <h3>{compact ? "Alerts & Recommendations" : "Task Suggestions"}</h3>
          <p>{analysis ? "Recommended by the TwinCare analysis" : "Waiting for the analysis"}</p>
        </div>
        <button type="button" className={styles.ghostBtn} onClick={() => onOpen(null)}>View All <ArrowRight size={14} /></button>
      </header>
      {recos.length ? (
        <ul className={styles.taskGrid}>
          {recos.map((r, i) => {
            const Icon = (r.field && FIELD_ICON[r.field]) || Lightbulb;
            return (
              <li key={i} className={styles.taskItem}>
                <span className={styles.taskIcon}><Icon size={18} /></span>
                <span className={styles.taskText}>
                  <strong>{r.text}</strong>
                  <small>{r.field ? r.field.replace("_", " ") : "general"}</small>
                </span>
                <button type="button" className={styles.taskBtn} onClick={() => onOpen(r.field)}>View Guide</button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.taskEmpty}>{analysis ? "Every metric is in its optimal band. Nothing to do right now." : "Recommendations appear once the first analysis arrives."}</p>
      )}
    </motion.section>
  );
}

// ---------------------------------------------------------------------------------------------
// Recent activity (phone): real stored readings and the active alerts
// ---------------------------------------------------------------------------------------------
export function RecentActivity({ history, analysis, now }: { history: ReadingHistoryResponse | null; analysis: AnalysisResult | null; now: number }) {
  const rows = (history?.items ?? []).slice(0, 3);
  return (
    <section className={`${styles.darkCard} ${styles.activity}`} aria-label="Recent activity">
      <header className={styles.darkHead}>
        <span className={styles.darkIcon}><Radio size={20} /></span>
        <div className={styles.darkHeadText}><h3>Recent Activity</h3></div>
      </header>
      {rows.length ? (
        <ul className={styles.activityList}>
          {rows.map((r) => (
            <li key={r.timestamp}>
              <span>{r.replayed ? "Backlog reading replayed" : "Sensor reading received"}</span>
              <time dateTime={new Date(r.timestamp).toISOString()}>{ageLabel(Math.max(0, now - r.timestamp))} ago</time>
            </li>
          ))}
          {analysis && <li><span>Analysis: {analysis.stress_predictions.length ? `${analysis.stress_predictions.length} active alert${analysis.stress_predictions.length === 1 ? "" : "s"}` : "all metrics optimal"}</span><time>{ageLabel(Math.max(0, now - analysis.timestamp))} ago</time></li>}
        </ul>
      ) : (
        <p className={styles.taskEmpty}>No readings stored yet.</p>
      )}
    </section>
  );
}
