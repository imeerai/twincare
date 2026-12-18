import assert from "node:assert/strict";
import { forecastMetric, forecastSentence, t95, HORIZON_H } from "../forecast";
import type { Reading } from "../types";

const H = 3_600_000;
const T0 = 1_000_000;
const mk = (i: number, soil: number, temp = 22, hum = 60, gapMs = 0): Reading =>
  ({ reading_no: i, soil_moisture: soil, temperature: temp, humidity: hum, light_status: 0, timestamp: T0 + i * 5 * 60_000 + gapMs } as Reading);

let pass = 0;
const t = (name: string, f: () => void) => { f(); pass++; console.log(`PASS  ${name}`); };
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

// 4 h of readings every 5 min, soil falling exactly 2 points per hour from 76
const line = Array.from({ length: 49 }, (_, i) => mk(i, 76 - (2 * i * 5) / 60));

t("FC-01 a perfect line is recovered: slope -2 per hour", () => {
  near(forecastMetric(line, "soil_moisture", [65, 80])!.perHour, -2);
});
t("FC-02 projection runs from the newest reading to the 3 h horizon in 15 min steps", () => {
  const f = forecastMetric(line, "soil_moisture", [65, 80])!;
  assert.equal(f.from, line[48].timestamp);
  assert.equal(f.to, f.from + HORIZON_H * H);
  assert.equal(f.xs.length, HORIZON_H * 4 + 1);
});
t("FC-03 value at the horizon is the newest value minus 3 h x 2 points", () => {
  near(forecastMetric(line, "soil_moisture", [65, 80])!.atHorizon, 68 - 6);
});
t("FC-04 exit time below the band: (68 - 65) / 2 = 1.5 h", () => {
  const f = forecastMetric(line, "soil_moisture", [65, 80])!;
  near(f.exitInH!, 1.5);
  assert.equal(f.exitSide, "below");
});
t("FC-05 no exit when the line stays inside the band for the whole horizon", () => {
  const f = forecastMetric(line, "soil_moisture", [50, 80])!;
  assert.equal(f.exitInH, null);
});
t("FC-06 no exit reported when the newest value is already outside the band", () => {
  const f = forecastMetric(line, "soil_moisture", [70, 80])!;
  assert.equal(f.exitInH, null);
});
t("FC-07 a perfect line has a zero-width 95 % range", () => {
  const f = forecastMetric(line, "soil_moisture", [65, 80])!;
  f.xs.forEach((_, i) => near(f.hi[i] - f.lo[i], 0, 1e-6));
});
t("FC-08 with noise the 95 % range is positive and widens further ahead", () => {
  const noisy = line.map((r, i) => ({ ...r, soil_moisture: r.soil_moisture + (i % 2 ? 1 : -1) }));
  const f = forecastMetric(noisy, "soil_moisture", [65, 80])!;
  const w0 = f.hi[0] - f.lo[0];
  const w1 = f.hi[f.hi.length - 1] - f.lo[f.lo.length - 1];
  assert.ok(w0 > 0 && w1 > w0, `${w0} ${w1}`);
});
t("FC-09 fewer than 12 readings give no forecast", () => {
  assert.equal(forecastMetric(line.slice(-11), "soil_moisture", [65, 80]), null);
});
t("FC-10 a silence of more than 30 min starts a new run, and too short a run gives no forecast", () => {
  const broken = [...line.slice(0, 40), ...line.slice(40).map((r) => ({ ...r, timestamp: r.timestamp + 40 * 60_000 }))];
  assert.equal(forecastMetric(broken, "soil_moisture", [65, 80]), null);
});
t("FC-11 soil value 0 (probe not reading) is left out of the fit", () => {
  const withZero = line.map((r, i) => (i === 20 ? { ...r, soil_moisture: 0 } : r));
  near(forecastMetric(withZero, "soil_moisture", [65, 80])!.perHour, -2);
});
t("FC-12 projections are clamped to the physical range 0-100 %", () => {
  const steep = Array.from({ length: 24 }, (_, i) => mk(i, 30 - i * 1.2));
  const f = forecastMetric(steep, "soil_moisture", [65, 80])!;
  assert.ok(Math.min(...f.lo, ...f.mid) >= 0);
});
t("FC-13 input order does not matter", () => {
  assert.deepEqual(forecastMetric([...line].reverse(), "soil_moisture", [65, 80]), forecastMetric(line, "soil_moisture", [65, 80]));
});
t("FC-14 Student t quantiles: df 10 -> 2.228, df 30 -> 2.042, large df -> 1.98", () => {
  near(t95(10), 2.228); near(t95(30), 2.042); near(t95(500), 1.98);
});
t("FC-15 sentence names the exit and the value at the horizon", () => {
  const f = forecastMetric(line, "soil_moisture", [65, 80])!;
  assert.equal(forecastSentence(f, "%", 0, [65, 80]), "Expected to go below the target in about 1 h 30 min; about 62% in 3 h");
});
t("FC-16 temperature forecast for a flat series is flat", () => {
  const f = forecastMetric(line, "temperature", [18, 26])!;
  near(f.perHour, 0); near(f.atHorizon, 22);
});
t("FC-17 the projection starts at the newest reading, so it agrees with the outlook sentence", () => {
  const noisy = line.map((r, i) => ({ ...r, soil_moisture: r.soil_moisture + (i % 2 ? 1 : -1) }));
  const f = forecastMetric(noisy, "soil_moisture", [65, 80])!;
  near(f.mid[0], noisy[noisy.length - 1].soil_moisture);
  near(f.exitInH!, (noisy[noisy.length - 1].soil_moisture - 65) / -f.perHour);
});
console.log(`\n${pass}/17 passed`);
