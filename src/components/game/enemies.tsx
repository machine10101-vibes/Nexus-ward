import { enemyDetails } from "./enemyDetails";
import { isSentinel, SENTINELS, type SentinelId } from "@/game/sentinels";
import { HUNTERS, isHunter, type HunterId } from "@/game/hunters";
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
import { ENEMIES, MAX_ENEMIES } from "@/game/config";
import type { Enemy, EnemyId } from "@/game/types";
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
  mat: "flesh" | "metal" | "armor" | "stone";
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

type LegOpts = { hipX: number; hipY: number; reach: number; kneeY: number; r: number; c: string; c2: string; dz?: number; pad?: number; rim?: string };
function leg(side: number, z: number, o: LegOpts): G[] {
  const hip: V3 = [side * o.hipX, o.hipY, z];
  const knee: V3 = [side * (o.hipX + o.reach * 0.55), o.kneeY, z + (o.dz ?? 0) * 0.4];
  const foot: V3 = [side * (o.hipX + o.reach), 0.01, z + (o.dz ?? 0)];
  const out = [strut(hip, knee, o.r, o.r * 0.8, 5, o.c), strut(knee, foot, o.r * 0.78, o.r * 0.28, 5, o.c2), sph(o.r * 0.95, { p: knee, c: o.c }, 6, 5)];
  // Collar and shin taper follow the existing gait including lift and fore/aft travel.
  const shin: V3 = [
    knee[0] * .59 + foot[0] * .41,
    knee[1] * .59 + foot[1] * .41,
    knee[2] * .59 + foot[2] * .41,
  ];
  const rim = o.rim ?? (o.c === M.dark ? M.warn : o.c === O.dark || o.c === O.bone ? "#ffac67" : "#c78bf0");
  out.push(
    strut(knee, shin, o.r * 1.22, o.r * .72, 7, o.c2, o.c),
    cyl(o.r * .8, o.r, o.r * .9, 8, {
      p: [knee[0] + side * o.r * .92, knee[1], knee[2]], r: [0, 0, side * Math.PI / 2], c: o.c, c2: rim,
    }),
    oct(o.r * .55, { p: [knee[0] + side * o.r * 1.38, knee[1], knee[2]], c: rim }),
  );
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
  // Split shell with sensory whiskers. All detail shares the moving hull.
  for (const x of [-1,1]) {
    hull.push(dome(.14,{p:[x*.078,.31,-.1],s:[.76,.59,1.64],r:[0,x*.14,-x*.38],c:O.shell,c2:"#ef6864"},9,4),
      strut([x*.052,.235,.34],[x*.174,.34,.46],.016,.006,5,O.belly,O.bone));
    glow.push(oct(.018,{p:[x*.174,.34,.46],c:O.glow}));
  }
  glow.push(strut([0,.382,-.22],[0,.39,.015],.012,.006,6,O.glow));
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
  // A clutch of translucent-looking eggs in dark sockets, larger toward the rear.
  for(const x of [-1,1]) for(let i=0;i<3;i++){
    const z=.035-i*.201, r=.067+.014*i, y=.493-i*.009;
    hull.push(sph(r*1.24,{p:[x*.161,y,z],c:O.belly,c2:"#c84956"},8,5),
      cone(.036,.17,6,{p:[x*.25,y-.022,z],r:[-.43,0,-x*.86],c:O.shell,c2:O.bone}));
    glow.push(sph(r,{p:[x*.18,y+.044,z],s:[.89,1.15,.95],c:i===1?"#ffc442":"#ff873d"},8,5));
  }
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
  // Overlapping dorsal scutes and luminous pores.
  for (let i = 0; i < 5; i++) {
    const z=.32-i*.165, y=.684-Math.abs(2-i)*.034;
    hull.push(cone(.092,.265,6,{p:[0,y+.106,z],r:[-.49,0,0],c:"#b8734d",c2:O.bone}));
    for (const s of [-1,1]) {
      hull.push(sph(.15,{p:[s*.26,y-.065,z],s:[1.38,.42,.74],r:[.2,0,-s*.56],c:O.dark,c2:"#df5640"},10,6));
      glow.push(sph(.034,{p:[s*.36,y-.064,z],c:"#ffcc4e"},6,4));
    }
  }
  for (const x of [-1,1]) {
    for(let i=0;i<3;i++){
      const z=.29-.28*i, w=i===1?.4:.345;
      hull.push(oct(.21,{p:[x*w,.494,z],r:[-.32,0,-x*.38],s:[.48,1.13,.93],c:"#6c2934",c2:"#f8ce92"}),
        cone(.056,.23,6,{p:[x*(w+.04),.609,z-.048],r:[-.72,0,-x*.54],c:O.shell,c2:O.bone}));
      glow.push(oct(.049,{p:[x*(w+.092),.5,z],s:[.48,.7,1.4],c:O.glow}));
    }
  }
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
    top: .98,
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
  for(let i=0;i<8;i++){
    const a=i*PI/4, x=Math.sin(a), z=Math.cos(a);
    hull.push(oct(.112,{p:[x*.165,.163,z*.165],r:[.77*z,0,-.77*x],s:[.62,1.47,.62],c:O.shell,c2:"#fc7a75"}));
    glow.push(sph(.032,{p:[x*.241,.256,z*.241],c:"#f6ed8e"},6,4));
  }
  glow.push(sph(.092,{p:[0,.256,0],c:O.glow},10,6));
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
  // Branched ivory rack framing the animated jaw.
  for (const x of [-1,1]) {
    const root: V3 = [x*.23,.59,.41], bend: V3 = [x*.49,.86,.56];
    hull.push(strut(root,bend,.116,.069,9,O.shell,O.bone),
      strut(bend,[x*.54,1.2,.33],.074,.003,9,"#b77a4d",O.bone),
      strut(bend,[x*.67,1.045,.667],.052,.002,7,"#ad573c",O.bone),
      strut([x*.358,.718,.49],[x*.318,1.03,.573],.056,.003,7,"#b77a4d",O.bone));
    for(let i=0;i<3;i++){
      hull.push(oct(.174,{p:[x*.44,.603,.18-.25*i],s:[.62,1,.92],c:O.shell,c2:"#e04f41"}));
      glow.push(oct(.071,{p:[x*.536,.602,.18-.25*i],s:[.35,1,.7],c:"#fcaf50"}));
    }
  }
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
  // Twin guarded sensor pods and raised chromed fenders.
  for(const x of [-1,1]){
    hull.push(box(.119,.065,.352,{p:[x*.176,.34,.018],r:[0,0,-x*.22],c:M.steel,c2:"#e9ac50"}),
      cyl(.065,.055,.117,10,{p:[x*.161,.318,.228],r:[PI/2,0,0],c:M.dark,c2:M.light}));
    glow.push(cyl(.04,.04,.012,10,{p:[x*.161,.318,.291],r:[PI/2,0,0],c:"#86f8ff"}));
  }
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
  for(const x of [-1,1]){
    hull.push(box(.214,.15,.314,{p:[x*.271,.871,.021],r:[-.16,0,-x*.31],c:"#86432a",c2:"#ffb13d"}),
      box(.151,.05,.242,{p:[x*.299,.957,.023],r:[-.16,0,-x*.31],c:M.dark,c2:M.steel}),
      cyl(.049,.048,.121,8,{p:[x*.27,.74,.414],r:[PI/2,0,0],c:M.dark,c2:M.steel}));
    for(let i=0;i<3;i++) glow.push(box(.019,.069,.024,{p:[x*.371,.835,.085-i*.072],r:[-.2,0,-x*.31],c:M.warn}));
  }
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
  for(const s of [-1,1]){
    for(let i=0;i<8;i++){
      const z=.38-i*.108;
      hull.push(box(.185,.063,.083,{p:[s*.327,.25,z],c:M.dark,c2:M.steel}),
        box(.147,.022,.037,{p:[s*.327,.288,z],c:i<2?"#ff9935":M.plate}));
    }
    hull.push(box(.155,.166,.355,{p:[s*.285,.376,-.16],r:[-.29,0,0],c:M.steel,c2:"#d97829"}));
    for(let j=0;j<4;j++){
      const p:V3=[s*(.25+.07*(j%2)),.302+Math.floor(j/2)*.069,.02];
      hull.push(cyl(.033,.036,.086,9,{p,r:[PI/2-.29,0,0],c:M.dark}));
      glow.push(sph(.017,{p:[p[0],p[1]+.012,.063],c:M.warn},6,5));
    }
  }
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
  // Angled mine plows ahead of each tread, split at the centerline.
  for(const x of [-1,1]){
    hull.push(box(.405,.225,.06,{p:[x*.209,.178,.554],r:[.28,x*.35,0],c:M.steel,c2:M.light}),
      box(.422,.056,.078,{p:[x*.209,.071,.525],r:[.28,x*.35,0],c:M.dark}));
    for(let j=0;j<4;j++) hull.push(box(.045,.158,.021,{p:[x*(.074+.087*j),.179,.645-j*.032],r:[.28,x*.35,x*.29],c:j%2?M.dark:"#ffae37"}));
    glow.push(box(.092,.024,.032,{p:[x*.293,.272,.594],r:[0,x*.35,0],c:"#fff1b9"}));
  }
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
  for(const x of [-1,1]){
    hull.push(tor(.147,.014,{p:[x*.36,.078,-.02],r:[PI/2,0,0],c:M.steel,c2:M.light},5,24),
      cyl(.079,.067,.247,8,{p:[x*.177,-.048,.1],r:[PI/2,0,0],c:M.dark,c2:"#ec893a"}),
      box(.021,.139,.18,{p:[x*.133,.076,-.568],r:[-.47,0,-x*.35],c:M.plate,c2:"#ff972e"}));
    for(let j=0;j<3;j++){
      const a=j*2*PI/3, tip: V3=[x*.177+.035*Math.cos(a),-.048+.035*Math.sin(a),.233];
      hull.push(cyl(.023,.023,.055,6,{p:tip,r:[PI/2,0,0],c:M.dark}));
      glow.push(oct(.015,{p:[tip[0],tip[1],.262],c:M.glow}));
    }
  }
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
  // Elevated missile racks face forward, above the walking pivots.
  for(const x of [-1,1]){
    hull.push(strut([x*.19,.79,0],[x*.39,1.058,.06],.083,.068,8,M.steel,M.light),
      box(.32,.24,.448,{p:[x*.412,1.109,.08],c:"#944030",c2:"#ff953d"}),
      box(.286,.214,.066,{p:[x*.412,1.109,.314],c:M.dark}),
      box(.299,.035,.363,{p:[x*.412,1.245,.08],c:M.plate,c2:M.light}));
    for(let i=-1;i<=1;i++) for(const dy of [-.046,.046]){
      hull.push(cyl(.041,.041,.059,8,{p:[x*.412+i*.088,1.109+dy,.351],r:[PI/2,0,0],c:M.steel,c2:M.plate}));
      glow.push(oct(.028,{p:[x*.412+i*.088,1.109+dy,.384],c:M.glow}));
    }
  }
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
  for(let i=0;i<6;i++){
    const z=.2-i*.088;
    hull.push(oct(.097,{p:[0,.1,z],s:[.77,1.5-i*.12,.75],r:[-.54,0,0],c:Y.flesh,c2:Y.plate}));
  }
  const wing = merge([
    ...Array.from({length:7},(_,i)=>oct(.138,{p:[.147+i*.077,.012,-.126-i*.044],
      s:[.52,.27,2.25-i*.13],r:[0,-.39,0],c:Y.dark,c2:i%2?Y.flesh2:Y.plate2})),
    box(0.36, 0.022, 0.36, { p: [0.19, 0, 0], r: [0, 0.3, 0], c: Y.flesh, c2: Y.flesh2 }),
    box(0.28, 0.016, 0.2, { p: [0.47, 0, -0.09], r: [0, 0.6, 0], c: Y.flesh2 }),
    box(0.4, 0.03, 0.05, { p: [0.22, 0.012, 0.15], r: [0, 0.28, 0], c: Y.plate }),
  ]);
  const wingGlow = merge([...Array.from({length:7},(_,i)=>oct(.022,{p:[.19+i*.077,.046,-.184-i*.044],s:[1,1,2],c:Y.eye})),box(0.3, 0.012, 0.03, { p: [0.5, 0.012, -0.2], r: [0, 0.6, 0], c: Y.glow }), sph(0.03, { p: [0.62, 0, -0.14], c: Y.eye }, 6, 5)]);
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

/* ----------------------------------------------------------- organic, later */

/** Line soldier of the swarm: upright, shield-browed, carrying two scythes. */
function myrmidon(): Rig {
  const hull = [
    sph(0.22, { p: [0, 0.38, -0.2], s: [1, 0.85, 1.35], c: O.dark, c2: O.belly }, 10, 7),
    sph(0.18, { p: [0, 0.5, 0.06], s: [1.05, 1.15, 0.9], c: O.shell, c2: O.shell2 }, 10, 7),
    dome(0.21, { p: [0, 0.66, 0.2], r: [0.95, 0, 0], s: [1.2, 0.8, 1.1], c: O.shell2 }, 12, 4),
    sph(0.11, { p: [0, 0.62, 0.22], c: O.dark }, 8, 6),
    cone(0.04, 0.24, 5, { p: [-0.17, 0.84, 0.2], r: [0, 0, 0.6], c: O.bone }),
    cone(0.04, 0.24, 5, { p: [0.17, 0.84, 0.2], r: [0, 0, -0.6], c: O.bone }),
    cone(0.03, 0.16, 5, { p: [0, 0.56, -0.18], r: [-0.7, 0, 0], c: O.bone }),
    cone(0.03, 0.14, 5, { p: [0, 0.52, -0.34], r: [-0.9, 0, 0], c: O.bone }),
  ];
  const glow = [
    sph(0.026, { p: [-0.06, 0.65, 0.31], c: O.glow }, 6, 5),
    sph(0.026, { p: [0.06, 0.65, 0.31], c: O.glow }, 6, 5),
    box(0.02, 0.12, 0.03, { p: [0, 0.52, 0.23], c: O.glow }),
    sph(0.055, { p: [-0.17, 0.36, -0.32], c: O.glow }, 6, 5),
    sph(0.055, { p: [0.17, 0.36, -0.32], c: O.glow }, 6, 5),
  ];
  const arm = (s: number): Part => {
    const p: V3 = [s * 0.18, 0.55, 0.1];
    return {
      hull: about(p, [
        strut(p, [s * 0.34, 0.46, 0.22], 0.05, 0.045, 5, O.shell),
        strut([s * 0.34, 0.46, 0.22], [s * 0.3, 0.6, 0.42], 0.042, 0.035, 5, O.dark),
        strut([s * 0.3, 0.6, 0.42], [s * 0.2, 0.28, 0.66], 0.05, 0.004, 4, O.bone),
      ]),
      pivot: p,
      kind: "sway",
      amp: 0.28,
      speed: 4.2,
      phase: s > 0 ? PI : 0,
    };
  };
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [...gait([0.05, -0.2], { hipX: 0.14, hipY: 0.34, reach: 0.21, kneeY: 0.5, r: 0.045, c: O.dark, c2: O.bone }, [0.1, -0.12]), arm(-1), arm(1)],
    stride: 6,
    step: 0.13,
    lift: 0.08,
    bob: 0.024,
    top: 0.95,
    radius: 0.45,
  };
}

/** A drifting flower: petals beating around a seed that glows, roots trailing. */
function bloom(): Rig {
  const hull: G[] = [
    sph(0.14, { s: [1, 0.85, 1], c: O.dark, c2: O.shell }, 10, 7),
    cone(0.09, 0.18, 8, { p: [0, -0.14, 0], r: [PI, 0, 0], c: O.belly }),
  ];
  const glow: G[] = [sph(0.085, { p: [0, 0.12, 0], c: O.glow }, 10, 7)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    glow.push(sph(0.02, { p: [Math.sin(a) * 0.1, 0.19, Math.cos(a) * 0.1], c: O.glow }, 5, 4));
    hull.push(cone(0.03, 0.14, 4, { p: [Math.sin(a) * 0.14, 0.11, Math.cos(a) * 0.14], r: [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5], c: O.bone }));
  }
  for(let i=0;i<12;i++){
    const a=i*PI/6, x=Math.sin(a), z=Math.cos(a);
    const tip:V3=[x*.31,.28+.06*(i%2),z*.31];
    hull.push(strut([x*.06,.07,z*.06],tip,.018,.009,6,"#ffae79"),
      sph(.12,{p:[x*.176,.158,z*.176],s:[.53,.26,1.19],r:[-.61,a,0],c:"#9e174b",c2:"#ff868b"},9,6));
    glow.push(sph(.029,{p:tip,c:"#ffde78"},7,5));
  }
  const petals = (side: number): Part => {
    const out: G[] = [];
    for (let i = 0; i < 3; i++) {
      const a = side * (PI / 2) + (i - 1) * 0.9;
      const x = Math.sin(a);
      const z = Math.cos(a);
      out.push(
        sph(0.17, { p: [x * 0.27, 0.02, z * 0.27], s: [0.62, 0.14, 1.25], r: [0, a, 0], c: O.shell2 }, 8, 5),
        sph(0.09, { p: [x * 0.44, 0.04, z * 0.44], s: [0.5, 0.16, 1.2], r: [0, a, 0], c: "#e8788c" }, 6, 4),
      );
    }
    return { hull: merge(out), pivot: [side * 0.06, 0, 0], kind: side > 0 ? "wingL" : "wingR", amp: 0.34, speed: 4.6 };
  };
  const p1 = petals(1);
  const p2 = petals(-1);
  p1.hull!.translate(-0.06, 0, 0);
  p2.hull!.translate(0.06, 0, 0);
  const roots: G[] = [];
  const tips: G[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + 0.4;
    const x = Math.cos(a) * 0.08;
    const z = Math.sin(a) * 0.08;
    roots.push(strut([x, -0.16, z], [x * 2, -0.48 - (i % 2) * 0.12, z * 2 - 0.06], 0.022, 0.004, 4, O.belly));
    tips.push(sph(0.016, { p: [x * 2, -0.48 - (i % 2) * 0.12, z * 2 - 0.06], c: O.glow }, 5, 4));
  }
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [p1, p2, { hull: about([0, -0.16, 0], roots), glow: about([0, -0.16, 0], tips), pivot: [0, -0.16, 0], kind: "sway", amp: 0.2, speed: 2.1 }],
    hover: 0.11,
    lean: 0.06,
    top: 0.3,
    radius: 0.46,
  };
}

/** The living hill: moss-backed, tusked, with a garden of caps on its spine. */
function colossus(): Rig {
  const hull = [
    sph(0.46, { p: [0, 0.66, -0.08], s: [1.15, 0.95, 1.3], c: O.dark, c2: O.belly }, 14, 10),
    dome(0.5, { p: [0, 0.78, -0.14], s: [1.14, 0.95, 1.2], c: "#3c2a1e", c2: "#5f7a3c" }, 14, 6),
    sph(0.22, { p: [0, 0.52, 0.56], s: [1.15, 0.95, 1], c: O.shell, c2: O.shell2 }, 10, 7),
    dome(0.2, { p: [0, 0.62, 0.6], s: [1.3, 0.8, 1], c: O.bone }, 10, 4),
    strut([-0.14, 0.42, 0.68], [-0.34, 0.2, 0.98], 0.06, 0.012, 6, O.bone),
    strut([0.14, 0.42, 0.68], [0.34, 0.2, 0.98], 0.06, 0.012, 6, O.bone),
    strut([-0.34, 0.2, 0.98], [-0.24, 0.42, 1.1], 0.026, 0.004, 5, O.bone),
    strut([0.34, 0.2, 0.98], [0.24, 0.42, 1.1], 0.026, 0.004, 5, O.bone),
  ];
  const glow: G[] = [];
  // Caps grown along the back, each with a lit rim.
  const caps: [number, number, number, number][] = [
    [0, 1.3, 0.04, 0.2],
    [-0.28, 1.14, -0.3, 0.15],
    [0.26, 1.18, -0.24, 0.17],
    [0.05, 1.12, -0.52, 0.13],
    [-0.24, 1.14, 0.2, 0.11],
  ];
  for (const [x, y, z, r] of caps) {
    hull.push(cyl(r * 0.25, r * 0.34, 0.26, 6, { p: [x, y - 0.1, z], c: O.bone }), dome(r, { p: [x, y, z], s: [1, 0.62, 1], c: O.shell, c2: O.shell2 }, 12, 4));
    glow.push(tor(r * 0.93, r * 0.07, { p: [x, y, z], r: [PI / 2, 0, 0], c: O.glow }, 4, 18));
  }
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) glow.push(sph(0.07 - i * 0.012, { p: [sx * 0.5, 0.62 - i * 0.02, 0.14 - i * 0.25], c: O.glow }, 8, 6));
    glow.push(sph(0.03, { p: [sx * 0.11, 0.6, 0.76], c: O.glow }, 6, 5));
  }
  // Segmented carapace, an armored brow and recurved tusks.
  for (const side of [-1,1]) {
    for(let j=0;j<4;j++){
      const z=0.25-j*0.23;
      hull.push(
        sph(0.227,{p:[side*0.385,0.896+0.048*Math.sin(j),z],r:[0,0,-side*0.65],s:[1.52,0.49,0.98],c:O.dark,c2:"#ba532b"},9,6),
        strut([side*0.475,0.93,z],[side*(0.706-0.024*j),1.175+0.06*Math.sin(j),z-0.13],0.087,0.006,6,"#b67948",O.bone),
      );
      glow.push(sph(0.036,{p:[side*0.578,0.83,z],c:O.glow},7,4));
    }
    hull.push(
      strut([side*0.161,0.54,0.65],[side*0.352,0.566,0.918],0.09,0.064,7,"#6a3829",O.bone),
      strut([side*0.352,0.566,0.918],[side*0.21,0.742,1.039],0.064,0.003,7,O.bone),
      oct(0.134,{p:[side*0.125,0.754,0.594],s:[0.93,1.15,1.38],c:O.shell,c2:"#c28451"}),
    );
    glow.push(oct(0.061,{p:[side*0.104,0.595,0.768],s:[1,0.58,0.53],c:O.glow}));
  }
  const limb = (sx: number, z: number): G[] => [
    strut([sx * 0.36, 0.62, z], [sx * 0.52, 0.32, z + (z > 0 ? 0.08 : -0.08)], 0.17, 0.13, 7, O.dark, O.belly),
    strut([sx * 0.52, 0.32, z + (z > 0 ? 0.08 : -0.08)], [sx * 0.54, 0.04, z + (z > 0 ? 0.14 : -0.14)], 0.13, 0.12, 7, O.shell),
    cyl(0.15, 0.19, 0.09, 8, { p: [sx * 0.54, 0.045, z + (z > 0 ? 0.14 : -0.14)], c: O.dark }),
  ];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge([...limb(-1, 0.3), ...limb(1, -0.38)]), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge([...limb(1, 0.3), ...limb(-1, -0.38)]), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
    ],
    stride: 4.4,
    step: 0.15,
    lift: 0.08,
    bob: 0.035,
    sway: 0.04,
    top: 1.55,
    radius: 0.82,
  };
}

/** A walking thicket of bone quills. */
function thorn(): Rig {
  const hull = [
    sph(0.25, { p: [0, 0.3, -0.05], s: [1.1, 0.9, 1.2], c: O.dark, c2: O.shell }, 12, 8),
    sph(0.12, { p: [0, 0.24, 0.28], c: O.belly }, 8, 6),
    cone(0.022, 0.1, 5, { p: [-0.04, 0.2, 0.39], r: [PI / 2, 0, 0.3], c: O.bone }),
    cone(0.022, 0.1, 5, { p: [0.04, 0.2, 0.39], r: [PI / 2, 0, -0.3], c: O.bone }),
  ];
  // Quills fanned over the whole back.
  for (let ring = 0; ring < 3; ring++) {
    const n = [1, 6, 9][ring];
    const tilt = [0, 0.55, 1.1][ring];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2 + ring * 0.35;
      const d: V3 = [Math.sin(tilt) * Math.sin(a), Math.cos(tilt), Math.sin(tilt) * Math.cos(a) - 0.12];
      if (d[2] > 0.7) continue;
      hull.push(strut([d[0] * 0.2, 0.3 + d[1] * 0.16, d[2] * 0.22 - 0.05], [d[0] * 0.58, 0.3 + d[1] * 0.52, d[2] * 0.6 - 0.05], 0.038, 0.002, 4, O.shell2, O.bone));
    }
  }
  const glow = [
    sph(0.022, { p: [-0.05, 0.28, 0.38], c: O.glow }, 6, 5),
    sph(0.022, { p: [0.05, 0.28, 0.38], c: O.glow }, 6, 5),
    tor(0.25, 0.016, { p: [0, 0.27, -0.05], r: [PI / 2, 0, 0], s: [1.12, 1.22, 1], c: O.glow }, 4, 24),
  ];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.14, -0.02, -0.18], { hipX: 0.18, hipY: 0.22, reach: 0.17, kneeY: 0.3, r: 0.035, c: O.dark, c2: O.bone }, [0.06, 0, -0.06]),
    stride: 7.5,
    step: 0.08,
    lift: 0.05,
    sway: 0.05,
    top: 0.84,
    radius: 0.5,
  };
}

/** A brood carrier: a swollen sac of lit eggs on stubby legs. */
function nidus(): Rig {
  const hull = [
    sph(0.18, { p: [0, 0.3, 0.26], s: [1.1, 0.85, 1], c: O.dark, c2: O.shell }, 10, 7),
    cone(0.03, 0.16, 5, { p: [-0.07, 0.24, 0.45], r: [PI / 2, 0, 0.35], c: O.bone }),
    cone(0.03, 0.16, 5, { p: [0.07, 0.24, 0.45], r: [PI / 2, 0, -0.35], c: O.bone }),
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2 + 0.3;
    hull.push(tor(0.3, 0.022, { p: [0, 0.5, -0.18], r: [0, a, 0], s: [1, 1.05, 1], c: O.shell2 }, 4, 18, PI * 1.2));
  }
  const glow = [sph(0.022, { p: [-0.06, 0.36, 0.41], c: O.glow }, 6, 5), sph(0.022, { p: [0.06, 0.36, 0.41], c: O.glow }, 6, 5)];
  const eggs: G[] = [];
  const at: V3[] = [
    [0, 0.5, -0.18],
    [-0.14, 0.42, -0.08],
    [0.14, 0.44, -0.1],
    [-0.1, 0.62, -0.24],
    [0.12, 0.6, -0.26],
    [0, 0.42, -0.36],
    [0, 0.66, -0.08],
  ];
  at.forEach((p, i) => eggs.push(sph(i === 0 ? 0.13 : 0.085, { p, c: i % 2 ? "#a8e04a" : O.glow }, 8, 6)));
  const sacP: V3 = [0, 0.5, -0.18];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      ...gait([0.16, -0.06, -0.28], { hipX: 0.17, hipY: 0.26, reach: 0.18, kneeY: 0.34, r: 0.04, c: O.dark, c2: O.bone }, [0.06, 0, -0.06]),
      { glow: about(sacP, eggs), pivot: sacP, kind: "pulse", amp: 0.09, speed: 3.2 },
    ],
    stride: 6,
    step: 0.08,
    lift: 0.05,
    sway: 0.06,
    top: 0.88,
    radius: 0.46,
  };
}

/** A low stalker that is mostly shadow and eyes. */
function shade(): Rig {
  const dark = "#1a0c22";
  const hull = [
    sph(0.17, { p: [0, 0.34, -0.06], s: [0.8, 0.75, 1.9], c: dark, c2: "#341a44" }, 10, 7),
    sph(0.11, { p: [0, 0.4, 0.34], s: [0.9, 0.8, 1.25], c: dark }, 8, 6),
    cone(0.022, 0.2, 4, { p: [-0.06, 0.5, 0.26], r: [-0.9, 0, 0.2], c: "#5a3a6e" }),
    cone(0.022, 0.2, 4, { p: [0.06, 0.5, 0.26], r: [-0.9, 0, -0.2], c: "#5a3a6e" }),
  ];
  for (let i = 0; i < 5; i++) hull.push(cone(0.022, 0.18 - i * 0.015, 4, { p: [0, 0.49 - i * 0.01, 0.14 - i * 0.1], r: [-0.75, 0, 0], c: "#4a2a5e" }));
  const glow = [
    sph(0.024, { p: [-0.05, 0.42, 0.46], c: "#e0b0ff" }, 6, 5),
    sph(0.024, { p: [0.05, 0.42, 0.46], c: "#e0b0ff" }, 6, 5),
    box(0.012, 0.012, 0.34, { p: [-0.13, 0.37, -0.06], c: "#b070e0" }),
    box(0.012, 0.012, 0.34, { p: [0.13, 0.37, -0.06], c: "#b070e0" }),
  ];
  const tailP: V3 = [0, 0.34, -0.36];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      ...gait([0.18, -0.2], { hipX: 0.09, hipY: 0.32, reach: 0.24, kneeY: 0.5, r: 0.028, c: dark, c2: "#4a2a5e" }, [0.2, -0.18]),
      {
        hull: about(tailP, [strut(tailP, [0, 0.42, -0.72], 0.05, 0.022, 5, dark), strut([0, 0.42, -0.72], [0, 0.3, -1.02], 0.022, 0.002, 4, "#4a2a5e")]),
        glow: about(tailP, [sph(0.018, { p: [0, 0.3, -1.02], c: "#e0b0ff" }, 5, 4)]),
        pivot: tailP,
        kind: "sway",
        axis: "y",
        amp: 0.45,
        speed: 3.6,
      },
    ],
    stride: 8,
    step: 0.15,
    lift: 0.08,
    top: 0.66,
    radius: 0.38,
  };
}

/** Ribs on legs, around a lit marrow core. */
function marrow(): Rig {
  const bone2 = "#efe6cc";
  const hull: G[] = [
    strut([0, 0.56, -0.34], [0, 0.6, 0.24], 0.06, 0.05, 6, O.bone),
    dome(0.13, { p: [0, 0.54, 0.32], s: [1, 0.85, 1.3], c: O.bone, c2: bone2 }, 10, 5),
    box(0.14, 0.05, 0.16, { p: [0, 0.46, 0.38], c: O.bone }),
    sph(0.1, { p: [0, 0.48, -0.36], c: O.belly }, 8, 6),
  ];
  for (let i = 0; i < 4; i++) {
    const z = 0.14 - i * 0.15;
    const r = 0.2 - Math.abs(i - 1) * 0.02;
    hull.push(tor(r, 0.026, { p: [0, 0.58 - r * 0.62, z], r: [0, 0, -0.35], c: O.bone, c2: bone2 }, 5, 16, PI * 1.22));
    hull.push(cone(0.022, 0.12, 4, { p: [0, 0.68, z], r: [-0.3, 0, 0], c: O.bone }));
  }
  const glow = [sph(0.022, { p: [-0.05, 0.56, 0.45], c: "#ff9a6a" }, 6, 5), sph(0.022, { p: [0.05, 0.56, 0.45], c: "#ff9a6a" }, 6, 5)];
  const coreP: V3 = [0, 0.44, -0.08];
  return {
    ...base(),
    mat: "flesh",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      ...gait([0.14, -0.26], { hipX: 0.12, hipY: 0.42, reach: 0.18, kneeY: 0.34, r: 0.034, c: O.bone, c2: bone2 }, [0.08, -0.08]),
      { glow: merge([sph(0.1, { s: [0.9, 0.9, 1.5], c: "#ff8a5a" }, 10, 7)]), pivot: coreP, kind: "pulse", amp: 0.2, speed: 4.5 },
    ],
    stride: 6.2,
    step: 0.13,
    lift: 0.08,
    bob: 0.026,
    top: 0.82,
    radius: 0.42,
  };
}

/* -------------------------------------------------------------- mech, later */

/** A shield wall on legs: one great sloped plate, and very little behind it. */
function bulwark(): Rig {
  const hull = [
    box(0.72, 0.56, 0.1, { p: [0, 0.54, 0.34], r: [-0.14, 0, 0], c: M.plate, c2: M.light }),
    box(0.2, 0.5, 0.09, { p: [-0.44, 0.52, 0.27], r: [-0.14, 0.45, 0], c: M.steel, c2: M.plate }),
    box(0.2, 0.5, 0.09, { p: [0.44, 0.52, 0.27], r: [-0.14, -0.45, 0], c: M.steel, c2: M.plate }),
    box(0.76, 0.08, 0.13, { p: [0, 0.84, 0.3], c: M.dark }),
    box(0.4, 0.34, 0.42, { p: [0, 0.54, 0.02], c: M.dark, c2: M.steel }),
    box(0.22, 0.14, 0.2, { p: [0, 0.82, 0.06], c: M.steel, c2: M.plate }),
    box(0.3, 0.26, 0.16, { p: [0, 0.56, -0.26], c: M.dark }),
    cyl(0.045, 0.055, 0.3, 6, { p: [-0.09, 0.82, -0.26], c: M.plate }),
    cyl(0.045, 0.055, 0.3, 6, { p: [0.09, 0.82, -0.26], c: M.plate }),
  ];
  const glow = [
    box(0.42, 0.04, 0.02, { p: [0, 0.68, 0.38], r: [-0.14, 0, 0], c: M.glow }),
    box(0.04, 0.24, 0.02, { p: [-0.25, 0.46, 0.41], r: [-0.14, 0, 0], c: M.warn }),
    box(0.04, 0.24, 0.02, { p: [0.25, 0.46, 0.41], r: [-0.14, 0, 0], c: M.warn }),
    box(0.14, 0.03, 0.02, { p: [0, 0.83, 0.165], c: M.glow }),
    cyl(0.035, 0.035, 0.012, 6, { p: [-0.09, 0.975, -0.26], c: M.glow }),
    cyl(0.035, 0.035, 0.012, 6, { p: [0.09, 0.975, -0.26], c: M.glow }),
  ];
  // Reactive shield tiles and hydraulic shoulders share the chassis rig.
  for (const side of [-1,1]) {
    hull.push(
      box(0.18,0.57,0.21,{p:[side*0.433,0.54,0.31],r:[-0.12,side*-0.39,0],c:M.dark,c2:"#58697d"}),
      cyl(0.11,0.118,0.24,8,{p:[side*0.37,0.873,0.133],r:[PI/2,0,0],c:M.steel,c2:M.light}),
      strut([0,0.58,-0.08],[side*0.42,0.75,0.09],0.055,0.083,6,M.steel),
    );
    for(let j=0;j<3;j++){
      hull.push(
        box(0.192,0.096,0.07,{p:[side*0.436,0.352+0.15*j,0.423-0.02*j],r:[-0.12,side*-0.39,0],c:"#ad5822",c2:M.warn}),
        box(0.145,0.072,0.052,{p:[side*0.116,0.321+0.077*j,0.443-j*0.012],r:[-0.14,0,side*0.34],c:M.dark,c2:M.steel}),
      );
    }
    glow.push(cyl(0.067,0.067,0.018,8,{p:[side*0.37,0.873,0.257],r:[PI/2,0,0],c:M.glow}));
  }
  hull.push(box(0.45,0.14,0.085,{p:[0,0.675,0.395],c:M.dark,c2:M.steel}));
  glow.push(box(0.326,0.035,0.019,{p:[0,0.679,0.443],c:M.glow}));
  const one = (s: number): G[] => [
    strut([s * 0.22, 0.44, -0.02], [s * 0.26, 0.24, 0.1], 0.085, 0.07, 6, M.steel),
    strut([s * 0.26, 0.24, 0.1], [s * 0.26, 0.08, -0.02], 0.065, 0.06, 6, M.plate),
    box(0.2, 0.09, 0.32, { p: [s * 0.26, 0.045, 0.02], c: M.dark, c2: M.steel }),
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
    stride: 4.2,
    step: 0.13,
    lift: 0.08,
    bob: 0.022,
    sway: 0.035,
    top: 0.98,
    radius: 0.58,
  };
}

/** A flying saw: swept blades around a disc that never stops. */
function razor(): Rig {
  const hull = [
    cyl(0.12, 0.16, 0.09, 10, { c: M.steel, c2: M.plate }),
    cone(0.07, 0.34, 4, { p: [0, 0, 0.26], r: [PI / 2, 0, 0], c: M.plate, c2: M.light }),
    box(0.06, 0.16, 0.14, { p: [0, 0.07, -0.19], c: M.dark }),
  ];
  for (const s of [-1, 1]) {
    hull.push(
      box(0.46, 0.022, 0.13, { p: [s * 0.3, 0, -0.08], r: [0, s * 0.55, s * -0.06], c: M.plate, c2: M.light }),
      box(0.24, 0.016, 0.07, { p: [s * 0.54, 0.02, -0.26], r: [0, s * 0.85, 0], c: M.light }),
      cyl(0.04, 0.05, 0.22, 6, { p: [s * 0.14, -0.02, -0.18], r: [PI / 2, 0, 0], c: M.dark }),
    );
  }
  const glow = [
    sph(0.04, { p: [0, 0.055, 0.05], c: M.glow }, 8, 6),
    cyl(0.032, 0.032, 0.012, 8, { p: [-0.14, -0.02, -0.295], r: [PI / 2, 0, 0], c: M.warn }),
    cyl(0.032, 0.032, 0.012, 8, { p: [0.14, -0.02, -0.295], r: [PI / 2, 0, 0], c: M.warn }),
    box(0.36, 0.008, 0.016, { p: [-0.32, 0.016, -0.03], r: [0, -0.55, 0], c: M.glow }),
    box(0.36, 0.008, 0.016, { p: [0.32, 0.016, -0.03], r: [0, 0.55, 0], c: M.glow }),
  ];
  // Turbine intakes, vanes and vertical stabilizers.
  for(const s of [-1,1]){
    const x=s*.335;
    hull.push(cyl(.106,.08,.356,12,{p:[x,.027,-.08],r:[PI/2,0,0],c:M.dark,c2:M.steel}),
      tor(.093,.014,{p:[x,.027,.102],c:M.light}),
      box(.032,.218,.179,{p:[s*.493,.111,-.233],r:[-.62,0,-s*.35],c:"#983d19",c2:"#ff9a32"}));
    for(let i=0;i<8;i++){
      const a=i*PI/4;
      hull.push(box(.054,.012,.02,{p:[x+.057*Math.cos(a),.027+.057*Math.sin(a),.11],r:[0,0,a+.4],c:M.plate}));
    }
    glow.push(tor(.079,.009,{p:[x,.027,.119],c:M.glow}),sph(.028,{p:[x,.027,.11],c:M.warn}));
  }
  const saw: G[] = [tor(0.21, 0.012, { r: [PI / 2, 0, 0], c: M.light }, 3, 28)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    saw.push(cone(0.03, 0.11, 3, { p: [Math.sin(a) * 0.255, 0, Math.cos(a) * 0.255], r: [PI / 2, a + 0.7, 0], c: M.light }));
  }
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: [{ hull: merge(saw), pivot: [0, -0.02, 0], kind: "rotor", amp: 1, speed: 17 }],
    hover: 0.06,
    lean: 0.16,
    top: 0.22,
    radius: 0.46,
  };
}

/** A land battleship: tracked, stacked and bristling. */
function leviathan(): Rig {
  const hull = [
    box(0.24, 0.3, 1.5, { p: [-0.46, 0.17, 0], c: M.dark }),
    box(0.24, 0.3, 1.5, { p: [0.46, 0.17, 0], c: M.dark }),
    box(0.28, 0.07, 1.34, { p: [-0.48, 0.36, 0], c: M.steel, c2: M.plate }),
    box(0.28, 0.07, 1.34, { p: [0.48, 0.36, 0], c: M.steel, c2: M.plate }),
    box(0.7, 0.3, 1.34, { p: [0, 0.44, -0.02], c: M.steel, c2: M.plate }),
    box(0.62, 0.24, 0.34, { p: [0, 0.46, 0.74], r: [0.55, 0, 0], c: M.plate, c2: M.light }),
    box(0.44, 0.22, 0.56, { p: [0, 0.7, -0.22], c: M.plate, c2: M.light }),
    box(0.26, 0.26, 0.26, { p: [0, 0.92, -0.3], c: M.steel }),
    cyl(0.02, 0.02, 0.34, 4, { p: [0.07, 1.2, -0.36], c: M.light }),
    cyl(0.075, 0.095, 0.44, 8, { p: [-0.2, 0.82, -0.6], c: M.dark, c2: M.steel }),
    cyl(0.075, 0.095, 0.44, 8, { p: [0.2, 0.82, -0.6], c: M.dark, c2: M.steel }),
  ];
  const glow = [
    box(0.2, 0.045, 0.02, { p: [0, 0.96, -0.165], c: M.glow }),
    cyl(0.055, 0.055, 0.014, 8, { p: [-0.2, 1.045, -0.6], c: M.warn }),
    cyl(0.055, 0.055, 0.014, 8, { p: [0.2, 1.045, -0.6], c: M.warn }),
    sph(0.026, { p: [0.07, 1.39, -0.36], c: M.glow }, 6, 5),
    box(0.44, 0.035, 0.02, { p: [0, 0.4, -0.7], c: M.glow }),
  ];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) glow.push(box(0.012, 0.045, 0.1, { p: [s * 0.356, 0.47, 0.38 - i * 0.22], c: M.glow }));
  const turret = (p: V3, size: number, amp: number, speed: number): Part => ({
    hull: merge([
      cyl(0.17 * size, 0.2 * size, 0.13 * size, 8, { c: M.plate, c2: M.light }),
      cyl(.13 * size, .16 * size, .06 * size, 8, { p:[0,.083*size,0], c:M.dark, c2:M.steel }),
      ...[-1,1].flatMap(s=>[
        cyl(.047*size,.052*size,.099*size,8,{p:[s*.06*size,.01,.533*size],r:[PI/2,0,0],c:M.dark,c2:M.plate}),
        box(.053*size,.036*size,.167*size,{p:[s*.11*size,.11*size,-.013],c:M.steel,c2:M.warn}),
      ]),
      cyl(0.033 * size, 0.042 * size, 0.46 * size, 6, { p: [-0.06 * size, 0.01, 0.34 * size], r: [PI / 2, 0, 0], c: M.dark, c2: M.steel }),
      cyl(0.033 * size, 0.042 * size, 0.46 * size, 6, { p: [0.06 * size, 0.01, 0.34 * size], r: [PI / 2, 0, 0], c: M.dark, c2: M.steel }),
    ]),
    glow: merge([
      box(0.16 * size, 0.028, 0.02, { p: [0, 0.02, 0.185 * size], c: M.warn }),
      ...[-1,1].map(s=>cyl(.025*size,.025*size,.01,8,{p:[s*.06*size,.01,.585*size],r:[PI/2,0,0],c:M.glow})),
    ]),
    pivot: p,
    kind: "sway",
    axis: "y",
    amp,
    speed,
  });
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: [turret([0, 0.66, 0.34], 1.25, 0.35, 0.6), turret([0, 1.1, -0.26], 0.75, 0.9, 0.9)],
    step: 0,
    lift: 0,
    bob: 0.01,
    sway: 0.008,
    top: 1.42,
    radius: 0.92,
  };
}

/** A three-legged gun platform with a head that keeps looking. */
function sentry(): Rig {
  const hull = [
    cyl(0.14, 0.18, 0.16, 8, { p: [0, 0.48, 0], c: M.dark, c2: M.steel }),
    cyl(0.07, 0.07, 0.14, 8, { p: [0, 0.62, 0], c: M.plate }),
  ];
  const glow = [tor(0.165, 0.012, { p: [0, 0.48, 0], r: [PI / 2, 0, 0], c: M.glow }, 4, 16)];
  const legAt = (a: number) => {
    const x = Math.sin(a);
    const z = Math.cos(a);
    return [
      strut([x * 0.12, 0.48, z * 0.12], [x * 0.38, 0.52, z * 0.38], 0.045, 0.035, 5, M.steel),
      strut([x * 0.38, 0.52, z * 0.38], [x * 0.44, 0.02, z * 0.44], 0.036, 0.016, 5, M.plate),
      sph(0.05, { p: [x * 0.38, 0.52, z * 0.38], c: M.dark }, 6, 5),
      cyl(0.04, 0.07, 0.04, 6, { p: [x * 0.44, 0.02, z * 0.44], c: M.dark }),
    ];
  };
  const headP: V3 = [0, 0.76, 0];
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge(legAt(0)), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge([...legAt((PI * 2) / 3), ...legAt((PI * 4) / 3)]), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
      {
        hull: about(headP, [
          box(0.28, 0.18, 0.28, { p: headP, c: M.steel, c2: M.plate }),
          dome(0.13, { p: [0, 0.85, 0], c: M.plate }, 10, 4),
          cyl(0.03, 0.038, 0.36, 6, { p: [-0.11, 0.73, 0.28], r: [PI / 2, 0, 0], c: M.dark }),
          cyl(0.03, 0.038, 0.36, 6, { p: [0.11, 0.73, 0.28], r: [PI / 2, 0, 0], c: M.dark }),
        ]),
        glow: about(headP, [sph(0.05, { p: [0, 0.77, 0.145], c: M.glow }, 8, 6), box(0.012, 0.06, 0.16, { p: [-0.146, 0.76, 0], c: M.warn }), box(0.012, 0.06, 0.16, { p: [0.146, 0.76, 0], c: M.warn })]),
        pivot: headP,
        kind: "sway",
        axis: "y",
        amp: 0.7,
        speed: 1.1,
      },
    ],
    stride: 5.6,
    step: 0.09,
    lift: 0.07,
    top: 1.02,
    radius: 0.46,
  };
}

/** A skimming sled: all hull, fins and burners. */
function skiff(): Rig {
  const hull = [
    box(0.24, 0.1, 0.5, { c: M.steel, c2: M.plate }),
    cone(0.14, 0.3, 4, { p: [0, 0, 0.38], r: [PI / 2, PI / 4, 0], s: [1.2, 1, 0.5], c: M.plate, c2: M.light }),
    box(0.12, 0.08, 0.2, { p: [0, 0.08, 0.02], c: M.dark }),
    box(0.04, 0.02, 0.34, { p: [-0.22, -0.03, -0.04], r: [0, -0.18, 0], c: M.light }),
    box(0.04, 0.02, 0.34, { p: [0.22, -0.03, -0.04], r: [0, 0.18, 0], c: M.light }),
    box(0.02, 0.18, 0.16, { p: [-0.11, 0.11, -0.22], r: [-0.4, 0, 0.3], c: M.plate }),
    box(0.02, 0.18, 0.16, { p: [0.11, 0.11, -0.22], r: [-0.4, 0, -0.3], c: M.plate }),
  ];
  const glow = [
    box(0.08, 0.05, 0.02, { p: [-0.07, 0, -0.262], c: M.warn }),
    box(0.08, 0.05, 0.02, { p: [0.07, 0, -0.262], c: M.warn }),
    box(0.06, 0.016, 0.08, { p: [0, 0.125, 0.09], c: M.glow }),
    box(0.012, 0.012, 0.34, { p: [-0.245, -0.03, -0.04], r: [0, -0.18, 0], c: M.glow }),
    box(0.012, 0.012, 0.34, { p: [0.245, -0.03, -0.04], r: [0, 0.18, 0], c: M.glow }),
    cyl(0.06, 0.06, 0.012, 8, { p: [0, -0.058, 0.05], c: M.warn }),
  ];
  return { ...base(), mat: "metal", hull: merge(hull), glow: merge(glow), parts: [], hover: 0.07, lean: 0.14, top: 0.26, radius: 0.36 };
}

/** A walker built around its horns. */
function howler(): Rig {
  const hull = [
    box(0.3, 0.26, 0.34, { p: [0, 0.5, 0], c: M.steel, c2: M.plate }),
    box(0.2, 0.12, 0.14, { p: [0, 0.48, 0.23], c: M.dark }),
    cyl(0.06, 0.06, 0.18, 8, { p: [0, 0.71, -0.04], c: M.dark }),
    box(0.46, 0.07, 0.09, { p: [0, 0.74, -0.04], c: M.plate }),
  ];
  const glow = [box(0.14, 0.035, 0.02, { p: [0, 0.5, 0.305], c: M.glow })];
  for (const s of [-1, 1]) {
    hull.push(
      cyl(0.19, 0.06, 0.2, 12, { p: [s * 0.27, 0.76, 0.08], r: [PI / 2, s * 0.42, 0], c: M.plate, c2: M.light }),
      cyl(0.06, 0.06, 0.14, 8, { p: [s * 0.23, 0.76, -0.07], r: [PI / 2, s * 0.42, 0], c: M.dark }),
    );
    glow.push(
      tor(0.19, 0.012, { p: [s * 0.312, 0.76, 0.171], r: [0, s * 0.42, 0], c: M.warn }, 4, 22),
      sph(0.04, { p: [s * 0.3, 0.76, 0.14], c: M.glow }, 6, 5),
    );
  }
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.11, -0.13], { hipX: 0.14, hipY: 0.42, reach: 0.17, kneeY: 0.36, r: 0.038, c: M.dark, c2: M.plate, pad: 0.06 }, [0.1, -0.1]),
    stride: 6.4,
    step: 0.11,
    lift: 0.08,
    bob: 0.022,
    top: 1.0,
    radius: 0.46,
  };
}

/** A walking furnace: a hot belly, grilles, one crooked stack. */
function cinder(): Rig {
  const hull = [
    sph(0.24, { p: [0, 0.36, 0], s: [1.05, 0.95, 1.1], c: "#20180f", c2: "#5a4a3c" }, 12, 9),
    tor(0.25, 0.028, { p: [0, 0.36, 0], r: [PI / 2, 0, 0], s: [1.05, 1.1, 1], c: M.plate }, 5, 20),
    box(0.22, 0.14, 0.08, { p: [0, 0.34, 0.26], c: M.dark }),
    cyl(0.05, 0.075, 0.3, 8, { p: [-0.06, 0.66, -0.1], r: [-0.3, 0, 0.18], c: M.dark, c2: M.steel }),
    cyl(0.072, 0.072, 0.045, 8, { p: [-0.09, 0.8, -0.145], r: [-0.3, 0, 0.18], c: M.dark }),
  ];
  const glow = [
    cyl(0.05, 0.05, 0.012, 8, { p: [-0.095, 0.826, -0.153], r: [-0.3, 0, 0.18], c: M.warn }),
    sph(0.032, { p: [0.07, 0.5, 0.21], c: M.glow }, 6, 5),
  ];
  for (let i = 0; i < 3; i++) glow.push(box(0.17, 0.02, 0.012, { p: [0, 0.3 + i * 0.04, 0.305], c: "#ffa030" }));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) glow.push(box(0.014, 0.13, 0.026, { p: [s * 0.248, 0.36, 0.1 - i * 0.1], c: "#ff6a20" }));
  return {
    ...base(),
    mat: "metal",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.13, -0.13], { hipX: 0.14, hipY: 0.24, reach: 0.16, kneeY: 0.28, r: 0.034, c: M.dark, c2: M.plate, pad: 0.055 }, [0.07, -0.07]),
    stride: 8,
    step: 0.085,
    lift: 0.055,
    sway: 0.05,
    top: 0.86,
    radius: 0.38,
  };
}

/* ------------------------------------------------------------ hybrid, later */

/** Two bodies that did not finish becoming one. */
function amalgam(): Rig {
  const hull = [
    sph(0.3, { p: [-0.07, 0.46, -0.04], s: [1, 0.95, 1.15], c: Y.dark, c2: Y.flesh2 }, 12, 9),
    sph(0.19, { p: [0.2, 0.56, 0.02], c: Y.flesh }, 10, 7),
    sph(0.14, { p: [-0.22, 0.62, -0.2], c: Y.flesh2 }, 8, 6),
    box(0.26, 0.3, 0.3, { p: [0.19, 0.55, -0.08], r: [0.2, 0.5, 0.2], c: Y.plate2, c2: Y.plate }),
    box(0.2, 0.16, 0.16, { p: [-0.09, 0.5, 0.31], r: [0, -0.2, 0.15], c: Y.plate }),
    cyl(0.07, 0.09, 0.34, 8, { p: [0.3, 0.72, -0.14], r: [0.5, 0, -0.45], c: Y.plate2, c2: Y.plate }),
    cone(0.04, 0.24, 4, { p: [-0.12, 0.83, -0.02], r: [0.1, 0, 0.35], c: Y.plate }),
  ];
  const glow = [
    sph(0.05, { p: [-0.13, 0.55, 0.32], c: Y.eye }, 8, 6),
    sph(0.026, { p: [0.04, 0.52, 0.36], c: Y.eye }, 6, 5),
    sph(0.02, { p: [-0.02, 0.6, 0.33], c: Y.eye }, 5, 4),
    sph(0.07, { p: [-0.3, 0.46, 0.04], c: Y.glow }, 8, 6),
    sph(0.05, { p: [0.02, 0.74, -0.18], c: Y.glow }, 6, 5),
    cyl(0.05, 0.05, 0.012, 8, { p: [0.385, 0.87, -0.06], r: [0.5, 0, -0.45], c: Y.glow }),
  ];
  const flail = (): Part => {
    const p: V3 = [-0.28, 0.54, 0.08];
    return {
      hull: about(p, [strut(p, [-0.5, 0.4, 0.3], 0.085, 0.055, 6, Y.flesh, Y.flesh2), sph(0.11, { p: [-0.52, 0.36, 0.34], c: Y.plate2 }, 8, 6)]),
      glow: about(p, [sph(0.03, { p: [-0.57, 0.4, 0.42], c: Y.glow }, 5, 4)]),
      pivot: p,
      kind: "sway",
      amp: 0.4,
      speed: 2.6,
    };
  };
  const big: LegOpts = { hipX: 0.2, hipY: 0.36, reach: 0.16, kneeY: 0.38, r: 0.085, c: Y.dark, c2: Y.flesh2, pad: 0.1 };
  const steel: LegOpts = { hipX: 0.18, hipY: 0.4, reach: 0.22, kneeY: 0.56, r: 0.045, c: Y.plate2, c2: Y.plate };
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge([...leg(-1, 0.18, big), ...leg(1, -0.22, steel)]), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge([...leg(1, 0.2, steel), ...leg(-1, -0.22, big)]), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
      flail(),
    ],
    stride: 4.6,
    step: 0.12,
    lift: 0.07,
    bob: 0.035,
    sway: 0.08,
    top: 0.98,
    radius: 0.55,
  };
}

/** A hooded absence with a halo and long trailing cloth. */
function specter(): Rig {
  const hull = [
    cone(0.17, 0.4, 7, { p: [0, -0.08, 0], r: [PI + 0.2, 0, 0], c: Y.dark, c2: Y.flesh }),
    dome(0.15, { p: [0, 0.12, 0.02], r: [0.35, 0, 0], s: [1, 1.25, 1.15], c: Y.flesh, c2: Y.flesh2 }, 10, 5),
    box(0.34, 0.05, 0.12, { p: [0, 0.1, -0.03], c: Y.plate2 }),
    cone(0.04, 0.18, 4, { p: [-0.2, 0.17, -0.03], r: [0, 0, 0.7], c: Y.plate }),
    cone(0.04, 0.18, 4, { p: [0.2, 0.17, -0.03], r: [0, 0, -0.7], c: Y.plate }),
  ];
  const glow = [
    sph(0.026, { p: [-0.045, 0.15, 0.15], c: Y.eye }, 6, 5),
    sph(0.026, { p: [0.045, 0.15, 0.15], c: Y.eye }, 6, 5),
    sph(0.05, { p: [0, -0.02, 0.1], c: Y.glow }, 8, 6),
  ];
  const haloP: V3 = [0, 0.4, -0.06];
  const cloth = (s: number): Part => {
    const p: V3 = [s * 0.15, 0.08, -0.06];
    return {
      hull: about(p, [
        box(0.09, 0.014, 0.42, { p: [s * 0.2, 0.02, -0.28], r: [-0.12, s * -0.14, 0], c: Y.flesh2 }),
        box(0.055, 0.012, 0.36, { p: [s * 0.27, -0.05, -0.62], r: [-0.22, s * -0.2, 0], c: Y.flesh }),
      ]),
      glow: about(p, [sph(0.022, { p: [s * 0.31, -0.09, -0.8], c: Y.glow }, 5, 4)]),
      pivot: p,
      kind: "sway",
      amp: 0.24,
      speed: 3,
      phase: s,
    };
  };
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { glow: merge([tor(0.17, 0.012, { r: [PI / 2 - 0.35, 0, 0], c: Y.eye }, 4, 24)]), pivot: haloP, kind: "spin", amp: 1, speed: 1.6 },
      cloth(-1),
      cloth(1),
    ],
    hover: 0.13,
    lean: 0.1,
    top: 0.52,
    radius: 0.36,
  };
}

/** The last thing through the gate: a crowned spire on four great legs. */
function sovereign(): Rig {
  const hull = [
    lathe(
      [
        [0.02, 0.46],
        [0.3, 0.55],
        [0.38, 0.82],
        [0.2, 1.06],
        [0.26, 1.34],
        [0.1, 1.56],
        [0.02, 1.6],
      ],
      10,
      { c: Y.dark, c2: Y.flesh2 },
    ),
    tor(0.34, 0.06, { p: [0, 0.8, 0], r: [PI / 2, 0, 0], c: Y.plate2, c2: Y.plate }, 6, 20),
    box(0.26, 0.36, 0.08, { p: [0, 1.3, 0.24], r: [-0.12, 0, 0], c: Y.plate }),
    dome(0.15, { p: [-0.34, 1.34, 0], s: [1.2, 0.85, 1.1], c: Y.plate }, 10, 5),
    dome(0.15, { p: [0.34, 1.34, 0], s: [1.2, 0.85, 1.1], c: Y.plate }, 10, 5),
    sph(0.13, { p: [0, 1.7, 0.02], c: Y.plate2, c2: Y.plate }, 10, 8),
  ];
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 7) * PI * 1.6;
    hull.push(cone(0.035, 0.42 - Math.abs(i - 3) * 0.05, 4, { p: [Math.sin(a) * 0.2, 1.9 - Math.abs(i - 3) * 0.04, -0.02 - Math.cos(a) * 0.05], r: [-0.15, 0, -a * 0.45], c: Y.plate }));
  }
  const glow = [
    sph(0.028, { p: [-0.05, 1.72, 0.135], c: Y.eye }, 6, 5),
    sph(0.028, { p: [0.05, 1.72, 0.135], c: Y.eye }, 6, 5),
    oct(0.11, { p: [0, 1.29, 0.3], s: [0.75, 1.4, 0.45], c: Y.eye }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + PI / 6;
    glow.push(box(0.02, 0.24, 0.02, { p: [Math.sin(a) * 0.36, 0.66, Math.cos(a) * 0.36], c: Y.glow }));
  }
  const limbs = (set: number): G[] => {
    const out: G[] = [];
    for (const [sx, z] of set === 0 ? [[-1, 0.2], [1, -0.2]] : [[1, 0.2], [-1, -0.2]]) {
      const hip: V3 = [sx * 0.26, 0.66, z];
      const knee: V3 = [sx * 0.66, 0.92, z * 1.8];
      const foot: V3 = [sx * 0.76, 0.01, z * 2.4];
      out.push(
        strut(hip, knee, 0.085, 0.07, 6, Y.plate2),
        strut(knee, foot, 0.07, 0.012, 6, Y.plate, Y.flesh2),
        sph(0.09, { p: knee, c: Y.flesh2 }, 8, 6),
        cone(0.04, 0.26, 4, { p: [knee[0] + sx * 0.04, knee[1] + 0.17, knee[2]], r: [0, 0, sx * -0.25], c: Y.plate }),
      );
    }
    return out;
  };
  const haloP: V3 = [0, 1.55, -0.3];
  const bladeP: V3 = [0, 1.06, 0];
  const blades: G[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    blades.push(oct(0.09, { p: [Math.sin(a) * 0.72, (i % 2) * 0.14 - 0.07, Math.cos(a) * 0.72], s: [0.35, 2.6, 0.9], r: [0, a, 0], c: i % 2 ? Y.eye : Y.glow }));
  }
  const halo: G[] = [tor(0.46, 0.016, { p: haloP, c: Y.eye }, 4, 40)];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    halo.push(box(0.022, 0.12, 0.012, { p: [Math.sin(a) * 0.53, 1.55 + Math.cos(a) * 0.53, -0.3], r: [0, 0, -a], c: Y.glow }));
  }
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      { hull: merge(limbs(0)), pivot: [0, 0, 0], kind: "A", amp: 1, speed: 1 },
      { hull: merge(limbs(1)), pivot: [0, 0, 0], kind: "B", amp: 1, speed: 1 },
      { glow: about(haloP, halo), pivot: haloP, kind: "pulse", amp: 0.07, speed: 2.4 },
      { glow: merge(blades), pivot: bladeP, kind: "spin", amp: 1, speed: 0.7 },
    ],
    stride: 4.4,
    step: 0.15,
    lift: 0.1,
    bob: 0.03,
    sway: 0.025,
    top: 2.12,
    radius: 0.86,
  };
}

/** A standing stone that walks, with its pieces held beside it. */
function relic(): Rig {
  const stone = "#3c3a52";
  const stone2 = "#8a86a4";
  const hull = [
    cyl(0.17, 0.27, 0.66, 4, { p: [0, 0.68, 0], r: [0, PI / 4, 0], c: stone, c2: stone2 }),
    cone(0.17, 0.24, 4, { p: [0, 1.13, 0], r: [0, PI / 4, 0], c: stone2, c2: Y.plate }),
    box(0.36, 0.09, 0.36, { p: [0, 0.34, 0], c: stone }),
  ];
  const glow = [
    box(0.03, 0.32, 0.012, { p: [0, 0.68, 0.16], r: [-0.108, 0, 0], c: Y.eye }),
    box(0.13, 0.03, 0.012, { p: [0, 0.76, 0.156], r: [-0.108, 0, 0], c: Y.eye }),
    box(0.012, 0.26, 0.03, { p: [-0.16, 0.66, 0], r: [0, 0, -0.108], c: Y.glow }),
    box(0.012, 0.26, 0.03, { p: [0.16, 0.66, 0], r: [0, 0, 0.108], c: Y.glow }),
  ];
  const shardP: V3 = [0, 0.86, 0];
  const shards: G[] = [];
  const lit: G[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2 + PI / 3;
    const p: V3 = [Math.sin(a) * 0.46, (i % 2) * 0.16 - 0.06, Math.cos(a) * 0.46];
    shards.push(oct(0.1, { p, s: [0.7, 1.7, 0.7], c: stone2 }));
    lit.push(sph(0.024, { p: [p[0] * 0.82, p[1], p[2] * 0.82], c: Y.eye }, 5, 4));
  }
  return {
    ...base(),
    mat: "stone",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      ...gait([0.13, -0.13], { hipX: 0.16, hipY: 0.33, reach: 0.17, kneeY: 0.36, r: 0.06, c: stone, c2: stone2, pad: 0.08 }, [0.07, -0.07]),
      { hull: merge(shards), glow: merge(lit), pivot: shardP, kind: "spin", amp: 1, speed: 0.85 },
    ],
    stride: 4.8,
    step: 0.1,
    lift: 0.07,
    top: 1.3,
    radius: 0.52,
  };
}

/** A shelled fortress of a thing, wider than it is tall. */
function bastion(): Rig {
  const hull = [
    cyl(0.44, 0.48, 0.18, 8, { p: [0, 0.34, 0], r: [0, PI / 8, 0], c: Y.dark, c2: Y.flesh }),
    dome(0.46, { p: [0, 0.42, 0], s: [1, 0.72, 1], c: Y.plate2, c2: Y.plate }, 8, 4),
    sph(0.16, { p: [0, 0.36, 0.46], s: [1.3, 0.8, 1], c: Y.flesh, c2: Y.flesh2 }, 10, 7),
    cyl(0.1, 0.13, 0.14, 8, { p: [0, 0.78, -0.02], c: Y.plate2 }),
    cyl(0.055, 0.075, 0.4, 8, { p: [0, 0.84, 0.18], r: [PI / 2 - 0.14, 0, 0], c: Y.plate2, c2: Y.plate }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    hull.push(box(0.2, 0.24, 0.07, { p: [Math.sin(a) * 0.47, 0.4, Math.cos(a) * 0.47], r: [-0.3, a, 0], c: i % 2 ? Y.plate : Y.plate2 }));
  }
  const glow = [
    sph(0.03, { p: [-0.07, 0.42, 0.6], c: Y.eye }, 6, 5),
    sph(0.03, { p: [0.07, 0.42, 0.6], c: Y.eye }, 6, 5),
    cyl(0.04, 0.04, 0.012, 8, { p: [0, 0.869, 0.385], r: [PI / 2 - 0.14, 0, 0], c: Y.glow }),
    tor(0.455, 0.016, { p: [0, 0.42, 0], r: [PI / 2, 0, 0], c: Y.glow }, 4, 32),
    sph(0.05, { p: [0, 0.76, -0.2], c: Y.glow }, 8, 6),
  ];
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: gait([0.26, 0, -0.28], { hipX: 0.38, hipY: 0.3, reach: 0.2, kneeY: 0.42, r: 0.065, c: Y.flesh, c2: Y.plate, pad: 0.075 }, [0.1, 0, -0.1]),
    stride: 5,
    step: 0.09,
    lift: 0.06,
    sway: 0.02,
    top: 0.98,
    radius: 0.68,
  };
}

/** A tall bearer that calls the line forward. */
function herald(): Rig {
  const hull = [
    cyl(0.09, 0.17, 0.42, 7, { p: [0, 0.64, 0], c: Y.dark, c2: Y.flesh2 }),
    box(0.3, 0.1, 0.14, { p: [0, 0.88, 0], c: Y.plate2, c2: Y.plate }),
    sph(0.085, { p: [0, 1.01, 0.02], s: [1, 1.2, 1], c: Y.plate }, 8, 6),
    cyl(0.018, 0.022, 1.0, 6, { p: [0, 1.02, -0.16], c: Y.plate2 }),
    cone(0.05, 0.2, 4, { p: [0, 1.6, -0.16], c: Y.plate }),
    box(0.42, 0.035, 0.035, { p: [0, 1.42, -0.16], c: Y.plate2 }),
  ];
  const glow = [
    box(0.07, 0.022, 0.012, { p: [0, 1.02, 0.108], c: Y.eye }),
    sph(0.035, { p: [0, 1.73, -0.16], c: Y.eye }, 6, 5),
    sph(0.04, { p: [0, 0.74, 0.12], c: Y.glow }, 6, 5),
  ];
  const bannerP: V3 = [0, 1.41, -0.17];
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      ...gait([0.04, -0.06], { hipX: 0.08, hipY: 0.46, reach: 0.14, kneeY: 0.34, r: 0.034, c: Y.plate2, c2: Y.flesh2 }, [0.1, -0.1]),
      {
        hull: about(bannerP, [box(0.32, 0.46, 0.012, { p: [0, 1.17, -0.18], c: Y.flesh, c2: Y.flesh2 })]),
        glow: about(bannerP, [
          oct(0.07, { p: [0, 1.19, -0.168], s: [0.9, 1.5, 0.14], c: Y.glow }),
          oct(0.07, { p: [0, 1.19, -0.192], s: [0.9, 1.5, 0.14], c: Y.glow }),
        ]),
        pivot: bannerP,
        kind: "sway",
        amp: 0.22,
        speed: 2.2,
      },
    ],
    stride: 6,
    step: 0.12,
    lift: 0.09,
    bob: 0.028,
    top: 1.72,
    radius: 0.38,
  };
}

/** A hound that is mostly jaw, with a steel spine. */
function gnaw(): Rig {
  const hull = [
    sph(0.19, { p: [0, 0.34, -0.14], s: [1, 0.85, 1.4], c: Y.dark, c2: Y.flesh }, 10, 7),
    sph(0.17, { p: [0, 0.38, 0.14], c: Y.flesh, c2: Y.flesh2 }, 10, 7),
    box(0.24, 0.13, 0.26, { p: [0, 0.45, 0.36], r: [0.18, 0, 0], c: Y.plate2, c2: Y.plate }),
    cone(0.03, 0.14, 4, { p: [-0.1, 0.55, 0.28], r: [-0.6, 0, 0.3], c: Y.plate }),
    cone(0.03, 0.14, 4, { p: [0.1, 0.55, 0.28], r: [-0.6, 0, -0.3], c: Y.plate }),
  ];
  for (let i = 0; i < 4; i++) hull.push(box(0.07, 0.11 - i * 0.012, 0.1, { p: [0, 0.54 - i * 0.02, 0.08 - i * 0.13], r: [-0.35, 0, 0], c: Y.plate2 }));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) hull.push(cone(0.016, 0.07, 3, { p: [s * 0.08, 0.37, 0.37 + i * 0.055], r: [PI, 0, 0], c: Y.plate }));
  const glow = [
    sph(0.026, { p: [-0.075, 0.49, 0.49], c: Y.eye }, 6, 5),
    sph(0.026, { p: [0.075, 0.49, 0.49], c: Y.eye }, 6, 5),
    box(0.012, 0.012, 0.34, { p: [-0.185, 0.36, -0.14], c: Y.glow }),
    box(0.012, 0.012, 0.34, { p: [0.185, 0.36, -0.14], c: Y.glow }),
  ];
  const jawP: V3 = [0, 0.33, 0.24];
  const jaw: G[] = [box(0.2, 0.055, 0.24, { p: [0, 0.28, 0.38], c: Y.plate2 })];
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) jaw.push(cone(0.016, 0.07, 3, { p: [s * 0.075, 0.34, 0.38 + i * 0.055], c: Y.plate }));
  return {
    ...base(),
    mat: "armor",
    hull: merge(hull),
    glow: merge(glow),
    parts: [
      ...gait([0.14, -0.22], { hipX: 0.13, hipY: 0.3, reach: 0.13, kneeY: 0.28, r: 0.046, c: Y.dark, c2: Y.plate2 }, [0.1, -0.1]),
      { hull: about(jawP, jaw), pivot: jawP, kind: "jaw", amp: 0.55, speed: 8 },
    ],
    stride: 7,
    step: 0.13,
    lift: 0.09,
    bob: 0.035,
    top: 0.66,
    radius: 0.38,
  };
}

// Each route has a native silhouette. Bake static details once per hunter,
// keeping only articulated assemblies separate for the field and studio.
function hunterRig(id: HunterId): Rig {
  const def = HUNTERS[id];
  const mech = def.faction === "mech";
  const bio = def.faction === "organic";
  const air = def.flying;
  const y = air ? 0 : 0.37;
  const c = def.tint;
  const ink = bio ? "#351525" : mech ? "#182230" : "#241337";
  const edge = bio ? "#fff0bd" : mech ? "#d7e3f0" : "#e1e3ff";
  const shell = bio ? "#9e2940" : mech ? "#4e607e" : "#593199";
  const hull: G[] = [],
    glow: G[] = [],
    parts: Part[] = [];
  const sides = [-1, 1];
  const spar = (a: V3, b: V3, color: string, r = 0.038, tip = 0.005) => strut(a, b, r, tip, 7, color);
  const gem = (p: V3, r: number, color = c) => oct(r, { p, c: color, s: [0.82, 1.6, 0.82] });
  const hip = id === "briar" || id === "prism" ? 0.13 : 0.2;
  if (mech) {
    hull.push(
      box(0.38, 0.19, 0.65, { p: [0, y, 0], c: ink, c2: shell }),
      cyl(0.173, 0.245, 0.16, 8, { p: [0, y + 0.09, 0], c: shell, c2: edge }),
      box(0.34, 0.13, 0.17, { p: [0, y, 0.35], r: [0.35, 0, 0], c: shell, c2: edge }),
    );
    glow.push(box(0.25, 0.042, 0.025, { p: [0, y, 0.44], c }), tor(0.13, 0.016, { p: [0, y + 0.175, 0], r: [PI / 2, 0, 0], c }));
    for (const s of sides)
      for (let i = 0; i < 6; i++) hull.push(box(0.09, 0.045, 0.035, { p: [s * 0.19, y + 0.07, 0.2 - i * 0.085], c: i % 2 ? ink : c }));
  } else {
    hull.push(
      sph(0.24, { p: [0, y, -0.07], s: [hip * 5, 0.78, 1.7], c: ink, c2: shell }),
      sph(0.164, { p: [0, y + 0.025, 0.315], s: [1, 0.8, 1.28], c: ink, c2: shell }),
    );
    for (let i = 0; i < 5; i++) {
      const z = 0.18 - i * 0.126;
      hull.push(dome(0.21, { p: [0, y + 0.015, z], s: [hip * 5.5, 1 - i * 0.048, 0.75], c: ink, c2: i % 2 ? c : shell }));
      glow.push(gem([0, y + 0.22 - i * 0.011, z], 0.035));
    }
    for (const s of sides) {
      hull.push(spar([s * 0.1, y, 0.35], [s * 0.13, y - 0.105, 0.59], edge, 0.052));
      for (let i = 0; i < 3; i++) glow.push(sph(0.03 - i * 0.005, { p: [s * (0.062 + i * 0.038), y + 0.06, 0.494 - i * 0.04], c }, 7, 5));
    }
  }
  if (!air) {
    const feet = id === "echo" || id === "salt" ? 4 : id === "prism" || id === "briar" ? 2 : 3;
    parts.push(
      ...gait(
        Array.from({ length: feet }, (_, i) => 0.22 - (i * 0.48) / (feet - 1)),
        {
          hipX: hip * 0.72,
          hipY: y,
          reach: id === "echo" ? 0.47 : 0.31,
          kneeY: id === "briar" ? 0.61 : 0.46,
          r: mech ? 0.073 : 0.051,
          c: shell,
          c2: mech ? edge : ink,
          rim: mech ? M.warn : "#c78bf0",
          pad: mech ? 0.068 : 0.036,
        },
        [0.155, 0.02, -0.14, -0.2],
      ),
    );
  }
  function carousel(pivot: V3, n: number, radius: number, speed: number, tall = false) {
    const ring = [tor(radius, 0.024, { r: [PI / 2, 0, 0], c: edge }, 5, 32)];
    const lights = [tor(radius - 0.044, 0.011, { r: [PI / 2, 0, 0], c }, 4, 32)];
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * PI) / n;
      const x = Math.sin(a) * radius,
        z = Math.cos(a) * radius;
      ring.push(oct(0.078, { p: [x, 0, z], s: [1, tall ? 2.6 : 0.75, 1], c: shell, c2: edge }));
      lights.push(gem([x, tall ? 0.2 : 0.064, z], 0.034));
    }
    parts.push({ kind: "rotor", pivot, speed, amp: 1, hull: merge(ring), glow: merge(lights) });
  }
  for (const s of sides) {
    const pivot: V3 = [s * 0.14, y + 0.025, 0];
    const limb: G[] = [],
      light: G[] = [];
    switch (id) {
      case "resin": {
        const fork: V3 = [s * 0.32, 0.83, 0.32];
        hull.push(spar([s * 0.08, 0.44, 0.32], fork, "#bb5923", 0.082, 0.044), spar(fork, [s * 0.49, 1.05, 0.04], edge, 0.057));
        for (let i = 0; i < 3; i++) {
          const x = 0.18 + i * 0.077;
          hull.push(spar([s * x, 0.59 + i * 0.114, 0.32], [s * (x + 0.13), 0.68 + i * 0.12, 0.48], edge, 0.044));
          glow.push(gem([s * x, 0.59 + i * 0.114, 0.32], 0.032));
        }
        hull.push(sph(0.22, { p: [s * 0.14, 0.54, -0.16], c: "#812811", c2: "#ffa12b", s: [0.76, 1.06, 1.45] }));
        break;
      }
      case "briar":
        limb.push(
          spar([0, 0, 0], [s * 0.32, 0.32, 0.2], shell, 0.088, 0.066),
          spar([s * 0.32, 0.32, 0.2], [s * 0.27, 0.08, 0.74], edge, 0.104),
          spar([s * 0.27, 0.08, 0.74], [s * 0.16, -0.17, 0.81], edge, 0.043),
        );
        for (let i = 0; i < 5; i++)
          light.push(spar([s * 0.305, 0.26 - i * 0.034, 0.26 + i * 0.085], [s * 0.26, 0.17 - i * 0.034, 0.27 + i * 0.085], c, 0.02));
        break;
      case "wick":
      case "mirror":
      case "pale": {
        const moth = id === "wick",
          ray = id === "mirror";
        const n = moth ? 3 : ray ? 6 : 8;
        for (let i = 0; i < n; i++) {
          const angle = (moth ? 1.04 : ray ? 1.5 : 0.9) + i * (moth ? 0.59 : 0.145);
          const len = (moth ? 0.68 : ray ? 0.89 : 0.82) - i * 0.042;
          const end: V3 = [s * len * Math.sin(angle), ray ? 0.05 : moth ? 0.16 : 0.4 - i * 0.075, len * Math.cos(angle)];
          const width = moth ? 0.19 : ray ? 0.115 : 0.08;
          limb.push(
            sph(
              1,
              {
                p: [end[0] / 2, end[1] / 2, end[2] / 2],
                s: [width, 0.034, len * 0.56],
                r: [0, s * angle, 0],
                c: ink,
                c2: moth ? "#21b694" : ray ? "#5e8ed9" : edge,
              },
              10,
              5,
            ),
          );
          limb.push(spar([0, 0, 0], end, moth ? "#daffcd" : edge, 0.034));
          light.push(gem(end, moth ? 0.063 : 0.032), spar([0, 0.04, 0], [end[0] * 0.87, end[1] * 0.5 + 0.045, end[2] * 0.87], c, 0.013));
        }
        if (moth) hull.push(spar([s * 0.08, 0, 0.39], [s * 0.27, 0.31, 0.54], edge, 0.022));
        if (ray) hull.push(spar([s * 0.09, 0, -0.19], [s * 0.16, -0.1, -0.97], shell, 0.048));
        break;
      }
      case "salt":
        for (let i = 0; i < 5; i++) {
          const z = 0.31 - i * 0.17;
          hull.push(
            oct(0.205, { p: [s * 0.135, 0.57, z], s: [0.91, 1.9 - i * 0.15, 0.78], r: [-0.35, 0, -s * 0.32], c: "#446888", c2: edge }),
          );
          glow.push(gem([s * 0.275, 0.6, z], 0.044));
        }
        break;
      case "seed":
        for (let i = 0; i < 4; i++) {
          const a = i * 0.72 + 0.46;
          hull.push(
            sph(0.175, {
              p: [s * 0.28 * Math.sin(a), 0.66, 0.26 * Math.cos(a) - 0.09],
              s: [0.65, 1.66, 0.73],
              r: [0.45 * Math.cos(a), 0, -s * 0.54 * Math.sin(a)],
              c: "#57342e",
              c2: "#d5ac33",
            }),
          );
          glow.push(gem([s * 0.37 * Math.sin(a), 0.8, 0.36 * Math.cos(a) - 0.09], 0.06));
        }
        break;
      case "solar":
        hull.push(spar([0, 0, 0], [s * 0.53, 0, 0], edge, 0.085, 0.061));
        carousel([s * 0.51, 0.025, 0], 8, 0.31, s * 4);
        break;
      case "copper":
        for (let i = 0; i < 5; i++) {
          hull.push(tor(0.147, 0.033, { p: [s * 0.295, 0.58, 0.22 - i * 0.115], c: "#d27a42" }, 7, 22));
          glow.push(tor(0.125, 0.012, { p: [s * 0.295, 0.58, 0.165 - i * 0.115], c }));
        }
        hull.push(cyl(0.102, 0.102, 0.65, 10, { p: [s * 0.295, 0.58, 0], r: [PI / 2, 0, 0], c: ink }));
        glow.push(sph(0.06, { p: [s * 0.295, 0.58, 0.324], c }));
        break;
      case "arcwing":
        limb.push(
          box(0.82, 0.068, 0.29, { p: [s * 0.35, 0, -0.14], r: [0, s * 0.64, 0], c: ink, c2: "#4f4488" }),
          box(0.066, 0.28, 0.23, { p: [s * 0.64, 0.11, -0.36], r: [-0.46, 0, s * 0.36], c: shell, c2: edge }),
        );
        for (let i = 0; i < 5; i++)
          light.push(box(0.036, 0.012, 0.19, { p: [s * (0.21 + i * 0.09), 0.036, -0.026 - i * 0.067], r: [0, s * 0.64, 0], c }));
        break;
      case "magma":
        hull.push(
          box(0.33, 0.42, 0.72, { p: [s * 0.302, 0.42, -0.04], c: ink, c2: "#933c27" }),
          box(0.49, 0.43, 0.145, { p: [s * 0.24, 0.34, 0.49], r: [-0.28, s * 0.28, 0], c: shell, c2: edge }),
        );
        for (let i = 0; i < 4; i++) {
          hull.push(cyl(0.051, 0.082, 0.32 + i * 0.035, 8, { p: [s * 0.31, 0.69, 0.17 - i * 0.14], c: ink, c2: shell }));
          glow.push(cyl(0.043, 0.046, 0.045, 8, { p: [s * 0.31, 0.86 + i * 0.0175, 0.17 - i * 0.14], c }));
          glow.push(box(0.015, 0.055, 0.48, { p: [s * 0.47, 0.27 + i * 0.092, 0], c }));
        }
        break;
      case "zero":
        hull.push(box(0.18, 0.7, 0.24, { p: [s * 0.33, 0.62, 0], r: [-0.31, 0, -s * 0.2], c: ink, c2: edge }));
        for (let i = 0; i < 5; i++)
          glow.push(box(0.125, 0.035, 0.016, { p: [s * (0.29 + i * 0.02), 0.45 + i * 0.1, 0.18 - i * 0.032], c }));
        break;
      case "prism":
        hull.push(oct(0.15, { p: [s * 0.115, 0.57, 0.29], s: [0.6, 1.57, 0.72], r: [-0.42, 0, -s * 0.23], c: shell, c2: edge }));
        for (let i = 0; i < 4; i++) {
          hull.push(spar([s * 0.1, 0.47, 0.1 - i * 0.14], [s * 0.41, 0.64, -0.03 - i * 0.16], edge, 0.098));
          glow.push(gem([s * 0.245, 0.575, 0.08 - i * 0.15], 0.047));
        }
        break;
      case "echo":
        limb.push(
          spar([0, 0, 0], [s * 0.34, 0.41, -0.24], shell, 0.065, 0.033),
          tor(0.206, 0.034, { p: [s * 0.34, 0.41, -0.24], c: edge }),
        );
        light.push(tor(0.145, 0.015, { p: [s * 0.34, 0.41, -0.24], c }), gem([s * 0.34, 0.41, -0.24], 0.063));
        break;
      case "horizon":
        hull.push(spar([0, 0.4, 0], [s * 0.4, 0.78, -0.15], edge, 0.09, 0.045));
        for (let i = 0; i < 4; i++) {
          hull.push(
            oct(0.137, {
              p: [s * (0.26 + 0.088 * i), 0.57, 0.19 - i * 0.13],
              s: [0.77, 2.3, 0.8],
              r: [-0.43, 0, -s * 0.45],
              c: ink,
              c2: shell,
            }),
          );
          glow.push(gem([s * (0.34 + 0.088 * i), 0.74, 0.11 - i * 0.13], 0.039));
        }
        break;
    }
    if (limb.length)
      parts.push({
        pivot,
        kind: s === 1 ? "wingL" : "wingR",
        amp: id === "wick" ? 0.48 : id === "arcwing" ? 0.07 : 0.22,
        speed: id === "wick" ? 6.2 : 3,
        hull: merge(limb),
        glow: merge(light),
      });
  }
  if (id === "pale") carousel([0, 0.38, 0], 6, 0.245, 1.6);
  if (id === "seed") glow.push(sph(0.157, { p: [0, 0.85, -0.09], c }));
  if (id === "zero") carousel([0, 0.84, 0], 5, 0.245, 3);
  if (id === "horizon") {
    hull.push(sph(0.242, { p: [0, 0.898, -0.12], c: "#08051c" }), tor(0.305, 0.038, { p: [0, 0.9, -0.12], c: edge }));
    glow.push(tor(0.261, 0.022, { p: [0, 0.9, -0.12], c }));
    carousel([0, 0.9, -0.12], 7, 0.397, 1.65);
  }
  return {
    ...base(),
    hull: merge(hull),
    glow: merge(glow),
    parts,
    mat: mech ? "metal" : bio ? "flesh" : "armor",
    radius: air ? 0.64 : 0.54,
    top: air ? 0.49 : id === "horizon" ? 1.29 : 1.01,
    hover: air ? 0.085 : 0,
    lean: air ? 0.1 : 0,
    step: mech ? 0.082 : 0.13,
    lift: mech ? 0.04 : 0.1,
    stride: mech ? 4.1 : 5.6,
  };
}

// Each Sentinel has its own articulated weapon or body. Merge static parts
// and cache the finished rig through rigOf, shared by the studio and field.
function sentinelRig(id: SentinelId): Rig {
  const d = SENTINELS[id],
    c = d.tint,
    y = d.flying ? 0 : 0.37;
  const mech = d.faction === "mech",
    organic = d.faction === "organic";
  const dark = mech ? "#132130" : organic ? "#38182c" : "#231342";
  const skin = mech ? "#596c81" : organic ? "#ab364a" : "#7450b8";
  const rim = mech ? "#cedce9" : organic ? "#ffdf9f" : "#ccd8ff";
  const hull: G[] = [],
    glow: G[] = [],
    parts: Part[] = [];
  const rod = (a: V3, b: V3, r = 0.04, col = rim, end = 0.008) => strut(a, b, r, end, 7, col);
  const eye = (p: V3, r = 0.035) => sph(r, { p, c }, 8, 5);
  const blade = (p: V3, s: V3, r: V3, col = skin) => oct(1, { p, s, r, c: dark, c2: col });
  const ring = (pos: V3, r: number, n: number, rate: number, tilt = false) => {
    const plate = [tor(r, 0.022, { r: [PI / 2, 0, 0], c: rim }, 6, 32)],
      lights = [tor(r - 0.046, 0.009, { r: [PI / 2, 0, 0], c }, 4, 28)];
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * PI) / n,
        x = r * Math.sin(a),
        z = r * Math.cos(a);
      plate.push(blade([x, 0, z], [0.062, tilt ? 0.19 : 0.08, 0.14], [0, a + 0.5, 0.22], rim));
      lights.push(eye([x, tilt ? 0.14 : 0.07, z]));
    }
    parts.push({ kind: "rotor", pivot: pos, hull: merge(plate), glow: merge(lights), speed: rate, amp: 1 });
  };
  const width = id === "bogjaw" || id === "palisade" ? 0.37 : id === "amberfly" ? 0.15 : 0.245;
  if (organic) {
    hull.push(
      sph(0.28, { p: [0, y, 0], s: [width / 0.28, 0.75, 1.36], c: dark, c2: skin }),
      sph(0.155, { p: [0, y + 0.05, 0.305], s: [1.12, 0.87, 1.1], c: dark, c2: skin }),
    );
    for (let i = 0; i < 4; i++) {
      const z = -0.145 - i * 0.128;
      hull.push(sph(width * (1 - i * 0.115), { p: [0, y, z], s: [1, 0.86, 0.73], c: dark, c2: i % 2 ? skin : c }, 10, 7));
    }
  } else if (mech) {
    hull.push(
      box(0.44, 0.23, 0.64, { p: [0, y, 0], c: dark, c2: skin }),
      cyl(0.22, 0.29, 0.12, 8, { p: [0, y + 0.11, 0], c: skin, c2: rim }),
    );
    for (let i = 0; i < 6; i++) hull.push(box(0.044, 0.1, 0.09, { p: [(i - 2.5) * 0.063, y, 0.336], c: i % 2 ? skin : dark }));
    glow.push(box(0.32, 0.03, 0.03, { p: [0, y + 0.074, 0.34], c }));
  } else {
    hull.push(
      blade([0, y, 0], [width * 1.2, 0.29, 0.49], [0, 0, 0], rim),
      sph(0.165, { p: [0, y, 0.28], s: [1, 0.9, 1.1], c: dark, c2: skin }),
    );
    glow.push(tor(0.116, 0.013, { p: [0, y, 0.415], c }), eye([0, y, 0.451], 0.063));
  }
  if (!d.flying) {
    const wide = id === "bogjaw" || id === "palisade";
    parts.push(
      ...gait(
        wide ? [0.25, 0.084, -0.084, -0.25] : id === "prong" ? [0.2, -0.24] : [0.2, 0, -0.2],
        {
          hipX: width * 0.63,
          hipY: y,
          reach: wide ? 0.32 : 0.28,
          kneeY: id === "prong" ? 0.65 : 0.43,
          r: mech ? 0.078 : 0.057,
          c: skin,
          c2: dark,
          rim: mech ? M.warn : "#c78bf0",
          pad: mech ? 0.065 : 0.035,
        },
        [0.15, 0.02, -0.11, -0.16],
      ),
    );
  }
  for (const s of [-1, 1]) {
    const arm: G[] = [],
      lights: G[] = [];
    let pivot: V3 = [s * 0.15, y, 0];
    if (organic) {
      glow.push(eye([s * 0.084, y + 0.106, 0.44], 0.049));
      hull.push(rod([s * 0.073, y + 0.1, 0.345], [s * 0.21, y + 0.28, 0.47], 0.027));
    }
    switch (id) {
      case "amberfly":
        for (let i = 0; i < 2; i++) {
          const a = s * (1.33 + i * 0.75);
          arm.push(
            sph(
              1,
              { p: [s * 0.34, 0.056, 0.083 - i * 0.31], s: [0.144, 0.028, 0.434], r: [0, a, 0], c: "#b36526", c2: "#fff2a1" },
              12,
              6,
            ),
          );
          lights.push(rod([0, 0.06, 0], [s * 0.71, 0.085, 0.17 - i * 0.6], 0.015, c));
        }
        hull.push(rod([s * 0.05, 0, -0.4], [0, -0.08, -0.86], 0.061));
        break;
      case "scissor":
        pivot = [s * 0.11, y, 0.18];
        arm.push(
          rod([0, 0, 0], [s * 0.43, 0.1, 0.18], 0.094, skin, 0.059),
          blade([s * 0.39, 0.12, 0.43], [0.14, 0.091, 0.41], [0, -s * 0.26, 0], rim),
          blade([s * 0.255, 0.12, 0.33], [0.076, 0.052, 0.225], [0, s * 0.33, 0], c),
        );
        lights.push(eye([s * 0.43, 0.16, 0.19], 0.049));
        break;
      case "bogjaw":
        hull.push(sph(0.235, { p: [s * 0.15, 0.43, 0.36], s: [1.07, 0.65, 1.5], c: dark, c2: "#438b69" }));
        pivot = [s * 0.124, 0.29, 0.2];
        arm.push(sph(0.22, { p: [0, 0, 0.25], s: [1.17, 0.23, 1.43], c: dark, c2: skin }));
        for (let j = 0; j < 6; j++)
          arm.push(rod([s * (0.04 * j), 0, 0.53 - j * 0.054], [s * (0.04 * j), 0.14, 0.53 - j * 0.054], 0.036));
        lights.push(eye([s * 0.135, 0.18, 0.22], 0.06));
        break;
      case "thornfin":
        for (let i = 0; i < 7; i++) {
          const tip: V3 = [s * (0.79 - i * 0.064), 0.19 - i * 0.047, 0.23 - i * 0.135];
          arm.push(rod([0, 0, 0], tip, 0.091, i % 2 ? rim : "#598ec0"));
          lights.push(eye(tip, 0.026));
        }
        break;
      case "cyst":
        for (let i = 0; i < 3; i++) {
          const p: V3 = [s * (0.29 - i * 0.036), 0.59 + i * 0.088, 0.21 - i * 0.212];
          hull.push(sph(0.169, { p, s: [0.91, 1.43, 1], c: skin, c2: "#acd34b" }));
          glow.push(eye([p[0], p[1] + 0.2, p[2]], 0.058));
        }
        break;
      case "auger":
        hull.push(box(0.18, 0.23, 0.52, { p: [s * 0.27, 0.46, -0.07], c: dark, c2: "#be662c" }));
        for (let i = 0; i < 5; i++) glow.push(box(0.12, 0.018, 0.032, { p: [s * 0.27, 0.58, 0.095 - i * 0.082], c }));
        break;
      case "coilskate":
        arm.push(box(0.65, 0.084, 0.29, { p: [s * 0.345, 0, -0.09], r: [0, s * 0.38, 0], c: skin, c2: "#ae623c" }));
        for (let i = 0; i < 5; i++) arm.push(tor(0.134, 0.027, { p: [s * 0.49, 0, -0.48 + i * 0.149], c: "#dd854a" }, 6, 16));
        lights.push(cyl(0.076, 0.076, 0.7, 10, { p: [s * 0.49, 0, -0.168], r: [PI / 2, 0, 0], c }));
        break;
      case "arcdrum":
        hull.push(cyl(0.219, 0.24, 0.22, 12, { p: [s * 0.318, 0.451, 0], r: [0, 0, PI / 2], c: dark, c2: skin }));
        for (let i = 0; i < 3; i++) glow.push(tor(0.214 - i * 0.055, 0.012, { p: [s * 0.44, 0.451, 0], r: [0, PI / 2, 0], c }));
        break;
      case "furnace":
        hull.push(box(0.24, 0.22, 0.81, { p: [s * 0.324, 0, 0], c: dark, c2: "#d04f28" }));
        for (let i = 0; i < 4; i++) {
          hull.push(cyl(0.076, 0.094, 0.24, 8, { p: [s * 0.32, 0.175, 0.255 - i * 0.17], c: dark, c2: skin }));
          glow.push(cyl(0.054, 0.057, 0.04, 8, { p: [s * 0.32, 0.3, 0.255 - i * 0.17], c }));
        }
        ring([s * 0.33, -0.12, 0], 5 * 0.052, 7, s * 4.4);
        break;
      case "vortex":
        hull.push(box(0.176, 0.56, 0.36, { p: [s * 0.294, 0.594, 0], r: [-0.21, 0, -s * 0.26], c: dark, c2: rim }));
        glow.push(box(0.05, 0.42, 0.03, { p: [s * 0.295, 0.604, 0.19], r: [-0.21, 0, -s * 0.26], c }));
        break;
      case "prong":
        for (let i = 0; i < 3; i++) {
          const end: V3 = [s * (0.19 + 0.104 * i), 0.72 - i * 0.066, 0.75 - i * 0.036];
          hull.push(rod([s * 0.087, 0.454, 0.162], end, 0.081, rim));
          glow.push(eye(end, 0.029));
        }
        hull.push(rod([0, 0.44, -0.25], [s * 0.32, 0.65, -0.86], 0.102, skin));
        break;
      case "shatter":
        for (let i = 0; i < 3; i++) {
          arm.push(blade([s * (0.25 + 0.13 * i), 0, -i * 0.14], [0.107, 0.135, 0.38], [0, -s * 0.39, 0.14], rim));
          lights.push(eye([s * (0.22 + 0.13 * i), 0.074, 0.118 - i * 0.14]));
        }
        break;
      case "palisade":
        for (let i = 0; i < 5; i++) {
          const z = 0.312 - i * 0.142;
          hull.push(
            box(0.15, 0.61, 0.122, { p: [s * 0.327, 0.544, z], r: [-0.14, 0, s * 0.21], c: "#42627e", c2: rim }),
            blade([s * 0.25, 0.86, z - 0.046], [0.085, 0.163, 0.072], [0, 0, s * 0.21], rim),
          );
          glow.push(box(0.023, 0.225, 0.078, { p: [s * 0.393, 0.58, z], r: [0, 0, s * 0.21], c }));
        }
        break;
      case "chorus":
        arm.push(cyl(0.07, 0.24, 0.4, 12, { p: [s * 0.26, -0.03, 0], r: [0, 0, s * 0.26], c: skin, c2: rim }));
        lights.push(tor(0.206, 0.016, { p: [s * 0.311, -0.234, 0], r: [PI / 2, 0, 0], c }), eye([s * 0.306, -0.27, 0], 0.061));
        break;
      case "umbra":
        arm.push(blade([s * 0.37, 0.02, 0], [0.107, 0.27, 0.154], [0, 0, -s * 1.35], rim));
        lights.push(eye([s * 0.646, 0.06, 0], 0.052));
        break;
    }
    if (arm.length)
      parts.push({
        kind: s === 1 ? "wingL" : "wingR",
        pivot,
        amp: id === "amberfly" ? 0.57 : 0.175,
        speed: id === "amberfly" ? 10 : 3.8,
        hull: merge(arm),
        glow: merge(lights),
      });
  }
  if (id === "auger") {
    const drill = [cone(0.225, 0.594, 12, { r: [PI / 2, 0, 0], c: skin, c2: rim })];
    for (let i = 0; i < 20; i++)
      drill.push(
        box(0.07, 0.059, 0.062, {
          p: [(0.207 - i * 0.01) * Math.sin(i * 0.73), (0.207 - i * 0.01) * Math.cos(i * 0.73), i * 0.028 - 0.26],
          c: i % 2 ? dark : c,
        }),
      );
    parts.push({ kind: "sway", axis: "z", amp: 4.7, speed: 4, pivot: [0, 0.392, 0.6], hull: merge(drill) });
  }
  if (id === "cyst") ring([0, 0.904, 0], 0.345, 6, 0.94);
  if (id === "arcdrum") ring([0, 0.684, 0], 0.27, 8, 2.3, true);
  if (id === "vortex") {
    ring([0, 0.934, 0], 0.293, 9, 2.7);
    glow.push(eye([0, 0.838, 0], 0.136));
  }
  if (id === "shatter") ring([0, 0.29, 0], 0.42, 9, 1.8, true);
  if (id === "chorus") ring([0, 0.265, 0], 0.245, 5, 2.1);
  if (id === "umbra") {
    ring([0, 0, 0], 0.5, 4, 1.65, true);
    hull.push(tor(0.41, 0.038, { c: rim }), sph(0.257, { c: "#1b072e" }));
    glow.push(tor(0.344, 0.014, { c }));
  }
  return {
    ...base(),
    hull: merge(hull),
    glow: merge(glow),
    parts,
    mat: organic ? "flesh" : mech ? "metal" : "armor",
    hover: d.flying ? 0.082 : 0,
    lean: d.flying ? 0.085 : 0,
    radius: 0.56,
    top: d.flying ? 0.54 : 1.1,
  };
}

const BUILD: Record<Exclude<EnemyId, HunterId | SentinelId>, () => Rig> = {
  mite,
  brood,
  husk,
  spore,
  titan,
  myrmidon,
  bloom,
  colossus,
  thorn,
  nidus,
  shade,
  marrow,
  drone,
  walker,
  siege,
  gunship,
  dread,
  bulwark,
  razor,
  leviathan,
  sentry,
  skiff,
  howler,
  cinder,
  chimera,
  wraith,
  overlord,
  amalgam,
  specter,
  sovereign,
  relic,
  bastion,
  herald,
  gnaw,
};
const rigs = new Map<EnemyId, Rig>();
function rigOf(type: EnemyId) {
  let r = rigs.get(type);
  if (!r) {
    r = isSentinel(type) ? sentinelRig(type) : isHunter(type) ? hunterRig(type) : BUILD[type]();
    Object.assign(r, enemyDetails(type, ENEMIES[type].faction, r.hull, r.glow));
    r.hull.computeBoundingBox();
    if (r.hull.boundingBox) r.top = Math.max(r.top, r.hull.boundingBox.max.y);
    rigs.set(type, r);
  }
  return r;
}

/* -------------------------------------------------------------------- rig */

const ICE = new Color("#8fd8ff");
const WHITE = new Color("#ffffff");
const HARD = new Color("#c9d4de");

/** How large a host stands on the field, against the size it is modelled at. */
export const hostScale = (boss: boolean | undefined) => (boss ? 1.02 : 1.2);

/** Move a rig's parts for the moment `t`, `dist` units into its walk. */
function animate(rig: Rig, parts: (Group | null)[], t: number, dist: number, flap: number) {
  const phase = dist * rig.stride;
  const sin = Math.sin(phase);
  const cos = Math.cos(phase);
  for (let i = 0; i < rig.parts.length; i++) {
    const pg = parts[i];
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
        pg.rotation.z = Math.sin(t * pt.speed * flap) * pt.amp;
        break;
      case "wingR":
        pg.rotation.z = -Math.sin(t * pt.speed * flap) * pt.amp;
        break;
      case "rotor":
        pg.rotation.y = t * pt.speed;
        break;
      case "spin":
        pg.rotation.y = t * pt.speed;
        pg.position.y = pt.pivot[1] + Math.sin(t * 1.7) * 0.03;
        break;
      case "sway":
        pg.rotation[pt.axis ?? "x"] = Math.sin(t * pt.speed * flap + ph) * pt.amp;
        break;
      case "jaw":
        pg.rotation.x = (0.5 + 0.5 * Math.sin(t * pt.speed)) * pt.amp;
        break;
      case "wheel":
        pg.rotation.x = dist / pt.amp;
        break;
      case "pulse":
        pg.scale.setScalar(1 + Math.sin(t * pt.speed) * pt.amp);
        break;
    }
  }
}

// The same finish in the studio and in battle. Local coordinates keep the
// pattern anchored to each moving limb. Fade detail below pixel scale.
function enemySurface(key: Rig["mat"]) {
  const material = MAT[key].clone();
  const style = key === "flesh" ? 0 : key === "metal" ? 1 : 2;
  material.roughness = [.46, .32, .36][style];
  material.customProgramCacheKey = () => "ward-surface-" + style;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec3 vShell;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\n vShell = position;"
    );
    shader.fragmentShader = "varying vec3 vShell;\n" + shader.fragmentShader.replace(
      "#include <color_fragment>", `
      #include <color_fragment>
      vec3 pShell = vShell * 96.0;
      float band = ${[
        "pShell.z + 2.8*sin(pShell.y*.44) + 1.7*cos(pShell.x*.49)",
        "pShell.y * 2.8 + pShell.z * .48 + pShell.x * .08",
        "abs(pShell.x)*.89 + pShell.z*.42 + pShell.y"
      ][style]};
      float gain = 1.0 - smoothstep(1.0, 3.0, fwidth(band));
      float ridge = smoothstep(.34,.97,cos(band));
      diffuseColor.rgb *= 1.0 + gain*(ridge-.32)*${[".24",".14",".19"][style]};
    `).replace("#include <opaque_fragment>", `
      vec3 eyeDir = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
      float rimShell = 1.0 - clamp(dot(normal,eyeDir),0.,1.);
      outgoingLight += rimShell * rimShell * rimShell * ${[
        "vec3(.35,.092,.037)", "vec3(.125,.24,.36)", "vec3(.16,.24,.43)"
      ][style]};
      #include <opaque_fragment>
    `);
  };
  return material;
}

function surfaces() {
  return { flesh: enemySurface("flesh"), metal: enemySurface("metal"), armor: enemySurface("armor"), stone: enemySurface("stone") };
}

const studioSurfaces = surfaces();

function Body({ rig, mat, register }: { rig: Rig; mat: MeshStandardMaterial; register: (i: number, g: Group | null) => void }) {
  return (
    <>
      <mesh geometry={rig.hull} material={mat} castShadow />
      {rig.glow ? <mesh geometry={rig.glow} material={MAT.glow} /> : null}
      {rig.parts.map((pt, i) => (
        <group key={i} position={pt.pivot} ref={(el) => register(i, el)}>
          {pt.hull ? <mesh geometry={pt.hull} material={mat} castShadow={pt.kind === "wingL" || pt.kind === "wingR"} /> : null}
          {pt.glow ? <mesh geometry={pt.glow} material={MAT.glow} /> : null}
        </group>
      ))}
    </>
  );
}

/** A host walking on the spot, for the model studio. */
export function EnemyDisplay({ type }: { type: EnemyId }) {
  const rig = rigOf(type);
  const parts = useRef<(Group | null)[]>([]);
  const body = useRef<Group>(null);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    animate(rig, parts.current, t, t * 0.55, 1);
    const b = body.current;
    if (b) b.position.y = rig.hover ? Math.sin(t * 2.2) * rig.hover : Math.abs(Math.sin(t * 0.55 * rig.stride)) * rig.bob;
  });
  return (
    <group key={type} ref={body}>
      <Body
        rig={rig}
        mat={studioSurfaces[rig.mat]}
        register={(i, el) => {
          parts.current[i] = el;
        }}
      />
    </group>
  );
}

const EnemyUnit = memo(function EnemyUnit({ slot }: { slot: number }) {
  const [type, setType] = useState<EnemyId | null>(null);
  const rig = type ? rigOf(type) : null;
  // One private surface per slot, so a hit can flash this body alone.
  const mats = useMemo(surfaces, []);
  useEffect(
    () => () => {
      for (const m of Object.values(mats)) m.dispose();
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
    const sprinting = engine.time < e.sprintUntil;
    const phased = engine.time < e.phaseUntil;
    const hardened = engine.time < e.hardenUntil;
    p.yaw = lerpAngle(p.yaw, e.yaw, 1 - Math.exp(-dt * 9));

    // Emerge from the gate: grow and settle.
    const born = Math.min(1, (now - e.spawnT) / 0.45);
    const grow = born < 1 ? 0.25 + 0.75 * (1 - Math.pow(1 - born, 3)) : 1;
    const mood =
      (1 + e.hitFlash * 0.07) * (sprinting ? 1.07 : 1) * (phased ? 0.86 : 1) * (e.enraged ? 1.08 : 1) * (e.elite ? 1.12 : 1);
    g.scale.setScalar(sc * hostScale(ENEMIES[e.type].boss) * grow * mood);
    g.rotation.y = p.yaw;

    const walked = e.dist / sc;
    const phase = walked * rig.stride;
    const sin = Math.sin(phase);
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
    animate(rig, parts.current, p.t, walked, slowed ? 0.45 : 1);

    // Surface: frost tint while slowed, steel when hardened, red when enraged,
    // white-hot on a hit, and see-through while veiled.
    const m = mats[rig.mat];
    const chill = slowed ? 0.55 : 0;
    m.color.copy(WHITE).lerp(ICE, chill);
    if (hardened) m.color.lerp(HARD, 0.5).multiplyScalar(1.25);
    const f = e.hitFlash * e.hitFlash;
    const glare = ENEMIES[e.type].boss ? 0.2 : 0.34;
    const rage = e.enraged ? 0.16 + Math.sin(p.t * 9) * 0.08 : 0;
    m.emissive.setRGB(f * glare + chill * 0.05 + rage, f * glare * 0.94 + chill * 0.12, f * glare * 0.86 + chill * 0.2);
    if (m.transparent !== phased) {
      m.transparent = phased;
      m.needsUpdate = true;
    }
    m.opacity = phased ? 0.34 : 1;
  });

  if (!rig || !type) return null;
  return (
    <group ref={root}>
      <group ref={body}>
        <Body
          key={type}
          rig={rig}
          mat={mats[rig.mat]}
          register={(i, el) => {
            parts.current[i] = el;
          }}
        />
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
  vec3 col = mix(vec3(0.85, 0.08, 0.07), vec3(0.9, 0.48, 0.04), smoothstep(0.31, 0.56, hp));
  col = mix(col, vec3(0.12, 0.75, 0.3), smoothstep(0.55, 0.88, hp));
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

const ringVert = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aInfo;
attribute vec3 aCol;
varying vec2 vUv;
varying vec3 vInfo;
varying vec3 vCol;
void main() {
  vUv = uv;
  vInfo = aInfo;
  vCol = aCol;
  vec3 p = aPos + vec3(position.x * aInfo.x * 2.0, 0.0, -position.y * aInfo.x * 2.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const ringFrag = /* glsl */ `
uniform float time;
varying vec2 vUv;
varying vec3 vInfo;
varying vec3 vCol;
void main() {
  vec2 q = vUv - 0.5;
  float d = length(q) * 2.0;
  float w = 0.05 + vInfo.z * 0.07;
  float band = smoothstep(w, w * 0.3, abs(d - 0.88));
  // A broken ring turns under a host that carries a status; a whole one only names its side.
  float dash = mix(1.0, 0.35 + 0.65 * step(0.3, fract(atan(q.y, q.x) * 0.955 + time * 0.55)), vInfo.z);
  float glow = smoothstep(1.0, 0.2, d) * 0.12 * vInfo.z;
  float a = (band * dash + glow) * vInfo.y;
  gl_FragColor = vec4(vCol * (1.0 + vInfo.z * 0.9), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
const tetherVert = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aInfo;
varying vec2 vUv;
varying float vH;
void main() {
  vUv = uv;
  vH = aInfo.y;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 p = aPos + right * position.x * aInfo.x + vec3(0.0, (position.y + 0.5) * aInfo.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const tetherFrag = /* glsl */ `
uniform float time;
varying vec2 vUv;
varying float vH;
void main() {
  float dash = step(0.45, fract(vUv.y * vH * 3.2 - time * 1.4));
  float a = (1.0 - abs(vUv.x - 0.5) * 2.0) * dash * 0.45 * (1.0 - vUv.y * 0.5);
  gl_FragColor = vec4(0.62, 0.86, 0.95, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const FACTION_RING = { organic: new Color("#3dcaa0"), mech: new Color("#c46a3a"), hybrid: new Color("#8ec8d0") };
const STATUS_RING = {
  phased: new Color("#c4b5fd"),
  hurt: new Color("#e07a5a"),
  elite: new Color("#e7c27a"),
  marked: new Color("#e7b89a"),
  plated: new Color("#9ec8d4"),
  hard: new Color("#e7eef4"),
  sprint: new Color("#f4efe4"),
  brand: new Color("#f3e2b0"),
};

/** The one status worth naming under a host, most urgent first. */
function statusOf(e: Enemy): Color | null {
  const t = engine.time;
  if (t < e.phaseUntil) return STATUS_RING.phased;
  if (e.enraged || e.hp <= e.maxHp * 0.32) return STATUS_RING.hurt;
  if (e.elite) return STATUS_RING.elite;
  if (t < e.markUntil) return STATUS_RING.marked;
  if (e.shieldHp > 0) return STATUS_RING.plated;
  if (t < e.hardenUntil) return STATUS_RING.hard;
  if (t < e.sprintUntil) return STATUS_RING.sprint;
  return null;
}

function instanced(count = MAX_ENEMIES) {
  const plane = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute("position", plane.attributes.position);
  g.setAttribute("uv", plane.attributes.uv);
  const pos = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const info = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const col = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  g.setAttribute("aPos", pos);
  g.setAttribute("aInfo", info);
  g.setAttribute("aCol", col);
  g.instanceCount = 0;
  return { g, pos, info, col };
}

/** Health bars, ground shadows, status rings and air tethers: four draw calls. */
function Overlays({ rich }: { rich: boolean }) {
  const bars = useMemo(() => instanced(), []);
  const blobs = useMemo(() => instanced(), []);
  // One ring per host, and one spare for the warden's brand.
  const rings = useMemo(() => instanced(MAX_ENEMIES + 1), []);
  const tethers = useMemo(() => instanced(), []);
  useEffect(
    () => () => {
      bars.g.dispose();
      blobs.g.dispose();
      rings.g.dispose();
      tethers.g.dispose();
    },
    [bars, blobs, rings, tethers],
  );
  const ringMat = useShader(() => ({ uniforms: { time: { value: 0 } }, vertexShader: ringVert, fragmentShader: ringFrag, transparent: true, depthWrite: false }));
  const tetherMat = useShader(() => ({ uniforms: { time: { value: 0 } }, vertexShader: tetherVert, fragmentShader: tetherFrag, transparent: true, depthWrite: false }));
  const barMat = useShader(() => ({ uniforms: {}, vertexShader: barVert, fragmentShader: barFrag, transparent: true, depthWrite: false, depthTest: false }));
  const blobMat = useShader(() => ({ uniforms: {}, vertexShader: blobVert, fragmentShader: blobFrag, transparent: true, depthWrite: false }));
  useFrame(() => {
    let nb = 0;
    let ns = 0;
    let nr = 0;
    let nt = 0;
    const strength = rich ? 0.3 : 0.55;
    ringMat.uniforms.time.value = tetherMat.uniforms.time.value = engine.visualTime;
    const rp = rings.pos.array as Float32Array;
    const ri = rings.info.array as Float32Array;
    const rc = rings.col.array as Float32Array;
    const ring = (x: number, y: number, z: number, radius: number, alpha: number, loud: number, c: Color) => {
      rp.set([x, y, z], nr * 3);
      ri.set([radius, alpha, loud], nr * 3);
      rc.set([c.r, c.g, c.b], nr * 3);
      nr++;
    };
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
      const status = statusOf(e);
      const foot = rig.radius * e.scale * hostScale(e.boss) * 1.15;
      ring(e.x, 0.066, e.z, foot, status ? 0.95 : 0.42, status ? 1 : 0, status ?? FACTION_RING[ENEMIES[e.type].faction]);
      const h = engine.hero;
      if (e.slot === h.focusSlot && h.focusHits > 0 && engine.time <= h.focusUntil) ring(e.x, 0.072, e.z, 0.72 + h.focusHits * 0.2, 1, 0.55, STATUS_RING.brand);
      if (e.flying && e.y > 0.4) {
        (tethers.pos.array as Float32Array).set([e.x, 0.05, e.z], nt * 3);
        (tethers.info.array as Float32Array).set([0.07, e.y - 0.12, 0], nt * 3);
        nt++;
      }
      if (e.hp >= e.maxHp && !e.boss) continue;
      const bp = (bars.pos.array as Float32Array);
      const bi = (bars.info.array as Float32Array);
      bp[nb * 3] = e.x;
      bp[nb * 3 + 1] = (e.flying ? e.y : 0) + rig.top * e.scale * hostScale(e.boss) + (e.boss ? 0.45 : 0.28);
      bp[nb * 3 + 2] = e.z;
      bi[nb * 3] = e.boss ? 1.9 : 0.5 + e.scale * 0.28;
      bi[nb * 3 + 1] = Math.max(0, e.hp / e.maxHp);
      bi[nb * 3 + 2] = 1;
      nb++;
    }
    bars.g.instanceCount = nb;
    blobs.g.instanceCount = ns;
    rings.g.instanceCount = nr;
    tethers.g.instanceCount = nt;
    rings.pos.needsUpdate = rings.info.needsUpdate = rings.col.needsUpdate = true;
    tethers.pos.needsUpdate = tethers.info.needsUpdate = true;
    bars.pos.needsUpdate = bars.info.needsUpdate = true;
    blobs.pos.needsUpdate = blobs.info.needsUpdate = true;
  });
  return (
    <>
      <mesh geometry={blobs.g} material={blobMat} frustumCulled={false} renderOrder={2} />
      <mesh geometry={rings.g} material={ringMat} frustumCulled={false} renderOrder={3} />
      <mesh geometry={tethers.g} material={tetherMat} frustumCulled={false} renderOrder={4} />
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
