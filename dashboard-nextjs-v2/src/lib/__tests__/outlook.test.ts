/** npm run test:outlook - assert-based checks of the Growth Analysis outlook rules. */
import { computeOutlook, nextStageLine, hoursLabel, harvestOutlook, sicknessFor, stageByAge, stageMismatch, etaLabel, etaAge, setGrowthPace, daysUntil } from "../outlook";

let failed = 0;
const eq = (id: string, got: unknown, want: unknown) => {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
};
const has = (id: string, s: string, part: string) => eq(id, s.includes(part), true);

const veg = { stage: "Vegetative", ageDays: 28, ageIsEstimate: true }; // soil target 50-70
eq("OUT-01 below target is bad", computeOutlook({ ...veg, soilNow: 40, slopePerHour: 0 }).tone, "bad");
has("OUT-02 names stress + action", computeOutlook({ ...veg, soilNow: 40 }).detail, "Drought Stress");
eq("OUT-03 above target is bad", computeOutlook({ ...veg, soilNow: 75 }).tone, "bad");
const dry = computeOutlook({ ...veg, soilNow: 60, slopePerHour: -2 }); // (60-50)/2 = 5 h
eq("OUT-04 drying in range -> watch", dry.tone, "watch");
has("OUT-05 hours-to-limit = 5 h", dry.headline, "about 5 h");
eq("OUT-06 slow drying beyond 24 h -> good", computeOutlook({ ...veg, soilNow: 69, slopePerHour: -0.2 }).tone, "good");
has("OUT-07 rising reports upper limit", computeOutlook({ ...veg, soilNow: 60, slopePerHour: 1 }).headline, "upper limit");
has("OUT-08 steady", computeOutlook({ ...veg, soilNow: 60, slopePerHour: 0 }).headline, "steady");
const stale = computeOutlook({ ...veg, soilNow: 40, slopePerHour: -3, stale: true, dataAgeMs: 19 * 86_400_000 });
eq("OUT-09 stale never forecasts", stale.tone, "stale");
has("OUT-10 stale says how old", stale.headline, "19 days");
eq("OUT-11 no soil value -> none", computeOutlook({ ...veg, soilNow: null }).tone, "none");
eq("OUT-12 unknown stage -> none", computeOutlook({ stage: "Mystery", soilNow: 60 }).tone, "none");
has("OUT-13 next stage in 7 days", nextStageLine("Vegetative", 28, true)!, "Flowering in 7-21 days");
has("OUT-14 inside the typical window -> any day now", nextStageLine("Vegetative", 40)!, "any day now (within 9 days)");
has("OUT-14b past the window -> expected by now", nextStageLine("Vegetative", 60)!, "expected by now");
has("OUT-15 final stage", nextStageLine("Ripening", 60)!, "Final stage");
eq("OUT-16 no age -> null", nextStageLine("Vegetative", null), null);
eq("OUT-17 hoursLabel days", hoursLabel(72), "about 3 days");
// soil sensor sanity + twin tint
eq("OUT-23 soil exactly 0% -> check the probe", computeOutlook({ ...veg, soilNow: 0, slopePerHour: 0 }).headline, "Soil sensor reads 0%: check the probe");
eq("OUT-24 a stale 0% still says stale (no sensor claim from old data)", computeOutlook({ ...veg, soilNow: 0, stale: true, dataAgeMs: 3_600_000 }).tone, "stale");
eq("OUT-25 harvest at day 38 = 18-32 days", harvestOutlook("Vegetative", 38).value, "18-32 days");
eq("OUT-26 harvest inside the window", harvestOutlook("Fruiting", 60).value, "up to 10 days");
eq("OUT-27 health 80+ never tints the plant", JSON.stringify([sicknessFor(95), sicknessFor(80)]), "[0,0]");
eq("OUT-28 tint grows as health falls, full at 30 or less", JSON.stringify([sicknessFor(55), sicknessFor(30), sicknessFor(5)]), "[0.5,1,1]");
eq("OUT-29 unknown score -> no tint", sicknessFor(undefined), 0);
// harvestOutlook
for (const [id, got, want] of [
  ["OUT-18 harvest: vegetative day 30", harvestOutlook("Vegetative", 30).value, "26-40 days"],
  ["OUT-19 harvest: ripening = ready", harvestOutlook("Ripening", 60).value, "Ready to pick"],
  ["OUT-20 harvest: overdue = expected by now", harvestOutlook("Fruiting", 70).value, "Expected by now"],
  ["OUT-21 harvest: unknown stage", harvestOutlook("Nonsense", 5).value, "—"],
  ["OUT-22 harvest: no age", harvestOutlook("Vegetative", null).value, "—"],
] as const) {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
}
// Planting date (browser) vs the cloud engine's stage
for (const [id, got, want] of [
  ["OUT-30 stage by age 74", stageByAge(74), "Ripening"],
  ["OUT-31 stage by age 30", stageByAge(30), "Vegetative"],
  ["OUT-32 mismatch when the date says Ripening", !!stageMismatch("Vegetative", 74), true],
  ["OUT-33 no mismatch when they agree", stageMismatch("Vegetative", 30), null],
  ["OUT-34 no mismatch without a date", stageMismatch("Vegetative", null), null],
  ["OUT-35 a passed window never says 0 days", etaLabel({ lo: 0, hi: 0 }, "In "), "Expected by now"],
  ["OUT-36 ETAs follow the engine stage when the date disagrees", etaAge("Vegetative", 74), 28],
  ["OUT-37 ETAs use the real age when they agree", etaAge("Vegetative", 30), 30],
] as const) {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
}
process.exit(failed ? 1 : 0);

// --- development pace: stage ETAs stretch while the plant is stressed
{
  setGrowthPace(1, 0);
  const normal = daysUntil("Seedling", 0).lo;
  setGrowthPace(0.5, 2);
  const slow = daysUntil("Seedling", 0).lo;
  setGrowthPace(1, 0);
  if (!(slow === normal * 2)) throw new Error(`pace 0.5 should double the ETA: ${normal} -> ${slow}`);
  console.log("ok - half pace doubles the time to the next stage");
}
