import { SENTINELS } from "./sentinels";
import { HUNTERS } from "./hunters";
import type { BaseAddonId, BaseClass, DamageKind, EnemyDef, EnemyId, EnemySkill, MapId, TowerDef, TowerId } from "./types";

export const CELL = 1.7;
export const STEP = 1 / 60;
export const MAX_ENEMIES = 96;
export const MAX_BOLTS = 80;
export const MAX_BEAMS = 48;
export const MAX_BURSTS = 48;
export const MAX_FLOATERS = 24;
export const MAX_DECALS = 20;
export const SURGE_CD = 22;
export const OVERCLOCK_CD = 20;
export const OVERCLOCK_DUR = 6.5;
export const SYN_RANGE = 3.45;
/** Extra damage for 0, 1, 2, or 3+ same-type neighbors. One link stays +15%. */
export const LINK_BONUS = [0, 0.15, 0.27, 0.36] as const;

export function linkMultiplier(count: number) {
  const i = Math.max(0, Math.min(LINK_BONUS.length - 1, Math.floor(count)));
  return 1 + LINK_BONUS[i];
}

/** Faster cycle for 0, 1, 2, or 3+ same-type neighbors. Damage links stay on LINK_BONUS. */
export const LINK_CYCLE = [0, 0.06, 0.1, 0.14] as const;

export function linkCycle(count: number) {
  const i = Math.max(0, Math.min(LINK_CYCLE.length - 1, Math.floor(count)));
  return 1 + LINK_CYCLE[i];
}

/** Extra range for 0, 1, 2, or 3+ different-type neighbors. Damage links stay same-type. */
export const MIX_RANGE = [0, 0.06, 0.1, 0.14] as const;

export function mixRangeMultiplier(count: number) {
  const i = Math.max(0, Math.min(MIX_RANGE.length - 1, Math.floor(count)));
  return 1 + MIX_RANGE[i];
}

/** Extra damage when a committed lane fires while the other lane is also inside reach. */
export const LANE_PRESS = 0.12;
/** Extra damage when a neighbor inside link range is committed to the other lane. */
export const CROSS_COVER = 0.06;
/** A marked host takes this much extra damage. Rank 3 holds the mark longer. */
export const MARK_TAKEN = 0.1;
export const MARK_TIME = 2.4;

/** How far a keep's snare and spire reach, per rank. */
export const BASE_SNARE_REACH = [3.6, 4.15, 4.7] as const;
export const BASE_GUN_REACH = [5.4, 5.8, 6.2] as const;
export const BASE_RANK_MAX = 3;

export const BASES: Record<
  BaseClass,
  { name: string; keep: string; blurb: string; color: string; metal: string; flesh: string }
> = {
  organic: {
    name: "Biological",
    keep: "Bloom keep",
    blurb: "Snare grips harder. The spire spits a slowing thorn.",
    color: "#35c894",
    metal: "#16352c",
    flesh: "#6d9a62",
  },
  mech: {
    name: "Mechanical",
    keep: "Forge keep",
    blurb: "The spire hits harder.",
    color: "#f09a52",
    metal: "#3a322c",
    flesh: "#8a7568",
  },
  hybrid: {
    name: "Hybrid",
    keep: "Scar keep",
    blurb: "Plate holds one more point. The spire paints.",
    color: "#c4b0d4",
    metal: "#3a4048",
    flesh: "#6d8a72",
  },
};

export const BASE_ADDONS: Record<BaseAddonId, { name: string; costs: readonly [number, number, number]; blurb: string }> = {
  plate: { name: "Plate", costs: [75, 90, 120], blurb: "Adds integrity. Each rank stacks another layer." },
  snare: { name: "Snare", costs: [110, 140, 180], blurb: "Slows hosts inside the keep. Rank 3 also bites." },
  spire: { name: "Spire", costs: [140, 170, 220], blurb: "The keep fires down the last stretch." },
  mantle: { name: "Mantle", costs: [100, 140, 190], blurb: "Catches part of the first breach each wave." },
};

/** Integrity added when that plate rank is bought. Hybrid starts ahead. */
export const BASE_PLATE: Record<BaseClass, readonly [number, number, number]> = {
  organic: [2, 2, 2],
  mech: [2, 2, 3],
  hybrid: [3, 2, 3],
};
/** Speed factor while the snare holds. Lower is slower. */
export const BASE_SNARE: Record<BaseClass, readonly [number, number, number]> = {
  organic: [0.52, 0.44, 0.36],
  mech: [0.74, 0.64, 0.55],
  hybrid: [0.62, 0.52, 0.44],
};
/** Damage a rank-3 snare deals on its pulse. */
export const BASE_SNARE_CHIP: Record<BaseClass, number> = { organic: 3, mech: 2, hybrid: 2 };
export const BASE_GUN: Record<
  BaseClass,
  readonly { damage: number; rate: number; slow: number; slowTime: number; mark: boolean; markTime: number }[]
> = {
  organic: [
    { damage: 7, rate: 0.8, slow: 0.68, slowTime: 1, mark: false, markTime: 0 },
    { damage: 9, rate: 0.92, slow: 0.58, slowTime: 1.15, mark: false, markTime: 0 },
    { damage: 12, rate: 1.05, slow: 0.48, slowTime: 1.4, mark: false, markTime: 0 },
  ],
  mech: [
    { damage: 12, rate: 1.05, slow: 0, slowTime: 0, mark: false, markTime: 0 },
    { damage: 16, rate: 1.16, slow: 0, slowTime: 0, mark: false, markTime: 0 },
    { damage: 20, rate: 1.28, slow: 0, slowTime: 0, mark: false, markTime: 0 },
  ],
  hybrid: [
    { damage: 8, rate: 0.9, slow: 0, slowTime: 0, mark: true, markTime: 2.4 },
    { damage: 11, rate: 1.02, slow: 0, slowTime: 0, mark: true, markTime: 3 },
    { damage: 14, rate: 1.14, slow: 0, slowTime: 0, mark: true, markTime: 3.6 },
  ],
};
/** How much of the first leak each wave a mantle rank swallows. */
export const BASE_MANTLE = [1, 2, 4] as const;

export function worldBase(id: MapId): BaseClass {
  if (id === "forge") return "mech";
  if (id === "aegis") return "hybrid";
  return "organic";
}
/** Seconds of build time, after the first wave, over which the early-deploy bonus falls to zero. */
export const EARLY_WINDOW = 16;
/** How long a paid early deploy keeps the planted line firing faster. */
export const LINE_READY = 3;
export const LINE_HASTE = 1.12;
export const AUTO_WAVE_DELAY = 2.8;
export const SALVAGE_RATE = 0.6;
export const SPEED_STEPS = [1, 2, 3] as const;

/**
 * Where each battery's shot leaves the model, in world units from the pad
 * centre: height, forward reach along the aim, sideways barrel spacing, and
 * extra height per rank. The models are built to these numbers.
 */
/** How large batteries stand on the field, against the size they are modelled at. */
export const TOWER_SCALE = 1.2;
export const MUZZLE: Record<TowerId, { y: number; fwd: number; side: number; lift: number }> = {
  pulse: { y: 0.9, fwd: 0.74, side: 0.17, lift: 0.04 },
  arc: { y: 1.92, fwd: 0, side: 0, lift: 0.16 },
  frost: { y: 1.12, fwd: 0.46, side: 0, lift: 0.05 },
  rail: { y: 0.98, fwd: 1.12, side: 0, lift: 0.04 },
  tesla: { y: 2.0, fwd: 0, side: 0, lift: 0.18 },
  flak: { y: 1.3, fwd: 0.5, side: 0.2, lift: 0.05 },
  bore: { y: 0.86, fwd: 0.82, side: 0, lift: 0.04 },
  lash: { y: 1.36, fwd: 0.34, side: 0, lift: 0.08 },
  pylon: { y: 1.6, fwd: 0, side: 0, lift: 0.14 },
  mark: { y: 1.22, fwd: 0.56, side: 0, lift: 0.05 },
};

export const TOWERS: Record<TowerId, TowerDef> = {
  pulse: {
    id: "pulse",
    name: "Pulse Battery",
    short: "Pulse",
    cost: 80,
    range: 5.4,
    fireRate: 1.2,
    damage: 18,
    kind: "bolt",
    hitsFlying: false,
    splash: 0,
    slow: 0,
    slowTime: 0,
    chain: 0,
    pierce: false,
    color: "#6cb8ff",
    desc: "Stabilized plasma bolts. Ground only. Reliable backbone.",
  },
  arc: {
    id: "arc",
    name: "Arc Lance",
    short: "Lance",
    cost: 110,
    range: 6.6,
    fireRate: 2.5,
    damage: 9,
    kind: "beam",
    hitsFlying: true,
    splash: 0,
    slow: 0,
    slowTime: 0,
    chain: 0,
    pierce: false,
    color: "#ff6b9d",
    desc: "Photon lance. Hits air. Fast, precise, light per shot.",
  },
  frost: {
    id: "frost",
    name: "Frost Mortar",
    short: "Frost",
    cost: 140,
    range: 5.9,
    fireRate: 0.55,
    damage: 24,
    kind: "shell",
    hitsFlying: false,
    splash: 2.15,
    slow: 0.48,
    slowTime: 2.4,
    chain: 0,
    pierce: false,
    color: "#a5e9ff",
    desc: "Cryogenic splash. Slows packs. Ground only.",
  },
  rail: {
    id: "rail",
    name: "Rail Piercer",
    short: "Rail",
    cost: 185,
    range: 8.6,
    fireRate: 0.36,
    damage: 78,
    kind: "rail",
    hitsFlying: true,
    splash: 0,
    slow: 0,
    slowTime: 0,
    chain: 0,
    pierce: true,
    color: "#ffc46b",
    desc: "Linear gauss. Pierces a line. Tears armor and air.",
  },
  tesla: {
    id: "tesla",
    name: "Tesla Spire",
    short: "Tesla",
    cost: 160,
    range: 4.9,
    fireRate: 0.92,
    damage: 17,
    kind: "chain",
    hitsFlying: true,
    splash: 0,
    slow: 0,
    slowTime: 0,
    chain: 3,
    pierce: false,
    color: "#b99aff",
    desc: "Arcing current. Jumps between nearby targets.",
  },
  flak: {
    id: "flak",
    name: "Flak Battery",
    short: "Flak",
    cost: 155,
    range: 6.4,
    fireRate: 0.62,
    damage: 15,
    kind: "shell",
    hitsFlying: true,
    splash: 1.9,
    slow: 0.58,
    slowTime: 1.7,
    chain: 0,
    pierce: false,
    airOnly: true,
    color: "#ffe15c",
    desc: "Airburst shells. Slows a flock. Ignores the ground.",
  },
  bore: {
    id: "bore",
    name: "Bore Cannon",
    short: "Bore",
    cost: 125,
    range: 5.2,
    fireRate: 0.48,
    damage: 46,
    kind: "rail",
    hitsFlying: false,
    splash: 0,
    slow: 0,
    slowTime: 0,
    chain: 0,
    pierce: true,
    color: "#ff7a4d",
    desc: "Short gauss bore. Cracks ground armor. Ignores the sky.",
  },
  lash: {
    id: "lash",
    name: "Lash Battery",
    short: "Lash",
    cost: 95,
    range: 5.6,
    fireRate: 1.6,
    damage: 7,
    kind: "beam",
    hitsFlying: false,
    splash: 0,
    slow: 0.72,
    slowTime: 0.85,
    chain: 0,
    pierce: false,
    color: "#63f2a8",
    desc: "Ground lash. Snags a sprinter. Ignores the sky.",
  },
  pylon: {
    id: "pylon",
    name: "Ward Pylon",
    short: "Pylon",
    cost: 120,
    range: 4.6,
    fireRate: 0.85,
    damage: 4,
    kind: "bolt",
    hitsFlying: false,
    splash: 0,
    slow: 0.64,
    slowTime: 1.2,
    chain: 0,
    pierce: false,
    field: true,
    color: "#4fe0d0",
    desc: "Ground field. Slows a pack in place. Ignores the sky.",
  },
  mark: {
    id: "mark",
    name: "Mark Battery",
    short: "Mark",
    cost: 100,
    range: 5.1,
    fireRate: 1.35,
    damage: 8,
    kind: "bolt",
    hitsFlying: false,
    splash: 0,
    slow: 0,
    slowTime: 0,
    chain: 0,
    pierce: false,
    color: "#ff5fd2",
    desc: "Ground dart. Marks a host so the line hits it harder. Ignores the sky.",
  },
};

export const TOWER_ORDER: TowerId[] = ["pulse", "arc", "frost", "tesla", "rail", "flak", "bore", "lash", "pylon", "mark"];

export function coverageLabel(def: TowerDef) {
  if (def.airOnly) return "Air only";
  if (def.hitsFlying) return "Ground + air";
  return "Ground only";
}

/** Copy for the inspector: what the next rank buys, and the name of the rank 3 overdrive. */
export const RANK_NOTES: Record<TowerId, { r2: string; overdrive: string; r3: string }> = {
  pulse: {
    r2: "Heavier bolts, faster cycle, wider reach.",
    overdrive: "Twin Pulse",
    r3: "Fires two bolts every cycle.",
  },
  arc: {
    r2: "Hotter lance, faster tick, longer reach.",
    overdrive: "Wide Lance",
    r3: "Beam thickens and splits to a second host.",
  },
  frost: {
    r2: "Colder shell, wider burst, longer reach.",
    overdrive: "Deep Freeze",
    r3: "Bigger splash, deeper slow, longer hold.",
  },
  tesla: {
    r2: "Stronger current and one more jump.",
    overdrive: "Cascade",
    r3: "One extra jump on top of the rank gain.",
  },
  rail: {
    r2: "Denser slug, faster charge, longer line.",
    overdrive: "Heavy Line",
    r3: "Pierce corridor widens to catch packs.",
  },
  flak: {
    r2: "Heavier burst, faster cycle, wider reach.",
    overdrive: "Wide Burst",
    r3: "Bigger airburst and a deeper slow.",
  },
  bore: {
    r2: "Heavier slug, faster cycle, longer bore.",
    overdrive: "Split Bore",
    r3: "The ground corridor widens.",
  },
  lash: {
    r2: "Tighter cycle and a longer reach.",
    overdrive: "Snap Lash",
    r3: "The lash snaps to a second ground host and holds a little harder.",
  },
  pylon: {
    r2: "Wider field and a tighter pulse.",
    overdrive: "Deep Field",
    r3: "The field reaches further and holds a pack harder.",
  },
  mark: {
    r2: "Heavier dart, faster cycle, longer reach.",
    overdrive: "Deep Mark",
    r3: "The mark stays on the host longer.",
  },
};

export const SKILL_COPY: Record<EnemySkill, string> = {
  regen: "regenerates",
  sprint: "speed bursts",
  split: "splits on death",
  shield: "recharging plate",
  harden: "hardens when hit",
  call: "calls mites",
  blink: "blinks ahead",
  anchor: "clears slows nearby",
  veil: "slips target locks",
  rally: "hastens nearby hosts",
  jam: "jams a battery",
  graft: "mends a wounded host",
  sap: "saps a battery",
  spite: "curses a battery on death",
};

/** Seconds between skill pulses. Blink is shorter in the air. */
export const SKILL_PERIOD: Record<EnemySkill, number> = {
  regen: 2.4,
  sprint: 3.1,
  split: 0,
  shield: 6.8,
  harden: 0,
  call: 5.4,
  blink: 4.8,
  anchor: 2.2,
  veil: 4.4,
  rally: 4,
  jam: 3.6,
  graft: 3.8,
  sap: 4.2,
  spite: 4.6,
};

export const SKILL_WIND = 0.8;

const TELEGRAPH = new Set<EnemySkill>(["call", "blink", "anchor", "veil", "rally", "jam", "graft", "sap"]);

export const SKILL_TINT: Record<EnemySkill, string> = {
  regen: "#7dffa8",
  sprint: "#d5dee6",
  split: "#e7c27a",
  shield: "#7ee0e0",
  harden: "#f2f2f2",
  call: "#7dffa8",
  blink: "#d0ecff",
  anchor: "#9ec8c0",
  veil: "#c4b5fd",
  rally: "#e7d39a",
  jam: "#e7c27a",
  graft: "#7dffa8",
  sap: "#c084fc",
  spite: "#e07a5a",
};

export function skillPeriod(skill: EnemySkill, flying: boolean) {
  if (skill === "blink" && flying) return 3.2;
  return SKILL_PERIOD[skill];
}

/** Seconds left before an actionable skill fires, once it is inside the windup. */
export function telegraphLeft(skill: EnemySkill | undefined, flying: boolean, skillT: number) {
  if (!skill || !TELEGRAPH.has(skill)) return null;
  const left = skillPeriod(skill, flying) - skillT;
  if (left <= 0 || left > SKILL_WIND) return null;
  return left;
}

export const KIND_SHORT: Record<DamageKind, string> = {
  bolt: "pulse",
  shell: "frost",
  beam: "lance",
  rail: "rail",
  chain: "tesla",
  surge: "surge",
  flak: "flak",
};

export const ENEMIES: Record<EnemyId, EnemyDef> = {
  ...HUNTERS,
  ...SENTINELS,
  mite: {
    id: "mite",
    name: "Mite",
    faction: "organic",
    hp: 30,
    speed: 2.45,
    gold: 6,
    armor: 0,
    flying: false,
    scale: 0.72,
    leak: 1,
    skill: "sprint",
    resist: { surge: 0.7, shell: 1.5 },
  },
  brood: {
    id: "brood",
    name: "Broodling",
    faction: "organic",
    hp: 74,
    speed: 1.72,
    gold: 12,
    armor: 1,
    flying: false,
    scale: 1,
    leak: 1,
    skill: "split",
    resist: { bolt: 0.75, shell: 1.4 },
  },
  husk: {
    id: "husk",
    name: "Husk",
    faction: "organic",
    hp: 190,
    speed: 1.12,
    gold: 22,
    armor: 4,
    flying: false,
    scale: 1.38,
    leak: 2,
    skill: "harden",
    resist: { bolt: 0.55, shell: 0.7, rail: 1.5 },
  },
  spore: {
    id: "spore",
    name: "Spore",
    faction: "organic",
    hp: 38,
    speed: 2.15,
    gold: 10,
    armor: 0,
    flying: true,
    scale: 0.82,
    leak: 1,
    skill: "regen",
    resist: { chain: 0.65, beam: 1.5, flak: 1.4 },
  },
  titan: {
    id: "titan",
    name: "Titan",
    faction: "organic",
    hp: 1450,
    speed: 0.84,
    gold: 90,
    armor: 8,
    flying: false,
    scale: 2.2,
    leak: 5,
    boss: true,
    skill: "regen",
    resist: { bolt: 0.65, surge: 0.55, rail: 1.45 },
  },
  myrmidon: {
    id: "myrmidon",
    name: "Myrmidon",
    faction: "organic",
    hp: 380,
    speed: 1.05,
    gold: 36,
    armor: 6,
    flying: false,
    scale: 1.58,
    leak: 3,
    skill: "harden",
    resist: { bolt: 0.5, chain: 0.7, rail: 1.55 },
  },
  bloom: {
    id: "bloom",
    name: "Bloom",
    faction: "organic",
    hp: 95,
    speed: 2.32,
    gold: 18,
    armor: 1,
    flying: true,
    scale: 0.98,
    leak: 1,
    skill: "sprint",
    resist: { rail: 0.7, beam: 1.55, flak: 0.72 },
  },
  colossus: {
    id: "colossus",
    name: "Colossus",
    faction: "organic",
    hp: 3200,
    speed: 0.68,
    gold: 160,
    armor: 12,
    flying: false,
    scale: 2.7,
    leak: 8,
    boss: true,
    immuneSlow: true,
    skill: "regen",
    resist: { bolt: 0.5, shell: 0.6, surge: 0.4, rail: 1.6 },
  },
  thorn: {
    id: "thorn",
    name: "Thorn",
    faction: "organic",
    hp: 260,
    speed: 1.22,
    gold: 28,
    armor: 5,
    flying: false,
    scale: 1.32,
    leak: 2,
    skill: "harden",
    resist: { beam: 0.65, bolt: 0.7, shell: 1.45 },
  },
  drone: {
    id: "drone",
    name: "Drone",
    faction: "mech",
    hp: 34,
    speed: 2.55,
    gold: 7,
    armor: 1,
    flying: false,
    scale: 0.76,
    leak: 1,
    skill: "sprint",
    resist: { shell: 0.7, chain: 1.5 },
  },
  walker: {
    id: "walker",
    name: "Walker",
    faction: "mech",
    hp: 96,
    speed: 1.48,
    gold: 14,
    armor: 5,
    flying: false,
    scale: 1.12,
    leak: 1,
    immuneSlow: true,
    skill: "harden",
    resist: { shell: 0.45, bolt: 0.75, rail: 1.5 },
  },
  siege: {
    id: "siege",
    name: "Siege Unit",
    faction: "mech",
    hp: 230,
    speed: 1.02,
    gold: 26,
    armor: 8,
    flying: false,
    scale: 1.42,
    leak: 2,
    immuneSlow: true,
    skill: "shield",
    resist: { bolt: 0.5, shell: 0.4, rail: 1.55 },
  },
  gunship: {
    id: "gunship",
    name: "Gunship",
    faction: "mech",
    hp: 52,
    speed: 2.2,
    gold: 12,
    armor: 2,
    flying: true,
    scale: 0.92,
    leak: 1,
    skill: "shield",
    resist: { rail: 0.7, chain: 1.5, flak: 0.75 },
  },
  dread: {
    id: "dread",
    name: "Dreadnought",
    faction: "mech",
    hp: 1680,
    speed: 0.8,
    gold: 100,
    armor: 12,
    flying: false,
    scale: 2.28,
    leak: 5,
    boss: true,
    skill: "shield",
    resist: { bolt: 0.55, chain: 0.6, rail: 1.5 },
  },
  bulwark: {
    id: "bulwark",
    name: "Bulwark",
    faction: "mech",
    hp: 420,
    speed: 0.95,
    gold: 40,
    armor: 11,
    flying: false,
    scale: 1.58,
    leak: 3,
    skill: "harden",
    resist: { bolt: 0.4, shell: 0.45, chain: 0.55, rail: 1.6 },
  },
  razor: {
    id: "razor",
    name: "Razor",
    faction: "mech",
    hp: 110,
    speed: 2.38,
    gold: 20,
    armor: 3,
    flying: true,
    scale: 1.02,
    leak: 1,
    skill: "sprint",
    resist: { beam: 0.7, chain: 1.5, flak: 1.3 },
  },
  leviathan: {
    id: "leviathan",
    name: "Leviathan",
    faction: "mech",
    hp: 3600,
    speed: 0.64,
    gold: 180,
    armor: 16,
    flying: false,
    scale: 2.75,
    leak: 8,
    boss: true,
    immuneSlow: true,
    skill: "shield",
    resist: { bolt: 0.45, shell: 0.4, surge: 0.35, rail: 1.6 },
  },
  sentry: {
    id: "sentry",
    name: "Sentry",
    faction: "mech",
    hp: 168,
    speed: 1.28,
    gold: 22,
    armor: 7,
    flying: false,
    scale: 1.2,
    leak: 2,
    immuneSlow: true,
    skill: "shield",
    resist: { chain: 0.55, shell: 0.6, rail: 1.5 },
  },
  chimera: {
    id: "chimera",
    name: "Chimera",
    faction: "hybrid",
    hp: 118,
    speed: 1.78,
    gold: 16,
    armor: 3,
    flying: false,
    scale: 1.16,
    leak: 1,
    skill: "regen",
    resist: { beam: 0.7, shell: 1.35 },
  },
  wraith: {
    id: "wraith",
    name: "Wraith",
    faction: "hybrid",
    hp: 58,
    speed: 2.35,
    gold: 14,
    armor: 1,
    flying: true,
    scale: 0.88,
    leak: 1,
    skill: "sprint",
    resist: { rail: 0.65, beam: 1.5, flak: 1.35 },
  },
  overlord: {
    id: "overlord",
    name: "Overlord",
    faction: "hybrid",
    hp: 2100,
    speed: 0.76,
    gold: 130,
    armor: 10,
    flying: false,
    scale: 2.45,
    leak: 6,
    boss: true,
    skill: "shield",
    resist: { bolt: 0.7, beam: 0.7, shell: 1.3, rail: 1.25 },
  },
  amalgam: {
    id: "amalgam",
    name: "Amalgam",
    faction: "hybrid",
    hp: 280,
    speed: 1.42,
    gold: 32,
    armor: 5,
    flying: false,
    scale: 1.42,
    leak: 2,
    skill: "regen",
    resist: { beam: 0.6, bolt: 0.7, shell: 1.4 },
  },
  specter: {
    id: "specter",
    name: "Specter",
    faction: "hybrid",
    hp: 120,
    speed: 2.52,
    gold: 22,
    armor: 2,
    flying: true,
    scale: 1.02,
    leak: 1,
    skill: "sprint",
    resist: { rail: 0.6, beam: 1.55, flak: 0.7 },
  },
  sovereign: {
    id: "sovereign",
    name: "Sovereign",
    faction: "hybrid",
    hp: 4200,
    speed: 0.62,
    gold: 200,
    armor: 14,
    flying: false,
    scale: 2.9,
    leak: 9,
    boss: true,
    immuneSlow: true,
    skill: "shield",
    resist: { bolt: 0.5, beam: 0.6, surge: 0.4, shell: 1.35, rail: 1.4 },
  },
  relic: {
    id: "relic",
    name: "Relic",
    faction: "hybrid",
    hp: 210,
    speed: 1.34,
    gold: 26,
    armor: 4,
    flying: false,
    scale: 1.3,
    leak: 2,
    skill: "regen",
    resist: { bolt: 0.65, beam: 0.75, shell: 1.4 },
  },
  nidus: {
    id: "nidus",
    name: "Nidus",
    faction: "organic",
    hp: 148,
    speed: 1.08,
    gold: 22,
    armor: 2,
    flying: false,
    scale: 1.24,
    leak: 2,
    skill: "call",
    resist: { bolt: 0.8, shell: 1.4 },
  },
  skiff: {
    id: "skiff",
    name: "Skiff",
    faction: "mech",
    hp: 70,
    speed: 2.1,
    gold: 15,
    armor: 2,
    flying: true,
    scale: 0.94,
    leak: 1,
    skill: "blink",
    resist: { beam: 0.75, chain: 1.45, flak: 1.3 },
  },
  bastion: {
    id: "bastion",
    name: "Bastion",
    faction: "hybrid",
    hp: 310,
    speed: 0.92,
    gold: 30,
    armor: 8,
    flying: false,
    scale: 1.46,
    leak: 2,
    immuneSlow: true,
    skill: "anchor",
    resist: { shell: 0.55, bolt: 0.7, rail: 1.45 },
  },
  shade: {
    id: "shade",
    name: "Shade",
    faction: "organic",
    hp: 92,
    speed: 1.72,
    gold: 16,
    armor: 1,
    flying: false,
    scale: 1,
    leak: 1,
    skill: "veil",
    resist: { bolt: 0.7, shell: 1.45, rail: 1.25 },
  },
  herald: {
    id: "herald",
    name: "Herald",
    faction: "hybrid",
    hp: 168,
    speed: 1.12,
    gold: 22,
    armor: 3,
    flying: false,
    scale: 1.18,
    leak: 1,
    skill: "rally",
    resist: { chain: 0.8, rail: 1.3 },
  },
  howler: {
    id: "howler",
    name: "Howler",
    faction: "mech",
    hp: 110,
    speed: 1.32,
    gold: 18,
    armor: 3,
    flying: false,
    scale: 1.05,
    leak: 1,
    skill: "jam",
    resist: { beam: 0.7, shell: 1.35 },
  },
  marrow: {
    id: "marrow",
    name: "Marrow",
    faction: "organic",
    hp: 130,
    speed: 1.05,
    gold: 20,
    armor: 2,
    flying: false,
    scale: 1.16,
    leak: 1,
    skill: "graft",
    resist: { bolt: 0.85, shell: 1.3 },
  },
  gnaw: {
    id: "gnaw",
    name: "Gnaw",
    faction: "hybrid",
    hp: 104,
    speed: 1.46,
    gold: 18,
    armor: 2,
    flying: false,
    scale: 1.02,
    leak: 1,
    skill: "sap",
    resist: { chain: 0.75, beam: 1.35 },
  },
  cinder: {
    id: "cinder",
    name: "Cinder",
    faction: "mech",
    hp: 78,
    speed: 1.58,
    gold: 14,
    armor: 1,
    flying: false,
    scale: 0.98,
    leak: 1,
    skill: "spite",
    resist: { shell: 0.65, rail: 1.4 },
  },
};

export function inflateSpawnCount(enemy: EnemyId, base: number, waveIndex: number) {
  if (ENEMIES[enemy].boss) return base;
  return base + Math.floor(waveIndex / 3) + 1;
}

export function enemyTraitLine(def: EnemyDef) {
  const resist = def.resist ?? {};
  const strong = (Object.entries(resist) as [DamageKind, number][])
    .filter(([, m]) => m < 0.85)
    .map(([k]) => KIND_SHORT[k]);
  const weak = (Object.entries(resist) as [DamageKind, number][])
    .filter(([, m]) => m > 1.15)
    .map(([k]) => KIND_SHORT[k]);
  const bits: string[] = [];
  if (def.skill) bits.push(SKILL_COPY[def.skill]);
  if (def.immuneSlow) bits.push("slow-proof");
  if (strong.length) bits.push(`resists ${strong.join("/")}`);
  if (weak.length) bits.push(`weak to ${weak.join("/")}`);
  return bits.join(" · ");
}

export function enemyTraitTag(def: EnemyDef) {
  if (def.skill) return SKILL_COPY[def.skill];
  if (def.immuneSlow) return "slow-proof";
  return null;
}

export function upgradeCost(base: number, level: number) {
  return Math.round(base * 0.72 * level);
}

export function towerStats(def: TowerDef, level: number) {
  const l = level - 1;
  return {
    range: def.range * (1 + l * 0.12),
    fireRate: def.fireRate * (1 + l * 0.14),
    damage: def.damage * (1 + l * 0.55),
    splash: def.splash * (1 + l * 0.12),
    chain: def.chain + (l > 0 ? l : 0),
  };
}

/**
 * Worlds separate on value first, hue second: near-black ground, a mid-value
 * arena floor, and a packed trail that only carries a faint shoulder mark.
 */
export const PLANET_THEME = {
  mycelion: {
    sky: "#050d0b",
    fog: "#081411",
    hemiSky: "#5d8a7c",
    hemiGround: "#050c09",
    dir: "#d4f0e2",
    ground: "#080f0c",
    groundHi: "#122a20",
    path: "#17392c",
    pathEmissive: "#35c894",
    pad: "#33473f",
    padEmi: "#3dcaa0",
    core: "#3dcaa0",
    ambient: "#0f2820",
  },
  forge: {
    sky: "#0a0706",
    fog: "#130d0a",
    hemiSky: "#a07868",
    hemiGround: "#0f0705",
    dir: "#ffd0a4",
    ground: "#0f0c0a",
    groundHi: "#241c17",
    path: "#33291f",
    pathEmissive: "#e2661c",
    pad: "#4c3f36",
    padEmi: "#e08848",
    core: "#f09a52",
    ambient: "#20120a",
  },
  aegis: {
    sky: "#06090e",
    fog: "#0a1016",
    hemiSky: "#8098ac",
    hemiGround: "#080c10",
    dir: "#e4eef8",
    ground: "#0a0e13",
    groundHi: "#18222b",
    path: "#25333c",
    pathEmissive: "#6cc4d0",
    pad: "#3a4650",
    padEmi: "#9fd8de",
    core: "#a8dce4",
    ambient: "#121a22",
  },
} as const;
