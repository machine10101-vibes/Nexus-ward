/**
 * Scenery built from the modelling kit. Each prop is a lit body plus an
 * optional unlit glow pass, drawn instanced by the decor layer.
 */
import type { BufferGeometry } from "three";
import { box, cone, cyl, dome, ico, lathe, merge, oct, rng, sph, tor, tube, type MAT } from "../kit";

export type Prop = {
  hull: BufferGeometry;
  mat: keyof typeof MAT;
  glow?: BufferGeometry;
  soft?: BufferGeometry;
};

const PI = Math.PI;

/* ------------------------------------------------------------- Mycelion */

/** Giant fungus: bent stalk, broad cap, lit gills and spots. */
export function shroomTall(seed: number): Prop {
  const r = rng(seed);
  const lean = (r() - 0.5) * 0.24;
  const capR = 1.05 + r() * 0.5;
  const top = 3.1 + r() * 0.5;
  const capC = seed % 3 === 0 ? ["#2c2f7a", "#6a59c9"] : seed % 3 === 1 ? ["#1f4a72", "#3fa3c4"] : ["#4a2a78", "#9a5fd0"];
  const hx = lean * 2.6;
  const hull = merge([
    cyl(0.19, 0.3, 1.25, 8, { p: [0, 0.6, 0], c: "#3f6a5c", c2: "#7fae9c" }),
    cyl(0.15, 0.19, 1.15, 8, { p: [lean * 0.7, 1.72, 0], r: [0, 0, -lean], c: "#7fae9c", c2: "#a5cdbb" }),
    cyl(0.12, 0.15, 1.0, 8, { p: [lean * 1.9, top - 0.52, 0], r: [0, 0, -lean * 1.8], c: "#a5cdbb", c2: "#c9e6d8" }),
    cone(0.42, 0.5, 8, { p: [0, 0.2, 0], c: "#2c4a40" }),
    tor(0.21, 0.05, { p: [lean * 1.1, 2.15, 0], r: [PI / 2, 0, 0], c: "#d6eee2" }, 5, 10),
    lathe(
      [
        [0.001, 0.56],
        [0.3, 0.53],
        [0.68, 0.4],
        [0.95, 0.2],
        [1.0, 0.02],
        [0.94, -0.08],
        [0.6, -0.04],
        [0.12, 0.02],
      ],
      14,
      { p: [hx, top, 0], s: [capR, capR * 0.82, capR], r: [0, 0, -lean * 1.2], c: capC[0], c2: capC[1] },
    ),
  ]);
  const spots: BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = r() * PI * 2;
    const rr = (0.25 + r() * 0.6) * capR;
    const y = top + (0.5 - (rr / capR) * (rr / capR) * 0.42) * capR * 0.82;
    spots.push(ico(0.05 + r() * 0.05, 0, { p: [hx + Math.cos(a) * rr, y, Math.sin(a) * rr], c: "#8dfff0" }));
  }
  const glow = merge([...spots, tor(capR * 0.97, 0.022, { p: [hx, top + 0.01, 0], r: [PI / 2, 0, 0], c: "#3fe8c0" }, 4, 22)]);
  const soft = merge([
    tube(capR * 0.9, 0.16, 0.34, 14, { p: [hx, top - 0.2, 0], c: "#35e0c0", c2: "#0c5a50" }),
    cyl(0.6, 1.2, 0.02, 12, { p: [0, 0.03, 0], c: "#1c9a84" }),
  ]);
  return { hull, mat: "flesh", glow, soft };
}

/** Clump of small glowing caps. */
export function shroomCluster(seed: number): Prop {
  const r = rng(seed);
  const warm = seed % 4 === 3;
  const stems: BufferGeometry[] = [];
  const caps: BufferGeometry[] = [];
  const n = 4 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = r() * PI * 2;
    const d = r() * 0.32;
    const h = 0.18 + r() * 0.42;
    const cr = 0.07 + r() * 0.1;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    stems.push(cyl(0.02, 0.035, h, 5, { p: [x, h / 2, z], c: "#5b8576", c2: "#bfe0d0" }));
    caps.push(dome(cr, { p: [x, h, z], s: [1, 0.72, 1], c: warm ? "#ffb060" : "#3fe8c0", c2: warm ? "#fff0c0" : "#c8fff2" }, 8, 4));
  }
  return { hull: merge(stems), mat: "flesh", glow: merge(caps) };
}

/** Swollen pod split by lit seams. */
export function pod(seed: number): Prop {
  const r = rng(seed);
  const s = 0.34 + r() * 0.2;
  const hull = merge([
    ico(s, 1, { p: [0, s * 0.8, 0], s: [1, 1.25, 1], c: "#16382f", c2: "#2f6d58" }),
    cone(s * 0.5, s * 0.7, 6, { p: [0, s * 2.05, 0], c: "#2f6d58" }),
    tor(s * 0.75, s * 0.14, { p: [0, 0.06, 0], r: [PI / 2, 0, 0], c: "#12261f" }, 5, 9),
  ]);
  const slits: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + r();
    slits.push(
      sph(s * 0.22, { p: [Math.cos(a) * s * 0.86, s * 0.85, Math.sin(a) * s * 0.86], s: [0.5, 2.2, 0.5], c: "#d8ff6a" }, 6, 5),
    );
  }
  return { hull, mat: "flesh", glow: merge(slits) };
}

/** Root arching out of the ground and back in. */
export function tendril(seed: number): Prop {
  const r = rng(seed);
  const R = 0.6 + r() * 0.7;
  const hull = merge([
    tor(R, 0.07 + r() * 0.04, { p: [0, -0.1, 0], c: "#1d4034", c2: "#5a9480" }, 6, 16, PI),
    ico(0.14, 0, { p: [R, 0.02, 0], c: "#1d4034" }),
    ico(0.12, 0, { p: [-R, 0.02, 0], c: "#1d4034" }),
  ]);
  const glow = merge([
    ico(0.06, 0, { p: [0, R - 0.02, 0.08], c: "#8dfff0" }),
    ico(0.045, 0, { p: [R * 0.6, R * 0.72, -0.08], c: "#8dfff0" }),
    ico(0.04, 0, { p: [-R * 0.66, R * 0.66, 0.07], c: "#8dfff0" }),
  ]);
  return { hull, mat: "flesh", glow };
}

/** Stand of stiff blades. */
export function blades(seed: number): Prop {
  const r = rng(seed);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = r() * PI * 2;
    const h = 0.3 + r() * 0.5;
    parts.push(
      cone(0.035, h, 4, {
        p: [Math.cos(a) * 0.12, h * 0.45, Math.sin(a) * 0.12],
        r: [Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4],
        c: "#143a2e",
        c2: "#4fd6a8",
      }),
    );
  }
  return { hull: merge(parts), mat: "flesh" };
}

/* ---------------------------------------------------------------- shared */

/** Boulder. Tinted per world. */
export function boulder(seed: number, low: string, high: string): Prop {
  const r = rng(seed);
  const parts: BufferGeometry[] = [];
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const s = 0.3 + r() * 0.4;
    parts.push(
      ico(s, 1, {
        p: [(r() - 0.5) * 0.7, s * 0.35, (r() - 0.5) * 0.7],
        s: [1 + r() * 0.5, 0.6 + r() * 0.5, 1 + r() * 0.4],
        r: [r() * 3, r() * 3, r() * 3],
        c: low,
        c2: high,
      }),
    );
  }
  return { hull: merge(parts), mat: "stone" };
}

/* ---------------------------------------------------------------- Forge */

/** Smokestack with a hot throat. */
export function stack(seed: number): Prop {
  const r = rng(seed);
  const h = 4.6 + r() * 2.6;
  const hull = merge([
    box(1.7, 0.7, 1.7, { p: [0, 0.35, 0], c: "#262322", c2: "#3a3431" }),
    box(1.2, 0.5, 1.2, { p: [0, 0.95, 0], c: "#3a3431" }),
    cyl(0.44, 0.66, h, 12, { p: [0, 1.2 + h / 2, 0], c: "#3c2a22", c2: "#1d1b1b" }),
    tor(0.6, 0.06, { p: [0, 1.2 + h * 0.3, 0], r: [PI / 2, 0, 0], c: "#5a5550" }, 5, 14),
    tor(0.52, 0.06, { p: [0, 1.2 + h * 0.66, 0], r: [PI / 2, 0, 0], c: "#5a5550" }, 5, 14),
    cyl(0.52, 0.5, 0.22, 12, { p: [0, 1.2 + h, 0], c: "#2a2726" }),
    cyl(0.09, 0.09, h * 0.8, 6, { p: [0.62, 1.2 + h * 0.4, 0], c: "#6b665f" }),
    box(0.4, 0.3, 0.5, { p: [0.75, 1.1, 0], c: "#4a443f" }),
  ]);
  const glow = merge([
    cyl(0.4, 0.4, 0.03, 12, { p: [0, 1.33 + h, 0], c: "#ff7a22" }),
    box(0.2, 0.08, 0.02, { p: [0, 0.62, 0.86], c: "#ffb060" }),
    box(0.02, 0.08, 0.2, { p: [0.86, 0.62, 0], c: "#ffb060" }),
  ]);
  const soft = merge([tube(0.2, 0.42, 1.3, 10, { p: [0, 1.95 + h, 0], c: "#ff5a12", c2: "#1a0600" })]);
  return { hull, mat: "metal", glow, soft };
}

/** Pressure tank on saddles. */
export function tank(seed: number): Prop {
  const r = rng(seed);
  const len = 2.0 + r() * 1.2;
  const rad = 0.55 + r() * 0.2;
  const hull = merge([
    cyl(rad, rad, len, 12, { p: [0, rad + 0.35, 0], r: [0, 0, PI / 2], c: "#8c8a88", c2: "#5d4436" }),
    sph(rad, { p: [len / 2, rad + 0.35, 0], s: [0.45, 1, 1], c: "#77726c" }, 12, 8),
    sph(rad, { p: [-len / 2, rad + 0.35, 0], s: [0.45, 1, 1], c: "#77726c" }, 12, 8),
    box(0.22, 0.5, rad * 1.9, { p: [len * 0.3, 0.25, 0], c: "#2c2a29" }),
    box(0.22, 0.5, rad * 1.9, { p: [-len * 0.3, 0.25, 0], c: "#2c2a29" }),
    tor(rad + 0.02, 0.035, { p: [len * 0.12, rad + 0.35, 0], r: [0, PI / 2, 0], c: "#3a3633" }, 4, 14),
    tor(rad + 0.02, 0.035, { p: [-len * 0.2, rad + 0.35, 0], r: [0, PI / 2, 0], c: "#3a3633" }, 4, 14),
    cyl(0.07, 0.07, 0.4, 6, { p: [0, rad * 2 + 0.5, 0], c: "#55504b" }),
    cyl(0.14, 0.14, 0.05, 8, { p: [0, rad * 2 + 0.72, 0], c: "#b5482a" }),
  ]);
  const glow = merge([box(0.3, 0.07, 0.02, { p: [0.2, rad + 0.4, rad + 0.01], c: "#ff9a3a" })]);
  return { hull, mat: "metal", glow };
}

/** Lattice mast with a beacon. */
export function pylon(seed: number): Prop {
  const r = rng(seed);
  const h = 2.6 + r() * 1.6;
  const legs: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    const x = Math.cos(a);
    const z = Math.sin(a);
    legs.push(box(0.06, h, 0.06, { p: [x * 0.22, h / 2, z * 0.22], r: [z * 0.09, 0, -x * 0.09], c: "#4b4744", c2: "#6e6862" }));
  }
  const hull = merge([
    ...legs,
    box(0.62, 0.04, 0.04, { p: [0, h * 0.35, 0.2], c: "#5a5550" }),
    box(0.62, 0.04, 0.04, { p: [0, h * 0.35, -0.2], c: "#5a5550" }),
    box(0.04, 0.04, 0.5, { p: [0.2, h * 0.62, 0], c: "#5a5550" }),
    box(0.04, 0.04, 0.5, { p: [-0.2, h * 0.62, 0], c: "#5a5550" }),
    box(0.36, 0.1, 0.36, { p: [0, h, 0], c: "#2e2b2a" }),
    box(1.1, 0.05, 0.08, { p: [0, h * 0.86, 0], c: "#3d3936" }),
    cyl(0.03, 0.03, 0.5, 5, { p: [0, h + 0.3, 0], c: "#77726c" }),
  ]);
  const glow = merge([
    ico(0.07, 0, { p: [0, h + 0.6, 0], c: "#ff3a2a" }),
    box(0.06, 0.04, 0.06, { p: [0.52, h * 0.86, 0], c: "#ffb060" }),
    box(0.06, 0.04, 0.06, { p: [-0.52, h * 0.86, 0], c: "#ffb060" }),
  ]);
  return { hull, mat: "metal", glow };
}

/** Squat plant housing with lit vents. */
export function machine(seed: number): Prop {
  const r = rng(seed);
  const w = 1.1 + r() * 0.9;
  const h = 0.8 + r() * 0.9;
  const d = 0.9 + r() * 0.6;
  const hull = merge([
    box(w, h, d, { p: [0, h / 2, 0], c: "#232120", c2: "#4a4038" }),
    box(w * 0.7, 0.16, d * 0.7, { p: [0, h + 0.08, 0], c: "#35312e" }),
    box(w + 0.08, 0.08, d + 0.08, { p: [0, 0.04, 0], c: "#151413" }),
    cyl(0.12, 0.14, 0.7, 8, { p: [w * 0.28, h + 0.45, d * 0.2], c: "#55504b" }),
    cyl(0.08, 0.1, 0.45, 8, { p: [-w * 0.25, h + 0.35, -d * 0.2], c: "#55504b" }),
    box(w * 0.5, 0.06, 0.04, { p: [0, h * 0.75, d / 2 + 0.02], c: "#6b665f" }),
    box(0.3, 0.36, 0.3, { p: [-w * 0.5 - 0.1, 0.2, 0], c: "#6a3a26" }),
  ]);
  const glow = merge([
    box(w * 0.42, 0.06, 0.02, { p: [0, h * 0.52, d / 2 + 0.012], c: "#ff8a2a" }),
    box(w * 0.42, 0.06, 0.02, { p: [0, h * 0.36, d / 2 + 0.012], c: "#ff6a1a" }),
    box(0.02, 0.1, d * 0.4, { p: [w / 2 + 0.012, h * 0.5, 0], c: "#ffb060" }),
    cyl(0.07, 0.07, 0.02, 8, { p: [w * 0.28, h + 0.81, d * 0.2], c: "#ff5a12" }),
  ]);
  return { hull, mat: "metal", glow };
}

/** Pipe run on trestles. */
export function pipeRun(seed: number): Prop {
  const r = rng(seed);
  const len = 3 + r() * 3;
  const y = 0.5 + r() * 0.5;
  const parts: BufferGeometry[] = [
    cyl(0.16, 0.16, len, 8, { p: [0, y, 0], r: [0, 0, PI / 2], c: "#6a4a3a", c2: "#8a8580" }),
    cyl(0.09, 0.09, len, 6, { p: [0, y + 0.02, 0.3], r: [0, 0, PI / 2], c: "#4a4744" }),
  ];
  const n = Math.max(2, Math.round(len / 1.4));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + ((i + 0.5) / n) * len;
    parts.push(box(0.12, y, 0.6, { p: [x, y / 2, 0.12], c: "#2a2726" }));
    parts.push(tor(0.18, 0.035, { p: [x + 0.3, y, 0], r: [0, PI / 2, 0], c: "#3a3633" }, 4, 10));
  }
  const glow = merge([box(0.5, 0.03, 0.03, { p: [len * 0.2, y + 0.17, 0], c: "#ff7a22" })]);
  return { hull: merge(parts), mat: "metal", glow };
}

/** Slag heap with embers still lit in it. */
export function slag(seed: number): Prop {
  const r = rng(seed);
  const rocks: BufferGeometry[] = [];
  const embers: BufferGeometry[] = [];
  const n = 2 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const s = 0.28 + r() * 0.42;
    const x = (r() - 0.5) * 0.9;
    const z = (r() - 0.5) * 0.9;
    rocks.push(ico(s, 0, { p: [x, s * 0.3, z], s: [1.2, 0.7, 1], r: [r() * 3, r() * 3, r() * 3], c: "#100d0c", c2: "#3a2a22" }));
    if (r() > 0.4) embers.push(ico(s * 0.22, 0, { p: [x + s * 0.3, s * 0.42, z + s * 0.2], c: "#ff6a1a" }));
  }
  return { hull: merge(rocks), mat: "stone", glow: embers.length ? merge(embers) : undefined };
}

/** Great cog, meant to be half sunk and turned slowly. */
export function gear(): Prop {
  const teeth: BufferGeometry[] = [];
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2;
    teeth.push(box(0.55, 0.5, 0.42, { p: [Math.cos(a) * 2.25, 0, Math.sin(a) * 2.25], r: [0, -a, 0], c: "#3d3835" }));
  }
  const spokes: BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    spokes.push(box(1.5, 0.12, 0.3, { p: [Math.cos(a) * 1.05, 0.3, Math.sin(a) * 1.05], r: [0, -a, 0], c: "#4a4440" }));
  }
  const hull = merge([
    ...teeth,
    ...spokes,
    cyl(2.05, 2.05, 0.5, 28, { c: "#2e2a28" }),
    cyl(1.62, 1.62, 0.56, 24, { c: "#1c1a19" }),
    cyl(0.5, 0.5, 0.8, 12, { c: "#5a534d" }),
  ]);
  const glow = merge([tor(0.34, 0.03, { p: [0, 0.36, 0], r: [PI / 2, 0, 0], c: "#ff8a2a" }, 4, 16)]);
  return { hull, mat: "metal", glow };
}

/** Foundry hall: the landmark on the Forge skyline. */
export function foundry(seed: number): Prop {
  const r = rng(seed);
  const w = 5 + r() * 2;
  const hull = merge([
    box(w, 2.6, 3.4, { p: [0, 1.3, 0], c: "#1b1918", c2: "#3a322d" }),
    box(w * 0.6, 1.4, 2.6, { p: [-w * 0.1, 3.3, 0], c: "#2a2624", c2: "#453c36" }),
    box(w + 0.3, 0.2, 3.7, { p: [0, 2.65, 0], c: "#4a443f" }),
    cyl(0.5, 0.62, 4.4, 10, { p: [w * 0.32, 4.6, -0.6], c: "#3c2a22", c2: "#1d1b1b" }),
    cyl(0.36, 0.46, 3.2, 10, { p: [w * 0.32, 4.1, 0.8], c: "#3c2a22", c2: "#1d1b1b" }),
    cyl(0.9, 0.9, 1.5, 12, { p: [-w * 0.38, 4.8, 0.4], c: "#77726c", c2: "#5d4436" }),
    dome(0.9, { p: [-w * 0.38, 5.55, 0.4], c: "#77726c" }),
    box(0.3, 2.6, 0.3, { p: [w / 2 + 0.2, 1.3, 1.2], c: "#55504b" }),
    box(0.3, 2.6, 0.3, { p: [w / 2 + 0.2, 1.3, -1.2], c: "#55504b" }),
    box(1.8, 0.16, 0.16, { p: [w / 2 + 0.9, 2.5, 1.2], c: "#6b665f" }),
  ]);
  const windows: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    windows.push(box(0.36, 0.5, 0.03, { p: [-w * 0.4 + i * (w * 0.16), 1.55, 1.715], c: i % 3 === 1 ? "#ffcf8a" : "#ff8a2a" }));
  }
  const glow = merge([
    ...windows,
    box(1.5, 1.3, 0.03, { p: [w * 0.1, 0.66, 1.72], c: "#ff6a12" }),
    cyl(0.44, 0.44, 0.03, 10, { p: [w * 0.32, 6.82, -0.6], c: "#ff7a22" }),
    cyl(0.3, 0.3, 0.03, 10, { p: [w * 0.32, 5.72, 0.8], c: "#ff7a22" }),
    box(w * 0.5, 0.05, 0.03, { p: [-w * 0.1, 3.9, 1.31], c: "#ffb060" }),
  ]);
  const soft = merge([
    tube(0.25, 0.5, 1.6, 10, { p: [w * 0.32, 7.6, -0.6], c: "#ff5a12", c2: "#1a0600" }),
    box(2.2, 0.02, 1.6, { p: [w * 0.1, 0.04, 2.6], c: "#ff6a12" }),
  ]);
  return { hull, mat: "metal", glow, soft };
}

/* ---------------------------------------------------------------- Aegis */

/** Spray of rift crystal on a rock foot. */
export function crystals(seed: number): Prop {
  const r = rng(seed);
  const rocks: BufferGeometry[] = [];
  const gems: BufferGeometry[] = [];
  const n = 3 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const a = r() * PI * 2;
    const d = r() * 0.3;
    const h = 0.5 + r() * 1.3;
    const w = 0.08 + r() * 0.11;
    const tilt = 0.12 + r() * 0.5;
    const rot: [number, number, number] = [Math.sin(a) * tilt, 0, -Math.cos(a) * tilt];
    const px = Math.cos(a) * d;
    const pz = Math.sin(a) * d;
    gems.push(cyl(w * 0.55, w, h, 6, { p: [px + rot[2] * -h * 0.45, h * 0.46, pz + rot[0] * h * 0.45], r: rot, c: "#0b4a7a", c2: "#7af0ff" }));
    gems.push(
      cone(w * 0.55, w * 1.6, 6, {
        p: [px + rot[2] * -(h + w * 0.8) * 0.9, h * 0.92 + w * 0.7, pz + rot[0] * (h + w * 0.8) * 0.9],
        r: rot,
        c: "#bdf8ff",
      }),
    );
  }
  for (let i = 0; i < 3; i++) {
    rocks.push(ico(0.26 + r() * 0.16, 0, { p: [(r() - 0.5) * 0.6, 0.1, (r() - 0.5) * 0.6], s: [1.2, 0.6, 1], r: [r() * 3, r() * 3, 0], c: "#252d38", c2: "#4c5a6a" }));
  }
  return { hull: merge(rocks), mat: "stone", glow: merge(gems) };
}

/** Standing stone cut with lit channels. */
export function monolith(seed: number): Prop {
  const r = rng(seed);
  const h = 2.6 + r() * 2.8;
  const w = 0.5 + r() * 0.3;
  const hull = merge([
    cyl(w * 0.72, w, h, 4, { p: [0, h / 2, 0], r: [0, PI / 4, 0], s: [1, 1, 0.62], c: "#252c36", c2: "#56657a" }),
    box(w * 1.9, 0.3, w * 1.4, { p: [0, 0.15, 0], c: "#1c222a" }),
    box(w * 1.0, 0.24, w * 0.7, { p: [w * 0.12, h + 0.1, 0], r: [0, 0.3, 0.12], c: "#56657a" }),
    ico(0.24, 0, { p: [w * 1.3, 0.14, 0.3], s: [1.3, 0.6, 1], c: "#2c3440" }),
  ]);
  const runes: BufferGeometry[] = [];
  const n = 3 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const y = h * (0.2 + (i / n) * 0.62);
    const ww = w * (0.5 - (y / h) * 0.14);
    runes.push(box(ww, 0.035, 0.02, { p: [0, y, w * 0.43 * (1 - (y / h) * 0.26) + 0.012], c: "#58e2ff" }));
    if (i % 2 === 0) runes.push(box(0.035, h * 0.1, 0.02, { p: [ww * 0.3, y + h * 0.05, w * 0.43 * (1 - (y / h) * 0.26) + 0.012], c: "#58e2ff" }));
  }
  return { hull, mat: "stone", glow: merge(runes) };
}

/** Machine rib breaking the surface, overgrown at the foot. */
export function rib(seed: number): Prop {
  const r = rng(seed);
  const R = 1.5 + r() * 1.4;
  const parts: BufferGeometry[] = [tor(R, 0.14, { p: [0, -0.2, 0], c: "#5c6875", c2: "#b3c0cc" }, 6, 18, PI)];
  for (let i = 1; i < 6; i++) {
    const a = (i / 6) * PI;
    parts.push(box(0.4, 0.2, 0.34, { p: [Math.cos(a) * R, Math.sin(a) * R - 0.2, 0], r: [0, 0, a + PI / 2], c: "#7c8996" }));
  }
  parts.push(ico(0.36, 1, { p: [R, 0.08, 0.1], s: [1.3, 0.8, 1.2], c: "#33224a", c2: "#5a3d7a" }));
  parts.push(ico(0.3, 1, { p: [-R, 0.06, -0.1], s: [1.2, 0.7, 1.3], c: "#33224a", c2: "#5a3d7a" }));
  const glow = merge([
    box(0.08, 0.05, 0.36, { p: [0, R - 0.08, 0], c: "#58e2ff" }),
    ico(0.07, 0, { p: [R + 0.1, 0.34, 0.22], c: "#c98cff" }),
    ico(0.06, 0, { p: [-R - 0.14, 0.26, -0.2], c: "#c98cff" }),
  ]);
  return { hull: merge(parts), mat: "armor", glow };
}

/** Rock torn loose and held up by the rift. */
export function shard(seed: number): Prop {
  const r = rng(seed);
  const s = 0.5 + r() * 0.7;
  const hull = merge([
    oct(s, { s: [0.8 + r() * 0.4, 1.5 + r() * 0.6, 0.7 + r() * 0.4], r: [r() * 0.4, r() * 3, r() * 0.4], c: "#1d242d", c2: "#5a6a7d" }),
    ico(s * 0.4, 0, { p: [s * 0.5, s * 0.3, 0.1], c: "#3a4654" }),
  ]);
  const glow = merge([oct(s * 0.2, { p: [0, -s * 1.5, 0], s: [0.7, 1.8, 0.7], c: "#58e2ff" })]);
  const soft = merge([cone(s * 0.42, s * 1.5, 8, { p: [0, -s * 2.0, 0], r: [PI, 0, 0], c: "#0a3c5a", c2: "#58e2ff" })]);
  return { hull, mat: "stone", glow, soft };
}

/** Broken paving slab. */
export function slab(seed: number): Prop {
  const r = rng(seed);
  const parts: BufferGeometry[] = [];
  const n = 2 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    parts.push(
      box(0.7 + r() * 0.8, 0.16 + r() * 0.16, 0.6 + r() * 0.6, {
        p: [(r() - 0.5) * 0.9, 0.12 + i * 0.1, (r() - 0.5) * 0.9],
        r: [(r() - 0.5) * 0.5, r() * 3, (r() - 0.5) * 0.4],
        c: "#2a323c",
        c2: "#62707f",
      }),
    );
  }
  return { hull: merge(parts), mat: "stone" };
}

/** Flesh that has taken root in the machinery. */
export function growth(seed: number): Prop {
  const r = rng(seed);
  const parts: BufferGeometry[] = [ico(0.3, 1, { p: [0, 0.14, 0], s: [1.3, 0.6, 1.2], c: "#2a1c40", c2: "#5a3d7a" })];
  const tips: BufferGeometry[] = [];
  const n = 3 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = r() * PI * 2;
    const h = 0.4 + r() * 0.7;
    const lean = 0.2 + r() * 0.4;
    parts.push(
      cone(0.07, h, 5, {
        p: [Math.cos(a) * 0.2, h * 0.5, Math.sin(a) * 0.2],
        r: [Math.sin(a) * lean, 0, -Math.cos(a) * lean],
        c: "#3d2a5c",
        c2: "#8a62b8",
      }),
    );
    tips.push(ico(0.045, 0, { p: [Math.cos(a) * (0.2 + lean * h * 0.5), h * 0.96, Math.sin(a) * (0.2 + lean * h * 0.5)], c: "#e0b0ff" }));
  }
  return { hull: merge(parts), mat: "flesh", glow: merge(tips) };
}

/** Half-buried gate ruin: the landmark on the Aegis skyline. */
export function ruinArch(seed: number): Prop {
  const r = rng(seed);
  const R = 3.4 + r() * 1.2;
  const blocks: BufferGeometry[] = [];
  const n = 11;
  for (let i = 0; i <= n; i++) {
    if (seed % 2 === 0 && (i === 7 || i === 8)) continue;
    const a = (i / n) * PI;
    blocks.push(
      box(1.0, 0.95, 0.9, {
        p: [Math.cos(a) * R, Math.sin(a) * R, 0],
        r: [0, 0, a + PI / 2],
        c: i % 2 ? "#2a323c" : "#3d4856",
        c2: "#62707f",
      }),
    );
  }
  blocks.push(box(1.5, 0.7, 1.4, { p: [R, 0.2, 0], c: "#1c222a" }));
  blocks.push(box(1.5, 0.7, 1.4, { p: [-R, 0.2, 0], c: "#1c222a" }));
  const lines: BufferGeometry[] = [tor(R - 0.52, 0.03, { c: "#58e2ff" }, 4, 28, PI)];
  return { hull: merge(blocks), mat: "stone", glow: merge(lines) };
}
