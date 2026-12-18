/**
 * Rule-based, data-grounded detail text for each recommendation.
 *
 * The Phase 2 analysis engine only ever gives us a band label
 * ("above"/"optimal"/"below") for each field - it doesn't publish the
 * numeric optimal range, so this file never invents one. Every number shown
 * to the user here comes straight from the live reading/analysis response;
 * the "why it matters" / "what to do" text is general tomato-growing
 * horticultural knowledge (not sensor data), clearly written as guidance
 * rather than presented as something the API measured.
 */

import type { AnalysisResult, MetricBand, Reading } from "./types";

export type RecoField = "temperature" | "humidity" | "soil_moisture" | "light";

export interface RecommendationDetail {
  whatIsHappening: string;
  whyItMatters: string;
  whatToDo: string[];
  relatedStress?: string;
}

import { fmtUnit } from "./safe";

function fmtValue(field: RecoField, reading: Reading | null): string {
  if (!reading) return "—";
  switch (field) {
    case "temperature":
      return fmtUnit(reading.temperature, 1, "°C");
    case "humidity":
      return fmtUnit(reading.humidity, 1, "%");
    case "soil_moisture":
      return fmtUnit(reading.soil_moisture, 0, "%");
    case "light":
      return reading.light_status === 1 ? "Bright" : reading.light_status === 0 ? "Dim" : "—";
    default:
      return "—";
  }
}

const COPY: Record<RecoField, Partial<Record<MetricBand, { why: string; actions: string[] }>>> = {
  temperature: {
    below: {
      why: "Tomato plants slow their metabolism when it's too cool - photosynthesis efficiency drops and flowering or fruit-set can stall in cold conditions.",
      actions: [
        "Move the plant away from cold drafts, windows or AC vents",
        "Consider a grow-tent heater, or relocate it somewhere warmer overnight",
        "Watch the next few readings - if it stays low, the growth-stage timeline may need a second look",
      ],
    },
    above: {
      why: "In high heat, tomato plants experience heat stress: pollen viability drops, flowers can abort, and water demand spikes sharply.",
      actions: [
        "Increase ventilation or add shade during the hottest part of the day",
        "Increase watering frequency to offset the extra heat stress",
        "Avoid direct afternoon sun if the plant is near a window",
      ],
    },
    optimal: { why: "Temperature is currently in a healthy range.", actions: [] },
  },
  humidity: {
    below: {
      why: "Low humidity increases transpiration stress and can cause leaf curling, wilting and flower drop.",
      actions: [
        "Lightly mist the foliage in the morning (avoid wetting open flowers/fruit)",
        "Group plants together or use a humidity/pebble tray",
        "Keep it away from heaters or direct drafts",
      ],
    },
    above: {
      why: "High humidity is the single biggest driver of fungal disease in tomatoes - powdery mildew, botrytis, early blight - especially when combined with low light or poor airflow.",
      actions: [
        "Improve airflow with a small fan or by spacing plants out",
        "Water at the soil line, not the leaves, and avoid watering in the evening",
        "Check leaves closely for early fungal spotting over the next few days",
      ],
    },
    optimal: { why: "Humidity is currently in a healthy range.", actions: [] },
  },
  soil_moisture: {
    below: {
      why: "Dry soil causes drought stress - wilting now, and a real risk of blossom-end rot on developing fruit later.",
      actions: [
        "Water deeply and slowly until it drains from the base of the pot",
        "Add a layer of mulch to slow evaporation between waterings",
        "Increase watering frequency for the current growth stage",
      ],
    },
    above: {
      why: "Waterlogged soil starves the roots of oxygen and is a common cause of root rot.",
      actions: [
        "Hold off watering until the top few centimetres of soil dry out",
        "Check that the pot's drainage isn't blocked",
        "If soil stays soggy across several readings, consider repotting into better-draining mix",
      ],
    },
    optimal: { why: "Soil moisture is currently in a healthy range.", actions: [] },
  },
  light: {
    below: {
      why: "Tomatoes need roughly 6-8+ hours of bright light a day to fuel photosynthesis and fruit development. Extended low light produces weak, leggy growth and stalls fruiting.",
      actions: [
        "Move it to the brightest available spot, ideally a south-facing window",
        "Add a supplemental grow light for a few hours a day",
        "Check the Trends tab's bright-hours-per-24h figure to see today's total",
      ],
    },
    above: { why: "Light is currently sufficient.", actions: [] },
    optimal: { why: "Light is currently sufficient.", actions: [] },
  },
};

const FIELD_LABEL: Record<RecoField, string> = {
  temperature: "Temperature",
  humidity: "Humidity",
  soil_moisture: "Soil moisture",
  light: "Light",
};

export function getRecommendationDetail(
  field: RecoField,
  reading: Reading | null,
  analysis: AnalysisResult | null
): RecommendationDetail {
  const band = (analysis?.statuses?.[field] as MetricBand | undefined) ?? "optimal";
  const copy = COPY[field]?.[band] ?? COPY[field]?.optimal ?? { why: "No data yet.", actions: [] };
  const value = fmtValue(field, reading);
  const stress = analysis?.stress_predictions.find((s) => s.field === field);

  return {
    whatIsHappening: `${FIELD_LABEL[field]} is currently ${value}, which the analysis engine has flagged as ${band}.`,
    whyItMatters: copy.why,
    whatToDo: copy.actions,
    relatedStress: stress?.stress_type,
  };
}
