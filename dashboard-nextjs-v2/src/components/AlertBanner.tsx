"use client";

import { CheckCircle2, AlertTriangle, Sprout } from "lucide-react";
import type { AnalysisResult } from "@/lib/types";
import { plantAgeDays, todayIso } from "@/lib/format";
import { STAGE_START_DAY } from "@/lib/growthStageFrames";
import { stageByAge } from "@/lib/outlook";
import { healthPending, healthWait } from "@/lib/safe";
import styles from "./dashboard.module.css";

export const PLANTED_KEY = "twincare.plantingDate";

/**
 * Health Score and Stage cards. Status is always paired with text + icon,
 * never color alone. Alert info (real stress predictions) is folded into
 * the health score card's status line rather than a separate banner.
 */
export function HealthScoreCard({ analysis }: { analysis: AnalysisResult | null }) {
  const alerts = analysis?.stress_predictions ?? [];
  const healthy = alerts.length === 0;

  const pending = healthPending(analysis);
  const score = analysis && !pending ? Math.max(0, Math.min(100, Math.round(analysis.health_score))) : null;
  const tone = score === null ? "var(--glass-border)" : score >= 70 ? "var(--accent)" : score >= 45 ? "#d9a21b" : "var(--critical)";

  return (
    <div className={`${styles.statCard} ${styles.healthCard}`}>
      <div className={styles.healthText}>
        <span className={styles.statLabel}>Health Score</span>
        <span className={styles.healthValue}>
          {score ?? "\u2014"}
          <small>/100</small>
        </span>
        {analysis && (
          <span className={`${styles.statStatus} ${healthy ? styles.statStatusOk : styles.statStatusWarn}`}>
            {healthy ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
            {pending ? `Health: ${healthWait(analysis)}` : healthy ? "Healthy" : `${alerts.length} active alert${alerts.length > 1 ? "s" : ""}`}
          </span>
        )}
      </div>
      <div
        className={styles.healthRing}
        style={{ background: `conic-gradient(${tone} ${(score ?? 0) * 3.6}deg, rgba(16,81,51,0.10) 0)` }}
        aria-hidden="true"
      >
        <span className={styles.healthRingInner}><Sprout size={22} /></span>
      </div>
    </div>
  );
}

/**
 * `showAge` adds "Day N" next to the stage. The analysis API doesn't return a
 * planting date, so it is entered here and kept in this browser's localStorage.
 */
export function StageCard({
  analysis,
  showAge = false,
  planted = "",
  onPlanted,
  syncNote = null,
  onStageOverride,
  observedStage = null,
}: {
  analysis: AnalysisResult | null;
  showAge?: boolean;
  /** yyyy-mm-dd planting date; owned by the Dashboard so the Growth Analysis outlook uses the same age. */
  planted?: string;
  onPlanted?: (iso: string) => void;
  /** Result of saving the planting date to the cloud engine, shown instead of the usual note while set. */
  syncNote?: string | null;
  /** Set (or clear with "") the observed stage in the cloud engine. */
  onStageOverride?: (stage: string) => void;
  /** Observed stage saved in AWS, used before any analysis result exists. */
  observedStage?: string | null;
}) {

  // Before the first reading the settings still show: the stage is the observed one, or the one the age suggests.
  if (!analysis && showAge && (planted || observedStage)) {
    const age = plantAgeDays(planted);
    analysis = {
      growth_stage: observedStage || (age !== null ? stageByAge(age) : "—"),
      stage_override: observedStage || undefined,
      stress_predictions: [],
      stage_warning: syncNote ? undefined : "Waiting for the first reading.",
    } as unknown as AnalysisResult;
  }
  if (!analysis) {
    return (
      <div className={styles.statCard}>
        <span className={styles.statLabel}>Stage</span>
        <span className={styles.statValue} style={{ fontSize: 22 }}>—</span>
      </div>
    );
  }

  const healthy = analysis.stress_predictions.length === 0;
  // Same precedence as the analysis engine's stage rule: a known planting date
  // gives the exact age; without one the age is estimated from the stage itself.
  const exactDays = plantAgeDays(planted);
  const days = exactDays ?? STAGE_START_DAY[analysis.growth_stage] ?? null;
  const estimated = exactDays === null && days !== null;
  // The engine's own warning names SSM paths; say the same thing in plain words, and be clear that the date typed
  // here only counts days in this browser - the stage itself comes from the cloud engine.
  const engineDefaulted = !!analysis.stage_warning && /ssm|default/i.test(analysis.stage_warning);
  const note = syncNote ? syncNote : engineDefaulted
    ? exactDays !== null
      ? `This date is saved in this browser only, so it sets the day count. The cloud engine has no planting date yet, so its bands are those of the vegetative stage until the date is set in AWS.`
      : `The cloud engine has no planting date yet, so it assumes the vegetative stage.`
    : analysis.stage_warning ?? (healthy ? "On track" : analysis.stress_predictions.map((a) => a.stress_type).join(" · "));

  return (
    <div className={styles.statCard}>
      <span className={styles.statLabel}>Stage</span>
      <span className={styles.statValue} style={{ fontSize: 22 }}>
        {analysis.growth_stage}
      </span>
      {showAge && (
        <span className={styles.ageRow}>
          <span
            className={styles.ageBig}
            title={estimated ? "Estimated from the stage's typical start (reference dataset). Set the planting date for the exact count." : undefined}
          >
            {estimated && "~"}
            {days ?? "—"}
            <small>{days === 1 ? "Day" : "Days"}</small>
          </span>
          <input
            type="date"
            className={styles.ageInput}
            value={planted}
            max={todayIso()}
            aria-label="Planting date"
            title="Planting date"
            onChange={(e) => onPlanted?.(e.target.value)}
          />
          {onStageOverride && (
            <select
              className={styles.ageInput}
              value={analysis.stage_override ?? ""}
              aria-label="Observed stage"
              title="Observed stage: set it when the plant is in a different stage than its age suggests"
              onChange={(e) => onStageOverride(e.target.value)}
            >
              <option value="">Stage from age</option>
              {["Germination", "Seedling", "Vegetative", "Flowering", "Fruiting", "Ripening"].map((s) => <option key={s} value={s}>{s} (observed)</option>)}
            </select>
          )}
        </span>
      )}
      <span className={styles.statStatus} title={note}>
        <Sprout size={14} className={styles.statNoteIcon} />
        <span className={styles.statNote}>{note}</span>
      </span>
    </div>
  );
}

/** Both cards in the stat-row wrapper - used by the Demo tab. */
export default function AlertBanner({ analysis }: { analysis: AnalysisResult | null }) {
  if (!analysis) return null;
  return (
    <div className={styles.statRow}>
      <HealthScoreCard analysis={analysis} />
      <StageCard analysis={analysis} />
    </div>
  );
}
