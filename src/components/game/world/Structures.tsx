import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  type Group,
  type PointLight,
} from "three";
import { engine } from "@/game/engine";
import { box, cyl, hdr, merge, MAT, oct, tor, tube } from "../kit";
import { useShader } from "../shader";

const PI = Math.PI;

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
    const ribs = Array.from({length: 12}, (_,i) => {
      const a = Math.PI * i / 11;
      return box(0.3,0.24,0.47,{p:[1.48*Math.cos(a),cy+1.48*Math.sin(a),0],r:[0,0,a],c:"#46556a",c2:"#b8bcca"});
    });
    const hull = merge([
      ...ribs,
      // Twin buttresses and copper locks wrap both sides of the portal.
      ...[-1,1].flatMap(side=>[
        box(0.46,0.28,1.12,{p:[side*1.64,0.16,0],c:"#152436",c2:"#88643e"}),
        box(0.24,1.89,0.65,{p:[side*1.79,1.12,0],r:[0,0,side*0.11],c:"#182737",c2:"#61758e"}),
        ...[0,1,2,3].map(i=>box(0.36,0.105,0.73,{p:[side*(1.86-i*0.035),0.55+i*0.345,0],
          r:[0,0,side*0.11],c:"#965532",c2:"#f8c56e"})),
        oct(0.22,{p:[side*1.68,2.16,0],s:[0.86,1.36,1],c:"#29394a",c2:"#f1bc79"}),
      ]),
      ...ribs.flatMap((_,i)=>{
        const a=PI*i/11;
        return [-1,1].map(face=>cyl(0.079,0.084,0.08,8,
          {p:[1.48*Math.cos(a),cy+1.48*Math.sin(a),face*0.245],r:[PI/2,0,0],c:"#cc9157"}));
      }),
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
      tor(1.64,0.055,{p:[0,0.12,0],r:[PI/2,0,0]},5,36),
      tor(1.85,0.023,{p:[0,0.12,0],r:[PI/2,0,0]},5,36),
      ...[-1,1].flatMap(side => [
        box(0.08,2.3,0.08,{p:[side*1.62,1.35,0]}),
        ...[-1,1].map(face=>box(0.045,1.52,0.045,
          {p:[side*1.79,1.15,face*0.337],r:[0,0,side*0.11]})),
        oct(0.16,{p:[side*1.62,2.65,0]}),
      ]),
      tor(R - 0.2, 0.055, { p: [0, cy, 0], c: "#ffffff" }, 4, 48),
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
      cyl(0.245,0.277,0.029,12,{p:[0,0.143,0],c:"#17293c",c2:"#293750"}),
      ...studs.flatMap((_,i)=>{
        const a=i*PI/3+PI/6;
        const detail = (r:number,y:number): [number,number,number] => [Math.cos(a)*r,y,Math.sin(a)*r];
        return [
          box(0.142,0.124,0.205,{p:detail(0.602,0.083),r:[0,-a,0],c:"#252d39",c2:"#9cacbf"}),
          box(0.077,0.055,0.145,{p:detail(0.62,0.162),r:[0,-a,0],c:"#b36b36",c2:"#f5c16e"}),
          cyl(0.031,0.03,0.014,6,{p:detail(0.62,0.195),c:"#333e49"}),
          box(0.132,0.019,0.177,{p:detail(0.408,0.143),r:[0,-a,0],c:"#718097"}),
        ];
      }),
    ]);
    const ring = merge([
      box(0.39,0.018,0.068,{p:[0,0.161,0]}),
      box(0.068,0.018,0.39,{p:[0,0.161,0]}),
      tor(0.555, 0.038, { p: [0, 0.145, 0], r: [PI / 2, 0, PI / 6], c: "#ffffff" }, 4, 6),
      tor(0.3, 0.018, { p: [0, 0.145, 0], r: [PI / 2, 0, PI / 6], c: "#ffffff" }, 4, 6),
    ]);
    const column = merge([tube(0.31, 0.54, 0.55, 6, { p: [0, 0.43, 0], r: [0, PI / 6, 0], c: "#ffffff", c2: "#000000" })]);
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
    const build = engine.phase === "build" ? 1 : 0.6;
    hdr(color, (1.25 + Math.sin(t * 2.0) * 0.25) * build, mats.idle.color);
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
