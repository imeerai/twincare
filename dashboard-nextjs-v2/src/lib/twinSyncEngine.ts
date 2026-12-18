/**
 * Digital Twin Sync Engine (roadmap Phase 3, step 4).
 *
 * A real plant doesn't jump between sensor readings, so the twin shouldn't
 * either: this is the smoothing/interpolation layer between whatever the
 * Phase 2 API hands us on each poll and the values the UI (and, from step 5
 * onward, the 3D model) actually renders.
 *
 * Deliberately framework- and clock-agnostic: every method takes `now`
 * explicitly rather than reading Date.now()/performance.now() itself, so it
 * can be driven by requestAnimationFrame in the browser AND by a fake clock
 * in a deterministic unit test (see __tests__/twinSyncEngine.test.ts) - no
 * real timers, no flakiness.
 */

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export const DEFAULT_SYNC_DURATION_MS = 2500;

/** Eases a single scalar value toward whatever target it was last given. */
export class EasingScalar {
  private from: number;
  private to: number;
  private startedAt: number;
  readonly durationMs: number;

  constructor(initial: number, now: number, durationMs: number = DEFAULT_SYNC_DURATION_MS) {
    this.from = initial;
    this.to = initial;
    // Back-date the start so a freshly-created channel (from === to, nothing
    // to ease) reads as already settled, rather than appearing mid-transition
    // for its first `durationMs` of existence.
    this.startedAt = now - durationMs;
    this.durationMs = durationMs;
  }

  /**
   * Point the engine at a new target. Always starts easing from wherever
   * the value currently sits (mid-transition or not) - it never snaps back
   * to the old target first, so two target changes in quick succession
   * still blend smoothly instead of visibly jumping.
   */
  setTarget(target: number, now: number): void {
    if (target === this.to) return;
    this.from = this.valueAt(now);
    this.to = target;
    this.startedAt = now;
  }

  /** Current eased value at time `now`. Pure - does not mutate state. */
  valueAt(now: number): number {
    if (this.durationMs <= 0) return this.to;
    const t = (now - this.startedAt) / this.durationMs;
    return lerp(this.from, this.to, easeInOutCubic(t));
  }

  /** True once the current transition has fully finished. */
  isSettled(now: number): boolean {
    return now - this.startedAt >= this.durationMs;
  }

  get target(): number {
    return this.to;
  }
}

/** One EasingScalar per named channel (temperature, humidity, health_score, ...). */
export class TwinSyncEngine<K extends string> {
  private channels = new Map<K, EasingScalar>();

  constructor(private durationMs: number = DEFAULT_SYNC_DURATION_MS) {}

  /**
   * Push a fresh set of target readings, as they arrive from a poll of the
   * Phase 2 API (or from mock data). A channel seen for the first time is
   * initialized at its target with no animation (nothing to ease from yet);
   * a channel seen before eases from its current position toward the new
   * target over `durationMs`.
   */
  setTargets(targets: Partial<Record<K, number>>, now: number): void {
    for (const key in targets) {
      const value = targets[key];
      if (value === undefined || value === null || Number.isNaN(value)) continue;
      const existing = this.channels.get(key as K);
      if (existing) {
        existing.setTarget(value, now);
      } else {
        this.channels.set(key as K, new EasingScalar(value, now, this.durationMs));
      }
    }
  }

  valuesAt(now: number): Record<K, number> {
    const out = {} as Record<K, number>;
    for (const [key, engine] of this.channels) {
      out[key] = engine.valueAt(now);
    }
    return out;
  }

  isSettled(now: number): boolean {
    for (const engine of this.channels.values()) {
      if (!engine.isSettled(now)) return false;
    }
    return true;
  }
}
