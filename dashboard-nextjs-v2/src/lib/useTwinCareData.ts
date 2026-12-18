"use client";

import { useEffect, useState } from "react";
import { ApiRequestError, fetchLatestAnalysis, fetchLatestReading, fetchReadingHistory } from "./api";
import type { AnalysisResult, Reading, ReadingHistoryResponse } from "./types";

export type DataIssue =
  | { kind: "empty" } // API reachable, device has no data yet (404)
  | { kind: "offline" } // browser could not reach the API at all
  | { kind: "error"; message: string }; // API answered with an error

export interface TwinCareDataState {
  reading: Reading | null;
  history: ReadingHistoryResponse | null;
  analysis: AnalysisResult | null;
  /** True only until the first answer arrives (background polls never blank the UI). */
  loading: boolean;
  /** Worst problem across the three routes; null when everything answered. */
  issue: DataIssue | null;
  /** Which routes failed (for partial-data messages). */
  failed: { reading: boolean; history: boolean; analysis: boolean };
  /** When the last poll finished (ms). */
  lastUpdated: number | null;
  /** Ticks every 15 s so "x min ago" labels and the stale check stay current without refetching. */
  now: number;
}

const POLL_INTERVAL_MS = 30_000;
const HISTORY_LIMIT = 100;
const REQUEST_TIMEOUT_MS = 15_000;

function classify(reason: unknown): DataIssue {
  if (reason instanceof ApiRequestError) {
    if (reason.status === 404) return { kind: "empty" };
    // The relay answers 502/503/504 when the cloud service behind it cannot be reached: same situation as being offline.
    if (reason.status === 502 || reason.status === 503 || reason.status === 504) return { kind: "offline" };
    return { kind: "error", message: reason.message };
  }
  if (reason instanceof TypeError || (reason instanceof DOMException && reason.name === "TimeoutError")) return { kind: "offline" }; // fetch() rejects with TypeError when the network is down
  return { kind: "error", message: reason instanceof Error ? reason.message : "Unknown error." };
}

const SEVERITY: Record<DataIssue["kind"], number> = { empty: 1, error: 2, offline: 3 };

/**
 * Polls the Phase 2 API (latest reading, recent history, latest analysis) every 30 s. The three routes
 * are settled independently, so one failing route no longer blanks the others, and a failed refresh keeps
 * the last good values on screen instead of wiping them.
 */
/** Bright hours from less than 20 h of readings are a guess: show them as unknown until the engine says ready. */
function withLightCoverage<T extends { light_ready?: boolean; light_bright_hours_24h: number | null } | null>(a: T): T {
  return a && a.light_ready === false ? { ...a, light_bright_hours_24h: null } : a;
}

export function useTwinCareData(deviceId?: string): TwinCareDataState {
  const [state, setState] = useState<TwinCareDataState>(() => ({
    reading: null,
    history: null,
    analysis: null,
    loading: true,
    issue: null,
    failed: { reading: false, history: false, analysis: false },
    lastUpdated: null,
    now: Date.now(),
  }));

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    // One poll at a time, and no request may hang forever: a stuck fetch used to stall every later refresh.
    let busy = false;
    async function load() {
      if (busy) return;
      busy = true;
      try {
        await run();
      } finally {
        busy = false;
      }
    }
    async function run() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
      const [r, h, a] = await Promise.allSettled([
        fetchLatestReading(deviceId, signal),
        fetchReadingHistory(deviceId, { limit: HISTORY_LIMIT }, signal),
        fetchLatestAnalysis(deviceId, signal),
      ]);
      if (cancelled) return;
      const aborted = [r, h, a].some((x) => x.status === "rejected" && x.reason instanceof DOMException && x.reason.name === "AbortError");
      if (aborted) return;

      const issues: DataIssue[] = [];
      for (const x of [r, h, a]) if (x.status === "rejected") issues.push(classify(x.reason));
      const issue = issues.length ? issues.reduce((worst, i) => (SEVERITY[i.kind] > SEVERITY[worst.kind] ? i : worst)) : null;

      // A failed refresh keeps the last good value, but "not found" means the data is really gone (for example the
      // tables were emptied for a new plant), so that value is cleared instead of being shown as current.
      const gone = (x: PromiseSettledResult<unknown>) => x.status === "rejected" && classify(x.reason).kind === "empty";
      setState((s) => ({
        reading: r.status === "fulfilled" ? r.value : gone(r) ? null : s.reading,
        history: h.status === "fulfilled" ? h.value : gone(h) ? null : s.history,
        analysis: a.status === "fulfilled" ? withLightCoverage(a.value) : gone(a) ? null : s.analysis,
        loading: false,
        issue,
        failed: { reading: r.status === "rejected", history: h.status === "rejected", analysis: a.status === "rejected" },
        lastUpdated: Date.now(),
        now: Date.now(),
      }));
    }

    load();
    const poll = setInterval(load, POLL_INTERVAL_MS);
    const tick = setInterval(() => setState((s) => ({ ...s, now: Date.now() })), 15_000);
    // Browsers freeze timers in background tabs/sleeping PCs: refresh right away when the screen comes back.
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      cancelled = true;
      controller.abort();
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [deviceId]);

  return state;
}
