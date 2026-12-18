/**
 * Frame windows for each growth-stage root object in tomato_plant.glb.
 *
 * Read directly from the live .blend's own scale keyframes on each
 * stage-root Empty this session (fps 24, full baked timeline 1-262 - see
 * roadmap Phase 3 step 1's fix note for why the file needs
 * export_bake_animation=True to work at all: without it, every un-animated
 * child mesh bakes its frame-1 pre-growth transform as permanent).
 *
 * Each stage-root's own scale ramps 0 -> 1 over a short window, holds at 1
 * for a "plateau" (fully grown, nothing else fading in/out), then either
 * drops back to 0 (as the next stage takes over) or - for Ripening, the
 * last stage - stays at 1 through the end of the timeline. `mid` is a
 * frame safely inside that plateau; that's what gets fed to the Digital
 * Twin Sync Engine as the target for a given growth_stage.
 */

export const GLTF_FPS = 24;
export const GLTF_TOTAL_FRAMES = 262;

export interface StageWindow {
  /** Frame where this stage's own visibility ramp finishes (reaches scale 1). */
  start: number;
  /** Frame where this stage begins hiding again, or the timeline end for the last stage. */
  end: number;
  /** A frame safely inside the plateau - fully grown, stable. */
  mid: number;
}

export const GROWTH_STAGE_WINDOWS: Record<string, StageWindow> = {
  Germination: { start: 1, end: 11, mid: 5 },
  Seedling: { start: 27, end: 52, mid: 39 },
  Vegetative: { start: 68, end: 104, mid: 86 },
  Flowering: { start: 120, end: 157, mid: 138 },
  Fruiting: { start: 173, end: 210, mid: 191 },
  Ripening: { start: 226, end: 262, mid: 244 },
};

/**
 * Matches the analysis engine's own SSM fallback (see roadmap Phase 2 step
 * 4: "else safe fallback to Vegetative"), so an unrecognized/missing stage
 * shows the same stage the analysis engine itself would report.
 */
const DEFAULT_STAGE = "Vegetative";

/**
 * First day from sowing of each stage - the lower bound of
 * `typical_start_from_sowing` in the reference dataset (Seedling ~1-2 wk,
 * Vegetative ~4-8 wk, Flowering ~5-7 wk, Fruiting ~7-9 wk, Ripening ~8-10 wk).
 * Used to estimate plant age when no planting date is known, following the
 * same stage rule as the analysis engine (override -> planting date -> default).
 */
export const STAGE_START_DAY: Record<string, number> = {
  Germination: 0,
  Seedling: 7,
  Vegetative: 28,
  Flowering: 35,
  Fruiting: 49,
  Ripening: 56,
};

/** Typical first day of each stage from sowing, [earliest, latest]: the reference dataset's typical_start_from_sowing weeks x 7. */
export const STAGE_START_RANGE: Record<string, [number, number]> = {
  Germination: [0, 0],
  Seedling: [7, 14],
  Vegetative: [28, 56],
  Flowering: [35, 49],
  Fruiting: [49, 63],
  Ripening: [56, 70],
};

/** Resolves an analysis-engine `growth_stage` string to a target frame. */
export function frameForGrowthStage(stage?: string | null): number {
  const window = (stage && GROWTH_STAGE_WINDOWS[stage]) || GROWTH_STAGE_WINDOWS[DEFAULT_STAGE];
  return window.mid;
}
