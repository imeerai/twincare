"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const BRAND_BLUE = "#7dd4e8"; // the logo's light blue

/** Soft white radial-gradient texture, tinted per material. Built once. */
function useRadialTexture(): THREE.Texture {
  return useMemo(() => {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.5, "rgba(255,255,255,0.45)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);
}

/** Red (stressed) -> yellow (warning) -> green (healthy), by health_score 0-100. */
function healthColor(score: number): THREE.Color {
  const clamped = THREE.MathUtils.clamp(score, 0, 100);
  const a = new THREE.Color("#c9463f"); // 0
  const b = new THREE.Color("#e0b84a"); // 50
  const c = new THREE.Color("#3fa15e"); // 100
  if (clamped <= 50) return a.clone().lerp(b, clamped / 50);
  return b.clone().lerp(c, (clamped - 50) / 50);
}

const flat = { transparent: true, depthWrite: false } as const;

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }";
// Soft-edged disc filled with a slowly swirling brand-green / light-blue / health-colour gradient.
const FRAG = `
varying vec2 vUv;
uniform float uTime; uniform vec3 uHealth; uniform vec3 uGreen; uniform vec3 uBlue; uniform float uSick;
void main(){
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float swirl = 0.5 + 0.5 * sin(a * 2.0 - uTime * 0.7 + r * 3.0);
  float swirl2 = 0.5 + 0.5 * sin(a * 3.0 + uTime * 0.5 - r * 5.0);
  vec3 col = mix(uGreen, uBlue, swirl);
  col = mix(col, uHealth, uSick * (0.75 + 0.25 * swirl2));
  float edge = smoothstep(1.0, 0.45, r);
  float hole = smoothstep(0.12, 0.4, r);
  float pulse = 0.85 + 0.15 * sin(uTime * 1.2 - r * 6.0);
  gl_FragColor = vec4(col, edge * hole * pulse * 0.9);
}`;

/**
 * Grounding for the plant: a dark contact shadow plus a soft, slowly swirling
 * gradient glow (brand green -> light blue, tinted by health_score). No hard rings.
 */
export default function HealthAura({
  healthScore,
  center,
  radius = 0.8,
}: {
  healthScore: number;
  center: [number, number, number];
  radius?: number;
}) {
  const texture = useRadialTexture();
  const target = useMemo(() => healthColor(healthScore), [healthScore]);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uHealth: { value: new THREE.Color("#3fa15e") },
      uGreen: { value: new THREE.Color("#2fae7a") },
      uBlue: { value: new THREE.Color(BRAND_BLUE) },
      uSick: { value: 0 },
    }),
    [],
  );

  useFrame(({ clock }, delta) => {
    // write through the live material: R3F hands the shader its own copy of the `uniforms` prop
    const u = matRef.current?.uniforms ?? uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uHealth.value.lerp(target, Math.min(1, delta * 2));
    // healthy (>=80) keeps the brand green/blue glow; below that it turns to the health colour
    const sick = THREE.MathUtils.clamp((80 - healthScore) / 25, 0, 1);
    u.uSick.value += (sick - u.uSick.value) * Math.min(1, delta * 2);
  });

  // Local z is "up" once the group lies flat. It sits just under the saucer's base (y -0.024) so it
  // never shares a depth with the saucer (that z-fighting shimmered as a flicker under the pot).
  return (
    <group position={[center[0], -0.03, center[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh renderOrder={1}>
        <circleGeometry args={[radius * 0.7, 48]} />
        <meshBasicMaterial {...flat} map={texture} color="#0b2a1a" opacity={0.3} />
      </mesh>
      <mesh position={[0, 0, 0.002]} renderOrder={2}>
        <circleGeometry args={[radius, 96]} />
        <shaderMaterial ref={matRef} vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}
