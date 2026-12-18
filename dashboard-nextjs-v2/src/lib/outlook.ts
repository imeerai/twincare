/**
 * Plain-language outlook for the Growth Analysis card. Everything here is derived from three real inputs:
 * the soil-moisture slope the AWS analysis engine reports, the plant's current growth stage, and the project's own
 * reference table (referenceRules.ts / growthStageFrames.ts). Nothing is invented: when the data is stale the
 * outlook says so instead of projecting from old readings as if they were current.
 */
import { bandOf, STAGE_RULES } from "./referenceRules";
import { STAGE_START_DAY, STAGE_START_RANGE } from "./growthStageFrames";
import { ageLabel, isNum } from "./safe";

export type OutlookTone = "good" | "watch" | "bad" | "stale" | "none";

export interface Outlook {
  tone: OutlookTone;
  headline: string;
  detail: string;
  /** Next growth stage line, or null when unknown. */
  next: string | null;
}

export interface OutlookInput {
  stage?: string | null;
  soilNow?: number | null;
  /** Soil-moisture change in percentage points per hour (negative = drying), from the analysis engine. */
  slopePerHour?: number | null;
  /** Age of the newest reading in ms; null if unknown. */
  dataAgeMs?: number | null;
  stale?: boolean;
  /** Plant age in days (exact if a planting date is set, otherwise the stage's typical start day). */
  ageDays?: number | null;
  ageIsEstimate?: boolean;
}

const ORDER = ["Germination", "Seedling", "Vegetative", "Flowering", "Fruiting", "Ripening"];

export function hoursLabel(h: number): string {
  if (h < 1) return "under 1 hour";
  if (h < 48) return `about ${Math.round(h)} h`;
  return `about ${Math.round(h / 24)} days`;
}

/** Current development pace from the engine (1 = normal). Stage ETAs are growth days divided by this pace, so
 * they stretch while the plant is stressed. Set by the Dashboard from the newest analysis result. */
let growthRate = 1;
let stressDelayDays = 0;
export function setGrowthPace(rate?: number | null, delayDays?: number | null) {
  growthRate = isNum(rate) && rate > 0 ? rate : 1;
  stressDelayDays = isNum(delayDays) && delayDays > 0 ? delayDays : 0;
}

/** "in 18-32 days" / "any day now (within 5 days)" / "is due now": days until a stage's typical start window. */
export function daysUntil(stage: string, ageDays: number): { lo: number; hi: number; text: string } {
  const [a, b] = STAGE_START_RANGE[stage] ?? [STAGE_START_DAY[stage], STAGE_START_DAY[stage]];
  const lo = Math.max(0, Math.round((a - ageDays) / growthRate));
  const hi = Math.max(0, Math.round((b - ageDays) / growthRate));
  const text = hi === 0 ? "was expected by now" : lo === 0 ? `any day now (within ${hi} days)` : lo === hi ? `in ${lo} ${lo === 1 ? "day" : "days"}` : `in ${lo}-${hi} days`;
  return { lo, hi, text };
}

/** Short ETA label. When the typical start has already passed (hi 0) it says so instead of a false "in 0 days". */
export function etaLabel(d: { lo: number; hi: number }, prefix = ""): string {
  if (d.hi === 0) return "Expected by now";
  if (d.lo === 0) return `${prefix}≤ ${d.hi} days`;
  return d.lo === d.hi ? `${prefix}${d.lo} days` : `${prefix}${d.lo}–${d.hi} days`;
}

/** The stage the reference table expects at this age (days from sowing). */
export function stageByAge(ageDays: number): string {
  let s = ORDER[0];
  for (const st of ORDER) if (ageDays >= STAGE_START_DAY[st]) s = st;
  return s;
}

/**
 * The stage always comes from the cloud analysis engine: its thresholds, alerts and advice all depend on it.
 * A planting date typed into the dashboard is kept in this browser only and does not reach the engine, so the two
 * can disagree. Returns a plain sentence when they do, so the UI says it instead of showing impossible ETAs.
 */
export function stageMismatch(engineStage?: string | null, exactAgeDays?: number | null): string | null {
  if (!engineStage || !isNum(exactAgeDays) || !ORDER.includes(engineStage)) return null;
  const byAge = stageByAge(exactAgeDays);
  if (byAge === engineStage) return null;
  return `By your planting date (day ${exactAgeDays}) the plant would be in ${byAge}, but the cloud engine reports ${engineStage}. The date is saved in this browser only; the engine uses the planting date stored in AWS.`;
}

/**
 * Age to count stage ETAs from. Normally the plant's age, but when the planting date disagrees with the cloud
 * engine's stage, ETAs follow the engine's stage (its typical start day): otherwise every later stage would read
 * "expected by now" while the engine still reports an earlier one.
 */
export function etaAge(stage?: string | null, ageDays?: number | null): number | null {
  if (!isNum(ageDays)) return null;
  return stage && stageMismatch(stage, ageDays) ? STAGE_START_DAY[stage] : ageDays;
}

export function nextStageLine(stage?: string | null, ageDays?: number | null, estimate = false): string | null {
  const i = stage ? ORDER.indexOf(stage) : -1;
  if (i < 0 || !isNum(ageDays)) return null;
  if (i === ORDER.length - 1) return "Final stage: the fruit is ripening, harvest window is open.";
  const next = ORDER[i + 1];
  return `${next} ${daysUntil(next, ageDays).text}${estimate ? " (estimate - set the planting date for an exact count)" : ""}.`;
}

/** 0 (healthy) to 1 (very sick): how much the 3D plant is tinted. A score of 80 or more always looks healthy. */
export function sicknessFor(score?: number | null): number {
  return isNum(score) ? Math.max(0, Math.min(1, (80 - score) / 50)) : 0;
}

export function computeOutlook(i: OutlookInput): Outlook {
  const rule = i.stage ? STAGE_RULES[i.stage]?.soil_moisture : null;
  const next = nextStageLine(i.stage, i.ageDays, i.ageIsEstimate);
  if (!rule || !isNum(i.soilNow)) {
    return { tone: "none", headline: "Not enough data for an outlook yet", detail: "The outlook appears once a reading and the growth stage are available.", next };
  }
  const [lo, hi] = rule.optimal;
  const band = bandOf(i.soilNow, rule.optimal);
  const target = `${lo}-${hi}%`;
  const slope = isNum(i.slopePerHour) ? i.slopePerHour : 0;

  if (i.stale) {
    return {
      tone: "stale",
      headline: `No new data for ${isNum(i.dataAgeMs) ? ageLabel(i.dataAgeMs) : "a while"}`,
      detail: `Last known soil moisture was ${Math.round(i.soilNow)}% (${i.stage} target ${target}). A forecast from old readings would be a guess, so none is shown until the device reports again.`,
      next,
    };
  }
  if (i.soilNow <= 1) {
    return {
      tone: "bad",
      headline: "Soil sensor reads 0%: check the probe",
      detail: `A reading of exactly 0% usually means the probe is out of the soil or its wire is loose, not that the soil is completely dry. Put the probe back in the soil and check the connection. (${i.stage} target ${target}.)`,
      next,
    };
  }
  if (band === "below") {
    return {
      tone: "bad",
      headline: `Soil is ${Math.round(lo - i.soilNow)} points under the ${i.stage} target`,
      detail: `${rule.below.stress} is active (${Math.round(i.soilNow)}% vs ${target}). Action: ${rule.below.action}. Left dry, it can slow growth and push the next stage back.`,
      next,
    };
  }
  if (band === "above") {
    return {
      tone: "bad",
      headline: `Soil is ${Math.round(i.soilNow - hi)} points over the ${i.stage} target`,
      detail: `${rule.above.stress} is active (${Math.round(i.soilNow)}% vs ${target}). Action: ${rule.above.action}.`,
      next,
    };
  }
  if (slope < -0.05) {
    const hours = (i.soilNow - lo) / -slope;
    return {
      tone: hours <= 24 ? "watch" : "good",
      headline: `Drying ${Math.abs(slope).toFixed(1)} points/h: leaves the safe range in ${hoursLabel(hours)}`,
      detail: `If this pace holds, ${rule.below.stress.toLowerCase()} starts below ${lo}%. Water before then to keep ${i.stage} growth on schedule.`,
      next,
    };
  }
  if (slope > 0.05) {
    const hours = (hi - i.soilNow) / slope;
    return {
      tone: hours <= 24 ? "watch" : "good",
      headline: `Rising ${slope.toFixed(1)} points/h: reaches the upper limit in ${hoursLabel(hours)}`,
      detail: `Above ${hi}% means ${rule.above.stress.toLowerCase()}. Ease off watering if it keeps climbing.`,
      next,
    };
  }
  return {
    tone: "good",
    headline: "Soil is steady inside the target range",
    detail: `${Math.round(i.soilNow)}% sits in the ${i.stage} range of ${target}, so growth is not being held back by water.`,
    next,
  };
}

/** Time to harvest. The cloud engine does not send a harvest prediction, so this is derived from the reference dataset's typical start of Ripening (8-10 weeks from sowing). */
export function harvestOutlook(stage?: string | null, ageDays?: number | null): { value: string; sub: string } {
  const i = stage ? ORDER.indexOf(stage) : -1;
  if (i < 0) return { value: "—", sub: "Waiting for the growth stage." };
  if (i === ORDER.length - 1) return { value: "Ready to pick", sub: "Ripening stage: harvest fruit as it colours." };
  if (!isNum(ageDays)) return { value: "—", sub: "Set the planting date to count the days." };
  const d = daysUntil("Ripening", ageDays);
  const value = d.hi === 0 ? "Expected by now" : d.lo === 0 ? `up to ${d.hi} days` : d.lo === d.hi ? `${d.lo} days` : `${d.lo}-${d.hi} days`;
  const slow = growthRate < 0.99
    ? ` Growth is running at ${Math.round(growthRate * 100)}% pace because of stress${stressDelayDays >= 0.5 ? ` (${stressDelayDays.toFixed(1)} days behind so far)` : ""}, so this moves later while the stress lasts.`
    : "";
  return { value, sub: `until ripening starts (typically 8-10 weeks from sowing). Estimate, not a measurement.${slow}` };
}

/** Same rule as the analysis engine: an observed stage is compared with the typical start window of that stage. */
export function developmentPace(ageDays: number | null, observedStage?: string | null): AnalysisPace | null {
  if (!isNum(ageDays) || !observedStage || !STAGE_START_RANGE[observedStage]) return null;
  const [lo, hi] = STAGE_START_RANGE[observedStage];
  if (ageDays > hi) return { status: "slow", days: ageDays - hi, basis: "observed_stage", expected_start: [lo, hi] };
  if (ageDays < lo) return { status: "fast", days: lo - ageDays, basis: "observed_stage", expected_start: [lo, hi] };
  return { status: "normal", days: 0, basis: "observed_stage", expected_start: [lo, hi] };
}
export type AnalysisPace = NonNullable<import("./types").AnalysisResult["development_pace"]>;

/** One plain sentence for the Growth Analysis header. */
export function paceText(p: AnalysisPace | null | undefined, stage?: string | null): string | null {
  if (!p) return null;
  if (p.basis === "observed_stage" && p.expected_start) {
    const [lo, hi] = p.expected_start;
    if (p.status === "slow") return `Growing slowly: ${stage} usually starts by day ${hi}; this plant is ${p.days} ${p.days === 1 ? "day" : "days"} later`;
    if (p.status === "fast") return `Growing fast: ${p.days} ${p.days === 1 ? "day" : "days"} ahead of the typical start of ${stage} (day ${lo})`;
    return `Growing at a normal pace: ${stage} typically starts on day ${lo}-${hi}`;
  }
  return p.status === "slow" ? `Growing slowly: ${p.days} days behind because of stress` : "Growing at a normal pace";
}
