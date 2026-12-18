import assert from "node:assert/strict";
import { metricTrends, streakHours } from "../trend";
import type { Reading } from "../types";

const H = 3_600_000;
const mk = (i: number, soil: number, temp = 22, hum = 50): Reading =>
  ({ reading_no: i, soil_moisture: soil, temperature: temp, humidity: hum, timestamp: 1_000_000 + i * 5 * 60_000 } as Reading);

let pass = 0;
const t = (name: string, f: () => void) => { f(); pass++; console.log(`PASS ${name}`); };

// 8 h of readings every 5 min; soil falls 40 -> 28, temperature flat, humidity rises 40 -> 52
const rows = Array.from({ length: 97 }, (_, i) => mk(i, 40 - (12 * i) / 96, 22, 40 + (12 * i) / 96));

t("falling soil is reported as down with a slope near -1.5 %/h", () => {
  const s = metricTrends(rows)!.find((m) => m.key === "soil_moisture")!;
  assert.equal(s.dir, "down");
  assert.ok(Math.abs(s.perHour + 1.5) < 0.05, String(s.perHour));
});
t("flat temperature is steady, rising humidity is up", () => {
  const m = metricTrends(rows)!;
  assert.equal(m.find((x) => x.key === "temperature")!.dir, "flat");
  assert.equal(m.find((x) => x.key === "humidity")!.dir, "up");
});
t("soil has been dropping for 6+ hours (early issue)", () => {
  assert.ok(metricTrends(rows)!.find((m) => m.key === "soil_moisture")!.streakH >= 6);
});
t("input order does not matter", () => {
  assert.deepEqual(metricTrends([...rows].reverse()), metricTrends(rows));
});
t("fewer than 4 readings gives no trend", () => assert.equal(metricTrends(rows.slice(0, 3)), null));
t("readings older than 8 h before the newest are ignored", () => {
  const old = [mk(0, 90), ...rows.map((r) => ({ ...r, timestamp: r.timestamp + 20 * H }))];
  assert.equal(metricTrends(old)!.find((m) => m.key === "soil_moisture")!.dir, "down");
});
t("a silent hour ends the streak instead of being guessed across", () => {
  const ts = [0, 0.2, 2.5, 2.7].map((h) => h * H);
  assert.equal(streakHours(ts, [50, 49, 40, 39], -1), 0);
});
t("empty input is safe", () => assert.equal(metricTrends([]), null));

import { earlyWarnings, trendSentence } from "../trend";
{
  const tr = metricTrends(rows)!;
  t("sentence names direction, streak and rate", () => assert.match(trendSentence(tr[0]), /falling for \d+ h in a row \(-1\.\d %\/h\)/));
  t("early warning only for metrics still in band", () => {
    assert.equal(earlyWarnings(tr, { soil_moisture: "optimal", temperature: "optimal", humidity: "above" }).length, 1);
    assert.equal(earlyWarnings(tr, { soil_moisture: "below", temperature: "optimal", humidity: "above" }).length, 0);
    assert.deepEqual(earlyWarnings(null, {}), []);
  });
}
console.log(`${pass}/${pass} passed`);
