/**
 * Stage-aware bands, stress types and actions from TwinCare_Tomato_Reference_Dataset_v2.csv.
 *
 * The live Phase 2 engine (a Lambda, not part of this repo) decides statuses and recommendations
 * for the real device. This module is the same reference table in code form, used by:
 *   - the Demo tab, so its scripted run follows the project's own rules instead of invented numbers
 *   - the test suite (src/lib/__tests__/referenceRules.test.ts) that checks band edges and priorities
 *
 * Evidence it matches the live engine: the real API returned, for a Vegetative plant at humidity 41.6 %
 * and soil moisture 40 %, statuses "below" with the actions "Increase watering frequency / humidity" and
 * "Water" - exactly the Vegetative "Below" rows of the CSV. A value is "below" when it is under the
 * Optimal band's lower edge and "above" when it is over its upper edge; both Optimal edges are inclusive.
 * (The inclusive edge itself cannot be confirmed from live data - see testing/TESTING_REPORT.md.)
 */

export type Metric = "temperature" | "humidity" | "soil_moisture" | "light";
export type Band = "below" | "optimal" | "above" | "unknown";

interface Side {
  stress: string;
  action: string;
}
interface MetricRule {
  /** Inclusive Optimal band. Units: C, %, %, bright hours per 24 h. */
  optimal: [number, number];
  below: Side;
  above: Side;
}

type StageRules = Record<Metric, MetricRule | null>;

const R = (optimal: [number, number], below: Side, above: Side): MetricRule => ({ optimal, below, above });
const S = (stress: string, action: string): Side => ({ stress, action });

export const STAGE_RULES: Record<string, StageRules> = {
  Germination: {
    temperature: R([18, 28], S("Cold Stress", "Use a heat mat / move to a warmer spot"), S("Heat Stress", "Cool growing area / move tray out of direct heat")),
    humidity: R([70, 85], S("Dry Stress", "Mist lightly, keep tray covered"), S("High Humidity", "Improve ventilation, vent or remove humidity dome")),
    soil_moisture: R([60, 75], S("Drought Stress", "Water immediately, mist surface"), S("Waterlogging", "Improve drainage, reduce watering")),
    light: null, // not applicable before emergence
  },
  Seedling: {
    temperature: R([18, 25], S("Cold Stress", "Move to warmth / heat mat"), S("Heat Stress", "Shade / increase airflow")),
    humidity: R([60, 75], S("Dry Stress", "Increase humidity / mist lightly"), S("High Humidity", "Increase airflow, remove cover")),
    soil_moisture: R([55, 70], S("Drought Stress", "Water thoroughly"), S("Waterlogging", "Improve drainage")),
    light: R([14, 18], S("Low Light Stress", "Add supplemental light / relocate to brighter spot"), S("Continuous-Light Stress", "Ensure 6-8h continuous darkness daily")),
  },
  Vegetative: {
    temperature: R([20, 27], S("Cold Stress", "Warmth"), S("Heat Stress", "Shade, increase airflow")),
    humidity: R([55, 75], S("Dry Stress", "Increase watering frequency / humidity"), S("High Humidity", "Improve airflow")),
    soil_moisture: R([50, 70], S("Drought Stress", "Water"), S("Waterlogging", "Improve drainage, reduce watering")),
    light: R([14, 16], S("Low Light Stress", "Add supplemental light"), S("Continuous-Light Stress", "Ensure a dark period daily")),
  },
  Flowering: {
    temperature: R([18, 26], S("Cold Stress", "Provide warmth, avoid cold drafts"), S("Heat Stress", "Shade, increase airflow, avoid midday heat stress")),
    humidity: R([55, 75], S("Dry Stress", "Light misting, avoid extreme dryness"), S("High Humidity", "Improve airflow")),
    soil_moisture: R([65, 80], S("Drought Stress", "Water consistently - critical stage"), S("Waterlogging", "Improve drainage")),
    light: R([14, 16], S("Low Light Stress", "Add supplemental light"), S("Continuous-Light Stress", "Ensure a dark period daily")),
  },
  Fruiting: {
    temperature: R([18, 27], S("Cold Stress", "Warmth"), S("Heat Stress", "Shade fruit, increase airflow")),
    humidity: R([60, 75], S("Dry Stress", "Maintain even watering"), S("High Humidity", "Improve airflow")),
    soil_moisture: R([65, 82], S("Drought Stress", "Water consistently, mulch to retain moisture"), S("Waterlogging", "Improve drainage; avoid drench-after-drought cycles")),
    light: R([14, 16], S("Low Light Stress", "Add supplemental light"), S("Continuous-Light Stress", "Ensure a dark period daily")),
  },
  Ripening: {
    temperature: R([18, 27], S("Cold Stress", "Warmth"), S("Heat Stress", "Shade fruit; harvest slightly early in a heatwave")),
    humidity: R([55, 70], S("Dry Stress", "Maintain minimum humidity"), S("High Humidity", "Improve airflow, harvest promptly")),
    soil_moisture: R([55, 75], S("Drought Stress", "Water moderately - do not let it fully dry"), S("Waterlogging", "Reduce watering as fruit ripens")),
    light: R([12, 14], S("Low Light Stress", "Add supplemental light if persistently low"), S("Continuous-Light Stress", "Ensure a dark period daily")),
  },
};

export const METRIC_ORDER: Metric[] = ["temperature", "humidity", "soil_moisture", "light"];

/** Band of one value. Missing, non-numeric or non-finite input is "unknown", never silently "optimal". */
export function bandOf(value: number | null | undefined, optimal: [number, number]): Band {
  if (typeof value !== "number" || !Number.isFinite(value)) return "unknown";
  if (value < optimal[0]) return "below";
  if (value > optimal[1]) return "above";
  return "optimal";
}

export interface ReferenceInput {
  temperature?: number | null;
  humidity?: number | null;
  soil_moisture?: number | null;
  /** Bright hours in the last 24 h (the live engine's `light_bright_hours_24h`). */
  light_bright_hours?: number | null;
}

export interface ReferenceEvaluation {
  statuses: Record<Metric, Band>;
  stress_predictions: { field: Metric; status: "below" | "above"; stress_type: string }[];
  /** "[field] action" strings in temperature, humidity, soil_moisture, light order. */
  recommendations: string[];
}

export function evaluateReference(stage: string, input: ReferenceInput): ReferenceEvaluation {
  const rules = STAGE_RULES[stage];
  if (!rules) throw new Error(`Unknown growth stage: ${stage}`);
  const values: Record<Metric, number | null | undefined> = {
    temperature: input.temperature,
    humidity: input.humidity,
    soil_moisture: input.soil_moisture,
    light: input.light_bright_hours,
  };
  const statuses = {} as Record<Metric, Band>;
  const stress_predictions: ReferenceEvaluation["stress_predictions"] = [];
  const recommendations: string[] = [];
  for (const m of METRIC_ORDER) {
    const rule = rules[m];
    if (!rule) {
      statuses[m] = "optimal"; // metric not applicable in this stage (light before emergence)
      continue;
    }
    const band = bandOf(values[m], rule.optimal);
    statuses[m] = band;
    if (band === "below" || band === "above") {
      const side = rule[band];
      stress_predictions.push({ field: m, status: band, stress_type: side.stress });
      recommendations.push(`[${m}] ${side.action}`);
    }
  }
  return { statuses, stress_predictions, recommendations };
}
