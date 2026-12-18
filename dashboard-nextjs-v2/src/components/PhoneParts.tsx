"use client";

// Phone (< 768 px) composition: its own layout for the same real data, not a shrunk desktop.
import { useId, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Leaf, Radio, Check, Clock3, Activity } from "lucide-react";
import type { AnalysisResult, ReadingHistoryResponse, Reading } from "@/lib/types";
import type { LiveState } from "@/lib/liveState";
import { ageLabel, healthPending, isNum } from "@/lib/safe";
import { parseRecommendation } from "@/lib/format";
import { daysUntil, etaAge, etaLabel, harvestOutlook } from "@/lib/outlook";
import ChartLine from "./ChartLine";
import { Sparkline } from "./ui";
import { STAGES, STAGE_ICON, SERIES, chrono, stressLevel } from "./HeroCards";
import type { SensorView } from "./FloatingCallouts";
import type { TabId } from "./Sidebar";
import styles from "./dashboard.module.css";

const LIVE_WORD: Record<LiveState["kind"], string> = { connecting: "Connecting", live: "Live Monitoring", updating: "Updating", stale: "Stale data", nosignal: "No Signal", offline: "System Offline" };
const SHORT: Record<string, string> = { Germination: "Germ.", Seedling: "Seedling", Vegetative: "Veget.", Flowering: "Flower", Fruiting: "Fruit", Ripening: "Ripen." };

export function healthWord(score: number | undefined): { word: string; tone: "ok" | "warn" | "bad" | "none" } {
  if (!isNum(score)) return { word: "—", tone: "none" };
  if (score >= 75) return { word: "Healthy", tone: "ok" };
  if (score >= 55) return { word: "Fair", tone: "warn" };
  if (score >= 40) return { word: "Stressed", tone: "warn" };
  return { word: "Critical", tone: "bad" };
}
const summaryLine = (a: AnalysisResult | null) => {
  if (!a) return "Waiting for the first reading";
  if (healthPending(a)) return "Collecting readings before judging health.";
  const s = a.health_score;
  return s >= 75 ? "Healthy growth. Better yield." : s >= 55 ? "Mostly fine. Keep watching." : s >= 40 ? "Under stress. Check alerts." : "Needs attention now.";
};
/** "in 7–21 days" / "expected by now" / "—"; counted from the engine's stage when the planting date disagrees with it. */
const etaText = (next: string | null, ageDays: number | null, stage?: string | null) => {
  const a = etaAge(stage, ageDays);
  const eta = next && isNum(a) ? daysUntil(next, a) : null;
  return eta ? (eta.hi === 0 ? "expected by now" : `in ${etaLabel(eta)}`) : "—";
};

// --- headers -------------------------------------------------------------------------------------
export function PhoneSubHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className={styles.phSub}>
      <button type="button" className={styles.phIconBtn} aria-label="Back to Home" onClick={onBack}><ArrowLeft size={24} strokeWidth={1.9} /></button>
      <h1>{title}</h1>
      <span className={styles.phIconBtn} aria-hidden="true" />
    </header>
  );
}

export function PhoneSeg({ active, onChange }: { active: TabId; onChange: (t: TabId) => void }) {
  const items: [TabId, string][] = [["overview", "Overview"], ["trends", "Analytics"], ["history", "History"]];
  return (
    <div className={styles.phSeg} role="tablist" aria-label="Plant views">
      {items.map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={active === id} className={active === id ? styles.phSegOn : ""} onClick={() => onChange(id)}>{label}</button>
      ))}
    </div>
  );
}

// --- home ----------------------------------------------------------------------------------------
export function PhoneIdentity({ analysis, live, onOpen }: { analysis: AnalysisResult | null; live: LiveState; onOpen: () => void }) {
  return (
    <button type="button" className={styles.phId} onClick={onOpen} aria-haspopup="dialog" title="Plant details">
      <span className={styles.phIdText}>
        <span className={styles.phIdRow}>
          <strong>Tomato Plant</strong>
          <span className={`${styles.phLiveWord} ${styles[`phLive_${live.kind}`]}`} role="status" aria-live="polite"><i aria-hidden="true" />{LIVE_WORD[live.kind]}</span>
        </span>
        <small>{summaryLine(analysis)}</small>
      </span>
    </button>
  );
}

export function PhoneStatusRow({ analysis, ageDays, onNext }: { analysis: AnalysisResult | null; ageDays: number | null; onNext: () => void }) {
  const h = healthWord(healthPending(analysis) ? undefined : analysis?.health_score);
  const cur = analysis ? STAGES.indexOf(analysis.growth_stage) : -1;
  const next = cur >= 0 && cur < STAGES.length - 1 ? STAGES[cur + 1] : null;
  return (
    <div className={styles.phStatus}>
      <div className={`${styles.phStatusHealth} ${styles[`phTone_${h.tone}`]}`}>
        <span className={styles.phStatusIcon} aria-hidden="true"><Leaf size={26} strokeWidth={1.8} /></span>
        <span><small>Plant Status</small><strong>{h.word}</strong></span>
      </div>
      <button type="button" className={styles.phNext} onClick={onNext} aria-label="Open the analytics view">
        <span className={styles.phNextIcon} aria-hidden="true"><Clock3 size={26} strokeWidth={1.6} /></span>
        <span><small>Next Stage</small><strong>{next ?? (analysis ? "Final stage" : "—")}</strong>{next && <em><Clock3 size={13} aria-hidden="true" /> {etaText(next, ageDays, analysis?.growth_stage)}</em>}</span>
        <ChevronRight size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  );
}

export function PhoneLiveReading({ live, history }: { live: LiveState; history: ReadingHistoryResponse | null }) {
  const rows = chrono(history).slice(-60);
  const xs = rows.map((r) => r.timestamp);
  const series = SERIES.map((s) => ({ label: s.label, color: s.color, values: rows.map((r) => (isNum(r[s.key]) ? r[s.key] : null)), fill: false }));
  return (
    <section className={styles.phCard} aria-label="Live reading">
      <header className={styles.phCardHead}>
        <span className={styles.phCardIcon} aria-hidden="true"><Activity size={26} strokeWidth={1.7} /></span>
        <div><h2>Live Reading</h2><p>{live.detail}</p></div>
        <span className={`${styles.phPill} ${styles[`phLive_${live.kind}`]}`}><i aria-hidden="true" />{live.badge}</span>
      </header>
      {rows.length > 1 ? (
        <>
          <div className={styles.phChart}><ChartLine labels={[]} xValues={xs} series={series} compact ariaLabel="Temperature, humidity and soil moisture, newest readings" /></div>
          <ul className={styles.phLegend}>{SERIES.map((s) => <li key={s.key}><i style={{ background: s.color }} />{s.short}</li>)}</ul>
        </>
      ) : (
        <p className={styles.phEmpty}>The chart appears after the next stored readings.</p>
      )}
    </section>
  );
}

export function PhoneInsight({ analysis, onOpen }: { analysis: AnalysisResult | null; onOpen: () => void }) {
  const first = analysis?.recommendations[0] ? parseRecommendation(analysis.recommendations[0]) : null;
  const title = first ? first.text : analysis ? `Plant is in ${analysis.growth_stage.toLowerCase()} stage` : "Waiting for the analysis";
  const sub = first ? `${analysis!.recommendations.length} recommendation${analysis!.recommendations.length === 1 ? "" : "s"} from the analysis. Tap for the guide.` : analysis ? "Every metric is in its optimal band." : "Recommendations appear after the first analysis.";
  return (
    <button type="button" className={styles.phInsight} onClick={onOpen}>
      <span className={styles.phInsightIcon} aria-hidden="true"><Leaf size={26} strokeWidth={1.8} /></span>
      <span><strong>{title}</strong><small>{sub}</small></span>
      <ChevronRight size={20} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

// --- analytics -----------------------------------------------------------------------------------
const PTS: [number, number][] = [[30, 92], [90, 78], [150, 62], [210, 50], [270, 36], [330, 24]];
const CURVE = "M30 92 C 60 92, 60 78, 90 78 S 120 62, 150 62 S 180 50, 210 50 S 240 36, 270 36 S 300 24, 330 24";

function GrowthCard({ analysis, ageDays }: { analysis: AnalysisResult | null; ageDays: number | null }) {
  const id = useId().replace(/:/g, "");
  const cur = analysis ? STAGES.indexOf(analysis.growth_stage) : -1;
  const next = cur >= 0 && cur < STAGES.length - 1 ? STAGES[cur + 1] : null;
  const NextIcon = next ? STAGE_ICON[next as keyof typeof STAGE_ICON] : null;
  const curX = cur >= 0 ? PTS[cur][0] : 0;
  return (
    <section className={styles.phGrowth} aria-label="Growth analysis">
      <header className={styles.phGrowthHead}>
        <span className={styles.phGrowthIcon} aria-hidden="true"><Leaf size={26} strokeWidth={1.7} /></span>
        <div><h2>Growth Analysis</h2><p>Stage and next steps from real sensor data</p></div>
      </header>
      <div className={styles.phCurve}>
        {next && cur >= 0 && (
          <span className={styles.phBubble} style={{ left: `${(PTS[cur + 1][0] / 360) * 100}%` }}>
            {NextIcon && <NextIcon size={18} strokeWidth={1.8} aria-hidden="true" />}
            <span><strong>{next}</strong><small>{etaText(next, ageDays, analysis?.growth_stage)}</small></span>
          </span>
        )}
        <svg viewBox="0 0 360 110" role="img" aria-label={`Growth stage: ${analysis?.growth_stage ?? "unknown"}`}>
          <defs>
            <clipPath id={`l${id}`}><rect x="0" y="0" width={curX} height="110" /></clipPath>
            <clipPath id={`r${id}`}><rect x={curX} y="0" width={360 - curX} height="110" /></clipPath>
            <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#34d399" stopOpacity="0.35" /><stop offset="1" stopColor="#34d399" stopOpacity="0" /></linearGradient>
          </defs>
          {cur >= 0 && <path d={`${CURVE} L330 110 L30 110 Z`} fill={`url(#g${id})`} clipPath={`url(#l${id})`} />}
          <path d={CURVE} className={styles.phCurveFuture} clipPath={`url(#r${id})`} />
          <path d={CURVE} className={styles.phCurveDone} clipPath={`url(#l${id})`} />
          {PTS.map(([x, y], i) => (
            i === cur ? (
              <g key={i}><circle cx={x} cy={y} r="11" className={styles.phKnobHalo} /><circle cx={x} cy={y} r="5.5" className={styles.phKnob} /></g>
            ) : (
              <circle key={i} cx={x} cy={y} r="3" className={i < cur ? styles.phDotDone : styles.phDotTodo} />
            )
          ))}
        </svg>
      </div>
      <ol className={styles.phStages}>
        {STAGES.map((s, i) => <li key={s} className={i === cur ? styles.phStageNow : i < cur ? styles.phStageDone : ""}>{SHORT[s] ?? s}</li>)}
      </ol>
    </section>
  );
}

export function PhoneAnalytics({
  analysis, history, ageDays, sensors, now, onViewDetails, onViewAll,
}: {
  analysis: AnalysisResult | null; history: ReadingHistoryResponse | null; ageDays: number | null; sensors: SensorView[]; now: number;
  onViewDetails: () => void; onViewAll: () => void; reading?: Reading | null;
}) {
  const stage = analysis?.growth_stage;
  const cur = stage ? STAGES.indexOf(stage) : -1;
  const next = cur >= 0 && cur < STAGES.length - 1 ? STAGES[cur + 1] : null;
  const harvest = harvestOutlook(stage, etaAge(stage, ageDays));
  const stress = stressLevel(analysis);
  const h = healthWord(healthPending(analysis) ? undefined : analysis?.health_score);
  const pct = isNum(ageDays) ? Math.max(0, Math.min(100, (ageDays / 70) * 100)) : 0;
  const rows = (history?.items ?? []).slice(0, 3);
  const StageIcon = stage ? STAGE_ICON[stage as keyof typeof STAGE_ICON] : Leaf;
  return (
    <div className={styles.phStack}>
      <GrowthCard analysis={analysis} ageDays={ageDays} />

      <div className={styles.phDuo}>
        <div className={styles.phMini2}>
          <span className={styles.phMiniIcon} aria-hidden="true"><StageIcon size={26} strokeWidth={1.6} /></span>
          <span><small>Current Stage</small><strong>{stage ?? "—"}</strong>{isNum(ageDays) && <small>Day {ageDays}</small>}</span>
          <span className={styles.phBar}><b style={{ width: `${pct}%` }} /></span>
        </div>
        <div className={styles.phMini2} title={harvest.sub}>
          <span className={`${styles.phMiniIcon} ${styles.phMiniWarm}`} aria-hidden="true"><Leaf size={26} strokeWidth={1.6} /></span>
          <span><small>Est. Harvest</small><strong>{harvest.value}</strong><small>estimate</small></span>
        </div>
      </div>

      <div className={styles.phTrio}>
        <div className={styles.phMini3}>
          <small>Plant Stress</small>
          <strong className={stress?.tone === "optimal" ? styles.phGood : styles.phWarn}>{stress?.level ?? "—"}</strong>
          <small>rule-based</small>
        </div>
        <div className={styles.phMini3}>
          <small>Next Stage</small>
          <strong>{next ?? (analysis ? "Final" : "—")}</strong>
          <small>{next ? etaText(next, ageDays, stage) : " "}</small>
        </div>
        <div className={styles.phMini3}>
          <small>Plant Health</small>
          <strong className={h.tone === "ok" ? styles.phGood : h.tone === "none" ? "" : styles.phWarn}>{h.word}</strong>
          <small>{isNum(analysis?.health_score) && !healthPending(analysis) ? `${Math.round(analysis!.health_score)} / 100` : " "}</small>
        </div>
      </div>

      <section className={styles.phCard} aria-label="Environmental trends">
        <header className={styles.phCardHead2}>
          <h2>Environmental Trends</h2>
          <button type="button" className={styles.phPillBtn} onClick={onViewDetails}>View Details</button>
        </header>
        <div className={styles.phTiles}>
          {sensors.map((s) => (
            <div key={s.key} className={`${styles.phTile} ${styles[`phTile_${s.status}`]}`}>
              <span className={styles.phTileIcon} aria-hidden="true">{s.icon}</span>
              <span className={styles.phTileText}><small>{s.label}</small><strong>{s.value}{s.unit && <em>{s.unit}</em>}</strong></span>
              {s.spark.length > 1 ? <Sparkline values={s.spark} className={styles.phSpark} /> : <span className={styles.phSpark} />}
              <span className={styles.phTileStatus}>{s.status === "optimal" ? "Optimal" : s.status === "warning" ? "Warning" : s.status === "critical" ? "Critical" : s.status === "offline" ? "Offline" : "Normal"}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.phDark} aria-label="Recent activity">
        <header className={styles.phCardHead2}>
          <span className={styles.phDarkIcon} aria-hidden="true"><Radio size={22} /></span>
          <h2>Recent Activity</h2>
          <button type="button" className={styles.phPillBtnDark} onClick={onViewAll}>View All <ChevronRight size={14} aria-hidden="true" /></button>
        </header>
        {rows.length || analysis ? (
          <ul>
            {rows.map((r) => (
              <li key={r.timestamp}>
                <span className={styles.phActIcon} aria-hidden="true"><Check size={16} strokeWidth={2.4} /></span>
                <span>{r.replayed ? "Backlog reading replayed" : "Sensor reading received"}</span>
                <time dateTime={new Date(r.timestamp).toISOString()}>{ageLabel(Math.max(0, now - r.timestamp))} ago</time>
              </li>
            ))}
            {analysis && (
              <li>
                <span className={styles.phActIcon} aria-hidden="true"><Activity size={16} strokeWidth={2.2} /></span>
                <span>Analysis: {analysis.stress_predictions.length ? `${analysis.stress_predictions.length} active alert${analysis.stress_predictions.length === 1 ? "" : "s"}` : "all metrics optimal"}</span>
                <time>{ageLabel(Math.max(0, now - analysis.timestamp))} ago</time>
              </li>
            )}
          </ul>
        ) : (
          <p className={styles.phEmptyDark}>No readings stored yet.</p>
        )}
      </section>
    </div>
  );
}

export function PhoneBack({ children, onBack }: { children: ReactNode; onBack: () => void }) {
  return (
    <div className={styles.phStack}>
      <button type="button" className={styles.phPillBtn} onClick={onBack} style={{ alignSelf: "flex-start" }}><ArrowLeft size={14} aria-hidden="true" /> Back</button>
      {children}
    </div>
  );
}
