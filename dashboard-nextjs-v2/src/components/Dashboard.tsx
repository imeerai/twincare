"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Image from "next/image";
import { Search, Bell, TrendingUp, History as HistoryIcon, Workflow, AlertTriangle, CheckCircle2, WifiOff, Clock, Info, X, LogOut, Wifi, Sprout } from "lucide-react";
import { useTwinCareData } from "@/lib/useTwinCareData";
import { useDigitalTwinSync } from "@/lib/useDigitalTwinSync";
import { ageLabel, healthPending, STALE_AFTER_MS } from "@/lib/safe";
import { frameForGrowthStage, STAGE_START_DAY } from "@/lib/growthStageFrames";
import { computeOutlook, sicknessFor, stageByAge, setGrowthPace, developmentPace } from "@/lib/outlook";
import { metricTrends } from "@/lib/trend";
import { plantAgeDays } from "@/lib/format";
import { matchStressVariant } from "@/lib/stressVariantMeshes";
import { HealthScoreCard, StageCard, PLANTED_KEY } from "./AlertBanner";
import PlantViewer3D, { type SickKind, type TwinAnchors } from "./PlantViewer3D";
import TwinCallouts, { SensorGrid, buildSensors } from "./FloatingCallouts";
import { LiveBadge, useFlash } from "./ui";
import { liveStateOf } from "@/lib/liveState";
import { GrowthPanel, PlantDetailsCard, SignalCard, TrendsPanel, TaskSuggestions, PlantIdentity, RecentActivity } from "./HeroCards";
import Sidebar, { BottomNav, type TabId } from "./Sidebar";
import HistoryPage from "./pages/HistoryPage";
import RecommendationsPage, { type AskState } from "./pages/RecommendationsPage";
import TrendsPage from "./pages/TrendsPage";
import DemoPage from "./pages/DemoPage";
import WorkflowPage from "./pages/WorkflowPage";
import { PhoneSubHeader, PhoneIdentity, PhoneStatusRow, PhoneLiveReading, PhoneInsight, PhoneAnalytics, PhoneBack } from "./PhoneParts";
import { useDeskScale, DeskSidebar, DeskIdentity, PlantHealthCard, PlantDialog, DeskGrowth, DeskTrends, DeskTasks } from "./DeskParts";
import styles from "./dashboard.module.css";

/** Phone composition below 768 px. Server render and first paint assume desktop; the real value is read on the client. */
function useIsPhone(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(max-width: 767px)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false
  );
}

export default function Dashboard() {
  const phone = useIsPhone();
  const desk = useDeskScale();
  const [plantOpen, setPlantOpen] = useState(false);
  const [trendsDetail, setTrendsDetail] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [search, setSearch] = useState("");
  const [ask, setAsk] = useState<AskState | null>(null);
  const askAbort = useRef<AbortController | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  // The status banner shows for 3 s each time a NEW kind of problem appears, then hides. The status pill keeps saying it.
  const [dismissedBanner, setDismissedBanner] = useState<string | null>(null);
  // Alerts the user has already looked at (opened the bell or the Recommendations tab). A new or changed alert is unseen again.
  const [seenAlerts, setSeenAlerts] = useState<string[]>([]);
  // Which recommendation to auto-open when a notification is clicked -
  // matched by the real stress prediction's field, not guessed.
  const [focusField, setFocusField] = useState<string | null>(null);
  // Planting date (yyyy-mm-dd), kept in this browser. Read after mount so server and client markup match.
  const [planted, setPlanted] = useState("");
  const plantedLoaded = useRef(false);
  useEffect(() => {
    try { setPlanted(localStorage.getItem(PLANTED_KEY) ?? ""); } catch {}
    plantedLoaded.current = true;
  }, []);
  // A date picked here is written to AWS (SSM) through the dashboard server, so the cloud engine uses it from the
  // next reading on. Until a result with that date arrives the date is "pending" and the stage follows it locally.
  const [pendingDate, setPendingDate] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const changePlanted = (iso: string, push = true) => {
    setPlanted(iso);
    try { localStorage.setItem(PLANTED_KEY, iso); } catch {}
    if (!push || !iso) return;
    setPendingDate(iso);
    setSyncNote("Saving the date to the cloud engine...");
    fetch("/api/plant-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plantingDate: iso }) })
      .then(async (r) => {
        const b = await r.json().catch(() => null);
        setSyncNote(r.ok ? "Saved to the cloud engine. The stage and bands update with the next reading." : `Not saved to the cloud: ${b?.error ?? r.status}. The date applies in this browser only.`);
      })
      .catch(() => setSyncNote("Not saved to the cloud (no connection). The date applies in this browser only."));
  };
  const [pendingStage, setPendingStage] = useState<string | null>(null);
  // Settings saved in AWS (planting date, observed stage), read once so they show even before the first reading.
  const [savedStage, setSavedStage] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/plant-settings").then((r) => r.json()).then((b) => {
      if (b?.plantingDate) changePlanted(b.plantingDate, false);
      setSavedStage(b?.stageOverride ?? null);
    }).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const changeStage = (stage: string) => {
    setPendingStage(stage);
    setSavedStage(stage || null);
    setSyncNote("Saving the observed stage to the cloud engine...");
    fetch("/api/plant-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stageOverride: stage }) })
      .then(async (r) => {
        const b = await r.json().catch(() => null);
        setSyncNote(r.ok ? `Saved. From the next reading the engine uses ${stage ? `the ${stage} stage` : "the stage from the plant's age"}.` : `Not saved: ${b?.error ?? r.status}.`);
      })
      .catch(() => setSyncNote("Not saved (no connection)."));
  };

  // Close the notification dropdown on Escape - Shneiderman's "permit easy
  // reversal of actions" / "support internal locus of control".
  useEffect(() => {
    if (!notifOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notifOpen]);

  // Live-only (Phase 3 step 6): the dashboard only ever shows real sensor
  // data. (The separate Demo tab is the one deliberate exception - its own
  // clearly-labelled reference dataset, entirely isolated in DemoPage.)
  const { reading, history, analysis: engineAnalysis, loading, issue, now } = useTwinCareData();
  // When the engine had no planting date it ASSUMED a stage (stage_warning). The planting date known here is real,
  // so the stage shown (timeline, outlook and the growth frame of the twin) follows the plant's actual age instead.
  const ageFromDate = plantAgeDays(planted);
  // A date changed in AWS reaches the dashboard with the next result; a date changed here is pending until then.
  useEffect(() => {
    const d = engineAnalysis?.planting_date;
    if (!d) return;
    if (pendingDate) { if (d === pendingDate) { setPendingDate(null); setSyncNote(null); } return; }
    if (d !== planted) changePlanted(d, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineAnalysis?.planting_date, pendingDate]);
  const datePending = !!pendingDate && engineAnalysis?.planting_date !== pendingDate;
  // An observed stage chosen here is pending until a result carries it; until then the dashboard applies it itself.
  useEffect(() => {
    if (pendingStage !== null && (engineAnalysis?.stage_override ?? "") === pendingStage) setPendingStage(null);
  }, [engineAnalysis?.stage_override, pendingStage]);
  const stagePending = pendingStage !== null;
  const analysis = useMemo(() => {
    if (!engineAnalysis || ageFromDate === null || !(engineAnalysis.stage_warning || datePending || stagePending)) return engineAnalysis;
    const observed = stagePending ? pendingStage : engineAnalysis.stage_override;
    return {
      ...engineAnalysis,
      growth_stage: observed || stageByAge(ageFromDate),
      stage_override: observed || undefined,
      growth_days: observed ? STAGE_START_DAY[observed] : ageFromDate,
      development_pace: developmentPace(ageFromDate, observed) ?? engineAnalysis.development_pace,
    };
  }, [engineAnalysis, ageFromDate, datePending, stagePending, pendingStage]);

  // Digital Twin Sync Engine (roadmap Phase 3 step 4): the dashboard never
  // displays a raw sensor jump directly - readings are pushed in as targets
  // and eased toward over ~2.5s. growthFrame (Phase 3 step 5) drives the 3D
  // model the same way, instead of it snapping to a new stage instantly.
  const twin = useDigitalTwinSync<
    "temperature" | "humidity" | "soil_moisture" | "health_score" | "growthFrame"
  >(
    reading
      ? {
          temperature: reading.temperature,
          humidity: reading.humidity,
          soil_moisture: reading.soil_moisture,
          health_score: healthPending(analysis) ? undefined : analysis?.health_score,
          growthFrame: frameForGrowthStage(analysis?.growth_stage),
        }
      : null
  );

  const twinAnchors = useRef<TwinAnchors | null>(null); // where the sensor callouts land on the 3D plant
  const activeStressKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const sp of analysis?.stress_predictions ?? []) {
      const match = matchStressVariant(sp.stress_type);
      if (match) keys.add(match);
    }
    return keys;
  }, [analysis]);

  // Search bar = natural-language question about the plant, answered by /api/ask
  // and shown on the Recommendations tab.
  async function submitAsk() {
    const question = search.trim();
    if (!question) return;
    askAbort.current?.abort();
    const controller = new AbortController();
    askAbort.current = controller;
    setActiveTab("recommendations");
    setFocusField(null);
    setAsk({ question, status: "loading" });
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question }),
        signal: controller.signal,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || `Request failed with ${res.status}`);
      setAsk({ question, status: "done", text: body.answer });
    } catch (e) {
      if (controller.signal.aborted) return;
      setAsk({ question, status: "error", text: e instanceof Error ? e.message : "Something went wrong" });
    }
  }

  // The Demo tab runs on its own scripted data, so the live alert badges stay out of it.
  const alertCount = activeTab === "demo" ? 0 : (analysis?.stress_predictions.length ?? 0);
  const alertKeys = activeTab === "demo" ? [] : (analysis?.stress_predictions ?? []).map((a) => `${a.field}:${a.stress_type}`);
  const looking = notifOpen || activeTab === "recommendations";
  // The red badges count only alerts not yet looked at; the Health Score card still shows every active alert.
  const unseenCount = looking ? 0 : alertKeys.filter((k) => !seenAlerts.includes(k)).length;
  const markSeen = () => setSeenAlerts((prev) => Array.from(new Set([...prev, ...alertKeys])));
  const healthScore = healthPending(analysis) ? undefined : twin.values.health_score ?? analysis?.health_score;
  // The live twin looks as sick as the real health score says (same mapping the Demo uses), tinted by the real alert type.
  const sickness = sicknessFor(healthScore);
  const sickKind: SickKind = useMemo(() => {
    const sp = analysis?.stress_predictions ?? [];
    if (sp.some((a) => a.field === "temperature" && a.status === "below")) return "cold";
    if (sp.some((a) => a.field === "humidity" && a.status === "above")) return "fungal";
    return "heat"; // heat, drought and low light all read as scorched / wilting leaves
  }, [analysis]);


  // Honest system status: the pill reflects the age of the last SENSOR reading (not of the last fetch), so a
  // dead device can never show as "Live".
  const dataAge = reading ? Math.max(0, now - reading.timestamp) : null;
  const stale = dataAge !== null && dataAge > STALE_AFTER_MS;
  const empty = !loading && !reading && (issue?.kind === "empty" || !issue);
  // Without a saved date the first stored reading marks day 0 (the engine applies the same rule),
  // and when the first reading arrives with no date set, the day of that reading becomes the planting date.
  useEffect(() => {
    if (!plantedLoaded.current || loading) return;
    // The planting date is a setting stored in AWS, so emptying the tables no longer clears it here.
    if (empty) return;
    const items = history?.items ?? [];
    if (!planted && items.length && !engineAnalysis?.planting_date) {
      const first = new Date(Math.min(...items.map((i) => i.timestamp)));
      const iso = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-${String(first.getDate()).padStart(2, "0")}`;
      changePlanted(iso, false); // shown only: the engine already counts from the first reading when no date is saved
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty, loading, history, planted]);
  // Same stage-age rule as the Stage card: exact age from the planting date, else the stage's typical start day.
  const exactAge = plantAgeDays(planted);
  // Stage ETAs and the harvest estimate run on the engine's growth days and pace, so they move later while stressed.
  // The growth panels follow the saved settings even before the first reading: stage, age, pace and ETAs come from
  // the planting date and the observed stage; everything that needs a reading stays empty until one arrives.
  const growthView = useMemo<typeof analysis>(() => {
    if (analysis) return analysis;
    const age = plantAgeDays(planted);
    if (age === null && !savedStage) return null;
    const stage = savedStage || (age !== null ? stageByAge(age) : null);
    if (!stage) return null;
    return {
      growth_stage: stage,
      stage_override: savedStage || undefined,
      stress_predictions: [],
      recommendations: [],
      growth_days: savedStage ? STAGE_START_DAY[savedStage] : age ?? undefined,
      development_pace: developmentPace(age, savedStage),
    } as unknown as NonNullable<typeof analysis>;
  }, [analysis, planted, savedStage]);
  setGrowthPace(growthView?.growth_rate, growthView?.harvest_prediction?.delay_days);
  const growthAge = typeof growthView?.growth_days === "number" ? Math.floor(growthView.growth_days) : null;
  const trends = useMemo(() => (history ? metricTrends(history.items) : null), [history]);
  const soilTrend = trends?.find((t) => t.key === "soil_moisture");
  const outlook = computeOutlook({
    stage: analysis?.growth_stage,
    soilNow: twin.values.soil_moisture ?? reading?.soil_moisture,
    slopePerHour: soilTrend ? soilTrend.perHour : null, // our own slope over the newest unbroken readings, not the engine's whole-history slope
    dataAgeMs: dataAge,
    stale,
    ageDays: growthAge ?? exactAge ?? (analysis ? STAGE_START_DAY[analysis.growth_stage] : null),
    ageIsEstimate: growthAge === null && exactAge === null,
  });
  const [signedIn, setSignedIn] = useState(false); // true only when dashboard login is on and this browser holds a session
  useEffect(() => {
    fetch("/api/login").then((r) => r.json()).then((b) => setSignedIn(!!b?.signedIn)).catch(() => null);
  }, []);
  // One honest live state for the whole UI. "Updating" is the short moment after a new reading arrives.
  const flash = useFlash(reading?.timestamp ?? null);
  const live = liveStateOf({ loading, issue: issue?.kind ?? null, hasReading: !!reading, dataAgeMs: dataAge, updating: flash });
  const demo = activeTab === "demo";
  const systemText = demo ? "Demo data" : live.system;
  const systemKind = demo ? "demo" : live.kind;
  const sensors = buildSensors({
    reading, analysis, history, live,
    eased: { temperature: twin.values.temperature, humidity: twin.values.humidity, soilMoisture: twin.values.soil_moisture },
  });
  const ageDaysNow = exactAge ?? (analysis ? STAGE_START_DAY[analysis.growth_stage] : null);
  const stageAge = growthAge ?? ageDaysNow; // development age for stage ETAs; ageDaysNow stays the calendar day shown as "Day N"
  const openReco = (field: string | null) => { markSeen(); setActiveTab("recommendations"); setFocusField(field); };

  type Banner = { tone: "bad" | "warn" | "info"; title: string; text: string };
  let banner: Banner | null = null;
  if (activeTab !== "demo") {
    if (issue?.kind === "offline")
      banner = { tone: "bad", title: "Connection lost", text: reading ? "TwinCare can't reach its data service. Showing the last values received." : "TwinCare can't reach its data service. Check your internet connection." };
    else if (issue?.kind === "error")
      banner = { tone: "bad", title: "Data service problem", text: reading ? `The data service reported a problem (${issue.message}). Showing the last values received.` : `The data service reported a problem (${issue.message}). Try again in a minute.` };
    else if (empty)
      banner = { tone: "info", title: "No readings yet", text: "No sensor readings yet for this device. Once the TwinCare device is powered on and online, data appears here within a few minutes." };
    else if (stale)
      banner = { tone: "bad", title: "Device offline", text: `No reading for ${ageLabel(dataAge!)}. Check the ESP32's power and Wi-Fi. The values shown are from its last reading.` };
  }

  const bannerKey = banner ? `${banner.tone}:${issue?.kind ?? (empty ? "empty" : "stale")}` : null;
  useEffect(() => {
    if (!bannerKey) return;
    const t = setTimeout(() => setDismissedBanner(bannerKey), 3000);
    return () => clearTimeout(t);
  }, [bannerKey]);
  const showBanner = banner !== null && dismissedBanner !== bannerKey;

  const overviewGrowth = (
    <GrowthPanel analysis={growthView} outlook={outlook} trends={trends} stale={stale || live.kind === "nosignal" || live.kind === "offline"} ageDays={stageAge} ageIsEstimate={growthAge === null && exactAge === null} onOpen={() => setActiveTab("trends")} compact={phone} />
  );

  const twinStage = (
    <div className={styles.twinStage}>
      <div className={styles.twinGlow} aria-hidden="true" />
      <div className={`${styles.twinCanvas} ${live.kind === "offline" || live.kind === "nosignal" ? styles.twinDim : ""}`}>
        <PlantViewer3D
          targetFrame={twin.values.growthFrame ?? frameForGrowthStage(analysis?.growth_stage)}
          activeStressKeys={activeStressKeys}
          healthScore={healthScore}
          sickness={sickness}
          sickKind={sickKind}
          anchors={twinAnchors}
          title=""
          hint=""
          fill
        />
      </div>
      {!reading && (
        <div className={`${styles.heroEmpty} ${loading ? styles.skeleton : ""}`} role="status">
          <strong>{loading ? "Connecting to your plant…" : issue && issue.kind !== "empty" ? "No sensor data to show" : "Waiting for the first reading"}</strong>
          <span>
            {loading ? "Loading the latest sensor values." : issue && issue.kind !== "empty" ? "The twin shows the plant as soon as the data service answers." : "The twin appears once the device sends its first reading."}
          </span>
        </div>
      )}
      {!phone && <TwinCallouts sensors={sensors} live={live} flash={flash} anchors={twinAnchors} />}
      {reading && (live.kind === "offline" || live.kind === "nosignal") && (
        <p className={styles.twinNote} role="status"><WifiOff size={13} /> {live.kind === "offline" ? "System offline" : "No signal"}: showing the last known values</p>
      )}
    </div>
  );

  const PAGE_HEAD: Partial<Record<TabId, { title: string; sub: string; Icon: typeof Bell }>> = {
    trends: { title: "Analytics", sub: "Trends, forecast and stress outlook from stored readings", Icon: TrendingUp },
    history: { title: "History", sub: "Every stored sensor reading, at the time it was measured", Icon: HistoryIcon },
    recommendations: { title: "Alerts & Recommendations", sub: "What the analysis found and what to do about it", Icon: Bell },
    workflow: { title: "How it works", sub: "From the plant to this dashboard", Icon: Workflow },
  };
  const pageHead = PAGE_HEAD[activeTab];

  const brandEl = (
        <div className={styles.brand}>
          <Image className={styles.brandMark} src="/logo.svg" alt="TwinCare logo" width={44} height={44} priority />
          <div>
            <h1>TwinCare</h1>
            <p className={styles.subtitle}><span className={styles.subFull}>Digital Twin for Smarter Plant Care</span><span className={styles.subShort}>Smarter Plant Care</span></p>
          </div>
        </div>
  );
  const searchEl = (
        <form className={styles.searchPill} role="search" onSubmit={(e) => { e.preventDefault(); submitAsk(); }}>
          <Search size={16} strokeWidth={2} aria-hidden="true" />
          <input type="text" aria-label="Ask about your plant" placeholder="Ask about your plant…" maxLength={500} value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
  );
  const controlsEl = (
        <div className={styles.controls}>
          <span className={`${styles.systemPill} ${styles[`system_${systemKind}`]}`} title={live.detail} role="status" aria-live="polite">
            {systemKind === "live" || systemKind === "updating" || systemKind === "stale" ? <Wifi size={14} aria-hidden="true" /> : systemKind === "nosignal" || systemKind === "offline" ? <WifiOff size={14} aria-hidden="true" /> : <span className={styles.statusDot} aria-hidden="true" />}
            <span>{systemText}</span>
          </span>

          <div className={styles.notifWrap}>
            <button type="button" className={styles.bellBtn} aria-label={`${alertCount} active alert${alertCount === 1 ? "" : "s"}${unseenCount ? `, ${unseenCount} new` : ""}`} aria-expanded={notifOpen} onClick={() => { markSeen(); setNotifOpen((v) => !v); }}>
              <Bell size={18} strokeWidth={2} />
              {unseenCount > 0 && <span className={styles.bellBadge}>{unseenCount}</span>}
            </button>
            <AnimatePresence>
              {notifOpen && (
                <>
                  <div className={styles.notifOverlay} onClick={() => { markSeen(); setNotifOpen(false); }} />
                  <motion.div className={styles.notifDropdown} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>
                    <div className={styles.notifHeader}>{alertCount > 0 ? `${alertCount} active alert${alertCount === 1 ? "" : "s"}` : "Notifications"}</div>
                    {alertCount === 0 ? (
                      <div className={styles.notifEmpty}><CheckCircle2 size={14} /> Every metric is in its optimal band.</div>
                    ) : (
                      analysis?.stress_predictions.map((sp, i) => (
                        <button key={i} type="button" className={styles.notifItem} onClick={() => { markSeen(); setActiveTab("recommendations"); setFocusField(sp.field); setNotifOpen(false); }}>
                          <AlertTriangle size={14} className={styles.notifItemIcon} />
                          <span><strong>{sp.stress_type}</strong><br />{sp.field} is {sp.status} the optimal band</span>
                        </button>
                      ))
                    )}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

          {signedIn && (
            <button type="button" className={`${styles.bellBtn} ${styles.signOutBtn}`} aria-label="Sign out" title="Sign out (frees a login slot)" onClick={async () => { await fetch("/api/login", { method: "DELETE" }).catch(() => null); window.location.replace("/login"); }}>
              <LogOut size={17} strokeWidth={2} />
            </button>
          )}

        </div>
  );

  const bannerEl = (
      <AnimatePresence>
        {banner && showBanner && (
          <motion.div
            key={bannerKey}
            className={`${styles.errorBanner} ${styles[`banner_${banner.tone}`]}`}
            role={banner.tone === "bad" ? "alert" : "status"}
            initial={{ opacity: 0, y: -70, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -40, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
          >
            <span className={styles.toastIcon} aria-hidden="true">{banner.tone === "bad" ? <WifiOff size={18} /> : banner.tone === "warn" ? <Clock size={18} /> : <Info size={18} />}</span>
            <span className={styles.toastBody}><strong>{banner.title}</strong><span>{banner.text}</span></span>
            <button type="button" className={styles.toastClose} aria-label="Dismiss" onClick={() => setDismissedBanner(bannerKey)}><X size={16} /></button>
            <span className={styles.toastTimer} aria-hidden="true" />
          </motion.div>
        )}
      </AnimatePresence>
  );
  const pagesEl = (
    <>
            {pageHead && (
              <div className={styles.pageHead}>
                <div><h2>{pageHead.title}</h2><p>{pageHead.sub}</p></div>
                <LiveBadge live={live} size="sm" />
              </div>
            )}
            {activeTab === "history" && <HistoryPage deviceId={reading?.device_id} analysis={analysis} />}
            {activeTab === "recommendations" && (
              <RecommendationsPage analysis={analysis} reading={reading} ask={ask} focusField={focusField} trends={trends} ageDays={stageAge} stale={stale} />
            )}
            {activeTab === "trends" && <TrendsPage analysis={analysis} history={history} trends={trends} outlook={outlook} stale={stale} reading={reading} ageDays={stageAge} />}
            {activeTab === "workflow" && <WorkflowPage reading={reading} analysis={analysis} />}
            {activeTab === "demo" && <DemoPage />}
    </>
  );

  const deskTwin = (
    <div className={styles.dkTwin}>
      <div className={styles.dkHalo} aria-hidden="true" />
      <div className={styles.dkPlatform} aria-hidden="true"><i /><i /><i /></div>
      <div className={`${styles.dkCanvas} ${live.kind === "offline" || live.kind === "nosignal" ? styles.twinDim : ""}`}>
        <div className={styles.dkCanvasIn}>
          <PlantViewer3D targetFrame={twin.values.growthFrame ?? frameForGrowthStage(analysis?.growth_stage)} activeStressKeys={activeStressKeys} healthScore={healthScore} sickness={sickness} sickKind={sickKind} anchors={twinAnchors} title="" hint="" fill />
        </div>
      </div>
      {!reading && (
        <div className={`${styles.dkEmptyTwin} ${loading ? styles.skeleton : ""}`} role="status">
          <strong>{loading ? "Connecting to your plant…" : issue && issue.kind !== "empty" ? "No sensor data to show" : "Waiting for the first reading"}</strong>
          <span>{loading ? "Loading the latest sensor values." : issue && issue.kind !== "empty" ? "The twin shows the plant as soon as the data service answers." : "The twin appears once the device sends its first reading."}</span>
        </div>
      )}
      <TwinCallouts sensors={sensors} live={live} flash={flash} desk anchors={twinAnchors} />
      {reading && (live.kind === "offline" || live.kind === "nosignal") && (
        <p className={styles.dkTwinNote} role="status"><WifiOff size={13} /> {live.kind === "offline" ? "System offline" : "No signal"}: showing the last known values</p>
      )}
    </div>
  );

  const onNav = (tab: TabId) => { if (activeTab === "recommendations" || tab === "recommendations") markSeen(); setActiveTab(tab); setFocusField(null); };
  // The server HTML and the first client render don't know the window size yet. Show a calm splash instead of
  // flashing the wrong layout (desktop/tablet for a few seconds on a phone) before the right one appears.
  if (desk === undefined) {
    return (
      <div className={styles.boot} role="status" aria-label="Loading TwinCare">
        <span className={styles.bootMark} aria-hidden="true"><Sprout size={28} strokeWidth={1.8} /></span>
      </div>
    );
  }

  if (desk) {
    return (
      <div className={styles.deskRoot} style={{ zoom: desk.z, width: desk.w, height: desk.h, "--dz": desk.z } as React.CSSProperties}>
        <DeskSidebar active={activeTab} onChange={onNav} alertCount={unseenCount} live={live} />
        <header className={styles.dkHead}>
{brandEl}
{searchEl}
{controlsEl}
        </header>
        {bannerEl}
        <div className={styles.dkMain}>
          {activeTab === "overview" ? (
            <motion.div className={styles.dkGrid} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
              <section className={styles.dkLeft} aria-label="Digital twin">
                <div className={styles.dkTopRow}>
                  <DeskIdentity reading={reading} ageDays={ageDaysNow} ageIsEstimate={exactAge === null} planted={planted} onOpen={() => setPlantOpen(true)} />
                  <PlantHealthCard analysis={analysis} />
                </div>
                {deskTwin}
              </section>
              <div className={styles.dkRight}>
                <DeskGrowth analysis={growthView} ageDays={stageAge} ageIsEstimate={growthAge === null && exactAge === null} onOpen={() => setActiveTab("trends")} />
                <DeskTrends history={history} trends={trends} outlook={outlook} analysis={analysis} stale={stale} />
                <DeskTasks analysis={analysis} onOpen={openReco} />
              </div>
            </motion.div>
          ) : (
            <motion.main key={activeTab} className={styles.dkPage} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
              {pagesEl}
            </motion.main>
          )}
        </div>
        <PlantDialog open={plantOpen} onClose={() => setPlantOpen(false)}>
          <StageCard analysis={analysis} showAge planted={planted} onPlanted={(d) => changePlanted(d)} syncNote={syncNote} onStageOverride={changeStage} observedStage={savedStage} />
          <PlantDetailsCard reading={reading} analysis={analysis} dataAge={dataAge} stale={stale} />
        </PlantDialog>
      </div>
    );
  }

  if (phone) {
    const phoneTwin = (
      <div className={styles.phTwin}>
        <div className={styles.dkHalo} aria-hidden="true" />
        <div className={styles.dkPlatform} aria-hidden="true"><i /><i /><i /></div>
        <div className={`${styles.dkCanvas} ${live.kind === "offline" || live.kind === "nosignal" ? styles.twinDim : ""}`}>
          <div className={styles.dkCanvasIn}>
            <PlantViewer3D targetFrame={twin.values.growthFrame ?? frameForGrowthStage(analysis?.growth_stage)} activeStressKeys={activeStressKeys} healthScore={healthScore} sickness={sickness} sickKind={sickKind} anchors={twinAnchors} fitWidth={0.42} title="" hint="" fill />
          </div>
        </div>
        {!reading && (
          <div className={`${styles.dkEmptyTwin} ${loading ? styles.skeleton : ""}`} role="status">
            <strong>{loading ? "Connecting to your plant…" : issue && issue.kind !== "empty" ? "No sensor data to show" : "Waiting for the first reading"}</strong>
            <span>{loading ? "Loading the latest sensor values." : issue && issue.kind !== "empty" ? "The twin shows the plant as soon as the data service answers." : "The twin appears once the device sends its first reading."}</span>
          </div>
        )}
        <TwinCallouts sensors={sensors} live={live} flash={flash} phone anchors={twinAnchors} />
      </div>
    );
    const goTab = (tab: TabId) => { if (activeTab === "recommendations" || tab === "recommendations") markSeen(); setTrendsDetail(false); setActiveTab(tab); setFocusField(null); };
    const subTitle = activeTab === "recommendations" ? "Alerts" : activeTab === "workflow" ? "How it works" : activeTab === "demo" ? "Demo" : activeTab === "history" ? "History" : "Analytics";
    return (
      <div className={styles.phRoot}>
        {activeTab === "overview" ? (
          <header className={styles.phHead}>{brandEl}{controlsEl}</header>
        ) : (
          <PhoneSubHeader title={subTitle} onBack={() => goTab("overview")} />
        )}
        {bannerEl}
        <motion.main key={activeTab + String(trendsDetail)} className={styles.phMain} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
          {activeTab === "overview" && (
            <div className={styles.phStack}>
              <PhoneIdentity analysis={analysis} live={live} onOpen={() => setPlantOpen(true)} />
              {phoneTwin}
              <PhoneStatusRow analysis={growthView} ageDays={stageAge} onNext={() => goTab("trends")} />
              <PhoneLiveReading live={live} history={history} />
              <PhoneInsight analysis={analysis} onOpen={() => openReco(null)} />
            </div>
          )}
          {activeTab === "trends" && !trendsDetail && (
            <PhoneAnalytics analysis={analysis} history={history} ageDays={ageDaysNow} sensors={sensors} now={now} onViewDetails={() => setTrendsDetail(true)} onViewAll={() => goTab("history")} />
          )}
          {activeTab === "trends" && trendsDetail && (
            <PhoneBack onBack={() => setTrendsDetail(false)}>
              <TrendsPage analysis={analysis} history={history} trends={trends} outlook={outlook} stale={stale} reading={reading} ageDays={stageAge} />
            </PhoneBack>
          )}
          {activeTab === "recommendations" && <div className={styles.phSearch}>{searchEl}</div>}
          {activeTab !== "overview" && activeTab !== "trends" && <div className={styles.phPages}>{pagesEl}</div>}
        </motion.main>
        <BottomNav active={activeTab} onChange={goTab} alertCount={unseenCount} />
        <PlantDialog open={plantOpen} onClose={() => setPlantOpen(false)}>
          <StageCard analysis={analysis} showAge planted={planted} onPlanted={(d) => changePlanted(d)} syncNote={syncNote} onStageOverride={changeStage} observedStage={savedStage} />
          <PlantDetailsCard reading={reading} analysis={analysis} dataAge={dataAge} stale={stale} />
        </PlantDialog>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
{brandEl}
{searchEl}
{controlsEl}
      </header>

{bannerEl}

      <div className={styles.body}>
        {!phone && (
          <Sidebar
            active={activeTab}
            onChange={(tab) => { if (activeTab === "recommendations" || tab === "recommendations") markSeen(); setActiveTab(tab); setFocusField(null); }}
            alertCount={unseenCount}
            live={live}
            deviceId={reading?.device_id}
          />
        )}

        <div className={styles.mainArea}>
          <motion.main key={activeTab} className={`${styles.shell} ${activeTab === "overview" && !phone ? styles.shellFit : ""}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
            {activeTab === "overview" && !phone && (
              <div className={styles.ovGrid}>
                <div className={styles.ovLeft}>
                  <PlantIdentity reading={reading} analysis={analysis} live={live} />
                  {twinStage}
                  <div className={styles.ovPair}>
                    <SignalCard history={history} dataAge={dataAge} live={live} onOpenTrends={() => setActiveTab("trends")} />
                    <HealthScoreCard analysis={analysis} />
                  </div>
                </div>
                <div className={styles.ovRight}>
                  {overviewGrowth}
                  <TrendsPanel history={history} trends={trends} outlook={outlook} stale={stale} onOpen={() => setActiveTab("trends")} />
                </div>
                <div className={styles.ovBottom}>
                  <StageCard analysis={analysis} showAge planted={planted} onPlanted={(d) => changePlanted(d)} syncNote={syncNote} onStageOverride={changeStage} observedStage={savedStage} />
                  <PlantDetailsCard reading={reading} analysis={analysis} dataAge={dataAge} stale={stale} />
                  <TaskSuggestions analysis={analysis} onOpen={openReco} />
                </div>
              </div>
            )}

            {activeTab === "overview" && phone && (
              <div className={styles.phoneStack}>
                <PlantIdentity reading={reading} analysis={analysis} live={live} />
                {twinStage}
                <SensorGrid sensors={sensors} flash={flash} />
                <HealthScoreCard analysis={analysis} />
                <SignalCard history={history} dataAge={dataAge} live={live} />
                {overviewGrowth}
                <StageCard analysis={analysis} showAge planted={planted} onPlanted={(d) => changePlanted(d)} syncNote={syncNote} onStageOverride={changeStage} observedStage={savedStage} />
                <TrendsPanel history={history} trends={trends} outlook={outlook} stale={stale} onOpen={() => setActiveTab("trends")} compact />
                <PlantDetailsCard reading={reading} analysis={analysis} dataAge={dataAge} stale={stale} />
                <TaskSuggestions analysis={analysis} onOpen={openReco} compact />
                <RecentActivity history={history} analysis={analysis} now={now} />
              </div>
            )}

{pagesEl}
          </motion.main>

          <footer className={`${styles.footer} ${activeTab === "overview" ? styles.footerFit : ""}`}>{activeTab === "demo" ? "Scripted demo data. Not from the sensor." : "Sensor data from the TwinCare cloud, refreshed every 30 seconds."}</footer>
        </div>
      </div>

      {phone && <BottomNav active={activeTab} onChange={(tab) => { if (activeTab === "recommendations" || tab === "recommendations") markSeen(); setActiveTab(tab); setFocusField(null); }} alertCount={unseenCount} />}
    </div>
  );
}
