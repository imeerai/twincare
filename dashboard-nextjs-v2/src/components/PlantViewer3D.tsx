"use client";

import { Suspense, useEffect, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { GLTF_FPS, GLTF_TOTAL_FRAMES, GROWTH_STAGE_WINDOWS } from "@/lib/growthStageFrames";
import { STRESS_VARIANT_OBJECTS } from "@/lib/stressVariantMeshes";
import HealthAura from "./HealthAura";
import ErrorBoundary from "./ErrorBoundary";
import styles from "./dashboard.module.css";

const MODEL_URL = "/models/tomato_plant.glb";

// Draco decoder shipped locally under public/draco/ so the twin never depends on a CDN.
useGLTF.setDecoderPath("/draco/");
useGLTF.preload(MODEL_URL);

// Stress tint for the extra point light (purely cosmetic).
const STRESS_LIGHT_COLOR: Record<string, string> = {
  heat: "#e0684a",
  fungal: "#9a5fd6",
  cold: "#5fb0e0",
};

/**
 * In the .glb each stage first shrinks to nothing, then the next stage grows from nothing.
 * Played as-is the plant vanishes for a moment at every stage change (the "flicker").
 * Each pair is [last frame of the old stage, first frame where the new stage is about as
 * tall as the old one was], measured from the model, so the plant never disappears and
 * its size stays continuous. Frames inside a gap snap to the nearer end.
 */
const STAGE_GAPS: [number, number][] = [[11, 13], [52, 58], [104, 115], [157, 170], [210, 222]];
export function visibleFrame(f: number): number {
  const c = THREE.MathUtils.clamp(f, 0, GLTF_TOTAL_FRAMES);
  for (const [a, b] of STAGE_GAPS) if (c > a && c < b) return c < (a + b) / 2 ? a : b;
  return c;
}
/** Frames inside a stage's plateau look identical, so they share one cached measurement. */
function shapeKey(f: number): number {
  for (const w of Object.values(GROWTH_STAGE_WINDOWS)) if (f >= w.start && f <= w.end) return w.start;
  return Math.round(f);
}

export type SickKind = "heat" | "cold" | "fungal";
export type AnchorKey = "temperature" | "humidity" | "soil_moisture" | "light";
/** Where each sensor's callout line lands on the plant, as fractions (0-1) of the canvas box. Written every frame. */
export interface TwinAnchors {
  canvas: HTMLCanvasElement | null;
  pts: Partial<Record<AnchorKey, [number, number]>>;
}

const TINT_LEAF = new Set(["Mat_Leaf", "Mat_Leaf_Young"]);
const TINT_STEM = new Set(["Mat_Stem_Green", "Mat_Calyx"]);
// The model's young-leaf and green-stem colours read as yellow-green under the scene lights,
// so a healthy seedling looked sick. Healthy = clearly green.
const HEALTHY_BASE: Record<string, string> = {
  Mat_Leaf: "#4f9a3f",
  Mat_Leaf_Young: "#4fa640",
  Mat_Stem_Green: "#5f9440",
  Mat_Calyx: "#4f8f3a",
};
// Same colours as the model's own Mat_Leaf_Heat / _Cold / _Fungal materials.
const SICK_LEAF: Record<SickKind, THREE.Color> = {
  heat: new THREE.Color(0.62, 0.5, 0.12),
  cold: new THREE.Color(0.55, 0.45, 0.22),
  fungal: new THREE.Color(0.62, 0.6, 0.45),
};
const SICK_STEM = new THREE.Color(0.4, 0.33, 0.14);
const NOT_PLANT = /^(Pot_|Saucer|Soil_Fill)/;

/** Plant shape at one growth frame, in the model's own space: its bounds plus a sparse point cloud. */
interface Shape { box: THREE.Box3; pts: THREE.Vector3[]; leaf: THREE.Vector3[]; top: number }

function measure(scene: THREE.Object3D, soilTop: number): Shape {
  const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const s = new THREE.Vector3();
  const meshes: THREE.Mesh[] = [];
  let total = 0;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position || NOT_PLANT.test(mesh.name)) return;
    m.multiplyMatrices(inv, mesh.matrixWorld);
    s.setFromMatrixScale(m);
    if (s.x * s.y * s.z < 1e-9) return; // hidden by the growth animation
    meshes.push(mesh);
    total += mesh.geometry.attributes.position.count;
  });
  const stride = Math.max(1, Math.ceil(total / 2500));
  const pts: THREE.Vector3[] = [];
  const leaf: THREE.Vector3[] = [];
  const box = new THREE.Box3();
  for (const mesh of meshes) {
    m.multiplyMatrices(inv, mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    const isLeaf = TINT_LEAF.has((mesh.material as THREE.Material).name);
    for (let i = 0; i < pos.count; i += stride) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m);
      box.expandByPoint(v);
      pts.push(v);
      if (isLeaf) leaf.push(v);
    }
  }
  return { box, pts, leaf, top: box.isEmpty() ? soilTop : Math.max(soilTop, box.max.y) };
}

function PlantModel({
  targetFrame,
  sickness,
  sickKind,
  anchors,
  fitWidth,
  fitHeight,
}: {
  /** Eased frame (0-262) from the Digital Twin Sync Engine's "growthFrame" channel. */
  targetFrame: number;
  sickness: number;
  sickKind: SickKind;
  anchors?: MutableRefObject<TwinAnchors | null>;
  fitWidth: number;
  fitHeight: number;
}) {
  const gltf = useGLTF(MODEL_URL);
  const { camera, controls, gl } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: OrbitControlsImpl | null; gl: THREE.WebGLRenderer };
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const sickNow = useRef(0); // eased copy of `sickness`, so tint/droop fade instead of snapping
  const tintNow = useRef(SICK_LEAF.heat.clone()); // eased sick colour, so a change of kind never snaps
  const mats = useRef<{ mat: THREE.MeshStandardMaterial; base: THREE.Color; leaf: boolean }[]>([]);
  const shapes = useRef(new Map<number, Shape>());
  const pot = useRef<{ box: THREE.Box3; soilTop: number; soilR: number } | null>(null);
  const userMoved = useRef(false);
  const fitted = useRef(false); // first fit snaps, later ones glide
  const lastKey = useRef<number | null>(null);
  const screen = useRef<Partial<Record<AnchorKey, THREE.Vector2>>>({});

  useEffect(() => {
    const mixer = new THREE.AnimationMixer(gltf.scene);
    for (const clip of gltf.animations) mixer.clipAction(clip).play();
    mixerRef.current = mixer;

    const seen = new Set<THREE.Material>();
    mats.current = [];
    gltf.scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!mat || seen.has(mat) || !mat.color) return;
      seen.add(mat);
      if (HEALTHY_BASE[mat.name]) mat.color.set(HEALTHY_BASE[mat.name]);
      if (TINT_LEAF.has(mat.name)) mats.current.push({ mat, base: mat.color.clone(), leaf: true });
      else if (TINT_STEM.has(mat.name)) mats.current.push({ mat, base: mat.color.clone(), leaf: false });
    });

    // The stress-variant copies sit on top of the healthy plant (identical geometry): showing them
    // z-fights and flickers. The stress is shown by the leaf tint and droop instead, so keep them hidden.
    for (const name of Object.values(STRESS_VARIANT_OBJECTS)) gltf.scene.getObjectByName(name)?.scale.setScalar(0);

    // Pot and soil never move: measure once.
    gltf.scene.updateMatrixWorld(true);
    const potBox = new THREE.Box3();
    const soil = new THREE.Box3();
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !NOT_PLANT.test(mesh.name)) return;
      const b = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position as THREE.BufferAttribute).applyMatrix4(mesh.matrixWorld);
      potBox.union(b);
      if (mesh.name.startsWith("Soil")) soil.union(b);
    });
    pot.current = { box: potBox, soilTop: soil.isEmpty() ? potBox.max.y : soil.max.y, soilR: soil.isEmpty() ? 0.25 : (soil.max.x - soil.min.x) / 2 };
    shapes.current.clear();

    return () => {
      mixer.stopAllAction();
      mixerRef.current = null;
    };
  }, [gltf]);

  // Once the user orbits or zooms, stop re-fitting until the plant's shape changes again.
  useEffect(() => {
    if (!controls) return;
    const onStart = () => { userMoved.current = true; };
    controls.addEventListener("start", onStart);
    return () => controls.removeEventListener("start", onStart);
  }, [controls]);

  useFrame((_, delta) => {
    const mixer = mixerRef.current;
    const p = pot.current;
    if (!mixer || !p) return;
    const ease = (rate: number) => 1 - Math.exp(-delta * rate);

    // Sick look: leaves/stems fade toward the stress colour and the plant sags a little.
    sickNow.current += (sickness - sickNow.current) * ease(3);
    tintNow.current.lerp(SICK_LEAF[sickKind], ease(2.5));
    const k = sickNow.current;
    for (const { mat, base, leaf } of mats.current) mat.color.copy(base).lerp(leaf ? tintNow.current : SICK_STEM, leaf ? k : k * 0.6);
    gltf.scene.scale.set(1 + k * 0.03, 1 - k * 0.07, 1 + k * 0.03);
    gltf.scene.rotation.z = k * 0.05;

    const f = visibleFrame(targetFrame);
    mixer.setTime(f / GLTF_FPS);
    for (const name of Object.values(STRESS_VARIANT_OBJECTS)) gltf.scene.getObjectByName(name)?.scale.setScalar(0);

    // Measure the plant at this growth frame (cached: a plateau is measured once).
    const key = shapeKey(f);
    let shape = shapes.current.get(key);
    if (!shape) {
      gltf.scene.updateMatrixWorld(true);
      shape = measure(gltf.scene, p.soilTop);
      shapes.current.set(key, shape);
    }
    if (key !== lastKey.current) {
      // Only a real change of shape re-enables auto-fit; growth inside one stage keeps the user's view.
      if (lastKey.current === null || Math.abs(shape.top - (shapes.current.get(lastKey.current)?.top ?? shape.top)) > 0.01) userMoved.current = false;
      lastKey.current = key;
    }

    // Smooth auto-fit: pot + plant (never smaller than a short plant, so the seed stage isn't a giant pot).
    const fit = p.box.clone();
    if (!shape.box.isEmpty()) fit.union(shape.box);
    fit.max.y = Math.max(fit.max.y, p.soilTop + 0.8);
    const ctl = controls;
    if (ctl && !userMoved.current) {
      const center = fit.getCenter(new THREE.Vector3());
      center.x = 0; center.z = 0; // the pot is the anchor: keep it centred instead of chasing leaf tips
      const dir = camera.position.clone().sub(ctl.target).normalize();
      const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize();
      const up = new THREE.Vector3().crossVectors(dir, right);
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const tanH = tanV * camera.aspect;
      let need = 0.5;
      for (let i = 0; i < 8; i++) {
        const c = new THREE.Vector3(i & 1 ? fit.max.x : fit.min.x, i & 2 ? fit.max.y : fit.min.y, i & 4 ? fit.max.z : fit.min.z).sub(center);
        const z = c.dot(dir);
        need = Math.max(need, z + Math.abs(c.dot(right)) / (tanH * fitWidth), z + Math.abs(c.dot(up)) / (tanV * fitHeight));
      }
      const a = fitted.current ? ease(2.5) : 1;
      fitted.current = true;
      ctl.target.lerp(center, a);
      const dist = camera.position.distanceTo(ctl.target);
      const nextDist = dist + (need - dist) * a;
      camera.position.copy(ctl.target).addScaledVector(dir, nextDist);
      ctl.update();
    }

    // Callout anchors: real points on the plant, chosen in screen space so they stay on it while orbiting.
    if (anchors) {
      gltf.scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      const M = gltf.scene.matrixWorld;
      const proj = (v: THREE.Vector3) => {
        const n = v.clone().applyMatrix4(M).project(camera);
        return new THREE.Vector2((n.x + 1) / 2, (1 - n.y) / 2);
      };
      const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
      const toCam = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2).setY(0).normalize();
      const soilAt = (side: number, front: number, lift = 0) =>
        new THREE.Vector3(0, p.soilTop + lift, 0).addScaledVector(camRight, side * p.soilR).addScaledVector(toCam, front * p.soilR);
      const h = shape.top - p.soilTop;
      const want: Partial<Record<AnchorKey, THREE.Vector2>> = { soil_moisture: proj(soilAt(-0.5, 0.45)) };
      if (h < 0.08 || shape.pts.length < 20) {
        // Seed stage: nothing above the soil yet, so the air sensors point just above it.
        want.temperature = proj(soilAt(-0.35, 0.1, 0.16));
        want.humidity = proj(soilAt(0.4, 0.1, 0.1));
        want.light = proj(soilAt(0.15, 0, 0.24));
      } else {
        // Temperature -> the upper leaves (where heat and cold damage shows), humidity -> the middle leaves
        // (where fungal risk shows), light -> the top of the plant (what the light reaches), soil -> the soil.
        let top: THREE.Vector2 | null = null, topY = -Infinity, left: THREE.Vector2 | null = null, right: THREE.Vector2 | null = null;
        const sum = new THREE.Vector2();
        for (const v of shape.pts) {
          const q = proj(v);
          sum.add(q);
          if (v.y > topY) { topY = v.y; top = q; }
        }
        const mid = sum.divideScalar(shape.pts.length);
        const leaves = shape.leaf.length > 10 ? shape.leaf : shape.pts;
        const onLeaf: THREE.Vector2[] = [];
        for (const v of leaves) {
          const rel = (v.y - p.soilTop) / h;
          const q = proj(v);
          onLeaf.push(q);
          if (rel > 0.55 && (!left || q.x < left.x)) left = q;
          if (rel > 0.3 && rel < 0.75 && (!right || q.x > right.x)) right = q;
        }
        // Pull the edge points a little inward, then snap to the nearest real leaf point, so the dot sits
        // on the foliage instead of on a lone leaf tip or in the air between leaves.
        const snap = (t: THREE.Vector2) => onLeaf.reduce((b, q) => (q.distanceToSquared(t) < b.distanceToSquared(t) ? q : b), onLeaf[0] ?? t);
        want.temperature = snap((left ?? mid).clone().lerp(mid, 0.22));
        want.humidity = snap((right ?? mid).clone().lerp(mid, 0.22));
        want.light = (top ?? mid).clone();
      }
      const out: TwinAnchors["pts"] = {};
      for (const k2 of Object.keys(want) as AnchorKey[]) {
        const w = want[k2]!;
        const cur = screen.current[k2];
        if (!cur) screen.current[k2] = w.clone();
        else cur.lerp(w, ease(8));
        const s2 = screen.current[k2]!;
        out[k2] = [s2.x, s2.y];
      }
      anchors.current = { canvas: gl.domElement, pts: out };
    }
  });

  return <primitive object={gltf.scene} />;
}

export default function PlantViewer3D({
  targetFrame,
  activeStressKeys,
  healthScore,
  title = "3D Twin",
  hint = "Growth-stage model, eased by the Digital Twin Sync Engine",
  fill = false,
  sickness = 0,
  sickKind = "heat",
  anchors,
  fitWidth = 0.5,
  fitHeight = 0.78,
}: {
  targetFrame: number;
  activeStressKeys: Set<string>;
  /** When set, renders a colour-coded (green/yellow/red) glow beneath the plant. */
  healthScore?: number;
  title?: string;
  hint?: string;
  /** Stretch to the parent's full size instead of the fixed 420/480px height. */
  fill?: boolean;
  /** 0-1: leaf yellowing + droop (the Demo tab drives this; the live view uses the health score). */
  sickness?: number;
  sickKind?: SickKind;
  /** Receives the on-screen points the sensor callouts should point at. */
  anchors?: MutableRefObject<TwinAnchors | null>;
  /** Share of the canvas width / height the pot and plant may fill (the side callouts need room). */
  fitWidth?: number;
  fitHeight?: number;
}) {
  const [canvasKey, setCanvasKey] = useState(0);
  const firstStressKey = activeStressKeys.values().next().value as string | undefined;
  const stressColor = firstStressKey ? STRESS_LIGHT_COLOR[firstStressKey] : undefined;

  return (
    <section className={`${styles.panel} ${styles.viewerPanel} ${fill ? styles.viewerFill : ""}`}>
      {(title || hint) && (
        <div className={styles.panelHead}>
          {title && <h2>{title}</h2>}
          {hint && <p className={styles.panelHint}>{hint}</p>}
        </div>
      )}
      <div className={styles.viewerBox}>
        {/* The canvas is absolutely positioned so its size never feeds back into the layout. */}
        <div className={styles.viewerCanvas}>
        <ErrorBoundary fallback={<div className={styles.viewerFallback} role="status">3D view paused. Reconnecting…</div>}>
        <Canvas
          key={canvasKey}
          camera={{ position: [1.75, 1.5, 2.3], fov: 40 }}
          dpr={[1, 1.75]}
          gl={{ alpha: true, powerPreference: "high-performance" }}
          onCreated={({ gl }) => {
            // A GPU reset or too many WebGL contexts kills the canvas after hours: rebuild it instead of leaving it blank.
            gl.domElement.addEventListener("webglcontextlost", (e) => {
              e.preventDefault();
              setTimeout(() => setCanvasKey((k) => k + 1), 800);
            });
          }}
        >
          <ambientLight intensity={0.7} />
          <directionalLight position={[3, 5, 2]} intensity={1.2} />
          <directionalLight position={[-3, 2, -2]} intensity={0.3} />
          {stressColor && <pointLight position={[0, 1.2, 1]} intensity={1.4} color={stressColor} distance={3} />}
          <Suspense fallback={null}>
            <PlantModel
              targetFrame={targetFrame}
              sickness={sickness}
              sickKind={sickKind}
              anchors={anchors}
              fitWidth={fitWidth}
              fitHeight={fitHeight}
            />
            {healthScore !== undefined && <HealthAura healthScore={healthScore} center={[0, 0, 0]} />}
          </Suspense>
          <OrbitControls makeDefault enablePan={false} minDistance={0.4} maxDistance={8} />
        </Canvas>
        </ErrorBoundary>
        </div>
      </div>
    </section>
  );
}
