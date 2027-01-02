import type { SentinelId } from "./sentinels";
import type { HunterId } from "./hunters";
export type Faction = "organic" | "mech" | "hybrid";
/** The keep at the end of the path. Same three classes as the worlds. */
export type BaseClass = Faction;
export type BaseAddonId = "plate" | "snare" | "spire" | "mantle";
export type MapId = "mycelion" | "forge" | "aegis";
export type TowerId = "pulse" | "arc" | "frost" | "rail" | "tesla" | "flak" | "bore" | "lash" | "pylon" | "mark";
export type EnemyId =
  | "mite"
  | "brood"
  | "husk"
  | "spore"
  | "titan"
  | "myrmidon"
  | "bloom"
  | "colossus"
  | "thorn"
  | "drone"
  | "walker"
  | "siege"
  | "gunship"
  | "dread"
  | "bulwark"
  | "razor"
  | "leviathan"
  | "sentry"
  | "chimera"
  | "wraith"
  | "overlord"
  | "amalgam"
  | "specter"
  | "sovereign"
  | "relic"
  | "nidus"
  | "skiff"
  | "bastion"
  | "shade"
  | "herald"
  | "howler"
  | "marrow"
  | "gnaw"
  | "cinder"
  | SentinelId
  | HunterId;
export type HeroId = "fighter" | "ranger" | "mage";
export type ItemSlot = "weapon" | "armor";
export type ItemId =
  | "ion-cleaver"
  | "void-greatblade"
  | "plate-cuirass"
  | "aegis-plate"
  | "pulse-rifle"
  | "rail-longarm"
  | "scout-weave"
  | "ghost-harness"
  | "aether-rod"
  | "nova-crozier"
  | "veil-mantle"
  | "star-silk";
export type Targeting = "rush" | "shield" | "marked" | "cast" | "counter" | "guard" | "hunt" | "elite" | "first" | "last" | "closest" | "strongest" | "weakest" | "air" | "ground";
export type ProjectileKind = "bolt" | "shell" | "beam" | "rail" | "chain";
export type DamageKind = ProjectileKind | "surge" | "flak";
export type EnemySkill =
  | "regen"
  | "sprint"
  | "split"
  | "shield"
  | "harden"
  | "call"
  | "blink"
  | "anchor"
  | "veil"
  | "rally"
  | "jam"
  | "graft"
  | "sap"
  | "spite";
export type Screen =
  | "title"
  | "select"
  | "briefing"
  | "playing"
  | "paused"
  | "won"
  | "lost"
  | "hero"
  | "strata"
  | "loadout"
  | "help"
  | "settings"
  | "studio";
export type Quality = "high" | "low";

export type Cell = { c: number; r: number };

export type TowerDef = {
  id: TowerId;
  name: string;
  short: string;
  cost: number;
  range: number;
  fireRate: number;
  damage: number;
  kind: ProjectileKind;
  hitsFlying: boolean;
  splash: number;
  slow: number;
  slowTime: number;
  chain: number;
  pierce: boolean;
  /** Shells from this battery burst on flyers and ignore the ground. */
  airOnly?: boolean;
  /** Pulses a ground field. No bolt, and flyers walk through it. */
  field?: boolean;
  color: string;
  desc: string;
};

export type EnemyDef = {
  id: EnemyId;
  name: string;
  faction: Faction;
  hp: number;
  speed: number;
  gold: number;
  armor: number;
  flying: boolean;
  scale: number;
  leak: number;
  boss?: boolean;
  /** Damage multiplier after armor. Below 1 resists, above 1 is a weakness. */
  resist?: Partial<Record<DamageKind, number>>;
  immuneSlow?: boolean;
  skill?: EnemySkill;
};

export type WaveGroup = {
  enemy: EnemyId;
  count: number;
  interval: number;
  delay: number;
};

export type WaveDef = { groups: WaveGroup[] };

export type MapDef = {
  id: MapId;
  name: string;
  subtitle: string;
  faction: Faction;
  lore: string;
  hint: string;
  cols: number;
  rows: number;
  path: Cell[];
  /** Extra lanes. A new gate opens every 5 incursions, up to four. */
  branches?: Cell[][];
  pads: Cell[];
  startGold: number;
  lives: number;
  waves: WaveDef[];
};

export type Enemy = {
  generation: number;
  slot: number;
  type: EnemyId;
  hp: number;
  maxHp: number;
  speed: number;
  gold: number;
  armor: number;
  flying: boolean;
  leak: number;
  scale: number;
  boss: boolean;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  wp: number;
  pathId: number;
  progress: number;
  vx: number;
  vz: number;
  slowUntil: number;
  slowFactor: number;
  hitFlash: number;
  lane: number;
  skillT: number;
  shieldHp: number;
  hardenUntil: number;
  sprintUntil: number;
  /** While this is in the future the host slips single-target locks. */
  phaseUntil: number;
  /** While this is in the future the host takes more from every battery. */
  markUntil: number;
  /** Bosses set this once, the first time they drop under 42% health. */
  enraged: boolean;
  /** Trailing veteran of a fat wave: more plate, more pay. */
  elite: boolean;
  /** Visual clock time of spawn, for the gate emergence effect. */
  spawnT: number;
  /** Distance walked so far; drives gait animation. */
  dist: number;
};

export type Tower = {
  id: number;
  type: TowerId;
  pad: number;
  x: number;
  z: number;
  y: number;
  level: number;
  cooldown: number;
  yaw: number;
  targeting: Targeting;
  tune: "range" | "cycle" | null;
  invested: number;
  kills: number;
  aiming: boolean;
  /** While this is in the future the battery hits softer. */
  sapUntil: number;
  /** Visual-only state: elevation to target, last shot, build and upgrade times. */
  pitch: number;
  fireT: number;
  period: number;
  barrel: number;
  builtT: number;
  upgradeT: number;
};

export type Bolt = {
  slot: number;
  alive: boolean;
  kind: "bolt" | "shell";
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  damage: number;
  splash: number;
  slow: number;
  slowTime: number;
  targetSlot: number;
  targetGeneration: number;
  source: Tower | null;
  ttl: number;
  color: string;
  fromHero: boolean;
  /** Hero bolts with this set build the warden brand. Arts leave it off. */
  brand: boolean;
  /** Airburst shells damage flyers and leave ground hosts alone. */
  airOnly: boolean;
  /** A Mark dart. On hit the host takes more damage for markTime seconds. */
  mark: boolean;
  markTime: number;
  /** Launch point and planned ground range, for shell arcs and trails. */
  sx: number;
  sy: number;
  sz: number;
  dist0: number;
  level: number;
};

/** One-shot visual cues the engine raises for the renderer. Purely cosmetic. */
export type FxKind =
  | "muzzle"
  | "hit"
  | "burst"
  | "blast"
  | "flak"
  | "field"
  | "death"
  | "leak"
  | "surge"
  | "surgehit"
  | "overclock"
  | "build"
  | "upgrade"
  | "sell"
  | "spawn"
  | "wave"
  | "won";
export type FxEvent = {
  k: FxKind;
  x: number;
  y: number;
  z: number;
  /** Unit direction on the ground plane (aim or travel), when one applies. */
  dx: number;
  dz: number;
  size: number;
  color: string;
  tower?: TowerId;
  enemy?: EnemyId;
  level?: number;
  /** Damage source for "hit": bolt, beam, rail, chain, shell, flak or shield. */
  src?: string;
};
export type BeamStyle = "lance" | "chain" | "rail" | "surge";

export type Beam = {
  slot: number;
  alive: boolean;
  style: BeamStyle;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  ttl: number;
  maxTtl: number;
  color: string;
  width: number;
  seed: number;
};

export type Burst = {
  slot: number;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  ttl: number;
  maxTtl: number;
  size: number;
  color: string;
};

export type Floater = {
  slot: number;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  ttl: number;
  text: string;
};

export type DecalKind = "frost" | "rank" | "scorch";

export type Decal = {
  slot: number;
  alive: boolean;
  kind: DecalKind;
  x: number;
  z: number;
  ttl: number;
  maxTtl: number;
  size: number;
  color: string;
};
