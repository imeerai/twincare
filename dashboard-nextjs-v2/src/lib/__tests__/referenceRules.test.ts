/**
 * Recommendation / threshold tests against the project's own reference table
 * (TwinCare_Tomato_Reference_Dataset_v2.csv, mirrored in ../referenceRules.ts).
 *
 *   npm run test:rules            (prints a PASS/FAIL table; exit code 1 on any FAIL)
 *
 * Plant stage for the matrix is Vegetative (what the live API reports today).
 * Optimal band there: temperature 20-27 C, humidity 55-75 %, soil moisture 50-70 %, light 14-16 h bright / 24 h.
 */
import { bandOf, evaluateReference, type ReferenceInput } from "../referenceRules";

let failed = 0;
const rows: string[] = [];
function check(id: string, name: string, input: string, expected: string, actual: string) {
  const ok = expected === actual;
  if (!ok) failed++;
  rows.push(`| ${id} | ${name} | ${input} | ${expected} | ${actual} | ${ok ? "PASS" : "FAIL"} |`);
}

const base: ReferenceInput = { temperature: 24, humidity: 65, soil_moisture: 60, light_bright_hours: 15 };
const run = (patch: ReferenceInput, stage = "Vegetative") => evaluateReference(stage, { ...base, ...patch });
const recs = (e: ReturnType<typeof run>) => (e.recommendations.length ? e.recommendations.join(" | ") : "none");
const inp = (p: ReferenceInput) => JSON.stringify({ ...base, ...p });

// --- Matrix (REC-A ... REC-K)
check("REC-A", "Optimal conditions", inp({}), "none", recs(run({})));
check("REC-B", "Low soil moisture", inp({ soil_moisture: 45 }), "[soil_moisture] Water", recs(run({ soil_moisture: 45 })));
check("REC-C", "Very low soil moisture (same band, no higher tier in the table)", inp({ soil_moisture: 10 }), "[soil_moisture] Water", recs(run({ soil_moisture: 10 })));
check("REC-D", "Excessive soil moisture", inp({ soil_moisture: 85 }), "[soil_moisture] Improve drainage, reduce watering", recs(run({ soil_moisture: 85 })));
check("REC-E", "High temperature", inp({ temperature: 34 }), "[temperature] Shade, increase airflow", recs(run({ temperature: 34 })));
check("REC-F", "Low temperature", inp({ temperature: 10 }), "[temperature] Warmth", recs(run({ temperature: 10 })));
check("REC-G", "Low humidity", inp({ humidity: 35 }), "[humidity] Increase watering frequency / humidity", recs(run({ humidity: 35 })));
check("REC-H", "High humidity", inp({ humidity: 85 }), "[humidity] Improve airflow", recs(run({ humidity: 85 })));
check("REC-I", "Dark / low light", inp({ light_bright_hours: 3 }), "[light] Add supplemental light", recs(run({ light_bright_hours: 3 })));
check("REC-J", "Bright / optimal light", inp({ light_bright_hours: 15 }), "none", recs(run({ light_bright_hours: 15 })));
check(
  "REC-K",
  "Multiple problems (order = temperature, humidity, soil, light)",
  inp({ temperature: 34, soil_moisture: 45, light_bright_hours: 3 }),
  "[temperature] Shade, increase airflow | [soil_moisture] Water | [light] Add supplemental light",
  recs(run({ temperature: 34, soil_moisture: 45, light_bright_hours: 3 })),
);
// The real API produced exactly this for the real Vegetative plant (testing/fixtures/real-api-sample.json).
check(
  "REC-L",
  "Replays the real captured reading (hum 41.6, soil 40, 3.08 bright h)",
  "temp 22, hum 41.6, soil 40, light 3.08 h",
  "[humidity] Increase watering frequency / humidity | [soil_moisture] Water | [light] Add supplemental light",
  recs(evaluateReference("Vegetative", { temperature: 22, humidity: 41.6, soil_moisture: 40, light_bright_hours: 3.08 })),
);

// --- Boundaries: soil moisture, Vegetative optimal 50-70 (inclusive)
const soil = (v: number | null | undefined) => bandOf(v, [50, 70]);
check("BND-01", "Soil 49.9 (just below lower edge)", "49.9", "below", soil(49.9));
check("BND-02", "Soil 50 (exactly lower edge)", "50", "optimal", soil(50));
check("BND-03", "Soil 50.1 (just above lower edge)", "50.1", "optimal", soil(50.1));
check("BND-04", "Soil 69.9", "69.9", "optimal", soil(69.9));
check("BND-05", "Soil 70 (exactly upper edge)", "70", "optimal", soil(70));
check("BND-06", "Soil 70.1 (just above upper edge)", "70.1", "above", soil(70.1));
check("BND-07", "Soil 0", "0", "below", soil(0));
check("BND-08", "Soil 100 (max possible)", "100", "above", soil(100));
check("BND-09", "Soil null", "null", "unknown", soil(null));
check("BND-10", "Soil undefined", "undefined", "unknown", soil(undefined));
check("BND-11", "Soil NaN", "NaN", "unknown", soil(NaN));
check("BND-12", "Soil Infinity", "Infinity", "unknown", soil(Infinity));
check("BND-13", "Soil as string '60' (invalid type)", "'60'", "unknown", soil("60" as unknown as number));
check("BND-14", "Temperature -40 (extreme low)", "-40", "below", bandOf(-40, [20, 27]));
check("BND-15", "Temperature 85 (extreme high)", "85", "above", bandOf(85, [20, 27]));

// --- Missing sensor never becomes a recommendation or a fake "optimal"
const missing = evaluateReference("Vegetative", { temperature: 24, humidity: null, soil_moisture: undefined, light_bright_hours: 15 });
check("MISS-01", "Missing humidity + soil: statuses", "humidity null, soil undefined", "unknown,unknown", `${missing.statuses.humidity},${missing.statuses.soil_moisture}`);
check("MISS-02", "Missing sensors raise no recommendation", "same", "none", recs(missing));

// --- Stage awareness: same reading, different stage, different verdict
check("STG-01", "Soil 60 in Vegetative (50-70)", "60", "optimal", evaluateReference("Vegetative", { ...base, soil_moisture: 60 }).statuses.soil_moisture);
check("STG-02", "Soil 60 in Flowering (65-80)", "60", "below", evaluateReference("Flowering", { ...base, soil_moisture: 60 }).statuses.soil_moisture);
check("STG-03", "Light is not applicable in Germination", "3 h", "optimal", evaluateReference("Germination", { ...base, light_bright_hours: 3 }).statuses.light);

console.log("| ID | Case | Input | Expected | Actual | Result |\n|---|---|---|---|---|---|");
console.log(rows.join("\n"));
console.log(`\n${rows.length - failed}/${rows.length} passed`);
process.exit(failed ? 1 : 0);
