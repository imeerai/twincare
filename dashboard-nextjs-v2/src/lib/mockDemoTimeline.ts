/**
 * A clearly-isolated reference/demo dataset for the Demo tab only.
 *
 * This is the one place in the app that is allowed to fabricate data: a scripted
 * run through the whole plant lifecycle (seed to harvest-ready) in which EVERY
 * stage gets its own sick condition and recovery, so the audience can see each
 * stress type on the twin without waiting weeks for a real plant. It must never
 * be reached from any other tab: device_id is deliberately "TwinCare-DEMO".
 *
 * Only the raw readings are scripted. Bands, alerts, stress types, recommendations,
 * health score and the twin's look (leaf tint, droop, stress variant mesh) are all
 * DERIVED from those numbers, so the alert count, the callouts, the bell and the 3D
 * plant always change at the same instant.
 */

import type { AnalysisResult, Reading } from "./types";
import { evaluateReference, STAGE_RULES } from "./referenceRules";
import { sicknessFor } from "./outlook";

export const DEMO_DEVICE_ID = "TwinCare-DEMO";

interface Keyframe {
  t: number; // seconds into the demo
  stage: string;
  frame: number; // 3D twin growth-stage frame, 0-262
  temperature: number;
  humidity: number;
  soil_moisture: number;
  light: 0 | 1;
  note: string; // narration line
}

// Healthy baselines sit inside each stage's Optimal band (referenceRules.ts / reference dataset).
const base = {
  Germination: { temperature: 25, humidity: 78, soil_moisture: 68 },
  Seedling: { temperature: 22, humidity: 68, soil_moisture: 62 },
  Vegetative: { temperature: 23, humidity: 65, soil_moisture: 60 },
  Flowering: { temperature: 22, humidity: 65, soil_moisture: 72 },
  Fruiting: { temperature: 23, humidity: 68, soil_moisture: 73 },
  Ripening: { temperature: 22, humidity: 62, soil_moisture: 65 },
} as const;
const kf = (t: number, stage: keyof typeof base, frame: number, patch: Partial<Keyframe>, note: string): Keyframe => ({
  t, stage, frame, ...base[stage], light: 1, ...patch, note,
});

const KEYFRAMES: Keyframe[] = [
  kf(0, "Germination", 1, {}, "Seed just planted. Every reading is in a healthy band."),
  kf(12, "Seedling", 39, {}, "First true leaves. Growth is steady."),
  // Seedling - dry stress
  kf(22, "Seedling", 46, { soil_moisture: 38 }, "Seedling stage: the soil is drying out and dry stress is building."),
  kf(30, "Seedling", 50, { soil_moisture: 28, temperature: 23 }, "Dry stress at its worst: leaves are yellowing and drooping."),
  kf(38, "Seedling", 51, {}, "Watered. The seedling is recovering."),
  // Vegetative - fungal risk
  kf(48, "Vegetative", 86, {}, "Vegetative growth in full swing."),
  kf(60, "Vegetative", 86, { humidity: 82, light: 0 }, "Vegetative stage: a cloudy, humid stretch pushes fungal risk up fast."),
  kf(70, "Vegetative", 86, { humidity: 90, light: 0 }, "Fungal risk at its worst: the canopy is under attack."),
  kf(82, "Vegetative", 90, {}, "Airflow and light restored. Recovering."),
  // Flowering - cold stress
  kf(94, "Flowering", 138, {}, "Flowering begins."),
  kf(104, "Flowering", 142, { temperature: 14 }, "Flowering stage: a cold snap hits the greenhouse overnight."),
  kf(114, "Flowering", 146, { temperature: 10 }, "Cold stress at its worst: growth stalls."),
  kf(126, "Flowering", 150, {}, "Heating back on. Flowers are recovering."),
  // Fruiting - overwatering
  kf(138, "Fruiting", 191, {}, "Fruit is developing well."),
  kf(148, "Fruiting", 196, { soil_moisture: 88 }, "Fruiting stage: overwatering leaves the soil waterlogged."),
  kf(158, "Fruiting", 200, { soil_moisture: 95 }, "Waterlogging at its worst: roots are suffocating."),
  kf(170, "Fruiting", 206, {}, "Drainage restored. Fruit is recovering."),
  // Ripening - heat stress
  kf(182, "Ripening", 244, {}, "Fruit is ripening."),
  kf(192, "Ripening", 248, { temperature: 33, humidity: 45, soil_moisture: 48 }, "Ripening stage: a heat wave scorches the plant."),
  kf(202, "Ripening", 252, { temperature: 36, humidity: 38, soil_moisture: 40 }, "Heat stress at its worst: the fruit is at risk."),
  kf(214, "Ripening", 256, {}, "Cooled down. Recovering."),
  kf(226, "Ripening", 262, {}, "Harvest-ready. Demo complete."),
];

export const DEMO_DURATION_S = KEYFRAMES[KEYFRAMES.length - 1].t;

/** One row per stage in the Demo tab's scenario list; `t` is where its sick episode begins. */
export const DEMO_EPISODES = [
  { stage: "Germination", condition: "Healthy start", t: 0 },
  { stage: "Seedling", condition: "Dry stress", t: 22 },
  { stage: "Vegetative", condition: "Fungal risk", t: 60 },
  { stage: "Flowering", condition: "Cold stress", t: 104 },
  { stage: "Fruiting", condition: "Overwatering", t: 148 },
  { stage: "Ripening", condition: "Heat stress", t: 192 },
] as const;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export type SickKind = "heat" | "cold" | "fungal";

export interface DemoState {
  reading: Reading;
  analysis: AnalysisResult;
  activeStressKeys: Set<string>;
  note: string;
  isFault: boolean;
  progress: number; // 0-1
  frame: number; // continuous 3D-twin growth frame, 0-262
  /** 0 (healthy) - 1 (very sick): drives leaf tint + droop on the twin. */
  sickness: number;
  sickKind: SickKind;
}

// The live engine lets stress build up over ~6 h and wear off over ~24 h, and waits for an hour of readings
// before it judges health. The demo keeps the same 1 : 4 ratio, compressed into seconds.
const DEMO_RISE_S = 2.5;
const DEMO_RECOVER_S = 10;
const DEMO_COLLECT_S = 3;
const DEMO_STEP_S = 0.25;
let smoothTable: number[] | null = null;

/** Health after the engine-style lag: instant health eased down fast and back up slowly, sampled every 0.25 s. */
function smoothedHealth(t: number): number {
  if (!smoothTable) {
    smoothTable = [];
    let h = rawAtTime(0).instant;
    for (let i = 0; i * DEMO_STEP_S <= DEMO_DURATION_S + DEMO_STEP_S; i++) {
      const target = rawAtTime(i * DEMO_STEP_S).instant;
      const tau = target < h ? DEMO_RISE_S : DEMO_RECOVER_S;
      h += (target - h) * (1 - Math.exp(-DEMO_STEP_S / tau));
      smoothTable.push(h);
    }
  }
  const i = Math.min(smoothTable.length - 2, Math.floor(t / DEMO_STEP_S));
  return lerp(smoothTable[i], smoothTable[i + 1], t / DEMO_STEP_S - i);
}

export function demoStateAtTime(elapsed: number): DemoState {
  const t = Math.max(0, Math.min(DEMO_DURATION_S, elapsed));
  const raw = rawAtTime(t);
  const health_score = Math.round(smoothedHealth(t) * 10) / 10;
  const health_ready = t >= DEMO_COLLECT_S;
  return finish(t, raw, health_score, health_ready);
}

function rawAtTime(t: number) {

  let lo = KEYFRAMES[0];
  let hi = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (t >= KEYFRAMES[i].t && t <= KEYFRAMES[i + 1].t) {
      lo = KEYFRAMES[i];
      hi = KEYFRAMES[i + 1];
      break;
    }
  }
  const frac = Math.max(0, Math.min(1, (t - lo.t) / (hi.t - lo.t || 1)));
  const stageSrc = frac > 0.5 ? hi : lo;

  const frame = lerp(lo.frame, hi.frame, frac);
  const temperature = lerp(lo.temperature, hi.temperature, frac);
  const humidity = lerp(lo.humidity, hi.humidity, frac);
  const soil_moisture = lerp(lo.soil_moisture, hi.soil_moisture, frac);
  const light: 0 | 1 = lerp(lo.light, hi.light, frac) > 0.5 ? 1 : 0;

  // Everything below is derived from the numbers above, using the reference dataset's stage-aware rules.
  const stage = stageSrc.stage;
  const lightHours = light === 1 ? (stage === "Ripening" ? 13 : stage === "Seedling" ? 16 : 15) : 3;
  const input = { temperature, humidity, soil_moisture, light_bright_hours: lightHours };
  const { statuses, stress_predictions, recommendations: recs } = evaluateReference(stage, input);
  const recommendations = [...recs];
  if (stress_predictions.length === 0 && t >= DEMO_DURATION_S - 1) {
    recommendations.push("Harvest window open - fruit is fully ripened in this demo run.");
  }

  // Illustrative health score (demo only): 95 minus how far each reading sits outside the stage's Optimal band.
  const rules = STAGE_RULES[stage];
  const out = (v: number, m: "temperature" | "humidity" | "soil_moisture") => {
    const [lo_, hi_] = rules[m]!.optimal;
    return Math.max(0, lo_ - v, v - hi_);
  };
  const penalty = out(temperature, "temperature") * 5 + out(humidity, "humidity") * 1.8 + out(soil_moisture, "soil_moisture") * 2 + (statuses.light === "below" ? 14 : 0);
  const instant = Math.max(5, Math.min(95, 95 - penalty));
  return { t, frame, temperature, humidity, soil_moisture, light, stage, stageSrc, lightHours, statuses, stress_predictions, recommendations, instant };
}

function finish(t: number, raw: ReturnType<typeof rawAtTime>, health_score: number, health_ready: boolean): DemoState {
  const { frame, temperature, humidity, soil_moisture, light, stage, stageSrc, lightHours, statuses, stress_predictions, recommendations } = raw;
  const sickness = health_ready ? sicknessFor(health_score) : 0;
  const sickKind: SickKind =
    statuses.temperature === "below" ? "cold" : statuses.humidity === "above" || statuses.soil_moisture === "above" ? "fungal" : "heat";

  // Variant meshes only exist for specific stages; elsewhere the leaf tint carries the look.
  const activeStress: string[] = [];
  if (statuses.humidity === "above" && stage === "Vegetative") activeStress.push("fungal");
  if (statuses.temperature === "below" && stage === "Vegetative") activeStress.push("cold");
  if (statuses.temperature === "above" && stage === "Ripening") activeStress.push("heat");

  const now = Date.now();
  const reading: Reading = {
    reading_no: Math.round(t) + 1,
    soil_moisture,
    memory_card: 1,
    device: "TwinCare-Demo (reference dataset)",
    device_id: DEMO_DEVICE_ID,
    humidity,
    device_timestamp: new Date(now).toISOString().replace("T", " ").slice(0, 19),
    light_status: light,
    temperature,
    cloud: 1,
    timestamp: now,
  };

  const analysis: AnalysisResult = {
    device_id: DEMO_DEVICE_ID,
    timestamp: now,
    source_reading_no: reading.reading_no,
    analyzed_at: new Date(now).toISOString(),
    growth_stage: stage,
    health_score,
    health_ready,
    health_history_min: Math.min(60, (t / DEMO_COLLECT_S) * 60),
    health_score_instant: raw.instant,
    light_ready: true,
    light_coverage_h: 24,
    trend: {
      span_hours: 2.5,
      declining: stress_predictions.length > 0,
      slope_per_hour: 0,
      total_drop: 0,
      readings_used: 12,
    },
    light_bright_hours_24h: lightHours,
    statuses: statuses as AnalysisResult["statuses"],
    stress_predictions,
    recommendations,
  };

  return {
    reading,
    analysis,
    activeStressKeys: new Set(activeStress),
    note: stageSrc.note,
    isFault: stress_predictions.length > 0,
    progress: t / DEMO_DURATION_S,
    frame,
    sickness,
    sickKind,
  };
}
