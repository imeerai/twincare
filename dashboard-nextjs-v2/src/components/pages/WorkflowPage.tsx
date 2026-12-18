"use client";

import { useEffect, useState } from "react";
import { Sprout, Cpu, RadioTower, Database, Brain, Server, LayoutDashboard, Sparkles, Droplets, Droplet, Thermometer, Sun, ArrowLeft, ArrowRight } from "lucide-react";
import type { AnalysisResult, Reading } from "@/lib/types";
import { fmt, healthPending } from "@/lib/safe";
import { STAGE_RULES } from "@/lib/referenceRules";
import styles from "../dashboard.module.css";

interface Step {
  icon: typeof Sprout;
  name: string;
  where: string;
  what: string;
  points: string[];
  /** Real data that passes through this step, or null while nothing has arrived yet. */
  sample: (r: Reading | null, a: AnalysisResult | null) => { label: string; json: unknown } | null;
}

const readingSample = (r: Reading | null) =>
  r && {
    label: "Real data: the newest stored reading",
    json: {
      device_id: r.device_id,
      timestamp: r.timestamp,
      temperature: r.temperature,
      humidity: r.humidity,
      soil_moisture: r.soil_moisture,
      light_status: r.light_status,
    },
  };

const STEPS: Step[] = [
  {
    icon: Sprout,
    name: "Tomato plant",
    where: "The real plant",
    what: "The plant is what we care about. Its soil, the air around it and the light it gets decide how well it grows.",
    points: ["Soil water, air temperature, air humidity and light are the four things measured.", "Targets differ per growth stage, so the same reading can be fine for one stage and a problem for another."],
    sample: () => null,
  },
  {
    icon: Cpu,
    name: "Sensors + ESP32",
    where: "Hardware at the plant",
    what: "Sensors in the soil and air feed an ESP32 board. It reads them about every 5 minutes and sends each reading over Wi-Fi.",
    points: ["Soil moisture is converted to a 0-100 % value.", "If Wi-Fi drops, readings are kept on the memory card and sent later, so history has no holes."],
    sample: (r) => readingSample(r),
  },
  {
    icon: RadioTower,
    name: "AWS IoT Core",
    where: "AWS cloud, entry point",
    what: "The device publishes each reading to AWS IoT Core. An IoT rule stamps it with the server clock and forwards it to storage.",
    points: ["The server timestamp becomes the reading's sort key, so order never depends on the device clock."],
    sample: (r) => readingSample(r),
  },
  {
    icon: Database,
    name: "DynamoDB",
    where: "AWS cloud, storage",
    what: "Every reading is stored in the plant-readings table. This is the history you see in the History tab.",
    points: ["One row per reading, sorted by time.", "The analysis results are stored next to it in a second table."],
    sample: (r) => readingSample(r),
  },
  {
    icon: Brain,
    name: "Analysis Lambda",
    where: "AWS cloud, the brain",
    what: "A Lambda function judges each reading against the reference table for the plant's growth stage and writes the verdict.",
    points: ["Stage comes from the planting date (or a manual override) kept in SSM.", "The trend analyzer measures how fast soil moisture is falling or rising.", "The light normalizer turns the bright/dim sensor into bright hours per 24 h.", "Output: health score, stress predictions and recommendations."],
    sample: (_r, a) =>
      a && {
        label: "Real data: the newest analysis",
        json: {
          growth_stage: a.growth_stage,
          health_score: a.health_score,
          statuses: a.statuses,
          stress_predictions: a.stress_predictions,
          trend: a.trend,
          light_bright_hours_24h: a.light_bright_hours_24h,
        },
      },
  },
  {
    icon: Server,
    name: "API Gateway + API Lambda",
    where: "AWS cloud, read-only door",
    what: "The dashboard never touches the database. It calls three read-only routes and gets JSON back.",
    points: ["GET /reading/latest", "GET /reading/history", "GET /analysis/latest", "The API role can only read, so the dashboard cannot change or delete data."],
    sample: (r) => r && { label: "Real data: what GET /reading/latest returns", json: { ...r } },
  },
  {
    icon: LayoutDashboard,
    name: "This dashboard",
    where: "Your browser",
    what: "The dashboard asks the API every 30 seconds and turns the answer into the 3D twin, the charts, the alerts and the advice.",
    points: ["The 3D plant grows, droops or changes colour to match the real stage and health.", "Alerts and recommendations come straight from the analysis.", "The search bar sends your question plus the live readings to Claude, which answers as a plant-care assistant."],
    sample: (r, a) =>
      r && a
        ? { label: "Right now it shows", json: { stage: a.growth_stage, health: healthPending(a) ? "collecting readings" : `${fmt(a.health_score, 0)}/100`, alerts: a.stress_predictions.length, soil: `${fmt(r.soil_moisture, 0)}%`, temperature: `${fmt(r.temperature, 1)}°C` } }
        : null,
  },
];

/** Step 1 has no message to show, so it shows what the plant is getting right now (the four measured things). */
function PlantNow({ reading, analysis }: { reading: Reading | null; analysis: AnalysisResult | null }) {
  const st = analysis?.statuses;
  const word = (b?: string) => (b === "optimal" ? "In range" : b === "above" ? "Too high" : b === "below" ? "Too low" : "");
  const need = analysis ? STAGE_RULES[analysis.growth_stage] : undefined;
  const r = (k: "soil_moisture" | "temperature" | "humidity" | "light", u: string) => { const o = need?.[k]?.optimal; return o ? `${o[0]}–${o[1]}${u}` : undefined; };
  const facts: { icon: typeof Sprout; label: string; value: string; band?: string; target?: string }[] = [
    { icon: Droplets, label: "Soil water", value: reading ? `${fmt(reading.soil_moisture, 0)} %` : "—", band: st?.soil_moisture, target: r("soil_moisture", " %") },
    { icon: Thermometer, label: "Air temperature", value: reading ? `${fmt(reading.temperature, 1)} °C` : "—", band: st?.temperature, target: r("temperature", " °C") },
    { icon: Droplet, label: "Air humidity", value: reading ? `${fmt(reading.humidity, 0)} %` : "—", band: st?.humidity, target: r("humidity", " %") },
    // Light is judged on bright hours per day, so show that count (and the live bright/dim state as a note).
    { icon: Sun, label: `Light (now ${reading ? (reading.light_status === 1 ? "bright" : "dim") : "unknown"})`, value: analysis ? `${fmt(analysis.light_bright_hours_24h, 1)} h / 24 h` : "—", band: st?.light, target: r("light", " h") },
  ];
  return (
    <div className={styles.flowCode}>
      <span className={styles.flowCodeLabel}>{reading ? `Real data: what the plant is getting${analysis ? ` (${analysis.growth_stage} stage)` : ""}` : "The four measured things appear here once the device has reported"}</span>
      <div className={styles.flowFacts}>
        {facts.map(({ icon: Icon, label, value, band, target }) => (
          <div key={label} className={styles.flowFact}>
            <Icon size={20} strokeWidth={1.9} />
            <span>{label}</span>
            <strong>{value}</strong>
            {word(band) && <em className={band === "optimal" ? "" : styles.flowFactOff}>{word(band)}{target ? ` · needs ${target}` : ""}</em>}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function WorkflowPage({ reading, analysis }: { reading: Reading | null; analysis: AnalysisResult | null }) {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true); // stops once the visitor picks a step themselves

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => setActive((i) => (i + 1) % STEPS.length), 4500);
    return () => clearInterval(id);
  }, [auto]);

  const step = STEPS[active];
  const sample = step.sample(reading, analysis);

  return (
    <div className={styles.tabPage}>
      {/* The page header already says "How it works", so the panel has no second title. */}
      <section className={styles.panel}>
        <ol className={styles.flowTrack}>
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            return (
              <li key={s.name} className={styles.flowItem} style={{ ["--i" as string]: i }}>
                <button
                  type="button"
                  className={`${styles.flowNode} ${i === active ? styles.flowNodeOn : ""}`}
                  aria-current={i === active ? "step" : undefined}
                  onClick={() => {
                    setActive(i);
                    setAuto(false);
                  }}
                >
                  <span className={styles.flowIcon}><Icon size={22} strokeWidth={1.9} /></span>
                  <span className={styles.flowNum}>{i + 1}</span>
                  <span className={styles.flowName}>{s.name}</span>
                  <span className={styles.flowWhere}>{s.where}</span>
                </button>
                {i < STEPS.length - 1 && (
                  <span className={styles.flowLink} aria-hidden="true">
                    <span className={styles.flowDot} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        <div className={styles.flowDetail} key={active}>
          <div className={styles.flowText}>
            <h3>{active + 1}. {step.name}</h3>
            <p>{step.what}</p>
            <ul>
              {step.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            {/* Where the reading comes from and goes next, plus step buttons, at the foot of the text column. */}
            <div className={styles.flowNav}>
              <dl className={styles.flowPath}>
                <div><dt>Runs on</dt><dd>{step.where}</dd></div>
                <div><dt>Comes from</dt><dd>{active > 0 ? STEPS[active - 1].name : "Nature"}</dd></div>
                <div><dt>Goes to</dt><dd>{active < STEPS.length - 1 ? STEPS[active + 1].name : "You"}</dd></div>
              </dl>
              <div className={styles.flowBtns}>
                <button type="button" className={styles.flowBtn} disabled={active === 0} onClick={() => { setActive(active - 1); setAuto(false); }}><ArrowLeft size={15} /> Previous</button>
                <span className={styles.flowCount}>Step {active + 1} of {STEPS.length}</span>
                <button type="button" className={`${styles.flowBtn} ${styles.flowBtnMain}`} disabled={active === STEPS.length - 1} onClick={() => { setActive(active + 1); setAuto(false); }}>Next <ArrowRight size={15} /></button>
              </div>
            </div>
          </div>
          {active === 0 ? (
            <PlantNow reading={reading} analysis={analysis} />
          ) : (
            <div className={styles.flowCode}>
              <span className={styles.flowCodeLabel}>{sample ? sample.label : "Example data appears here once the device has reported"}</span>
              {sample && <pre>{JSON.stringify(sample.json, null, 2)}</pre>}
            </div>
          )}
        </div>

        <p className={styles.flowFoot}>
          <Sparkles size={14} strokeWidth={2.1} /> Click a step to see it. The example data is the real data from your device, and everything before the dashboard runs in the cloud, so the plant is monitored even when no one has this page open.
        </p>
      </section>
    </div>
  );
}
