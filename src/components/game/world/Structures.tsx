import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  type Group,
  type Mesh,
  type PointLight,
} from "three";
import { engine } from "@/game/engine";
import { box, cyl, hdr, merge, MAT, oct, tor, tube } from "../kit";
import { useShader } from "../shader";

const PI = Math.PI;

const HEX = /* glsl */ `
float hexEdge(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - hC.xy * s, p - (hC.zw + 0.5) * s);
  vec2 q = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
  q = abs(q);
  return 0.5 - max(dot(q, s * 0.5), q.x);
}
`;

/* ------------------------------------------------------------ nexus core */

const shieldVert = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vO;
void main() {
  vO = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const shieldFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float health;
uniform float hit;
varying vec3 vN;
varying vec3 vV;
varying vec3 vO;
${HEX}
void main() {
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
  vec3 n = normalize(vO);
  vec2 uv = vec2(atan(n.z, n.x) * 3.2, n.y * 5.2);
  float e = hexEdge(uv * 1.6);
  float cells = smoothstep(0.06, 0.0, e);
  float sweep = smoothstep(0.25, 0.0, abs(fract(n.y * 0.5 - time * 0.22) - 0.5)) * 0.6;
  float ripple = hit * smoothstep(0.35, 0.0, abs(n.y + 1.0 - (1.0 - hit) * 2.4));
  float a = fres * (0.35 + health * 0.5) + cells * (0.1 + sweep * 0.5 + hit * 0.8) * (0.4 + health * 0.6) + ripple;
  a *= 0.85 + 0.15 * sin(time * 2.0);
  vec3 col = color * (1.0 + cells * 0.8 + ripple * 2.0 + hit);
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const beamVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const beamFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float power;
varying vec2 vUv;
void main() {
  float rise = fract(vUv.y * 3.0 - time * 0.6);
  float bands = 0.7 + 0.3 * smoothstep(0.0, 0.2, rise) * smoothstep(1.0, 0.6, rise);
  float a = pow(1.0 - vUv.y, 1.6) * bands * power;
  gl_FragColor = vec4(color * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const _col = new Color();
const DANGER = new Color("#ff4a3a");

/** The thing being defended: a caged crystal under a hex shield. */
export function NexusCore({ color, maxLives }: { color: string; maxLives: number }) {
  const crystal = useRef<Mesh>(null);
  const inner = useRef<Mesh>(null);
  const ringA = useRef<Mesh>(null);
  const ringB = useRef<Mesh>(null);
  const ringC = useRef<Mesh>(null);
  const shieldRef = useRef<Mesh>(null);
  const light = useRef<PointLight>(null);
  const seen = useRef({ lives: -1, hit: 0 });

  const geo = useMemo(() => {
    const claws = [];
    const lights = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2 + PI / 4;
      const x = Math.cos(a);
      const z = Math.sin(a);
      claws.push(box(0.34, 0.3, 0.44, { p: [x * 1.02, 0.36, z * 1.02], r: [0, -a, 0], c: "#3c4651" }));
      claws.push(box(0.16, 1.15, 0.26, { p: [x * 0.98, 0.98, z * 0.98], r: [z * 0.2, -a, -x * 0.2], c: "#aeb9c4", c2: "#e2e8ee" }));
      claws.push(box(0.12, 0.8, 0.2, { p: [x * 0.74, 1.86, z * 0.74], r: [z * 0.62, -a, -x * 0.62], c: "#cfd7de", c2: "#8792a0" }));
      claws.push(box(0.2, 0.14, 0.3, { p: [x * 0.86, 1.52, z * 0.86], r: [0, -a, 0], c: "#4a5560" }));
      lights.push(box(0.03, 0.8, 0.08, { p: [x * 0.89, 1.0, z * 0.89], r: [z * 0.2, -a, -x * 0.2], c: "#ffffff" }));
    }
    const hull = merge([
      cyl(1.32, 1.52, 0.16, 8, { p: [0, 0.08, 0], c: "#1d232a", c2: "#333c46" }),
      cyl(1.08, 1.22, 0.14, 8, { p: [0, 0.23, 0], c: "#4a5560", c2: "#7c8794" }),
      cyl(0.34, 0.5, 0.26, 8, { p: [0, 0.43, 0], c: "#2a323b", c2: "#aeb9c4" }),
      ...claws,
    ]);
    const glow = merge([
      tor(1.14, 0.022, { p: [0, 0.31, 0], r: [PI / 2, 0, 0], c: "#ffffff" }, 4, 8),
      cyl(0.27, 0.27, 0.02, 8, { p: [0, 0.57, 0], c: "#ffffff" }),
      ...lights,
    ]);
    return { hull, glow };
  }, []);

  const glowMat = useMemo(() => new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), []);
  const crystalMat = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  const ringMat = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  const shield = useShader(() => ({
    uniforms: { color: { value: new Color(color) }, time: { value: 0 }, health: { value: 1 }, hit: { value: 0 } },
    vertexShader: shieldVert,
    fragmentShader: shieldFrag,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    premultipliedAlpha: true,
  }));
  const beam = useShader(() => ({
    uniforms: { color: { value: new Color(color) }, time: { value: 0 }, power: { value: 0.5 } },
    vertexShader: beamVert,
    fragmentShader: beamFrag,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    premultipliedAlpha: true,
  }));

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const s = seen.current;
    if (s.lives < 0) s.lives = engine.lives;
    if (engine.lives < s.lives) s.hit = 1;
    s.lives = engine.lives;
    s.hit = Math.max(0, s.hit - dt * 1.4);
    const health = maxLives ? Math.min(1, engine.lives / maxLives) : 1;
    const danger = health < 0.35 ? 0.55 + 0.45 * Math.sin(t * 7) : 0;
    _col.set(color).lerp(DANGER, Math.max(danger, s.hit * 0.9));
    const pulse = 1 + Math.sin(t * 2.2) * 0.12;
    glowMat.color.copy(_col).multiplyScalar(1.5 + s.hit * 2);
    crystalMat.color.copy(_col).multiplyScalar((1.5 + health * 0.9) * pulse);
    ringMat.color.copy(_col).multiplyScalar(1.6);
    shield.uniforms.color.value.copy(_col);
    shield.uniforms.time.value = t;
    shield.uniforms.health.value = health;
    shield.uniforms.hit.value = s.hit;
    beam.uniforms.color.value.copy(_col);
    beam.uniforms.time.value = t;
    beam.uniforms.power.value = 0.28 + health * 0.3 + s.hit;
    if (crystal.current) {
      crystal.current.rotation.y = t * 0.5;
      crystal.current.position.y = 1.36 + Math.sin(t * 1.3) * 0.06;
    }
    if (inner.current) {
      inner.current.rotation.y = -t * 1.1;
      inner.current.position.y = 1.36 + Math.sin(t * 1.3) * 0.06;
      inner.current.scale.setScalar(pulse);
    }
    if (ringA.current) ringA.current.rotation.set(PI / 2 + Math.sin(t * 0.7) * 0.35, t * 0.9, 0);
    if (ringB.current) ringB.current.rotation.set(t * 0.6, 0, PI / 3 + t * 0.4);
    if (ringC.current) ringC.current.rotation.z = -t * 0.25;
    if (shieldRef.current) shieldRef.current.scale.setScalar(1 + Math.sin(t * 1.4) * 0.015 + s.hit * 0.06);
    if (light.current) {
      light.current.color.copy(_col);
      light.current.intensity = 38 * pulse + s.hit * 90;
    }
  });

  return (
    <group>
      <mesh geometry={geo.hull} material={MAT.armor} castShadow receiveShadow />
      <mesh geometry={geo.glow} material={glowMat} />
      <mesh ref={crystal} position={[0, 1.36, 0]} material={crystalMat} scale={[0.66, 1.25, 0.66]}>
        <octahedronGeometry args={[0.44, 0]} />
      </mesh>
      <mesh ref={inner} position={[0, 1.36, 0]}>
        <octahedronGeometry args={[0.2, 0]} />
        <meshBasicMaterial color={hdr("#ffffff", 2.6)} toneMapped={false} />
      </mesh>
      <mesh ref={ringA} position={[0, 1.36, 0]} material={ringMat}>
        <torusGeometry args={[0.86, 0.02, 6, 48]} />
      </mesh>
      <mesh ref={ringB} position={[0, 1.36, 0]} material={ringMat}>
        <torusGeometry args={[0.7, 0.014, 6, 40]} />
      </mesh>
      <mesh ref={ringC} position={[0, 0.34, 0]} rotation={[PI / 2, 0, 0]} material={ringMat}>
        <torusGeometry args={[1.62, 0.012, 4, 8]} />
      </mesh>
      <mesh ref={shieldRef} position={[0, 1.2, 0]} material={shield} renderOrder={6}>
        <sphereGeometry args={[1.62, 40, 24, 0, PI * 2, 0, PI * 0.62]} />
      </mesh>
      <mesh position={[0, 9.6, 0]} material={beam} renderOrder={5}>
        <cylinderGeometry args={[0.05, 0.3, 16, 12, 1, true]} />
      </mesh>
      <pointLight ref={light} position={[0, 2.1, 0]} intensity={38} distance={15} decay={1.8} color={color} />
    </group>
  );
}

/* ----------------------------------------------------------- spawn gate */

const vortexVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv - 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const vortexFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float surge;
varying vec2 vUv;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float r = length(vUv) * 2.0;
  if (r > 1.0) discard;
  float a = atan(vUv.y, vUv.x);
  float swirl = a + (1.0 - r) * 5.0 - time * 1.6;
  float arms = 0.5 + 0.5 * sin(swirl * 3.0 + n(vec2(r * 6.0, time * 0.7)) * 3.0);
  float grain = n(vec2(swirl * 2.0, r * 9.0 - time * 2.4));
  float core = smoothstep(0.55, 0.0, r);
  float rim = smoothstep(0.7, 1.0, r) * smoothstep(1.0, 0.94, r);
  float v = arms * grain * (0.35 + r * 0.9) + rim * 1.4 + core * (0.25 + surge * 1.5);
  v *= 0.75 + surge * 0.9;
  vec3 col = mix(color, vec3(1.0), core * 0.6 + rim * 0.2) * v * 1.5;
  float alpha = clamp(v * 0.9 + core * 0.4, 0.0, 1.0) * smoothstep(1.0, 0.96, r);
  gl_FragColor = vec4(col * alpha, alpha * 0.85);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Where the incursion arrives: a ring standing across the road. */
export function SpawnGate({ color, yaw }: { color: string; yaw: number }) {
  const spin = useRef<Group>(null);
  const spin2 = useRef<Group>(null);
  const light = useRef<PointLight>(null);
  const seen = useRef({ gen: -1, surge: 0 });

  const geo = useMemo(() => {
    const R = 1.3;
    const cy = 1.28;
    const hull = merge([
      tor(R, 0.15, { p: [0, cy, 0], r: [0, 0, -PI * 0.36], c: "#20252b", c2: "#59636e" }, 7, 14, PI * 0.72),
      tor(R, 0.15, { p: [0, cy, 0], r: [0, 0, PI * 0.64], c: "#20252b", c2: "#59636e" }, 7, 14, PI * 0.72),
      box(0.7, 0.5, 0.9, { p: [R + 0.06, 0.25, 0], c: "#161a1f", c2: "#333b44" }),
      box(0.7, 0.5, 0.9, { p: [-R - 0.06, 0.25, 0], c: "#161a1f", c2: "#333b44" }),
      box(0.3, 0.95, 0.42, { p: [R + 0.2, 0.9, 0], r: [0, 0, 0.14], c: "#333b44" }),
      box(0.3, 0.95, 0.42, { p: [-R - 0.2, 0.9, 0], r: [0, 0, -0.14], c: "#333b44" }),
      box(0.56, 0.26, 0.5, { p: [0, cy + R + 0.05, 0], c: "#333b44" }),
      cyl(0.05, 0.05, 0.7, 6, { p: [0, cy + R + 0.5, 0], c: "#59636e" }),
    ]);
    const glow = merge([
      tor(R - 0.2, 0.025, { p: [0, cy, 0], c: "#ffffff" }, 4, 48),
      box(0.06, 0.3, 0.92, { p: [R - 0.3, 0.3, 0], c: "#ffffff" }),
      box(0.06, 0.3, 0.92, { p: [-R + 0.3, 0.3, 0], c: "#ffffff" }),
      oct(0.08, { p: [0, cy + R + 0.92, 0], c: "#ffffff" }),
    ]);
    const segs = [];
    for (let i = 0; i < 6; i++) {
      segs.push(tor(R + 0.3, 0.035, { r: [0, 0, (i / 6) * PI * 2], c: "#ffffff" }, 4, 6, PI * 0.2));
    }
    const segs2 = [];
    for (let i = 0; i < 3; i++) {
      segs2.push(tor(R + 0.46, 0.02, { r: [0, 0, (i / 3) * PI * 2], c: "#ffffff" }, 4, 10, PI * 0.42));
    }
    return { hull, glow, segs: merge(segs), segs2: merge(segs2), cy, R };
  }, []);

  const glowMat = useMemo(() => new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), []);
  const vortex = useShader(() => ({
    uniforms: { color: { value: new Color(color) }, time: { value: 0 }, surge: { value: 0 } },
    vertexShader: vortexVert,
    fragmentShader: vortexFrag,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    premultipliedAlpha: true,
  }));

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const s = seen.current;
    if (s.gen !== engine.spawnGen) {
      if (s.gen >= 0) s.surge = 1;
      s.gen = engine.spawnGen;
    }
    s.surge = Math.max(0, s.surge - dt * 2.2);
    const active = engine.phase === "combat" ? 1 : 0.45;
    if (spin.current) spin.current.rotation.z = t * (0.5 + active);
    if (spin2.current) spin2.current.rotation.z = -t * 0.35;
    vortex.uniforms.time.value = t;
    vortex.uniforms.surge.value = s.surge;
    vortex.uniforms.color.value.set(color).multiplyScalar(0.55 + active * 0.6);
    glowMat.color.set(color).multiplyScalar(0.9 + active * 0.9 + s.surge * 1.5);
    if (light.current) light.current.intensity = 16 + active * 18 + s.surge * 50;
  });

  return (
    <group rotation={[0, yaw, 0]}>
      <mesh geometry={geo.hull} material={MAT.metal} castShadow receiveShadow />
      <mesh geometry={geo.glow} material={glowMat} />
      <group position={[0, geo.cy, 0]}>
        <group ref={spin}>
          <mesh geometry={geo.segs} material={glowMat} />
        </group>
        <group ref={spin2}>
          <mesh geometry={geo.segs2} material={glowMat} />
        </group>
        <mesh material={vortex} renderOrder={4}>
          <planeGeometry args={[geo.R * 2 - 0.3, geo.R * 2 - 0.3]} />
        </mesh>
      </group>
      <pointLight ref={light} position={[0, 1.4, 0.4]} intensity={20} distance={11} decay={1.8} color={color} />
    </group>
  );
}

/* ------------------------------------------------------------------ pads */

const padGeo = (() => {
  let cache: ReturnType<typeof build> | null = null;
  function build() {
    const studs = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2 + PI / 6;
      studs.push(box(0.09, 0.06, 0.09, { p: [Math.cos(a) * 0.6, 0.11, Math.sin(a) * 0.6], r: [0, -a, 0], c: "#7d8894" }));
    }
    const hull = merge([
      cyl(0.62, 0.7, 0.1, 6, { p: [0, 0.05, 0], c: "#14181d", c2: "#2b333c" }),
      cyl(0.52, 0.58, 0.05, 6, { p: [0, 0.115, 0], c: "#3a444f", c2: "#55616d" }),
      ...studs,
    ]);
    const ring = merge([
      tor(0.555, 0.017, { p: [0, 0.145, 0], r: [PI / 2, 0, PI / 6], c: "#ffffff" }, 4, 6),
      tor(0.2, 0.012, { p: [0, 0.145, 0], r: [PI / 2, 0, PI / 6], c: "#ffffff" }, 4, 6),
    ]);
    const column = merge([tube(0.5, 0.56, 1.7, 6, { p: [0, 1.0, 0], r: [0, PI / 6, 0], c: "#000000", c2: "#ffffff" })]);
    return { hull, ring, column };
  }
  return () => (cache ??= build());
})();

/** Shared pad glow states, so 20-odd pads cost three materials. */
export function usePadMaterials(color: string) {
  const mats = useMemo(() => {
    const idle = new MeshBasicMaterial({ toneMapped: false });
    const hot = new MeshBasicMaterial({ toneMapped: false });
    const used = new MeshBasicMaterial({ toneMapped: false });
    const column = new MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      transparent: true,
      opacity: 0.5,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    return { idle, hot, used, column };
  }, []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const build = engine.phase === "build" ? 1 : 0.55;
    hdr(color, (0.55 + Math.sin(t * 2.0) * 0.14) * build, mats.idle.color);
    hdr(color, 2.1 + Math.sin(t * 6.0) * 0.25, mats.hot.color);
    hdr(color, 0.32, mats.used.color);
    hdr(color, 1.3, mats.column.color);
    mats.column.opacity = 0.32 + Math.sin(t * 4) * 0.08;
  });
  return mats;
}

export function HexPad({
  mats,
  state,
}: {
  mats: ReturnType<typeof usePadMaterials>;
  state: "idle" | "hot" | "used";
}) {
  const g = padGeo();
  return (
    <group>
      <mesh geometry={g.hull} material={MAT.metal} castShadow receiveShadow />
      <mesh geometry={g.ring} material={mats[state]} />
      {state === "hot" ? <mesh geometry={g.column} material={mats.column} /> : null}
      {/* Generous invisible target so pads are easy to hit on touch screens. */}
      <mesh position={[0, 0.3, 0]} visible={false}>
        <cylinderGeometry args={[0.8, 0.8, 0.7, 8]} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------ range ring */

const rangeVert = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const rangeFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float radius;
varying vec2 vP;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float px = 1.0 / radius;
  float edge = smoothstep(1.0 - px * 0.1, 1.0 - px * 0.04, r) * smoothstep(1.0, 1.0 - px * 0.015, r);
  float a = atan(vP.y, vP.x);
  float dash = step(0.5, fract(a * 14.0 / 6.2832 * 2.0 + time * 0.25));
  float inner = smoothstep(1.0 - px * 0.34, 1.0 - px * 0.3, r) * smoothstep(1.0 - px * 0.24, 1.0 - px * 0.28, r) * dash;
  float fill = pow(r, 3.0) * 0.09;
  float sweep = smoothstep(0.12, 0.0, abs(fract(r - time * 0.3) - 0.5)) * 0.05 * r;
  float al = edge * 0.9 + inner * 0.45 + fill + sweep;
  gl_FragColor = vec4(color * al, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Reach of a battery, drawn on the ground. */
export function RangeRing({ radius, color }: { radius: number; color: string }) {
  const mat = useShader(() => ({
    uniforms: { color: { value: new Color(color) }, time: { value: 0 }, radius: { value: radius } },
    vertexShader: rangeVert,
    fragmentShader: rangeFrag,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  }));
  useFrame((state) => {
    mat.uniforms.time.value = state.clock.elapsedTime;
    mat.uniforms.color.value.set(color);
    mat.uniforms.radius.value = radius;
  });
  return (
    <mesh rotation={[-PI / 2, 0, 0]} position={[0, 0.16, 0]} scale={radius} renderOrder={7} material={mat}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
