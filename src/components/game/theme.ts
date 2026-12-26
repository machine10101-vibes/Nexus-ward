import { Color } from "three";
import { stageOf } from "@/game/stages";
import { asset } from "@/lib/asset";
import type { Faction, MapId } from "@/game/types";

/** Look of each world: light, air, ground and the colours its props glow in. */
export type WorldLook = {
  /** Direction towards the sun, battle scene. */
  sun: [number, number, number];
  sunColor: string;
  sunPower: number;
  /** Horizon haze; also the fog colour so terrain melts into the sky. */
  haze: string;
  fog: number;
  skyTop: string;
  hemiSky: string;
  hemiGround: string;
  hemiPower: number;
  rim: string;
  /** Energy colour of the world: path, pads, pools, drifting motes. */
  accent: string;
  /** Colour of the nexus core the player defends. */
  core: string;
  /** Tint multiplied over the ground texture. */
  groundTint: string;
  /** Ground tint far from the arena. */
  groundFar: string;
  /** Colour of veins that glow in the ground, and how strongly. */
  vein: string;
  veinPower: number;
  /** What fills the low ground: bioluminescent water, slag, rift light. */
  liquid: string;
  liquidDeep: string;
  liquidLevel: number;
  /** Path deck and kerb. */
  road: string;
  kerb: string;
  bloom: number;
};

export const LOOK: Record<MapId, WorldLook> = {
  mycelion: {
    sun: [0.52, 0.62, 0.42],
    sunColor: "#d6fff0",
    sunPower: 3.3,
    haze: "#0d2a26",
    fog: 0.0125,
    skyTop: "#020807",
    hemiSky: "#6fd0b8",
    hemiGround: "#06130f",
    hemiPower: 1.8,
    rim: "#39e6c0",
    accent: "#3fe8c0",
    core: "#58f2cf",
    groundTint: "#c9f0d8",
    groundFar: "#5aa890",
    vein: "#42ffd9",
    veinPower: 1.5,
    liquid: "#34f0d0",
    liquidDeep: "#04302c",
    liquidLevel: -0.85,
    road: "#2c5447",
    kerb: "#5a9a84",
    bloom: 0.62,
  },
  forge: {
    sun: [0.5, 0.5, 0.46],
    sunColor: "#ffd9b0",
    sunPower: 4.3,
    haze: "#2a130b",
    fog: 0.0135,
    skyTop: "#080403",
    hemiSky: "#f2c3a4",
    hemiGround: "#3a1c10",
    hemiPower: 2.7,
    rim: "#ff7a36",
    accent: "#ff8a3a",
    core: "#ffb36a",
    groundTint: "#fff2e6",
    groundFar: "#8a6a58",
    vein: "#ff6a1c",
    veinPower: 0.0,
    liquid: "#ff7a1e",
    liquidDeep: "#3a0c02",
    liquidLevel: -0.7,
    road: "#5a463a",
    kerb: "#96755a",
    bloom: 0.58,
  },
  aegis: {
    sun: [0.46, 0.6, 0.5],
    sunColor: "#e2eeff",
    sunPower: 3.1,
    haze: "#101c2a",
    fog: 0.012,
    skyTop: "#03060b",
    hemiSky: "#8fb4dc",
    hemiGround: "#080c12",
    hemiPower: 1.6,
    rim: "#5fd8ff",
    accent: "#58e2ff",
    core: "#9be9ff",
    groundTint: "#d5e2ee",
    groundFar: "#6c8196",
    vein: "#49e8ff",
    veinPower: 1.25,
    liquid: "#57dcff",
    liquidDeep: "#06182c",
    liquidLevel: -1.1,
    road: "#33465c",
    kerb: "#7c9cc0",
    bloom: 0.6,
  },
};

/** Hostile palette per kingdom: shell, flesh and the colour their lights burn. */
export const FACTION_LOOK: Record<Faction, { glow: string; mark: string }> = {
  organic: { glow: "#d4ff5c", mark: "#e0527a" },
  mech: { glow: "#ff5a36", mark: "#ff7a45" },
  hybrid: { glow: "#c98cff", mark: "#a97bff" },
};

export const TEXTURES = {
  planet: (id: MapId) => asset(`/textures/${id}-planet.jpg`),
  sky: (id: MapId) => asset(`/textures/${id}-sky.jpg`),
  ground: (id: MapId) => asset(`/textures/${id}-ground.jpg`),
};

/** A world's look as it stands on one stratum. */
export type StageLook = WorldLook & {
  /** Hill height and which stretch of the planet this is. */
  relief: number;
  phase: number;
  /** How crowded the scenery is, and how thick the air. */
  decor: number;
  mist: number;
  mistColor: string;
};

const _a = new Color();
const _b = new Color();

const mixHex = (a: string, b: string, k: number) => `#${_a.set(a).lerp(_b.set(b), k).getHexString()}`;

/** Shift a tint the way a stratum's ground shifts from the baseline stratum. */
function shiftTint(base: string, to: string, from: string) {
  _a.set(to);
  _b.set(from);
  const k = (x: number, y: number) => Math.min(1.3, Math.max(0.5, Math.sqrt(x / Math.max(1e-4, y))));
  const r = k(_a.r, _b.r);
  const g = k(_a.g, _b.g);
  const b = k(_a.b, _b.b);
  _a.set(base);
  _a.r *= r;
  _a.g *= g;
  _a.b *= b;
  return `#${_a.getHexString()}`;
}

const cache = new Map<string, StageLook>();

/** Stratum II is the look as authored; the others move away from it. */
export function stageLook(id: MapId, stage: number): StageLook {
  const key = `${id}:${stage}`;
  let out = cache.get(key);
  if (out) return out;
  const base = LOOK[id];
  const s = stageOf(id, stage);
  const ref = stageOf(id, 1);
  const k = s.name === ref.name ? 0 : 0.5;
  out = {
    ...base,
    haze: mixHex(base.haze, s.fog, k),
    skyTop: mixHex(base.skyTop, s.sky, k),
    fog: base.fog / s.fogMul,
    sunPower: base.sunPower * s.key,
    hemiPower: base.hemiPower * s.ambient,
    groundTint: shiftTint(base.groundTint, s.groundTint, ref.groundTint),
    groundFar: shiftTint(base.groundFar, s.hillTint, ref.hillTint),
    veinPower: base.veinPower * s.vein,
    relief: s.relief,
    phase: s.phase,
    decor: s.decor,
    mist: s.mist,
    mistColor: s.mistColor,
  };
  cache.set(key, out);
  return out;
}
