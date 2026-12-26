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
    sunPower: 2.3,
    haze: "#0d2a26",
    fog: 0.0125,
    skyTop: "#020807",
    hemiSky: "#6fd0b8",
    hemiGround: "#06130f",
    hemiPower: 0.85,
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
    road: "#0b1f1a",
    kerb: "#1a3a30",
    bloom: 0.62,
  },
  forge: {
    sun: [0.5, 0.5, 0.46],
    sunColor: "#ffd9b0",
    sunPower: 2.5,
    haze: "#2a130b",
    fog: 0.0135,
    skyTop: "#080403",
    hemiSky: "#d99a78",
    hemiGround: "#170a06",
    hemiPower: 0.8,
    rim: "#ff7a36",
    accent: "#ff8a3a",
    core: "#ffb36a",
    groundTint: "#e6d6c8",
    groundFar: "#8a6a58",
    vein: "#ff6a1c",
    veinPower: 0.0,
    liquid: "#ff7a1e",
    liquidDeep: "#3a0c02",
    liquidLevel: -0.7,
    road: "#17120f",
    kerb: "#3a302a",
    bloom: 0.58,
  },
  aegis: {
    sun: [0.46, 0.6, 0.5],
    sunColor: "#e2eeff",
    sunPower: 2.35,
    haze: "#101c2a",
    fog: 0.012,
    skyTop: "#03060b",
    hemiSky: "#8fb4dc",
    hemiGround: "#080c12",
    hemiPower: 0.85,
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
    road: "#0d141c",
    kerb: "#27323f",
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
  planet: (id: MapId) => `/textures/${id}-planet.jpg`,
  sky: (id: MapId) => `/textures/${id}-sky.jpg`,
  ground: (id: MapId) => `/textures/${id}-ground.jpg`,
};
