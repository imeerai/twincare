"use client";

import { useEffect, useRef } from "react";
import {
  Chart,
  CategoryScale,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";

Chart.register(CategoryScale, LinearScale, LineController, LineElement, PointElement, Filler, Tooltip);

export interface ChartLineSeries {
  label: string;
  color: string;
  values: (number | null)[];
  stepped?: boolean;
  dashed?: boolean;
  fill?: boolean;
  /** false hides the point markers (thin guide lines such as a forecast range). */
  points?: boolean;
}

/** Simple centered-ish moving average, same length as input (edge windows shrink). */
export function movingAverage(values: (number | null)[], window = 4): (number | null)[] {
  return values.map((v, i) => {
    if (v === null) return null; // a missing reading stays a gap
    const start = Math.max(0, i - window + 1);
    const slice = values.slice(start, i + 1).filter((x): x is number => x !== null);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  });
}

/** "14:05" for spans under 36 h, "12 Oct 14:05" for longer ones. */
export function formatAxisTime(ms: number, spanMs: number): string {
  const d = new Date(ms);
  const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return spanMs > 36 * 3_600_000 ? `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${t}` : t;
}

export default function ChartLine({
  labels,
  series,
  compact,
  ariaLabel,
  xValues,
  band,
  bandColor = "rgba(16, 185, 129, 0.2)",
  bandLabel,
  yMin,
  yMax,
}: {
  labels: string[];
  series: ChartLineSeries[];
  /** Compact mode hides axis ticks - used for small inline trend rows. */
  compact?: boolean;
  ariaLabel?: string;
  /** Epoch ms per point. When given, points sit at their real time (gaps stay gaps) and `labels` is ignored. */
  xValues?: number[];
  /** Shaded target range [low, high] in y units (the stage's optimal band). */
  band?: [number, number] | null;
  bandColor?: string;
  /** Text drawn inside the band, e.g. "Optimal 22–26°C". */
  bandLabel?: string;
  yMin?: number;
  yMax?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const bandRef = useRef<{ band: [number, number] | null; color: string; label: string }>({ band: null, color: bandColor, label: "" });
  bandRef.current = { band: band ?? null, color: bandColor, label: bandLabel ?? (band ? `Optimal ${band[0]}\u2013${band[1]}` : "") };

  useEffect(() => {
    if (!canvasRef.current) return;

    const datasets = series.map((s) => ({
      label: s.label,
      data: xValues ? s.values.map((v, i) => ({ x: xValues[i], y: v })) : s.values,
      borderColor: s.color,
      backgroundColor: `${s.color}33`,
      borderDash: s.dashed ? [4, 4] : undefined,
      borderWidth: s.points === false ? 1 : 2,
      tension: s.stepped ? 0 : 0.3,
      stepped: s.stepped ? ("before" as const) : false,
      pointRadius: compact || labels.length > 60 || s.points === false ? 0 : 2,
      pointHoverRadius: 4,
      spanGaps: false,
      fill: s.fill ?? !s.dashed,
    }));

    const span = xValues && xValues.length > 1 ? xValues[xValues.length - 1] - xValues[0] : 0;
    const yOpts = { min: yMin, max: yMax };

    if (!chartRef.current) {
      chartRef.current = new Chart(canvasRef.current, {
        type: "line",
        data: { labels, datasets },
        plugins: [
          {
            id: "targetBand",
            beforeDatasetsDraw(chart) {
              const b = bandRef.current.band;
              if (!b) return;
              const { ctx, chartArea: a, scales } = chart;
              const y1 = scales.y.getPixelForValue(Math.min(b[1], scales.y.max));
              const y2 = scales.y.getPixelForValue(Math.max(b[0], scales.y.min));
              if (y2 <= y1) return;
              ctx.save();
              ctx.fillStyle = bandRef.current.color;
              ctx.fillRect(a.left, y1, a.right - a.left, y2 - y1);
              // dashed green edges so the target range reads at a glance
              ctx.strokeStyle = "rgba(5, 150, 105, 0.85)";
              ctx.lineWidth = 1.25;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              if (b[1] <= scales.y.max) { ctx.moveTo(a.left, y1); ctx.lineTo(a.right, y1); }
              if (b[0] >= scales.y.min) { ctx.moveTo(a.left, y2); ctx.lineTo(a.right, y2); }
              ctx.stroke();
              ctx.setLineDash([]);
              if (bandRef.current.label && a.right - a.left > 120) {
                ctx.font = "600 10.5px system-ui, sans-serif";
                ctx.textAlign = "right";
                ctx.fillStyle = "#047857";
                const inside = y2 - y1 > 18;
                ctx.textBaseline = inside ? "top" : "bottom";
                ctx.fillText(bandRef.current.label, a.right - 6, inside ? y1 + 4 : y1 - 3);
              }
              ctx.restore();
            },
          },
        ],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: xValues ? { mode: "nearest", axis: "x", intersect: false } : { mode: "index", intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: xValues
              ? {
                  callbacks: {
                    title: (items) => (items[0] ? new Date((items[0].raw as { x: number }).x).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""),
                  },
                }
              : {},
          },
          scales: {
            x: {
              ...(xValues ? { type: "linear" as const, min: xValues[0], max: xValues[xValues.length - 1], offset: false } : {}),
              display: !compact,
              ticks: {
                color: "#64748b", font: { size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 6,
                ...(xValues ? { callback: (v: string | number) => formatAxisTime(Number(v), span) } : {}),
              },
              grid: { display: false },
            },
            y: {
              ...yOpts,
              display: !compact,
              ticks: { color: "#64748b", font: { size: 10 } },
              grid: { color: "rgba(15, 23, 42, 0.06)" },
            },
          },
        },
      });
    } else {
      const chart = chartRef.current;
      chart.data.labels = labels;
      chart.data.datasets = datasets;
      if (xValues) {
        const x = chart.options.scales!.x as { min?: number; max?: number };
        x.min = xValues[0];
        x.max = xValues[xValues.length - 1];
      }
      const y = chart.options.scales!.y as { min?: number; max?: number };
      y.min = yMin;
      y.max = yMax;
      chart.update("none");
    }
  }, [labels, series, compact, xValues, yMin, yMax, band]);

  useEffect(() => {
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, []);

  return <canvas ref={canvasRef} role="img" aria-label={ariaLabel ?? series.map((x) => x.label).join(", ") + " chart"} />;
}
