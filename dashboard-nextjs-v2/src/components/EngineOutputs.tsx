"use client";

import { HeartPulse, Siren, ListChecks, Apple, Database, BookOpen, TrendingUp, Sun } from "lucide-react";
import type { AnalysisResult, Reading } from "@/lib/types";
import { fmt, healthPending, healthWait } from "@/lib/safe";
import { earlyWarnings, trendSentence, WINDOW_H, type MetricTrend } from "@/lib/trend";
import { etaAge, harvestOutlook } from "@/lib/outlook";
import styles from "./dashboard.module.css";

const label = (s?: number) => (s === undefined ? "—" : s >= 70 ? "Healthy" : s >= 40 ? "Stressed" : "Critical");
const FIELD = { soil_moisture: "Soil moisture", temperature: "Temperature", humidity: "Humidity", light: "Light" } as Record<string, string>;

/** The analysis engine's four outputs, plus the four inputs it used. Everything shown comes from the real analysis. */
export default function EngineOutputs({
  analysis,
  reading,
  trends,
  ageDays,
  stale,
  compact = false,
}: {
  analysis: AnalysisResult;
  reading: Reading | null;
  trends: MetricTrend[] | null;
  ageDays: number | null;
  stale: boolean;
  /** Four small tiles only (for the Analytics side column). */
  compact?: boolean;
}) {
  const stress = analysis.stress_predictions;
  const proactive = stale ? [] : earlyWarnings(trends, analysis.statuses);
  const reactive = analysis.recommendations.length;
  const harvest = harvestOutlook(analysis.growth_stage, etaAge(analysis.growth_stage, ageDays));
  const moving = trends?.filter((t) => t.dir !== "flat") ?? [];

  const inputs = [
    { icon: <Database size={13} />, text: reading ? `Latest reading #${reading.reading_no}` : "Latest reading" },
    { icon: <BookOpen size={13} />, text: `${analysis.growth_stage} reference targets` },
    { icon: <TrendingUp size={13} />, text: trends ? `Trend of the last ${WINDOW_H} h (${trends[0].n} readings)` : `Trend: not enough readings in ${WINDOW_H} h` },
    { icon: <Sun size={13} />, text: analysis.light_bright_hours_24h === null ? `Light: collecting (${fmt(analysis.light_coverage_h, 1)} of 20 h)` : `Light: ${fmt(analysis.light_bright_hours_24h, 1)} bright h / 24 h` },
  ];

  return (
    <section className={`${styles.panel} ${compact ? styles.engCompact : ""}`}>
      <div className={styles.panelHead}>
        <h2>Analysis engine</h2>
        <p className={styles.panelHint}>What the cloud engine worked out from these inputs{stale ? ", as of the last reading (the device is silent now)" : ""}.</p>
      </div>
      {!compact && <ul className={styles.engInputs}>
        {inputs.map((i) => (
          <li key={i.text}>{i.icon}{i.text}</li>
        ))}
      </ul>}
      <div className={styles.engGrid}>
        <article className={styles.engTile}>
          <h3><HeartPulse size={15} /> Health score</h3>
          <strong className={styles.engBig}>{healthPending(analysis) ? "—" : Math.round(analysis.health_score)}<small>/100</small></strong>
          <p>{healthPending(analysis) ? `Not decided yet: ${healthWait(analysis)}` : label(analysis.health_score)}. It falls while a metric stays outside its {analysis.growth_stage} target and recovers slowly once all are back in range.</p>
        </article>

        {!compact && <article className={styles.engTile}>
          <h3><Siren size={15} /> Stress prediction</h3>
          {stress.length === 0 ? (
            <p>No stress expected. Every metric is inside its band.</p>
          ) : (
            <ul>
              {stress.slice(0, 4).map((s) => (
                <li key={`${s.field}${s.stress_type}`}><b>{s.stress_type}</b> <span>{FIELD[s.field] ?? s.field} {s.status}</span></li>
              ))}
              {stress.length > 4 && <li><span>+{stress.length - 4} more, see the Analytics tab</span></li>}
            </ul>
          )}
          {moving.length > 0 && !stale && <p className={styles.engNote}>{moving.map(trendSentence).join(" ")}</p>}
        </article>}

        <article className={styles.engTile}>
          <h3><ListChecks size={15} /> Recommendations</h3>
          <p><b>{reactive}</b> to do now (a metric is outside its band)</p>
          <p><b>{proactive.length}</b> early warning{proactive.length === 1 ? "" : "s"} (still in range, but moving)</p>
          {proactive.map((w) => (
            <p key={w} className={styles.engNote}>{w}</p>
          ))}
        </article>

        <article className={styles.engTile}>
          <h3><Apple size={15} /> Harvest</h3>
          <strong className={styles.engBig}>{harvest.value}</strong>
          <p>{harvest.sub}</p>
        </article>
      </div>
    </section>
  );
}
