import assert from "node:assert/strict";
import { liveStateOf, LIVE_WITHIN_MS } from "../liveState";
import { STALE_AFTER_MS } from "../safe";

const base = { loading: false, issue: null, hasReading: true, dataAgeMs: 5_000, updating: false } as const;
const k = (o: Partial<Parameters<typeof liveStateOf>[0]>) => liveStateOf({ ...base, ...o }).kind;

assert.equal(k({}), "live");
assert.equal(k({ updating: true }), "updating");
// no-signal now starts at 6 min, the same as the live limit, so there is no stale window
assert.equal(k({ dataAgeMs: LIVE_WITHIN_MS + 1 }), LIVE_WITHIN_MS < STALE_AFTER_MS ? "stale" : "nosignal");
assert.equal(k({ dataAgeMs: STALE_AFTER_MS + 1 }), "nosignal");
assert.equal(k({ hasReading: false, dataAgeMs: null }), "nosignal");
assert.equal(k({ issue: "offline" }), "offline");
assert.equal(k({ issue: "error", hasReading: false, dataAgeMs: null }), "offline");
assert.equal(k({ issue: "error" }), "live"); // a failed refresh keeps the last good reading, still judged by its age
assert.equal(k({ loading: true }), "connecting");
// stale or dead data must never animate as live, even if "updating" is still set
assert.equal(liveStateOf({ ...base, dataAgeMs: STALE_AFTER_MS + 1, updating: true }).animated, false);
assert.equal(liveStateOf({ ...base, dataAgeMs: LIVE_WITHIN_MS + 1, updating: true }).animated, false);
assert.match(liveStateOf({ ...base, dataAgeMs: 7 * 60_000 }).detail, /Last reading 7 min ago/);
console.log("liveState tests passed");
