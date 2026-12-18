/**
 * Shapes returned by the Phase 2 API layer (API Gateway + `twincare-api`
 * Lambda, read-only role on `plant-readings` + `analysis-results`).
 *
 * These were captured directly from the live Lambda (not guessed): a
 * read-only `lambda:Invoke` test against `twincare-api` with a synthetic
 * API Gateway v2 event, for all three routes plus the missing-device_id
 * error case. See the roadmap doc, Phase 3 step 3, for the verification
 * note.
 *
 * One correction versus the firmware docs: `soil_moisture` here is already
 * a 0-100 percentage (observed live values were e.g. 40, 41), not the raw
 * ADC value the ESP32 sensor reads - no DRY_VALUE/WET_VALUE conversion is
 * needed on the dashboard side.
 */

export interface Reading {
  reading_no: number;
  /** 0-100 percentage, already converted upstream - not raw ADC. */
  soil_moisture: number;
  memory_card: 0 | 1;
  device: string;
  device_id: string;
  humidity: number;
  /** Device's own RTC timestamp, e.g. "2026-09-09 14:51:44". */
  device_timestamp: string;
  light_status: 0 | 1;
  temperature: number;
  cloud: 0 | 1;
  /** Epoch milliseconds - the IoT Rule's server-side clock, used as DynamoDB sort key. */
  timestamp: number;
  /** Present only on backlog rows replayed after a WiFi outage. */
  replayed?: boolean;
}

export interface ReadingHistoryResponse {
  device_id: string;
  count: number;
  /** Newest first. */
  items: Reading[];
}

export type MetricBand = "above" | "optimal" | "below";

export interface TrendInfo {
  span_hours: number;
  declining: boolean;
  slope_per_hour: number;
  total_drop: number;
  readings_used: number;
}

export interface StressPrediction {
  field: "temperature" | "humidity" | "soil_moisture" | "light" | string;
  status: "above" | "below" | string;
  stress_type: string;
}

export interface AnalysisResult {
  device_id: string;
  timestamp: number;
  source_reading_no: number;
  analyzed_at: string;
  growth_stage: string;
  /** Set when growth stage falls back to a default because SSM has no planting date / override. */
  stage_warning?: string;
  health_score: number;
  /** False until the engine has an hour of unbroken readings behind the score. */
  health_ready?: boolean;
  health_history_min?: number;
  health_score_instant?: number;
  stress?: number;
  /** False until 20 h of readings exist; bright hours are then shown as unknown (null). */
  light_ready?: boolean;
  light_coverage_h?: number;
  /** Development age in days: calendar time weighted by the growth rate (slower while stressed). */
  growth_days?: number;
  /** Current development pace, 0.25-1 (health score / 80). */
  growth_rate?: number;
  /** Planting date the engine used (yyyy-mm-dd) and where it came from. */
  planting_date?: string;
  planting_date_source?: "ssm" | "first_reading";
  /** Stage set by hand (observed on the plant); when present it replaces the stage from growth days. */
  stage_override?: string;
  /** fast / normal / slow development, from the observed stage against its typical start window, or from growth days. */
  development_pace?: { status: "fast" | "normal" | "slow"; days: number; basis: "observed_stage" | "growth_days"; expected_start?: [number, number] } | null;
  harvest_prediction?: { days_since_planting: number; growth_days: number; delay_days: number; days_to_ripening: number };
  trend: TrendInfo;
  light_bright_hours_24h: number | null;
  statuses: {
    temperature: MetricBand | string;
    humidity: MetricBand | string;
    soil_moisture: MetricBand | string;
    light: MetricBand | string;
  };
  stress_predictions: StressPrediction[];
  /** Free-text action items, formatted "[field] action text". */
  recommendations: string[];
  // NOTE: the roadmap's Phase 2 step 4 description mentions a "Harvest
  // Prediction" alongside recommendations/stress/health-score, but no live
  // analysis-results item (27/27 scanned) has ever included one - it isn't
  // in the Lambda's actual output today. Left out of the type on purpose
  // rather than guessed; the UI shows a "not available yet" placeholder.
}

export interface ApiErrorBody {
  error: string;
}
