"use client";

import { Home, History, Bell, TrendingUp, PlayCircle, Workflow, Sprout, BarChart3, Leaf } from "lucide-react";
import type { LiveState } from "@/lib/liveState";
import PairDevices from "./PairDevices";
import styles from "./dashboard.module.css";

export type TabId = "overview" | "history" | "recommendations" | "trends" | "demo" | "workflow";

const ITEMS: { id: TabId; label: string; title: string; icon: typeof Home }[] = [
  { id: "overview", label: "Dashboard", title: "Dashboard", icon: Home },
  { id: "trends", label: "Analytics", title: "Analytics: trends and forecast", icon: TrendingUp },
  { id: "history", label: "History", title: "History of stored readings", icon: History },
  { id: "recommendations", label: "Alerts", title: "Alerts and recommendations", icon: Bell },
  { id: "demo", label: "Demo", title: "Scripted demo run", icon: PlayCircle },
  { id: "workflow", label: "How it works", title: "How it works", icon: Workflow },
];

/** Desktop and tablet: dark forest-green sidebar (labels from 1100 px, icon rail below). The six real sections. */
export default function Sidebar({
  active,
  onChange,
  alertCount = 0,
  live,
  deviceId,
}: {
  active: TabId;
  onChange: (tab: TabId) => void;
  alertCount?: number;
  live: LiveState;
  deviceId?: string;
}) {
  return (
    <nav className={styles.sidebar} aria-label="Sections">
      <ul className={styles.sideList}>
        {ITEMS.map(({ id, label, title, icon: Icon }) => (
          <li key={id}>
            <button
              type="button"
              className={`${styles.sideItem} ${active === id ? styles.sideItemActive : ""}`}
              aria-current={active === id ? "page" : undefined}
              title={title}
              onClick={() => onChange(id)}
            >
              <span className={styles.sideIcon}>
                <Icon size={19} strokeWidth={active === id ? 2.3 : 1.9} />
                {id === "recommendations" && alertCount > 0 && <span className={styles.sidebarIconBadge} aria-label={`${alertCount} new`}>{alertCount}</span>}
              </span>
              <span className={styles.sideLabel}>{label}</span>
            </button>
          </li>
        ))}
      </ul>
      {/* The device card is also the owner's "open on phone" button. */}
      <PairDevices className={`${styles.sideDevice} ${styles[`sideDevice_${live.kind}`]} ${styles.sideDeviceBtn}`} fallback={<div className={`${styles.sideDevice} ${styles[`sideDevice_${live.kind}`]}`} title={live.detail}>
        <span className={styles.sideDeviceTop}><Sprout size={14} /> <span>{deviceId ?? "TwinCare device"}</span></span>
        <span className={styles.sideDeviceState}><span className={styles.sideDot} aria-hidden="true" />{live.kind === "live" || live.kind === "updating" ? "Connected" : live.kind === "stale" ? "Stale" : live.kind === "connecting" ? "Connecting" : live.kind === "nosignal" ? "No signal" : "Offline"}</span>
      </div>}>
        <span className={styles.sideDeviceTop}><Sprout size={14} /> <span>{deviceId ?? "TwinCare device"}</span></span>
        <span className={styles.sideDeviceState}><span className={styles.sideDot} aria-hidden="true" />{live.kind === "live" || live.kind === "updating" ? "Connected" : live.kind === "stale" ? "Stale" : live.kind === "connecting" ? "Connecting" : live.kind === "nosignal" ? "No signal" : "Offline"}</span>
      </PairDevices>
    </nav>
  );
}

/** Phone: fixed bottom bar. Demo and Analytics left, elevated glowing leaf (Home) in the centre, Alerts and History right. */
export function BottomNav({ active, onChange, alertCount = 0 }: { active: TabId; onChange: (tab: TabId) => void; alertCount?: number }) {
  const side = (id: TabId, label: string, Icon: typeof Home, badge = 0) => (
    <button type="button" className={`${styles.bnItem} ${active === id ? styles.bnItemActive : ""}`} aria-current={active === id ? "page" : undefined} onClick={() => onChange(id)}>
      <span className={styles.bnIcon}>
        <Icon size={24} strokeWidth={active === id ? 2.2 : 1.7} />
        {badge > 0 && <span className={styles.bnBadge} aria-label={`${badge} new`}>{badge}</span>}
      </span>
      <span>{label}</span>
    </button>
  );
  return (
    <nav className={styles.bottomNav} aria-label="Sections">
      {side("demo", "Demo", PlayCircle)}
      {side("trends", "Analytics", BarChart3)}
      <button type="button" className={`${styles.bnCenter} ${active === "overview" ? styles.bnCenterActive : ""}`} aria-label="Home" aria-current={active === "overview" ? "page" : undefined} onClick={() => onChange("overview")}>
        <Leaf size={34} strokeWidth={1.7} />
      </button>
      {side("recommendations", "Alerts", Bell, alertCount)}
      {side("history", "History", History)}
    </nav>
  );
}
