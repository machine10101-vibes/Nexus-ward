import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  type BufferGeometry,
  type Group,
  type Mesh,
  type PointLight,
} from "three";
import { KEEP_RADIUS } from "@/game/foundry";
import { engine } from "@/game/engine";
import { BASES, BASE_GUN_REACH, BASE_SNARE_REACH } from "@/game/config";
import { useGameStore } from "@/game/store";
import type { BaseClass } from "@/game/types";
import { MAT, box, cone, cyl, dome, lathe, merge, oct, sph, strut, tor, type V3 } from "../kit";
import { useShader } from "../shader";

const PI = Math.PI;
const TAU = PI * 2;

export type KeepProps = {
  cls: BaseClass;
  plate?: number;
  snare?: number;
  gun?: number;
  mantle?: number;
  mantleReady?: boolean;
  /** 0..1 integrity left. */
  health: number;
  /** Counts breaches; each change sends a ripple over the shield. */
  hitGen?: number;
  /** Something is nearly at the gates. */
  approach?: boolean;
  showReach?: boolean;
  /** The column of light that finds the keep from anywhere. */
  beacon?: boolean;
};

type Parts = {
  hull: BufferGeometry;
  glow: BufferGeometry;
  /** Turns slowly about the core. */
  orbit: BufferGeometry;
  orbitGlow: BufferGeometry;
  mat: "flesh" | "armor" | "stone";
  /** Height the core floats at. */
  core: number;
};

/* ---------------------------------------------------------------- hulls */

/** A bulb of armoured petals cupping a seed, rooted into the four lanes. */
function organic(): Parts {
  const shell = "#1c4a3c";
  const shell2 = "#3f8a68";
  const bone = "#d9e8c4";
  const lit = "#ffffff";
  const hull: BufferGeometry[] = [
    lathe(
      [
        [1.55, 0],
        [1.42, 0.18],
        [1.0, 0.34],
        [0.62, 0.42],
        [0.44, 0.72],
        [0.3, 0.8],
      ],
      14,
      { c: "#0f2a22", c2: shell },
    ),
  ];
  const glow: BufferGeometry[] = [tor(1.03, 0.022, { p: [0, 0.345, 0], r: [PI / 2, 0, 0], c: lit }, 4, 36)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + PI / 8;
    const x = Math.sin(a);
    const z = Math.cos(a);
    const tall = i % 2 === 0;
    const top = tall ? 2.05 : 1.5;
    const p0: V3 = [x * 0.7, 0.3, z * 0.7];
    const p1: V3 = [x * 1.22, 0.9, z * 1.22];
    const p2: V3 = [x * (tall ? 0.95 : 1.14), top, z * (tall ? 0.95 : 1.14)];
    hull.push(
      strut(p0, p1, 0.2, 0.26, 5, shell, shell2),
      strut(p1, p2, 0.26, 0.05, 5, shell2, "#7fc79c"),
      cone(0.05, 0.3, 5, { p: [p2[0] * 0.93, p2[1] + 0.1, p2[2] * 0.93], r: [-z * 0.35, 0, x * 0.35], c: bone }),
    );
    glow.push(sph(0.06, { p: [x * 1.36, 0.93, z * 1.36], c: lit }, 8, 6));
    if (tall) glow.push(sph(0.045, { p: [p2[0] * 0.9, p2[1] + 0.29, p2[2] * 0.9], c: lit }, 6, 5));
  }
  // Roots running out to meet the lanes.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    const x = Math.sin(a);
    const z = Math.cos(a);
    hull.push(strut([x * 1.1, 0.24, z * 1.1], [x * 1.95, 0.04, z * 1.95], 0.2, 0.04, 6, shell, "#0f2a22"));
    hull.push(dome(0.2, { p: [x * 1.55, 0.02, z * 1.55], s: [1, 0.8, 1], c: shell2 }, 8, 4));
    glow.push(sph(0.045, { p: [x * 1.55, 0.2, z * 1.55], c: lit }, 6, 5));
  }
  const orbit: BufferGeometry[] = [];
  const orbitGlow: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    orbitGlow.push(sph(0.045, { p: [Math.sin(a) * 0.78, Math.sin(a * 3) * 0.14, Math.cos(a) * 0.78], c: lit }, 6, 5));
    orbit.push(cone(0.035, 0.16, 5, { p: [Math.sin(a + PI / 6) * 0.82, 0, Math.cos(a + PI / 6) * 0.82], r: [PI, 0, 0], c: bone }));
  }
  // Veined bracts grow between the original seed ribs.
  for (let i = 0; i < 8; i++) {
    const a = TAU * i / 8;
    const point = (r: number, y: number, sway = 0): V3 => [Math.sin(a+sway)*r,y,Math.cos(a+sway)*r];
    const high = i % 2 === 1;
    hull.push(
      sph(0.39, {p:point(1.25,0.65), r:[0,a,0], s:[1,1.13,0.76], c:"#12342c",c2:"#369965"},10,7),
      strut(point(1.32,0.43),point(1.52,1.28),0.16,0.085,6,"#226048","#87bd71"),
      oct(0.365,{p:point(1.49,1.17),r:[0,a,0],s:[0.96,high?1.8:1.23,0.39],c:"#722044",c2:"#ff9366"}),
      oct(0.25,{p:point(1.62,1.22),r:[0,a,0],s:[0.73,high?2.02:1.53,0.31],c:"#bf365b",c2:"#ffc167"}),
    );
    glow.push(strut(point(1.69,0.98),point(1.65,high?1.59:1.45),0.024,0.013,5,lit));
    for (const side of [-1,1]) {
      hull.push(strut(point(1.46,0.68),point(1.51,1.39,side*0.19),0.066,0.008,5,shell2,bone));
    }
    if (high) orbit.push(oct(0.12,{p:point(0.74,0.42),s:[0.74,2.2,0.76],c:"#b82b62",c2:"#ffc775"}));
  }
  return { hull: merge(hull), glow: merge(glow), orbit: merge(orbit), orbitGlow: merge(orbitGlow), mat: "flesh", core: 1.45 };
}

/** An eight-sided foundry bastion: buttresses, stacks and a caged reactor. */
function mech(): Parts {
  const dark = "#1d1a18";
  const iron = "#4a403a";
  const plate = "#a8998a";
  const hazard = "#d8903a";
  const lit = "#ffffff";
  const hull: BufferGeometry[] = [
    cyl(1.5, 1.66, 0.2, 8, { p: [0, 0.1, 0], r: [0, PI / 8, 0], c: dark, c2: iron }),
    cyl(1.14, 1.3, 0.3, 8, { p: [0, 0.34, 0], r: [0, PI / 8, 0], c: iron, c2: "#6d5f54" }),
    cyl(0.56, 0.74, 0.34, 8, { p: [0, 0.65, 0], c: dark, c2: iron }),
    cyl(0.62, 0.62, 0.07, 16, { p: [0, 0.84, 0], c: hazard }),
  ];
  const glow: BufferGeometry[] = [
    tor(1.17, 0.025, { p: [0, 0.5, 0], r: [PI / 2, 0, PI / 8], c: lit }, 4, 8),
    cyl(0.4, 0.4, 0.02, 12, { p: [0, 0.885, 0], c: lit }),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    const x = Math.sin(a);
    const z = Math.cos(a);
    hull.push(
      box(0.5, 0.5, 0.62, { p: [x * 1.36, 0.42, z * 1.36], r: [0, a, 0], c: dark, c2: iron }),
      box(0.4, 0.2, 0.5, { p: [x * 1.34, 0.75, z * 1.34], r: [0.3, a, 0], c: plate }),
      cyl(0.13, 0.17, 1.1, 8, { p: [x * 1.34, 1.2, z * 1.34], c: iron, c2: plate }),
      cyl(0.17, 0.17, 0.1, 8, { p: [x * 1.34, 1.78, z * 1.34], c: dark }),
      strut([x * 1.25, 1.35, z * 1.25], [x * 0.62, 0.9, z * 0.62], 0.055, 0.075, 5, plate),
      box(0.1, 0.06, 0.66, { p: [x * 1.63, 0.2, z * 1.63], r: [0, a + PI / 2, 0], c: hazard }),
    );
    glow.push(cyl(0.1, 0.1, 0.02, 8, { p: [x * 1.34, 1.84, z * 1.34], c: lit }));
    glow.push(box(0.04, 0.5, 0.04, { p: [x * 1.49, 1.15, z * 1.49], c: lit }));
  }
  const orbit: BufferGeometry[] = [tor(0.82, 0.045, { r: [PI / 2, 0, 0], c: plate }, 5, 32)];
  const orbitGlow: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    orbit.push(box(0.2, 0.16, 0.14, { p: [Math.sin(a) * 0.82, 0, Math.cos(a) * 0.82], r: [0, a, 0], c: hazard }));
    orbitGlow.push(box(0.08, 0.06, 0.02, { p: [Math.sin(a) * 0.9, 0, Math.cos(a) * 0.9], r: [0, a, 0], c: lit }));
  }
  // Hinged blast doors, clamped exhaust stacks and a rotating pressure band.
  for (let i=0; i<4; i++) {
    const a = i*PI/2;
    const side = a+PI/4;
    const p = (r:number,y:number,offset=0): V3 => [Math.sin(a)*r+Math.cos(a)*offset,y,Math.cos(a)*r-Math.sin(a)*offset];
    const stack = (y:number): V3 => [Math.sin(side)*1.34,y,Math.cos(side)*1.34];
    hull.push(
      box(1.05,0.72,0.48,{p:p(1.26,0.65),r:[0,a,0],c:"#151e29",c2:"#4c657b"}),
      box(1.18,0.11,0.65,{p:p(1.27,1.04),r:[0,a,0],c:dark,c2:plate}),
      cyl(0.22,0.25,0.35,10,{p:stack(1.82),c:"#1b2632",c2:iron}),
    );
    for (let j=0; j<4; j++) {
      hull.push(box(0.72,0.072,0.13,{p:p(1.52,0.48+j*0.127),r:[0,a,0],c:dark,c2:plate}),
        cyl(0.249,0.25,0.062,10,{p:stack(1.12+j*0.243),c:"#88492a",c2:hazard}));
      glow.push(box(0.67,0.032,0.03,{p:p(1.51,0.54+j*0.127),r:[0,a,0],c:lit}));
    }
    for (const x of [-0.45,0.45]) hull.push(box(0.105,0.76,0.19,{p:p(1.52,0.66,x),r:[0,a,0],c:hazard,c2:plate}));
    glow.push(cyl(0.168,0.168,0.02,10,{p:stack(2.004),c:lit}));
    orbit.push(tor(0.67,0.08,{p:[0,0.36,0],r:[PI/2,0,a],c:iron,c2:hazard},5,12,PI*0.4));
  }
  return { hull: merge(hull), glow: merge(glow), orbit: merge(orbit), orbitGlow: merge(orbitGlow), mat: "armor", core: 1.5 };
}

/** The scar keep: grown bone on one side, ward steel on the other, one spire. */
function hybrid(): Parts {
  const flesh = "#3d2a5a";
  const steel = "#56657a";
  const plate = "#c9d2e2";
  const bone = "#d8cfe6";
  const lit = "#ffffff";
  const hull: BufferGeometry[] = [
    cyl(1.45, 1.62, 0.16, 12, { p: [0, 0.08, 0], c: "#1a1f2b", c2: "#353d50" }),
    cyl(1.0, 1.2, 0.2, 12, { p: [0, 0.26, 0], c: "#353d50", c2: steel }),
    cyl(0.34, 0.52, 0.44, 8, { p: [0, 0.56, 0], c: "#232a38", c2: plate }),
  ];
  const glow: BufferGeometry[] = [tor(1.02, 0.02, { p: [0, 0.37, 0], r: [PI / 2, 0, 0], c: lit }, 4, 32)];
  for (let i = 0; i < 3; i++) {
    // Steel fins on the ward side.
    const a = PI / 2 + (i - 1) * 0.72;
    const x = Math.sin(a);
    const z = Math.cos(a);
    hull.push(
      box(0.16, 1.5 - Math.abs(i - 1) * 0.3, 0.42, { p: [x * 1.2, 0.95, z * 1.2], r: [0, a, 0], c: steel, c2: plate }),
      box(0.12, 0.5, 0.26, { p: [x * 0.98, 1.82 - Math.abs(i - 1) * 0.3, z * 0.98], r: [-0.55, a, 0], c: plate }),
    );
    glow.push(box(0.05, 0.9, 0.05, { p: [x * 1.31, 0.9, z * 1.31], c: lit }));
  }
  for (let i = 0; i < 3; i++) {
    // Ribs grown on the other side.
    const a = -PI / 2 + (i - 1) * 0.72;
    const x = Math.sin(a);
    const z = Math.cos(a);
    const top = 1.95 - Math.abs(i - 1) * 0.35;
    hull.push(
      strut([x * 1.1, 0.2, z * 1.1], [x * 1.38, 1.1, z * 1.38], 0.17, 0.11, 6, flesh, bone),
      strut([x * 1.38, 1.1, z * 1.38], [x * 0.82, top, z * 0.82], 0.11, 0.02, 6, bone),
      sph(0.14, { p: [x * 1.38, 1.1, z * 1.38], c: flesh }, 8, 6),
    );
    glow.push(sph(0.07, { p: [x * 1.5, 1.1, z * 1.5], c: lit }, 8, 6));
  }
  const orbit: BufferGeometry[] = [];
  const orbitGlow: BufferGeometry[] = [tor(0.76, 0.012, { r: [PI / 2, 0, 0], c: lit }, 4, 40)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    orbit.push(oct(0.09, { p: [Math.sin(a) * 0.92, (i % 2) * 0.22 - 0.1, Math.cos(a) * 0.92], s: [0.55, 1.9, 0.55], c: i % 2 ? plate : bone }));
  }
  // Concentric gyroscope and a ring of inscribed crystal pylons.
  for (let i = 0; i < 8; i++) {
    const a=TAU*i/8;
    const p = (r:number,y:number): V3 => [Math.sin(a)*r,y,Math.cos(a)*r];
    const high = i%2===1;
    hull.push(
      oct(0.41,{p:p(1.37,0.53),r:[0,a,0],s:[0.84,1.08,0.74],c:"#28304f",c2:"#7866ca"}),
      oct(0.24,{p:p(1.53,high?1.24:0.91),r:[0,a,0],s:[0.68,high?3.0:1.7,0.58],c:"#46296e",c2:"#d77bea"}),
      tor(0.24,0.041,{p:p(1.48,0.78),r:[PI/2,0,a],c:plate},4,6),
    );
    glow.push(oct(0.053,{p:p(1.67,high?1.25:0.94),s:[0.62,high?5:2,0.55],c:lit}));
  }
  for (const side of [-1,1]) {
    orbit.push(tor(0.84,0.046,{r:[0,side*0.83,PI*0.25],c:"#3b275d",c2:"#ca79b6"},5,36));
    orbitGlow.push(tor(0.785,0.012,{r:[0,side*0.83,PI*0.25],c:lit},4,36));
  }
  return { hull: merge(hull), glow: merge(glow), orbit: merge(orbit), orbitGlow: merge(orbitGlow), mat: "stone", core: 1.55 };
}

const BUILD: Record<BaseClass, () => Parts> = { organic, mech, hybrid };
const cache = new Map<BaseClass, Parts>();
function partsOf(cls: BaseClass) {
  let p = cache.get(cls);
  if (!p) {
    p = BUILD[cls]();
    cache.set(cls, p);
  }
  return p;
}

/* -------------------------------------------------------------- add-ons */

/** Each plate rank adds another course of armour around the foot. */
function plateRing(cls: BaseClass, rank: number) {
  const hull: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const c = cls === "organic" ? "#4f9a72" : cls === "mech" ? "#8a7a6c" : "#8793aa";
  const c2 = cls === "organic" ? "#c9e2b8" : cls === "mech" ? "#d6c6b0" : "#e4e9f4";
  for (let k = 0; k < rank; k++) {
    const R = 1.74 + k * 0.17;
    const n = 8 + k * 4;
    for (let i = 0; i < n; i++) {
      const a = ((i + (k % 2) * 0.5) / n) * TAU;
      const x = Math.sin(a) * R;
      const z = Math.cos(a) * R;
      if (cls === "organic") hull.push(dome(0.17, { p: [x, 0.01, z], r: [0, a, 0], s: [1.25, 0.9 - k * 0.14, 0.55], c, c2 }, 8, 4));
      else hull.push(box(0.4, 0.34 - k * 0.07, 0.11, { p: [x, 0.17 - k * 0.035, z], r: [-0.28, a, 0], c, c2 }));
    }
    glow.push(tor(R - 0.085, 0.009, { p: [0, 0.03, 0], r: [PI / 2, 0, 0], c: "#ffffff" }, 3, 48));
  }
  return { hull: merge(hull), glow: merge(glow) };
}

/** Snare emitters: stakes in a ring that hold whatever walks in. */
function snareStakes(cls: BaseClass, rank: number) {
  const hull: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const n = 4 + rank * 2;
  const R = 2.35;
  const c = cls === "organic" ? "#2f6b4f" : cls === "mech" ? "#4a403a" : "#4a5266";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + PI / n;
    const x = Math.sin(a) * R;
    const z = Math.cos(a) * R;
    if (cls === "organic") hull.push(cone(0.09, 0.42 + rank * 0.05, 5, { p: [x, 0.22, z], r: [-Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3], c, c2: "#cde8b0" }));
    else hull.push(cyl(0.035, 0.09, 0.4 + rank * 0.05, 6, { p: [x, 0.2, z], c, c2: "#c9d2da" }));
    glow.push(sph(0.042 + rank * 0.006, { p: [x, 0.45 + rank * 0.05, z], c: "#ffffff" }, 6, 5));
  }
  return { hull: merge(hull), glow: merge(glow) };
}

/** The spire: emitter prongs crowned around the core it fires from. */
function spireCrown(cls: BaseClass, rank: number) {
  const hull: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const n = 2 + rank;
  const c = cls === "organic" ? "#d9e8c4" : cls === "mech" ? "#c9b8a4" : "#dfe4f2";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const x = Math.sin(a);
    const z = Math.cos(a);
    hull.push(strut([x * 0.5, -0.5, z * 0.5], [x * 0.56, 0.06, z * 0.56], 0.05, 0.04, 5, c));
    hull.push(cone(0.06, 0.3 + rank * 0.06, 4, { p: [x * 0.53, 0.22, z * 0.53], r: [-z * 0.45, 0, x * 0.45], c }));
    glow.push(sph(0.05, { p: [x * 0.56, 0.06, z * 0.56], c: "#ffffff" }, 6, 5));
  }
  if (rank >= 3) glow.push(tor(0.6, 0.014, { p: [0, 0.06, 0], r: [PI / 2, 0, 0], c: "#ffffff" }, 4, 36));
  return { hull: merge(hull), glow: merge(glow) };
}

/* --------------------------------------------------------------- shield */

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

const shellVert = /* glsl */ `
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

const shellFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float health;
uniform float hit;
uniform float strength;
varying vec3 vN;
varying vec3 vV;
varying vec3 vO;
${HEX}
void main() {
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
  vec3 n = normalize(vO);
  vec2 uv = vec2(atan(n.z, n.x) * 3.2, n.y * 5.2);
  float cells = smoothstep(0.06, 0.0, hexEdge(uv * 1.6));
  float sweep = smoothstep(0.25, 0.0, abs(fract(n.y * 0.5 - time * 0.22) - 0.5)) * 0.6;
  float ripple = hit * smoothstep(0.35, 0.0, abs(n.y + 1.0 - (1.0 - hit) * 2.4));
  float a = fres * (0.2 + health * 0.35) * strength + cells * (0.04 + sweep * 0.3 * strength + hit * 0.8) * (0.4 + health * 0.6) + ripple;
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

const reachVert = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const reachFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float radius;
uniform float power;
varying vec2 vP;
void main() {
  float d = length(vP) * radius;
  float edge = smoothstep(0.09, 0.0, abs(d - radius + 0.1));
  float a0 = atan(vP.y, vP.x);
  float dash = 0.35 + 0.65 * step(0.45, fract(a0 * radius * 0.9 + time * 0.35));
  float a = edge * dash * power;
  gl_FragColor = vec4(color * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function Reach({ radius, color, power }: { radius: number; color: string; power: number }) {
  const mat = useShader(
    () => ({
      uniforms: { color: { value: new Color(color) }, time: { value: 0 }, radius: { value: radius }, power: { value: power } },
      vertexShader: reachVert,
      fragmentShader: reachFrag,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      premultipliedAlpha: true,
    }),
    [color],
  );
  useFrame((state) => {
    mat.uniforms.time.value = state.clock.elapsedTime;
    mat.uniforms.radius.value = radius;
    mat.uniforms.power.value = power;
  });
  return (
    <mesh rotation={[-PI / 2, 0, 0]} position={[0, 0.075, 0]} scale={radius} renderOrder={3} material={mat}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

/* ----------------------------------------------------------------- keep */

const DANGER = new Color("#ff4a3a");
const _col = new Color();

export function Keep({
  cls,
  plate = 0,
  snare = 0,
  gun = 0,
  mantle = 0,
  mantleReady = false,
  health,
  hitGen = 0,
  approach = false,
  showReach = false,
  beacon = false,
}: KeepProps) {
  const color = BASES[cls].color;
  const parts = partsOf(cls);
  const armour = useMemo(() => (plate > 0 ? plateRing(cls, plate) : null), [cls, plate]);
  const stakes = useMemo(() => (snare > 0 ? snareStakes(cls, snare) : null), [cls, snare]);
  const crown = useMemo(() => (gun > 0 ? spireCrown(cls, gun) : null), [cls, gun]);
  useEffect(
    () => () => {
      for (const g of [armour, stakes, crown]) {
        g?.hull.dispose();
        g?.glow.dispose();
      }
    },
    [armour, stakes, crown],
  );
  const mats = useMemo(() => {
    const glow = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const seed = new MeshBasicMaterial({ toneMapped: false });
    const halo = new MeshBasicMaterial({ toneMapped: false, transparent: true, depthWrite: false, blending: AdditiveBlending });
    return { glow, seed, halo };
  }, []);
  useEffect(
    () => () => {
      mats.glow.dispose();
      mats.seed.dispose();
      mats.halo.dispose();
    },
    [mats],
  );
  const shell = useShader(() => ({
    uniforms: {
      color: { value: new Color(color) },
      time: { value: 0 },
      health: { value: 1 },
      hit: { value: 0 },
      strength: { value: 1 },
    },
    vertexShader: shellVert,
    fragmentShader: shellFrag,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    premultipliedAlpha: true,
  }));
  const beam = useShader(() => ({
    uniforms: { color: { value: new Color(color) }, time: { value: 0 }, power: { value: 0.4 } },
    vertexShader: beamVert,
    fragmentShader: beamFrag,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    premultipliedAlpha: true,
  }));

  const orbit = useRef<Group>(null);
  const core = useRef<Group>(null);
  const shellRef = useRef<Mesh>(null);
  const light = useRef<PointLight>(null);
  const seen = useRef({ hit: hitGen, flash: 0 });

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const s = seen.current;
    if (hitGen > s.hit) s.flash = 1;
    s.hit = hitGen;
    s.flash = Math.max(0, s.flash - dt * 1.3);
    const low = health < 0.35 || approach;
    const danger = low ? 0.55 + 0.45 * Math.sin(t * 7) : 0;
    _col.set(color).lerp(DANGER, Math.max(danger, s.flash * 0.9));
    const pulse = 1 + Math.sin(t * (approach ? 7 : 2.2)) * 0.12;
    mats.glow.color.copy(_col).multiplyScalar(1.45 + s.flash * 2);
    mats.seed.color.copy(_col).multiplyScalar((1.3 + health * 0.9) * pulse);
    mats.halo.color.copy(_col).multiplyScalar(0.55 * pulse);
    shell.uniforms.color.value.copy(_col);
    shell.uniforms.time.value = t;
    shell.uniforms.health.value = health;
    shell.uniforms.hit.value = s.flash;
    // A charged mantle stands bright; a spent or absent one is a faint skin.
    shell.uniforms.strength.value = mantle > 0 ? (mantleReady ? 1.15 + mantle * 0.28 : 0.55) : 0.27;
    beam.uniforms.color.value.copy(_col);
    beam.uniforms.time.value = t;
    beam.uniforms.power.value = 0.2 + health * 0.22 + s.flash + (approach ? 0.25 : 0);
    if (orbit.current) {
      orbit.current.rotation.y += dt * (0.45 + (approach ? 0.8 : 0));
      orbit.current.position.y = parts.core + Math.sin(t * 0.9) * 0.05;
    }
    if (core.current) {
      core.current.position.y = parts.core + Math.sin(t * 1.3) * 0.06;
      core.current.rotation.y = t * 0.6;
    }
    if (shellRef.current) shellRef.current.scale.setScalar(1 + Math.sin(t * 1.4) * 0.012 + s.flash * 0.06);
    if (light.current) {
      light.current.color.copy(_col);
      light.current.intensity = 14 * pulse + s.flash * 90;
    }
  });

  return (
    <group>
      <mesh geometry={parts.hull} material={MAT[parts.mat]} castShadow receiveShadow />
      <mesh geometry={parts.glow} material={mats.glow} />
      <group ref={orbit} position={[0, parts.core, 0]}>
        <mesh geometry={parts.orbit} material={MAT[parts.mat]} />
        <mesh geometry={parts.orbitGlow} material={mats.glow} />
      </group>
      <group ref={core} position={[0, parts.core, 0]}>
        <mesh material={mats.seed} scale={cls === "organic" ? [1, 1.15, 1] : [0.8, 1.4, 0.8]}>
          <icosahedronGeometry args={[0.34, cls === "organic" ? 1 : 0]} />
        </mesh>
        <mesh material={mats.halo}>
          <sphereGeometry args={[0.52, 16, 12]} />
        </mesh>
      </group>
      {armour ? (
        <>
          <mesh geometry={armour.hull} material={MAT.armor} castShadow receiveShadow />
          <mesh geometry={armour.glow} material={mats.glow} />
        </>
      ) : null}
      {stakes ? (
        <>
          <mesh geometry={stakes.hull} material={MAT.armor} castShadow />
          <mesh geometry={stakes.glow} material={mats.glow} />
        </>
      ) : null}
      {crown ? (
        <group position={[0, parts.core, 0]}>
          <mesh geometry={crown.hull} material={MAT.armor} castShadow />
          <mesh geometry={crown.glow} material={mats.glow} />
        </group>
      ) : null}
      <mesh ref={shellRef} position={[0, 0.9, 0]} material={shell} renderOrder={6}>
        <sphereGeometry args={[1.98, 40, 24, 0, TAU, 0, PI * 0.62]} />
      </mesh>
      {beacon ? (
        <mesh position={[0, 8.6, 0]} material={beam} renderOrder={5}>
          <cylinderGeometry args={[0.05, 0.28, 13, 12, 1, true]} />
        </mesh>
      ) : null}
      {showReach && snare > 0 ? <Reach radius={BASE_SNARE_REACH[Math.min(3, snare) - 1]} color={color} power={0.5} /> : null}
      {showReach && gun > 0 ? <Reach radius={BASE_GUN_REACH[Math.min(3, gun) - 1]} color={color} power={0.34} /> : null}
      <pointLight ref={light} position={[0, 2.2, 0]} intensity={26} distance={13} decay={1.8} color={color} />
    </group>
  );
}

/** The keep of the run in progress, standing on the heart cell. */
export function KeepLive() {
  const cls = useGameStore((s) => s.hud.baseClass);
  const plate = useGameStore((s) => s.hud.basePlate);
  const snare = useGameStore((s) => s.hud.baseSnare);
  const gun = useGameStore((s) => s.hud.baseGun);
  const mantle = useGameStore((s) => s.hud.baseMantle);
  const mantleReady = useGameStore((s) => s.hud.mantleReady);
  const lives = useGameStore((s) => s.hud.lives);
  const maxLives = useGameStore((s) => s.hud.maxLives);
  const leaked = useGameStore((s) => s.hud.leaked);
  const approach = useGameStore((s) => s.hud.coreHot);
  useGameStore(() => engine.layoutGen);
  const showModuleRange = useGameStore((s) =>
    s.hud.phase === "build" && engine.modules.some(id => id === "relay" || id === "radar" || id === "reprisal"),
  );
  const end = engine.endWorld();
  return (
    <group position={[end.x, 0, end.z]}>
      {showModuleRange && <Reach radius={KEEP_RADIUS} color="#83caff" power={0.58}/>}
      <Keep
        cls={cls}
        plate={plate}
        snare={snare}
        gun={gun}
        mantle={mantle}
        mantleReady={mantleReady}
        health={maxLives ? Math.min(1, lives / maxLives) : 1}
        hitGen={leaked}
        approach={approach}
        showReach
        beacon
      />
    </group>
  );
}
