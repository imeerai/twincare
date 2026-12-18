"use client";

import { useState } from "react";
import { Sun, Thermometer, Droplet, Sprout, TrendingUp, ShieldAlert, AlertTriangle, Lightbulb, CheckCircle2 } from "lucide-react";
import type { AnalysisResult, Reading, ReadingHistoryResponse } from "@/lib/types";
import { getRecommendationDetail, type RecoField } from "@/lib/recommendationDetails";
import { STAGE_RULES, bandOf } from "@/lib/referenceRules";
import { recentRun, spanLabel, yRange } from "@/lib/history";
import { trendSentence, type MetricKey, type MetricTrend } from "@/lib/trend";
import { forecastMetric, forecastSentence, HORIZON_H } from "@/lib/forecast";
import type { Outlook } from "@/lib/outlook";
import { fmt, isNum } from "@/lib/safe";
import ChartLine from "../ChartLine";
import { StatusChip, sensorStatus, Pager, LightGauge } from "../ui";
import EngineOutputs from "../EngineOutputs";
import styles from "../dashboard.module.css";

const METRICS: { key: MetricKey; label: string; color: string; unit: string; digits: number }[] = [
  { key: "temperature", label: "Temperature", color: "#F97316", unit: "°C", digits: 1 },
  { key: "humidity", label: "Humidity", color: "#3B82F6", unit: "%", digits: 0 },
  { key: "soil_moisture", label: "Soil moisture", color: "#059669", unit: "%", digits: 0 },
];

const ARROW = { up: "↑", down: "↓", flat: "→" } as const;

export default function TrendsPage({
  analysis,
  history,
  trends,
  outlook,
  stale,
  reading = null,
  ageDays = null,
}: {
  analysis: AnalysisResult | null;
  history: ReadingHistoryResponse | null;
  trends: MetricTrend[] | null;
  outlook: Outlook;
  stale: boolean;
  reading?: Reading | null;
  ageDays?: number | null;
}) {
  const [stressPage, setStressPage] = useState(0);
  // Only the newest unbroken stretch: readings from before a long silence would stretch every chart flat.
  const run = recentRun(history ? [...history.items].reverse() : []);
  const xs = run.map((r) => r.timestamp);
  const rules = analysis ? STAGE_RULES[analysis.growth_stage] : undefined;
  const span = run.length > 1 ? xs[xs.length - 1] - xs[0] : 0;
  const lightNeed = rules?.light?.optimal;
  const lightBand = analysis?.statuses.light;
  const soil = trends?.find((t) => t.key === "soil_moisture");

  const ICON = { temperature: Thermometer, humidity: Droplet, soil_moisture: Sprout } as const;
  const lightStatus = analysis ? sensorStatus({ band: lightBand, value: analysis.light_bright_hours_24h ?? undefined, range: lightNeed }) : "offline";
  const tile = (label: string, value: string) => (
    <div className={styles.tpTile}><span>{label}</span><strong>{value}</strong></div>
  );

  return (
    <div className={styles.tpWrap}>
      <div className={styles.tpMain}>
        <section className={styles.tpCard}>
          <header className={styles.tpHead}>
            <span className={styles.tpHeadIcon}><TrendingUp size={20} strokeWidth={1.8} /></span>
            <div>
              <h2>Trend analyzer and forecast</h2>
              <p>
                {run.length > 1
                  ? `Fitted to the newest unbroken ${spanLabel(span)} of readings (${run.length}) and projected ${HORIZON_H} h ahead (dashed line, shaded 95 % range) against the ${analysis?.growth_stage ?? ""} targets (green band). The History tab shows every stored reading.${stale ? " The device is offline, so the projection starts from its last reading." : ""}`
                  : "Waiting for at least two readings in a row."}
              </p>
            </div>
          </header>
          {!analysis ? (
            <p className={styles.emptyNote}>Waiting for data…</p>
          ) : (
            <div className={styles.tpTiles}>
              {tile("Soil moisture is", !soil ? "Not enough data" : soil.dir === "down" ? "Falling" : soil.dir === "up" ? "Rising" : "Steady")}
              {tile("Soil change", soil ? `${soil.perHour > 0 ? "+" : ""}${soil.perHour.toFixed(2)} %/h` : "—")}
              {tile("Analysed window", soil ? spanLabel(soil.spanH * 3_600_000) : "—")}
              {tile("Bright hours / 24 h", `${fmt(analysis.light_bright_hours_24h, 1)} h`)}
            </div>
          )}
        </section>

        {analysis && run.length > 1 && (
          <div className={styles.tpGrid}>
            {METRICS.map((m) => {
              const values = run.map((r) => r[m.key]);
              const band = rules?.[m.key]?.optimal ?? null;
              const fc = forecastMetric(run, m.key, band);
              // measured readings, then the projection from the newest reading onwards (same x axis)
              const cx = fc ? [...xs, ...fc.xs.slice(1)] : xs;
              const pad = (k: number) => Array<number | null>(k).fill(null);
              const measured = fc ? [...values, ...pad(fc.xs.length - 1)] : values;
              const proj = (arr: number[]) => (fc ? [...pad(xs.length - 1), ...arr] : []);
              const rg = yRange([...values.filter(isNum), ...(fc ? [...fc.lo, ...fc.hi] : [])], band, m.key === "temperature" ? 4 : 12, m.key === "temperature" ? undefined : 0, m.key === "temperature" ? undefined : 100);
              const t = trends?.find((x) => x.key === m.key);
              const now = values[values.length - 1];
              const Icon = ICON[m.key];
              const status = sensorStatus({ band: band && isNum(now) ? bandOf(now, band) : analysis.statuses[m.key], value: now, range: band });
              return (
                <section key={m.key} className={styles.tpCard} aria-label={m.label}>
                  <header className={styles.tpMetricHead}>
                    <span className={styles.tpMetricIcon} style={{ color: m.color }}><Icon size={20} strokeWidth={1.8} /></span>
                    <div className={styles.tpMetricName}>
                      <strong>{m.label}</strong>
                      {band && <small>Target {band[0]}–{band[1]}{m.unit}</small>}
                    </div>
                    <div className={styles.tpMetricNow}>
                      <strong>{isNum(now) ? `${now.toFixed(m.digits)}${m.unit}` : "—"}</strong>
                      <StatusChip status={status} />
                    </div>
                  </header>
                  <div className={styles.tpChart}>
                    <ChartLine
                      labels={[]}
                      xValues={cx}
                      band={band}
                      bandLabel={band ? `Optimal ${band[0]}\u2013${band[1]}${m.unit}` : undefined}
                     
                      yMin={rg.yMin}
                      yMax={rg.yMax}
                      series={[
                        { label: m.label, color: m.color, values: measured, fill: false },
                        ...(fc
                          ? [
                              { label: "Forecast", color: m.color, values: proj(fc.mid), dashed: true, fill: false, points: false },
                              { label: "95 % range, low", color: "#94a3b8", values: proj(fc.lo), dashed: true, fill: false, points: false },
                              { label: "95 % range, high", color: "#94a3b8", values: proj(fc.hi), dashed: true, fill: false, points: false },
                            ]
                          : []),
                      ]}
                      ariaLabel={`${m.label}: newest readings and the ${HORIZON_H}-hour forecast`}
                    />
                  </div>
                  <p className={`${styles.tpTrend} ${t?.dir === "up" ? styles.tpUp : t?.dir === "down" ? styles.tpDown : ""}`}>
                    {t ? `${ARROW[t.dir]} ${trendSentence(t).replace(/^\w+( moisture)? is /, "").replace(/\.$/, "")}` : "Not enough readings for a trend"}
                    {fc ? `. ${forecastSentence(fc, m.unit, m.digits, band)}.` : ". Forecast needs one hour of unbroken readings."}
                  </p>
                </section>
              );
            })}

            <section className={styles.tpCard} aria-label="Light">
              <header className={styles.tpMetricHead}>
                <span className={styles.tpMetricIcon} style={{ color: "#D97706" }}><Sun size={20} strokeWidth={1.8} /></span>
                <div className={styles.tpMetricName}>
                  <strong>Light</strong>
                  {lightNeed && <small>Needs {lightNeed[0]}–{lightNeed[1]} h bright / day</small>}
                </div>
                <div className={styles.tpMetricNow}>
                  <strong>{run[run.length - 1].light_status === 1 ? "Bright" : "Dim"}</strong>
                  <StatusChip status={lightStatus} />
                </div>
              </header>
              <div className={styles.tpLight}>
                <LightGauge hours={analysis.light_bright_hours_24h} target={lightNeed ?? null} />
              </div>
              <p className={`${styles.tpTrend} ${lightBand === "below" ? styles.tpDown : ""}`}>
                {analysis.light_bright_hours_24h === null ? `Collecting: ${fmt(analysis.light_coverage_h, 1)} of 20 h of readings so far` : `${fmt(analysis.light_bright_hours_24h, 1)} h bright in 24 h`}{lightBand === "below" ? ": too little" : lightBand === "optimal" ? ": enough" : ""}
              </p>
            </section>
          </div>
        )}

        {analysis && (
          <p className={styles.tpNote}><Lightbulb size={16} aria-hidden="true" /><span><strong>{outlook.headline}.</strong> {outlook.detail}</span></p>
        )}
      </div>

      <aside className={styles.tpSide}>
        {analysis && <EngineOutputs compact analysis={analysis} reading={reading} trends={trends} ageDays={ageDays} stale={stale} />}
        <section className={styles.tpCard}>
          <header className={styles.tpHead}>
            <span className={styles.tpHeadIcon}><ShieldAlert size={20} strokeWidth={1.8} /></span>
            <div><h2>Stress forecast</h2><p>What the engine predicts, and why it matters</p></div>
          </header>
          {!analysis || analysis.stress_predictions.length === 0 ? (
            <div className={styles.alertsClear}><CheckCircle2 size={44} strokeWidth={1.5} /><strong>No stress predicted</strong><span>Every metric is inside its target band right now.</span></div>
          ) : (
            <ul className={styles.tpStressList}>
              {analysis.stress_predictions.slice(Math.min(stressPage, Math.ceil(analysis.stress_predictions.length / 3) - 1) * 3, Math.min(stressPage, Math.ceil(analysis.stress_predictions.length / 3) - 1) * 3 + 3).map((s, i) => {
                const detail = getRecommendationDetail(s.field as RecoField, null, analysis);
                return (
                  <li key={i}>
                    <span className={styles.tpStressTag}><AlertTriangle size={12} aria-hidden="true" /> {s.field.replace("_", " ")} · {s.status}</span>
                    <strong>{s.stress_type}</strong>
                    <p>{detail.whyItMatters}</p>
                  </li>
                );
              })}
            </ul>
          )}
          {analysis && <Pager page={Math.min(stressPage, Math.ceil(analysis.stress_predictions.length / 3) - 1)} pages={Math.ceil(analysis.stress_predictions.length / 3)} onPage={setStressPage} />}
        </section>
      </aside>
    </div>
  );
}
