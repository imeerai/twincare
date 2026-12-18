/** npm run test:history - checks of the History tab helpers (gaps, time in band, light timeline). */
import { brightHours, CADENCE_MS, findGaps, gapify, lightSegments, recentRun, shareInBand, spanLabel } from "../history";

let failed = 0;
const eq = (id: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
};

const M = 60_000;
const t0 = 1_000_000_000_000;
const steady = [0, 5, 10, 15].map((m) => t0 + m * M);
eq("HIS-01 steady readings have no gaps", findGaps(steady), { count: 0, missing: 0, totalMs: 0 });
const hole = [t0, t0 + 5 * M, t0 + 35 * M]; // 30 min silence = 5 missing readings
eq("HIS-02 30 min silence = 1 gap, 5 missing", findGaps(hole), { count: 1, missing: 5, totalMs: 30 * M });
const g = gapify(hole, [1, 2, 3]);
eq("HIS-03 gapify breaks the line with a null", g.vs, [1, 2, null, 3]);
eq("HIS-04 gapify keeps real points untouched", g.xs.filter((_, i) => g.vs[i] !== null), hole);
eq("HIS-05 no gap -> nothing inserted", gapify(steady, [1, 2, 3, 4]).vs, [1, 2, 3, 4]);
eq("HIS-06 share in band 3 of 4", shareInBand([50, 60, 70, 80], [50, 70]), 75);
eq("HIS-07 share ignores nulls", shareInBand([null, 60, null, 80], [50, 70]), 50);
eq("HIS-08 no band -> null", shareInBand([1, 2], null), null);
eq("HIS-09 all null -> null", shareInBand([null], [0, 1]), null);
const segs = lightSegments([
  { timestamp: t0, light_status: 1 },
  { timestamp: t0 + 5 * M, light_status: 0 },
  { timestamp: t0 + 10 * M, light_status: 1 },
]);
eq("HIS-10 bright minutes = 5 + last 5", brightHours(segs) * 60, 10);
eq("HIS-11 segment never longer than a gap threshold", lightSegments([{ timestamp: t0, light_status: 1 }, { timestamp: t0 + 600 * M, light_status: 1 }])[0].end - t0, 7.5 * M);
eq("HIS-12 cadence is 5 min", CADENCE_MS, 5 * M);
eq("HIS-13 spanLabel", [spanLabel(45 * M), spanLabel(210 * M), spanLabel(26 * 60 * M), spanLabel(3 * 24 * 60 * M)], ["45 min", "3 h 30 min", "26 h", "3 days"]);
const R = (...mins: number[]) => mins.map((m) => ({ timestamp: t0 + m * M }));
eq("HIS-14 recentRun drops readings from before a long silence", recentRun(R(-30000, -29995, 0, 5, 10)).length, 3);
eq("HIS-15 recentRun keeps a run with only small gaps", recentRun(R(0, 5, 10, 15)).length, 4);
eq("HIS-16 recentRun never reaches back more than 8 h", recentRun(R(...Array.from({ length: 150 }, (_, i) => i * 5))).length, 97);
eq("HIS-17 recentRun on empty / single", [recentRun([]).length, recentRun(R(0)).length], [0, 1]);
process.exit(failed ? 1 : 0);
