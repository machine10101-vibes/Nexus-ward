import type { EnemyId, MapId } from "./types";

/** Strata on every planet. Index 0 is the calmest ground; the last is the heart. */
export const STAGE_RANK = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV"] as const;
export const STAGE_COUNT = STAGE_RANK.length;

export type StageDef = {
  name: string;
  escort?: { enemy: EnemyId; waves: number[]; count: number; delay: number };
  reinforcement?: { enemy: EnemyId; waves: number[]; count: number; delay: number };
  /** One line under the name on the stratum card. */
  place: string;
  blurb: string;
  /** Host health, on top of the usual per-wave growth. */
  hp: number;
  /** Movement speed. */
  speed: number;
  /** Flat plate added to every host. */
  armor: number;
  /** Pack size after the usual inflation. Below 1 thins a wave. */
  pack: number;
  /** Spawn spacing. Below 1 means the wave arrives sooner. */
  rush: number;
  /** Kill pay. It climbs, and it does not keep up with vitality. */
  pay: number;
  gold: number;
  lives: number;
  /** Pulled off the 5-incursion gate cadence. Higher strata open lanes sooner. */
  gatePull: number;
  /** Lane wander. Later strata bend harder. */
  wobble: number;
  /** Mixed into the field roll so the roads are not the stratum below. */
  seed: number;
  /** Hill height. The skyline grows with the stratum. */
  relief: number;
  /** Shifts the ridge noise so each stratum is a different stretch of planet. */
  phase: number;
  fog: string;
  sky: string;
  /** Scales fog distances. Lower is a closer horizon. */
  fogMul: number;
  ambient: number;
  key: number;
  /** Ground-shader life. Hills use this; the arena uses a fraction of it. */
  life: number;
  /** Vein, crack, and glint frequency. 1 matches the first audited ground. */
  vein: number;
  groundTint: string;
  hillTint: string;
  mist: number;
  mistColor: string;
  decor: number;
  /** Added to the battle grade. */
  gradeSat: number;
  gradeContrast: number;
};

const CLIMB = [
  { hp: 0.9, speed: 0.94, armor: 0, pack: 0.9, rush: 1.1, pay: 1, gold: 280, lives: 22, gatePull: 0, wobble: 0.72, relief: 0.78, life: 0.42, vein: 0.62, mist: 0.65, decor: 0.75, gradeSat: -0.04, gradeContrast: 0.04, fogMul: 1.18, ambient: 1.14, key: 1.06 },
  { hp: 1, speed: 1, armor: 0, pack: 1, rush: 1, pay: 1, gold: 230, lives: 20, gatePull: 0, wobble: 1, relief: 1, life: 1, vein: 1, mist: 1, decor: 1, gradeSat: 0, gradeContrast: 0.14, fogMul: 1, ambient: 1, key: 1 },
  { hp: 1.32, speed: 1.1, armor: 2, pack: 1.18, rush: 0.86, pay: 1.08, gold: 250, lives: 17, gatePull: 1, wobble: 1.22, relief: 1.28, life: 1.35, vein: 1.45, mist: 1.35, decor: 1.25, gradeSat: 0.06, gradeContrast: 0.2, fogMul: 0.82, ambient: 0.86, key: 0.9 },
  { hp: 1.7, speed: 1.2, armor: 4, pack: 1.36, rush: 0.74, pay: 1.14, gold: 280, lives: 14, gatePull: 2, wobble: 1.48, relief: 1.62, life: 1.8, vein: 2, mist: 1.7, decor: 1.5, gradeSat: 0.1, gradeContrast: 0.28, fogMul: 0.68, ambient: 0.72, key: 0.78 },
] as const;

function stratum(
  index: number,
  copy: Pick<StageDef, "name" | "place" | "blurb" | "fog" | "sky" | "groundTint" | "hillTint" | "mistColor">,
  phase: number,
  seed: number,
): StageDef {
  return { ...CLIMB[index], ...copy, phase, seed };
}

// Each outer stratum keeps its own routes across retries. Specialist packs arrive
// at different points in the original twenty-wave script, including boss escorts.
function front(
  index: number, seed: number, name: string, place: string, blurb: string,
  enemy: EnemyId, waves: number[], count: number, delay: number,
  fog: string, groundTint: string, mistColor: string,
): StageDef {
  const rank = index - 4;
  return {
    ...CLIMB[3], name, place, blurb, seed, phase: seed * 0.071,
    hp: 1.75 + rank * 0.08, speed: 1.2 + rank * 0.02, armor: 4 + Math.floor(rank / 2),
    pack: 1.36 + rank * 0.02, rush: 0.75 - rank * 0.015, pay: 1.17 + rank * 0.025,
    gold: 345 + rank * 25, lives: 15 - rank, wobble: 1.1 + rank * 0.12,
    relief: 1.2 + rank * 0.15, decor: 1.25, key: 1.08, ambient: 1,
    vein: 1.3 + rank * 0.18, fogMul: 0.94, mist: 1.2, gradeContrast: 0.16,
    fog, sky: fog, groundTint, hillTint: groundTint, mistColor,
    reinforcement: { enemy, waves, count, delay },
  };
}

// Deep routes alternate two attack groups. Their last packs converge on wave 20.
function deep(
  index: number, seed: number, name: string, place: string, blurb: string,
  first: EnemyId, second: EnemyId, waves: number[], patrol: number[],
  fog: string, ground: string, mist: string,
): StageDef {
  const n = index - 9;
  const base = front(index, seed, name, place, blurb, first, waves, n % 2 ? 3 : 2, 1, fog, ground, mist);
  return {
    ...base,
    hp: 2.13 + n * 0.085, armor: 6 + Math.floor((n + 1) / 2),
    speed: 1.28 + n * 0.015, rush: 0.69 - n * 0.012, pack: 1.44 + n * 0.015,
    lives: 12 - n, gold: 480 + n * 30, pay: 1.32 + n * 0.025,
    wobble: [1.26, 1.65, 1.48, 1.74, 1.55][n], relief: 1.45 + n * 0.11,
    vein: 1.65 + n * 0.14, fogMul: 1.06, hillTint: mist,
    escort: { enemy: second, waves: patrol, count: n >= 3 ? 3 : 2, delay: 5 },
  };
}

export const STAGES: Record<MapId, StageDef[]> = {
  mycelion: [
    stratum(0, {
      name: "Spore Meadow",
      place: "Open caps, thin mist",
      blurb: "The swarm is young here. Lanes run straighter, packs are thin, and the veins are only just awake.",
      fog: "#16382c",
      sky: "#10241c",
      groundTint: "#d7f3e4",
      hillTint: "#c5e6d4",
      mistColor: "#d8ffe8",
    }, 2.2, 1101),
    stratum(1, {
      name: "Marrow Canyon",
      place: "The lattice as first held",
      blurb: "Cuts in the marrow and a working glow. This is the Mycelion line the ward was built against.",
      fog: "#081411",
      sky: "#050d0b",
      groundTint: "#e8e4dc",
      hillTint: "#f2f4f1",
      mistColor: "#6fe8c0",
    }, 0, 1202),
    stratum(2, {
      name: "Bloom Mire",
      place: "Standing water, heavy spores",
      blurb: "The ground drinks light. Fog sits low, packs overlap, and new gates open a wave early.",
      fog: "#0a1c14",
      sky: "#07140f",
      groundTint: "#8fbfa4",
      hillTint: "#6a9a7c",
      mistColor: "#3a8a5c",
    }, 11.4, 1303),
    stratum(3, {
      name: "Heart Lattice",
      place: "The core's own light",
      blurb: "Hosts come plated and fast, from more gates, sooner. The veins never go dark.",
      fog: "#04110c",
      sky: "#030a08",
      groundTint: "#4d7a62",
      hillTint: "#2f4e3e",
      mistColor: "#c6ff6a",
    }, 23.7, 1404),
    front(4, 1505, "Canopy Drift", "Suspended gardens", "Spores follow the ground rush. Cover the inner bends with flak.", "spore", [3, 8, 14, 18], 4, 5, "#183744", "#8fcbd6", "#79fffd"),
    front(5, 1606, "Rootbound Vault", "Buried nurseries", "Husks lead the assault. Place bore batteries along the straightaways.", "husk", [4, 7, 12, 17], 3, 0, "#302317", "#dfae79", "#ffcc72"),
    front(6, 1707, "Briar Divide", "Thorn thickets", "Thorns join the second rank. Concentrate fire at the crossroads.", "thorn", [5, 9, 13, 19], 3, 2, "#33142d", "#e09bc5", "#ff87cb"),
    front(7, 1808, "Ghost Orchard", "Twilight groves", "Shades slip behind the front line. Keep a second defense near the core.", "shade", [6, 10, 14, 18], 2, 4, "#20214a", "#a49ae6", "#bba3ff"),
    front(8, 1909, "Crown of Spores", "High canopy", "Blooms escort the last bosses. Keep anti-air coverage on every approach.", "bloom", [5, 10, 15, 20], 4, 1, "#183e27", "#b4ed70", "#e4ff76"),
    deep(9, 11010, "Amber Delta", "Resin shoals", "Husks shield the front. Keep flak near the fork for late spores.", "husk", "spore", [3, 7, 12, 20], [6, 10, 16, 20], "#40291c", "#fdd18c", "#ffe39d"),
    deep(10, 11111, "Briar Observatory", "Thorn terraces", "Thorns draw fire while shades take the bend. Guard the return lane.", "thorn", "shade", [4, 8, 13, 20], [6, 11, 17, 20], "#3b1d41", "#e990d0", "#fcaff5"),
    deep(11, 11250, "Lantern Fen", "Glowing wetlands", "Airborne blooms arrive early. Leave room for a second ground battery.", "bloom", "myrmidon", [5, 9, 14, 20], [6, 10, 18, 20], "#093c39", "#70e6bd", "#b3ffd5"),
    deep(12, 11313, "Saltwood Basin", "Petrified forest", "Split the brood away from the keep. Watch for a second wave of husks.", "brood", "husk", [3, 7, 12, 20], [6, 11, 16, 20], "#323e47", "#b7d8ff", "#cbe8fa"),
    deep(13, 11414, "The Last Seed", "Heartwood crown", "Concentrate fire on myrmidons. The final bloom flight joins the boss.", "myrmidon", "bloom", [4, 8, 13, 20], [6, 10, 17, 20], "#252511", "#cadd6c", "#ffff95"),
  ],
  forge: [
    stratum(0, {
      name: "Ash Flats",
      place: "Cooled slag, wide sky",
      blurb: "The shelf has gone quiet. Cracks are rare, the march is slow, and you can see the rim.",
      fog: "#1c1612",
      sky: "#14100e",
      groundTint: "#c4a48e",
      hillTint: "#b09078",
      mistColor: "#6a5044",
    }, 4.1, 2101),
    stratum(1, {
      name: "Cinder Shelf",
      place: "The shelf still burns",
      blurb: "Heat in the stone and the forge line as it was first dropped. Cracks flicker, they do not own the field.",
      fog: "#130d0a",
      sky: "#0a0706",
      groundTint: "#e8e4dc",
      hillTint: "#f2f4f1",
      mistColor: "#3a2418",
    }, 0, 2202),
    stratum(2, {
      name: "Slag Basin",
      place: "A bowl of working metal",
      blurb: "Short sight, extra plate, and a hotter web of cracks. The second gate opens before you are ready.",
      fog: "#1a0c08",
      sky: "#120804",
      groundTint: "#a06040",
      hillTint: "#7a4030",
      mistColor: "#5a2410",
    }, 13.6, 2303),
    stratum(3, {
      name: "Core Crucible",
      place: "The forge's heart",
      blurb: "White cracks and a close sky. The march does not pause, and every host wears the crucible's plate.",
      fog: "#200a06",
      sky: "#1a0804",
      groundTint: "#c45a28",
      hillTint: "#8a3018",
      mistColor: "#ff6a1a",
    }, 27.2, 2404),
    front(4, 2505, "Flare Docks", "Launch platforms", "Gunships descend late. Save Surge for the second contact.", "gunship", [3, 7, 11, 16], 3, 5, "#311427", "#f39692", "#ff6785"),
    front(5, 2606, "Hammerworks", "Armor foundry", "Siege units roll in first. Set rails to target the strongest host.", "siege", [4, 8, 13, 18], 2, 0, "#392016", "#ef9953", "#ffad60"),
    front(6, 2707, "Signal Furnace", "Relay towers", "Sentries arrive mid-pack. Overlap your batteries near the keep.", "sentry", [5, 9, 14, 17], 3, 2, "#12283d", "#90b3d8", "#6cdeff"),
    front(7, 2808, "Razor Run", "Turbine galleries", "Razors streak in behind the main pack. Build flak at the inner turn.", "razor", [5, 10, 13, 19], 4, 4, "#381308", "#fe7135", "#ff7339"),
    front(8, 2909, "Anvil Prime", "Final assembly", "Bulwarks guard the boss waves. Stack armor piercing fire along their march.", "bulwark", [6, 10, 15, 20], 3, 1, "#332709", "#ffcd76", "#fff3a1"),
    { ...deep(9, 21029, "Solar Spillway", "Coolant canals", "Pierce the siege line and reserve flak for gunships.", "siege", "gunship", [4, 9, 13, 20], [6, 11, 18, 20], "#402215", "#ffa674", "#ffd868"), gold: 580 },
    deep(10, 21111, "Copper Switchyard", "Rail junction", "Lock onto sentries early. Save a slow field for the walkers behind them.", "sentry", "walker", [5, 7, 14, 20], [6, 10, 16, 20], "#423224", "#d5b28b", "#efdeca"),
    deep(11, 21212, "Black Arc", "Capacitor vault", "Build anti-air before wave four. Bulwarks occupy the inner bend.", "razor", "bulwark", [3, 8, 12, 20], [6, 11, 17, 20], "#201d44", "#b5aaff", "#c4b8ff"),
    deep(12, 21313, "Molten Crown", "Smelting towers", "Target the first bulwark and keep the sky clear for the next gunship pass.", "bulwark", "gunship", [4, 9, 13, 20], [6, 10, 18, 20], "#481317", "#fc7776", "#ff9f62"),
    deep(13, 21414, "Zero Foundry", "Vacuum refinery", "Stage piercing fire along the long approach. Razors follow the siege line.", "siege", "razor", [5, 7, 14, 20], [6, 11, 16, 20], "#102e40", "#9ce2fa", "#57faff"),
  ],
  aegis: [
    stratum(0, {
      name: "Rime Shelf",
      place: "Quiet ice, a pale band",
      blurb: "The rift is a rumor past the rim. Ice is bright, glints are few, and the lanes stay gentle.",
      fog: "#1a2832",
      sky: "#121a22",
      groundTint: "#d5e4ee",
      hillTint: "#c5d4e0",
      mistColor: "#eef6f8",
    }, 6.4, 3101),
    stratum(1, {
      name: "Scar Verge",
      place: "Flesh one side, steel the other",
      blurb: "The scar is the road. This is the rift as the ward first held it, split and awake.",
      fog: "#0a1016",
      sky: "#06090e",
      groundTint: "#aab6c2",
      hillTint: "#b4c0cc",
      mistColor: "#cfe8f2",
    }, 0, 3202),
    stratum(2, {
      name: "Glass Waste",
      place: "Ice gone to shards",
      blurb: "Glints multiply and the wind bends the lanes. Hosts wear plate, and the scar cuts deeper.",
      fog: "#0c141c",
      sky: "#070c12",
      groundTint: "#7e92a4",
      hillTint: "#6a7e90",
      mistColor: "#9fb8c8",
    }, 15.8, 3303),
    stratum(3, {
      name: "Rift Heart",
      place: "Night ice, hard aurora",
      blurb: "Both halves push at once. The aurora is a weather, the gates open early, and nothing is slow.",
      fog: "#071018",
      sky: "#04070c",
      groundTint: "#4a6274",
      hillTint: "#3a4e60",
      mistColor: "#7ee0ff",
    }, 29.5, 3404),
    front(4, 3505, "Hollow Glacier", "Echoing crevasses", "Wraiths follow the ground line. Give your sky batteries a clear second shot.", "wraith", [3, 8, 12, 16], 3, 5, "#0b3441", "#84ecf9", "#6affff"),
    front(5, 3606, "Shard Bridge", "Broken ice spans", "Chimeras lead the rush. Place slow fields where the lanes cross.", "chimera", [4, 7, 13, 17], 4, 0, "#262448", "#baa7fd", "#d097ff"),
    front(6, 3707, "Reliquary", "Frozen ruins", "Relics reinforce the center of the pack. Focus the strongest threats.", "relic", [5, 9, 12, 18], 2, 2, "#303648", "#d1d8e8", "#fff3d4"),
    front(7, 3808, "Veil Crossing", "Polar night", "Specters descend late. Hold a burst of anti-air fire in reserve.", "specter", [6, 10, 14, 19], 3, 5, "#101342", "#748bfe", "#9aafff"),
    front(8, 3909, "Aurora Terminus", "Rift summit", "Amalgams march with the bosses. Time Overclock for their overlap.", "amalgam", [5, 10, 15, 20], 3, 1, "#143945", "#8ad9d5", "#83ffcd"),
    deep(9, 31010, "Tidal Mirror", "Glacial lake", "Meet chimeras on the outer lane and wraiths near the keep.", "chimera", "wraith", [5, 8, 14, 20], [6, 10, 17, 20], "#0c3044", "#82c1ea", "#afffff"),
    deep(10, 31130, "Prism Fault", "Crystal ravine", "Relics lead the pack. Hold your strongest burst for late specters.", "relic", "specter", [3, 9, 12, 20], [6, 11, 18, 20], "#28214b", "#c2b1ff", "#dca3ff"),
    deep(11, 31212, "Pale Meridian", "Glass plateau", "Protect the sky first. Amalgams follow from the ice shelf.", "wraith", "amalgam", [4, 7, 13, 20], [6, 10, 16, 20], "#2b3942", "#cddfed", "#ebfffc"),
    deep(12, 31313, "Echo Divide", "Twin crevasses", "Keep ground batteries linked against amalgams and the chimera rush.", "amalgam", "chimera", [5, 8, 14, 20], [6, 11, 17, 20], "#123a40", "#6dd8e3", "#87ffe2"),
    deep(13, 31414, "Event Horizon", "Rift nucleus", "Specters arrive ahead of the relic guard. Save Stasis for the final overlap.", "specter", "relic", [3, 9, 12, 20], [6, 10, 18, 20], "#231437", "#e098fd", "#ffb6e9"),
  ],
};

export function stageKey(id: MapId, index: number) {
  return `${id}:${clampStage(index)}`;
}

export function clampStage(index: number) {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(STAGE_COUNT - 1, Math.floor(index)));
}

export function stageOf(id: MapId, index: number): StageDef {
  return STAGES[id][clampStage(index)];
}

/** Incursions between new gates. The base cadence is 5; later strata pull it down to 3. */
export function gateEvery(stage: StageDef) {
  return Math.max(3, 5 - stage.gatePull);
}

/**
 * Strata I and II are always open. III opens when II is held, IV when III is held.
 * `clears` holds keys from `stageKey`.
 */
export function stageOpen(id: MapId, index: number, clears: readonly string[]) {
  if (index !== clampStage(index)) return false;
  const i = index;
  if (i <= 1) return true;
  return clears.includes(stageKey(id, i - 1));
}
