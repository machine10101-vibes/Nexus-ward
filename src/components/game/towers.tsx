import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Color, MeshBasicMaterial, Vector2, type BufferGeometry, type Group } from "three";
import { engine } from "@/game/engine";
import { MUZZLE, SYN_RANGE, TOWERS, TOWER_SCALE, towerStats } from "@/game/config";
import { useGameStore } from "@/game/store";
import type { Tower, TowerId } from "@/game/types";
import { MAT, box, cap, cone, cyl, lathe, lerpAngle, merge, oct, sph, strut, tor, type V3 } from "./kit";
import { useShader } from "./shader";
import { RangeRing } from "./world/Structures";

const PI = Math.PI;
const H = { dark: "#151a20", mid: "#2c3642", steel: "#566575", plate: "#b6c2ce", white: "#e4ebf2" };
/** Painted trim that tells the batteries apart at a glance. */
const TRIM: Record<TowerId, string> = {
  pulse: "#2c66ad",
  arc: "#b0325f",
  frost: "#4d9fc0",
  rail: "#b98224",
  tesla: "#6648c2",
  flak: "#a9871f",
  bore: "#9a4630",
  lash: "#2f8a5a",
  pylon: "#2a8a80",
  mark: "#a8318f",
};

type G = BufferGeometry;
type Spin = { hull?: G; glow?: G; pos: V3; axis: "x" | "y" | "z"; speed: number; bob?: number; tilt?: number };
type Gun = { hull: G; glow?: G; live?: G; side: -1 | 0 | 1 };

/** A battery, as the pieces the rig animates. */
type Model = {
  base: G;
  baseGlow: G;
  /** Glow whose brightness the rig drives: charge, firing flash. */
  baseLive?: G;
  headY: number;
  head?: G;
  headGlow?: G;
  /** Barrel assembly: pivot inside the head, resting elevation, travel on recoil. */
  gunPivot: V3;
  gunRest: number;
  guns: Gun[];
  recoil: number;
  kick: number;
  aims: boolean;
  pitches: boolean;
  /** How far the barrels follow the target's elevation. */
  pitchGain?: number;
  spins: { on: "base" | "head" | "gun"; s: Spin }[];
  /** How the live glow behaves between shots. */
  charge: "flash" | "fill";
};

/* ------------------------------------------------------------------ parts */

function plinth(type: TowerId, level: number) {
  const c = TOWERS[type].color;
  const hull: G[] = [
    cyl(0.44, 0.52, 0.12, 8, { p: [0, 0.2, 0], r: [0, PI / 8, 0], c: H.dark, c2: H.mid }),
    cyl(0.37, 0.44, 0.08, 8, { p: [0, 0.3, 0], r: [0, PI / 8, 0], c: H.steel, c2: H.plate }),
  ];
  const glow: G[] = [];
  // Rank pips on the face towards the default camera.
  for (let i = 0; i < level; i++) {
    glow.push(box(0.075, 0.04, 0.03, { p: [(i - (level - 1) / 2) * 0.12, 0.2, 0.455], r: [-0.33, 0, 0], c }));
  }
  if (level >= 2) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2 + PI / 4;
      hull.push(box(0.17, 0.09, 0.3, { p: [Math.sin(a) * 0.5, 0.185, Math.cos(a) * 0.5], r: [0, a, 0], c: TRIM[type] }));
      hull.push(box(0.11, 0.05, 0.16, { p: [Math.sin(a) * 0.6, 0.15, Math.cos(a) * 0.6], r: [0, a, 0], c: H.dark }));
    }
    glow.push(tor(0.405, 0.013, { p: [0, 0.345, 0], r: [PI / 2, 0, 0], c }, 4, 24));
  }
  if (level >= 3) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2;
      if (i === 0) continue; // keep the pips clear
      hull.push(box(0.34, 0.2, 0.06, { p: [Math.sin(a) * 0.5, 0.25, Math.cos(a) * 0.5], r: [-0.3, a, 0], c: H.plate, c2: H.white }));
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2 + PI / 4;
      glow.push(box(0.05, 0.03, 0.1, { p: [Math.sin(a) * 0.57, 0.245, Math.cos(a) * 0.57], r: [0, a, 0], c }));
    }
  }
  return { hull, glow };
}

/* ------------------------------------------------------------------ pulse */

function pulseModel(level: number): Model {
  const c = TOWERS.pulse.color;
  const trim = TRIM.pulse;
  const hy = MUZZLE.pulse.y + (level - 1) * MUZZLE.pulse.lift;
  const b = plinth("pulse", level);
  b.hull.push(
    cyl(0.17, 0.25, hy - 0.5, 8, { p: [0, 0.34 + (hy - 0.5) / 2, 0], c: H.mid, c2: H.steel }),
    cyl(0.27, 0.27, 0.06, 14, { p: [0, hy - 0.19, 0], c: H.steel, c2: H.plate }),
  );
  b.glow.push(tor(0.275, 0.011, { p: [0, hy - 0.225, 0], r: [PI / 2, 0, 0], c }, 4, 20));

  const head: G[] = [
    box(0.4, 0.26, 0.46, { p: [0, 0, -0.06], c: H.mid, c2: H.steel }),
    box(0.34, 0.06, 0.4, { p: [0, 0.155, -0.08], c: H.plate, c2: H.white }),
    box(0.34, 0.15, 0.08, { p: [0, 0.07, 0.19], r: [-0.55, 0, 0], c: H.plate }),
    box(0.08, 0.3, 0.42, { p: [-0.25, 0, -0.02], c: trim }),
    box(0.08, 0.3, 0.42, { p: [0.25, 0, -0.02], c: trim }),
    box(0.26, 0.18, 0.14, { p: [0, -0.01, -0.34], c: H.dark }),
    cyl(0.2, 0.24, 0.08, 12, { p: [0, -0.16, 0], c: H.dark }),
    cyl(0.04, 0.04, 0.07, 8, { p: [0.1, 0.215, -0.1], c: H.steel }),
  ];
  const headGlow: G[] = [
    box(0.2, 0.028, 0.02, { p: [0, 0.03, -0.415], c }),
    box(0.2, 0.028, 0.02, { p: [0, -0.04, -0.415], c }),
    sph(0.034, { p: [0.1, 0.26, -0.1], c }, 8, 6),
    box(0.012, 0.14, 0.3, { p: [-0.292, 0.02, -0.02], c }),
    box(0.012, 0.14, 0.3, { p: [0.292, 0.02, -0.02], c }),
  ];
  if (level >= 2) {
    head.push(box(0.04, 0.16, 0.2, { p: [-0.31, 0.16, -0.14], r: [0, 0, 0.35], c: H.plate }));
    head.push(box(0.04, 0.16, 0.2, { p: [0.31, 0.16, -0.14], r: [0, 0, -0.35], c: H.plate }));
  }
  if (level >= 3) {
    head.push(
      box(0.11, 0.13, 0.28, { p: [-0.36, -0.02, -0.02], c: H.plate, c2: H.white }),
      box(0.11, 0.13, 0.28, { p: [0.36, -0.02, -0.02], c: H.plate, c2: H.white }),
      cyl(0.012, 0.012, 0.32, 5, { p: [-0.12, 0.34, -0.2], c: H.steel }),
    );
    headGlow.push(
      box(0.07, 0.07, 0.02, { p: [-0.36, -0.02, 0.125], c }),
      box(0.07, 0.07, 0.02, { p: [0.36, -0.02, 0.125], c }),
      sph(0.025, { p: [-0.12, 0.51, -0.2], c }, 6, 5),
    );
  }

  // Cheek armor with recessed cooling slots and a central optical sight.
  for (const side of [-1, 1]) {
    head.push(
      box(0.15, 0.25, 0.46, {p:[side*.36,.04,0], r:[-.12,0,-side*.16], c:trim,c2:H.steel}),
      box(.04,.15,.33,{p:[side*.445,.04,.01],c:H.dark}),
      box(.135,.06,.47,{p:[side*.345,.18,-.01],c:H.plate,c2:H.white}),
    );
    for(let i=0;i<3+level;i++) headGlow.push(
      box(.014,.085,.018,{p:[side*.47,.04,.13-i*.05],r:[-.4,0,0],c}),
    );
  }
  head.push(box(.16,.11,.27,{p:[0,.235,.03],c:H.dark,c2:H.steel}));
  headGlow.push(box(.115,.038,.018,{p:[0,.24,.17],c}));
  // Guarded ammunition drums turn with the receiver, clear of the sliding barrels.
  for (const side of [-1, 1]) {
    const x = side * .49;
    head.push(
      cyl(.145, .145, .36, 12, {p:[x, .025, -.03], r:[PI/2, 0, 0], c:H.dark, c2:trim}),
      cyl(.116, .116, .04, 10, {p:[x, .025, .165], r:[PI/2, 0, 0], c:H.steel}),
      box(.22, .045, .4, {p:[side*.47, .19, -.045], r:[0, 0, -side*.28], c:trim, c2:H.plate}),
    );
    headGlow.push(tor(.084, .015, {p:[x, .025, .19], c}, 4, 16));
    for (let i = 0; i < 3 + level; i++) {
      const a = i * .48 - .9;
      head.push(cyl(.024, .024, .22, 6, {
        p:[x + side*.146*Math.cos(a), .025 + .146*Math.sin(a), -.026],
        r:[PI/2, 0, 0], c:"#a46338", c2:"#ffca83",
      }));
    }
    b.hull.push(strut([side*.38,.32,.11],[side*.18,hy-.24,.06],.068,.042,8,trim,H.plate));
  }
  const gun = (sx: number): Gun => {
    const hull: G[] = [
      cyl(0.04, 0.047, 0.52, 8, { p: [sx, 0, 0.46], r: [PI / 2, 0, 0], c: H.steel, c2: H.dark }),
      box(0.13, 0.13, 0.3, { p: [sx, 0, 0.3], c: H.dark, c2: H.mid }),
      cyl(0.062, 0.062, 0.075, 8, { p: [sx, 0, 0.7], r: [PI / 2, 0, 0], c: H.plate }),
    ];
    const live: G[] = [
      tor(0.05, 0.013, { p: [sx, 0, 0.742], c }, 4, 12),
      box(0.014, 0.02, 0.24, { p: [sx + Math.sign(sx) * 0.068, 0, 0.3], c }),
    ];
    if (level >= 2) {
      hull.push(box(0.02, 0.2, 0.16, { p: [sx, 0.04, 0.26], c: H.plate }));
      hull.push(cyl(0.058, 0.058, 0.04, 8, { p: [sx, 0, 0.52], r: [PI / 2, 0, 0], c: trim }));
    }
    if (level >= 3) {
      hull.push(cyl(0.058, 0.058, 0.04, 8, { p: [sx, 0, 0.6], r: [PI / 2, 0, 0], c: trim }));
      live.push(tor(0.062, 0.01, { p: [sx, 0, 0.56], c }, 4, 12));
    }
    for (let i = 0; i < 2 + level; i++) {
      hull.push(tor(.078, .016, {p:[sx,0,.44+i*.044], c:i%2 ? trim : H.plate},4,10));
    }
    return { hull: merge(hull), live: merge(live), side: sx < 0 ? -1 : 1 };
  };
  const s = MUZZLE.pulse.side;
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: hy,
    head: merge(head),
    headGlow: merge(headGlow),
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [gun(-s), gun(s)],
    recoil: 0.13,
    kick: 0.03,
    aims: true,
    pitches: true,
    spins: [],
    charge: "flash",
  };
}

/* -------------------------------------------------------------------- arc */

function arcModel(level: number): Model {
  const c = TOWERS.arc.color;
  const trim = TRIM.arc;
  const m = MUZZLE.arc.y + (level - 1) * MUZZLE.arc.lift;
  const b = plinth("arc", level);
  b.hull.push(
    lathe(
      [
        [0.3, 0.34],
        [0.2, 0.62],
        [0.12, m - 0.82],
        [0.15, m - 0.72],
        [0.11, m - 0.66],
      ],
      8,
      { c: H.mid, c2: H.plate },
    ),
  );
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2 + PI / 3;
    b.hull.push(box(0.05, 0.5, 0.24, { p: [Math.sin(a) * 0.27, 0.56, Math.cos(a) * 0.27], r: [0.32, a, 0], c: trim }));
    b.glow.push(box(0.018, m - 1.5, 0.018, { p: [Math.sin(a + PI / 3) * 0.155, 0.62 + (m - 1.5) / 2, Math.cos(a + PI / 3) * 0.155], c }));
  }
  // The fork that carries the lens, turning with the aim.
  const head: G[] = [
    cyl(0.11, 0.13, 0.1, 10, { p: [0, -0.62, 0], c: H.steel }),
    box(0.66, 0.07, 0.15, { p: [0, -0.54, 0], c: H.steel, c2: H.plate }),
    box(0.06, 0.52, 0.11, { p: [-0.31, -0.28, 0], c: H.plate, c2: H.white }),
    box(0.06, 0.52, 0.11, { p: [0.31, -0.28, 0], c: H.plate, c2: H.white }),
    cyl(0.055, 0.055, 0.05, 8, { p: [-0.355, 0, 0], r: [0, 0, PI / 2], c: trim }),
    cyl(0.055, 0.055, 0.05, 8, { p: [0.355, 0, 0], r: [0, 0, PI / 2], c: trim }),
  ];
  const headGlow: G[] = [
    box(0.014, 0.36, 0.02, { p: [-0.31, -0.3, 0.06], c }),
    box(0.014, 0.36, 0.02, { p: [0.31, -0.3, 0.06], c }),
  ];
  const gunHull: G[] = [
    tor(0.235, 0.032, { c: trim }, 6, 22),
    box(0.07, 0.07, 0.07, { p: [-0.27, 0, 0], c: H.steel }),
    box(0.07, 0.07, 0.07, { p: [0.27, 0, 0], c: H.steel }),
  ];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2 + PI / 2;
    gunHull.push(cone(0.03, 0.32, 6, { p: [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.2], r: [PI / 2, 0, 0], c: H.white }));
    gunHull.push(box(0.05, 0.05, 0.1, { p: [Math.cos(a) * 0.215, Math.sin(a) * 0.215, 0.02], c: H.plate }));
  }
  const gunGlow: G[] = [tor(0.2, 0.009, { p: [0, 0, 0.03], c }, 4, 22)];
  // Segmented focusing crown on the pitching lens.
  const petals = 4 + 2 * level;
  for (let i=0; i<petals; i++) {
    const a = i * PI * 2 / petals;
    const x=Math.cos(a), y=Math.sin(a);
    gunHull.push(
      box(.14,.078,.17,{p:[x*.32,y*.32,.087],r:[0,0,a],c:trim,c2:H.plate}),
      box(.055,.09,.19,{p:[x*.392,y*.392,.08],r:[0,0,a],c:H.steel,c2:H.white}),
    );
    gunGlow.push(box(.102,.028,.018,{p:[x*.32,y*.32,.177],r:[0,0,a],c}));
  }
  gunGlow.push(tor(.15,.014,{p:[0,0,.12],c},5,24));
  const spins: Model["spins"] = [
    { on: "gun", s: { glow: merge([oct(0.115, { s: [0.72, 0.72, 1.7], c })]), pos: [0, 0, 0], axis: "z", speed: 2.4 } },
  ];
  if (level >= 2) {
    spins.push({
      on: "gun",
      s: {
        hull: merge([tor(0.3, 0.014, { c: H.white }, 4, 26), box(0.05, 0.05, 0.05, { p: [0.3, 0, 0], c: H.plate }), box(0.05, 0.05, 0.05, { p: [-0.3, 0, 0], c: H.plate })]),
        pos: [0, 0, -0.03],
        axis: "z",
        speed: -1.1,
      },
    });
  }
  if (level >= 3) {
    const shards: G[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2;
      shards.push(oct(0.05, { p: [Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0], s: [0.6, 0.6, 1.8], c }));
    }
    spins.push({ on: "gun", s: { glow: merge(shards), pos: [0, 0, 0.02], axis: "z", speed: 1.6 } });
  }
  // A second focusing cage turns around the lance independently of its inner prism.
  const iris: G[] = [], traces: G[] = [];
  for (let i = 0; i < 3; i++) {
    const a = i * PI * 2 / 3;
    const x = Math.cos(a), y = Math.sin(a);
    iris.push(
      tor(.448,.031,{p:[0,0,.12],r:[0,0,a-.84],c:trim,c2:H.plate},5,12,1.68),
      strut([x*.29,y*.29,.02],[x*.45,y*.45,.12],.042,.025,6,H.mid,H.white),
      oct(.095,{p:[x*.45,y*.45,.12],r:[0,0,a],s:[1.55,.55,.7],c:trim,c2:H.white}),
    );
    traces.push(tor(.407,.012,{p:[0,0,.14],r:[0,0,a-.7],c},4,10,1.4));
    b.hull.push(strut([x*.37,.36,y*.37],[x*.13,m-.76,y*.13],.064,.032,6,trim,H.plate));
  }
  spins.push({on:"gun",s:{hull:merge(iris), glow:merge(traces), pos:[0,0,0], axis:"z", speed:-.45-.1*level}});
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: m,
    head: merge(head),
    headGlow: merge(headGlow),
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [{ hull: merge(gunHull), glow: merge(gunGlow), live: merge([sph(0.075, { c }, 8, 6)]), side: 0 }],
    recoil: 0,
    kick: 0,
    aims: true,
    pitches: true,
    spins,
    charge: "flash",
  };
}

/* ------------------------------------------------------------------ frost */

function frostModel(level: number): Model {
  const c = TOWERS.frost.color;
  const trim = TRIM.frost;
  const my = MUZZLE.frost.y + (level - 1) * MUZZLE.frost.lift;
  const b = plinth("frost", level);
  b.hull.push(cyl(0.4, 0.46, 0.24, 10, { p: [0, 0.46, 0], c: H.mid, c2: H.steel }));
  b.glow.push(tor(0.415, 0.012, { p: [0, 0.575, 0], r: [PI / 2, 0, 0], c }, 4, 24));
  const head: G[] = [
    cyl(0.36, 0.39, 0.08, 12, { p: [0, 0.04, 0], c: H.steel, c2: H.plate }),
    box(0.07, 0.3, 0.3, { p: [-0.2, 0.2, 0.1], c: trim }),
    box(0.07, 0.3, 0.3, { p: [0.2, 0.2, 0.1], c: trim }),
    cap(0.1, 0.22, { p: [-0.28, 0.2, -0.2], r: [PI / 2, 0, 0], c: H.white, c2: H.plate }),
    cap(0.1, 0.22, { p: [0.28, 0.2, -0.2], r: [PI / 2, 0, 0], c: H.white, c2: H.plate }),
    box(0.3, 0.16, 0.12, { p: [0, 0.16, -0.32], c: H.dark }),
    cyl(0.025, 0.025, 0.3, 6, { p: [-0.28, 0.2, 0.02], r: [PI / 2, 0, 0], c: H.steel }),
    cyl(0.025, 0.025, 0.3, 6, { p: [0.28, 0.2, 0.02], r: [PI / 2, 0, 0], c: H.steel }),
  ];
  const headGlow: G[] = [
    tor(0.104, 0.013, { p: [-0.28, 0.2, -0.14], c }, 4, 14),
    tor(0.104, 0.013, { p: [0.28, 0.2, -0.14], c }, 4, 14),
    tor(0.104, 0.013, { p: [-0.28, 0.2, -0.27], c }, 4, 14),
    tor(0.104, 0.013, { p: [0.28, 0.2, -0.27], c }, 4, 14),
    box(0.22, 0.02, 0.02, { p: [0, 0.19, -0.385], c }),
    box(0.22, 0.02, 0.02, { p: [0, 0.14, -0.385], c }),
  ];
  if (level >= 2) {
    head.push(box(0.5, 0.05, 0.12, { p: [0, 0.37, 0.1], c: H.plate }));
  }
  if (level >= 3) {
    head.push(cap(0.085, 0.24, { p: [0, 0.31, -0.3], r: [0, 0, PI / 2], c: H.white, c2: H.plate }));
    headGlow.push(tor(0.089, 0.012, { p: [0.08, 0.31, -0.3], r: [0, PI / 2, 0], c }, 4, 14), tor(0.089, 0.012, { p: [-0.08, 0.31, -0.3], r: [0, PI / 2, 0], c }, 4, 14));
    for (const sx of [-1, 1]) head.push(box(0.03, 0.2, 0.18, { p: [sx * 0.4, 0.2, -0.2], r: [0, 0, sx * -0.3], c: H.plate }));
  }
  // The tube rests at a mortar's elevation, breech low between the cheeks.
  const pivot: V3 = [0, 0.2, 0.12];
  const dy = my - (0.6 + pivot[1]);
  const dz = MUZZLE.frost.fwd - pivot[2];
  const len = Math.hypot(dy, dz);
  const rest = Math.atan2(dy, dz);
  const rT = level >= 3 ? 0.15 : 0.125;
  const gunHull: G[] = [
    cyl(rT, rT + 0.02, len + 0.14, 12, { p: [0, 0, len / 2 - 0.07], r: [PI / 2, 0, 0], c: H.mid, c2: H.steel }),
    box(0.3, 0.2, 0.2, { p: [0, 0, -0.14], c: H.dark, c2: H.mid }),
    tor(rT + 0.015, 0.024, { p: [0, 0, 0.1], c: H.plate }, 5, 14),
    tor(rT + 0.008, 0.024, { p: [0, 0, len - 0.05], c: H.white }, 5, 14),
  ];
  const gunLive: G[] = [cyl(rT - 0.035, rT - 0.035, 0.012, 12, { p: [0, 0, len + 0.002], r: [PI / 2, 0, 0], c })];
  const gunGlow: G[] = [tor(rT + 0.012, 0.01, { p: [0, 0, len * 0.55], c }, 4, 14)];
  // Cryogenic fins rotate with the mortar. Two coolant reservoirs sit on the cradle.
  for(let i=0;i<8;i++) {
    const a=PI*i/4;
    const x=Math.cos(a), y=Math.sin(a);
    gunHull.push(box(.065,.055,len*.5,{p:[x*(rT+.035),y*(rT+.035),len*.55],r:[0,0,a],c:trim,c2:H.white}));
    gunGlow.push(box(.018,.024,len*.35,{p:[x*(rT+.07),y*(rT+.07),len*.55],r:[0,0,a],c}));
  }
  for(const side of [-1,1]) {
    head.push(cap(.095,.29,{p:[side*.36,.2,.08],c:trim,c2:H.white}));
    for(let i=0;i<2+level;i++) headGlow.push(tor(.097,.012,{p:[side*.36,.09+i*.055,.08],r:[PI/2,0,0],c},4,12));
  }
  if (level >= 2) gunHull.push(tor(rT + 0.012, 0.022, { p: [0, 0, len * 0.4], c: trim }, 5, 14));
  if (level >= 3) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      gunHull.push(box(0.05, 0.03, 0.07, { p: [Math.cos(a) * (rT + 0.01), Math.sin(a) * (rT + 0.01), len + 0.02], r: [0, 0, a], c: H.white }));
    }
  }
  // Faceted ice grows in a staggered collar around the fixed coolant jacket.
  const count = 8 + level * 2;
  for (let i = 0; i < count; i++) {
    const a = 2 * PI * i / count;
    const x = Math.sin(a), z = Math.cos(a);
    const height = (i%2 ? .24 : .36) + .025 * level;
    b.hull.push(
      oct(1,{p:[x*.455,.475,z*.455],s:[.092,height,.113],r:[.34*z,0,-.34*x],c:"#1863a7",c2:"#e2ffff"}),
    );
    b.glow.push(strut([x*.5,.42,z*.5],[x*.56,.42+height*.63,z*.56],.022,.005,5,c));
  }
  gunHull.push(tor(rT+.055,.035,{p:[0,0,len-.04],c:trim,c2:H.white},6,14));
  gunGlow.push(tor(rT+.046,.012,{p:[0,0,len-.005],c},4,16));
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: 0.6,
    head: merge(head),
    headGlow: merge(headGlow),
    gunPivot: pivot,
    gunRest: rest,
    guns: [{ hull: merge(gunHull), glow: merge(gunGlow), live: merge(gunLive), side: 0 }],
    recoil: 0.16,
    kick: 0.05,
    aims: true,
    pitches: false,
    spins: [],
    charge: "fill",
  };
}

/* ------------------------------------------------------------------- rail */

function railModel(level: number): Model {
  const c = TOWERS.rail.color;
  const trim = TRIM.rail;
  const hy = MUZZLE.rail.y + (level - 1) * MUZZLE.rail.lift;
  const reach = MUZZLE.rail.fwd;
  const b = plinth("rail", level);
  b.hull.push(
    cyl(0.2, 0.3, hy - 0.62, 8, { p: [0, 0.34 + (hy - 0.62) / 2, 0], c: H.mid, c2: H.steel }),
    cyl(0.3, 0.3, 0.07, 14, { p: [0, hy - 0.265, 0], c: H.steel, c2: H.plate }),
  );
  b.glow.push(tor(0.305, 0.011, { p: [0, hy - 0.305, 0], r: [PI / 2, 0, 0], c }, 4, 22));
  const head: G[] = [
    box(0.56, 0.08, 0.28, { p: [0, -0.2, 0], c: H.steel, c2: H.plate }),
    box(0.07, 0.34, 0.26, { p: [-0.26, -0.04, 0], c: trim }),
    box(0.07, 0.34, 0.26, { p: [0.26, -0.04, 0], c: trim }),
    cyl(0.075, 0.075, 0.04, 10, { p: [-0.31, 0, 0], r: [0, 0, PI / 2], c: H.white }),
    cyl(0.075, 0.075, 0.04, 10, { p: [0.31, 0, 0], r: [0, 0, PI / 2], c: H.white }),
  ];
  const gunHull: G[] = [
    box(0.3, 0.24, 0.5, { p: [0, 0, -0.12], c: H.mid, c2: H.steel }),
    box(0.24, 0.05, 0.44, { p: [0, 0.14, -0.12], c: H.plate, c2: H.white }),
    cyl(0.13, 0.13, 0.26, 10, { p: [0, 0, -0.48], r: [PI / 2, 0, 0], c: H.dark, c2: H.mid }),
    box(0.1, 0.05, reach - 0.1, { p: [0, 0.08, 0.1 + (reach - 0.1) / 2], c: H.plate, c2: H.white }),
    box(0.1, 0.05, reach - 0.1, { p: [0, -0.08, 0.1 + (reach - 0.1) / 2], c: H.plate }),
    box(0.035, 0.035, 0.3, { p: [0.15, 0.17, 0], c: H.dark }),
    cyl(0.04, 0.04, 0.3, 8, { p: [0.15, 0.21, 0], r: [PI / 2, 0, 0], c: H.dark, c2: H.steel }),
  ];
  const rings = level + 2;
  const gunGlow: G[] = [
    tor(0.135, 0.014, { p: [0, 0, -0.42], c }, 4, 14),
    tor(0.135, 0.014, { p: [0, 0, -0.55], c }, 4, 14),
    cyl(0.03, 0.03, 0.012, 8, { p: [0.15, 0.21, 0.152], r: [PI / 2, 0, 0], c }),
  ];
  for (let i = 0; i < rings; i++) {
    const z = 0.28 + (i / Math.max(1, rings - 1)) * (reach - 0.5);
    gunHull.push(
      box(0.2, 0.045, 0.06, { p: [0, 0.125, z], c: trim }),
      box(0.2, 0.045, 0.06, { p: [0, -0.125, z], c: trim }),
      box(0.045, 0.29, 0.06, { p: [-0.09, 0, z], c: trim }),
      box(0.045, 0.29, 0.06, { p: [0.09, 0, z], c: trim }),
    );
  }
  if (level >= 2) {
    gunHull.push(box(0.5, 0.02, 0.22, { p: [0, 0, 0.16], c: H.plate }));
  }
  if (level >= 3) {
    gunHull.push(
      box(0.03, 0.1, reach - 0.4, { p: [-0.16, 0, 0.5], c: H.white }),
      box(0.03, 0.1, reach - 0.4, { p: [0.16, 0, 0.5], c: H.white }),
      box(0.12, 0.3, 0.1, { p: [0, 0, -0.66], c: H.plate }),
    );
    gunGlow.push(box(0.012, 0.03, reach - 0.5, { p: [-0.178, 0, 0.5], c }), box(0.012, 0.03, reach - 0.5, { p: [0.178, 0, 0.5], c }));
  }
  // The gap between the rails fills with light as the shot charges.
  // Paired power rails and a vented magnetic brake on the recoil rig.
  for(const side of [-1,1]) {
    gunHull.push(
      box(.075,.15,reach*.69,{p:[side*.204,0,reach*.52],c:H.dark,c2:trim}),
      box(.085,.045,reach*.7,{p:[side*.204,.09,reach*.52],c:trim,c2:H.white}),
      box(.11,.23,.175,{p:[side*.114,0,reach-.07],c:H.mid,c2:H.plate}),
    );
    for(let i=0;i<level+3;i++) gunGlow.push(
      box(.02,.08,.04,{p:[side*.246,0,reach*.28+i*.106],r:[.25,0,0],c}),
    );
    gunGlow.push(box(.055,.17,.02,{p:[side*.114,0,reach+.02],c}));
  }
  // A split muzzle brake keeps the bore clear. Cooling fins ride on the moving rails.
  for (const side of [-1, 1]) {
    gunHull.push(
      box(.095,.32,.26,{p:[side*.209,0,reach-.085],r:[0,side*.18,0],c:H.dark,c2:H.steel}),
      strut([side*.2,.12,.24],[side*.13,.24,.015],.04,.022,8,trim,H.white),
    );
    for (let j = 0; j < level+2; j++) {
      const z = .29+j*.125;
      gunHull.push(box(.115,.104,.047,{p:[side*.164,.147,z],r:[-.37,0,-side*.32],c:"#c37932",c2:"#ffe4a1"}));
    }
    for (let i = -1; i <= 1; i++) {
      gunGlow.push(box(.014,.03,.17,{p:[side*.263,i*.074,reach-.09],r:[0,side*.18,0],c}));
    }
    b.hull.push(strut([side*.38,.35,.1],[side*.21,hy-.26,.02],.075,.048,8,H.dark,trim));
  }
  gunHull.push(cyl(.068,.061,.39,10,{p:[0,.245,-.052],r:[PI/2,0,0],c:H.dark,c2:trim}),
    box(.088,.1,.18,{p:[0,.185,-.09],c:H.steel}));
  gunGlow.push(sph(.052,{p:[0,.245,.134],c},8,5));
  const gunLive: G[] = [box(0.045, 0.085, reach - 0.14, { p: [0, 0, 0.12 + (reach - 0.14) / 2], c })];
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: hy,
    head: merge(head),
    headGlow: undefined,
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [{ hull: merge(gunHull), glow: merge(gunGlow), live: merge(gunLive), side: 0 }],
    recoil: 0.24,
    kick: 0.07,
    aims: true,
    pitches: true,
    spins: [],
    charge: "fill",
  };
}

/* ------------------------------------------------------------------ tesla */

function teslaModel(level: number): Model {
  const c = TOWERS.tesla.color;
  const trim = TRIM.tesla;
  const m = MUZZLE.tesla.y + (level - 1) * MUZZLE.tesla.lift;
  const b = plinth("tesla", level);
  b.hull.push(
    cyl(0.26, 0.34, 0.2, 10, { p: [0, 0.44, 0], c: H.mid, c2: H.steel }),
    cyl(0.08, 0.15, m - 0.8, 8, { p: [0, 0.54 + (m - 0.8) / 2, 0], c: H.steel, c2: H.plate }),
    tor(0.19, 0.075, { p: [0, m - 0.09, 0], r: [PI / 2, 0, 0], c: H.plate, c2: H.white }, 8, 20),
    cyl(0.1, 0.1, 0.1, 10, { p: [0, m - 0.2, 0], c: H.steel }),
  );
  const coils = level + 3;
  for (let i = 0; i < coils; i++) {
    const k = i / (coils - 1);
    const y = 0.72 + k * (m - 1.12);
    const r = 0.29 - k * 0.12;
    b.hull.push(cyl(r - 0.03, r - 0.03, 0.035, 12, { p: [0, y - 0.045, 0], c: H.white }));
    b.glow.push(tor(r, 0.026, { p: [0, y, 0], r: [PI / 2, 0, 0], c }, 5, 20));
  }
  const pylons = 3;
  const ph = 0.5 + level * 0.14;
  for (let i = 0; i < pylons; i++) {
    const a = (i / pylons) * PI * 2 + PI / 3;
    const x = Math.sin(a) * 0.4;
    const z = Math.cos(a) * 0.4;
    b.hull.push(
      cyl(0.028, 0.05, ph, 6, { p: [x, 0.34 + ph / 2, z], c: trim }),
      cyl(0.07, 0.08, 0.06, 8, { p: [x, 0.37, z], c: H.dark }),
    );
    b.glow.push(sph(0.05, { p: [x, 0.36 + ph, z], c }, 8, 6));
    if (level >= 3) b.hull.push(tor(0.07, 0.014, { p: [x, 0.3 + ph, z], r: [PI / 2, 0, 0], c: H.white }, 4, 10));
  }
  // Ceramic isolators feed an outer cage of three field electrodes.
  for (let i=0; i<3; i++) {
    const a = i*PI*2/3;
    const x = Math.sin(a), z = Math.cos(a);
    b.hull.push(
      cyl(.044,.065,m-.68,8,{p:[x*.33,m/2,z*.33],c:H.mid,c2:trim}),
      cone(.082,.38,8,{p:[x*.33,m-.15,z*.33],c:H.steel,c2:H.white}),
    );
    for(let j=0;j<level+2;j++) {
      const y=m-.44-j*.085;
      b.hull.push(cyl(.085,.064,.035,8,{p:[x*.33,y,z*.33],c:H.plate,c2:H.white}));
    }
    b.glow.push(sph(.054,{p:[x*.33,m+.04,z*.33],c},8,6),
      box(.022,m-1.2,.022,{p:[x*.39,.58+(m-1.2)/2,z*.39],c}));
  }
  const spins: Model["spins"] = [
    {
      on: "base",
      s: {
        hull: merge([
          tor(0.36, 0.014, { r: [PI / 2, 0, 0], c: H.white }, 4, 28),
          box(0.06, 0.05, 0.06, { p: [0.36, 0, 0], c: trim }),
          box(0.06, 0.05, 0.06, { p: [-0.36, 0, 0], c: trim }),
        ]),
        glow: merge([sph(0.03, { p: [0, 0, 0.36], c }, 6, 5), sph(0.03, { p: [0, 0, -0.36], c }, 6, 5)]),
        pos: [0, m - 0.34, 0],
        axis: "y",
        speed: 1.3,
        bob: 0.04,
        tilt: 0.16,
      },
    },
  ];
  if (level >= 3) {
    spins.push({
      on: "base",
      s: {
        glow: merge([tor(0.27, 0.01, { r: [PI / 2, 0, 0], c }, 4, 24)]),
        pos: [0, m + 0.02, 0],
        axis: "y",
        speed: -2.2,
        bob: 0.03,
        tilt: 0.5,
      },
    });
  }
  // Three copper return paths feed an orbiting discharge ring.
  for (let i = 0; i < 3; i++) {
    const a = i * PI * 2 / 3;
    const x = Math.sin(a), z = Math.cos(a);
    const knee: V3 = [x*.515,m-.7,z*.515];
    b.hull.push(
      strut([x*.3,.37,z*.3], knee, .076,.043,7,H.dark,"#ed955e"),
      strut(knee,[x*.25,m-.1,z*.25],.051,.028,7,"#c56d42",H.plate),
      cyl(.098,.075,.17,8,{p:knee,c:trim,c2:H.white}),
    );
    b.glow.push(tor(.092,.016,{p:knee,r:[PI/2,0,0],c},4,12));
  }
  const orbit: G[] = [tor(.506,.027,{r:[PI/2,0,0],c:"#bc673e",c2:"#ffd1a8"},5,36)];
  const sparks: G[] = [];
  for (let i = 0; i < 4 + level; i++) {
    const a = i * PI * 2 / (4+level);
    const pos: V3 = [Math.sin(a)*.506,0,Math.cos(a)*.506];
    orbit.push(cyl(.059,.067,.12,7,{p:pos,c:trim,c2:H.white}));
    sparks.push(sph(.044,{p:[pos[0],.079,pos[2]],c},7,5));
  }
  spins.push({on:"base",s:{hull:merge(orbit),glow:merge(sparks),pos:[0,m-.085,0],axis:"y",speed:-.78,bob:.025,tilt:.28}});
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    baseLive: merge([sph(0.12, { p: [0, m, 0], c }, 12, 9)]),
    headY: m,
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [],
    recoil: 0,
    kick: 0,
    aims: false,
    pitches: false,
    spins,
    charge: "flash",
  };
}

/* ------------------------------------------------------------------- flak */

function flakModel(level: number): Model {
  const c = TOWERS.flak.color;
  const trim = TRIM.flak;
  const m = MUZZLE.flak.y + (level - 1) * MUZZLE.flak.lift;
  const rest = 0.62;
  const reach = MUZZLE.flak.fwd / Math.cos(rest);
  const hy = m - Math.sin(rest) * reach;
  const b = plinth("flak", level);
  b.hull.push(
    cyl(0.3, 0.36, 0.14, 12, { p: [0, 0.41, 0], c: H.mid, c2: H.steel }),
    cyl(0.2, 0.26, hy - 0.62, 10, { p: [0, 0.48 + (hy - 0.62) / 2, 0], c: H.steel, c2: H.plate }),
  );
  b.glow.push(tor(0.335, 0.011, { p: [0, 0.485, 0], r: [PI / 2, 0, 0], c }, 4, 24));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    b.hull.push(box(0.07, 0.07, 0.3, { p: [Math.sin(a) * 0.45, 0.33, Math.cos(a) * 0.45], r: [0.35, a, 0], c: H.steel }));
  }
  const s = MUZZLE.flak.side;
  const head: G[] = [
    box(0.56, 0.09, 0.34, { p: [0, -0.16, -0.02], c: H.steel, c2: H.plate }),
    box(0.06, 0.28, 0.24, { p: [-0.09, -0.02, 0], c: H.mid }),
    box(0.06, 0.28, 0.24, { p: [0.09, -0.02, 0], c: H.mid }),
    cyl(0.13, 0.13, 0.2, 10, { p: [-0.38, -0.08, -0.08], r: [0, 0, PI / 2], c: H.mid, c2: H.plate }),
    cyl(0.13, 0.13, 0.2, 10, { p: [0.38, -0.08, -0.08], r: [0, 0, PI / 2], c: H.mid, c2: H.plate }),
    cyl(0.135, 0.135, 0.05, 10, { p: [-0.38, -0.08, -0.08], r: [0, 0, PI / 2], c: trim }),
    cyl(0.135, 0.135, 0.05, 10, { p: [0.38, -0.08, -0.08], r: [0, 0, PI / 2], c: trim }),
    box(0.2, 0.16, 0.14, { p: [0, -0.04, -0.24], c: H.dark }),
    cyl(0.018, 0.018, 0.22, 5, { p: [0, 0.12, -0.26], c: H.steel }),
  ];
  const headGlow: G[] = [
    box(0.012, 0.1, 0.1, { p: [-0.482, -0.08, -0.08], c }),
    box(0.012, 0.1, 0.1, { p: [0.482, -0.08, -0.08], c }),
    box(0.12, 0.024, 0.02, { p: [0, -0.02, -0.315], c }),
  ];
  // Pivot-mounted rocket pods and feed belts.
  for(const side of [-1,1]){
    const x=side*.456;
    head.push(box(.24,.29,.36,{p:[x,.095,-.065],r:[-.17,0,0],c:H.dark,c2:trim}),
      box(.265,.045,.4,{p:[x,.25,-.094],r:[-.17,0,0],c:H.white}));
    for(let i=0;i<4;i++){
      const dx=x+(i%2-.5)*.104, dy=.07+Math.floor(i/2)*.116;
      head.push(cyl(.046,.048,.094,10,{p:[dx,dy,.12],r:[PI/2-.17,0,0],c:H.dark}));
      headGlow.push(tor(.036,.009,{p:[dx,dy+.008,.17],r:[-.17,0,0],c},5,14));
    }
    for(let i=0;i<level+3;i++)head.push(cyl(.026,.028,.157,7,{p:[x+side*.13,.105,.072-i*.054],c:"#b77936",c2:"#ffda80"}));
  }
  const gun = (sx: number): Gun => {
    const hull: G[] = [box(0.15, 0.16, 0.28, { p: [sx, 0, 0.06], c: H.dark, c2: H.mid })];
    const live: G[] = [];
    for (const dy of [-0.052, 0.052]) {
      hull.push(
        cyl(0.03, 0.036, reach - 0.04, 8, { p: [sx, dy, (reach - 0.04) / 2 + 0.02], r: [PI / 2, 0, 0], c: H.steel, c2: H.dark }),
        cyl(0.046, 0.046, 0.07, 8, { p: [sx, dy, reach - 0.04], r: [PI / 2, 0, 0], c: H.plate }),
      );
      live.push(tor(0.036, 0.01, { p: [sx, dy, reach], c }, 4, 10));
    }
    if (level >= 2) hull.push(box(0.02, 0.2, 0.2, { p: [sx + Math.sign(sx) * 0.085, 0, 0.12], c: trim }));
    if (level >= 3) {
      hull.push(cyl(0.024, 0.028, reach - 0.1, 6, { p: [sx + Math.sign(sx) * 0.1, 0, (reach - 0.1) / 2 + 0.04], r: [PI / 2, 0, 0], c: H.white }));
      live.push(tor(0.03, 0.008, { p: [sx + Math.sign(sx) * 0.1, 0, reach - 0.06], c }, 4, 8));
    }
    return { hull: merge(hull), live: merge(live), side: sx < 0 ? -1 : 1 };
  };
  // A search dish that never stops turning.
  const spins: Model["spins"] = [
    {
      on: "head",
      s: {
        hull: merge([
          box(0.34 + level * 0.05, 0.11, 0.025, { c: H.white }),
          box(0.04, 0.04, 0.1, { p: [0, 0, 0.05], c: H.steel }),
        ]),
        glow: merge([sph(0.028, { p: [0, 0, 0.11], c }, 6, 5), box(0.26 + level * 0.05, 0.016, 0.006, { p: [0, 0, 0.018], c })]),
        pos: [0, 0.27, -0.26],
        axis: "y",
        speed: 2.6,
      },
    },
  ];
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: hy,
    head: merge(head),
    headGlow: merge(headGlow),
    gunPivot: [0, 0, 0],
    gunRest: rest,
    guns: [gun(-s), gun(s)],
    recoil: 0.14,
    kick: 0.04,
    aims: true,
    pitches: true,
    pitchGain: 0.6,
    spins,
    charge: "flash",
  };
}

/* ------------------------------------------------------------------- bore */

function boreModel(level: number): Model {
  const c = TOWERS.bore.color;
  const trim = TRIM.bore;
  const hy = MUZZLE.bore.y + (level - 1) * MUZZLE.bore.lift;
  const reach = MUZZLE.bore.fwd;
  const b = plinth("bore", level);
  b.hull.push(
    cyl(0.34, 0.42, hy - 0.58, 8, { p: [0, 0.34 + (hy - 0.58) / 2, 0], r: [0, PI / 8, 0], c: H.dark, c2: H.steel }),
    cyl(0.36, 0.36, 0.08, 16, { p: [0, hy - 0.22, 0], c: H.steel, c2: H.plate }),
  );
  b.glow.push(tor(0.365, 0.012, { p: [0, hy - 0.265, 0], r: [PI / 2, 0, 0], c }, 4, 24));
  const head: G[] = [
    box(0.62, 0.1, 0.4, { p: [0, -0.15, -0.04], c: H.steel, c2: H.plate }),
    box(0.1, 0.3, 0.36, { p: [-0.27, -0.01, -0.04], c: trim }),
    box(0.1, 0.3, 0.36, { p: [0.27, -0.01, -0.04], c: trim }),
    cyl(0.08, 0.08, 0.05, 10, { p: [-0.34, 0, 0], r: [0, 0, PI / 2], c: H.white }),
    cyl(0.08, 0.08, 0.05, 10, { p: [0.34, 0, 0], r: [0, 0, PI / 2], c: H.white }),
  ];
  const gunHull: G[] = [
    box(0.38, 0.3, 0.36, { p: [0, 0, -0.2], c: H.dark, c2: H.mid }),
    box(0.3, 0.07, 0.3, { p: [0, 0.17, -0.2], c: H.plate, c2: H.white }),
    cyl(0.17, 0.2, 0.34, 10, { p: [0, 0, 0.14], r: [PI / 2, 0, 0], c: H.mid, c2: H.steel }),
    cyl(0.13, 0.15, reach - 0.4, 10, { p: [0, 0, 0.3 + (reach - 0.4) / 2], r: [PI / 2, 0, 0], c: H.steel, c2: H.plate }),
    cyl(0.19, 0.19, 0.12, 8, { p: [0, 0, reach - 0.08], r: [PI / 2, 0, 0], c: H.dark, c2: H.mid }),
    cyl(0.04, 0.04, 0.5, 6, { p: [-0.2, -0.09, 0.14], r: [PI / 2, 0, 0], c: H.plate }),
    cyl(0.04, 0.04, 0.5, 6, { p: [0.2, -0.09, 0.14], r: [PI / 2, 0, 0], c: H.plate }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    gunHull.push(cone(0.035, 0.13, 4, { p: [Math.cos(a) * 0.15, Math.sin(a) * 0.15, reach + 0.03], r: [PI / 2, 0, 0], c: trim, c2: "#e8b890" }));
  }
  const gunGlow: G[] = [tor(0.165, 0.016, { p: [0, 0, 0.32], c }, 4, 16)];
  if (level >= 2) gunGlow.push(tor(0.15, 0.014, { p: [0, 0, 0.46], c }, 4, 16));
  if (level >= 2) gunHull.push(box(0.46, 0.04, 0.2, { p: [0, 0.12, 0.04], c: H.plate }));
  if (level >= 3) {
    gunHull.push(
      cyl(0.065, 0.075, 0.5, 8, { p: [-0.25, 0.08, 0.18], r: [PI / 2, 0, 0], c: H.mid, c2: H.steel }),
      cyl(0.065, 0.075, 0.5, 8, { p: [0.25, 0.08, 0.18], r: [PI / 2, 0, 0], c: H.mid, c2: H.steel }),
    );
    gunGlow.push(tor(0.072, 0.012, { p: [-0.25, 0.08, 0.44], c }, 4, 10), tor(0.072, 0.012, { p: [0.25, 0.08, 0.44], c }, 4, 10));
  }
  // A segmented heat sink moves with the recoiling barrel.
  for(let i=0;i<level+3;i++){
    const z=.155+i*.091;
    gunHull.push(tor(.201-i*.006,.027,{p:[0,0,z],c:i%2?trim:H.plate},6,20));
    gunGlow.push(tor(.187-i*.006,.008,{p:[0,0,z+.039],c},4,20));
  }
  for(const side of [-1,1]){
    head.push(box(.175,.42,.493,{p:[side*.374,.043,-.04],r:[-.24,0,-side*.16],c:H.mid,c2:trim}));
    for(let i=0;i<5;i++)head.push(box(.19,.029,.31,{p:[side*.389,-.068+i*.059,-.018-i*.014],c:i===4?H.white:H.dark}));
    gunHull.push(cyl(.044,.047,.5,10,{p:[side*.228,-.072,.392],r:[PI/2,0,0],c:H.steel,c2:"#f69a50"}));
  }
  const gunLive: G[] = [cyl(0.085, 0.085, 0.02, 12, { p: [0, 0, reach - 0.01], r: [PI / 2, 0, 0], c })];
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: hy,
    head: merge(head),
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [{ hull: merge(gunHull), glow: merge(gunGlow), live: merge(gunLive), side: 0 }],
    recoil: 0.26,
    kick: 0.09,
    aims: true,
    pitches: true,
    spins: [],
    charge: "fill",
  };
}

/* ------------------------------------------------------------------- lash */

function lashModel(level: number): Model {
  const c = TOWERS.lash.color;
  const trim = TRIM.lash;
  const hy = MUZZLE.lash.y + (level - 1) * MUZZLE.lash.lift;
  const fwd = MUZZLE.lash.fwd;
  const b = plinth("lash", level);
  b.hull.push(
    lathe(
      [
        [0.3, 0.34],
        [0.17, 0.56],
        [0.09, hy - 0.42],
        [0.14, hy - 0.3],
        [0.1, hy - 0.22],
      ],
      9,
      { c: H.mid, c2: H.plate },
    ),
  );
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    b.hull.push(strut([x * 0.42, 0.32, z * 0.42], [x * 0.12, 0.82, z * 0.12], 0.04, 0.03, 5, trim));
    b.glow.push(sph(0.035, { p: [x * 0.42, 0.36, z * 0.42], c }, 6, 5));
  }
  const head: G[] = [
    cyl(0.14, 0.16, 0.12, 10, { p: [0, -0.18, 0], c: H.steel, c2: H.plate }),
    box(0.14, 0.14, 0.22, { p: [0, -0.04, -0.12], c: H.mid, c2: H.steel }),
  ];
  // Hooked tines that cradle the charge the lash is thrown from.
  const gunHull: G[] = [];
  const tines = level >= 3 ? 4 : 3;
  for (let i = 0; i < tines; i++) {
    const a = (i / tines) * PI * 2 + PI / 2;
    const x = Math.cos(a);
    const y = Math.sin(a);
    gunHull.push(
      strut([x * 0.07, y * 0.07, -0.04], [x * 0.22, y * 0.22, fwd * 0.55], 0.042, 0.03, 5, H.steel),
      strut([x * 0.22, y * 0.22, fwd * 0.55], [x * 0.09, y * 0.09, fwd + 0.08], 0.03, 0.006, 5, H.white),
      sph(0.038, { p: [x * 0.22, y * 0.22, fwd * 0.55], c: trim }, 6, 5),
    );
  }
  const gunGlow: G[] = [tor(0.1, 0.01, { p: [0, 0, 0.04], c }, 4, 16)];
  if (level >= 2) gunGlow.push(tor(0.17, 0.008, { p: [0, 0, fwd * 0.45], c }, 4, 22));
  // Swept induction blades follow both yaw and gun elevation.
  for(const side of [-1,1]){
    for(let i=0;i<level+1;i++){
      const x=side*(.204+i*.071);
      gunHull.push(oct(.25,{p:[x,.016,-.018-i*.042],s:[.27,1.45-i*.16,.58],r:[-.4,0,-side*.46],c:H.mid,c2:i%2?trim:H.white}));
      gunGlow.push(strut([x,.02,.083-i*.042],[x+side*.118,.267-i*.032,.039-i*.042],.014,.006,6,c));
    }
    b.hull.push(strut([side*.41,.34,0],[side*.18,hy-.24,0],.071,.031,8,H.steel));
  }
  gunGlow.push(tor(.282,.014,{p:[0,0,.14],c},6,36));
  const spins: Model["spins"] = [
    {
      on: "base",
      s: {
        hull: merge([tor(0.2, 0.014, { r: [PI / 2, 0, 0], c: H.white }, 4, 20)]),
        glow: merge([sph(0.032, { p: [0.2, 0, 0], c }, 6, 5), sph(0.032, { p: [-0.2, 0, 0], c }, 6, 5)]),
        pos: [0, hy - 0.52, 0],
        axis: "y",
        speed: 2.4,
        bob: 0.07,
        tilt: 0.25,
      },
    },
  ];
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: hy,
    head: merge(head),
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [{ hull: merge(gunHull), glow: merge(gunGlow), live: merge([sph(0.085, { p: [0, 0, fwd * 0.72], c }, 8, 6)]), side: 0 }],
    recoil: 0.07,
    kick: 0,
    aims: true,
    pitches: true,
    spins,
    charge: "flash",
  };
}

/* ------------------------------------------------------------------ pylon */

function pylonModel(level: number): Model {
  const c = TOWERS.pylon.color;
  const trim = TRIM.pylon;
  const m = MUZZLE.pylon.y;
  const b = plinth("pylon", level);
  b.hull.push(
    cyl(0.24, 0.32, 0.16, 4, { p: [0, 0.42, 0], r: [0, PI / 4, 0], c: H.mid, c2: H.steel }),
    cyl(0.1, 0.2, m - 0.78, 4, { p: [0, 0.5 + (m - 0.78) / 2, 0], r: [0, PI / 4, 0], c: H.steel, c2: H.white }),
    cyl(0.16, 0.1, 0.08, 4, { p: [0, m - 0.26, 0], r: [0, PI / 4, 0], c: trim }),
  );
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    b.glow.push(box(0.024, m - 1.0, 0.012, { p: [x * 0.108, 0.55 + (m - 1.0) / 2, z * 0.108], r: [-z * 0.085, 0, x * 0.085], c }));
    // Ground emitters that throw the field.
    const e = a + PI / 4;
    b.hull.push(
      box(0.1, 0.16 + level * 0.05, 0.1, { p: [Math.sin(e) * 0.42, 0.4 + level * 0.025, Math.cos(e) * 0.42], r: [0, e, 0], c: trim }),
    );
    b.glow.push(sph(0.042, { p: [Math.sin(e) * 0.42, 0.53 + level * 0.05, Math.cos(e) * 0.42], c }, 6, 5));
  }
  // Four insulated field guides and a segmented ring above the base.
  for(let i=0;i<4;i++){
    const a=PI*i/2, x=Math.sin(a), z=Math.cos(a);
    const tip=.91+level*.14;
    b.hull.push(strut([x*.285,.385,z*.285],[x*.405,tip,z*.405],.11,.065,6,trim),
      oct(.117,{p:[x*.405,tip,z*.405],s:[.8,1.65,.8],c:H.steel,c2:H.white}));
    b.glow.push(strut([x*.369,.46,z*.369],[x*.456,tip,z*.456],.02,.012,6,c));
    for(let j=0;j<4;j++)b.hull.push(cyl(.1,.107,.038,8,{p:[x*(.313+j*.02),.61+j*.106,z*(.313+j*.02)],c:H.dark}));
  }
  b.glow.push(tor(.403,.016,{p:[0,.72,0],r:[PI/2,0,0],c},6,40));
  const spins: Model["spins"] = [
    {
      on: "base",
      s: {
        hull: merge([tor(0.3, 0.018, { r: [PI / 2, 0, 0], c: H.white }, 4, 30)]),
        glow: merge([
          sph(0.036, { p: [0.3, 0, 0], c }, 6, 5),
          sph(0.036, { p: [-0.3, 0, 0], c }, 6, 5),
          sph(0.036, { p: [0, 0, 0.3], c }, 6, 5),
          sph(0.036, { p: [0, 0, -0.3], c }, 6, 5),
        ]),
        pos: [0, m, 0],
        axis: "y",
        speed: 1.1,
        bob: 0.03,
        tilt: 0.22,
      },
    },
  ];
  if (level >= 2) {
    spins.push({ on: "base", s: { glow: merge([tor(0.22, 0.009, { r: [PI / 2, 0, 0], c }, 4, 26)]), pos: [0, m, 0], axis: "z", speed: 1.7 } });
  }
  if (level >= 3) {
    const shards: G[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2;
      shards.push(oct(0.06, { p: [Math.sin(a) * 0.44, 0, Math.cos(a) * 0.44], s: [0.6, 1.8, 0.6], c }));
    }
    spins.push({ on: "base", s: { glow: merge(shards), pos: [0, m - 0.5, 0], axis: "y", speed: -0.9, bob: 0.08 } });
  }
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    baseLive: merge([oct(0.16, { p: [0, m, 0], s: [0.8, 1.35, 0.8], c })]),
    headY: m,
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [],
    recoil: 0,
    kick: 0,
    aims: false,
    pitches: false,
    spins,
    charge: "fill",
  };
}

/* ------------------------------------------------------------------- mark */

function markModel(level: number): Model {
  const c = TOWERS.mark.color;
  const trim = TRIM.mark;
  const hy = MUZZLE.mark.y + (level - 1) * MUZZLE.mark.lift;
  const fwd = MUZZLE.mark.fwd;
  const b = plinth("mark", level);
  b.hull.push(
    cyl(0.14, 0.24, 0.18, 8, { p: [0, 0.43, 0], c: H.mid, c2: H.steel }),
    cyl(0.055, 0.075, hy - 0.66, 8, { p: [0, 0.5 + (hy - 0.66) / 2, 0], c: H.steel, c2: H.plate }),
    cyl(0.12, 0.12, 0.05, 12, { p: [0, hy - 0.19, 0], c: H.dark }),
  );
  b.glow.push(tor(0.085, 0.009, { p: [0, hy - 0.38, 0], r: [PI / 2, 0, 0], c }, 4, 16));
  const head: G[] = [
    sph(0.19, { p: [0, 0.02, -0.04], s: [1, 0.9, 1.1], c: H.plate, c2: H.white }, 12, 9),
    cyl(0.125, 0.14, 0.14, 14, { p: [0, 0.03, 0.17], r: [PI / 2, 0, 0], c: H.dark, c2: H.mid }),
    box(0.05, 0.22, 0.2, { p: [-0.2, 0, -0.04], c: trim }),
    box(0.05, 0.22, 0.2, { p: [0.2, 0, -0.04], c: trim }),
    cyl(0.01, 0.01, 0.26, 4, { p: [-0.09, 0.28, -0.1], r: [0, 0, 0.25], c: H.steel }),
  ];
  const headGlow: G[] = [
    cyl(0.085, 0.085, 0.015, 16, { p: [0, 0.03, 0.245], r: [PI / 2, 0, 0], c }),
    tor(0.13, 0.012, { p: [0, 0.03, 0.24], c }, 4, 20),
    sph(0.022, { p: [-0.123, 0.41, -0.1], c }, 6, 5),
  ];
  // Paired rangefinders and swept sensor vanes.
  for(const side of [-1,1]){
    const x=side*.324;
    head.push(box(.194,.26,.221,{p:[x,.055,-.013],r:[0,0,-side*.15],c:H.mid,c2:trim}),
      cyl(.085,.093,.136,14,{p:[x,.07,.136],r:[PI/2,0,0],c:H.dark,c2:H.plate}));
    headGlow.push(tor(.069,.01,{p:[x,.07,.208],c}),sph(.046,{p:[x,.07,.209],c}));
    for(let i=0;i<level+1;i++){
      head.push(box(.054,.391-i*.042,.133,{p:[x+side*(.02+i*.071),.25-i*.07,-.12],r:[-.285,0,-side*.49],c:H.steel,c2:H.white}));
      headGlow.push(box(.03,.026,.11,{p:[x+side*(.112+i*.062),.413-i*.086,-.166],c}));
    }
    b.hull.push(strut([side*.32,.36,0],[side*.076,hy-.238,0],.044,.025,7,trim));
  }
  const gunHull: G[] = [
    cyl(0.032, 0.042, fwd - 0.08, 8, { p: [0, -0.14, (fwd - 0.08) / 2 + 0.04], r: [PI / 2, 0, 0], c: H.steel, c2: H.dark }),
    box(0.11, 0.09, 0.22, { p: [0, -0.14, 0.02], c: H.mid, c2: H.steel }),
  ];
  const gunLive: G[] = [tor(0.04, 0.011, { p: [0, -0.14, fwd], c }, 4, 10)];
  const spins: Model["spins"] = [
    {
      on: "head",
      s: {
        hull: merge([tor(0.25, 0.01, { c: H.white }, 4, 28)]),
        glow: merge([
          box(0.075, 0.016, 0.012, { p: [0.25, 0, 0], c }),
          box(0.075, 0.016, 0.012, { p: [-0.25, 0, 0], c }),
          box(0.016, 0.075, 0.012, { p: [0, 0.25, 0], c }),
          box(0.016, 0.075, 0.012, { p: [0, -0.25, 0], c }),
        ]),
        pos: [0, 0.03, 0.2],
        axis: "z",
        speed: 1.2,
      },
    },
  ];
  if (level >= 2) {
    head.push(box(0.09, 0.09, 0.2, { p: [0, 0.22, 0.02], c: H.dark }));
    headGlow.push(sph(0.034, { p: [0, 0.22, 0.13], c }, 8, 6));
  }
  if (level >= 3) {
    head.push(box(0.36, 0.02, 0.14, { p: [0, -0.05, -0.2], c: H.white }));
    spins.push({
      on: "head",
      s: { glow: merge([tor(0.33, 0.006, { c }, 3, 3)]), pos: [0, 0.03, 0.2], axis: "z", speed: -0.8 },
    });
  }
  return {
    base: merge(b.hull),
    baseGlow: merge(b.glow),
    headY: hy,
    head: merge(head),
    headGlow: merge(headGlow),
    gunPivot: [0, 0, 0],
    gunRest: 0,
    guns: [{ hull: merge(gunHull), live: merge(gunLive), side: 0 }],
    recoil: 0.1,
    kick: 0.02,
    aims: true,
    pitches: true,
    spins,
    charge: "flash",
  };
}

const BUILD: Record<TowerId, (level: number) => Model> = {
  pulse: pulseModel,
  arc: arcModel,
  frost: frostModel,
  rail: railModel,
  tesla: teslaModel,
  flak: flakModel,
  bore: boreModel,
  lash: lashModel,
  pylon: pylonModel,
  mark: markModel,
};
const cache = new Map<string, Model>();
function modelOf(type: TowerId, level: number) {
  const lv = Math.max(1, Math.min(3, level));
  const key = `${type}${lv}`;
  let m = cache.get(key);
  if (!m) {
    m = BUILD[type](lv);
    cache.set(key, m);
  }
  return m;
}

/* -------------------------------------------------------------------- rig */

const easeOutBack = (k: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};

function SpinPart({ s, hull, glow, register }: { s: Spin; hull: typeof MAT.armor | typeof MAT.ghost; glow: MeshBasicMaterial; register?: (g: Group | null) => void }) {
  return (
    <group position={s.pos} rotation={[s.tilt ?? 0, 0, 0]}>
      <group ref={register}>
        {s.hull ? <mesh geometry={s.hull} material={hull} castShadow={hull !== MAT.ghost} /> : null}
        {s.glow ? <mesh geometry={s.glow} material={glow} /> : null}
      </group>
    </group>
  );
}

/** The assembled battery. `ghost` draws the placement preview. */
function Rig({
  model,
  live,
  ghost = false,
  refs,
}: {
  model: Model;
  live: MeshBasicMaterial;
  ghost?: boolean;
  refs?: { head: (g: Group | null) => void; gun: (i: number, g: Group | null) => void; pitch: (g: Group | null) => void; spin: (i: number, g: Group | null) => void };
}) {
  const hull = ghost ? MAT.ghost : MAT.armor;
  const glow = ghost ? MAT.ghostGlow : MAT.glow;
  const liveMat = ghost ? MAT.ghostGlow : live;
  const shadow = !ghost;
  const spin = (on: "base" | "head" | "gun") =>
    model.spins.map((sp, i) => (sp.on === on ? <SpinPart key={i} s={sp.s} hull={hull} glow={glow} register={(g) => refs?.spin(i, g)} /> : null));
  return (
    <>
      <mesh geometry={model.base} material={hull} castShadow={shadow} receiveShadow={shadow} />
      <mesh geometry={model.baseGlow} material={glow} />
      {model.baseLive ? <mesh geometry={model.baseLive} material={liveMat} /> : null}
      {spin("base")}
      <group position={[0, model.headY, 0]} ref={refs?.head}>
        {model.head ? <mesh geometry={model.head} material={hull} castShadow={shadow} /> : null}
        {model.headGlow ? <mesh geometry={model.headGlow} material={glow} /> : null}
        {spin("head")}
        <group position={model.gunPivot} rotation={[-model.gunRest, 0, 0]} ref={refs?.pitch}>
          {model.guns.map((g, i) => (
            <group key={i} ref={(el) => refs?.gun(i, el)}>
              <mesh geometry={g.hull} material={hull} castShadow={shadow} />
              {g.glow ? <mesh geometry={g.glow} material={glow} /> : null}
              {g.live ? <mesh geometry={g.live} material={liveMat} /> : null}
            </group>
          ))}
          {spin("gun")}
        </group>
      </group>
    </>
  );
}

const TowerUnit = memo(function TowerUnit({ t }: { t: Tower }) {
  const [level, setLevel] = useState(t.level);
  const model = useMemo(() => modelOf(t.type, level), [t.type, level]);
  const live = useMemo(() => new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), []);
  useEffect(() => () => live.dispose(), [live]);
  const root = useRef<Group>(null);
  const curse = useRef<Group>(null);
  const head = useRef<Group | null>(null);
  const pitch = useRef<Group | null>(null);
  const guns = useRef<(Group | null)[]>([]);
  const spins = useRef<(Group | null)[]>([]);
  const pose = useRef({ yaw: t.yaw, pitch: 0, spin: 0, idle: t.id * 1.7 });
  const refs = useMemo(
    () => ({
      head: (g: Group | null) => {
        head.current = g;
      },
      pitch: (g: Group | null) => {
        pitch.current = g;
      },
      gun: (i: number, g: Group | null) => {
        guns.current[i] = g;
      },
      spin: (i: number, g: Group | null) => {
        spins.current[i] = g;
      },
    }),
    [],
  );

  useFrame((_, rawDt) => {
    if (t.level !== level) setLevel(t.level);
    const dt = Math.min(rawDt, 0.05);
    const now = engine.visualTime;
    const p = pose.current;
    const g = root.current;
    if (!g) return;
    const boost = engine.time < engine.overclockUntil ? 1 : 0;

    // Rise out of the pad when built; a quick swell on each upgrade.
    const born = Math.min(1, (now - t.builtT) / 0.5);
    const up = Math.min(1, (now - t.upgradeT) / 0.45);
    const grow = born < 1 ? Math.max(0.001, easeOutBack(born)) : 1;
    const swell = up < 1 ? 1 + Math.sin(up * PI) * 0.16 * (1 - up) : 1;
    const wide = TOWER_SCALE * grow;
    g.scale.set(wide * swell, wide * (2 - swell), wide * swell);

    const since = now - t.fireT;
    const period = Math.max(0.05, t.period);

    if (model.aims && head.current) {
      let want = t.yaw;
      if (!t.aiming) {
        // Nothing in reach: sweep the last bearing.
        p.idle += dt * 0.55;
        want = t.yaw + Math.sin(p.idle) * 0.45;
      }
      p.yaw = lerpAngle(p.yaw, want, 1 - Math.exp(-dt * (t.aiming ? 16 : 3)));
      head.current.rotation.y = p.yaw;
    }
    // Sharp throw back, slower return to battery.
    const back = since < 0.05 ? since / 0.05 : Math.exp(-(since - 0.05) * (model.recoil > 0.2 ? 5 : 11));
    const rec = since >= 0 && since < 1.5 ? back : 0;
    if (pitch.current) {
      const aim = model.pitches && t.aiming ? Math.max(-0.5, Math.min(0.75, t.pitch)) * (model.pitchGain ?? 1) : 0;
      p.pitch += (aim - p.pitch) * (1 - Math.exp(-dt * 12));
      pitch.current.rotation.x = -(model.gunRest + p.pitch + rec * model.kick);
    }
    const twin = model.guns.length === 2;
    const lastSide = (t.barrel - 1) % 2 === 0 ? -1 : 1;
    for (let i = 0; i < model.guns.length; i++) {
      const gg = guns.current[i];
      if (!gg) continue;
      const mine = !twin || t.level >= 3 || model.guns[i].side === lastSide;
      gg.position.z = mine ? -rec * model.recoil : 0;
    }
    const sapped = engine.time < t.sapUntil;
    p.spin += dt * (1 + (t.aiming ? 1.6 : 0) + boost * 1.5) * (sapped ? 0.2 : 1);
    if (curse.current) {
      curse.current.visible = sapped;
      if (sapped) curse.current.rotation.y = now * 1.8;
    }
    for (let i = 0; i < model.spins.length; i++) {
      const sg = spins.current[i];
      if (!sg) continue;
      const s = model.spins[i].s;
      sg.rotation[s.axis] = p.spin * s.speed;
      if (s.bob) sg.position.y = Math.sin(p.spin * 1.3 + i) * s.bob;
    }

    // Live glow: a flash on the shot, or a charge that builds towards the next.
    const flash = since >= 0 ? Math.exp(-since * 9) : 0;
    let k: number;
    if (model.charge === "fill") {
      const charge = t.aiming || t.cooldown > 0 ? 1 - Math.min(1, t.cooldown / period) : 1;
      k = 0.25 + charge * charge * 1.9 + flash * 2.6;
    } else {
      k = 1.0 + flash * 3.2 + (t.aiming ? 0.35 : 0);
    }
    k *= (1 + boost * 0.6 + (up < 1 ? (1 - up) * 2 : 0)) * (sapped ? 0.3 : 1);
    live.color.setScalar(k);
  });

  return (
    <group ref={root} position={[t.x, 0, t.z]}>
      <Rig model={model} live={live} refs={refs} />
      {/* A battery that has been sapped or jammed wears the curse. */}
      <group ref={curse} position={[0, 0.34, 0]} visible={false}>
        <mesh geometry={CURSE} material={MAT.glow} />
      </group>
    </group>
  );
});

/** Translucent preview of a battery on the pad under the pointer. */
export function TowerGhost({ type }: { type: TowerId }) {
  const model = modelOf(type, 1);
  return (
    <group scale={TOWER_SCALE}>
      <Rig model={model} live={MAT.ghostGlow} ghost />
    </group>
  );
}

/** A finished battery standing still, for the model studio. */
export function TowerDisplay({ type, level }: { type: TowerId; level: number }) {
  const model = modelOf(type, level);
  const spins = useRef<(Group | null)[]>([]);
  const refs = useMemo(
    () => ({
      head: () => {},
      pitch: () => {},
      gun: () => {},
      spin: (i: number, g: Group | null) => {
        spins.current[i] = g;
      },
    }),
    [],
  );
  useFrame((state) => {
    for (let i = 0; i < model.spins.length; i++) {
      const g = spins.current[i];
      if (g) g.rotation[model.spins[i].s.axis] = state.clock.elapsedTime * model.spins[i].s.speed;
    }
  });
  return <Rig key={`${type}${level}`} model={model} live={MAT.glow} refs={refs} />;
}

const CURSE = (() => {
  const c = "#c084fc";
  const parts = [tor(0.62, 0.018, { r: [PI / 2, 0, 0], c }, 4, 40)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    parts.push(cone(0.05, 0.34, 4, { p: [Math.sin(a) * 0.62, 0.2, Math.cos(a) * 0.62], c }));
  }
  return merge(parts);
})();

export function TowersLayer() {
  // Placement and sale change the count; that is all this list depends on.
  useGameStore((s) => s.hud.towers);
  return (
    <group>
      {engine.towers.map((t) => (
        <TowerUnit key={t.id} t={t} />
      ))}
      <SelectedRing />
      <SynergyLinks />
    </group>
  );
}

function SelectedRing() {
  const id = useGameStore((s) => s.hud.selectedId);
  useGameStore(s => s.hud.orders);
  useGameStore(s => s.hud.charterGen);
  // Upgrades spend credits, which is the cue to re-read the reach.
  useGameStore((s) => s.hud.gold);
  const t = id == null ? undefined : engine.towers.find((x) => x.id === id);
  if (!t) return null;
  const def = TOWERS[t.type];
  return (
    <group position={[t.x, 0, t.z]}>
      <RangeRing radius={towerStats(def, t.level).range * engine.reachScale(t)} color={def.color} />
    </group>
  );
}

/* ------------------------------------------------------------------ links */

const linkVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const linkFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform vec2 span;
varying vec2 vUv;
void main() {
  float x = abs(vUv.x - 0.5) * 2.0;
  float core = smoothstep(0.22, 0.0, x);
  float halo = smoothstep(1.0, 0.0, x);
  float along = vUv.y * span.x;
  float pulse = pow(0.5 + 0.5 * sin(along * 5.0 - time * 5.0), 6.0);
  float ends = smoothstep(0.0, 0.5, along) * smoothstep(span.x, span.x - 0.5, along);
  float a = (core * (0.55 + pulse * 1.2) + halo * halo * 0.16) * ends;
  gl_FragColor = vec4(color * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function Link({ ax, az, bx, bz, color, gain, width, height }: { ax: number; az: number; bx: number; bz: number; color: string; gain: number; width: number; height: number }) {
  const len = Math.hypot(bx - ax, bz - az) || 0.001;
  const mat = useShader(() => ({
    uniforms: { color: { value: new Color(color) }, time: { value: 0 }, span: { value: new Vector2(len, 0) } },
    vertexShader: linkVert,
    fragmentShader: linkFrag,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  }));
  useFrame(() => {
    mat.uniforms.time.value = engine.visualTime;
    mat.uniforms.span.value.x = len;
    mat.uniforms.color.value.set(color).multiplyScalar(gain);
  });
  return (
    <mesh position={[(ax + bx) / 2, height, (az + bz) / 2]} rotation={[-PI / 2, 0, -Math.atan2(bx - ax, bz - az)]} material={mat} renderOrder={6}>
      <planeGeometry args={[width, len]} />
    </mesh>
  );
}

/**
 * Tethers between neighbouring batteries: bright and in their own colour for a
 * matched pair (damage and cycle), pale for a mixed pair (reach).
 */
function SynergyLinks() {
  const selected = useGameStore((s) => s.hud.selectedId);
  const links: { key: string; ax: number; az: number; bx: number; bz: number; color: string; own: boolean; same: boolean; hot: boolean }[] = [];
  const r2 = SYN_RANGE * SYN_RANGE;
  for (let i = 0; i < engine.towers.length; i++) {
    for (let j = i + 1; j < engine.towers.length; j++) {
      const a = engine.towers[i];
      const b = engine.towers[j];
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      if (dx * dx + dz * dz > r2) continue;
      const same = a.type === b.type;
      links.push({
        key: `${a.id}-${b.id}`,
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        color: same ? TOWERS[a.type].color : "#e7eef2",
        own: selected === a.id || selected === b.id,
        same,
        hot: same && (engine.linkCount(a) >= 2 || engine.linkCount(b) >= 2),
      });
    }
  }
  const focus = links.some((l) => l.own);
  return (
    <>
      {links.map((l) => (
        <Link
          key={l.key}
          ax={l.ax}
          az={l.az}
          bx={l.bx}
          bz={l.bz}
          color={l.color}
          gain={(l.same ? (l.hot ? 1.9 : 1.4) : 0.45) * (focus ? (l.own ? 1.35 : 0.4) : 1)}
          width={l.same ? 0.34 : 0.22}
          height={l.same ? 0.2 : 0.17}
        />
      ))}
    </>
  );
}
