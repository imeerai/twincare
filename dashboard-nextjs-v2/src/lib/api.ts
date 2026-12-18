/**
 * Phase 2 API layer helpers.
 *
 * The dashboard never talks to DynamoDB directly - it only ever calls the
 * read-only API Gateway + Lambda layer described in the project roadmap
 * (Phase 2, step 5): GET /reading/latest, GET /reading/history, GET
 * /analysis/latest. This file centralizes the base URL / device id so the
 * upcoming "Dashboard-to-API integration" step has one place to build on.
 */

// Server-side only: the browser calls our own /api/data relay (see app/api/data), never AWS directly.
export function getApiBaseUrl(): string {
  const url = process.env.API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!url) {
    throw new Error(
      "NEXT_PUBLIC_API_BASE_URL is not set. Check .env.local (see .env.example)."
    );
  }
  return url.replace(/\/+$/, "");
}

export function getDefaultDeviceId(): string {
  return process.env.NEXT_PUBLIC_DEVICE_ID || "TwinCare-ESP32";
}

export const API_ROUTES = {
  latestReading: (deviceId = getDefaultDeviceId()) =>
    `/api/data/reading/latest?device_id=${encodeURIComponent(deviceId)}`,
  history: (
    deviceId = getDefaultDeviceId(),
    opts: { start?: string; end?: string; limit?: number } = {}
  ) => {
    const params = new URLSearchParams({ device_id: deviceId });
    if (opts.start) params.set("start", opts.start);
    if (opts.end) params.set("end", opts.end);
    if (opts.limit) params.set("limit", String(opts.limit));
    return `/api/data/reading/history?${params.toString()}`;
  },
  latestAnalysis: (deviceId = getDefaultDeviceId()) =>
    `/api/data/analysis/latest?device_id=${encodeURIComponent(deviceId)}`,
};

// ---------------------------------------------------------------------------
// Typed fetchers. These are the only functions the dashboard's widgets call -
// never DynamoDB directly. All three routes are public GETs with
// Access-Control-Allow-Origin: * (confirmed on the deployed HTTP API), so
// these are safe to call straight from the browser.
// ---------------------------------------------------------------------------

import type { AnalysisResult, ApiErrorBody, Reading, ReadingHistoryResponse } from "./types";

export class ApiRequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, cache: "no-store" });
  // Device removed (or never paired): reload so the server answers with the "not paired" page instead of leaving stale data on screen.
  if (res.status === 401 && typeof window !== "undefined") window.location.reload();
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (body as ApiErrorBody | null)?.error || `Request failed with ${res.status}`;
    throw new ApiRequestError(res.status, message);
  }
  return body as T;
}

export function fetchLatestReading(deviceId?: string, signal?: AbortSignal): Promise<Reading> {
  return getJson<Reading>(API_ROUTES.latestReading(deviceId), signal);
}

export function fetchReadingHistory(
  deviceId?: string,
  opts?: { start?: string; end?: string; limit?: number },
  signal?: AbortSignal
): Promise<ReadingHistoryResponse> {
  return getJson<ReadingHistoryResponse>(API_ROUTES.history(deviceId, opts), signal);
}

export function fetchLatestAnalysis(deviceId?: string, signal?: AbortSignal): Promise<AnalysisResult> {
  return getJson<AnalysisResult>(API_ROUTES.latestAnalysis(deviceId), signal);
}
