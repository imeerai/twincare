"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Play, Pause, RotateCcw, AlertTriangle, CheckCircle2, Leaf } from "lucide-react";
import { demoStateAtTime, DEMO_DURATION_S, DEMO_EPISODES, type DemoState } from "@/lib/mockDemoTimeline";
import PlantViewer3D, { type TwinAnchors } from "../PlantViewer3D";
import TwinCallouts, { SensorGrid, buildSensors } from "../FloatingCallouts";
import type { LiveState } from "@/lib/liveState";
import AlertBanner from "../AlertBanner";
import RecommendationsPanel from "../RecommendationsPanel";
import styles from "../dashboard.module.css";

/** Demo data is scripted, so it never claims to be live: static lines, "DEMO" badge. */
const DEMO_LIVE: LiveState = { kind: "live", badge: "DEMO", system: "Demo data", detail: "Scripted run, not from the sensor", animated: false };

function useIsPhone(): boolean {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia("(max-width: 767px)"); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false
  );
}

function formatMMSS(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function DemoPage() {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [state, setState] = useState<DemoState>(() => demoStateAtTime(0));
  const rafRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const elapsedAtStartRef = useRef<number>(0);
  const anchors = useRef<TwinAnchors | null>(null);

  useEffect(() => {
    if (!playing) return;

    startedAtRef.current = performance.now();
    elapsedAtStartRef.current = elapsed;

    function tick() {
      const now = performance.now();
      const next = elapsedAtStartRef.current + (now - startedAtRef.current) / 1000;
      if (next >= DEMO_DURATION_S) {
        setElapsed(DEMO_DURATION_S);
        setState(demoStateAtTime(DEMO_DURATION_S));
        setPlaying(false);
        return;
      }
      setElapsed(next);
      setState(demoStateAtTime(next));
      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const handlePlay = () => {
    if (elapsed >= DEMO_DURATION_S) {
      setElapsed(0);
      setState(demoStateAtTime(0));
    }
    setPlaying(true);
  };

  const handlePause = () => setPlaying(false);

  const handleReset = () => {
    setPlaying(false);
    setElapsed(0);
    setState(demoStateAtTime(0));
  };

  // Jump to a point in the run. Works while playing (the tick loop reads these refs) and while paused.
  const seek = (t: number) => {
    const c = Math.max(0, Math.min(DEMO_DURATION_S, t));
    startedAtRef.current = performance.now();
    elapsedAtStartRef.current = c;
    setElapsed(c);
    setState(demoStateAtTime(c));
  };

  const done = elapsed >= DEMO_DURATION_S;
  const a_ = state.analysis;

  const current = DEMO_EPISODES.reduce((acc, e, i) => (elapsed >= e.t ? i : acc), 0);

  const controls = (cls: string) => (
    <div className={cls}>
      <div className={styles.demoCtlRow}>
        {!playing ? (
          <button className={styles.demoPlayBtn} onClick={handlePlay}>
            <Play size={13} strokeWidth={2.4} fill="currentColor" /> {done ? "Play again" : elapsed > 0 ? "Resume" : "Play"}
          </button>
        ) : (
          <button className={styles.demoPlayBtn} onClick={handlePause}>
            <Pause size={13} strokeWidth={2.4} fill="currentColor" /> Pause
          </button>
        )}
        <button className={styles.demoResetBtn} onClick={handleReset}>
          <RotateCcw size={13} strokeWidth={2.2} /> Reset
        </button>
        <span className={styles.demoStageLabel}>
          {formatMMSS(elapsed)} / {formatMMSS(DEMO_DURATION_S)} · {a_.growth_stage}
        </span>
      </div>
      <div
        className={styles.demoProgressTrack}
        title="Click to jump"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek(((e.clientX - r.left) / r.width) * DEMO_DURATION_S);
        }}
      >
        <div className={styles.demoProgressFill} style={{ width: `${state.progress * 100}%` }} />
      </div>
    </div>
  );

  const phone = useIsPhone();
  const sensors = buildSensors({
    reading: state.reading,
    analysis: a_,
    history: null,
    live: DEMO_LIVE,
    eased: {},
  });

  const stage = (
    <div className={styles.twinStage}>
      <div className={styles.twinGlow} aria-hidden="true" />
      <p className={`${styles.demoNarration} ${state.isFault ? styles.demoNarrationFault : ""}`}>
        {state.isFault && <AlertTriangle size={13} strokeWidth={2.4} />}
        {state.note}
      </p>
      <div className={styles.twinCanvas}>
        <div className={styles.dkCanvasIn}>
        <PlantViewer3D
          targetFrame={state.frame}
          activeStressKeys={state.activeStressKeys}
          healthScore={a_.health_ready === false ? undefined : a_.health_score}
          sickness={state.sickness}
          sickKind={state.sickKind}
          anchors={anchors}
          title=""
          hint=""
          fill
        />
        </div>
      </div>
      {!phone && <TwinCallouts sensors={sensors} live={DEMO_LIVE} flash={false} anchors={anchors} />}
    </div>
  );

  return (
    <div className={`${styles.demoFit} ${styles.demoDesk}`}>
      <div className={styles.identity}>
        <span className={styles.identityIcon} aria-hidden="true"><Leaf size={26} strokeWidth={2} /></span>
        <div className={styles.identityText}>
          <h2 className={styles.identityTitle}>Tomato Plant</h2>
          <p className={styles.identitySub} title="This run is scripted from the project's reference table. It does not use the sensor.">DEMO DATASET {"\u00b7"} scripted run</p>
        </div>
      </div>

      <div className={styles.ovGrid}>
        <div className={styles.ovLeft}>
          {stage}
          {phone && <SensorGrid sensors={sensors} flash={false} />}
        </div>
        <div className={styles.ovRight}>
          <AlertBanner analysis={a_} />
          <RecommendationsPanel analysis={a_} pageSize={phone ? undefined : 2} />
          <section className={`${styles.panel} ${styles.demoScenarios}`}>
            <div className={styles.panelHead}>
              <h2>Scenarios</h2>
              <p className={styles.panelHint}>One sick condition per growth stage. Click one to jump to it.</p>
            </div>
            <ul className={styles.demoScenarioList}>
              {DEMO_EPISODES.map((e, i) => (
                <li key={e.stage}>
                  <button
                    className={`${styles.demoScenario} ${i === current ? styles.demoScenarioNow : ""}`}
                    onClick={() => seek(e.t)}
                  >
                    <span className={styles.demoScenarioStage}>{e.stage}</span>
                    <span className={styles.demoScenarioCond}>{e.condition}</span>
                    {i < current && <CheckCircle2 size={14} strokeWidth={2.2} className={styles.demoScenarioDone} />}
                  </button>
                </li>
              ))}
            </ul>
            {controls(styles.demoControls)}
          </section>
        </div>
      </div>
      {controls(styles.demoDock)}
    </div>
  );
}
