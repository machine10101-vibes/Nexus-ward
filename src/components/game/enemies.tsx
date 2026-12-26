import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  PlaneGeometry,
  type BufferGeometry,
  type Group,
  type MeshStandardMaterial,
} from "three";
import { engine } from "@/game/engine";
import { MAX_ENEMIES } from "@/game/config";
import type { EnemyId } from "@/game/types";
import { MAT, box, cone, cyl, dome, lathe, lerpAngle, merge, oct, place, sph, strut, tor, type V3 } from "./kit";
import { useShader } from "./shader";

const PI = Math.PI;
type G = BufferGeometry;

/** Organic: crimson carapace, bone, lime bioluminescence. */
const O = { shell: "#6f1b2e", shell2: "#a8384c", dark: "#2b0f1f", belly: "#431a3e", bone: "#dccfae", glow: "#d4ff5c" };
/** Mech: blue steel, pale plate, red running lights. */
const M = { steel: "#455972", dark: "#1a212b", plate: "#93a8be", light: "#c9d6e2", glow: "#ff5a36", warn: "#ffb347" };
/** Hybrid: violet flesh under pale plating, violet and cyan light. */
const Y = { flesh: "#4c2b74", flesh2: "#7848b2", dark: "#22123a", plate: "#cdd5e6", plate2: "#8f9bb8", glow: "#c98cff", eye: "#7ff0ff" };

type Kind = "A" | "B" | "wingL" | "wingR" | "rotor" | "spin" | "sway" | "jaw" | "wheel" | "pulse";
type Part = { hull?: G; glow?: G; pivot: V3; kind: Kind; amp: number; speed: number; axis?: "x" | "y" | "z"; phase?: number };
type Rig = {
  mat: "flesh" | "metal" | "armor";
  hull: G;
  glow?: G;
  parts: Part[];
  /** Gait: radians of cycle per unit walked (at scale 1), foot travel and lift. */
  stride: number;
  step: number;
  lift: number;
  bob: number;
  sway: number;
  /** Flyers: hover amplitude and nose-down lean. */
  hover: number;
  lean: number;
  /** Height of the top of the model, for the health bar. */
  top: number;
  /** Footprint radius, for the ground shadow. */
  radius: number;
};

const base = (): Omit<Rig, "mat" | "hull"> => ({ parts: [], stride: 6, step: 0.1, lift: 0.07, bob: 0.015, sway: 0.03, hover: 0, lean: 0, top: 0.6, radius: 0.35 });

/** Merge pieces authored in body space into a part that turns about `pivot`. */
function about(pivot: V3, pieces: G[]) {
  const g = merge(pieces);
  g.translate(-pivot[0], -pivot[1], -pivot[2]);
  return g;
}

type LegOpts = { hipX: number; hipY: number; reach: number; kneeY: number; r: number; c: string; c2: string; dz?: number; pad?: number };
function leg(side: number, z: number, o: LegOpts): G[] {
  const hip: V3 = [side * o.hipX, o.hipY, z];
  const knee: V3 = [side * (o.hipX + o.reach * 0.55), o.kneeY, z + (o.dz ?? 0) * 0.4];
  const foot: V3 = [side * (o.hipX + o.reach), 0.01, z + (o.dz ?? 0)];
  const out = [strut(hip, knee, o.r, o.r * 0.8, 5, o.c), strut(knee, foot, o.r * 0.78, o.r * 0.28, 5, o.c2), sph(o.r * 0.95, { p: knee, c: o.c }, 6, 5)];
  if (o.pad) out.push(cyl(o.pad * 0.8, o.pad, 0.05, 6, { p: [foot[0], 0.025, foot[2]], c: o.c }));
  return out;
}
/** Split legs into the two sets of an alternating gait. */
function gait(zs: number[], o: LegOpts, spread: number[] = []): Part[] {
  const a: G[] = [];
  const b: G[] = [];
  zs.forEach((z, i) => {
    const oo = { ...o, dz: spread[i] ?? o.dz };
    (i % 2 === 0 ? a : b).push(...leg(-1, z, oo));
    (i % 2 === 0 ? b : a).push(...leg(1, z, oo));
  });
  return [
    { hull: merge(a), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
    { hull: merge(b), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
  ];
}

/* ---------------------------------------------------------------- organic */

function mite(): Rig {
  const hull = [
    sph(0.2, { p: [0, 0.23, -0.12], s: [1, 0.75, 1.3], c: O.shell, c2: O.shell2 }, 10, 7),
    sph(0.15, { p: [0, 0.2, 0.14], s: [1, 0.8, 1], c: O.dark, c2: O.shell }, 8, 6),
    sph(0.1, { p: [0, 0.17, 0.3], c: O.dark }, 8, 6),
    cone(0.026, 0.15, 5, { p: [-0.05, 0.14, 0.41], r: [PI / 2, 0, 0.3], c: O.bone }),
    cone(0.026, 0.15, 5, { p: [0.05, 0.14, 0.41], r: [PI / 2, 0, -0.3], c: O.bone }),
    cone(0.03, 0.11, 5, { p: [0, 0.4, -0.06], r: [-0.3, 0, 0], c: O.bone }),
    cone(0.03, 0.11, 5, { p: [0, 0.39, -0.22], r: [-0.6, 0, 0], c: O.bone }),
  ];
  const glow = [
    sph(0.022, { p: [-0.045, 0.2, 0.378], c: O.glow }, 6, 5),
    sph(0.022, { p: [0.045, 0.2, 0.378], c: O.glow }, 6, 5),
    sph(0.045, { p: [-0.1, 0.3, -0.2], c: O.glow }, 6, 5),
    sph(0.045, { p: [0.1, 0.3, -0.2], c: O.glow }, 6, 5),
    sph(0.04, { p: [0, 0.27, -0.36], c: O.glow }, 6, 5),
  ];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.17, 0.01, -0.16], { hipX: 0.1, hipY: 0.18, reach: 0.21, kneeY: 0.31, r: 0.022, c: O.dark, c2: O.bone }, [0.08, 0, -0.08]),
    stride: 9.5,
    step: 0.07,
    lift: 0.05,
    top: 0.46,
    radius: 0.3,
  };
}

function brood(): Rig {
  const hull = [
    sph(0.27, { p: [0, 0.34, -0.22], s: [1, 0.85, 1.35], c: O.belly, c2: O.shell }, 12, 8),
    sph(0.21, { p: [0, 0.31, 0.13], c: O.dark, c2: O.shell }, 10, 7),
    sph(0.14, { p: [0, 0.26, 0.37], s: [1, 0.8, 1.1], c: O.dark }, 8, 6),
    dome(0.24, { p: [0, 0.38, -0.12], s: [1, 0.7, 0.75], c: O.shell2 }, 10, 4),
    dome(0.22, { p: [0, 0.38, -0.34], s: [1, 0.7, 0.75], c: O.shell2 }, 10, 4),
    dome(0.2, { p: [0, 0.34, 0.12], s: [1, 0.75, 0.8], c: O.shell2 }, 10, 4),
    cone(0.035, 0.22, 5, { p: [-0.07, 0.2, 0.52], r: [PI / 2, 0, 0.32], c: O.bone }),
    cone(0.035, 0.22, 5, { p: [0.07, 0.2, 0.52], r: [PI / 2, 0, -0.32], c: O.bone }),
  ];
  for (let i = 0; i < 4; i++) hull.push(cone(0.035, 0.16, 5, { p: [0, 0.58 - i * 0.012, 0.08 - i * 0.17], r: [-0.35 - i * 0.12, 0, 0], c: O.bone }));
  const glow = [
    sph(0.024, { p: [-0.06, 0.3, 0.475], c: O.glow }, 6, 5),
    sph(0.024, { p: [0.06, 0.3, 0.475], c: O.glow }, 6, 5),
    sph(0.018, { p: [-0.1, 0.27, 0.44], c: O.glow }, 6, 5),
    sph(0.018, { p: [0.1, 0.27, 0.44], c: O.glow }, 6, 5),
    sph(0.075, { p: [-0.1, 0.3, -0.52], c: O.glow }, 8, 6),
    sph(0.075, { p: [0.1, 0.3, -0.52], c: O.glow }, 8, 6),
    sph(0.065, { p: [0, 0.42, -0.5], c: O.glow }, 8, 6),
    box(0.02, 0.06, 0.2, { p: [-0.265, 0.33, -0.2], c: O.glow }),
    box(0.02, 0.06, 0.2, { p: [0.265, 0.33, -0.2], c: O.glow }),
  ];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.21, 0.02, -0.18], { hipX: 0.14, hipY: 0.26, reach: 0.31, kneeY: 0.45, r: 0.032, c: O.dark, c2: O.bone }, [0.1, 0, -0.1]),
    stride: 6.5,
    step: 0.1,
    lift: 0.07,
    top: 0.66,
    radius: 0.42,
  };
}

function husk(): Rig {
  const hull = [
    sph(0.34, { p: [0, 0.42, -0.05], s: [1.1, 0.85, 1.4], c: O.dark, c2: O.belly }, 12, 8),
    dome(0.36, { p: [0, 0.45, -0.3], s: [1.08, 0.72, 0.8], c: O.shell, c2: O.shell2 }, 12, 5),
    dome(0.38, { p: [0, 0.47, 0], s: [1.12, 0.76, 0.8], c: O.shell, c2: O.shell2 }, 12, 5),
    dome(0.32, { p: [0, 0.43, 0.28], s: [1.06, 0.72, 0.8], c: O.shell, c2: O.shell2 }, 12, 5),
    sph(0.16, { p: [0, 0.3, 0.52], s: [1.15, 0.8, 1.1], c: O.dark }, 8, 6),
    cone(0.055, 0.28, 6, { p: [0, 0.42, 0.63], r: [0.95, 0, 0], c: O.bone }),
    cone(0.035, 0.2, 5, { p: [-0.14, 0.24, 0.64], r: [PI / 2, 0, 0.4], c: O.bone }),
    cone(0.035, 0.2, 5, { p: [0.14, 0.24, 0.64], r: [PI / 2, 0, -0.4], c: O.bone }),
    cone(0.05, 0.2, 5, { p: [-0.3, 0.6, -0.02], r: [0, 0, 0.7], c: O.bone }),
    cone(0.05, 0.2, 5, { p: [0.3, 0.6, -0.02], r: [0, 0, -0.7], c: O.bone }),
  ];
  const glow = [
    box(0.56, 0.022, 0.03, { p: [0, 0.6, -0.16], c: O.glow }),
    box(0.5, 0.022, 0.03, { p: [0, 0.6, 0.15], c: O.glow }),
    sph(0.026, { p: [-0.08, 0.34, 0.66], c: O.glow }, 6, 5),
    sph(0.026, { p: [0.08, 0.34, 0.66], c: O.glow }, 6, 5),
    sph(0.06, { p: [-0.34, 0.36, -0.2], c: O.glow }, 6, 5),
    sph(0.06, { p: [0.34, 0.36, -0.2], c: O.glow }, 6, 5),
  ];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.27, -0.29], { hipX: 0.22, hipY: 0.34, reach: 0.17, kneeY: 0.4, r: 0.075, c: O.dark, c2: O.shell, pad: 0.09 }),
    stride: 4.2,
    step: 0.12,
    lift: 0.06,
    bob: 0.02,
    sway: 0.045,
    top: 0.8,
    radius: 0.55,
  };
}

function spore(): Rig {
  const hull = [
    dome(0.28, { s: [1, 0.78, 1], c: O.shell, c2: O.shell2 }, 14, 6),
    cyl(0.27, 0.2, 0.05, 12, { p: [0, -0.025, 0], c: O.belly }),
    sph(0.13, { p: [0, 0.17, 0], c: O.shell2 }, 8, 6),
  ];
  const glow = [tor(0.2, 0.026, { p: [0, -0.055, 0], r: [PI / 2, 0, 0], c: O.glow }, 5, 18), sph(0.08, { p: [0, -0.1, 0], c: O.glow }, 8, 6)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    glow.push(sph(0.036, { p: [Math.cos(a) * 0.19, 0.12, Math.sin(a) * 0.19], c: O.glow }, 6, 5));
  }
  const tendrils: G[] = [];
  const tips: G[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    const len = 0.36 + (i % 2) * 0.2;
    const x = Math.cos(a) * 0.12;
    const z = Math.sin(a) * 0.12;
    tendrils.push(cone(0.026, len, 5, { p: [x, -0.06 - len / 2, z], r: [PI, 0, 0], c: O.belly, c2: O.shell2 }));
    tips.push(sph(0.026, { p: [x, -0.06 - len, z], c: O.glow }, 6, 5));
  }
  const fin = merge([box(0.22, 0.014, 0.17, { p: [0.11, 0, 0], c: O.shell2 }), box(0.1, 0.012, 0.1, { p: [0.25, 0, -0.03], c: O.bone })]);
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: about([0, -0.05, 0], tendrils), glow: about([0, -0.05, 0], tips), pivot: [0, -0.05, 0], kind: "sway", amp: 0.22, speed: 2.4 },
      { hull: fin, pivot: [0.25, 0.02, 0], kind: "wingL", amp: 0.55, speed: 9 },
      { hull: place(fin, { s: [-1, 1, 1] }), pivot: [-0.25, 0.02, 0], kind: "wingR", amp: 0.55, speed: 9 },
    ],
    hover: 0.09,
    lean: 0.1,
    top: 0.36,
    radius: 0.32,
  };
}

function titan(): Rig {
  const hull = [
    sph(0.4, { p: [0, 0.52, -0.1], s: [1.15, 0.95, 1.45], c: O.dark, c2: O.belly }, 14, 9),
    sph(0.21, { p: [0, 0.37, 0.57], s: [1.2, 0.85, 1.1], c: O.dark, c2: O.shell }, 10, 7),
    cone(0.05, 0.3, 6, { p: [-0.13, 0.33, 0.78], r: [PI / 2 + 0.2, 0, 0.25], c: O.bone }),
    cone(0.05, 0.3, 6, { p: [0.13, 0.33, 0.78], r: [PI / 2 + 0.2, 0, -0.25], c: O.bone }),
  ];
  for (let i = 0; i < 4; i++) {
    const z = 0.3 - i * 0.24;
    const r = 0.36 + (i === 1 ? 0.06 : i === 2 ? 0.04 : 0);
    hull.push(dome(r, { p: [0, 0.6, z], s: [1.15, 0.8, 0.72], c: O.shell, c2: O.shell2 }, 12, 5));
    hull.push(cone(0.055, 0.28, 6, { p: [0, 0.93 + (i === 1 ? 0.04 : 0), z - 0.04], r: [-0.25 - i * 0.1, 0, 0], c: O.bone }));
    hull.push(cone(0.04, 0.2, 5, { p: [-0.26, 0.78, z], r: [0, 0, 0.6], c: O.bone }), cone(0.04, 0.2, 5, { p: [0.26, 0.78, z], r: [0, 0, -0.6], c: O.bone }));
  }
  const glow: G[] = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) glow.push(sph(0.085, { p: [sx * 0.4, 0.42, 0.2 - i * 0.26], c: O.glow }, 8, 6));
    for (let i = 0; i < 3; i++) glow.push(sph(0.022, { p: [sx * (0.07 + i * 0.05), 0.44 - i * 0.03, 0.75 - i * 0.03], c: O.glow }, 6, 5));
  }
  glow.push(box(0.6, 0.025, 0.03, { p: [0, 0.83, 0.18], c: O.glow }), box(0.66, 0.025, 0.03, { p: [0, 0.86, -0.06], c: O.glow }), box(0.58, 0.025, 0.03, { p: [0, 0.83, -0.3], c: O.glow }));
  const jawP: V3 = [0, 0.3, 0.5];
  const tailP: V3 = [0, 0.42, -0.62];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      ...gait([0.33, 0, -0.33], { hipX: 0.3, hipY: 0.4, reach: 0.31, kneeY: 0.63, r: 0.066, c: O.dark, c2: O.bone }, [0.12, 0, -0.12]),
      {
        hull: about(jawP, [
          cone(0.06, 0.36, 6, { p: [-0.1, 0.22, 0.68], r: [PI / 2 - 0.1, 0, 0.2], c: O.bone }),
          cone(0.06, 0.36, 6, { p: [0.1, 0.22, 0.68], r: [PI / 2 - 0.1, 0, -0.2], c: O.bone }),
          box(0.22, 0.06, 0.2, { p: [0, 0.24, 0.54], c: O.dark }),
        ]),
        pivot: jawP,
        kind: "jaw",
        amp: 0.4,
        speed: 2.4,
      },
      {
        hull: about(tailP, [
          cone(0.14, 0.6, 7, { p: [0, 0.42, -0.9], r: [-PI / 2, 0, 0], c: O.belly, c2: O.shell }),
          cone(0.04, 0.2, 5, { p: [0, 0.52, -0.82], r: [-0.5, 0, 0], c: O.bone }),
          cone(0.035, 0.18, 5, { p: [0, 0.47, -1.02], r: [-0.7, 0, 0], c: O.bone }),
        ]),
        glow: about(tailP, [sph(0.05, { p: [0, 0.42, -1.2], c: O.glow }, 6, 5)]),
        pivot: tailP,
        kind: "sway",
        axis: "y",
        amp: 0.32,
        speed: 1.7,
      },
    ],
    stride: 5.6,
    step: 0.13,
    lift: 0.09,
    bob: 0.022,
    sway: 0.05,
    top: 1.12,
    radius: 0.7,
  };
}

/* ------------------------------------------------------------------- mech */

function drone(): Rig {
  const hull = [
    box(0.3, 0.14, 0.4, { p: [0, 0.27, 0], c: M.steel, c2: M.plate }),
    box(0.22, 0.1, 0.17, { p: [0, 0.25, 0.25], r: [0.38, 0, 0], c: M.plate, c2: M.light }),
    dome(0.09, { p: [0, 0.34, -0.03], c: M.dark }, 8, 4),
    box(0.2, 0.1, 0.1, { p: [0, 0.27, -0.24], c: M.dark }),
    cyl(0.008, 0.008, 0.24, 4, { p: [0.1, 0.46, -0.14], c: M.plate }),
    box(0.04, 0.08, 0.3, { p: [-0.17, 0.27, 0], c: M.dark }),
    box(0.04, 0.08, 0.3, { p: [0.17, 0.27, 0], c: M.dark }),
  ];
  const glow = [
    box(0.16, 0.036, 0.02, { p: [0, 0.285, 0.335], c: M.glow }),
    box(0.14, 0.03, 0.02, { p: [0, 0.27, -0.295], c: M.warn }),
    sph(0.02, { p: [0.1, 0.59, -0.14], c: M.glow }, 6, 5),
    sph(0.03, { p: [0, 0.42, -0.03], c: M.glow }, 6, 5),
  ];
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.15, -0.15], { hipX: 0.15, hipY: 0.26, reach: 0.21, kneeY: 0.42, r: 0.026, c: M.dark, c2: M.plate }, [0.12, -0.12]),
    stride: 9,
    step: 0.085,
    lift: 0.06,
    top: 0.5,
    radius: 0.32,
  };
}

function walker(): Rig {
  const hull = [
    box(0.26, 0.12, 0.22, { p: [0, 0.5, 0], c: M.dark }),
    box(0.4, 0.3, 0.36, { p: [0, 0.72, 0.02], c: M.steel, c2: M.plate }),
    box(0.3, 0.17, 0.14, { p: [0, 0.75, 0.25], r: [-0.3, 0, 0], c: M.plate, c2: M.light }),
    box(0.1, 0.13, 0.4, { p: [-0.27, 0.74, 0.08], c: M.dark, c2: M.steel }),
    box(0.1, 0.13, 0.4, { p: [0.27, 0.74, 0.08], c: M.dark, c2: M.steel }),
    cyl(0.026, 0.026, 0.22, 6, { p: [-0.27, 0.74, 0.38], r: [PI / 2, 0, 0], c: M.plate }),
    cyl(0.026, 0.026, 0.22, 6, { p: [0.27, 0.74, 0.38], r: [PI / 2, 0, 0], c: M.plate }),
    box(0.3, 0.24, 0.12, { p: [0, 0.74, -0.22], c: M.dark }),
    cyl(0.03, 0.03, 0.16, 6, { p: [-0.1, 0.92, -0.22], c: M.plate }),
    cyl(0.03, 0.03, 0.16, 6, { p: [0.1, 0.92, -0.22], c: M.plate }),
    box(0.44, 0.04, 0.3, { p: [0, 0.89, 0], c: M.light }),
  ];
  const glow = [
    box(0.22, 0.04, 0.02, { p: [0, 0.78, 0.33], c: M.glow }),
    cyl(0.02, 0.02, 0.012, 6, { p: [-0.27, 0.74, 0.492], r: [PI / 2, 0, 0], c: M.warn }),
    cyl(0.02, 0.02, 0.012, 6, { p: [0.27, 0.74, 0.492], r: [PI / 2, 0, 0], c: M.warn }),
    box(0.08, 0.14, 0.02, { p: [-0.08, 0.72, -0.285], c: M.glow }),
    box(0.08, 0.14, 0.02, { p: [0.08, 0.72, -0.285], c: M.glow }),
  ];
  const one = (s: number): G[] => [
    strut([s * 0.16, 0.5, 0], [s * 0.19, 0.3, 0.15], 0.055, 0.045, 6, M.steel),
    strut([s * 0.19, 0.3, 0.15], [s * 0.19, 0.12, -0.05], 0.042, 0.035, 6, M.plate),
    sph(0.058, { p: [s * 0.19, 0.3, 0.15], c: M.dark }, 6, 5),
    box(0.13, 0.05, 0.26, { p: [s * 0.19, 0.03, 0.04], c: M.dark, c2: M.steel }),
    box(0.06, 0.1, 0.06, { p: [s * 0.19, 0.09, -0.04], c: M.steel }),
  ];
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge(one(-1)), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge(one(1)), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
    ],
    stride: 5,
    step: 0.16,
    lift: 0.1,
    bob: 0.03,
    sway: 0.06,
    top: 1.0,
    radius: 0.42,
  };
}

function siege(): Rig {
  const hull = [
    box(0.17, 0.2, 0.86, { p: [-0.3, 0.12, 0], c: M.dark }),
    box(0.17, 0.2, 0.86, { p: [0.3, 0.12, 0], c: M.dark }),
    box(0.46, 0.16, 0.72, { p: [0, 0.25, 0], c: M.steel, c2: M.plate }),
    box(0.44, 0.14, 0.2, { p: [0, 0.27, 0.39], r: [0.5, 0, 0], c: M.plate, c2: M.light }),
    box(0.03, 0.13, 0.72, { p: [-0.4, 0.21, 0], c: M.plate }),
    box(0.03, 0.13, 0.72, { p: [0.4, 0.21, 0], c: M.plate }),
    cyl(0.036, 0.036, 0.22, 6, { p: [-0.16, 0.43, -0.31], c: M.dark }),
    cyl(0.036, 0.036, 0.22, 6, { p: [0.16, 0.43, -0.31], c: M.dark }),
    box(0.36, 0.1, 0.14, { p: [0, 0.3, -0.36], c: M.dark }),
  ];
  const glow = [
    box(0.07, 0.04, 0.02, { p: [-0.15, 0.25, 0.475], c: M.warn }),
    box(0.07, 0.04, 0.02, { p: [0.15, 0.25, 0.475], c: M.warn }),
    cyl(0.028, 0.028, 0.012, 6, { p: [-0.16, 0.545, -0.31], c: M.glow }),
    cyl(0.028, 0.028, 0.012, 6, { p: [0.16, 0.545, -0.31], c: M.glow }),
    box(0.3, 0.03, 0.02, { p: [0, 0.3, -0.435], c: M.glow }),
  ];
  const turretP: V3 = [0, 0.4, -0.05];
  const wheel = (z: number): Part => {
    const p: V3 = [0, 0.12, z];
    const w = (sx: number) => [
      cyl(0.12, 0.12, 0.05, 8, { p: [sx * 0.41, 0.12, z], r: [0, 0, PI / 2], c: M.steel }),
      box(0.02, 0.2, 0.04, { p: [sx * 0.44, 0.12, z], c: M.light }),
      box(0.02, 0.04, 0.2, { p: [sx * 0.44, 0.12, z], c: M.light }),
    ];
    return { hull: about(p, [...w(-1), ...w(1)]), pivot: p, kind: "wheel", amp: 0.12, speed: 1 };
  };
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      wheel(0.3),
      wheel(0),
      wheel(-0.3),
      {
        hull: about(turretP, [
          cyl(0.2, 0.24, 0.16, 8, { p: [0, 0.41, -0.05], c: M.plate, c2: M.light }),
          cyl(0.05, 0.062, 0.58, 8, { p: [0, 0.43, 0.37], r: [PI / 2, 0, 0], c: M.dark, c2: M.steel }),
          box(0.15, 0.1, 0.1, { p: [0, 0.43, 0.66], c: M.plate }),
          box(0.1, 0.07, 0.12, { p: [0.13, 0.52, -0.08], c: M.dark }),
        ]),
        glow: about(turretP, [
          cyl(0.035, 0.035, 0.012, 8, { p: [0, 0.43, 0.715], r: [PI / 2, 0, 0], c: M.glow }),
          box(0.06, 0.03, 0.02, { p: [0.13, 0.52, -0.015], c: M.glow }),
        ]),
        pivot: turretP,
        kind: "sway",
        axis: "y",
        amp: 0.3,
        speed: 0.8,
      },
    ],
    step: 0,
    lift: 0,
    bob: 0.008,
    sway: 0.01,
    top: 0.66,
    radius: 0.56,
  };
}

function gunship(): Rig {
  const hull = [
    box(0.2, 0.16, 0.56, { c: M.steel, c2: M.plate }),
    cone(0.1, 0.24, 6, { p: [0, -0.01, 0.39], r: [PI / 2, 0, 0], c: M.plate, c2: M.light }),
    sph(0.09, { p: [0, 0.08, 0.16], s: [1, 0.7, 1.6], c: M.dark }, 8, 6),
    box(0.62, 0.03, 0.17, { p: [0, 0.02, -0.02], c: M.plate, c2: M.light }),
    tor(0.13, 0.022, { p: [-0.36, 0.05, -0.02], r: [PI / 2, 0, 0], c: M.dark }, 5, 14),
    tor(0.13, 0.022, { p: [0.36, 0.05, -0.02], r: [PI / 2, 0, 0], c: M.dark }, 5, 14),
    cyl(0.04, 0.05, 0.1, 6, { p: [-0.36, 0.03, -0.02], c: M.steel }),
    cyl(0.04, 0.05, 0.1, 6, { p: [0.36, 0.03, -0.02], c: M.steel }),
    box(0.06, 0.06, 0.36, { p: [0, 0.02, -0.43], c: M.steel }),
    box(0.26, 0.02, 0.1, { p: [0, 0.04, -0.59], c: M.plate }),
    box(0.02, 0.15, 0.1, { p: [0, 0.1, -0.59], c: M.plate }),
    cyl(0.026, 0.026, 0.22, 6, { p: [0, -0.1, 0.3], r: [PI / 2, 0, 0], c: M.dark }),
  ];
  const glow = [
    cyl(0.07, 0.07, 0.012, 8, { p: [-0.36, -0.025, -0.02], c: M.warn }),
    cyl(0.07, 0.07, 0.012, 8, { p: [0.36, -0.025, -0.02], c: M.warn }),
    sph(0.02, { p: [-0.5, 0.03, -0.02], c: M.glow }, 6, 5),
    sph(0.02, { p: [0.5, 0.03, -0.02], c: M.glow }, 6, 5),
    cyl(0.02, 0.02, 0.012, 6, { p: [0, -0.1, 0.415], r: [PI / 2, 0, 0], c: M.glow }),
    box(0.04, 0.04, 0.02, { p: [0, 0.02, -0.615], c: M.glow }),
  ];
  const rotor = (sx: number): Part => ({
    hull: merge([box(0.25, 0.008, 0.03, { c: M.light }), box(0.03, 0.008, 0.25, { c: M.light }), cyl(0.02, 0.02, 0.03, 6, { c: M.dark })]),
    pivot: [sx * 0.36, 0.1, -0.02],
    kind: "rotor",
    amp: 1,
    speed: sx * 24,
  });
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: [rotor(-1), rotor(1)],
    hover: 0.05,
    lean: 0.2,
    top: 0.3,
    radius: 0.4,
  };
}

function dread(): Rig {
  const hull = [
    box(0.6, 0.3, 0.9, { p: [0, 0.62, 0], c: M.steel, c2: M.plate }),
    box(0.44, 0.16, 0.6, { p: [0, 0.84, -0.06], c: M.plate, c2: M.light }),
    box(0.5, 0.24, 0.24, { p: [0, 0.6, 0.5], r: [0.5, 0, 0], c: M.plate, c2: M.light }),
    box(0.2, 0.12, 0.16, { p: [0, 0.98, 0.1], c: M.dark }),
    box(0.06, 0.42, 0.62, { p: [-0.38, 0.66, 0.02], r: [0, 0, 0.15], c: M.light }),
    box(0.06, 0.42, 0.62, { p: [0.38, 0.66, 0.02], r: [0, 0, -0.15], c: M.light }),
    cyl(0.06, 0.072, 0.62, 8, { p: [-0.16, 0.87, 0.42], r: [PI / 2, 0, 0], c: M.dark, c2: M.steel }),
    cyl(0.06, 0.072, 0.62, 8, { p: [0.16, 0.87, 0.42], r: [PI / 2, 0, 0], c: M.dark, c2: M.steel }),
    box(0.13, 0.1, 0.08, { p: [-0.16, 0.87, 0.73], c: M.plate }),
    box(0.13, 0.1, 0.08, { p: [0.16, 0.87, 0.73], c: M.plate }),
    cyl(0.05, 0.062, 0.32, 8, { p: [-0.14, 1.02, -0.3], c: M.dark }),
    cyl(0.05, 0.062, 0.32, 8, { p: [0.14, 1.02, -0.3], c: M.dark }),
    cyl(0.2, 0.16, 0.14, 10, { p: [0, 0.43, 0], c: M.dark }),
    box(0.5, 0.2, 0.14, { p: [0, 0.64, -0.5], c: M.dark }),
  ];
  const glow = [
    box(0.16, 0.04, 0.02, { p: [0, 0.99, 0.185], c: M.glow }),
    cyl(0.04, 0.04, 0.012, 8, { p: [-0.16, 0.87, 0.775], r: [PI / 2, 0, 0], c: M.warn }),
    cyl(0.04, 0.04, 0.012, 8, { p: [0.16, 0.87, 0.775], r: [PI / 2, 0, 0], c: M.warn }),
    cyl(0.04, 0.04, 0.012, 8, { p: [-0.14, 1.185, -0.3], c: M.glow }),
    cyl(0.04, 0.04, 0.012, 8, { p: [0.14, 1.185, -0.3], c: M.glow }),
    box(0.4, 0.04, 0.02, { p: [0, 0.66, -0.575], c: M.glow }),
    box(0.4, 0.04, 0.02, { p: [0, 0.58, -0.575], c: M.glow }),
  ];
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) glow.push(box(0.02, 0.05, 0.12, { p: [sx * 0.43, 0.7, 0.2 - i * 0.2], r: [0, 0, sx * -0.15], c: M.glow }));
  const legs = (set: number): G[] => {
    const out: G[] = [];
    for (const [sx, z] of set === 0 ? [[-1, 0.32], [1, -0.32]] : [[1, 0.32], [-1, -0.32]]) {
      const dz = z > 0 ? 0.2 : -0.2;
      const hip: V3 = [sx * 0.3, 0.58, z];
      const knee: V3 = [sx * 0.54, 0.76, z + dz * 0.5];
      const foot: V3 = [sx * 0.58, 0.05, z + dz];
      out.push(
        strut(hip, knee, 0.09, 0.08, 6, M.steel),
        strut(knee, foot, 0.075, 0.055, 6, M.plate, M.dark),
        sph(0.1, { p: knee, c: M.dark }, 8, 6),
        box(0.2, 0.16, 0.2, { p: [knee[0] + sx * 0.03, knee[1] + 0.06, knee[2]], c: M.light }),
        cyl(0.11, 0.14, 0.07, 8, { p: [foot[0], 0.035, foot[2]], c: M.dark, c2: M.steel }),
      );
    }
    return out;
  };
  const coreP: V3 = [0, 0.4, 0];
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge(legs(0)), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge(legs(1)), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
      { glow: merge([sph(0.13, { c: M.glow }, 10, 7)]), pivot: coreP, kind: "pulse", amp: 0.16, speed: 5 },
    ],
    stride: 5.2,
    step: 0.16,
    lift: 0.1,
    bob: 0.028,
    sway: 0.04,
    top: 1.22,
    radius: 0.78,
  };
}

/* ----------------------------------------------------------------- hybrid */

function chimera(): Rig {
  const hull = [
    sph(0.24, { p: [0, 0.42, -0.17], s: [1, 0.9, 1.4], c: Y.dark, c2: Y.flesh }, 12, 8),
    sph(0.22, { p: [0, 0.44, 0.14], c: Y.flesh, c2: Y.flesh2 }, 10, 7),
    dome(0.25, { p: [0, 0.46, 0.14], s: [1.06, 0.78, 0.9], c: Y.plate2, c2: Y.plate }, 12, 5),
    box(0.17, 0.14, 0.27, { p: [0, 0.47, 0.43], c: Y.plate2, c2: Y.plate }),
    box(0.15, 0.08, 0.14, { p: [0, 0.5, 0.57], r: [0.5, 0, 0], c: Y.plate }),
    box(0.12, 0.05, 0.2, { p: [0, 0.375, 0.45], c: Y.plate2 }),
    cone(0.03, 0.2, 5, { p: [-0.09, 0.58, 0.34], r: [-0.7, 0, 0.2], c: Y.plate }),
    cone(0.03, 0.2, 5, { p: [0.09, 0.58, 0.34], r: [-0.7, 0, -0.2], c: Y.plate }),
  ];
  const glow = [box(0.175, 0.03, 0.02, { p: [0, 0.49, 0.566], c: Y.eye }), box(0.02, 0.05, 0.16, { p: [-0.235, 0.42, -0.17], c: Y.glow }), box(0.02, 0.05, 0.16, { p: [0.235, 0.42, -0.17], c: Y.glow })];
  for (let i = 0; i < 4; i++) glow.push(oct(0.055, { p: [0, 0.66 - i * 0.02, 0.02 - i * 0.14], s: [0.6, 1.7 - i * 0.2, 0.6], r: [-0.3, 0, 0], c: Y.glow }));
  const front: LegOpts = { hipX: 0.16, hipY: 0.38, reach: 0.13, kneeY: 0.44, r: 0.048, c: Y.plate2, c2: Y.plate, dz: 0.08 };
  const rear: LegOpts = { hipX: 0.15, hipY: 0.36, reach: 0.13, kneeY: 0.46, r: 0.052, c: Y.dark, c2: Y.flesh2, dz: -0.1 };
  const tailP: V3 = [0, 0.44, -0.44];
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge([...leg(-1, 0.2, front), ...leg(1, -0.26, rear)]), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge([...leg(1, 0.2, front), ...leg(-1, -0.26, rear)]), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
      {
        hull: about(tailP, [cone(0.07, 0.5, 6, { p: [0, 0.46, -0.68], r: [-PI / 2 + 0.2, 0, 0], c: Y.dark, c2: Y.flesh })]),
        glow: about(tailP, [oct(0.05, { p: [0, 0.52, -0.94], s: [0.6, 0.6, 1.8], c: Y.glow })]),
        pivot: tailP,
        kind: "sway",
        axis: "y",
        amp: 0.45,
        speed: 3.2,
      },
    ],
    stride: 5.4,
    step: 0.14,
    lift: 0.09,
    bob: 0.03,
    sway: 0.04,
    top: 0.78,
    radius: 0.44,
  };
}

function wraith(): Rig {
  const hull = [
    sph(0.16, { s: [1, 0.5, 2], c: Y.dark, c2: Y.flesh }, 10, 7),
    box(0.19, 0.06, 0.2, { p: [0, 0.03, 0.26], c: Y.plate2, c2: Y.plate }),
    cone(0.03, 0.2, 5, { p: [-0.08, 0.04, 0.44], r: [PI / 2, 0, 0.15], c: Y.plate }),
    cone(0.03, 0.2, 5, { p: [0.08, 0.04, 0.44], r: [PI / 2, 0, -0.15], c: Y.plate }),
    box(0.03, 0.06, 0.4, { p: [0, 0.08, -0.05], c: Y.plate2 }),
  ];
  const glow = [
    sph(0.022, { p: [-0.06, 0.05, 0.365], c: Y.eye }, 6, 5),
    sph(0.022, { p: [0.06, 0.05, 0.365], c: Y.eye }, 6, 5),
    box(0.05, 0.02, 0.4, { p: [0, -0.075, -0.02], c: Y.glow }),
  ];
  const wing = merge([
    box(0.36, 0.022, 0.36, { p: [0.19, 0, 0], r: [0, 0.3, 0], c: Y.flesh, c2: Y.flesh2 }),
    box(0.28, 0.016, 0.2, { p: [0.47, 0, -0.09], r: [0, 0.6, 0], c: Y.flesh2 }),
    box(0.4, 0.03, 0.05, { p: [0.22, 0.012, 0.15], r: [0, 0.28, 0], c: Y.plate }),
  ]);
  const wingGlow = merge([box(0.3, 0.012, 0.03, { p: [0.5, 0.012, -0.2], r: [0, 0.6, 0], c: Y.glow }), sph(0.03, { p: [0.62, 0, -0.14], c: Y.eye }, 6, 5)]);
  const tailP: V3 = [0, 0, -0.3];
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: wing, glow: wingGlow, pivot: [0.1, 0, 0], kind: "wingL", amp: 0.5, speed: 6.5 },
      { hull: place(wing, { s: [-1, 1, 1] }), glow: place(wingGlow, { s: [-1, 1, 1] }), pivot: [-0.1, 0, 0], kind: "wingR", amp: 0.5, speed: 6.5 },
      {
        hull: about(tailP, [box(0.02, 0.012, 0.5, { p: [-0.05, 0, -0.55], c: Y.flesh2 }), box(0.02, 0.012, 0.6, { p: [0.05, 0, -0.6], c: Y.flesh2 })]),
        glow: about(tailP, [sph(0.026, { p: [-0.05, 0, -0.8], c: Y.glow }, 6, 5), sph(0.026, { p: [0.05, 0, -0.9], c: Y.glow }, 6, 5)]),
        pivot: tailP,
        kind: "sway",
        amp: 0.3,
        speed: 3.4,
      },
    ],
    hover: 0.1,
    lean: 0.12,
    top: 0.26,
    radius: 0.42,
  };
}

function overlord(): Rig {
  const hull = [
    lathe(
      [
        [0.02, 0.3],
        [0.34, 0.36],
        [0.43, 0.6],
        [0.3, 0.9],
        [0.17, 1.02],
        [0.02, 1.06],
      ],
      12,
      { c: Y.dark, c2: Y.flesh2 },
    ),
    tor(0.4, 0.07, { p: [0, 0.62, 0], r: [PI / 2, 0, 0], c: Y.plate2, c2: Y.plate }, 6, 18),
    box(0.3, 0.38, 0.08, { p: [0, 0.74, 0.33], r: [-0.15, 0, 0], c: Y.plate2, c2: Y.plate }),
    dome(0.2, { p: [-0.34, 0.84, 0], s: [1, 0.8, 1.2], c: Y.plate }, 10, 5),
    dome(0.2, { p: [0.34, 0.84, 0], s: [1, 0.8, 1.2], c: Y.plate }, 10, 5),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    hull.push(cone(0.055, 0.42, 4, { p: [Math.sin(a) * 0.2, 1.18, Math.cos(a) * 0.2], r: [Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35], c: Y.plate }));
  }
  const glow = [sph(0.11, { p: [0, 0.76, 0.365], s: [1, 1.3, 0.55], c: Y.eye }, 10, 7)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    glow.push(sph(0.04, { p: [Math.sin(a) * 0.47, 0.62, Math.cos(a) * 0.47], c: Y.glow }, 6, 5));
    if (i !== 0) glow.push(box(0.022, 0.26, 0.022, { p: [Math.sin(a) * 0.4, 0.44, Math.cos(a) * 0.4], c: Y.glow }));
  }
  const legs = (set: number): G[] => {
    const out: G[] = [];
    for (const [sx, z] of set === 0 ? [[-1, 0.22], [1, -0.22]] : [[1, 0.22], [-1, -0.22]]) {
      const hip: V3 = [sx * 0.3, 0.46, z];
      const knee: V3 = [sx * 0.64, 0.78, z * 1.5];
      const foot: V3 = [sx * 0.72, 0.01, z * 1.9];
      out.push(strut(hip, knee, 0.075, 0.065, 6, Y.plate2), strut(knee, foot, 0.06, 0.018, 6, Y.plate, Y.plate2), sph(0.085, { p: knee, c: Y.flesh2 }, 8, 6));
    }
    return out;
  };
  const crownP: V3 = [0, 1.36, 0];
  const shards: G[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    shards.push(oct(0.06, { p: [Math.sin(a) * 0.34, (i % 2) * 0.06, Math.cos(a) * 0.34], s: [0.6, 1.9, 0.6], c: i % 2 ? Y.eye : Y.glow }));
  }
  const tendril = (sx: number): Part => {
    const p: V3 = [sx * 0.34, 0.52, -0.12];
    return {
      hull: about(p, [cone(0.035, 0.4, 5, { p: [sx * 0.36, 0.32, -0.14], r: [PI, 0, 0], c: Y.flesh, c2: Y.flesh2 }), cone(0.03, 0.34, 5, { p: [sx * 0.3, 0.35, -0.26], r: [PI, 0, 0], c: Y.flesh }) ]),
      glow: about(p, [sph(0.03, { p: [sx * 0.36, 0.12, -0.14], c: Y.glow }, 6, 5)]),
      pivot: p,
      kind: "sway",
      amp: 0.3,
      speed: 2.1,
      phase: sx,
    };
  };
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge(legs(0)), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge(legs(1)), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
      { glow: about(crownP, [...shards.map((s) => s.translate(0, crownP[1], 0)), tor(0.34, 0.01, { p: [0, crownP[1] - 0.02, 0], r: [PI / 2, 0, 0], c: Y.glow }, 4, 26)]), pivot: crownP, kind: "spin", amp: 1, speed: 0.9 },
      tendril(-1),
      tendril(1),
    ],
    stride: 5,
    step: 0.14,
    lift: 0.1,
    bob: 0.03,
    sway: 0.03,
    top: 1.55,
    radius: 0.82,
  };
}

const BUILD: Record<EnemyId, () => Rig> = { mite, brood, husk, spore, titan, drone, walker, siege, gunship, dread, chimera, wraith, overlord };
const rigs = new Map<EnemyId, Rig>();
function rigOf(type: EnemyId) {
  let r = rigs.get(type);
  if (!r) {
    r = BUILD[type]();
    rigs.set(type, r);
  }
  return r;
}

/* -------------------------------------------------------------------- rig */

const ICE = new Color("#8fd8ff");
const WHITE = new Color("#ffffff");

const EnemyUnit = memo(function EnemyUnit({ slot }: { slot: number }) {
  const [type, setType] = useState<EnemyId | null>(null);
  const rig = type ? rigOf(type) : null;
  // One private surface per slot, so a hit can flash this body alone.
  const mats = useMemo(() => ({ flesh: MAT.flesh.clone(), metal: MAT.metal.clone(), armor: MAT.armor.clone() }), []);
  useEffect(
    () => () => {
      mats.flesh.dispose();
      mats.metal.dispose();
      mats.armor.dispose();
    },
    [mats],
  );
  const root = useRef<Group>(null);
  const body = useRef<Group>(null);
  const parts = useRef<(Group | null)[]>([]);
  const pose = useRef({ yaw: 0, t: slot * 0.731, type: null as EnemyId | null });

  useFrame((_, rawDt) => {
    const e = engine.enemies[slot];
    const want = e.alive ? e.type : null;
    if (want !== type) {
      setType(want);
      return;
    }
    const g = root.current;
    const b = body.current;
    if (!e.alive || !rig || !g || !b) return;
    const dt = Math.min(rawDt, 0.05);
    const p = pose.current;
    if (p.type !== e.type) {
      p.type = e.type;
      p.yaw = e.yaw;
    }
    p.t += dt;
    const now = engine.visualTime;
    const sc = e.scale;
    const slowed = engine.time < e.slowUntil;
    p.yaw = lerpAngle(p.yaw, e.yaw, 1 - Math.exp(-dt * 9));

    // Emerge from the gate: grow and settle.
    const born = Math.min(1, (now - e.spawnT) / 0.45);
    const grow = born < 1 ? 0.25 + 0.75 * (1 - Math.pow(1 - born, 3)) : 1;
    const hitPunch = 1 + e.hitFlash * 0.07;
    g.scale.setScalar(sc * grow * hitPunch);
    g.rotation.y = p.yaw;

    const phase = (e.dist / sc) * rig.stride;
    const sin = Math.sin(phase);
    const cos = Math.cos(phase);
    if (e.flying) {
      g.position.set(e.x, e.y + Math.sin(p.t * 2.2 + slot) * rig.hover, e.z);
      b.rotation.x = rig.lean * (slowed ? 0.4 : 1);
      b.rotation.z = Math.sin(p.t * 1.4 + slot) * 0.08;
      b.position.y = 0;
    } else {
      g.position.set(e.x, 0.03, e.z);
      b.position.y = Math.abs(sin) * rig.bob;
      b.rotation.z = sin * rig.sway;
      b.rotation.x = 0;
    }
    const flap = slowed ? 0.45 : 1;
    for (let i = 0; i < rig.parts.length; i++) {
      const pg = parts.current[i];
      if (!pg) continue;
      const pt = rig.parts[i];
      const ph = pt.phase ?? 0;
      switch (pt.kind) {
        case "A":
          pg.position.z = sin * rig.step;
          pg.position.y = Math.max(0, cos) * rig.lift;
          break;
        case "B":
          pg.position.z = -sin * rig.step;
          pg.position.y = Math.max(0, -cos) * rig.lift;
          break;
        case "wingL":
          pg.rotation.z = Math.sin(p.t * pt.speed * flap) * pt.amp;
          break;
        case "wingR":
          pg.rotation.z = -Math.sin(p.t * pt.speed * flap) * pt.amp;
          break;
        case "rotor":
          pg.rotation.y = p.t * pt.speed;
          break;
        case "spin":
          pg.rotation.y = p.t * pt.speed;
          pg.position.y = pt.pivot[1] + Math.sin(p.t * 1.7) * 0.03;
          break;
        case "sway":
          pg.rotation[pt.axis ?? "x"] = Math.sin(p.t * pt.speed * flap + ph) * pt.amp;
          break;
        case "jaw":
          pg.rotation.x = (0.5 + 0.5 * Math.sin(p.t * pt.speed)) * pt.amp;
          break;
        case "wheel":
          pg.rotation.x = e.dist / sc / pt.amp;
          break;
        case "pulse":
          pg.scale.setScalar(1 + Math.sin(p.t * pt.speed) * pt.amp);
          break;
      }
    }

    // Surface: frost tint while slowed, white-hot flash on a hit.
    const m = mats[rig.mat] as MeshStandardMaterial;
    const chill = slowed ? 0.55 : 0;
    m.color.copy(WHITE).lerp(ICE, chill);
    const f = e.hitFlash * e.hitFlash;
    const glare = e.boss ? 0.2 : 0.34;
    m.emissive.setRGB(f * glare + chill * 0.05, f * glare * 0.94 + chill * 0.12, f * glare * 0.86 + chill * 0.2);
  });

  if (!rig || !type) return null;
  const m = mats[rig.mat];
  return (
    <group ref={root}>
      <group ref={body}>
        <mesh geometry={rig.hull} material={m} castShadow />
        {rig.glow ? <mesh geometry={rig.glow} material={MAT.glow} /> : null}
        {rig.parts.map((pt, i) => (
          <group
            key={i}
            position={pt.pivot}
            ref={(el) => {
              parts.current[i] = el;
            }}
          >
            {pt.hull ? <mesh geometry={pt.hull} material={m} castShadow={pt.kind === "wingL" || pt.kind === "wingR"} /> : null}
            {pt.glow ? <mesh geometry={pt.glow} material={MAT.glow} /> : null}
          </group>
        ))}
      </group>
    </group>
  );
});

/* --------------------------------------------------------------- overlays */

const barVert = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aInfo;
varying vec2 vUv;
varying vec3 vInfo;
void main() {
  vUv = uv;
  vInfo = aInfo;
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  mv.xy += position.xy * vec2(aInfo.x, aInfo.x > 1.2 ? 0.13 : 0.085);
  gl_Position = projectionMatrix * mv;
}
`;
const barFrag = /* glsl */ `
varying vec2 vUv;
varying vec3 vInfo;
void main() {
  if (vInfo.z < 0.01) discard;
  float hp = vInfo.y;
  float aspect = vInfo.x / (vInfo.x > 1.2 ? 0.13 : 0.085);
  float bx = min(vUv.x, 1.0 - vUv.x) * aspect;
  float by = min(vUv.y, 1.0 - vUv.y);
  float inner = step(0.2, bx) * step(0.2, by);
  vec3 col = mix(vec3(0.85, 0.08, 0.07), vec3(0.9, 0.48, 0.04), smoothstep(0.15, 0.5, hp));
  col = mix(col, vec3(0.12, 0.75, 0.3), smoothstep(0.5, 0.85, hp));
  float fill = step(vUv.x, hp) * inner;
  col = mix(vec3(0.015, 0.02, 0.03), col * (0.85 + 0.3 * vUv.y), fill);
  gl_FragColor = vec4(col, mix(0.72, 1.0, fill) * vInfo.z);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
const blobVert = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aInfo;
varying vec2 vUv;
varying float vA;
void main() {
  vUv = uv;
  vA = aInfo.y;
  vec3 p = aPos + vec3(position.x * aInfo.x, 0.0, -position.y * aInfo.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const blobFrag = /* glsl */ `
varying vec2 vUv;
varying float vA;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.25, d) * vA;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

function instanced() {
  const plane = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute("position", plane.attributes.position);
  g.setAttribute("uv", plane.attributes.uv);
  const pos = new InstancedBufferAttribute(new Float32Array(MAX_ENEMIES * 3), 3);
  const info = new InstancedBufferAttribute(new Float32Array(MAX_ENEMIES * 3), 3);
  g.setAttribute("aPos", pos);
  g.setAttribute("aInfo", info);
  g.instanceCount = 0;
  return { g, pos, info };
}

/** Health bars and soft ground shadows for every live enemy: two draw calls. */
function Overlays({ rich }: { rich: boolean }) {
  const bars = useMemo(instanced, []);
  const blobs = useMemo(instanced, []);
  useEffect(
    () => () => {
      bars.g.dispose();
      blobs.g.dispose();
    },
    [bars, blobs],
  );
  const barMat = useShader(() => ({ uniforms: {}, vertexShader: barVert, fragmentShader: barFrag, transparent: true, depthWrite: false, depthTest: false }));
  const blobMat = useShader(() => ({ uniforms: {}, vertexShader: blobVert, fragmentShader: blobFrag, transparent: true, depthWrite: false }));
  useFrame(() => {
    let nb = 0;
    let ns = 0;
    const strength = rich ? 0.3 : 0.55;
    for (const e of engine.enemies) {
      if (!e.alive) continue;
      const rig = rigOf(e.type);
      const sp = (blobs.pos.array as Float32Array);
      const si = (blobs.info.array as Float32Array);
      sp[ns * 3] = e.x;
      sp[ns * 3 + 1] = 0.06;
      sp[ns * 3 + 2] = e.z;
      si[ns * 3] = rig.radius * e.scale * (e.flying ? 2.1 : 2.7);
      si[ns * 3 + 1] = e.flying ? strength * 0.7 : strength;
      ns++;
      if (e.hp >= e.maxHp && !e.boss) continue;
      const bp = (bars.pos.array as Float32Array);
      const bi = (bars.info.array as Float32Array);
      bp[nb * 3] = e.x;
      bp[nb * 3 + 1] = (e.flying ? e.y : 0) + rig.top * e.scale + (e.boss ? 0.5 : 0.28);
      bp[nb * 3 + 2] = e.z;
      bi[nb * 3] = e.boss ? 1.9 : 0.5 + e.scale * 0.28;
      bi[nb * 3 + 1] = Math.max(0, e.hp / e.maxHp);
      bi[nb * 3 + 2] = 1;
      nb++;
    }
    bars.g.instanceCount = nb;
    blobs.g.instanceCount = ns;
    bars.pos.needsUpdate = bars.info.needsUpdate = true;
    blobs.pos.needsUpdate = blobs.info.needsUpdate = true;
  });
  return (
    <>
      <mesh geometry={blobs.g} material={blobMat} frustumCulled={false} renderOrder={2} />
      <mesh geometry={bars.g} material={barMat} frustumCulled={false} renderOrder={30} />
    </>
  );
}

const SLOTS = Array.from({ length: MAX_ENEMIES }, (_, i) => i);

export function EnemyLayer({ rich = true }: { rich?: boolean }) {
  return (
    <group>
      {SLOTS.map((i) => (
        <EnemyUnit key={i} slot={i} />
      ))}
      <Overlays rich={rich} />
    </group>
  );
}
