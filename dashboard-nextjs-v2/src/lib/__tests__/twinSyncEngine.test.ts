/**
 * Standalone assertion-based test for the Digital Twin Sync Engine
 * (roadmap Phase 3, step 4 test: "feed the engine two very different
 * consecutive readings and confirm the visual transition takes several
 * seconds/frames rather than updating instantly").
 *
 * No framework, no real timers - a fake clock is passed explicitly on
 * every call, matching the project's existing "native test harness"
 * convention from the Phase 1 firmware tests. Run with:
 *   npm run test:sync-engine
 */

import { EasingScalar, TwinSyncEngine, easeInOutCubic, lerp } from "../twinSyncEngine";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL: ${message}`);
  }
}

function approx(a: number, b: number, tol = 0.001) {
  return Math.abs(a - b) <= tol;
}

// --- lerp / easing primitives -----------------------------------------------
assert(lerp(0, 10, 0) === 0, "lerp at t=0 returns start");
assert(lerp(0, 10, 1) === 10, "lerp at t=1 returns end");
assert(lerp(0, 10, 0.5) === 5, "lerp at t=0.5 returns midpoint");
assert(easeInOutCubic(0) === 0, "easeInOutCubic(0) === 0");
assert(easeInOutCubic(1) === 1, "easeInOutCubic(1) === 1");
assert(easeInOutCubic(-1) === 0, "easeInOutCubic clamps below 0");
assert(easeInOutCubic(2) === 1, "easeInOutCubic clamps above 1");

// --- EasingScalar: single channel, duration-based ---------------------------
{
  const DURATION = 2500;
  let now = 0;
  const scalar = new EasingScalar(20, now, DURATION); // e.g. temperature starts at 20C

  assert(scalar.valueAt(now) === 20, "EasingScalar starts exactly at its initial value");

  // A very different consecutive reading arrives: 20C -> 35C.
  scalar.setTarget(35, now);

  assert(scalar.valueAt(now) === 20, "immediately after a new target, value has NOT jumped there yet");
  assert(!scalar.isSettled(now), "not settled at the instant the new target arrives");

  now += 1; // 1ms later
  assert(
    scalar.valueAt(now) !== 35 && scalar.valueAt(now) < 25,
    "1ms after a 20->35 jump, value is still close to the old reading, not the new one"
  );

  now += DURATION / 2 - 1; // halfway through the transition (1250ms in)
  const mid = scalar.valueAt(now);
  assert(mid > 20 && mid < 35, "at the midpoint, value is strictly between old and new readings");
  assert(!scalar.isSettled(now), "still not settled at the halfway point");

  now += DURATION / 2; // full duration elapsed (2500ms total)
  assert(approx(scalar.valueAt(now), 35), "once the full duration has elapsed, value reaches the new target");
  assert(scalar.isSettled(now), "settled once the duration has fully elapsed");

  now += 10_000; // long after
  assert(scalar.valueAt(now) === 35, "stays at the target indefinitely afterward (no overshoot/oscillation)");
}

// --- EasingScalar: two target changes in quick succession -------------------
{
  let now = 0;
  const scalar = new EasingScalar(0, now, 2000);
  scalar.setTarget(100, now);
  now += 500; // 25% through the first transition
  const midFirst = scalar.valueAt(now);
  assert(midFirst > 0 && midFirst < 100, "mid-transition value is between the two endpoints");

  // A second, very different reading arrives before the first transition finished.
  scalar.setTarget(-50, now);
  assert(
    approx(scalar.valueAt(now), midFirst),
    "retargeting mid-flight starts from the CURRENT eased value, not a snap back to the old target"
  );
  now += 2000;
  assert(approx(scalar.valueAt(now), -50), "eventually reaches the newest target");
}

// --- TwinSyncEngine: the exact roadmap scenario, multi-channel -------------
{
  const DURATION = 2500;
  let now = 0;
  const engine = new TwinSyncEngine<"temperature" | "humidity" | "soil_moisture">(DURATION);

  // First reading.
  engine.setTargets({ temperature: 22, humidity: 55, soil_moisture: 60 }, now);
  assert(
    engine.isSettled(now),
    "a channel seen for the first time is initialized at its target with nothing to ease (no animation on load)"
  );
  let v = engine.valuesAt(now);
  assert(v.temperature === 22 && v.humidity === 55 && v.soil_moisture === 60, "first reading applied instantly");

  // Two very different consecutive readings, as the roadmap test describes.
  now += 5000; // next poll, 5s later
  engine.setTargets({ temperature: 34, humidity: 20, soil_moisture: 15 }, now);

  v = engine.valuesAt(now);
  assert(
    v.temperature === 22 && v.humidity === 55 && v.soil_moisture === 60,
    "the instant a very different reading arrives, the displayed values have not snapped to it"
  );
  assert(!engine.isSettled(now), "engine is mid-transition right after a big jump in readings");

  now += 1000; // 1s into the 2.5s transition
  v = engine.valuesAt(now);
  assert(
    v.temperature > 22 && v.temperature < 34 &&
    v.humidity < 55 && v.humidity > 20 &&
    v.soil_moisture < 60 && v.soil_moisture > 15,
    "one second in, every channel is partway between the old and new reading - a gradual change, not a snap"
  );

  now += 1500; // total 2.5s since the new readings arrived
  v = engine.valuesAt(now);
  assert(
    approx(v.temperature, 34) && approx(v.humidity, 20) && approx(v.soil_moisture, 15),
    "after the full transition duration, the twin has fully caught up to the latest reading"
  );
  assert(engine.isSettled(now), "engine reports settled once every channel has caught up");
}

console.log(`\n${passed}/${passed + failed} assertions passed.`);
if (failed > 0) {
  process.exit(1);
}
