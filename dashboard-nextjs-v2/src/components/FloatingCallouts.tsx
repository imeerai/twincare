"use client";

import { useEffect, useRef, type MutableRefObject, type ReactNode } from "react";
import type { TwinAnchors } from "./PlantViewer3D";
import { Thermometer, Droplet, Sprout, Sun } from "lucide-react";
import type { AnalysisResult, Reading, ReadingHistoryResponse } from "@/lib/types";
import type { LiveState } from "@/lib/liveState";
import { fmt, isNum } from "@/lib/safe";
import { STAGE_RULES } from "@/lib/referenceRules";
import { recentRun } from "@/lib/history";
import { sensorStatus, Sparkline, StatusChip, type SensorStatus } from "./ui";
import styles from "./dashboard.module.css";

export interface SensorView {
  key: "temperature" | "humidity" | "soil_moisture" | "light";
  label: string;
  value: string;
  unit: string;
  status: SensorStatus;
  icon: ReactNode;
  spark: number[];
}

type Eased = { temperature?: number; humidity?: number; soilMoisture?: number };

/** The four real sensors with their value, unit, status word and a tiny trend from stored readings. */
export function buildSensors(opts: {
  reading: Reading | null;
  analysis: AnalysisResult | null;
  history: ReadingHistoryResponse | null;
  live: LiveState;
  eased: Eased;
  size?: number;
}): SensorView[] {
  const { reading, analysis, history, live, eased } = opts;
  const size = opts.size ?? 16;
  const offline = live.kind === "offline" || live.kind === "nosignal";
  const rules = analysis ? STAGE_RULES[analysis.growth_stage] : undefined;
  const run = recentRun([...(history?.items ?? [])].reverse());
  const st = analysis?.statuses;
  const temp = eased.temperature ?? reading?.temperature;
  const hum = eased.humidity ?? reading?.humidity;
  const soil = eased.soilMoisture ?? reading?.soil_moisture;
  const noData = !reading;
  const mk = (
    key: SensorView["key"], label: string, icon: ReactNode, value: number | undefined, digits: number, unit: string,
    band: string | undefined, range: [number, number] | null | undefined, spark: number[], valueForBand = value
  ): SensorView => ({
    key, label, icon, unit: isNum(value) ? unit : "", spark,
    value: fmt(value, digits),
    status: noData ? "offline" : sensorStatus({ band, offline, value: valueForBand, range }),
  });
  const light: SensorView = {
    key: "light", label: "Light", icon: <Sun size={size} strokeWidth={2} />, unit: "", spark: [],
    value: reading ? (reading.light_status === 1 ? "Bright" : "Dim") : "—",
    status: noData ? "offline" : sensorStatus({ band: st?.light, offline, value: analysis?.light_bright_hours_24h ?? undefined, range: rules?.light?.optimal }),
  };
  return [
    mk("temperature", "Temperature", <Thermometer size={size} strokeWidth={2} />, temp, 1, "°C", st?.temperature, rules?.temperature?.optimal, run.map((r) => r.temperature)),
    mk("humidity", "Humidity", <Droplet size={size} strokeWidth={2} />, hum, 0, "%", st?.humidity, rules?.humidity?.optimal, run.map((r) => r.humidity)),
    mk("soil_moisture", "Soil moisture", <Sprout size={size} strokeWidth={2} />, soil, 0, "%", st?.soil_moisture, rules?.soil_moisture?.optimal, run.map((r) => r.soil_moisture)),
    light,
  ];
}

// Where each callout sits (percent of the twin stage), where its line leaves the card and which point on the plant it lands on.
// Light (the plant's top) has the upper right card and humidity (mid foliage) the lower one, so the lines never cross.
const LAYOUT: Record<SensorView["key"], { card: React.CSSProperties; from: [number, number]; to: [number, number] }> = {
  temperature: { card: { top: "9%", left: "1.5%" }, from: [24, 17], to: [43, 31] },
  soil_moisture: { card: { top: "55%", left: "1.5%" }, from: [24, 63], to: [45, 72] },
  light: { card: { top: "24%", right: "1.5%" }, from: [76, 32], to: [57, 41] },
  humidity: { card: { top: "56%", right: "1.5%" }, from: [76, 64], to: [58, 54] },
};

const LAYOUT_DESK: typeof LAYOUT = {
  temperature: { card: { top: "4%", left: "2%" }, from: [30, 11], to: [43, 30] },
  soil_moisture: { card: { top: "34%", left: "2%" }, from: [30, 41], to: [46, 59] },
  light: { card: { top: "12%", right: "2%" }, from: [70, 19], to: [58, 36] },
  humidity: { card: { top: "39%", right: "2%" }, from: [70, 46], to: [57, 50] },
};

const LAYOUT_PHONE: typeof LAYOUT = {
  temperature: { card: { top: "1%", left: "0" }, from: [33, 9], to: [41, 27] },
  soil_moisture: { card: { top: "37%", left: "0" }, from: [33, 45], to: [43, 54] },
  light: { card: { top: "1%", right: "0" }, from: [67, 9], to: [61, 28] },
  humidity: { card: { top: "41%", right: "0" }, from: [67, 49], to: [60, 49] },
};

const pathOf = ([x1, y1]: [number, number], [x2, y2]: [number, number]) => `M${x1} ${y1} H${(x1 + x2) / 2} L${x2} ${y2}`;

/**
 * Desktop: sensor callouts with thin connection lines and glowing nodes on the plant. Lines react to the live state.
 * With `anchors`, each node follows a real point on the 3D plant (it moves as the plant grows or is orbited);
 * without it the nodes sit at fixed spots.
 */
export default function TwinCallouts({ sensors, live, flash, desk = false, phone = false, anchors }: { sensors: SensorView[]; live: LiveState; flash: boolean; desk?: boolean; phone?: boolean; anchors?: MutableRefObject<TwinAnchors | null> }) {
  const LAYOUT_ = phone ? LAYOUT_PHONE : desk ? LAYOUT_DESK : LAYOUT;
  const dead = live.kind === "offline" || live.kind === "nosignal";
  const stale = live.kind === "stale";
  const layerRef = useRef<HTMLDivElement>(null);
  const els = useRef<Partial<Record<SensorView["key"], { paths: SVGPathElement[]; node: HTMLSpanElement | null; card: HTMLDivElement | null }>>>({});
  const reg = (key: SensorView["key"]) => (els.current[key] ??= { paths: [], node: null, card: null });

  useEffect(() => {
    if (!anchors) return;
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const a = anchors.current;
      const layer = layerRef.current;
      if (!a?.canvas || !layer) return;
      const c = a.canvas.getBoundingClientRect();
      const l = layer.getBoundingClientRect();
      if (!c.width || !l.width) return;
      for (const key of Object.keys(LAYOUT_) as SensorView["key"][]) {
        const pt = a.pts[key];
        const e = els.current[key];
        if (!pt || !e) continue;
        const x = Math.min(100, Math.max(0, ((c.left + pt[0] * c.width - l.left) / l.width) * 100));
        const y = Math.min(100, Math.max(0, ((c.top + pt[1] * c.height - l.top) / l.height) * 100));
        // The line leaves from the middle of the card's inner edge, measured live, so it stays attached on any screen size.
        let from = LAYOUT_[key].from;
        const card = e.card?.getBoundingClientRect();
        if (card && card.width) {
          const edge = "left" in LAYOUT_[key].card ? card.right : card.left;
          from = [((edge - l.left) / l.width) * 100, ((card.top + card.height / 2 - l.top) / l.height) * 100];
        }
        const d = pathOf(from, [x, y]);
        for (const p of e.paths) if (p.isConnected) p.setAttribute("d", d);
        if (e.node) { e.node.style.left = `${x}%`; e.node.style.top = `${y}%`; }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anchors, LAYOUT_]);

  return (
    <div ref={layerRef} className={styles.calloutLayer}>
      <svg className={styles.lineSvg} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {sensors.map((s) => {
          const l = LAYOUT_[s.key];
          const d = pathOf(l.from, l.to);
          const tone = dead || stale ? styles.lineDead : s.status === "warning" || s.status === "critical" ? styles.lineWarn : styles.lineOk;
          const e = reg(s.key);
          e.paths = [];
          const keep = (el: SVGPathElement | null) => { if (el && !e.paths.includes(el)) e.paths.push(el); };
          return (
            <g key={s.key}>
              <path ref={keep} d={d} className={`${styles.line} ${tone}`} pathLength={100} vectorEffect="non-scaling-stroke" />
              {flash && !dead && <path ref={keep} d={d} className={styles.linePulse} pathLength={100} vectorEffect="non-scaling-stroke" />}
            </g>
          );
        })}
      </svg>
      {sensors.map((s) => {
        const l = LAYOUT_[s.key];
        const tone = dead || stale ? styles.nodeDead : s.status === "warning" || s.status === "critical" ? styles.nodeWarn : "";
        return (
          <span ref={(el) => { reg(s.key).node = el; }} key={s.key} className={`${styles.node} ${tone} ${flash ? styles.nodeFlash : ""}`} style={{ left: `${l.to[0]}%`, top: `${l.to[1]}%` }} aria-hidden="true" />
        );
      })}
      {sensors.map((s) => (
        <SensorCard key={s.key} s={s} flash={flash} className={styles.callout} style={LAYOUT_[s.key].card} cardRef={(el) => { reg(s.key).card = el; }} />
      ))}
    </div>
  );
}

export function SensorCard({ s, flash, className = "", style, cardRef }: { s: SensorView; flash: boolean; className?: string; style?: React.CSSProperties; cardRef?: (el: HTMLDivElement | null) => void }) {
  return (
    <div ref={cardRef} className={`${styles.sensor} ${styles[`sensor_${s.status}`]} ${flash && s.status !== "offline" ? styles.sensorFlash : ""} ${className}`} style={style}>
      <span className={styles.sensorIcon}>{s.icon}</span>
      <span className={styles.sensorBody}>
        <span className={styles.sensorLabel}>{s.label}</span>
        <span className={styles.sensorValue}>{s.value}{s.unit && <small>{s.unit}</small>}</span>
        <StatusChip status={s.status} />
      </span>
      {s.spark.length > 1 && <Sparkline values={s.spark} className={styles.sensorSpark} />}
    </div>
  );
}

/** Phone and small tablets: the same sensors as a 2x2 grid right under the twin. */
export function SensorGrid({ sensors, flash }: { sensors: SensorView[]; flash: boolean }) {
  return (
    <div className={styles.sensorGrid} role="list" aria-label="Sensors">
      {sensors.map((s) => (
        <div role="listitem" key={s.key} className={styles.sensorGridItem}><SensorCard s={s} flash={flash} /></div>
      ))}
    </div>
  );
}
