"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { AnalysisResult, Reading } from "@/lib/types";
import { parseRecommendation } from "@/lib/format";
import { getRecommendationDetail, type RecoField } from "@/lib/recommendationDetails";
import { ChevronRight, CheckCircle2 } from "lucide-react";
import { STAGE_RULES } from "@/lib/referenceRules";
import { sensorStatus, StatusChip, Pager, type SensorStatus } from "../ui";
import styles from "../dashboard.module.css";

export interface AskState {
  question: string;
  status: "loading" | "done" | "error";
  text?: string;
}

/** Severity of the metric a recommendation is about: Warning when outside its band, Critical when far outside. */
function severityOf(field: string, analysis: AnalysisResult, reading: Reading | null): SensorStatus {
  const f = field as "temperature" | "humidity" | "soil_moisture" | "light";
  const range = STAGE_RULES[analysis.growth_stage]?.[f]?.optimal ?? null;
  const value = (f === "light" ? analysis.light_bright_hours_24h : reading?.[f]) ?? undefined;
  return sensorStatus({ band: analysis.statuses[f], value, range });
}

const useWide = () => useSyncExternalStore((cb) => { const m = window.matchMedia("(min-width: 1100px)"); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); }, () => window.matchMedia("(min-width: 1100px)").matches, () => false);

/** Cards per page, so a long alert list pages instead of stretching the screen. */
const PAGE_SIZE = 4;

export default function RecommendationsPage({
  analysis,
  reading,
  ask,
  focusField,
}: {
  analysis: AnalysisResult | null;
  reading: Reading | null;
  /** Answer to the question typed in the topbar search box. */
  ask?: AskState | null;
  /** Set when a notification was clicked - auto-opens the matching
   *  recommendation (matched by the real stress prediction's field). */
  focusField?: string | null;
  trends?: unknown;
  ageDays?: number | null;
  stale?: boolean;
}) {
  const wide = useWide();
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const [page, setPage] = useState(0);
  const recommendations = analysis?.recommendations ?? [];
  const pages = Math.max(1, Math.ceil(recommendations.length / PAGE_SIZE));
  const cur = Math.min(page, pages - 1);

  useEffect(() => {
    if (!focusField) return;
    const i = recommendations.findIndex((raw) => parseRecommendation(raw).field === focusField);
    if (i < 0) return;
    setOpenIndex(i);
    setPage(Math.floor(i / PAGE_SIZE));
    requestAnimationFrame(() => {
      document.getElementById(`reco-${i}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    // Only react to a fresh notification click, not to every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusField]);

  const sel = wide ? (openIndex ?? 0) : openIndex;
  const detailOf = (i: number) => {
    const { field } = parseRecommendation(recommendations[i]);
    return field && analysis ? getRecommendationDetail(field as RecoField, reading, analysis) : null;
  };
  const renderDetail = (detail: NonNullable<ReturnType<typeof detailOf>>) => (
    <dl>
      <dt>What&apos;s happening right now</dt>
      <dd>{detail.whatIsHappening}</dd>
      {detail.relatedStress && (
        <>
          <dt>Why the engine flagged it</dt>
          <dd>The analysis engine&apos;s stress forecast currently lists this as <strong>{detail.relatedStress}</strong>.</dd>
        </>
      )}
      <dt>Why it matters</dt>
      <dd>{detail.whyItMatters}</dd>
      {detail.whatToDo.length > 0 && (
        <>
          <dt>What to do</dt>
          <dd><ul>{detail.whatToDo.map((step, j) => <li key={j}>{step}</li>)}</ul></dd>
        </>
      )}
    </dl>
  );
  const pick = (i: number) => setOpenIndex(wide ? i : openIndex === i ? null : i);
  const selRaw = sel !== null && sel < recommendations.length ? parseRecommendation(recommendations[sel]) : null;
  const selDetail = sel !== null && sel < recommendations.length ? detailOf(sel) : null;

  return (
    <div className={`${styles.tabPage} ${styles.alertsPage}`}>
      <div className={styles.alertsLeft}>
        {ask && (
          <section className={`${styles.panel} ${styles.askPanel}`}>
            <div className={styles.panelHead}>
              <h2>Ask TwinCare</h2>
              <p className={styles.panelHint}>&ldquo;{ask.question}&rdquo;</p>
            </div>
            {ask.status === "loading" ? (
              <p className={styles.emptyNote}>Thinking…</p>
            ) : (
              <p className={ask.status === "error" ? styles.askError : styles.askAnswer}>{ask.text}</p>
            )}
          </section>
        )}

        <section className={`${styles.panel} ${styles.alertsPanel}`}>
          <div className={styles.panelHead}>
            <h2>Recommendations{recommendations.length > 0 && <span className={styles.alertsCount}>{recommendations.length}</span>}</h2>
            <p className={styles.panelHint}>From the analysis engine. {wide ? "Pick one to read the full explanation." : "Tap one for the full explanation."}</p>
          </div>

          {!analysis ? (
            <p className={styles.emptyNote}>Waiting for data…</p>
          ) : recommendations.length === 0 ? (
            <div className={styles.alertsClear}><CheckCircle2 size={44} strokeWidth={1.5} /><strong>All clear</strong><span>No action needed right now. Every metric is in its optimal band.</span></div>
          ) : (
            <div className={styles.recoCardList}>
              {recommendations.map((raw, i) => ({ raw, i })).slice(cur * PAGE_SIZE, cur * PAGE_SIZE + PAGE_SIZE).map(({ raw, i }) => {
                const { field, text } = parseRecommendation(raw);
                const isOpen = sel === i;
                const detail = !wide && isOpen ? detailOf(i) : null;
                return (
                  <div key={i} id={`reco-${i}`} className={`${styles.recoCard} ${isOpen ? styles.recoCardOpen : ""}`}>
                    <button className={styles.recoCardHead} onClick={() => pick(i)} aria-expanded={isOpen}>
                      {field && <span className={styles.recoTag}>{field}</span>}
                      <span className={styles.recoText}>{text}</span>
                      {field && analysis && <StatusChip status={severityOf(field, analysis, reading)} />}
                      <span className={styles.recoCardChevron}><ChevronRight size={14} strokeWidth={2.2} /></span>
                    </button>
                    {detail && <div className={styles.recoCardBody}>{renderDetail(detail)}</div>}
                  </div>
                );
              })}
            </div>
          )}
          {recommendations.length > PAGE_SIZE && <Pager page={cur} pages={pages} onPage={(p) => { setPage(p); setOpenIndex(p * PAGE_SIZE); }} />}
        </section>
      </div>

      {wide && (
        <section className={`${styles.panel} ${styles.alertsDetail}`} aria-live="polite">
          {selRaw && selDetail && analysis ? (
            <>
              <div className={styles.alertsDetailHead}>
                {selRaw.field && <span className={styles.recoTag}>{selRaw.field}</span>}
                <h2>{selRaw.text}</h2>
                {selRaw.field && <StatusChip status={severityOf(selRaw.field, analysis, reading)} />}
              </div>
              <div className={`${styles.recoCardBody} ${styles.alertsDetailBody}`}>{renderDetail(selDetail)}</div>
            </>
          ) : (
            <div className={styles.alertsClear}><CheckCircle2 size={44} strokeWidth={1.5} /><strong>Nothing to explain</strong><span>When the engine flags something, its explanation and the steps to fix it appear here.</span></div>
          )}
        </section>
      )}
    </div>
  );
}
