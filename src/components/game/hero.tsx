import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { MeshBasicMaterial, type BufferGeometry, type Group, type MeshStandardMaterial } from "three";
import { engine } from "@/game/engine";
import { HEROES } from "@/game/heroes";
import type { HeroId, ItemId } from "@/game/types";
import { MAT, box, cone, cyl, dome, lathe, merge, oct, sph, strut, tor, type V3 } from "./kit";

const PI = Math.PI;

/*
 * The three wardens, built joint by joint and facing +z. Feet stand on y = 0,
 * the figure is about one unit tall, and every joint is a pivot the poses turn.
 */

type Piece = { hull?: BufferGeometry; glow?: BufferGeometry };

type Warden = {
  /** Hips and everything that does not move with the torso. */
  pelvis: Piece;
  legL: Piece;
  legR: Piece;
  torso: Piece;
  head: Piece;
  armL: Piece;
  armR: Piece;
  /** Held in the right hand. */
  weapon: Piece;
  /** Where the hand holds it, relative to the right shoulder. */
  grip: V3;
  /** Rest attitude of the weapon. */
  hold: V3;
  cloak: Piece;
  /** Motes that circle the figure. */
  orbit?: Piece;
};

const HIP = 0.5;
const SHOULDER = 0.83;

const DARK = "#2a2f3a";
const MID = "#4b5263";

const piece = (hull: BufferGeometry[], glow: BufferGeometry[] = []): Piece => ({ hull: merge(hull), glow: merge(glow) });

/** A leg hanging from its hip pivot. */
function legPiece(side: number, c: string, plate: string, bulk: number, glow: string): Piece {
  const x = side * 0.005;
  return piece(
    [
      strut([0, 0, 0], [x, -0.23, 0.012], 0.052 * bulk, 0.044 * bulk, 8, DARK, MID),
      strut([x, -0.23, 0.012], [x, -0.44, -0.006], 0.047 * bulk, 0.036 * bulk, 8, c),
      sph(0.047 * bulk, { p: [x, -0.23, 0.02], c: plate }, 8, 6),
      // A separate knee cup, thigh band and guards give the joints a readable break.
      cyl(0.054 * bulk, 0.05 * bulk, 0.034, 10, { p: [x,-0.15,0.008], c: DARK, c2: plate }),
      cyl(0.043 * bulk, 0.048 * bulk, 0.024, 8, { p:[x,-0.23,0.065], r:[PI/2,0,0], c:DARK, c2:plate }),
      box(0.092 * bulk,0.022,0.096,{p:[x,-0.407,0.022],c:MID}),
      box(0.085 * bulk, 0.2, 0.05 * bulk, { p: [x, -0.335, 0.036], r: [-0.05, 0, 0], c: plate }),
      box(0.095 * bulk, 0.065, 0.17, { p: [x, -0.468, 0.028], c: DARK, c2: c }),
      box(0.08 * bulk, 0.035, 0.05, { p: [x, -0.452, 0.11], c: plate }),
    ],
    [box(0.022, 0.07, 0.012, { p: [x, -0.33, 0.062 * bulk], c: glow })],
  );
}

/** An arm hanging from its shoulder pivot, bent a little at the elbow. */
function armPiece(side: number, c: string, plate: string, bulk: number, glow: string, pauldron: number): Piece {
  return piece(
    [
      strut([0, 0, 0], [side * 0.035, -0.17, -0.01], 0.042 * bulk, 0.036 * bulk, 7, DARK, MID),
      strut([side * 0.035, -0.17, -0.01], [side * 0.03, -0.29, 0.07], 0.038 * bulk, 0.032 * bulk, 7, c),
      cyl(0.048 * bulk, 0.04 * bulk, 0.1, 8, { p: [side * 0.032, -0.235, 0.032], r: [-0.58, 0, 0], c: plate }),
      sph(0.038 * bulk, { p: [side * 0.03, -0.3, 0.085], c: DARK }, 8, 6),
      dome(0.082 * pauldron, { p: [side * 0.015, -0.002, 0], r: [0, 0, side * -0.42], s: [1.05, 0.9, 1.15], c: plate }, 10, 5),
      tor(0.072 * pauldron, 0.012 * pauldron, { p: [side * 0.022, -0.014, 0], r: [PI / 2, side * -0.42, 0], c: c }, 4, 14),
    ],
    pauldron > 1.1 ? [sph(0.02, { p: [side * 0.085, 0.035, 0], c: glow }, 6, 5)] : [],
  );
}

/* --------------------------------------------------------------- fighter */

function fighter(heavy: boolean, big: boolean, accent: string): Warden {
  const plate = heavy ? "#c9b48a" : "#aeb4c2";
  const trim = heavy ? "#8a6a3a" : accent;
  const c = heavy ? "#6b5a46" : "#5a6274";
  const lit = "#ffd27a";
  const bulk = heavy ? 1.34 : 1.18;

  const torso = piece(
    [
      lathe(
        [
          [0.11, HIP + 0.04],
          [0.1, HIP + 0.12],
          [0.165 * (heavy ? 1.12 : 1), HIP + 0.26],
          [0.175 * (heavy ? 1.12 : 1), HIP + 0.32],
          [0.08, HIP + 0.4],
        ],
        10,
        { s: [1.06, 1, 0.82], c: DARK, c2: c },
      ),
      box(0.24 * bulk, 0.16, 0.055, { p: [0, HIP + 0.26, 0.105], r: [-0.12, 0, 0], c: MID }),
      ...[-1,1].flatMap(side => [
        box(0.111 * bulk,0.116,0.046,{p:[side*0.078,HIP+0.285,0.125],r:[-0.16,side*0.26,side*0.2],c:c,c2:plate}),
        strut([side*0.026,HIP+0.24,0.162],[side*0.14,HIP+0.312,0.132],0.008,0.012,6,trim),
        box(0.036,0.1,0.04,{p:[side*0.114,HIP+0.19,0.08],r:[0,side*0.34,side*-0.3],c:plate}),
      ]),
      ...[0,1,2].map(i => box(0.17+i*0.012,0.027,0.032,{p:[0,HIP+0.115+i*0.032,0.119+i*0.006],r:[-0.24,0,0],c:DARK,c2:plate})),
      cyl(0.05,0.056,0.024,8,{p:[0,HIP+0.27,0.15],r:[PI/2,0,0],c:DARK}),
      tor(0.046,0.006,{p:[0,HIP+0.27,0.166],c:trim},5,16),
      box(0.15, 0.08, 0.05, { p: [0, HIP + 0.14, 0.095], c: trim }),
      box(0.22, 0.2, 0.08, { p: [0, HIP + 0.25, -0.12], c: c }),
      tor(0.09, 0.025, { p: [0, HIP + 0.37, 0], r: [PI / 2, 0, 0], c: trim }, 5, 16),
    ],
    [oct(0.035, { p: [0, HIP + 0.27, 0.172], s: [0.8, 1.3, 0.5], c: lit }), box(0.03, 0.12, 0.012, { p: [0, HIP + 0.26, -0.165], c: lit })],
  );
  if (heavy) {
    torso.hull = merge([
      torso.hull!,
      box(0.08, 0.16, 0.09, { p: [-0.11, HIP + 0.44, -0.12], r: [-0.15, 0, 0], c: plate }),
      box(0.08, 0.16, 0.09, { p: [0.11, HIP + 0.44, -0.12], r: [-0.15, 0, 0], c: plate }),
    ]);
  }

  const headY = SHOULDER + 0.12;
  const head = piece(
    [
      sph(0.095, { p: [0, headY, 0], s: [0.95, 1.05, 1], c: c, c2: plate }, 12, 9),
      box(0.145,0.046,0.044,{p:[0,headY+0.002,0.073],c:"#111b2a"}),
      ...[-1,1].flatMap(side => [
        cyl(0.045,0.045,0.026,10,{p:[side*0.086,headY+0.002,0],r:[0,0,PI/2],c:DARK,c2:trim}),
        box(0.05,0.065,0.046,{p:[side*0.054,headY-0.04,0.064],r:[-0.2,side*0.5,side*-0.26],c:c,c2:plate}),
      ]),
      box(0.072, 0.052, 0.04, { p: [0, headY - 0.046, 0.075], c: MID }),
      ...[-1,0,1].map(i=>box(0.008,0.035,0.01,{p:[i*0.016,headY-0.044,0.096],c:DARK})),
      box(0.022, 0.09, 0.2, { p: [0, headY + 0.085, -0.01], c: trim }),
      ...(heavy
        ? [
            cone(0.026, 0.14, 5, { p: [-0.098, headY + 0.07, -0.01], r: [0, 0, 0.75], c: "#efe6cf" }),
            cone(0.026, 0.14, 5, { p: [0.098, headY + 0.07, -0.01], r: [0, 0, -0.75], c: "#efe6cf" }),
          ]
        : []),
    ],
    [box(0.11, 0.022, 0.02, { p: [0, headY + 0.004, 0.098], c: lit })],
  );

  // A kite shield rides the left forearm.
  const armL = armPiece(-1, c, plate, bulk, lit, heavy ? 1.42 : 1.16);
  const shield = [
    box(0.035, 0.24, 0.17, { p: [-0.09, -0.24, 0.07], c: c, c2: plate }),
    cone(0.085, 0.11, 4, { p: [-0.09, -0.41, 0.07], r: [PI, PI / 4, 0], s: [0.3, 1, 1.4], c: c }),
    box(0.02, 0.27, 0.03, { p: [-0.108, -0.245, 0.07], c: trim }),
  ];
  armL.hull = merge([armL.hull!, ...shield]);
  const boss = oct(0.038, { p: [-0.12, -0.23, 0.07], s: [0.4, 1.2, 1], c: lit });
  armL.glow = merge([boss, has(armL.glow) && armL.glow]);

  // Blade along +z from the grip, edge up.
  const L = big ? 0.66 : 0.5;
  const W = big ? 0.11 : 0.062;
  const bladeC = big ? "#3a2c58" : "#dfe6f2";
  const edge = big ? "#c08aff" : "#ffe2a8";
  const weapon = piece(
    [
      cyl(0.018, 0.018, 0.11, 7, { p: [0, 0, 0.01], r: [PI / 2, 0, 0], c: DARK }),
      sph(0.026, { p: [0, 0, -0.055], c: trim }, 8, 6),
      box(0.03, big ? 0.2 : 0.15, 0.028, { p: [0, 0, 0.075], c: trim }),
      box(0.022, W, L, { p: [0, 0, 0.09 + L / 2], c: bladeC }),
      cone(W * 0.5, W * 1.3, 4, { p: [0, 0, 0.09 + L + W * 0.65], r: [PI / 2, 0, 0], s: [0.38, 1, 1], c: bladeC }),
    ],
    [
      box(0.028, 0.01, L, { p: [0, W / 2, 0.09 + L / 2], c: edge }),
      box(0.028, 0.01, L, { p: [0, -W / 2, 0.09 + L / 2], c: edge }),
      box(0.03, 0.012, L * 0.7, { p: [0, 0, 0.09 + L * 0.4], c: edge }),
    ],
  );

  // Split bronze gorget, swept helmet crest and a reinforced guard.
  const bronze = heavy ? "#d99443" : "#637c9e";
  head.hull = merge([head.hull!, ...Array.from({length: 7}, (_,i) =>
    box(0.045,0.095+i*0.008,0.035,{p:[0,headY+0.13-i*0.005,0.058-i*0.032],
      r:[-0.25-i*0.105,0,0],c:"#64121e",c2:heavy?"#ff6931":"#fdb043"}))]);
  torso.hull = merge([torso.hull!, ...[-1,1].flatMap(side => [
    ...[0,1,2].map(i => box(0.13-i*0.012,0.035,0.053,
      {p:[side*(0.105-i*0.011),0.797-i*0.04,0.149],r:[-0.15,side*0.25,side*0.41],c:bronze,c2:plate})),
    box(0.13,0.075,0.18,{p:[side*0.20,0.91,-0.025],r:[0,0,-side*0.26],c:bronze,c2:plate}),
    ...[0,1,2].map(i=>box(0.12,0.085,0.048,{p:[side*0.112,0.53-i*0.061,0.093],
      r:[-0.27,side*0.35,side*0.17],c:bronze,c2:plate})),
  ])]);
  armL.hull = merge([armL.hull!, ...[-1,1].map(side =>
    box(0.048,0.31,0.052,{p:[-0.101,-0.24,0.071+side*0.097],c:bronze,c2:plate}))]);
  weapon.hull = merge([weapon.hull!, ...[-1,1].flatMap(side => [
    strut([0,side*0.047,0.072],[0,side*0.151,0.147],0.03,0.009,6,bronze),
    box(0.036,0.03,L*0.32,{p:[0,side*W*0.28,0.1+L*0.16],c:bronze,c2:plate}),
  ])]);
  return {
    pelvis: piece([cyl(0.12, 0.13, 0.1, 10, { p: [0, HIP, 0], s: [1.05, 1, 0.82], c: DARK }), tor(0.128, 0.022, { p: [0, HIP + 0.03, 0], r: [PI / 2, 0, 0], s: [1.05, 0.82, 1], c: trim }, 4, 16), box(0.1, 0.16, 0.03, { p: [0, HIP - 0.07, 0.1], r: [-0.1, 0, 0], c: accent })]),
    legL: legPiece(-1, c, plate, bulk, lit),
    legR: legPiece(1, c, plate, bulk, lit),
    torso,
    head,
    armL,
    armR: armPiece(1, c, plate, bulk, lit, heavy ? 1.42 : 1.16),
    weapon,
    grip: [0.03, -0.3, 0.09],
    hold: [-0.62, 0.22, 0],
    cloak: piece([
      box(0.26, 0.4, 0.016, { p: [0, -0.2, -0.015], c: "#5a2a28", c2: "#8a4a30" }),
      box(0.2, 0.14, 0.012, { p: [0, -0.45, -0.02], c: "#4a2220" }),
    ]),
  };
}

/* ---------------------------------------------------------------- ranger */

function ranger(heavy: boolean, big: boolean, accent: string): Warden {
  const c = heavy ? "#2b4452" : "#3d5866";
  const plate = heavy ? "#7ab8c8" : "#9aaeb8";
  const trim = heavy ? "#67e0e8" : accent;
  const lit = "#7ff2e6";
  const bulk = heavy ? 1.04 : 0.94;

  const torso = piece(
    [
      lathe(
        [
          [0.095, HIP + 0.04],
          [0.085, HIP + 0.13],
          [0.13, HIP + 0.27],
          [0.13, HIP + 0.32],
          [0.07, HIP + 0.39],
        ],
        10,
        { s: [1.04, 1, 0.8], c: DARK, c2: c },
      ),
      box(0.17, 0.12, 0.045, { p: [0, HIP + 0.26, 0.09], r: [-0.12, 0, 0], c: plate }),
      strut([-0.11, HIP + 0.34, 0.07], [0.09, HIP + 0.06, 0.09], 0.014, 0.014, 4, "#6a4a30"),
      box(0.16, 0.19, 0.09, { p: [0, HIP + 0.23, -0.12], c: c }),
      cyl(0.04, 0.04, 0.2, 8, { p: [0.07, HIP + 0.28, -0.17], r: [0, 0, 0.35], c: MID }),
    ],
    [box(0.06, 0.02, 0.012, { p: [-0.04, HIP + 0.28, 0.118], c: lit }), box(0.09, 0.02, 0.012, { p: [0, HIP + 0.18, -0.17], c: lit })],
  );
  if (heavy) {
    torso.hull = merge([torso.hull!, cyl(0.012, 0.012, 0.3, 4, { p: [-0.07, HIP + 0.47, -0.14], c: plate })]);
    torso.glow = merge([torso.glow!, sph(0.02, { p: [-0.07, HIP + 0.63, -0.14], c: lit }, 6, 5)]);
  }

  const headY = SHOULDER + 0.115;
  const head = piece(
    [
      sph(0.084, { p: [0, headY, 0], c: c }, 12, 9),
      // Hood.
      dome(0.108, { p: [0, headY + 0.005, -0.012], r: [-0.34, 0, 0], s: [1.02, 1.08, 1.12], c: "#27463f", c2: "#3d6a5a" }, 12, 5),
      cone(0.06, 0.13, 6, { p: [0, headY + 0.03, -0.11], r: [-2.0, 0, 0], c: "#27463f" }),
      box(0.11, 0.04, 0.05, { p: [0, headY - 0.04, 0.055], c: DARK }),
      cyl(0.026, 0.026, 0.05, 8, { p: [0.052, headY + 0.008, 0.07], r: [PI / 2, 0, 0], c: plate }),
    ],
    [cyl(0.017, 0.017, 0.012, 10, { p: [0.052, headY + 0.008, 0.098], r: [PI / 2, 0, 0], c: lit }), box(0.035, 0.014, 0.012, { p: [-0.028, headY + 0.008, 0.082], c: lit })],
  );

  const L = big ? 0.62 : 0.4;
  const weapon = piece(
    [
      box(0.05, 0.075, 0.2, { p: [0, 0.005, 0.06], c: c, c2: plate }),
      box(0.035, 0.09, 0.09, { p: [0, -0.015, -0.085], r: [0.2, 0, 0], c: DARK }),
      box(0.028, 0.08, 0.04, { p: [0, -0.06, 0.02], r: [0.25, 0, 0], c: DARK }),
      cyl(0.018, 0.02, L, 8, { p: [0, 0.02, 0.15 + L / 2], r: [PI / 2, 0, 0], c: MID, c2: plate }),
      cyl(0.028, 0.028, 0.06, 8, { p: [0, 0.02, 0.15 + L], r: [PI / 2, 0, 0], c: DARK }),
      cyl(0.022, 0.022, 0.12, 8, { p: [0, 0.075, 0.06], r: [PI / 2, 0, 0], c: DARK }),
      box(0.02, 0.03, 0.02, { p: [0, 0.052, 0.06], c: DARK }),
      ...(big ? [box(0.07, 0.022, 0.3, { p: [0, 0.055, 0.34], c: trim }), box(0.07, 0.022, 0.3, { p: [0, -0.018, 0.34], c: trim })] : []),
    ],
    [
      cyl(0.015, 0.015, 0.01, 8, { p: [0, 0.075, 0.125], r: [PI / 2, 0, 0], c: lit }),
      box(0.054, 0.012, 0.13, { p: [0, 0.018, 0.07], c: lit }),
      tor(0.022, 0.006, { p: [0, 0.02, 0.18 + L], c: lit }, 4, 10),
      ...(big ? [box(0.012, 0.012, 0.26, { p: [0, 0.02, 0.34], c: "#e8ffff" })] : []),
    ],
  );

  // The two recoil rails fold back into a shoulder-mounted power pack.
  const copper = heavy ? "#d88c48" : "#98a8b6";
  torso.hull = merge([torso.hull!, ...[-1,1].flatMap(side => [
    box(0.10,0.27,0.11,{p:[side*0.112,0.795,-0.127],r:[-0.17,0,-side*0.18],c:DARK,c2:plate}),
    ...[0,1,2].map(i=>box(0.085,0.038,0.087,{p:[side*0.103,0.71+i*0.054,0.101],
      r:[-0.12,side*0.32,side*0.24],c:copper,c2:plate})),
    strut([side*0.097,0.75,-0.153],[side*0.233,1.052,-0.216],0.047,0.019,6,plate),
  ])]);
  torso.glow = merge([torso.glow!, ...[-1,1].map(side=>oct(0.029,
    {p:[side*0.234,1.06,-0.218],s:[0.67,1.8,0.67],c:lit}))]);
  head.hull = merge([head.hull!,box(0.183,0.022,0.106,{p:[0,headY+0.047,0.071],c:DARK,c2:plate}),
    ...[-1,1].map(side=>cyl(0.036,0.033,0.041,8,{p:[side*0.094,headY-0.007,0.013],r:[0,0,PI/2],c:copper}))]);
  weapon.hull = merge([weapon.hull!,
    ...Array.from({length:6},(_,i)=>cyl(0.05,0.05,0.028,8,
      {p:[0,0.02,0.163+L*(0.45+i*0.085)],r:[PI/2,0,0],c:i%2?DARK:copper})),
    box(0.078,0.124,0.09,{p:[0,-0.04,0.13],r:[-0.26,0,0],c:DARK,c2:copper}),
    cyl(0.043,0.049,0.104,8,{p:[0,0.02,0.135+L],r:[PI/2,0,0],c:DARK,c2:plate}),
    cyl(0.033,0.037,0.112,8,{p:[0,0.091,0.099],r:[PI/2,0,0],c:copper,c2:DARK})]);
  weapon.glow = merge([weapon.glow!,tor(0.031,0.008,{p:[0,0.02,0.189+L],c:lit},4,14),
    cyl(0.026,0.026,0.006,8,{p:[0,0.091,0.156],r:[PI/2,0,0],c:lit})]);
  return {
    pelvis: piece([cyl(0.1, 0.11, 0.09, 10, { p: [0, HIP, 0], s: [1.05, 1, 0.8], c: DARK }), tor(0.108, 0.018, { p: [0, HIP + 0.025, 0], r: [PI / 2, 0, 0], s: [1.05, 0.8, 1], c: "#6a4a30" }, 4, 16), box(0.05, 0.07, 0.05, { p: [-0.11, HIP - 0.01, 0.03], c: "#6a4a30" }), box(0.05, 0.07, 0.05, { p: [0.11, HIP - 0.01, -0.02], c: "#6a4a30" })]),
    legL: legPiece(-1, c, plate, bulk, lit),
    legR: legPiece(1, c, plate, bulk, lit),
    torso,
    head,
    armL: armPiece(-1, c, plate, bulk, lit, heavy ? 1.0 : 0.82),
    armR: armPiece(1, c, plate, bulk, lit, heavy ? 1.0 : 0.82),
    weapon,
    grip: [-0.02, -0.28, 0.12],
    hold: [0, -0.06, 0],
    cloak: piece([
      box(0.15, 0.36, 0.014, { p: [-0.07, -0.18, -0.02], r: [0, 0, -0.08], c: "#27463f", c2: "#3d6a5a" }),
      box(0.09, 0.22, 0.012, { p: [-0.1, -0.44, -0.025], r: [0, 0, -0.14], c: "#1f3a34" }),
    ]),
    orbit: heavy
      ? piece([oct(0.035, { p: [0.34, HIP + 0.4, 0], s: [1.6, 0.45, 1], c: plate })], [sph(0.014, { p: [0.34, HIP + 0.385, 0], c: lit }, 6, 5)])
      : undefined,
  };
}

/* ------------------------------------------------------------------ mage */

function mage(heavy: boolean, big: boolean, accent: string): Warden {
  const robe = heavy ? "#2e2358" : "#4a3a78";
  const robe2 = heavy ? "#6a50b0" : accent;
  const gold = heavy ? "#e8cf8a" : "#cfd2e4";
  const lit = heavy ? "#ff9ae8" : "#c9a8ff";

  const torso = piece(
    [
      lathe(
        [
          [0.11, HIP + 0.02],
          [0.082, HIP + 0.14],
          [0.12, HIP + 0.27],
          [0.11, HIP + 0.33],
          [0.06, HIP + 0.39],
        ],
        10,
        { s: [1.02, 1, 0.78], c: robe, c2: robe2 },
      ),
      box(0.05, 0.3, 0.025, { p: [-0.04, HIP + 0.19, 0.095], r: [-0.08, 0, 0.14], c: gold }),
      box(0.05, 0.3, 0.025, { p: [0.04, HIP + 0.19, 0.095], r: [-0.08, 0, -0.14], c: gold }),
      // High collar.
      cyl(0.13, 0.08, 0.1, 10, { p: [0, HIP + 0.41, -0.03], r: [-0.3, 0, 0], c: robe2 }),
    ],
    [oct(0.032, { p: [0, HIP + 0.26, 0.12], s: [0.8, 1.2, 0.6], c: lit })],
  );

  const headY = SHOULDER + 0.12;
  const head = piece(
    [
      sph(0.078, { p: [0, headY, 0], c: "#1a1428" }, 12, 9),
      dome(0.104, { p: [0, headY + 0.004, -0.014], r: [-0.3, 0, 0], s: [1.02, 1.06, 1.12], c: robe, c2: robe2 }, 12, 5),
      cone(0.062, 0.2, 6, { p: [0, headY + 0.11, -0.09], r: [-0.85, 0, 0], c: robe }),
      tor(0.098, 0.009, { p: [0, headY - 0.005, 0.012], c: gold }, 4, 20),
    ],
    [sph(0.014, { p: [-0.028, headY + 0.004, 0.072], c: lit }, 6, 5), sph(0.014, { p: [0.028, headY + 0.004, 0.072], c: lit }, 6, 5)],
  );
  if (heavy) head.glow = merge([head.glow!, tor(0.15, 0.007, { p: [0, headY + 0.04, -0.09], c: gold }, 4, 32)]);

  // The robe's skirt hides most of each leg.
  const skirt = piece(
    [
      lathe(
        [
          [0.215, 0.1],
          [0.17, 0.3],
          [0.105, HIP + 0.04],
        ],
        12,
        { s: [1, 1, 0.82], c: robe, c2: robe2 },
      ),
      tor(0.212, 0.012, { p: [0, 0.11, 0], r: [PI / 2, 0, 0], s: [1, 0.82, 1], c: gold }, 4, 28),
      tor(0.112, 0.022, { p: [0, HIP + 0.03, 0], r: [PI / 2, 0, 0], s: [1, 0.82, 1], c: gold }, 4, 20),
      box(0.07, 0.4, 0.02, { p: [0, 0.3, 0.16], r: [-0.26, 0, 0], c: robe2 }),
    ],
    [box(0.012, 0.32, 0.008, { p: [0, 0.29, 0.176], r: [-0.26, 0, 0], c: lit })],
  );

  const top = 0.46;
  const weapon = piece(
    [
      cyl(0.014, 0.018, 0.98, 7, { p: [0, -0.02, 0], c: "#6a5538", c2: "#a89068" }),
      cone(0.022, 0.07, 6, { p: [0, -0.54, 0], r: [PI, 0, 0], c: gold }),
      ...(big
        ? [
            strut([0, top - 0.06, 0], [-0.11, top + 0.04, 0], 0.016, 0.012, 5, gold),
            strut([0, top - 0.06, 0], [0.11, top + 0.04, 0], 0.016, 0.012, 5, gold),
            strut([-0.11, top + 0.04, 0], [-0.05, top + 0.18, 0], 0.012, 0.002, 5, gold),
            strut([0.11, top + 0.04, 0], [0.05, top + 0.18, 0], 0.012, 0.002, 5, gold),
          ]
        : [tor(0.07, 0.013, { p: [0, top + 0.05, 0], c: gold }, 5, 20, PI * 1.5)]),
    ],
    [oct(big ? 0.068 : 0.048, { p: [0, top + 0.07, 0], s: [0.8, 1.35, 0.8], c: lit }), ...(big ? [tor(0.11, 0.005, { p: [0, top + 0.07, 0], r: [PI / 2.4, 0, 0], c: lit }, 3, 24)] : [])],
  );

  const motes: BufferGeometry[] = [];
  const n = heavy ? 5 : 3;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2;
    motes.push(oct(0.028, { p: [Math.sin(a) * 0.33, HIP + 0.22 + (i % 2) * 0.16, Math.cos(a) * 0.33], s: [0.7, 1.4, 0.7], c: lit }));
  }

  // Solar crown moves with the hood. The crystal petals pivot with the staff.
  const rays = Array.from({length:11},(_,i) => i * PI/10);
  head.hull = merge([head.hull!,tor(0.183,0.012,{p:[0,headY,-0.084],c:gold},5,32),
    ...rays.map((a,i)=>oct(0.037,{p:[0.211*Math.cos(a),headY+0.211*Math.sin(a),-0.084],
      r:[0,0,a],s:[i%2?1.1:1.9,0.56,0.39],c:robe2,c2:gold}))]);
  head.glow = merge([head.glow!, ...rays.map(a=>sph(0.012,
    {p:[0.183*Math.cos(a),headY+0.183*Math.sin(a),-0.061],c:lit},6,4))]);
  skirt.hull = merge([skirt.hull!, ...[-1,1].flatMap(side=>[
    strut([side*0.044,0.53,0.101],[side*0.159,0.09,0.143],0.012,0.02,5,gold),
    ...[0,1,2].map(i=>oct(0.034,{p:[side*(0.063+i*0.02),0.425-i*0.105,0.132+i*0.019],
      s:[0.7,1.7,0.41],c:robe2,c2:gold})),
  ])]);
  weapon.hull = merge([weapon.hull!, ...[-1,1].map(side=>oct(0.044,
    {p:[side*0.132,top+0.049,0],s:[0.7,2.6,0.65],r:[0,0,-side*0.33],c:robe,c2:gold})),
    ...[0,1,2,3].map(i=>cyl(0.03,0.033,0.028,8,{p:[0,top-0.09-i*0.084,0],c:gold}))]);
  weapon.glow = merge([weapon.glow!,tor(0.085,0.006,{p:[0,top+0.07,0],c:lit},4,24)]);
  return {
    pelvis: skirt,
    legL: legPiece(-1, robe, gold, 0.8, lit),
    legR: legPiece(1, robe, gold, 0.8, lit),
    torso,
    head,
    armL: armPiece(-1, robe2, gold, 0.92, lit, heavy ? 1.02 : 0.78),
    armR: armPiece(1, robe2, gold, 0.92, lit, heavy ? 1.02 : 0.78),
    weapon,
    grip: [0.04, -0.29, 0.12],
    hold: [0.08, 0, -0.05],
    cloak: piece(
      [box(0.24, 0.44, 0.014, { p: [0, -0.22, -0.02], c: robe, c2: robe2 }), box(0.16, 0.18, 0.012, { p: [0, -0.5, -0.025], c: robe })],
      heavy ? [sph(0.012, { p: [-0.06, -0.18, -0.032], c: "#e8d8ff" }, 5, 4), sph(0.012, { p: [0.05, -0.3, -0.032], c: "#e8d8ff" }, 5, 4), sph(0.012, { p: [0.02, -0.1, -0.032], c: "#e8d8ff" }, 5, 4)] : [],
    ),
    orbit: piece([], motes),
  };
}

/* ----------------------------------------------------------------- model */

const BUILD: Record<HeroId, (heavy: boolean, big: boolean, accent: string) => Warden> = { fighter, ranger, mage };
const cache = new Map<string, Warden>();
function wardenOf(id: HeroId, heavy: boolean, big: boolean) {
  const key = `${id}${heavy ? "h" : ""}${big ? "b" : ""}`;
  let w = cache.get(key);
  if (!w) {
    w = BUILD[id](heavy, big, HEROES[id].accent);
    cache.set(key, w);
  }
  return w;
}

const has = (g: BufferGeometry | undefined) => !!g && !!g.attributes.position && g.attributes.position.count > 0;

function Part({ p, mat, glow }: { p: Piece; mat: MeshStandardMaterial | MeshBasicMaterial; glow: MeshBasicMaterial }) {
  return (
    <>
      {has(p.hull) ? <mesh geometry={p.hull} material={mat} castShadow /> : null}
      {has(p.glow) ? <mesh geometry={p.glow} material={glow} /> : null}
    </>
  );
}

/** Where a swing is in its arc: a short wind-back, the blow, then recovery. */
function strikeCurve(swing: number, max: number, windup = 0.3) {
  if (swing <= 0 || max <= 0) return 0;
  const u = 1 - Math.min(1, swing / max);
  if (u < windup) return -0.35 * Math.sin((u / windup) * PI * 0.5);
  const v = (u - windup) / (1 - windup);
  return v < 0.25 ? -0.35 + 1.35 * (v / 0.25) : 1 - (v - 0.25) / 0.75;
}

type Joints = Record<"root" | "torso" | "head" | "armL" | "armR" | "legL" | "legR" | "weapon" | "cloak" | "orbit", Group | null>;

function ease(g: Group | null, x: number, y: number, z: number, k: number) {
  if (!g) return;
  g.rotation.x += (x - g.rotation.x) * k;
  g.rotation.y += (y - g.rotation.y) * k;
  g.rotation.z += (z - g.rotation.z) * k;
}

/** Drive every joint for this frame from what the warden is doing. */
function pose(id: HeroId, w: Warden, j: MutableRefObject<Joints>, t: number, dt: number, combat: boolean) {
  const g = j.current;
  const k = 1 - Math.exp(-dt * 14);
  const soft = 1 - Math.exp(-dt * 7);
  const breath = Math.sin(t * 1.3);
  const hero = engine.hero;
  const aiming = combat && hero.aiming;
  const s = combat ? strikeCurve(hero.swing, hero.swingMax) : 0;
  const art = combat ? hero.swingKind : -1;

  // [x, y, z] for each joint.
  let armR: V3 = [0.04 + Math.sin(t * 1.02) * 0.04, 0, 0.05];
  let armL: V3 = [0.04 - Math.sin(t * 1.02) * 0.04, 0, -0.05];
  let weapon: V3 = [w.hold[0], w.hold[1], w.hold[2]];
  let torso: V3 = [breath * 0.014, 0, 0];
  let head: V3 = [breath * 0.012, combat ? 0 : Math.sin(t * 0.48) * 0.22, 0];
  let legL: V3 = [0, 0, -0.035];
  let legR: V3 = [0, 0, 0.035];
  let lift = breath * 0.006;
  let cloak = 0.12 + breath * 0.035;

  if (id === "fighter") {
    legL = [-0.1, 0, -0.09];
    legR = [0.12, 0, 0.09];
    armL = [-0.18, 0.1, -0.12];
    armR = [-0.2, 0, 0.14];
    if (!combat) weapon = [-0.52, 0.98, 0.04];
    if (aiming) {
      armL = [-0.55, 0.3, -0.05];
      armR = [-0.5, 0, 0.2];
      torso = [0.08, -0.12, 0];
    }
    if (s !== 0) {
      if (art === 1) {
        // Guard break: both hands up, then slam.
        armR = [-2.3 + Math.max(0, s) * 2.1, 0, 0.1];
        armL = [-2.0 + Math.max(0, s) * 1.8, 0, -0.1];
        weapon = [-0.2 + Math.max(0, s) * 0.7, 0, 0];
        torso = [-0.18 + Math.max(0, s) * 0.55, 0, 0];
        lift = -Math.max(0, s) * 0.05;
      } else if (art === 2) {
        // Ion rush: lunge with the point out.
        armR = [-1.45 * Math.abs(s), 0, 0.05];
        weapon = [0.05, 0, 0];
        torso = [0.34 * s, 0, 0];
        legR = [-0.62 * s, 0, 0.06];
        legL = [0.42 * s, 0, -0.06];
      } else {
        // Sweep and cleave: draw back over the shoulder and cut across.
        const wide = art === 0 ? 1.5 : 1;
        armR = [-1.25, -0.9 * wide + s * 1.85 * wide, 0.35 - s * 0.3];
        weapon = [0.05, 0, 0];
        torso = [0.08, -0.42 * wide + s * 0.78 * wide, 0];
        legR = [-0.22 * s, 0, 0.09];
      }
      cloak += Math.abs(s) * 0.5;
    }
  } else if (id === "ranger") {
    legL = [-0.14, 0, -0.08];
    legR = [0.12, 0, 0.08];
    const up = aiming ? 1 : 0;
    armR = [-0.5 - up * 0.72, 0, 0.02];
    armL = [-0.75 - up * 0.55, 0.55, 0.3];
    weapon = [0.5 + up * 0.72 - (up ? 0 : 0.08), -0.06, 0];
    torso = [up * 0.05, -up * 0.16, 0];
    head = [breath * 0.01, up * 0.14, 0];
    if (s !== 0) {
      const kick = Math.max(0, s);
      armR[0] += -kick * (art >= 0 ? 0.3 : 0.14);
      weapon[0] += kick * (art >= 0 ? 0.14 : 0.04);
      torso[0] -= kick * (art >= 0 ? 0.14 : 0.06);
      if (art === 2) torso[1] += Math.sin(t * 16) * 0.22 * kick;
      cloak += kick * 0.3;
    }
  } else {
    lift = 0.02 + Math.sin(t * 1.7) * 0.018;
    armR = [-0.3, 0, 0.12];
    weapon = [0.3 + 0.08, 0, -0.05];
    armL = [aiming ? -1.0 : -0.3, 0, aiming ? -0.25 : -0.22];
    if (aiming) head = [0.02, 0, 0];
    if (s !== 0) {
      const cast = Math.max(0, s);
      if (art === 0) {
        armR = [-0.3 - cast * 2.2, 0, 0.12 + cast * 0.4];
        armL = [-0.3 - cast * 2.2, 0, -0.22 - cast * 0.4];
        weapon = [0.38 + cast * 2.2, 0, -0.05];
        lift += cast * 0.09;
        torso[0] = -0.16 * cast;
      } else {
        armR = [-0.3 - cast * 0.85, 0, 0.12];
        weapon = [0.38 + cast * 1.5, 0, -0.05];
        armL = [-0.6 - cast * 0.9, 0, -0.2];
        torso[0] = 0.14 * cast;
      }
      cloak += cast * 0.55;
    }
  }

  ease(g.armR, armR[0], armR[1], armR[2], k);
  ease(g.armL, armL[0], armL[1], armL[2], k);
  ease(g.weapon, weapon[0], weapon[1], weapon[2], k);
  ease(g.torso, torso[0], torso[1], torso[2], k);
  ease(g.head, head[0], head[1], head[2], soft);
  ease(g.legL, legL[0], legL[1], legL[2], k);
  ease(g.legR, legR[0], legR[1], legR[2], k);
  if (g.cloak) g.cloak.rotation.x += (cloak - g.cloak.rotation.x) * soft;
  if (g.root) g.root.position.y += (lift - g.root.position.y) * soft;
  if (g.orbit) g.orbit.rotation.y = t * (0.9 + (s !== 0 ? 3 : 0));
}

export function HeroModel({
  id,
  weapon = null,
  armor = null,
  scale = 1,
  animate = "idle",
  ghost = false,
}: {
  id: HeroId;
  weapon?: ItemId | null;
  armor?: ItemId | null;
  scale?: number;
  animate?: "idle" | "combat";
  ghost?: boolean;
}) {
  const heavy = armor === "aegis-plate" || armor === "ghost-harness" || armor === "star-silk";
  const big = weapon === "void-greatblade" || weapon === "rail-longarm" || weapon === "nova-crozier";
  const w = wardenOf(id, heavy, big);
  const joints = useRef<Joints>({ root: null, torso: null, head: null, armL: null, armR: null, legL: null, legR: null, weapon: null, cloak: null, orbit: null });
  const set = useMemo(() => {
    const out = {} as Record<keyof Joints, (el: Group | null) => void>;
    for (const key of Object.keys(joints.current) as (keyof Joints)[]) out[key] = (el) => (joints.current[key] = el);
    return out;
  }, []);
  const glow = useMemo(() => new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), []);
  useEffect(() => () => glow.dispose(), [glow]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    pose(id, w, joints, t, Math.min(dt, 0.05), animate === "combat");
    const flare = animate === "combat" ? (engine.hero.swing > 0 ? 1.1 : engine.hero.aiming ? 0.4 : 0) : 0;
    glow.color.setScalar(1.45 + Math.sin(t * 5.2) * 0.18 + flare);
  });

  const skin = ghost ? MAT.ghost : MAT.armor;
  const cloth = ghost ? MAT.ghost : MAT.stone;
  const lit = ghost ? MAT.ghostGlow : glow;

  return (
    <group scale={scale}>
      <group ref={set.root}>
        <group ref={set.legL} position={[-0.075, HIP, 0]}>
          <Part p={w.legL} mat={skin} glow={lit} />
        </group>
        <group ref={set.legR} position={[0.075, HIP, 0]}>
          <Part p={w.legR} mat={skin} glow={lit} />
        </group>
        <Part p={w.pelvis} mat={id === "mage" ? cloth : skin} glow={lit} />
        <group ref={set.torso} position={[0, HIP, 0]}>
          <group position={[0, -HIP, 0]}>
            <Part p={w.torso} mat={id === "mage" ? cloth : skin} glow={lit} />
            <group ref={set.head} position={[0, SHOULDER + 0.05, 0]}>
              <group position={[0, -SHOULDER - 0.05, 0]}>
                <Part p={w.head} mat={skin} glow={lit} />
              </group>
            </group>
            <group ref={set.armL} position={[id === "fighter" ? -0.21 : -0.16, SHOULDER, 0]}>
              <Part p={w.armL} mat={skin} glow={lit} />
            </group>
            <group ref={set.armR} position={[id === "fighter" ? 0.21 : 0.16, SHOULDER, 0]}>
              <Part p={w.armR} mat={skin} glow={lit} />
              <group position={w.grip}>
                <group ref={set.weapon} rotation={w.hold}>
                  <Part p={w.weapon} mat={skin} glow={lit} />
                </group>
              </group>
            </group>
            <group position={[0, SHOULDER - 0.02, -0.13]}>
              <group ref={set.cloak} rotation={[0.12, 0, 0]}>
                <Part p={w.cloak} mat={cloth} glow={lit} />
              </group>
            </group>
          </group>
        </group>
        {w.orbit ? (
          <group ref={set.orbit}>
            <Part p={w.orbit} mat={skin} glow={lit} />
          </group>
        ) : null}
      </group>
    </group>
  );
}
