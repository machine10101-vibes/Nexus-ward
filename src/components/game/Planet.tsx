import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  LinearFilter,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Group,
  type Mesh,
  type Texture,
} from "three";
import type { MapId } from "@/game/types";
import { TEXTURES } from "./theme";
import { useShader } from "./shader";

/* The planet art is a painted, lit disc rather than a wrap-around map. Its
 * middle is flat enough to project onto each axis of the sphere and blend, which
 * keeps the painted detail with no seam or pole pinch. Light, cloud, night glow
 * and air are then computed, so the terminator stays put while the world turns. */

const NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec3(17.1, 3.7, 9.2);
    a *= 0.5;
  }
  return s;
}
float fbm3(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec3(17.1, 3.7, 9.2);
    a *= 0.5;
  }
  return s;
}
`;

const planetVert = /* glsl */ `
varying vec3 vObj;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vObj = normalize(position);
  vWorldN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const planetFrag = /* glsl */ `
uniform sampler2D mapA;
uniform sampler2D mapB;
uniform float mixAB;
uniform vec3 sunDir;
uniform vec3 atmo;
uniform vec3 glowTint;
uniform vec3 cloudTint;
uniform vec3 glowW;
uniform vec2 glowRange;
uniform float cloudAmt;
uniform float spec;
uniform float time;
uniform float detail;
varying vec3 vObj;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${NOISE}

vec3 triplanar(sampler2D t, vec3 n) {
  vec3 w = pow(abs(n), vec3(6.0));
  w /= (w.x + w.y + w.z);
  float S = 0.215;
  vec2 ux = vec2(n.z * sign(n.x), n.y) * S + vec2(0.50, 0.53);
  vec2 uy = vec2(n.x, n.z * sign(n.y)) * S + vec2(0.47, 0.49);
  vec2 uz = vec2(-n.y, n.x * sign(n.z)) * S + vec2(0.53, 0.47);
  return texture2D(t, ux).rgb * w.x + texture2D(t, uy).rgb * w.y + texture2D(t, uz).rgb * w.z;
}

mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float cloudField(vec3 p) {
  vec3 q = p;
  q.xz = rot(time * 0.012) * q.xz;
  vec3 warp = vec3(fbm3(q * 2.1 + 7.0), fbm3(q * 2.1 + 19.0), fbm3(q * 2.1 + 31.0)) - 0.5;
  float bands = fbm3(vec3(q.x * 1.4, q.y * 5.0, q.z * 1.4) + warp * 1.6);
  float puffs = fbm(q * 3.4 + warp * 1.9 + vec3(0.0, time * 0.006, 0.0));
  return mix(puffs, bands, 0.35);
}

void main() {
  vec3 n = normalize(vObj);
  vec3 N = normalize(vWorldN);
  vec3 V = normalize(cameraPosition - vWorldPos);

  vec3 tex = triplanar(mapA, n);
  if (mixAB > 0.001) tex = mix(tex, triplanar(mapB, n), mixAB);

  // Break up the three-fold repeat of the projection with broad tone variation.
  float macro = fbm3(n * 2.3 + 4.0);
  vec3 albedo = pow(tex, vec3(0.92)) * (0.82 + macro * 0.6);

  float glow = smoothstep(glowRange.x, glowRange.y, dot(tex, glowW));
  float lum = dot(tex, vec3(0.299, 0.587, 0.114));

  float ndl = dot(N, sunDir);
  float day = smoothstep(-0.16, 0.42, ndl);
  float lambert = max(ndl, 0.0);

  float c = cloudField(n);
  float cloud = smoothstep(0.5, 0.74, c) * cloudAmt;
  // Clouds throw a soft shadow, offset towards the sun.
  vec3 sunObj = normalize(n + (sunDir - N * ndl) * 0.05);
  float shade = smoothstep(0.5, 0.74, cloudField(sunObj)) * cloudAmt * detail;

  vec3 col = albedo * (0.035 + lambert * 1.55) * (1.0 - shade * 0.5);

  // Low, still water catches the sun.
  float wet = smoothstep(0.2, 0.06, lum) * (1.0 - glow);
  vec3 H = normalize(sunDir + V);
  col += vec3(1.0, 0.96, 0.9) * pow(max(dot(N, H), 0.0), 240.0) * wet * spec * 0.8 * day * (1.0 - cloud);

  // Living light: rivers, forges and rift seams burn on the night side.
  float flicker = 0.85 + 0.15 * sin(time * 1.7 + macro * 40.0);
  vec3 emis = glowTint * glow * flicker * mix(1.5, 0.3, day);
  emis += tex * glow * 0.3;
  col += emis * (1.0 - cloud * 0.85);

  // Cloud deck, lit by the sun and tinted at the terminator.
  vec3 cloudCol = cloudTint * (0.03 + lambert * 1.35);
  cloudCol += atmo * 0.2 * smoothstep(-0.25, 0.05, ndl) * smoothstep(0.5, 0.0, ndl);
  col = mix(col, cloudCol, cloud);

  // Corrugated auroral curtains follow magnetic latitude on the dark limb.
  if (detail > 0.5) {
    float latitude = abs(n.y + (macro - 0.5) * 0.26);
    float curtain = exp(-32.0 * abs(latitude - 0.64));
    float rays = 0.5 + 0.5 * sin(dot(n.xz, vec2(81., 53.)) + macro * 22.0 + time * 0.48);
    col += mix(atmo, cloudTint, 0.22) * curtain * (0.26 + rays * 0.54) * (1.0 - day);
    // Fine relief on the leeward side of broken cloud banks.
    col += cloudTint * max(cloud - shade, 0.0) * (0.24 + 0.64 * day);
  }

  // Air seen edge-on.
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  col += atmo * fres * (0.1 + 1.25 * day);
  col += atmo * 0.14 * smoothstep(-0.3, 0.0, ndl) * smoothstep(0.38, 0.0, ndl);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const haloVert = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/* Air beyond the limb. The glow depends on how close the view ray passes to
 * the surface, so it is smooth whatever the mesh resolution. */
const haloFrag = /* glsl */ `
uniform vec3 center;
uniform float radius;
uniform vec3 sunDir;
uniform vec3 atmo;
uniform float power;
varying vec3 vWorldPos;
void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorldPos - ro);
  vec3 oc = center - ro;
  float tca = dot(oc, rd);
  vec3 pc = ro + rd * tca;
  float b = length(pc - center);
  float h = max(b - radius, 0.0) / radius;
  float glow = exp(-h * 26.0) * 0.9 + exp(-h * 7.0) * 0.22;
  glow *= smoothstep(0.32, 0.12, h);
  vec3 ln = normalize(pc - center);
  float lit = smoothstep(-0.45, 0.35, dot(ln, sunDir));
  float fwd = pow(max(dot(rd, sunDir), 0.0), 5.0);
  vec3 col = atmo * glow * (0.05 + lit * 1.15 + fwd * 1.6) * power;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ringVert = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorldPos;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/* Debris ring: banded, lit by the sun, and crossed by the planet's shadow. */
const ringFrag = /* glsl */ `
uniform vec3 center;
uniform float radius;
uniform vec3 sunDir;
uniform vec3 tint;
uniform vec2 span;
uniform float opacity;
uniform float time;
varying vec3 vLocal;
varying vec3 vWorldPos;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(h1(i), h1(i + 1.0), f);
}
void main() {
  float r = length(vLocal.xy);
  float t = (r - span.x) / (span.y - span.x);
  if (t < 0.0 || t > 1.0) discard;
  float bands = n1(t * 9.0) * 0.55 + n1(t * 31.0) * 0.3 + n1(t * 97.0) * 0.15;
  float gaps = smoothstep(0.28, 0.4, n1(t * 5.3 + 2.0));
  float edge = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.82, t);
  float ang = atan(vLocal.y, vLocal.x);
  float grain = 0.85 + 0.15 * n1(ang * 60.0 + r * 40.0 + time * 0.2);
  vec3 p = vWorldPos - center;
  float along = dot(p, sunDir);
  float off = length(p - sunDir * along);
  float shadow = along < 0.0 ? smoothstep(radius * 0.92, radius * 1.06, off) : 1.0;
  float a = bands * gaps * edge * grain * opacity;
  vec3 col = tint * (0.25 + bands * 0.9) * (0.08 + shadow * 1.1);
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

type PlanetStyle = {
  atmo: string;
  glow: string;
  cloud: string;
  glowW: [number, number, number];
  glowRange: [number, number];
  cloudAmt: number;
  spec: number;
  halo: number;
};

export const PLANET_STYLE: Record<MapId, PlanetStyle> = {
  mycelion: {
    atmo: "#3fe3c4",
    glow: "#38ffd6",
    cloud: "#dffff4",
    glowW: [-1.0, 0.6, 0.8],
    glowRange: [0.42, 0.85],
    cloudAmt: 0.72,
    spec: 0.7,
    halo: 1.0,
  },
  forge: {
    atmo: "#ff8438",
    glow: "#ff6a18",
    cloud: "#2a1c16",
    glowW: [1.0, 0.3, -1.25],
    glowRange: [0.6, 0.98],
    cloudAmt: 0.58,
    spec: 0.05,
    halo: 0.85,
  },
  aegis: {
    atmo: "#74cdf5",
    glow: "#52ecff",
    cloud: "#eaf5ff",
    glowW: [-1.2, 0.5, 0.9],
    glowRange: [0.36, 0.8],
    cloudAmt: 0.5,
    spec: 0.3,
    halo: 0.95,
  },
};

/** Accent pair used by menu props that circle a world. */
export const PLANET_PALETTE: Record<MapId, { atmo: string; ring: string }> = {
  mycelion: { atmo: "#3fe3c4", ring: "#2fd0a8" },
  forge: { atmo: "#ff8438", ring: "#ff9a4a" },
  aegis: { atmo: "#74cdf5", ring: "#9adfff" },
};

const MAP_IDS: MapId[] = ["mycelion", "forge", "aegis"];
const MAP_INDEX: Record<MapId, number> = { mycelion: 0, forge: 1, aegis: 2 };

function prep(tex: Texture) {
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = false;
  tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
}

export function usePlanetMaps() {
  const maps = useTexture(MAP_IDS.map(TEXTURES.planet)) as Texture[];
  useLayoutEffect(() => {
    maps.forEach(prep);
  }, [maps]);
  return maps;
}
useTexture.preload(MAP_IDS.map(TEXTURES.planet));

const _c = new Color();
const _v = new Vector3();

export function PlanetGlobe({
  id,
  radius = 2.35,
  spin = 0.08,
  sun = [0.8, 0.32, 0.5],
  detail = 1,
  tilt = 0.32,
}: {
  id: MapId;
  radius?: number;
  spin?: number;
  /** Direction towards the sun, world space. */
  sun?: [number, number, number];
  /** 0 drops the cloud-shadow pass for small, distant bodies. */
  detail?: number;
  tilt?: number;
}) {
  const maps = usePlanetMaps();
  const root = useRef<Group>(null);
  const planet = useRef<Mesh>(null);
  const shown = useRef<MapId>(id);
  const fade = useRef(1);

  const mats = useMemo(() => {
    const st = PLANET_STYLE[id];
    const sunDir = new Vector3(...sun).normalize();
    return {
      planet: {
        mapA: { value: maps[MAP_INDEX[id]] },
        mapB: { value: maps[MAP_INDEX[id]] },
        mixAB: { value: 0 },
        sunDir: { value: sunDir },
        atmo: { value: new Color(st.atmo) },
        glowTint: { value: new Color(st.glow) },
        cloudTint: { value: new Color(st.cloud) },
        glowW: { value: new Vector3(...st.glowW) },
        glowRange: { value: new Vector2(...st.glowRange) },
        cloudAmt: { value: st.cloudAmt },
        spec: { value: st.spec },
        time: { value: 0 },
        detail: { value: detail },
      },
      halo: {
        center: { value: new Vector3() },
        radius: { value: radius },
        sunDir: { value: sunDir },
        atmo: { value: new Color(st.atmo) },
        power: { value: st.halo },
      },
    };
    // Built once; the frame loop steers every value from here on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maps]);
  const planetMat = useShader(() => ({ uniforms: mats.planet, vertexShader: planetVert, fragmentShader: planetFrag }), [mats]);
  const haloMat = useShader(
    () => ({
      uniforms: mats.halo,
      vertexShader: haloVert,
      fragmentShader: haloFrag,
      side: BackSide,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
    [mats],
  );
  const u = { planet: planetMat.uniforms, halo: haloMat.uniforms };

  useFrame((state, dt) => {
    const p = u.planet;
    p.time.value = state.clock.elapsedTime;
    p.sunDir.value.set(sun[0], sun[1], sun[2]).normalize();
    // Cross-fade the surface when the selected world changes.
    if (shown.current !== id) {
      if (fade.current >= 1) {
        p.mapA.value = maps[MAP_INDEX[shown.current]];
        p.mapB.value = maps[MAP_INDEX[id]];
        fade.current = 0;
      }
      fade.current = Math.min(1, fade.current + dt * 1.7);
      p.mixAB.value = fade.current * fade.current * (3 - 2 * fade.current);
      if (fade.current >= 1) {
        shown.current = id;
        p.mapA.value = maps[MAP_INDEX[id]];
        p.mixAB.value = 0;
      }
    }
    const st = PLANET_STYLE[id];
    const k = 1 - Math.exp(-dt * 3.2);
    p.atmo.value.lerp(_c.set(st.atmo), k);
    p.glowTint.value.lerp(_c.set(st.glow), k);
    p.cloudTint.value.lerp(_c.set(st.cloud), k);
    p.glowW.value.lerp(_v.set(st.glowW[0], st.glowW[1], st.glowW[2]), k);
    p.glowRange.value.x += (st.glowRange[0] - p.glowRange.value.x) * k;
    p.glowRange.value.y += (st.glowRange[1] - p.glowRange.value.y) * k;
    p.cloudAmt.value += (st.cloudAmt - p.cloudAmt.value) * k;
    p.spec.value += (st.spec - p.spec.value) * k;
    u.halo.atmo.value.copy(p.atmo.value);
    u.halo.power.value += (st.halo - u.halo.power.value) * k;
    if (planet.current) planet.current.rotation.y += dt * spin;
    if (root.current) {
      root.current.getWorldPosition(u.halo.center.value);
      root.current.getWorldScale(_v);
      u.halo.radius.value = radius * _v.x;
    }
  });

  return (
    <group ref={root}>
      <group rotation={[tilt, 0, tilt * 0.5]}>
        <mesh ref={planet} material={planetMat}>
          <sphereGeometry args={[radius, 96, 64]} />
        </mesh>
      </group>
      <mesh scale={1.34} renderOrder={2} material={haloMat}>
        <sphereGeometry args={[radius, 48, 32]} />
      </mesh>
    </group>
  );
}

/** Banded debris ring around a world. Sits in the planet's local frame. */
export function PlanetRing({
  radius,
  inner = 1.42,
  outer = 2.25,
  tint,
  sun = [0.8, 0.32, 0.5],
  opacity = 0.8,
}: {
  radius: number;
  inner?: number;
  outer?: number;
  tint: string;
  sun?: [number, number, number];
  opacity?: number;
}) {
  const ref = useRef<Mesh>(null);
  const mat = useShader(() => ({
    uniforms: {
      center: { value: new Vector3() },
      radius: { value: radius },
      sunDir: { value: new Vector3(...sun).normalize() },
      tint: { value: new Color(tint) },
      span: { value: new Vector2(radius * inner, radius * outer) },
      opacity: { value: opacity },
      time: { value: 0 },
    },
    vertexShader: ringVert,
    fragmentShader: ringFrag,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
  }));
  const uniforms = mat.uniforms;
  useFrame((state, dt) => {
    uniforms.time.value = state.clock.elapsedTime;
    uniforms.tint.value.lerp(_c.set(tint), 1 - Math.exp(-dt * 3));
    uniforms.opacity.value += (opacity - uniforms.opacity.value) * (1 - Math.exp(-dt * 3));
    uniforms.sunDir.value.set(sun[0], sun[1], sun[2]).normalize();
    if (ref.current) {
      ref.current.getWorldPosition(uniforms.center.value);
      ref.current.getWorldScale(_v);
      uniforms.radius.value = radius * _v.x;
      ref.current.rotation.z += dt * 0.01;
    }
  });
  return (
    <mesh ref={ref} renderOrder={3} material={mat}>
      <ringGeometry args={[radius * inner, radius * outer, 128, 1]} />
    </mesh>
  );
}
