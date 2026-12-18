/**
 * Demo tab consistency test:  npm run test:demo
 * At every second of the scripted run, alerts, recommendations, bands and the twin's stress meshes must agree,
 * every stage must have exactly one sick episode that starts and ends healthy, and the expected stress per stage must appear.
 */
import { demoStateAtTime, DEMO_DURATION_S, DEMO_EPISODES } from "../mockDemoTimeline";

let failed = 0;
const rows: string[] = [];
function check(id: string, name: string, expected: string, actual: string) {
  const ok = expected === actual;
  if (!ok) failed++;
  rows.push(`| ${id} | ${name} | ${expected} | ${actual} | ${ok ? "PASS" : "FAIL"} |`);
}

// 1. Internal consistency at every 0.5 s
let inconsistent = 0;
for (let t = 0; t <= DEMO_DURATION_S; t += 0.5) {
  const s = demoStateAtTime(t);
  const a = s.analysis;
  const bad = Object.values(a.statuses).filter((v) => v !== "optimal").length;
  const harvest = a.recommendations.filter((r) => r.startsWith("Harvest")).length;
  if (a.stress_predictions.length !== bad) inconsistent++;
  if (a.recommendations.length - harvest !== a.stress_predictions.length) inconsistent++;
  if (s.isFault !== (a.stress_predictions.length > 0)) inconsistent++;
  // health recovers slowly (like the live engine), so the twin may still look sick for a while after the alerts clear;
  // it looks sick exactly when the (ready) health score is below 80
  if ((a.health_ready !== false && a.health_score < 80) !== (s.sickness > 0)) inconsistent++;
  if (a.health_score < 5 || a.health_score > 95) inconsistent++;
}
check("DEMO-01", "alerts = bad bands = recommendations = fault flag = sickness, every 0.5 s", "0 mismatches", `${inconsistent} mismatches`);

// 2. Each stage's worst moment shows the expected condition; start and end of the run are healthy
const expected: Record<string, string> = {
  Seedling: "Drought Stress",
  Vegetative: "High Humidity",
  Flowering: "Cold Stress",
  Fruiting: "Waterlogging",
  Ripening: "Heat Stress",
};
const worstAt: Record<string, number> = { Seedling: 30, Vegetative: 70, Flowering: 114, Fruiting: 158, Ripening: 202 };
for (const [stage, stress] of Object.entries(expected)) {
  const a = demoStateAtTime(worstAt[stage]).analysis;
  check(`DEMO-${stage}`, `${stage} worst moment`, `${stage} / ${stress}`, `${a.growth_stage} / ${a.stress_predictions.map((p) => p.stress_type).filter((x) => x === stress).join() || a.stress_predictions.map((p) => p.stress_type).join()}`);
}
const first = demoStateAtTime(0).analysis;
const last = demoStateAtTime(DEMO_DURATION_S).analysis;
check("DEMO-start", "t=0 healthy", "0 alerts", `${first.stress_predictions.length} alerts`);
check("DEMO-collect", "health not judged in the first seconds", "false", String(first.health_ready));
// slow recovery: 5 s after the seedling is watered (t=38) the alerts are gone but health is still recovering
const afterWater = demoStateAtTime(43).analysis;
check("DEMO-recover", "watered seedling: no alerts yet health still below its healthy level", "0 alerts / recovering", `${afterWater.stress_predictions.length} alerts / ${afterWater.health_score < 90 ? "recovering" : "already " + afterWater.health_score}`);
check("DEMO-end", "end healthy + harvest recommendation", "0 alerts / 1 rec", `${last.stress_predictions.length} alerts / ${last.recommendations.length} rec`);

// 3. Twin variant meshes only in their own stage
check("DEMO-mesh-fungal", "fungal mesh at Vegetative worst", "fungal", [...demoStateAtTime(70).activeStressKeys].join());
check("DEMO-mesh-heat", "heat mesh at Ripening worst", "heat", [...demoStateAtTime(202).activeStressKeys].join());
check("DEMO-mesh-none", "no mesh for Flowering cold (tint only)", "", [...demoStateAtTime(114).activeStressKeys].join());

// 4. Healthy gaps between episodes
for (const e of DEMO_EPISODES.slice(1)) {
  const before = demoStateAtTime(e.t - 10).analysis;
  check(`DEMO-gap-${e.stage}`, `healthy 10 s before the ${e.stage} episode`, "0 alerts", `${before.stress_predictions.length} alerts`);
}

console.log("| ID | Case | Expected | Actual | Result |\n|---|---|---|---|---|");
console.log(rows.join("\n"));
console.log(`\n${rows.length - failed}/${rows.length} passed`);
process.exit(failed ? 1 : 0);
