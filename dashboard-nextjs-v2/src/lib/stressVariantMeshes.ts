/**
 * The 3 stress-variant meshes baked into tomato_plant.glb - confirmed by
 * name directly against the live .blend this session:
 * "Ripening_HeatStress", "Vegetative_FungalStress", "Vegetative_ColdStress".
 *
 * Unlike the 6 main growth-stage roots, these were deliberately exported
 * with their animation stripped (see twincare_fix_origin_and_stress.py -
 * duplicate_hierarchy() followed by animation_data_clear()), so they're
 * toggled directly via .scale (0/1) rather than through the
 * AnimationMixer/Sync Engine - the old convention, kept exactly where it
 * was always meant to apply.
 *
 * The mapping from the analysis engine's free-text `stress_type` strings
 * to these 3 objects is keyword-based and best-effort: live data captured
 * so far ("Dry Stress", "Drought Stress", "Low Light Stress") doesn't
 * actually match any of the 3 available variants, since those describe
 * conditions this model doesn't have a variant mesh for. The wiring itself
 * is tested (a manual override reveals each mesh correctly), but not yet
 * confirmed against a stress_type the live engine has actually produced -
 * worth revisiting if/when a heat, fungal or cold condition is added to
 * the reference dataset, or a live reading actually triggers one.
 */
export const STRESS_VARIANT_OBJECTS = {
  heat: "Ripening_HeatStress",
  fungal: "Vegetative_FungalStress",
  cold: "Vegetative_ColdStress",
} as const;

export type StressVariantKey = keyof typeof STRESS_VARIANT_OBJECTS;

export function matchStressVariant(stressType: string): StressVariantKey | null {
  const s = stressType.toLowerCase();
  if (s.includes("heat")) return "heat";
  if (s.includes("fung")) return "fungal";
  if (s.includes("cold") || s.includes("frost")) return "cold";
  return null;
}
