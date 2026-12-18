"use client";

import { useEffect, useState } from "react";
import { DEFAULT_SYNC_DURATION_MS, TwinSyncEngine } from "./twinSyncEngine";

/**
 * React wrapper around TwinSyncEngine. Feed it the latest target readings
 * (e.g. from useTwinCareData) and it returns the eased values, updated on
 * every animation frame while the transition is in flight. From roadmap
 * step 5 onward, these are the values that drive the 3D model's visual
 * state instead of jumping straight to each new sensor reading.
 */
export interface DigitalTwinSyncState<K extends string> {
  values: Record<K, number>;
  /** False while any channel is still easing toward its latest target. */
  isSettled: boolean;
}

export function useDigitalTwinSync<K extends string>(
  targets: Partial<Record<K, number>> | null,
  durationMs: number = DEFAULT_SYNC_DURATION_MS
): DigitalTwinSyncState<K> {
  // Lazy one-time init via useState, not a ref written during render - refs
  // aren't meant to be touched outside effects/handlers (react-hooks/refs).
  const [engine] = useState<TwinSyncEngine<K>>(() => new TwinSyncEngine<K>(durationMs));

  const [state, setState] = useState<DigitalTwinSyncState<K>>({
    values: {} as Record<K, number>,
    isSettled: true,
  });

  // Runs the animation loop ONLY while a transition is in flight, then stops. (It used to re-render the whole
  // dashboard on every animation frame forever, which slowly choked the browser on a screen left open all day.)
  useEffect(() => {
    if (!targets) return;
    engine.setTargets(targets, performance.now());
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      const settled = engine.isSettled(now);
      setState({ values: engine.valuesAt(now), isSettled: settled });
      if (!settled) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(targets), engine]);

  return state;
}
