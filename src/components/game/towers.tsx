import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Color, MeshBasicMaterial, Vector2, type BufferGeometry, type Group } from "three";
import { engine } from "@/game/engine";
import { MUZZLE, SYN_RANGE, TOWERS, towerStats } from "@/game/config";
import { useGameStore } from "@/game/store";
import type { Tower, TowerId } from "@/game/types";
import { MAT, box, cap, cone, cyl, lathe, lerpAngle, merge, oct, sph, tor, type V3 } from "./kit";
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
  if (level >= 2) gunHull.push(tor(rT + 0.012, 0.022, { p: [0, 0, len * 0.4], c: trim }, 5, 14));
  if (level >= 3) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      gunHull.push(box(0.05, 0.03, 0.07, { p: [Math.cos(a) * (rT + 0.01), Math.sin(a) * (rT + 0.01), len + 0.02], r: [0, 0, a], c: H.white }));
    }
  }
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

const BUILD: Record<TowerId, (level: number) => Model> = {
  pulse: pulseModel,
  arc: arcModel,
  frost: frostModel,
  rail: railModel,
  tesla: teslaModel,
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
    g.scale.set(grow * swell, grow * (2 - swell), grow * swell);

    const since = now - t.fireT;
    const period = Math.max(0.05, t.period);

    if (model.aims && head.current) {
      let want = t.yaw;
      if (!t.hasTarget) {
        // Nothing in reach: sweep the last bearing.
        p.idle += dt * 0.55;
        want = t.yaw + Math.sin(p.idle) * 0.45;
      }
      p.yaw = lerpAngle(p.yaw, want, 1 - Math.exp(-dt * (t.hasTarget ? 16 : 3)));
      head.current.rotation.y = p.yaw;
    }
    // Sharp throw back, slower return to battery.
    const back = since < 0.05 ? since / 0.05 : Math.exp(-(since - 0.05) * (model.recoil > 0.2 ? 5 : 11));
    const rec = since >= 0 && since < 1.5 ? back : 0;
    if (pitch.current) {
      const aim = model.pitches ? (t.hasTarget ? Math.max(-0.5, Math.min(0.75, t.pitch)) : 0) : 0;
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
    p.spin += dt * (1 + (t.hasTarget ? 1.6 : 0) + boost * 1.5);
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
      const charge = t.hasTarget || t.cooldown > 0 ? 1 - Math.min(1, t.cooldown / period) : 1;
      k = 0.25 + charge * charge * 1.9 + flash * 2.6;
    } else {
      k = 1.0 + flash * 3.2 + (t.hasTarget ? 0.35 : 0);
    }
    k *= 1 + boost * 0.6 + (up < 1 ? (1 - up) * 2 : 0);
    live.color.setScalar(k);
  });

  return (
    <group ref={root} position={[t.x, 0, t.z]}>
      <Rig model={model} live={live} refs={refs} />
    </group>
  );
});

/** Translucent preview of a battery on the pad under the pointer. */
export function TowerGhost({ type }: { type: TowerId }) {
  const model = modelOf(type, 1);
  return <Rig model={model} live={MAT.ghostGlow} ghost />;
}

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
  // Upgrades spend credits, which is the cue to re-read the reach.
  useGameStore((s) => s.hud.gold);
  const t = id == null ? undefined : engine.towers.find((x) => x.id === id);
  if (!t) return null;
  const def = TOWERS[t.type];
  return (
    <group position={[t.x, 0, t.z]}>
      <RangeRing radius={towerStats(def, t.level).range} color={def.color} />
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

function Link({ ax, az, bx, bz, color }: { ax: number; az: number; bx: number; bz: number; color: string }) {
  const len = Math.hypot(bx - ax, bz - az) || 0.001;
  const mat = useShader(() => ({
    uniforms: { color: { value: new Color(color).multiplyScalar(1.5) }, time: { value: 0 }, span: { value: new Vector2(len, 0) } },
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
  });
  return (
    <mesh position={[(ax + bx) / 2, 0.19, (az + bz) / 2]} rotation={[-PI / 2, 0, -Math.atan2(bx - ax, bz - az)]} material={mat} renderOrder={6}>
      <planeGeometry args={[0.34, len]} />
    </mesh>
  );
}

/** Energy tethers between neighbouring batteries of a kind: the synergy bonus. */
function SynergyLinks() {
  const links: { key: string; ax: number; az: number; bx: number; bz: number; color: string }[] = [];
  const r2 = SYN_RANGE * SYN_RANGE;
  for (let i = 0; i < engine.towers.length; i++) {
    for (let j = i + 1; j < engine.towers.length; j++) {
      const a = engine.towers[i];
      const b = engine.towers[j];
      if (a.type !== b.type) continue;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      if (dx * dx + dz * dz > r2) continue;
      links.push({ key: `${a.id}-${b.id}`, ax: a.x, az: a.z, bx: b.x, bz: b.z, color: TOWERS[a.type].color });
    }
  }
  return (
    <>
      {links.map((l) => (
        <Link key={l.key} ax={l.ax} az={l.az} bx={l.bx} bz={l.bz} color={l.color} />
      ))}
    </>
  );
}
