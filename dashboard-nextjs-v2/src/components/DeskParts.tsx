"use client";

// Desktop (>= 1100 px) building blocks for the reference layout. Same real data as everywhere else; only the presentation differs.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import {
  Home, TrendingUp, History, Bell, Workflow, PlayCircle, Sprout, Leaf, ChevronRight, ChevronDown, Check, ArrowRight,
  CalendarClock, Timer, Wheat, BarChart3, Calendar, TrendingDown, Minus, Lightbulb, Sun, Droplet, X,
} from "lucide-react";
import type { AnalysisResult, Reading, ReadingHistoryResponse } from "@/lib/types";
import type { LiveState } from "@/lib/liveState";
import { healthPending, healthWait, isNum } from "@/lib/safe";
import { recentRun } from "@/lib/history";
import { parseRecommendation } from "@/lib/format";
import { daysUntil, etaAge, etaLabel, stageMismatch, harvestOutlook, paceText, type Outlook } from "@/lib/outlook";
import type { MetricTrend } from "@/lib/trend";
import ChartLine from "./ChartLine";
import { STAGES, STAGE_ICON, SERIES, RANGES, chrono } from "./HeroCards";
import type { TabId } from "./Sidebar";
import PairDevices from "./PairDevices";
import styles from "./dashboard.module.css";

const fadeUp = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

// --- scale ---------------------------------------------------------------------------------------
/** The desktop UI is designed on a 1344x896 canvas and scaled to the real window, so it looks the same on every monitor. null below 1100 px. */
export function useDeskScale(): { z: number; w: number; h: number } | null | undefined {
  // undefined = window size not measured yet (server render + first client render); null = below 1100 px.
  const [s, setS] = useState<{ z: number; w: number; h: number } | null | undefined>(undefined);
  useEffect(() => {
    const f = () => {
      const W = window.innerWidth, H = window.innerHeight;
      if (W < 1100) return setS(null);
      const z = Math.max(0.55, Math.min(1.6, H / 896, W / 1100));
      setS({ z, w: W / z, h: H / z });
    };
    f();
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return s;
}

// --- sidebar -------------------------------------------------------------------------------------
const ITEMS: { id: TabId; label: string; title: string; icon: typeof Home }[] = [
  { id: "overview", label: "Dashboard", title: "Dashboard", icon: Home },
  { id: "trends", label: "Analytics", title: "Analytics: trends and forecast", icon: TrendingUp },
  { id: "history", label: "History", title: "History of stored readings", icon: History },
  { id: "recommendations", label: "Alerts", title: "Alerts and recommendations", icon: Bell },
  { id: "demo", label: "Demo", title: "Scripted demo run", icon: PlayCircle },
  { id: "workflow", label: "How it works", title: "How it works", icon: Workflow },
];

const LEAF = "M10 190 C 8 90 70 20 190 8 C 196 100 140 178 10 190 Z";

export function DeskSidebar({ active, onChange, alertCount, live }: { active: TabId; onChange: (t: TabId) => void; alertCount: number; live: LiveState }) {
  const state = live.kind === "live" || live.kind === "updating" ? "Connected" : live.kind === "stale" ? "Stale" : live.kind === "connecting" ? "Connecting" : live.kind === "nosignal" ? "No signal" : "Offline";
  const deviceInner = (
    <>
      <span className={styles.dkDeviceIcon}><Sprout size={16} strokeWidth={1.8} /></span>
      <span className={styles.dkDeviceName}>Device</span>
      <span className={styles.dkDeviceState}><i aria-hidden="true" />{state}</span>
    </>
  );
  return (
    <nav className={styles.dkSide} aria-label="Sections">
      <svg className={styles.dkSideLeafTop} viewBox="0 0 200 200" aria-hidden="true"><path d={LEAF} /><path d="M10 190 C 70 120 120 70 190 8" className={styles.dkVein} /></svg>
      <svg className={styles.dkSideLeafBot} viewBox="0 0 200 200" aria-hidden="true"><path d={LEAF} /><path d="M10 190 C 70 120 120 70 190 8" className={styles.dkVein} /></svg>
      <ul className={styles.dkNav}>
        {ITEMS.map(({ id, label, title, icon: Icon }) => (
          <li key={id}>
            <button type="button" className={`${styles.dkNavItem} ${active === id ? styles.dkNavActive : ""}`} aria-current={active === id ? "page" : undefined} title={title} onClick={(e) => { e.currentTarget.blur(); onChange(id); }}>
              <span className={styles.dkNavIcon}>
                <Icon size={26} strokeWidth={1.6} />
                {id === "recommendations" && alertCount > 0 && <span className={styles.dkNavBadge} aria-label={`${alertCount} new`}>{alertCount}</span>}
              </span>
              <span className={styles.dkNavLabel}>{label}</span>
            </button>
          </li>
        ))}
      </ul>
      {/* The Device card is also the "open on phone" button when this is the owner's PC. */}
      <PairDevices className={`${styles.dkDevice} ${styles[`dkDevice_${live.kind}`]} ${styles.dkDeviceBtn}`} fallback={<div className={`${styles.dkDevice} ${styles[`dkDevice_${live.kind}`]}`} title={live.detail} role="status">{deviceInner}</div>}>
        {deviceInner}
      </PairDevices>
    </nav>
  );
}

// --- left panel ----------------------------------------------------------------------------------

export function DeskIdentity({ reading, ageDays, ageIsEstimate, planted, onOpen }: { reading: Reading | null; ageDays: number | null; ageIsEstimate: boolean; planted: string; onOpen: () => void }) {
  const date = planted ? new Date(planted + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : null;
  const day = isNum(ageDays) ? `${ageIsEstimate ? "~" : ""}Day ${ageDays}${ageIsEstimate ? " (est.)" : ""}` : "Age unknown";
  return (
    <button type="button" className={styles.dkIdentity} onClick={onOpen} aria-haspopup="dialog" title="Plant details">
      <span className={styles.dkIdIcon} aria-hidden="true"><Leaf size={28} strokeWidth={1.9} /></span>
      <div className={styles.dkIdText}>
        <div className={styles.dkIdTitleRow}><h2>Tomato Plant</h2></div>
        <p>{day}{reading?.device_id ? ` · ${reading.device_id}` : ""}{date ? ` · planted ${date}` : ""}</p>
      </div>
      <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" className={styles.dkIdChev} />
    </button>
  );
}

export function PlantHealthCard({ analysis }: { analysis: AnalysisResult | null }) {
  const pending = healthPending(analysis);
  const s = analysis && !pending ? Math.round(analysis.health_score) : null;
  const word = pending ? "Collecting" : s === null ? "—" : s >= 75 ? "Healthy" : s >= 55 ? "Fair" : s >= 40 ? "Stressed" : "Critical";
  const tone = s === null ? "none" : s >= 75 ? "ok" : s >= 40 ? "warn" : "bad";
  return (
    <div className={`${styles.dkLiveCard} ${styles.dkHealthTop} ${styles[`dkHealth_${tone}`]}`} role="status">
      <span className={styles.dkLiveIcon} aria-hidden="true"><Leaf size={20} strokeWidth={1.8} color="#fff" /></span>
      <div className={styles.dkLiveBody}>
        <strong>{word}</strong>
        <span className={styles.dkLiveAge}>Plant health{pending ? ` · ${healthWait(analysis)}` : s === null ? "" : ` · ${s}/100`}</span>
        <span className={styles.dkProg} aria-hidden="true"><b style={{ width: `${s ?? 0}%` }} /></span>
      </div>
    </div>
  );
}

export function PlantBar({ deviceId, planted, onOpen }: { deviceId?: string; planted: string; onOpen: () => void }) {
  const date = planted ? new Date(planted + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
  return (
    <button type="button" className={styles.dkPlantBar} onClick={onOpen} aria-haspopup="dialog">
      <span className={styles.dkPlantIcon} aria-hidden="true"><Leaf size={22} strokeWidth={1.8} /></span>
      <span className={styles.dkPlantText}>
        <strong>Tomato Plant</strong>
        <small>ID: {deviceId ?? "—"} <b aria-hidden="true">|</b> Planted: {date ?? "not set"}</small>
      </span>
      <ChevronRight size={20} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

export function PlantDialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className={styles.dkOverlay} onClick={onClose}>
      <motion.div className={styles.dkDialog} role="dialog" aria-modal="true" aria-label="Plant details" onClick={(e) => e.stopPropagation()} initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.18 }}>
        <button type="button" className={styles.dkDialogClose} aria-label="Close" onClick={onClose}><X size={18} /></button>
        {children}
      </motion.div>
    </div>
  );
}

// --- right column --------------------------------------------------------------------------------
export function DeskGrowth({ analysis, ageDays, ageIsEstimate, onOpen }: { analysis: AnalysisResult | null; ageDays: number | null; ageIsEstimate: boolean; onOpen: () => void }) {
  const stage = analysis?.growth_stage;
  const mismatch = stageMismatch(stage, ageIsEstimate ? null : ageDays);
  const pace = analysis?.development_pace;
  const paceLine = paceText(pace, stage);
  const ea = ageIsEstimate ? ageDays : etaAge(stage, ageDays);
  const cur = stage ? STAGES.indexOf(stage) : -1;
  const next = cur >= 0 && cur < STAGES.length - 1 ? STAGES[cur + 1] : null;
  const start = 0;
  const win = STAGES; // all six stages, always
  const eta = next && isNum(ea) ? daysUntil(next, ea) : null;
  const etaText = eta ? etaLabel(eta) : "—";
  const harvest = harvestOutlook(stage, ea);
  return (
    <motion.section className={styles.dkGrowth} {...fadeUp} transition={{ duration: 0.35 }} aria-label="Growth analysis">
      <header className={styles.dkDarkHead}>
        <span className={styles.dkDarkIcon}><Sprout size={26} strokeWidth={1.6} /></span>
        <div><h3>Growth Analysis</h3><p className={pace?.status === "slow" || (!pace && mismatch) ? styles.dkMismatch : undefined} title={paceLine ?? mismatch ?? undefined}>{paceLine ?? (mismatch ? `Stage from the cloud engine: it does not have your planting date yet` : "Stage and next steps from real sensor data")}</p></div>
        <button type="button" className={styles.dkPill} onClick={onOpen}>View Details <ArrowRight size={15} /></button>
      </header>
      <div className={styles.dkTimeline} role="img" aria-label={`Growth timeline: ${stage ?? "stage unknown"}${isNum(ageDays) ? `, day ${ageDays}` : ""}`}>
        <ol>
          {win.map((st, k) => {
            const i = start + k;
            const state = i < cur ? "done" : i === cur ? "now" : "todo";
            const Icon = STAGE_ICON[st as keyof typeof STAGE_ICON];
            const d = state === "todo" && cur >= 0 && isNum(ea) ? daysUntil(st, ea) : null;
            return (
              <li key={st} className={`${styles.dkTl} ${styles[`dkTl_${state}`]}`}>
                <span className={styles.dkTlNode}>{state === "done" ? <Check size={20} strokeWidth={2.6} /> : <Icon size={state === "now" ? 24 : 20} strokeWidth={1.7} />}</span>
                <span className={styles.dkTlName}>{st}</span>
                <span className={styles.dkTlSub}>{state === "done" ? "Done" : state === "now" ? "Current" : d ? etaLabel(d, "In ") : " "}</span>
              </li>
            );
          })}
        </ol>
      </div>
      <dl className={styles.dkFacts}>
        <div><span><CalendarClock size={24} strokeWidth={1.5} /></span><dt>Next Stage</dt><dd>{next ?? (stage ? "Final stage" : "—")}</dd></div>
        <div><span><Timer size={24} strokeWidth={1.5} /></span><dt>Estimated Time</dt><dd title={ageIsEstimate ? "Estimate from the stage's typical start. Set the planting date for an exact count." : undefined}>{next ? etaText : "—"}</dd></div>
        <div><span><Wheat size={24} strokeWidth={1.5} /></span><dt>Harvest Estimate</dt><dd title={harvest.sub}>{harvest.value}</dd></div>
      </dl>
    </motion.section>
  );
}

export function DeskTrends({ history, trends, stale }: { history: ReadingHistoryResponse | null; trends: MetricTrend[] | null; outlook: Outlook; analysis: AnalysisResult | null; stale: boolean }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [rangeMs, setRangeMs] = useState<number>(Infinity);
  const all = useMemo(() => recentRun(chrono(history)), [history]);
  const newest = all.length ? all[all.length - 1].timestamp : 0;
  const span = all.length > 1 ? newest - all[0].timestamp : 0;
  const rows = useMemo(() => all.filter((r) => rangeMs === Infinity || r.timestamp >= newest - rangeMs), [all, rangeMs, newest]);
  const xs = useMemo(() => rows.map((r) => r.timestamp), [rows]);
  const series = useMemo(() => SERIES.filter((s) => !hidden.includes(s.key)).map((s) => ({ label: s.label, color: s.color, values: rows.map((r) => (isNum(r[s.key]) ? r[s.key] : null)), fill: false })), [rows, hidden]);
  const toggle = (k: string) => setHidden((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k]));
  const tiles = trends?.slice(0, 3) ?? [];
  const ranges = RANGES.filter((r) => r.ms === Infinity || span > r.ms);
  return (
    <motion.section className={styles.dkTrends} {...fadeUp} transition={{ duration: 0.35, delay: 0.06 }} aria-label="Trends and predictions">
      <header className={styles.dkLightHead}>
        <span className={styles.dkLightIcon}><BarChart3 size={20} strokeWidth={1.8} /></span>
        <div><h3>Trends &amp; Predictions</h3><p>Stored readings{stale ? " (the last ones the device sent)" : ""}</p></div>
        <label className={styles.dkSelect}>
          <Calendar size={15} strokeWidth={1.8} aria-hidden="true" />
          <select aria-label="Chart range" value={rangeMs === Infinity ? "all" : String(rangeMs)} onChange={(e) => setRangeMs(e.target.value === "all" ? Infinity : Number(e.target.value))}>
            {ranges.map((r) => <option key={r.label} value={r.ms === Infinity ? "all" : String(r.ms)}>{r.ms === Infinity ? "All loaded" : `Last ${r.label}`}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </label>
      </header>
      {rows.length > 1 ? (
        <div className={styles.dkTrendsBody}>
          <div className={styles.dkChartCol}>
            <div className={styles.dkLegend} role="group" aria-label="Series">
              {SERIES.map((s) => (
                <button key={s.key} type="button" aria-pressed={!hidden.includes(s.key)} className={hidden.includes(s.key) ? styles.dkLegendOff : ""} onClick={() => toggle(s.key)}>
                  <i style={{ background: s.color }} />{s.label.replace(/ [°%].*$/, "")}
                </button>
              ))}
            </div>
            <div className={styles.dkChart}><ChartLine labels={[]} xValues={xs} series={series} ariaLabel="Temperature, humidity and soil moisture over the loaded readings" /></div>
          </div>
          <div className={styles.dkTiles}>
            {tiles.length === 0 && rows.length > 0 && (
              [["Soil moisture", "soil_moisture", "%", 0], ["Temperature", "temperature", "°C", 1], ["Humidity", "humidity", "%", 0]] as const
            ).map(([label, key, unit, d]) => (
              <div key={key} className={styles.dkTile}>
                <span className={`${styles.dkTileIcon} ${styles.dkTileFlat}`}><Minus size={20} strokeWidth={1.7} /></span>
                <span>
                  <small>{label}</small>
                  <strong>{isNum(rows[rows.length - 1][key]) ? `${rows[rows.length - 1][key].toFixed(d)}${unit}` : "—"}</strong>
                  <small>not enough data for a trend</small>
                </span>
              </div>
            ))}
            {tiles.map((t) => (
              <div key={t.key} className={styles.dkTile}>
                <span className={`${styles.dkTileIcon} ${t.dir === "up" ? "" : t.dir === "down" ? styles.dkTileDown : styles.dkTileFlat}`}>
                  {t.dir === "up" ? <TrendingUp size={20} strokeWidth={1.7} /> : t.dir === "down" ? <TrendingDown size={20} strokeWidth={1.7} /> : <Minus size={20} strokeWidth={1.7} />}
                </span>
                <span>
                  <small>{t.label}</small>
                  <strong className={t.dir === "flat" ? "" : t.dir === "up" ? styles.dkGood : styles.dkInfo}>{t.dir === "flat" ? "Steady" : `${t.perHour > 0 ? "+" : "−"}${Math.abs(t.perHour).toFixed(Math.abs(t.perHour) >= 10 ? 0 : 1)}${t.unit}/h`}</strong>
                  <small>last {t.spanH.toFixed(1)} h</small>
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className={styles.dkEmpty}>Not enough stored readings to draw a trend yet. The chart appears after the next reading.</p>
      )}
    </motion.section>
  );
}

const FIELD_ICON: Record<string, typeof Sun> = { light: Sun, soil_moisture: Sprout, humidity: Droplet };

export function DeskTasks({ analysis, onOpen }: { analysis: AnalysisResult | null; onOpen: (field: string | null) => void }) {
  const recos = (analysis?.recommendations ?? []).map(parseRecommendation).slice(0, 3);
  return (
    <motion.section className={styles.dkTasks} {...fadeUp} transition={{ duration: 0.35, delay: 0.12 }} aria-label="Alerts and recommendations">
      <header className={styles.dkDarkHead}>
        <span className={styles.dkDarkIcon}><Leaf size={22} strokeWidth={1.6} /></span>
        <div><h3>Task Suggestions</h3><p>{analysis ? "Recommended by the TwinCare analysis" : "Waiting for the analysis"}</p></div>
        <button type="button" className={styles.dkPill} onClick={() => onOpen(null)}>View All <ArrowRight size={15} /></button>
      </header>
      {recos.length ? (
        <ul className={styles.dkTaskGrid}>
          {recos.map((r, i) => {
            const Icon = (r.field && FIELD_ICON[r.field]) || Lightbulb;
            return (
              <li key={i}>
                <span className={styles.dkTaskTop}>
                  <span className={styles.dkTaskIcon}><Icon size={18} strokeWidth={1.7} /></span>
                  <span className={styles.dkTaskText}><strong>{r.text}</strong><small>{r.field ? r.field.replace("_", " ") : "general"}</small></span>
                </span>
                <button type="button" className={styles.dkTaskBtn} onClick={() => onOpen(r.field)}>View Guide</button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.dkTaskEmpty}>{analysis ? "Every metric is in its optimal band. Nothing to do right now." : "Recommendations appear once the first analysis arrives."}</p>
      )}
    </motion.section>
  );
}
