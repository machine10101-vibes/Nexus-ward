import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  NormalBlending,
  PlaneGeometry,
  type Blending,
  type PointLight,
} from "three";
import { engine } from "@/game/engine";
import { ENEMIES, MAX_BEAMS, MAX_BOLTS, MAX_DECALS, MUZZLE, TOWERS, TOWER_SCALE } from "@/game/config";
import type { Beam, FxEvent } from "@/game/types";
import { FACTION_LOOK } from "./theme";
import { useShader } from "./shader";

/* ---------------------------------------------------------------- colours */

type RGB = [number, number, number];
const _c = new Color();
const rgbCache = new Map<string, RGB>();
/** Linear RGB of a hex colour, cached: effects ask for the same few all day. */
function rgb(hex: string): RGB {
  let v = rgbCache.get(hex);
  if (!v) {
    _c.set(hex);
    v = [_c.r, _c.g, _c.b];
    rgbCache.set(hex, v);
  }
  return v;
}
const WHITE: RGB = [1, 1, 1];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/* -------------------------------------------------------------- particles */

/** What one spawned particle needs to know. */
type Spawn = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  /** Size at birth and at death, world units. */
  s0: number;
  s1: number;
  c: RGB;
  /** Brightness multiplier; past 1 it blooms. */
  k: number;
  /** Fraction of speed lost per second, and downward pull. */
  drag?: number;
  grav?: number;
  /** 0 draws a soft glow; above 0 a streak stretched along its velocity. */
  stretch?: number;
};

const STRIDE = 16;
/**
 * CPU particle pool drawn as one instanced mesh. Live particles are kept
 * packed at the front; a dead one is replaced by the last.
 */
class Particles {
  max: number;
  n = 0;
  d: Float32Array;
  geo: InstancedBufferGeometry;
  aPos: InstancedBufferAttribute;
  aVel: InstancedBufferAttribute;
  aCol: InstancedBufferAttribute;
  aSz: InstancedBufferAttribute;
  /** Instances written this frame, simulated ones first. */
  drawn = 0;

  constructor(max: number) {
    this.max = max;
    this.d = new Float32Array(max * STRIDE);
    const plane = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute("position", plane.attributes.position);
    g.setAttribute("uv", plane.attributes.uv);
    // Room after the pool for sprites drawn for a single frame.
    const cap = max + 320;
    this.aPos = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.aVel = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.aCol = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.aSz = new InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    g.setAttribute("aPos", this.aPos);
    g.setAttribute("aVel", this.aVel);
    g.setAttribute("aCol", this.aCol);
    g.setAttribute("aSz", this.aSz);
    g.instanceCount = 0;
    this.geo = g;
  }

  add(s: Spawn) {
    let i = this.n;
    if (i >= this.max) i = (Math.random() * this.max) | 0;
    else this.n++;
    const d = this.d;
    const o = i * STRIDE;
    d[o] = s.x;
    d[o + 1] = s.y;
    d[o + 2] = s.z;
    d[o + 3] = s.vx;
    d[o + 4] = s.vy;
    d[o + 5] = s.vz;
    d[o + 6] = 0;
    d[o + 7] = s.life;
    d[o + 8] = s.s0;
    d[o + 9] = s.s1;
    d[o + 10] = s.c[0] * s.k;
    d[o + 11] = s.c[1] * s.k;
    d[o + 12] = s.c[2] * s.k;
    d[o + 13] = s.drag ?? 0;
    d[o + 14] = s.grav ?? 0;
    d[o + 15] = s.stretch ?? 0;
  }

  /** Advance, drop the dead, and write the instance buffers. */
  step(dt: number) {
    const d = this.d;
    const pos = this.aPos.array as Float32Array;
    const vel = this.aVel.array as Float32Array;
    const col = this.aCol.array as Float32Array;
    const sz = this.aSz.array as Float32Array;
    let i = 0;
    while (i < this.n) {
      const o = i * STRIDE;
      const age = d[o + 6] + dt;
      if (age >= d[o + 7]) {
        const last = (this.n - 1) * STRIDE;
        if (last !== o) d.copyWithin(o, last, last + STRIDE);
        this.n--;
        continue;
      }
      d[o + 6] = age;
      const damp = Math.max(0, 1 - d[o + 13] * dt);
      d[o + 3] *= damp;
      d[o + 4] = d[o + 4] * damp - d[o + 14] * dt;
      d[o + 5] *= damp;
      d[o] += d[o + 3] * dt;
      d[o + 1] += d[o + 4] * dt;
      d[o + 2] += d[o + 5] * dt;
      // Sparks that fall bounce once and lose most of their go.
      if (d[o + 14] > 0 && d[o + 1] < 0.05 && d[o + 4] < 0) {
        d[o + 1] = 0.05;
        d[o + 4] *= -0.35;
        d[o + 3] *= 0.6;
        d[o + 5] *= 0.6;
      }
      const k = age / d[o + 7];
      const fade = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
      pos[i * 3] = d[o];
      pos[i * 3 + 1] = d[o + 1];
      pos[i * 3 + 2] = d[o + 2];
      vel[i * 3] = d[o + 3];
      vel[i * 3 + 1] = d[o + 4];
      vel[i * 3 + 2] = d[o + 5];
      col[i * 4] = d[o + 10];
      col[i * 4 + 1] = d[o + 11];
      col[i * 4 + 2] = d[o + 12];
      col[i * 4 + 3] = fade;
      sz[i * 2] = d[o + 8] + (d[o + 9] - d[o + 8]) * k;
      sz[i * 2 + 1] = d[o + 15];
      i++;
    }
    this.drawn = this.n;
  }

  /** A sprite for this frame only: bolt heads, beam flares. */
  sprite(x: number, y: number, z: number, size: number, c: RGB, k: number, a = 1) {
    const i = this.drawn;
    if (i >= this.aSz.count) return;
    const pos = this.aPos.array as Float32Array;
    const col = this.aCol.array as Float32Array;
    const sz = this.aSz.array as Float32Array;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    col[i * 4] = c[0] * k;
    col[i * 4 + 1] = c[1] * k;
    col[i * 4 + 2] = c[2] * k;
    col[i * 4 + 3] = a;
    sz[i * 2] = size;
    sz[i * 2 + 1] = 0;
    this.drawn++;
  }

  flush() {
    this.geo.instanceCount = this.drawn;
    this.aPos.needsUpdate = this.aVel.needsUpdate = this.aCol.needsUpdate = this.aSz.needsUpdate = true;
  }
}

const partVert = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aVel;
attribute vec4 aCol;
attribute vec2 aSz;
varying vec2 vUv;
varying vec4 vCol;
varying float vStreak;
void main() {
  vUv = uv;
  vCol = aCol;
  vStreak = step(0.001, aSz.y);
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  vec2 off = position.xy * aSz.x;
  if (aSz.y > 0.001) {
    vec3 vv = (viewMatrix * vec4(aVel, 0.0)).xyz;
    float sp = length(vv.xy);
    vec2 dir = sp > 1e-4 ? vv.xy / sp : vec2(0.0, 1.0);
    float len = aSz.x * (1.0 + aSz.y * sp);
    off = dir * position.x * len + vec2(-dir.y, dir.x) * position.y * aSz.x * 0.4;
  }
  mv.xy += off;
  gl_Position = projectionMatrix * mv;
}
`;
const partFrag = /* glsl */ `
uniform float soft;
varying vec2 vUv;
varying vec4 vCol;
varying float vStreak;
void main() {
  vec2 q = (vUv - 0.5) * 2.0;
  float glow = smoothstep(1.0, 0.0, length(q));
  glow = mix(glow * glow * (1.0 + glow * 1.5), glow, soft);
  float streak = smoothstep(1.0, 0.0, abs(q.y)) * smoothstep(1.0, 0.1, abs(q.x));
  float a = mix(glow, streak * 1.6, vStreak) * vCol.a;
  // Additive pass: colour carries the alpha. Smoke pass: plain alpha.
  gl_FragColor = mix(vec4(vCol.rgb * a, a), vec4(vCol.rgb, a * 0.55), soft);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function ParticleMesh({ pool, blending, order }: { pool: Particles; blending: Blending; order: number }) {
  const soft = blending === NormalBlending ? 1 : 0;
  const mat = useShader(() => ({
    uniforms: { soft: { value: soft } },
    vertexShader: partVert,
    fragmentShader: partFrag,
    transparent: true,
    depthWrite: false,
    blending,
    premultipliedAlpha: soft === 0,
  }));
  return <mesh geometry={pool.geo} material={mat} frustumCulled={false} renderOrder={order} />;
}

/* ----------------------------------------------------------------- decals */

const DSTRIDE = 12;
/** Marks on the ground: shock rings, frost patches, soft pools of light. */
class Decals {
  max: number;
  n = 0;
  d: Float32Array;
  geo: InstancedBufferGeometry;
  aPos: InstancedBufferAttribute;
  aCol: InstancedBufferAttribute;
  aInfo: InstancedBufferAttribute;

  constructor(max: number) {
    this.max = max;
    this.d = new Float32Array(max * DSTRIDE);
    const plane = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute("position", plane.attributes.position);
    g.setAttribute("uv", plane.attributes.uv);
    this.aPos = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aCol = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.aInfo = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    g.setAttribute("aPos", this.aPos);
    g.setAttribute("aCol", this.aCol);
    g.setAttribute("aInfo", this.aInfo);
    g.instanceCount = 0;
    this.geo = g;
  }

  /** kind: 0 ring, 1 frost patch, 2 soft disc. */
  add(kind: number, x: number, z: number, r0: number, r1: number, life: number, c: RGB, k: number, y = 0.07) {
    let i = this.n;
    if (i >= this.max) i = (Math.random() * this.max) | 0;
    else this.n++;
    const d = this.d;
    const o = i * DSTRIDE;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = r0;
    d[o + 4] = r1;
    d[o + 5] = 0;
    d[o + 6] = life;
    d[o + 7] = c[0] * k;
    d[o + 8] = c[1] * k;
    d[o + 9] = c[2] * k;
    d[o + 10] = kind;
    d[o + 11] = Math.random() * 6.28;
  }

  step(dt: number) {
    const d = this.d;
    const pos = this.aPos.array as Float32Array;
    const col = this.aCol.array as Float32Array;
    const info = this.aInfo.array as Float32Array;
    let i = 0;
    while (i < this.n) {
      const o = i * DSTRIDE;
      const age = d[o + 5] + dt;
      if (age >= d[o + 6]) {
        const last = (this.n - 1) * DSTRIDE;
        if (last !== o) d.copyWithin(o, last, last + DSTRIDE);
        this.n--;
        continue;
      }
      d[o + 5] = age;
      const k = age / d[o + 6];
      const kind = d[o + 10];
      // Rings race out and slow; patches spread fast then sit and fade.
      const grow = kind === 1 ? Math.min(1, k * 9) : 1 - Math.pow(1 - k, 3);
      const fade = kind === 1 ? Math.min(1, (1 - k) * 2.5) : 1 - k;
      pos[i * 3] = d[o];
      pos[i * 3 + 1] = d[o + 1];
      pos[i * 3 + 2] = d[o + 2];
      col[i * 4] = d[o + 7];
      col[i * 4 + 1] = d[o + 8];
      col[i * 4 + 2] = d[o + 9];
      col[i * 4 + 3] = fade;
      info[i * 3] = d[o + 3] + (d[o + 4] - d[o + 3]) * grow;
      info[i * 3 + 1] = kind;
      info[i * 3 + 2] = d[o + 11];
      i++;
    }
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aInfo.needsUpdate = true;
  }
}

const decalVert = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aCol;
attribute vec3 aInfo;
varying vec2 vQ;
varying vec4 vCol;
varying vec2 vInfo;
varying float vR;
void main() {
  vQ = position.xy * 2.0;
  vCol = aCol;
  vInfo = aInfo.yz;
  vR = aInfo.x;
  vec3 p = aPos + vec3(position.x, 0.0, -position.y) * aInfo.x * 2.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const decalFrag = /* glsl */ `
varying vec2 vQ;
varying vec4 vCol;
varying vec2 vInfo;
varying float vR;
void main() {
  float d = length(vQ);
  if (d > 1.0) discard;
  float a;
  if (vInfo.x < 0.5) {
    // The band keeps its width on the ground however far the ring has spread.
    float w = clamp(0.07 / vR, 0.004, 0.06);
    float soft = clamp(0.45 / vR, 0.02, 0.4);
    float mid = 1.0 - w * 1.5;
    a = smoothstep(w, 0.0, abs(d - mid)) + smoothstep(soft, 0.0, mid - d) * step(d, mid) * 0.12;
  } else if (vInfo.x < 1.5) {
    float ang = atan(vQ.y, vQ.x) + vInfo.y;
    float rays = pow(abs(sin(ang * 6.0)), 14.0) + pow(abs(sin(ang * 3.0 + 1.0)), 30.0);
    float frost = 0.07 + rays * smoothstep(0.0, 0.5, d) * 0.5 + smoothstep(0.1, 0.0, abs(d - 0.9)) * 0.7;
    a = frost * smoothstep(1.0, 0.82, d);
  } else {
    a = smoothstep(1.0, 0.0, d);
    a *= a;
  }
  a *= vCol.a;
  gl_FragColor = vec4(vCol.rgb * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* ---------------------------------------------------------------- ribbons */

/** Camera-facing strips between two points, rebuilt every frame. */
class Ribbons {
  max: number;
  n = 0;
  geo: InstancedBufferGeometry;
  aA: InstancedBufferAttribute;
  aB: InstancedBufferAttribute;
  aCol: InstancedBufferAttribute;
  aW: InstancedBufferAttribute;

  constructor(max: number) {
    this.max = max;
    const plane = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute("position", plane.attributes.position);
    g.setAttribute("uv", plane.attributes.uv);
    this.aA = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aB = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aCol = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.aW = new InstancedBufferAttribute(new Float32Array(max * 2), 2);
    g.setAttribute("aA", this.aA);
    g.setAttribute("aB", this.aB);
    g.setAttribute("aCol", this.aCol);
    g.setAttribute("aW", this.aW);
    g.instanceCount = 0;
    this.geo = g;
  }

  /** `core` is how much of the width burns white. */
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, c: RGB, k: number, a: number, core = 0.5) {
    const i = this.n;
    if (i >= this.max) return;
    const A = this.aA.array as Float32Array;
    const B = this.aB.array as Float32Array;
    const C = this.aCol.array as Float32Array;
    const W = this.aW.array as Float32Array;
    A[i * 3] = ax;
    A[i * 3 + 1] = ay;
    A[i * 3 + 2] = az;
    B[i * 3] = bx;
    B[i * 3 + 1] = by;
    B[i * 3 + 2] = bz;
    C[i * 4] = c[0] * k;
    C[i * 4 + 1] = c[1] * k;
    C[i * 4 + 2] = c[2] * k;
    C[i * 4 + 3] = a;
    W[i * 2] = w;
    W[i * 2 + 1] = core;
    this.n++;
  }

  flush() {
    this.geo.instanceCount = this.n;
    this.aA.needsUpdate = this.aB.needsUpdate = this.aCol.needsUpdate = this.aW.needsUpdate = true;
  }
}

const ribbonVert = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute vec4 aCol;
attribute vec2 aW;
varying vec2 vUv;
varying vec4 vCol;
varying float vCore;
void main() {
  vUv = uv;
  vCol = aCol;
  vCore = aW.y;
  vec3 a = (viewMatrix * vec4(aA, 1.0)).xyz;
  vec3 b = (viewMatrix * vec4(aB, 1.0)).xyz;
  vec3 p = mix(a, b, uv.y);
  vec3 side = cross(b - a, p);
  float sl = length(side);
  side = sl > 1e-6 ? side / sl : vec3(1.0, 0.0, 0.0);
  p += side * position.x * aW.x;
  gl_Position = projectionMatrix * vec4(p, 1.0);
}
`;
const ribbonFrag = /* glsl */ `
varying vec2 vUv;
varying vec4 vCol;
varying float vCore;
void main() {
  float x = abs(vUv.x - 0.5) * 2.0;
  float halo = pow(1.0 - x, 2.2);
  float core = smoothstep(vCore, vCore * 0.35, x);
  float ends = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
  vec3 col = vCol.rgb * halo + vec3(1.0) * core * 0.85 * max(max(vCol.r, vCol.g), vCol.b);
  float a = ends * vCol.a;
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* ----------------------------------------------------------------- lights */

type Flash = { x: number; y: number; z: number; c: RGB; power: number; life: number; age: number; reach: number };

/* ------------------------------------------------------------------ layer */

/** Small deterministic hash, for lightning that holds its shape between frames. */
function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

type Later = { at: number; run: () => void };

export function FxLayer({ rich }: { rich: boolean }) {
  const sys = useMemo(
    () => ({
      glow: new Particles(rich ? 2600 : 1100),
      smoke: new Particles(rich ? 420 : 160),
      decals: new Decals(160),
      ribbons: new Ribbons(MAX_BOLTS * 2 + MAX_BEAMS * 26 + 64),
      flashes: [] as Flash[],
      later: [] as Later[],
      seen: new Float64Array(MAX_BEAMS).fill(-1),
      marks: new Float32Array(MAX_DECALS),
      clock: 0,
      mist: 0,
    }),
    [rich],
  );
  useEffect(
    () => () => {
      sys.glow.geo.dispose();
      sys.smoke.geo.dispose();
      sys.decals.geo.dispose();
      sys.ribbons.geo.dispose();
    },
    [sys],
  );
  const lights = useRef<(PointLight | null)[]>([]);
  const nLights = rich ? 4 : 2;
  const amount = rich ? 1 : 0.55;

  const decalMat = useShader(() => ({
    uniforms: {},
    vertexShader: decalVert,
    fragmentShader: decalFrag,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  }));
  const ribbonMat = useShader(() => ({
    uniforms: {},
    vertexShader: ribbonVert,
    fragmentShader: ribbonFrag,
    // The strip is built around the view ray, so its winding flips with it.
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  }));

  useFrame((_, rawDt) => {
    const paused = engine.phase === "idle";
    const dt = Math.min(rawDt, 0.05) * (paused ? 1 : engine.speed);
    const { glow, smoke, decals, ribbons, flashes, later } = sys;
    sys.clock += dt;
    const now = sys.clock;

    /* ---- helpers, closed over the pools ---- */
    const count = (n: number) => Math.max(1, Math.round(n * amount));
    const flash = (x: number, y: number, z: number, c: RGB, power: number, life = 0.22, reach = 7) => {
      flashes.push({ x, y, z, c, power, life, age: 0, reach });
      if (flashes.length > 24) flashes.shift();
    };
    /** Sparks thrown outward, optionally biased along a ground direction. */
    const sparks = (n: number, x: number, y: number, z: number, c: RGB, o: { speed: number; life: number; size: number; k?: number; dx?: number; dz?: number; bias?: number; up?: number; grav?: number; drag?: number; stretch?: number }) => {
      for (let i = 0; i < count(n); i++) {
        const th = Math.random() * 6.283;
        const u = Math.random() * 2 - 1;
        const s = Math.sqrt(1 - u * u);
        const sp = o.speed * rnd(0.35, 1);
        const b = o.bias ?? 0;
        glow.add({
          x,
          y,
          z,
          vx: (Math.cos(th) * s + (o.dx ?? 0) * b) * sp,
          vy: (Math.abs(u) * (o.up ?? 1) + 0.15) * sp,
          vz: (Math.sin(th) * s + (o.dz ?? 0) * b) * sp,
          life: o.life * rnd(0.5, 1),
          s0: o.size * rnd(0.7, 1.2),
          s1: o.size * 0.2,
          c,
          k: o.k ?? 2.2,
          drag: o.drag ?? 2.2,
          grav: o.grav ?? 7,
          stretch: o.stretch ?? 0.09,
        });
      }
    };
    /** Soft glowing puffs that drift and swell. */
    const puffs = (n: number, x: number, y: number, z: number, c: RGB, o: { speed: number; life: number; size: number; k?: number; up?: number; pool?: Particles; spread?: number; grow?: number }) => {
      const pool = o.pool ?? glow;
      for (let i = 0; i < count(n); i++) {
        const th = Math.random() * 6.283;
        const sp = o.speed * rnd(0.2, 1);
        const r = (o.spread ?? 0) * Math.random();
        pool.add({
          x: x + Math.cos(th) * r,
          y: y + Math.random() * 0.1,
          z: z + Math.sin(th) * r,
          vx: Math.cos(th) * sp,
          vy: (o.up ?? 0.5) * rnd(0.4, 1),
          vz: Math.sin(th) * sp,
          life: o.life * rnd(0.6, 1),
          s0: o.size * rnd(0.6, 1),
          s1: o.size * (o.grow ?? 2.2),
          c,
          k: o.k ?? 0.9,
          drag: 1.6,
        });
      }
    };
    const ring = (x: number, z: number, r0: number, r1: number, life: number, c: RGB, k = 1.6) => decals.add(0, x, z, r0, r1, life, c, k);

    /* ---- one-shot cues from the simulation ---- */
    const handle = (ev: FxEvent) => {
      const c = rgb(ev.color);
      const { x, y, z } = ev;
      switch (ev.k) {
        case "muzzle": {
          const hot = mix(c, WHITE, 0.55);
          const lv = ev.level ?? 1;
          if (ev.tower === "pulse") {
            glow.add({ x, y, z, vx: ev.dx * 1.5, vy: 0, vz: ev.dz * 1.5, life: 0.09, s0: 0.5 + lv * 0.08, s1: 0.12, c: hot, k: 3.2 });
            sparks(4, x, y, z, c, { speed: 5, life: 0.2, size: 0.07, dx: ev.dx, dz: ev.dz, bias: 1.6, up: 0.4, grav: 3 });
            flash(x, y, z, c, 5, 0.1, 4);
          } else if (ev.tower === "arc") {
            glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.14, s0: 0.75 + lv * 0.1, s1: 0.3, c: hot, k: 2.6 });
            flash(x, y, z, c, 4, 0.12, 4);
          } else if (ev.tower === "frost") {
            glow.add({ x, y, z, vx: 0, vy: 0.5, vz: 0, life: 0.16, s0: 0.8, s1: 0.3, c: hot, k: 2.6 });
            puffs(7, x, y, z, c, { speed: 1.4, life: 0.7, size: 0.26, k: 0.5, up: 1.6 });
            sparks(6, x, y, z, hot, { speed: 4, life: 0.3, size: 0.06, dx: ev.dx, dz: ev.dz, bias: 0.8, up: 1.6, grav: 4 });
            flash(x, y, z, c, 7, 0.16, 5);
          } else if (ev.tower === "rail") {
            glow.add({ x, y, z, vx: ev.dx * 2, vy: 0, vz: ev.dz * 2, life: 0.16, s0: 1.5 + lv * 0.2, s1: 0.3, c: hot, k: 4 });
            sparks(16, x, y, z, hot, { speed: 9, life: 0.35, size: 0.08, dx: ev.dx, dz: ev.dz, bias: 1.8, up: 0.5, grav: 4, stretch: 0.12 });
            // Back-blast and a pressure ring under the barrel.
            puffs(5, x - ev.dx * 1.5, y, z - ev.dz * 1.5, c, { speed: 1.2, life: 0.5, size: 0.3, k: 0.5, up: 0.5 });
            ring(x - ev.dx * 0.9, z - ev.dz * 0.9, 0.2, 1.5, 0.35, c, 1.2);
            flash(x, y, z, c, 16, 0.2, 9);
          } else if (ev.tower === "tesla") {
            glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.16, s0: 1.0 + lv * 0.14, s1: 0.3, c: hot, k: 3 });
            sparks(7, x, y, z, hot, { speed: 3.5, life: 0.22, size: 0.06, up: 0.6, grav: 2 });
            flash(x, y, z, c, 8, 0.14, 6);
          } else if (ev.tower === "flak") {
            // A skyward bark: fire forward and up, smoke left hanging.
            glow.add({ x, y: y + 0.1, z, vx: ev.dx * 2, vy: 1.6, vz: ev.dz * 2, life: 0.1, s0: 0.9 + lv * 0.1, s1: 0.2, c: hot, k: 3.4 });
            sparks(9, x, y, z, hot, { speed: 6, life: 0.24, size: 0.07, dx: ev.dx, dz: ev.dz, bias: 1, up: 2.2, grav: 4 });
            puffs(3, x, y, z, [0.5, 0.5, 0.52], { pool: smoke, speed: 0.6, life: 0.8, size: 0.22, k: 1, up: 0.9 });
            flash(x, y, z, c, 9, 0.12, 5);
          } else if (ev.tower === "bore") {
            glow.add({ x, y, z, vx: ev.dx * 2, vy: 0, vz: ev.dz * 2, life: 0.14, s0: 1.2 + lv * 0.18, s1: 0.3, c: hot, k: 3.6 });
            sparks(14, x, y, z, c, { speed: 7, life: 0.3, size: 0.085, dx: ev.dx, dz: ev.dz, bias: 2, up: 0.4, grav: 6, stretch: 0.1 });
            puffs(4, x, y, z, [0.42, 0.36, 0.33], { pool: smoke, speed: 1.1, life: 0.7, size: 0.24, k: 1, up: 0.6 });
            ring(x - ev.dx * 0.9, z - ev.dz * 0.9, 0.2, 1.1, 0.3, c, 1);
            flash(x, y, z, c, 12, 0.16, 7);
          } else if (ev.tower === "lash") {
            glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.14, s0: 0.62 + lv * 0.08, s1: 0.2, c: hot, k: 2.8 });
            sparks(4, x, y, z, c, { speed: 2.4, life: 0.3, size: 0.055, up: 1, grav: 1 });
            flash(x, y, z, c, 4, 0.12, 4);
          } else if (ev.tower === "mark") {
            glow.add({ x, y, z, vx: ev.dx, vy: 0, vz: ev.dz, life: 0.12, s0: 0.55 + lv * 0.08, s1: 0.1, c: hot, k: 3 });
            sparks(4, x, y, z, c, { speed: 3, life: 0.22, size: 0.055, dx: ev.dx, dz: ev.dz, bias: 1.4, up: 0.5, grav: 1 });
            flash(x, y, z, c, 4, 0.1, 4);
          }
          break;
        }
        case "hit": {
          const hot = mix(c, WHITE, 0.6);
          const s = ev.size;
          if (ev.src === "bolt") {
            glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.12, s0: 0.5 * s, s1: 0.1, c: hot, k: 3 });
            sparks(7, x, y, z, c, { speed: 4.5, life: 0.3, size: 0.065, dx: -ev.dx, dz: -ev.dz, bias: 0.7 });
          } else if (ev.src === "beam") {
            glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.1, s0: 0.42 * s, s1: 0.12, c: hot, k: 2.6 });
            sparks(3, x, y, z, c, { speed: 3.2, life: 0.25, size: 0.05, up: 1.2, grav: 5 });
          } else if (ev.src === "rail") {
            glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.16, s0: 0.9 * s, s1: 0.2, c: hot, k: 3.4 });
            sparks(12, x, y, z, hot, { speed: 8, life: 0.4, size: 0.075, dx: ev.dx, dz: ev.dz, bias: 1.5, stretch: 0.11 });
            flash(x, y, z, c, 8, 0.14, 5);
          } else if (ev.src === "chain") {
            glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.14, s0: 0.7 * s, s1: 0.15, c: hot, k: 3 });
            sparks(6, x, y, z, hot, { speed: 4, life: 0.22, size: 0.055, grav: 2, up: 0.7 });
          } else {
            sparks(5, x, y, z, c, { speed: 3.5, life: 0.25, size: 0.06 });
          }
          break;
        }
        case "blast": {
          // A shell bursting on the ground. The mortar's is ice.
          const r = Math.max(1, ev.size);
          const icy = ev.color === TOWERS.frost.color;
          const hot = mix(c, WHITE, 0.5);
          glow.add({ x, y: 0.35, z, vx: 0, vy: 0, vz: 0, life: 0.2, s0: r * 1.2, s1: r * 0.4, c: hot, k: 1.6 });
          ring(x, z, 0.2, r, 0.42, hot, 2.2);
          // Shards thrown out low, mist that hangs over the patch.
          for (let i = 0; i < count(16); i++) {
            const a = (i / 16) * 6.283 + Math.random() * 0.4;
            const sp = r * rnd(1.8, 3.4);
            glow.add({ x, y: 0.15, z, vx: Math.cos(a) * sp, vy: rnd(1.5, 3.5), vz: Math.sin(a) * sp, life: rnd(0.35, 0.6), s0: 0.1, s1: 0.03, c: hot, k: 2.6, drag: 2.5, grav: 9, stretch: 0.08 });
          }
          puffs(6, x, 0.2, z, c, { speed: r * 1.1, life: 1.1, size: 0.4, k: icy ? 0.14 : 0.3, up: 0.35, spread: r * 0.4, grow: 2.4 });
          flash(x, 0.8, z, c, 14, 0.25, r * 3.2);
          break;
        }
        case "flak": {
          // An airburst: a hard flash, fragments every way, a smoke flower.
          const r = Math.max(0.7, ev.size);
          const hot = mix(c, WHITE, 0.55);
          glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.14, s0: r * 1.5, s1: r * 0.5, c: hot, k: 2.8 });
          for (let i = 0; i < count(22); i++) {
            const th = Math.random() * 6.283;
            const u = Math.random() * 2 - 1;
            const h = Math.sqrt(1 - u * u);
            const sp = r * rnd(3, 6);
            glow.add({ x, y, z, vx: Math.cos(th) * h * sp, vy: u * sp, vz: Math.sin(th) * h * sp, life: rnd(0.18, 0.4), s0: 0.085, s1: 0.02, c: i % 3 ? c : hot, k: 2.8, drag: 3, grav: 4, stretch: 0.09 });
          }
          puffs(6, x, y - 0.1, z, [0.2, 0.19, 0.2], { pool: smoke, speed: r * 0.8, life: 1.1, size: 0.32 * r, k: 1, up: 0.2, grow: 2 });
          flash(x, y, z, c, 12, 0.18, r * 4);
          break;
        }
        case "field": {
          // The pylon's pulse sweeping out to the edge of its reach.
          const r = Math.max(1, ev.size);
          ring(x, z, 0.3, r, 0.55, c, 1.5);
          ring(x, z, 0.2, r * 0.66, 0.4, mix(c, WHITE, 0.5), 0.8);
          glow.add({ x, y: 1.5, z, vx: 0, vy: 0, vz: 0, life: 0.22, s0: 1.1, s1: 0.3, c: mix(c, WHITE, 0.4), k: 2.2 });
          for (let i = 0; i < count(14); i++) {
            const a = Math.random() * 6.283;
            const d = rnd(0.3, r);
            glow.add({ x: x + Math.cos(a) * d, y: 0.1, z: z + Math.sin(a) * d, vx: 0, vy: rnd(0.8, 1.8), vz: 0, life: rnd(0.3, 0.6), s0: 0.08, s1: 0.02, c, k: 2.2, stretch: 0.14 });
          }
          flash(x, 1.5, z, c, 7, 0.25, r * 2.4);
          break;
        }
        case "burst": {
          // Ability and skill bursts from the warden and the hosts.
          const r = Math.min(4.4, Math.max(0.2, ev.size));
          const hot = mix(c, WHITE, 0.45);
          glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.22, s0: r * 0.9, s1: r * 0.3, c: hot, k: 2 });
          sparks(3 + r * 6, x, y, z, c, { speed: 2.4 + r * 1.4, life: 0.4, size: 0.06, grav: 3, up: 0.6 });
          if (r > 0.6) {
            ring(x, z, 0.1, r, 0.4, c, 1.3);
            flash(x, y, z, c, 5 + r * 4, 0.2, 3 + r * 2);
          }
          break;
        }
        case "death": {
          const def = ev.enemy ? ENEMIES[ev.enemy] : undefined;
          const faction = def?.faction ?? "organic";
          const fc = rgb(FACTION_LOOK[faction].glow);
          const s = ev.size;
          const boss = !!def?.boss;
          const blast = (bx: number, by: number, bz: number, m: number) => {
            if (faction === "organic") {
              const gore = rgb("#a11d3a");
              glow.add({ x: bx, y: by, z: bz, vx: 0, vy: 0, vz: 0, life: 0.2, s0: 1.1 * m, s1: 0.2, c: mix(fc, WHITE, 0.3), k: 2.4 });
              sparks(16 * m, bx, by, bz, fc, { speed: 4.2 * Math.sqrt(m), life: 0.75, size: 0.11, k: 2, stretch: 0.03, grav: 9, drag: 1.2 });
              puffs(8 * m, bx, by, bz, gore, { speed: 1.8, life: 0.55, size: 0.3 * Math.sqrt(m), k: 0.7, up: 0.8 });
              decals.add(2, bx, bz, 0.2 * m, 0.75 * m, 1.6, fc, 0.5);
            } else if (faction === "mech") {
              const fire = rgb("#ffb24a");
              glow.add({ x: bx, y: by, z: bz, vx: 0, vy: 0.6, vz: 0, life: 0.24, s0: 1.5 * m, s1: 0.4, c: mix(fire, WHITE, 0.5), k: 3.4 });
              puffs(6 * m, bx, by, bz, fire, { speed: 1.5, life: 0.4, size: 0.4 * Math.sqrt(m), k: 1.8, up: 1.2 });
              sparks(20 * m, bx, by, bz, fire, { speed: 6.5 * Math.sqrt(m), life: 0.9, size: 0.07, k: 2.8, grav: 10, drag: 0.8, stretch: 0.1 });
              sparks(5 * m, bx, by, bz, fc, { speed: 3, life: 0.5, size: 0.09, k: 2.4, grav: 6 });
              puffs(5 * m, bx, by + 0.2, bz, [0.05, 0.05, 0.06], { pool: smoke, speed: 0.8, life: 1.5, size: 0.5 * Math.sqrt(m), k: 1, up: 1.3, grow: 2.4 });
              decals.add(2, bx, bz, 0.3 * m, 0.9 * m, 0.5, fire, 0.9);
            } else {
              const eye = rgb("#7ff0ff");
              glow.add({ x: bx, y: by, z: bz, vx: 0, vy: 0, vz: 0, life: 0.26, s0: 0.3, s1: 1.7 * m, c: mix(fc, WHITE, 0.4), k: 2.4 });
              // Motes spiral up and out as the thing comes apart.
              for (let i = 0; i < count(18 * m); i++) {
                const a = Math.random() * 6.283;
                const sp = rnd(1.5, 4) * Math.sqrt(m);
                glow.add({ x: bx, y: by, z: bz, vx: Math.cos(a) * sp - Math.sin(a) * 2.5, vy: rnd(0.6, 3.2), vz: Math.sin(a) * sp + Math.cos(a) * 2.5, life: rnd(0.5, 1), s0: 0.12, s1: 0.02, c: i % 3 ? fc : eye, k: 2.6, drag: 1.8, grav: -0.6, stretch: 0.05 });
              }
              puffs(6 * m, bx, by, bz, fc, { speed: 1.4, life: 0.6, size: 0.32 * Math.sqrt(m), k: 0.6, up: 0.9 });
              decals.add(2, bx, bz, 0.2 * m, 0.8 * m, 0.9, fc, 0.7);
            }
            ring(bx, bz, 0.15 * m, 0.95 * m + 0.3, 0.4, fc, 1.5);
            flash(bx, by + 0.3, bz, faction === "mech" ? rgb("#ffb24a") : fc, 9 * m, 0.24, 5 + m * 2);
          };
          blast(x, y + 0.1, z, s);
          if (boss) {
            // A boss goes in stages: secondaries across the hull, then the core.
            for (let i = 0; i < 6; i++) {
              const ox = rnd(-0.9, 0.9);
              const oz = rnd(-0.9, 0.9);
              later.push({ at: now + 0.08 + i * 0.09, run: () => blast(x + ox, y + rnd(0.2, 1.2), z + oz, 0.9) });
            }
            later.push({
              at: now + 0.66,
              run: () => {
                blast(x, y + 0.5, z, s * 1.6);
                ring(x, z, 0.4, 5.5, 0.8, fc, 2.2);
                ring(x, z, 0.2, 3.4, 0.55, WHITE, 1.4);
                flash(x, y + 1, z, fc, 46, 0.5, 16);
              },
            });
          }
          break;
        }
        case "spawn": {
          const def = ev.enemy ? ENEMIES[ev.enemy] : undefined;
          const fc = rgb(FACTION_LOOK[def?.faction ?? "organic"].mark);
          ring(x, z, 0.1, 0.6 + ev.size * 0.45, 0.4, fc, 1.4);
          glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.25, s0: 0.5 + ev.size * 0.6, s1: 0.2, c: fc, k: 1.8 });
          sparks(5 + ev.size * 2, x, y, z, fc, { speed: 2.6, life: 0.4, size: 0.06, grav: 1, up: 0.8 });
          break;
        }
        case "wave": {
          const fc = rgb(FACTION_LOOK[engine.map.faction].mark);
          ring(x, z, 0.4, 5, 0.9, fc, 1.8);
          ring(x, z, 0.2, 3, 0.6, WHITE, 1);
          sparks(26, x, 1.3, z, fc, { speed: 6, life: 0.8, size: 0.08, grav: 2.5, up: 0.6 });
          flash(x, 1.5, z, fc, 30, 0.5, 14);
          break;
        }
        case "leak": {
          const s = ev.size;
          ring(x, z, 0.5, 3.2 * s, 0.6, c, 2.2);
          glow.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.3, s0: 2.6 * s, s1: 0.6, c, k: 2.6 });
          sparks(22 * s, x, y, z, c, { speed: 6, life: 0.6, size: 0.08, grav: 6 });
          flash(x, y, z, c, 34 * s, 0.4, 13);
          break;
        }
        case "surge": {
          ring(x, z, 0.6, 30, 1.3, c, 1.6);
          ring(x, z, 0.3, 17, 0.9, WHITE, 1);
          ring(x, z, 0.2, 7, 0.5, c, 2.2);
          glow.add({ x, y: y + 0.6, z, vx: 0, vy: 0, vz: 0, life: 0.35, s0: 1.5, s1: 6.5, c, k: 2 });
          sparks(40, x, y + 0.4, z, c, { speed: 11, life: 0.9, size: 0.09, grav: 3, up: 0.5 });
          flash(x, 3, z, c, 70, 0.6, 30);
          break;
        }
        case "surgehit": {
          const hot = mix(c, WHITE, 0.6);
          glow.add({ x, y: y + 0.2, z, vx: 0, vy: 0, vz: 0, life: 0.22, s0: 1.4 * ev.size, s1: 0.3, c: hot, k: 3.2 });
          sparks(10, x, y + 0.2, z, hot, { speed: 5, life: 0.4, size: 0.065 });
          ring(x, z, 0.1, 1.1 * ev.size, 0.35, c, 1.8);
          decals.add(1, x, z, 0.3, 0.9, 2.2, c, 0.5);
          break;
        }
        case "overclock": {
          for (const t of engine.towers) {
            ring(t.x, t.z, 0.3, 1.7, 0.6, c, 1.8);
            sparks(8, t.x, 0.6, t.z, c, { speed: 3, life: 0.7, size: 0.06, grav: -2.5, up: 1.6, drag: 1 });
          }
          const core = engine.endWorld();
          ring(core.x, core.z, 0.5, 22, 1.1, c, 1.1);
          flash(core.x, 2, core.z, c, 26, 0.5, 20);
          break;
        }
        case "build": {
          ring(x, z, 0.2, 1.5, 0.5, c, 2);
          ring(x, z, 0.1, 0.9, 0.35, WHITE, 1.2);
          sparks(18, x, 0.25, z, c, { speed: 3.4, life: 0.7, size: 0.06, grav: -1.5, up: 2.2, drag: 1.4 });
          puffs(8, x, 0.15, z, [0.5, 0.55, 0.6], { speed: 2, life: 0.5, size: 0.3, k: 0.18, up: 0.3 });
          flash(x, 0.9, z, c, 10, 0.3, 6);
          break;
        }
        case "upgrade": {
          const top = MUZZLE[ev.tower ?? "pulse"].y * TOWER_SCALE + 0.5;
          ring(x, z, 0.2, 1.3, 0.45, c, 2.2);
          later.push({ at: now + 0.12, run: () => ring(x, z, 0.2, 1.7, 0.5, WHITE, 1.3) });
          for (let i = 0; i < count(22); i++) {
            const a = Math.random() * 6.283;
            const r = rnd(0.25, 0.55);
            glow.add({ x: x + Math.cos(a) * r, y: rnd(0.15, 0.5), z: z + Math.sin(a) * r, vx: 0, vy: rnd(1.6, 3.6), vz: 0, life: rnd(0.4, 0.8), s0: 0.09, s1: 0.02, c: mix(c, WHITE, 0.4), k: 2.6, stretch: 0.14 });
          }
          glow.add({ x, y: top * 0.6, z, vx: 0, vy: 1, vz: 0, life: 0.3, s0: 0.6, s1: 1.8, c, k: 1.6 });
          flash(x, top, z, c, 14, 0.35, 7);
          break;
        }
        case "sell": {
          const gold = rgb("#ffd76a");
          ring(x, z, 1.3, 0.25, 0.4, gold, 1.6);
          sparks(20, x, 0.7, z, gold, { speed: 3.2, life: 0.7, size: 0.07, grav: 7, up: 1.4 });
          puffs(8, x, 0.3, z, [0.5, 0.5, 0.55], { speed: 1.6, life: 0.6, size: 0.36, k: 0.16, up: 0.5 });
          break;
        }
        case "won": {
          const cols = [rgb("#58f2cf"), rgb("#ffd76a"), rgb("#c98cff"), rgb("#6cb8ff"), rgb("#ff6b9d")];
          for (let i = 0; i < 9; i++) {
            const ox = rnd(-7, 7);
            const oz = rnd(-5, 5);
            const oy = rnd(3.5, 7);
            const cc = cols[i % cols.length];
            later.push({
              at: now + i * 0.28,
              run: () => {
                glow.add({ x: x + ox, y: oy, z: z + oz, vx: 0, vy: 0, vz: 0, life: 0.3, s0: 2.2, s1: 0.4, c: mix(cc, WHITE, 0.5), k: 3 });
                sparks(46, x + ox, oy, z + oz, cc, { speed: 6.5, life: 1.5, size: 0.09, k: 2.6, grav: 2.2, drag: 1.5, up: 0.2, stretch: 0.07 });
                flash(x + ox, oy, z + oz, cc, 26, 0.4, 16);
              },
            });
          }
          ring(x, z, 0.5, 14, 1.4, cols[0], 1.6);
          break;
        }
      }
    };
    for (const g of engine.decals) {
      const before = sys.marks[g.slot];
      sys.marks[g.slot] = g.alive ? g.ttl : 0;
      // A slot whose clock went up has been handed a new mark.
      if (!g.alive || g.ttl <= before + 1e-6) continue;
      const c = rgb(g.color);
      if (g.kind === "frost") decals.add(1, g.x, g.z, g.size * 0.3, g.size * 0.96, g.maxTtl, c, 0.34);
      else if (g.kind === "scorch") {
        decals.add(2, g.x, g.z, g.size * 0.6, g.size, g.maxTtl, c, 0.4);
        ring(g.x, g.z, 0.3, g.size, 0.5, c, 1.2);
      } else {
        ring(g.x, g.z, 0.2, g.size, Math.min(0.7, g.maxTtl), c, 1.6);
        decals.add(2, g.x, g.z, 0.3, g.size * 0.8, g.maxTtl, c, 0.22);
      }
    }
    const queue = engine.fx;
    for (let i = 0; i < queue.length; i++) handle(queue[i]);
    queue.length = 0;
    for (let i = later.length - 1; i >= 0; i--) {
      if (later[i].at <= now) {
        const job = later[i];
        later.splice(i, 1);
        job.run();
      }
    }

    /* ---- steady emitters ---- */
    sys.mist += dt;
    if (sys.mist > 0.07) {
      sys.mist = 0;
      const boost = engine.time < engine.overclockUntil;
      for (const t of engine.towers) {
        if (boost && Math.random() < 0.5) {
          const a = Math.random() * 6.283;
          glow.add({ x: t.x + Math.cos(a) * 0.45, y: 0.2, z: t.z + Math.sin(a) * 0.45, vx: 0, vy: rnd(1.2, 2.4), vz: 0, life: 0.7, s0: 0.07, s1: 0.02, c: rgb("#ffe9c2"), k: 2.4, stretch: 0.12 });
        }
        if (engine.time < t.sapUntil && Math.random() < 0.6) {
          glow.add({ x: t.x + rnd(-0.4, 0.4), y: rnd(0.9, 1.5), z: t.z + rnd(-0.4, 0.4), vx: 0, vy: -0.9, vz: 0, life: 0.6, s0: 0.09, s1: 0.02, c: rgb("#c084fc"), k: 2.2, stretch: 0.1 });
        }
        if (t.type === "tesla" && t.aiming && Math.random() < 0.3) {
          const y = (MUZZLE.tesla.y + (t.level - 1) * MUZZLE.tesla.lift) * TOWER_SCALE;
          sparks(1, t.x, y, t.z, rgb("#d9c8ff"), { speed: 2.2, life: 0.2, size: 0.05, grav: 1, up: 0.2 });
        }
        if (t.type === "frost" && Math.random() < 0.12) {
          puffs(1, t.x, 1.05, t.z, rgb("#a5e9ff"), { speed: 0.3, life: 0.9, size: 0.16, k: 0.22, up: 0.5 });
        }
      }
      for (const e of engine.enemies) {
        if (!e.alive) continue;
        if (engine.time < e.slowUntil && Math.random() < 0.35) {
          glow.add({ x: e.x + rnd(-0.25, 0.25) * e.scale, y: e.y + rnd(0, 0.4) * e.scale, z: e.z + rnd(-0.25, 0.25) * e.scale, vx: 0, vy: -0.4, vz: 0, life: 0.6, s0: 0.07, s1: 0.02, c: rgb("#c8f2ff"), k: 2 });
        }
        if (e.boss && Math.random() < 0.5) {
          const fc = rgb(FACTION_LOOK[ENEMIES[e.type].faction].glow);
          glow.add({ x: e.x + rnd(-0.6, 0.6), y: rnd(0.2, 1.6), z: e.z + rnd(-0.6, 0.6), vx: 0, vy: rnd(0.5, 1.2), vz: 0, life: 0.8, s0: 0.09, s1: 0.02, c: fc, k: 2 });
        }
      }
    }

    glow.step(dt);
    smoke.step(dt);
    decals.step(dt);
    smoke.flush();

    /* ---- projectiles and beams, redrawn from the simulation each frame ---- */
    ribbons.n = 0;
    for (const b of engine.bolts) {
      if (!b.alive) continue;
      const c = rgb(b.color);
      if (b.kind === "shell") {
        // The engine flies shells straight; lob them on screen.
        const k = Math.min(1, Math.hypot(b.x - b.sx, b.z - b.sz) / b.dist0);
        const lift = 4 * (0.7 + b.dist0 * 0.16) * k * (1 - k) * (b.airOnly ? 0.35 : 1);
        // A shell following through past its aim point dips; keep it above the ground.
        const y = Math.max(0.12, b.y + lift);
        glow.sprite(b.x, y, b.z, 0.62 + b.level * 0.06, c, 1.5);
        glow.sprite(b.x, y, b.z, 0.26, WHITE, 2.4);
        if (Math.random() < 0.9) {
          glow.add({ x: b.x, y, z: b.z, vx: rnd(-0.3, 0.3), vy: rnd(-0.2, 0.3), vz: rnd(-0.3, 0.3), life: 0.45, s0: 0.2, s1: 0.04, c, k: 1.1, drag: 1 });
        }
      } else {
        const inv = 1 / (b.speed || 1);
        // The warden's rounds run longer and hotter than a battery's.
        const len = b.fromHero ? 1.0 : b.mark ? 0.45 : 0.62 + b.level * 0.1;
        const tc = b.brand ? mix(c, [1, 0.8, 0.45], 0.55) : c;
        ribbons.add(b.x - b.vx * inv * len, b.y - b.vy * inv * len, b.z - b.vz * inv * len, b.x, b.y, b.z, b.fromHero ? 0.26 : 0.2, tc, b.fromHero ? 2.8 : 2.2, 1, 0.3);
        glow.sprite(b.x, b.y, b.z, b.fromHero ? 0.46 : 0.34, mix(tc, WHITE, 0.5), 2.6);
        // A spotter dart trails its own reticle.
        if (b.mark) glow.sprite(b.x, b.y, b.z, 0.62, c, 0.9);
      }
    }
    for (const b of engine.beams) {
      if (!b.alive) {
        continue;
      }
      const c = rgb(b.color);
      const k = Math.max(0, b.ttl / b.maxTtl);
      const fresh = sys.seen[b.slot] !== b.seed;
      if (fresh) sys.seen[b.slot] = b.seed;
      drawBeam(b, c, k, fresh, now);
    }
    function drawBeam(b: Beam, c: RGB, k: number, fresh: boolean, t: number) {
      const dx = b.x2 - b.x1;
      const dy = b.y2 - b.y1;
      const dz = b.z2 - b.z1;
      const len = Math.hypot(dx, dy, dz) || 1;
      if (b.style === "lance") {
        const w = b.width * (2.2 + Math.sin(t * 90) * 0.35) * (0.6 + 0.4 * k);
        ribbons.add(b.x1, b.y1, b.z1, b.x2, b.y2, b.z2, w * 2.4, c, 1.5, k, 0.32);
        glow.sprite(b.x2, b.y2, b.z2, 0.5 + k * 0.3, mix(c, WHITE, 0.5), 2.4, k);
        glow.sprite(b.x1, b.y1, b.z1, 0.42, c, 2, k);
      } else if (b.style === "rail") {
        // A hard white lance that thins to a glowing wake.
        const w = b.width * (0.5 + 1.3 * k * k);
        ribbons.add(b.x1, b.y1, b.z1, b.x2, b.y2, b.z2, w * 2, c, 1.3 + k * 1.6, Math.min(1, k * 1.6), 0.2 + 0.3 * k);
        if (fresh) {
          const hot = mix(c, WHITE, 0.5);
          const steps = Math.round(len * 3.2 * amount);
          for (let i = 0; i < steps; i++) {
            const f = Math.random();
            const a = Math.random() * 6.283;
            glow.add({
              x: b.x1 + dx * f,
              y: b.y1 + dy * f,
              z: b.z1 + dz * f,
              vx: Math.cos(a) * 0.6,
              vy: Math.sin(a) * 0.6 + 0.2,
              vz: Math.cos(a * 1.7) * 0.6,
              life: rnd(0.35, 0.85),
              s0: 0.11,
              s1: 0.02,
              c: i % 3 ? c : hot,
              k: 2.4,
              drag: 1.5,
            });
          }
        }
      } else {
        // Lightning: a jagged path that re-strikes several times while it lives.
        const strike = Math.floor(t * 26) + b.seed * 13;
        const surge = b.style === "surge";
        const segs = surge ? 11 : Math.max(4, Math.min(9, Math.round(len * 2.2)));
        const jit = (surge ? 0.36 : 0.2) * Math.min(1, len * 0.4);
        const w = (surge ? 0.3 : 0.2) * (0.55 + 0.45 * k);
        const path = (salt: number, amp: number, width: number, bright: number, from = 0, to = 1) => {
          let px = b.x1 + dx * from;
          let py = b.y1 + dy * from;
          let pz = b.z1 + dz * from;
          for (let i = 1; i <= segs; i++) {
            const f = from + ((to - from) * i) / segs;
            const edge = i === segs ? 0 : 1;
            const nx = b.x1 + dx * f + (hash(strike + salt + i * 3.1) - 0.5) * 2 * amp * edge;
            const ny = b.y1 + dy * f + (hash(strike + salt + i * 5.7) - 0.5) * 2 * amp * edge;
            const nz = b.z1 + dz * f + (hash(strike + salt + i * 9.3) - 0.5) * 2 * amp * edge;
            ribbons.add(px, py, pz, nx, ny, nz, width, c, bright, k, 0.3);
            px = nx;
            py = ny;
            pz = nz;
          }
        };
        path(0, jit, w, 2);
        path(40, jit * 1.4, w * 0.5, 1.1);
        if (surge) path(90, jit * 1.7, w * 0.4, 0.9, 0.35, 0.85);
        glow.sprite(b.x2, b.y2, b.z2, (surge ? 1.3 : 0.6) * (0.5 + 0.5 * k), mix(c, WHITE, 0.55), 2.6, k);
        if (!surge) glow.sprite(b.x1, b.y1, b.z1, 0.5, c, 2, k);
      }
    }
    glow.flush();
    ribbons.flush();

    /* ---- flashes drive a few pooled lights ---- */
    for (let i = flashes.length - 1; i >= 0; i--) {
      flashes[i].age += dt;
      if (flashes[i].age >= flashes[i].life) flashes.splice(i, 1);
    }
    // Strongest flashes get the lights.
    flashes.sort((a, b) => b.power * (1 - b.age / b.life) - a.power * (1 - a.age / a.life));
    for (let i = 0; i < nLights; i++) {
      const l = lights.current[i];
      if (!l) continue;
      const f = flashes[i];
      if (!f) {
        l.intensity = 0;
        continue;
      }
      const k = 1 - f.age / f.life;
      l.position.set(f.x, f.y + 0.4, f.z);
      l.color.setRGB(f.c[0], f.c[1], f.c[2]);
      l.intensity = f.power * k * k;
      l.distance = f.reach;
    }
  });

  return (
    <group>
      <mesh geometry={sys.decals.geo} material={decalMat} frustumCulled={false} renderOrder={5} />
      <ParticleMesh pool={sys.smoke} blending={NormalBlending} order={20} />
      <mesh geometry={sys.ribbons.geo} material={ribbonMat} frustumCulled={false} renderOrder={21} />
      <ParticleMesh pool={sys.glow} blending={AdditiveBlending} order={22} />
      {Array.from({ length: nLights }, (_, i) => (
        <pointLight
          key={i}
          ref={(el) => {
            lights.current[i] = el;
          }}
          intensity={0}
          distance={8}
          decay={1.6}
        />
      ))}
    </group>
  );
}
