import {kitIds, type Kit} from "./arsenal";
import { MODULES, MODULE_SLOTS, KEEP_RADIUS, RELAY_BONUS, REPRISAL_DAMAGE, BROKER_PAY, newKeepReport, type ModuleId } from "./foundry";
import { DIRECTIVES, type Directive } from "./directives";
import { isSentinel, sentinelFor } from "./sentinels";
import { hunterFor, isHunter } from "./hunters";
import {
  AUTO_WAVE_DELAY,
  CELL,
  EARLY_WINDOW,
  CROSS_COVER,
  LANE_PRESS,
  LINE_HASTE,
  LINE_READY,
  MARK_TAKEN,
  MARK_TIME,
  BASES,
  BASE_ADDONS,
  BASE_GUN,
  BASE_GUN_REACH,
  BASE_MANTLE,
  BASE_PLATE,
  BASE_RANK_MAX,
  BASE_SNARE,
  BASE_SNARE_CHIP,
  BASE_SNARE_REACH,
  worldBase,
  ENEMIES,
  inflateSpawnCount,
  linkCycle,
  linkMultiplier,
  mixRangeMultiplier,
  SKILL_COPY,
  skillPeriod,
  telegraphLeft,
  MAX_BEAMS,
  MAX_BOLTS,
  MAX_BURSTS,
  MAX_DECALS,
  MAX_ENEMIES,
  MAX_FLOATERS,
  MUZZLE,
  TOWER_SCALE,
  OVERCLOCK_CD,
  OVERCLOCK_DUR,
  SALVAGE_RATE,
  STEP,
  SURGE_CD,
  SYN_RANGE,
  TOWERS,
  towerStats,
  upgradeCost,
} from "./config";
import { HEROES, artReach, artCooldown, emptyLoadouts, heroStats, type HeroLoadout, type HeroStats } from "./heroes";
import { BREACH_BUDGET, BREACH_CAP, MAPS, breachWave, cellToWorld, rollField } from "./maps";
import { CHARTERS, CHARTER_ORDER, INTEGRITY_LIVES, RESERVE_GOLD, type CharterId } from "./charters";
import { clampStage, gateEvery, stageOf } from "./stages";
import type {
  BaseAddonId,
  BaseClass,
  Beam,
  BeamStyle,
  Bolt,
  Burst,
  DamageKind,
  Decal,
  DecalKind,
  Cell,
  Enemy,
  EnemyId,
  Floater,
  FxEvent,
  FxKind,
  HeroId,
  MapDef,
  MapId,
  Targeting,
  Tower,
  TowerId,
} from "./types";

const HERO_SWING_AUTO = 0.38;
const HERO_SWING_ART = 0.78;
/** How far past its aim point a shell will reach for a host just ahead of it. */
const SHELL_CHASE = 1.2;

export type HeroState = {
  id: HeroId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  cooldown: number;
  artCd: [number, number, number];
  artMax: [number, number, number];
  loadout: HeroLoadout;
  stats: HeroStats;
  swing: number;
  swingMax: number;
  swingKind: 0 | 1 | 2 | -1;
  lastArt: 0 | 1 | 2 | -1;
  buffUntil: number;
  zoneUntil: number;
  zoneRange: number;
  zoneSlow: number;
  zoneDmg: number;
  zoneAcc: number;
  kills: number;
  aiming: boolean;
  chain: number;
  chainUntil: number;
  focusSlot: number;
  focusHits: number;
  focusUntil: number;
};

export type CombatPhase = "idle" | "build" | "combat" | "won" | "lost";

type SpawnEvent = { t: number; type: EnemyId; pathId: number; elite: boolean };

function dist2(ax: number, ay: number, bx: number, by: number) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function lerpAngle(from: number, to: number, t: number) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * Math.min(1, Math.max(0, t));
}

export const REPAIR_PRICE = 55;
export const STREAK_PAY = 45;

export class GameEngine {
  repairWave = -1;
  modules: ModuleId[] = [];
  keepOpen = false;
  keepReport = newKeepReport();
  menderStreak = 0;
  reprisalSpent = false;
  brokerPaid = false;
  private fittings: { id: BaseAddonId; cost: number; cooldown: number; ready: boolean }[] = [];

  toggleModule(id: ModuleId) {
    if (this.phase !== "build" || !Object.hasOwn(MODULES, id)) return false;
    const fitted = this.modules.includes(id);
    if (!fitted && this.modules.length >= MODULE_SLOTS) return false;
    this.modules = fitted ? this.modules.filter(x => x !== id) : [...this.modules, id];
    this.lastEvent = MODULES[id].name + (fitted ? " removed" : " installed");
    this.orders++;
    this.hudDirty = true;
    return true;
  }

  inPerimeter(x: number, z: number) {
    const core = this.endWorld();
    return dist2(core.x, core.z, x, z) <= KEEP_RADIUS * KEEP_RADIUS;
  }

  linkedToRelay(t: Tower) {
    return this.modules.includes("relay") && this.inPerimeter(t.x, t.z);
  }

  // Credit a direct keep kill once, even if the host splits into more units.
  private keepHit(e: Enemy, amount: number) {
    const generation = e.generation;
    this.hurt(e, amount, "bolt");
    if (!e.alive || e.generation !== generation) {
      this.keepReport.kills++;
      return false;
    }
    return true;
  }

  rerollReady = true;
  streak = 0;
  stasisCharges = 2;
  stasisUntil = 0;
  readonly holds = new Set<number>();
  get stopBefore() { return this.holds.size ? Math.min(...this.holds) : 0; }
  planning = false;
  exposedUntil = 0;
  kit: Kit | null = null;

  equipKit(id: Kit) {
    if (this.phase !== "build" || !kitIds.includes(id)) return false;
    this.kit = this.kit === id ? null : id;
    this.orders++;
    this.hudDirty = true;
    return true;
  }

  cancelLure() {
    if (this.phase !== "build" || this.lureWave !== this.wave + 1) return false;
    this.lureWave = 0;
    this.orders++;
    this.lastEvent = "Lure recovered";
    this.hudDirty = true;
    return true;
  }
  lureWave = 0;
  samples = 0;
  disruptUntil = 0;

  // Scout pins use the one-based wave displayed to the player.
  pinWave(wave: number) {
    if (this.phase !== "build" || !Number.isInteger(wave) || wave <= this.wave || !this.waveDef(wave - 1)) return false;
    if (this.holds.has(wave)) this.holds.delete(wave);
    else this.holds.add(wave);
    this.orders++;
    this.hudDirty = true;
    return true;
  }

  lure() {
    if (this.phase !== "build" || this.breach || this.lureWave || !hunterFor(this.map.id, this.stage)) return false;
    this.lureWave = this.wave + 1;
    this.orders++;
    this.hudDirty = true;
    this.lastEvent = "Lure set · two extra hunters · +40 for a clean wave";
    return true;
  }

  disrupt() {
    if (this.phase !== "combat" || this.samples < 3 || this.disruptUntil > this.time || !this.livingCount()) return false;
    this.samples -= 3;
    this.disruptUntil = this.time + 5;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.shieldHp = 0;
      e.phaseUntil = this.time;
      e.sprintUntil = this.time;
      this.spawnBurst(e.x, e.y + .25, e.z, .45, "#ffcd83");
    }
    this.lastEvent = "Disrupt · shields down, timed skills paused for 5s";
    this.hudDirty = true;
    return true;
  }
  // Only batteries built during this planning phase can be undone at full cost.
  private refundable = new Set<number>();
  private priorOrders = new Map<TowerId, Map<number, Targeting>>();
  private freshUpgrades = new Map<number, number>();
  cells = 0;
  barrier = false;
  boostedId: number | null = null;

  // The workshop consumes only parts recovered during this battle.
  workshop(action: "release" | "recycleAll" | "trade" | "barrier" | "boost" | "expose") {
    const selected = this.getSelected();
    if (action === "release") {
      if (this.phase !== "build" || !this.barrier) return false;
      this.barrier = false;
      this.cells += 2;
      this.orders++;
      this.hudDirty = true;
      this.lastEvent = "Barrier recovered · +2 cells";
      return true;
    }
    const price = action === "barrier" || action === "boost" ? 2 : action === "recycleAll" ? this.cells : 1;
    if (!price || this.cells < price) return false;
    if (action === "expose") {
      if (this.phase !== "combat" || !this.livingCount() || this.time < this.exposedUntil) return false;
      this.exposedUntil = this.time + 6;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        e.markUntil = Math.max(e.markUntil, this.time + 6);
        e.phaseUntil = this.time;
        this.spawnBurst(e.x,e.y+.25,e.z,.38,"#77edff");
      }
      this.lastEvent = "Expose · visible and marked on impact";
    } else {
      if (this.phase !== "build") return false;
      if (action === "trade" || action === "recycleAll") {
        this.gold += 35 * price;
        this.goldEarned += 35 * price;
        this.lastEvent = `Recycled · +${35 * price} credits`;
      } else if (action === "barrier") {
        if (this.barrier) return false;
        this.barrier = true;
        this.lastEvent = "Barrier armed · blocks one point of damage";
      } else if (action === "boost") {
        if (!selected || this.boostedId !== null) return false;
        this.boostedId = selected.id;
        this.lastEvent = "Amplified · +30% damage for one wave";
      } else return false;
    }
    this.cells -= price;
    this.orders++;
    this.hudDirty = true;
    return true;
  }

  towerPower(t: Tower) {
    return (this.boostedId === t.id ? 1.3 : 1) * (this.time < t.sapUntil ? .62 : 1);
  }

  batteryHaste(t: Tower) {
    return (this.time < this.overclockUntil ? 1.55 : 1) *
      (this.time < this.lineUntil ? LINE_HASTE : 1) *
      (this.linkedToRelay(t) ? 1 + RELAY_BONUS : 1) * linkCycle(this.linkCount(t)) * (t.tune === "cycle" ? 1.15 : 1) *
      (this.hasCharter("cycle") ? 1.08 : 1);
  }
  map: MapDef = MAPS.mycelion;
  /** Stratum on the current planet. 0 is the calmest ground. */
  stage = 0;
  /** Base integrity for this stratum, before charter bonuses. */
  lifeBase = 20;
  charters: CharterId[] = [];
  offer: CharterId[] | null = null;
  charterGen = 0;
  phase: CombatPhase = "idle";
  gold = 0;
  lives = 0;
  wave = 0;
  kills = 0;
  leaked = 0;
  time = 0;
  visualTime = 0;
  acc = 0;
  trauma = 0;
  selectedTower: number | null = null;
  buildType: TowerId | null = null;
  hoverPad: number | null = null;

  waypoints: { x: number; y: number; z: number }[] = [];
  paths: { x: number; y: number; z: number }[][] = [];
  cellPaths: Cell[][] = [];
  padCells: Cell[] = [];
  layoutGen = 0;
  layoutSeed = 1;
  padWorld: { x: number; z: number }[] = [];
  occupied: number[] = [];

  towers: Tower[] = [];
  enemies: Enemy[] = [];
  bolts: Bolt[] = [];
  beams: Beam[] = [];
  bursts: Burst[] = [];
  floaters: Floater[] = [];
  /** Cosmetic event queue. The renderer drains it every frame. */
  fx: FxEvent[] = [];
  /** Travel direction and colour of the shot that last landed; steers sparks. */
  lastHitDx = 0;
  lastHitDz = 0;
  lastHitColor = "#ffffff";
  decals: Decal[] = [];

  spawnQueue: SpawnEvent[] = [];
  spawnT = 0;
  spawnI = 0;
  remainingInWave = 0;

  nextTowerId = 1;
  hudDirty = true;
  lastEvent: string | null = null;
  spawnGen = 0;
  sfx:
    | "place"
    | "shoot"
    | "boom"
    | "leak"
    | "wave"
    | "ui"
    | "surge"
    | "overclock"
    | "rank"
    | "deny"
    | null = null;
  speed = 1;
  ordersOpen = false;
  autoWave = false;
  autoT = 0;
  buildClock = 0;
  combo = 0;
  comboUntil = 0;
  goldEarned = 0;
  surgeCd = 0;
  overclockCd = 0;
  overclockUntil = 0;
  /** While this is in the future, an early deploy is still haste-firing the line. */
  lineUntil = 0;
  lastBonus = 0;
  private pathTails: number[][] = [];
  reserveReady = true;
  orders = 0;
  fireGen = 0;
  /** Bumped whenever an action is refused for lack of credits, so the HUD can flash the cost. */
  denyGen = 0;
  denyType: TowerId | null = null;
  denyShort = 0;
  placeGen = 0;
  rankGen = 0;
  leakGen = 0;
  waveLeaks = 0;
  pendingHold = false;
  holdActive = false;
  cleanWaves = 0;
  intactPurse = 0;
  /** Set when the player keeps holding after the scripted line breaks. */
  breach = false;
  baseClass: BaseClass = "organic";
  /** 0–3. Each purchase raises one rank. */
  basePlate = 0;
  baseSnare = 0;
  baseGun = 0;
  baseMantle = 0;
  /** Armed at the start of a wave. The first breach spends it. */
  mantleReady = false;
  bonusLives = 0;
  baseGunCd = 0;
  baseSnareAcc = 0;
  carryingHero = false;
  heroGhost: { x: number; z: number } | null = null;
  hero: HeroState = {
    id: "fighter",
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    cooldown: 0,
    artCd: [0, 0, 0],
    artMax: [16, 18, 20],
    loadout: emptyLoadouts().fighter,
    stats: heroStats("fighter", emptyLoadouts().fighter),
    swing: 0,
    swingMax: HERO_SWING_AUTO,
    swingKind: -1,
    lastArt: -1,
    buffUntil: 0,
    zoneUntil: 0,
    zoneRange: 0,
    zoneSlow: 0,
    zoneDmg: 0,
    zoneAcc: 0,
    kills: 0,
    aiming: false,
    chain: 0,
    chainUntil: 0,
    focusSlot: -1,
    focusHits: 0,
    focusUntil: 0,
  };

  constructor() {
    this.resetPools();
  }

  resetPools() {
    this.enemies = Array.from({ length: MAX_ENEMIES }, (_, slot) => this.emptyEnemy(slot));
    this.bolts = Array.from({ length: MAX_BOLTS }, (_, slot) => this.emptyBolt(slot));
    this.beams = Array.from({ length: MAX_BEAMS }, (_, slot) => this.emptyBeam(slot));
    this.bursts = Array.from({ length: MAX_BURSTS }, (_, slot) => this.emptyBurst(slot));
    this.floaters = Array.from({ length: MAX_FLOATERS }, (_, slot) => this.emptyFloater(slot));
    this.decals = Array.from({ length: MAX_DECALS }, (_, slot) => this.emptyDecal(slot));
  }

  emptyEnemy(slot: number): Enemy {
    return {
      slot,
      generation: 0,
      type: "mite",
      hp: 0,
      maxHp: 1,
      speed: 0,
      gold: 0,
      armor: 0,
      flying: false,
      leak: 1,
      scale: 1,
      boss: false,
      alive: false,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      wp: 0,
      pathId: 0,
      progress: 0,
      vx: 0,
      vz: 0,
      slowUntil: 0,
      slowFactor: 1,
      hitFlash: 0,
      lane: 0,
      skillT: 0,
      shieldHp: 0,
      hardenUntil: 0,
      sprintUntil: 0,
      phaseUntil: 0,
      markUntil: 0,
      enraged: false,
      elite: false,
      spawnT: -10,
      dist: 0,
    };
  }

  emptyBolt(slot: number): Bolt {
    return {
      slot,
      alive: false,
      kind: "bolt",
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      speed: 0,
      damage: 0,
      splash: 0,
      slow: 0,
      slowTime: 0,
      targetSlot: -1,
      targetGeneration: -1,
      source: null,
      ttl: 0,
      color: "#fff",
      fromHero: false,
      brand: false,
      airOnly: false,
      mark: false,
      markTime: 0,
      sx: 0,
      sy: 0,
      sz: 0,
      dist0: 1,
      level: 1,
    };
  }

  emptyBeam(slot: number): Beam {
    return {
      slot,
      alive: false,
      style: "lance",
      x1: 0,
      y1: 0,
      z1: 0,
      x2: 0,
      y2: 0,
      z2: 0,
      ttl: 0,
      maxTtl: 0.12,
      color: "#fff",
      width: 0.08,
      seed: 0,
    };
  }

  emptyBurst(slot: number): Burst {
    return {
      slot,
      alive: false,
      x: 0,
      y: 0,
      z: 0,
      ttl: 0,
      maxTtl: 0.35,
      size: 0.6,
      color: "#fff",
    };
  }

  /** Queue a cosmetic cue. Never read back by the simulation. */
  emit(k: FxKind, x: number, y: number, z: number, color: string, size = 1, extra?: Partial<FxEvent>) {
    if (this.fx.length > 400) this.fx.splice(0, 100);
    this.fx.push({ k, x, y, z, dx: 0, dz: 0, size, color, ...extra });
  }

  emptyFloater(slot: number): Floater {
    return { slot, alive: false, x: 0, y: 0, z: 0, ttl: 0, text: "" };
  }

  emptyDecal(slot: number): Decal {
    return { slot, alive: false, kind: "frost", x: 0, z: 0, ttl: 0, maxTtl: 1, size: 1, color: "#fff" };
  }

  load(
    id: MapId,
    heroId: HeroId = "fighter",
    loadout: HeroLoadout = emptyLoadouts()[heroId],
    baseClass?: BaseClass,
    stage = 0,
  ) {
    const map = MAPS[id];
    const look = stageOf(id, stage);
    this.map = map;
    this.stage = clampStage(stage);
    this.cells = 0;
    this.barrier = false;
    this.boostedId = null;
    this.holds.clear();
    this.kit = null;
    this.planning = false;
    this.exposedUntil = this.lureWave = this.samples = this.disruptUntil = 0;
    this.phase = "build";
    this.gold = look.gold;
    this.lifeBase = look.lives;
    this.lives = look.lives;
    this.charters = [];
    this.repairWave = -1;
    this.modules = [];
    this.fittings = [];
    this.keepReport = newKeepReport();
    this.menderStreak = 0;
    this.keepOpen = this.reprisalSpent = this.brokerPaid = false;
    this.rerollReady = true;
    this.streak = 0;
    this.stasisCharges = 2;
    this.stasisUntil = 0;
    this.refundable.clear();
    this.freshUpgrades.clear();
    this.priorOrders.clear();
    this.offer = null;
    this.wave = 0;
    this.kills = 0;
    this.leaked = 0;
    this.time = 0;
    this.visualTime = 0;
    this.acc = 0;
    this.trauma = 0;
    this.selectedTower = null;
    this.buildType = "pulse";
    this.hoverPad = null;
    this.towers = [];
    const rolled = rollField(
      map.cols,
      map.rows,
      look.reinforcement ? look.seed : (Math.floor(Math.random() * 0x7fffffff) ^ (Date.now() >>> 0) ^ look.seed) >>> 0,
      id,
      look.wobble,
    );
    this.cellPaths = rolled.paths;
    this.padCells = rolled.pads;
    this.layoutSeed = rolled.seed;
    this.layoutGen += 1;
    this.occupied = Array(rolled.pads.length).fill(-1);
    this.nextTowerId = 1;
    this.spawnQueue = [];
    this.spawnI = 0;
    this.spawnT = 0;
    this.remainingInWave = 0;
    this.resetPools();
    this.paths = this.cellPaths.map((cells) =>
      cells.map((p) => {
        const w = cellToWorld(p.c, p.r, map.cols, map.rows);
        return { x: w.x, y: 0, z: w.z };
      }),
    );
    // Distance from each waypoint to the core. Routes differ in length.
    this.pathTails = this.paths.map(path => {
      const tail = path.map(() => 0);
      for (let i = path.length - 2; i >= 0; i--) {
        tail[i] = tail[i + 1] + Math.hypot(path[i].x - path[i+1].x, path[i].z - path[i+1].z);
      }
      return tail;
    });
    this.waypoints = this.paths[0] ?? [];
    this.padWorld = this.padCells.map((p) => cellToWorld(p.c, p.r, map.cols, map.rows));
    this.baseClass = baseClass ?? worldBase(id);
    this.basePlate = 0;
    this.baseSnare = 0;
    this.baseGun = 0;
    this.baseMantle = 0;
    this.mantleReady = false;
    this.bonusLives = 0;
    this.baseGunCd = 0;
    this.baseSnareAcc = 0;
    this.hudDirty = true;
    this.lastEvent = `${map.name} · ${BASES[this.baseClass].keep}`;
    this.spawnGen = 0;
    this.sfx = null;
    this.speed = 1;
    this.ordersOpen = false;
    this.autoWave = false;
    this.autoT = 0;
    this.buildClock = 0;
    this.combo = 0;
    this.comboUntil = 0;
    this.goldEarned = 0;
    this.surgeCd = 0;
    this.overclockCd = 0;
    this.overclockUntil = 0;
    this.lineUntil = 0;
    this.lastBonus = 0;
    this.denyGen = 0;
    this.denyType = null;
    this.denyShort = 0;
    this.placeGen = 0;
    this.rankGen = 0;
    this.leakGen = 0;
    this.waveLeaks = 0;
    this.pendingHold = false;
    this.holdActive = false;
    this.fx = [];
    this.cleanWaves = 0;
    this.intactPurse = 0;
    this.breach = false;
    this.fireGen = 0;
    this.reserveReady = true;
    this.carryingHero = false;
    this.heroGhost = null;
    this.placeHero(heroId, loadout);
    this.maybeOffer();
  }

  directive: Directive = "standard";
  salvageCredits = 0;

  commandWarden(id: Directive) {
    if (this.phase !== "build" || !Object.hasOwn(DIRECTIVES, id) || this.directive === id) return false;
    this.directive = id;
    this.orders++;
    this.hudDirty = true;
    this.lastEvent = HEROES[this.hero.id].name + " · " + DIRECTIVES[id].name;
    return true;
  }

  placeHero(id: HeroId, loadout: HeroLoadout) {
    const end = this.endWorld();
    const prev = this.waypoints[this.waypoints.length - 2] ?? end;
    const dx = end.x - prev.x;
    const dz = end.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    this.directive = "standard";
    this.salvageCredits = 0;
    this.hero.id = id;
    this.hero.loadout = { ...loadout };
    this.hero.stats = heroStats(id, loadout);
    this.hero.x = end.x - ux * 2.05 + -uz * 1.55;
    this.hero.y = 0;
    this.hero.z = end.z - uz * 2.05 + ux * 1.55;
    this.hero.yaw = Math.atan2(dx, dz);
    this.hero.cooldown = 0;
    this.hero.artCd = [0, 0, 0];
    this.hero.artMax = [0, 1, 2].map((slot) => artCooldown(id, slot as 0 | 1 | 2, loadout)) as [
      number,
      number,
      number,
    ];
    this.hero.swing = 0;
    this.hero.swingMax = HERO_SWING_AUTO;
    this.hero.swingKind = -1;
    this.hero.lastArt = -1;
    this.hero.buffUntil = 0;
    this.hero.zoneUntil = 0;
    this.hero.zoneRange = 0;
    this.hero.zoneSlow = 0;
    this.hero.zoneDmg = 0;
    this.hero.zoneAcc = 0;
    this.hero.kills = 0;
    this.hero.aiming = false;
    this.hero.chain = 0;
    this.hero.chainUntil = 0;
    this.hero.focusSlot = -1;
    this.hero.focusHits = 0;
    this.hero.focusUntil = 0;
    this.carryingHero = false;
    this.heroGhost = { x: this.hero.x, z: this.hero.z };
  }

  applyHeroGear(loadout: HeroLoadout) {
    const oldRate = this.hero.stats.fireRate;
    const oldMax = this.hero.artMax;
    this.hero.loadout = { ...loadout };
    this.hero.stats = heroStats(this.hero.id, loadout);
    this.hero.cooldown *= oldRate / this.hero.stats.fireRate;
    this.hero.artMax = [0, 1, 2].map((slot) => artCooldown(this.hero.id, slot as 0 | 1 | 2, loadout)) as [
      number,
      number,
      number,
    ];
    for (const slot of [0, 1, 2] as const) {
      this.hero.artCd[slot] *= this.hero.artMax[slot] / oldMax[slot];
    }
    this.orders++;
    this.hudDirty = true;
  }

  /** Scripted incursion, or a breach pack once the player has kept holding. */
  waveDef(index: number) {
    if (index < 0) return undefined;
    if (index < this.map.waves.length) {
      const def = this.map.waves[index];
      const stage = stageOf(this.map.id, this.stage);
      if (!stage.reinforcement) return def;
      const groups = [...def.groups];
      const guard = sentinelFor(this.map.id, this.stage);
      if (guard?.waves.includes(index+1)) {
        groups.push({enemy:guard.id, count:index >= 14 ? 2 : 1, delay:3.6, interval:1.12});
      }
      const hunter = hunterFor(this.map.id, this.stage);
      if (hunter) {
        const pack = hunter.waves.indexOf(index + 1) + 1;
        const count = pack + (this.lureWave === index + 1 ? 2 : 0);
        if (count) groups.push({ enemy: hunter.id, count, delay: 2.4, interval: 1.35 });
      }
      for (const pack of [stage.reinforcement, stage.escort]) {
        if (pack?.waves.includes(index + 1)) {
          groups.push({ enemy: pack.enemy, count: pack.count, delay: pack.delay, interval: 0.64 });
        }
      }
      return { groups };
    }
    if (!this.breach) return undefined;
    return breachWave(this.map.id, index);
  }

  /** Resume the same grid after a scripted clear. The breach does not end. */
  openBreach() {
    if (this.phase !== "won" || this.breach) return false;
    this.breach = true;
    this.phase = "build";
    this.buildClock = 0;
    this.autoT = 0;
    this.holdActive = false;
    this.lastEvent = "Breach open · the scar keeps coming";
    this.hudDirty = true;
    return true;
  }

  repairAmount() {
    return Math.min(this.maxLives() - this.lives, this.lives * 3 <= this.maxLives() ? 2 : 1);
  }

  repair() {
    if (this.phase !== "build" || this.gold < REPAIR_PRICE || this.lives >= this.maxLives() || this.wave === this.repairWave) return false;
    this.gold -= REPAIR_PRICE;
    this.repairWave = this.wave;
    const amount = this.repairAmount();
    this.lives += amount;
    this.keepReport.healed += amount;
    this.lastEvent = `Keep repaired · +${amount} integrity`;
    this.emit("build", 0, 0, 0, "#69efb6", 1);
    this.hudDirty = true;
    return true;
  }

  castStasis() {
    if (this.phase !== "combat" || this.stasisCharges <= 0 || this.stasisUntil > this.time || !this.livingCount()) return false;
    this.stasisCharges--;
    for (const e of this.enemies) {
      if (e.alive && !ENEMIES[e.type].immuneSlow) e.sprintUntil = this.time;
    }
    this.stasisUntil = this.time + 5;
    this.emit("surge", 0, 1, 0, "#9dfbff", 1);
    this.lastEvent = "Stasis · movement halved for 5s";
    this.hudDirty = true;
    return true;
  }

  opensGate(index: number) {
    return index > 0 && this.pathCountForIndex(index) > this.pathCountForIndex(index - 1);
  }

  eliteTail(index: number, type: EnemyId, count: number) {
    const first = this.stage >= 3 ? 1 : this.stage >= 2 ? 2 : 4;
    return !ENEMIES[type].boss && index >= first && count >= 4;
  }

  startWave() {
    if (this.phase !== "build") return false;
    if (this.wave >= this.map.waves.length && !this.breach) return false;
    this.holds.delete(this.wave + 1);
    this.salvageCredits = 0;
    this.fittings = [];
    this.reprisalSpent = this.brokerPaid = false;
    this.holdActive = this.pendingHold;
    this.pendingHold = false;
    this.waveLeaks = 0;
    this.mantleReady = this.baseMantle > 0;
    const bonus = this.earlyBonus();
    if (bonus > 0) {
      this.gold += bonus;
      this.goldEarned += bonus;
      this.lastBonus = bonus;
      this.lineUntil = this.time + LINE_READY;
    } else {
      this.lastBonus = 0;
      this.lineUntil = 0;
    }
    const waveIndex = this.wave;
    const def = this.waveDef(waveIndex);
    if (!def) return false;
    const look = stageOf(this.map.id, this.stage);
    const gates = this.pathCountForIndex(waveIndex);
    this.refundable.clear();
    this.freshUpgrades.clear();
    this.priorOrders.clear();
    this.spawnQueue = [];
    let spawnN = 0;
    for (const g of def.groups) {
      const boss = !!ENEMIES[g.enemy].boss;
      let count = this.scaledCount(g.enemy, g.count, waveIndex);
      if (this.breach && !boss) count = Math.min(count, BREACH_CAP);
      if (this.breach) count = Math.min(count, BREACH_BUDGET - spawnN);
      const eliteAt = this.eliteTail(waveIndex, g.enemy, count) ? count - 1 : -1;
      for (let i = 0; i < count; i++) {
        if (this.breach && spawnN >= BREACH_BUDGET) break;
        this.spawnQueue.push({
          t: (g.delay + i * g.interval) * look.rush,
          type: g.enemy,
          pathId: spawnN % gates,
          elite: i === eliteAt,
        });
        spawnN += 1;
      }
      if (this.breach && spawnN >= BREACH_BUDGET) break;
    }
    this.spawnQueue.sort((a, b) => a.t - b.t);
    this.spawnI = 0;
    this.spawnT = 0;
    this.remainingInWave = this.spawnQueue.length;
    this.phase = "combat";
    this.wave += 1;
    if (this.kit === "echo") {
      for (let i = 0; i < 3; i++) this.hero.artCd[i] = Math.max(0, this.hero.artCd[i] - 6);
    }
    this.hudDirty = true;
    const opened = this.opensGate(waveIndex);
    const breachN = this.wave - this.map.waves.length;
    this.lastEvent = this.breach
      ? bonus > 0
        ? `Breach ${breachN} · +${bonus} early`
        : `Breach ${breachN} · incursion ${this.wave}`
      : opened
        ? `Incursion ${this.wave} · gate ${gates} online`
        : bonus > 0
          ? `Incursion ${this.wave} · +${bonus} early`
          : `Incursion ${this.wave} of ${this.map.waves.length}`;
    this.addTrauma(0.18);
    this.sfx = "wave";
    for (const path of this.paths.slice(0, gates)) {
      const gate = path[0];
      if (gate) this.emit("wave", gate.x, 1.2, gate.z, "#ffffff", 1);
    }
    this.autoT = 0;
    if (this.offer) {
      this.offer = null;
      this.charterGen += 1;
    }
    return true;
  }

  earlyBonus() {
    if (this.wave === 0) return 0;
    const max = 10 + this.wave * 3;
    const t = Math.min(1, this.buildClock / EARLY_WINDOW);
    return Math.round(max * (1 - t));
  }

  /** Seconds left in the early-deploy window. Zero on the opening deploy and once the window closes. */
  earlyLeft() {
    if (this.phase !== "build" || this.wave === 0) return 0;
    return Math.max(0, EARLY_WINDOW - this.buildClock);
  }

  lineReady() {
    return this.time < this.lineUntil;
  }

  cycleSpeed() {
    this.speed = this.speed >= 3 ? 1 : this.speed + 1;
    this.hudDirty = true;
  }

  setSpeed(n: number) {
    this.speed = n === 2 || n === 3 ? n : 1;
    this.hudDirty = true;
  }

  toggleAutoWave() {
    this.autoWave = !this.autoWave;
    this.hudDirty = true;
    this.lastEvent = this.autoWave ? "Auto-incursion on" : "Auto-incursion off";
  }

  castSurge() {
    if (this.surgeCd > 0 || this.phase !== "combat" || !this.livingCount()) return false;
    this.surgeCd = SURGE_CD;
    const core = this.endWorld();
    this.emit("surge", core.x, 1.3, core.z, "#bfe6ff", 1);
    let n = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      this.spawnBeam(e.x, e.y + 9, e.z, e.x, e.y, e.z, "#bfe6ff", 0.34, 0.09, "surge");
      this.emit("surgehit", e.x, e.y, e.z, "#bfe6ff", e.boss ? 1.6 : 1);
      e.shieldHp = Math.max(0, e.shieldHp - 25);
      this.hurt(e, 36, "surge");
      if (e.alive) this.applySlow(e, 0.38, 2.8);
      n += 1;
    }
    this.addTrauma(0.42);
    this.sfx = "surge";
    this.lastEvent = `Ion surge · ${n} hit`;
    this.hudDirty = true;
    return true;
  }

  castOverclock() {
    if (this.phase !== "combat" || this.overclockCd > 0) return false;
    this.overclockCd = OVERCLOCK_CD;
    // Accelerate partial reloads on entry only. Extending an active buff must not stack.
    if (this.time >= this.overclockUntil) {
      for (const t of this.towers) {
        t.cooldown /= 1.55;
        t.period /= 1.55;
      }
      this.hero.cooldown /= 1.35;
    }
    this.overclockUntil = Math.max(this.time, this.overclockUntil) + OVERCLOCK_DUR;
    this.addTrauma(0.22);
    this.emit("overclock", 0, 0, 0, "#ffe9c2", 1);
    this.sfx = "overclock";
    this.lastEvent = "Grid overclock";
    this.hudDirty = true;
    return true;
  }

  linkCount(t: Tower) {
    const r2 = SYN_RANGE * SYN_RANGE;
    let n = 0;
    for (const o of this.towers) {
      if (o.id === t.id || o.type !== t.type) continue;
      if (dist2(t.x, t.z, o.x, o.z) <= r2) n += 1;
    }
    return n;
  }

  mixCount(t: Tower) {
    const r2 = SYN_RANGE * SYN_RANGE;
    let n = 0;
    for (const o of this.towers) {
      if (o.id === t.id || o.type === t.type) continue;
      if (dist2(t.x, t.z, o.x, o.z) <= r2) n += 1;
    }
    return n;
  }

  synergy(t: Tower) {
    return this.linkCount(t) > 0;
  }

  /** Last spawn time of the ground groups on a wave. Flying groups are ignored. */
  groundLineEnd(idx: number) {
    const def = this.waveDef(idx);
    if (!def) return -1;
    let last = -1;
    for (const g of def.groups) {
      if (ENEMIES[g.enemy].flying) continue;
      const count = this.scaledCount(g.enemy, g.count, idx);
      if (count <= 0) continue;
      last = Math.max(last, (g.delay + (count - 1) * g.interval) * stageOf(this.map.id, this.stage).rush);
    }
    return last;
  }

  nextWaveGroups(idx = this.phase === "combat" ? this.wave - 1 : this.wave) {
    const def = this.waveDef(idx);
    if (!def) return [] as { enemy: EnemyId; count: number; elite: boolean; held: boolean }[];
    const groundEnd = this.groundLineEnd(idx);
    let left = this.breach ? BREACH_BUDGET : Number.POSITIVE_INFINITY;
    const out: { enemy: EnemyId; count: number; elite: boolean; held: boolean }[] = [];
    for (const g of def.groups) {
      const boss = !!ENEMIES[g.enemy].boss;
      let count = this.scaledCount(g.enemy, g.count, idx);
      if (this.breach && !boss) count = Math.min(count, BREACH_CAP);
      if (this.breach) count = Math.min(count, left);
      left -= count;
      if (count <= 0) continue;
      const flying = !!ENEMIES[g.enemy].flying;
      out.push({
        enemy: g.enemy,
        count,
        elite: this.eliteTail(idx, g.enemy, count),
        held: flying && groundEnd >= 0 && g.delay * stageOf(this.map.id, this.stage).rush > groundEnd,
      });
    }
    return out;
  }

  /** True in combat while a held sky pack has not started spawning. */
  skyHeld() {
    if (this.phase !== "combat") return false;
    const idx = this.wave - 1;
    const def = this.waveDef(idx);
    if (!def) return false;
    const groundEnd = this.groundLineEnd(idx);
    if (groundEnd < 0) return false;
    let airFirst = Infinity;
    for (const g of def.groups) {
      if (!ENEMIES[g.enemy].flying) continue;
      airFirst = Math.min(airFirst, g.delay * stageOf(this.map.id, this.stage).rush);
    }
    return Number.isFinite(airFirst) && airFirst > groundEnd && this.spawnT < airFirst;
  }

  placeOnPad(pad: number) {
    if (this.phase === "won" || this.phase === "lost") return false;
    const type = this.buildType;
    if (!type) return false;
    if (pad < 0 || pad >= this.padWorld.length) return false;
    if (this.occupied[pad] !== -1) return false;
    const def = TOWERS[type];
    if (this.gold < def.cost) {
      this.deny(def.cost - this.gold, type);
      return false;
    }
    this.gold -= def.cost;
    const w = this.padWorld[pad];
    const tower: Tower = {
      id: this.nextTowerId++,
      type,
      pad,
      x: w.x,
      z: w.z,
      y: 0,
      level: 1,
      cooldown: 0,
      yaw: 0,
      targeting: "first",
      tune: null,
      invested: def.cost,
      kills: 0,
      aiming: false,
      sapUntil: 0,
      pitch: 0,
      fireT: -10,
      period: 1 / def.fireRate,
      barrel: 0,
      builtT: this.visualTime,
      upgradeT: -10,
    };
    this.towers.push(tower);
    if (this.phase === "build") this.refundable.add(tower.id);
    this.emit("build", w.x, 0, w.z, def.color, 1, { tower: type, level: 1 });
    this.occupied[pad] = tower.id;
    // Stay in build mode so a line can be laid without re-arming the tray each time.
    this.selectedTower = null;
    this.placeGen += 1;
    this.hudDirty = true;
    this.lastEvent = `${def.name} deployed · ${this.gold} left`;
    this.addTrauma(0.08);
    this.sfx = "place";
    this.spawnDecal(w.x, w.z, 1.05, def.color, "rank");
    return true;
  }

  selectPad(pad: number) {
    if (this.carryingHero) {
      const w = this.padWorld[pad];
      if (w) this.dropHero(w.x, w.z);
      return;
    }
    if (this.occupied[pad] !== -1) {
      this.selectedTower = this.occupied[pad];
      this.buildType = null;
      this.hudDirty = true;
      return;
    }
    if (!this.buildType) {
      this.selectedTower = null;
      this.hudDirty = true;
      return;
    }
    this.placeOnPad(pad);
  }

  setBuildType(type: TowerId | null) {
    this.buildType = type;
    if (type) {
      this.selectedTower = null;
      this.cancelCarry();
    }
    this.hudDirty = true;
  }

  cancelBuild() {
    let changed = false;
    if (this.buildType) {
      this.buildType = null;
      changed = true;
    }
    if (this.cancelCarry()) changed = true;
    if (changed) this.hudDirty = true;
    return changed;
  }

  playInset(x: number, z: number) {
    const arenaR = (this.map.cols * CELL) / 2 + 3.2;
    const squash = ((this.map.rows * CELL) / 2 + 3.2) / arenaR;
    return Math.hypot(x / arenaR, z / (arenaR * squash));
  }

  canPlaceHero(x: number, z: number) {
    if (this.playInset(x, z) > 0.92) return false;
    const core = this.endWorld();
    return dist2(x, z, core.x, core.z) >= 1.6 * 1.6;
  }

  pickUpHero() {
    if (this.phase === "idle" || this.phase === "won" || this.phase === "lost") return false;
    this.buildType = null;
    this.selectedTower = null;
    this.carryingHero = true;
    this.heroGhost = { x: this.hero.x, z: this.hero.z };
    this.lastEvent = `${HEROES[this.hero.id].name} relocating · drop on open ground`;
    this.hudDirty = true;
    this.sfx = "ui";
    return true;
  }

  setHeroGhost(x: number, z: number) {
    this.heroGhost = { x, z };
  }

  cancelCarry() {
    if (!this.carryingHero) return false;
    this.carryingHero = false;
    this.heroGhost = { x: this.hero.x, z: this.hero.z };
    this.lastEvent = `${HEROES[this.hero.id].name} holding`;
    this.hudDirty = true;
    return true;
  }

  dropHero(x: number, z: number) {
    if (!this.carryingHero) return false;
    if (!this.canPlaceHero(x, z)) {
      this.lastEvent = "Need open ground inside the ward";
      this.sfx = "deny";
      this.hudDirty = true;
      return false;
    }
    this.hero.x = x;
    this.hero.y = 0;
    this.hero.z = z;
    this.faceThreat(this.hero.stats.hitsFlying, 14);
    this.carryingHero = false;
    this.heroGhost = { x, z };
    this.lastEvent = `${HEROES[this.hero.id].name} planted · agro live`;
    this.hudDirty = true;
    this.sfx = "place";
    this.spawnDecal(x, z, 1.15, this.hero.stats.color, "rank");
    return true;
  }

  deny(short: number, type: TowerId | null) {
    this.denyGen += 1;
    this.denyType = type;
    this.denyShort = Math.max(1, Math.round(short));
    this.lastEvent = `Need ${this.denyShort} more credits`;
    this.sfx = "deny";
    this.hudDirty = true;
  }

  getSelected(): Tower | undefined {
    if (this.selectedTower == null) return undefined;
    return this.towers.find((t) => t.id === this.selectedTower);
  }

  upgradeSelected() {
    const t = this.getSelected();
    if (!t || t.level >= 3) return false;
    const def = TOWERS[t.type];
    const cost = upgradeCost(def.cost, t.level);
    if (this.gold < cost) {
      this.deny(cost - this.gold, t.type);
      return false;
    }
    this.gold -= cost;
    const ratio = towerStats(def,t.level).fireRate / towerStats(def,t.level + 1).fireRate;
    t.cooldown *= ratio;
    t.period *= ratio;
    if (this.phase === "build") {
      this.freshUpgrades.set(t.id,(this.freshUpgrades.get(t.id) ?? 0)+cost);
    }
    t.level += 1;
    t.invested += cost;
    this.rankGen += 1;
    this.hudDirty = true;
    this.lastEvent = `${def.name} · rank ${t.level}`;
    this.addTrauma(0.1);
    this.sfx = "rank";
    this.spawnDecal(t.x, t.z, t.level >= 3 ? 1.85 : 1.45, def.color, "rank");
    t.upgradeT = this.visualTime;
    this.emit("upgrade", t.x, 0, t.z, def.color, 1, { tower: t.type, level: t.level });
    return true;
  }

  rankRefund(t: Tower) {
    if (this.phase !== "build" || t.level <= 1) return 0;
    const cost = upgradeCost(TOWERS[t.type].cost, t.level - 1);
    return (this.freshUpgrades.get(t.id) ?? 0) >= cost ? cost : 0;
  }

  undoRank() {
    const t = this.getSelected();
    if (!t) return false;
    const cost = this.rankRefund(t);
    if (!cost) return false;
    const def = TOWERS[t.type];
    const oldRate = towerStats(def, t.level).fireRate * this.batteryHaste(t);
    t.level--;
    t.tune = null;
    const ratio = oldRate / (towerStats(def, t.level).fireRate * this.batteryHaste(t));
    t.cooldown *= ratio;
    t.period *= ratio;
    t.invested -= cost;
    this.gold += cost;
    this.freshUpgrades.set(t.id, this.freshUpgrades.get(t.id)! - cost);
    this.lastEvent = def.name + " · rank refunded +" + cost;
    this.rankGen++;
    this.hudDirty = true;
    return true;
  }

  sellSelected() {
    const t = this.getSelected();
    if (!t) return false;
    const refund = this.refundFor(t);
    this.gold += refund;
    this.refundable.delete(t.id);
    this.priorOrders.get(t.type)?.delete(t.id);
    this.freshUpgrades.delete(t.id);
    if (t.id === this.boostedId) {
      this.boostedId = null;
      if (this.phase === "build") this.cells += 2;
    }
    this.occupied[t.pad] = -1;
    this.towers = this.towers.filter((x) => x.id !== t.id);
    this.selectedTower = null;
    this.hudDirty = true;
    this.lastEvent = `Salvaged +${refund} credits`;
    this.spawnFloater(t.x, 1.1, t.z, `+${refund}`);
    this.emit("sell", t.x, 0, t.z, TOWERS[t.type].color, 1, { tower: t.type, level: t.level });
    this.sfx = "place";
    return true;
  }

  refundFor(t: Tower) {
    const fresh = this.freshUpgrades.get(t.id) ?? 0;
    return this.refundable.has(t.id) ? t.invested : fresh + Math.floor((t.invested - fresh) * SALVAGE_RATE);
  }

  remainingRoute(e: Enemy) {
    const next = this.paths[e.pathId]?.[e.wp];
    if (!next) return 0;
    return this.pathTails[e.pathId][e.wp] + Math.hypot(next.x - e.x, next.z - e.z);
  }

  syncFamily() {
    const t = this.getSelected();
    if (!t || TOWERS[t.type].field) return false;
    const peers = this.towers.filter(o => o !== t && o.type === t.type && o.targeting !== t.targeting);
    if (!peers.length) return false;
    this.priorOrders.set(t.type, new Map(peers.map(peer => [peer.id, peer.targeting])));
    for (const peer of peers) peer.targeting = t.targeting;
    this.lastEvent = `Orders sent to ${peers.length} more batteries`;
    this.orders++;
    this.hudDirty = true;
    return true;
  }

  canUndoSync(type: TowerId) {
    return !!this.priorOrders.get(type)?.size;
  }

  undoSync() {
    const t = this.getSelected();
    if (!t || !this.canUndoSync(t.type)) return false;
    const prior = this.priorOrders.get(t.type)!;
    for (const peer of this.towers) {
      const policy = prior.get(peer.id);
      if (policy) peer.targeting = policy;
    }
    this.priorOrders.delete(t.type);
    this.lastEvent = "Previous targeting restored";
    this.orders++;
    this.hudDirty = true;
    return true;
  }

  tuneSelected(mode: "range" | "cycle") {
    const t = this.getSelected();
    if (!t || t.level < 3 || this.phase !== "build") return false;
    const oldHaste = this.batteryHaste(t);
    t.tune = mode;
    const ratio = oldHaste / this.batteryHaste(t);
    t.cooldown *= ratio;
    t.period *= ratio;
    this.orders++;
    this.hudDirty = true;
    return true;
  }

  reachScale(t: Tower) {
    return mixRangeMultiplier(this.mixCount(t)) * this.sightMul() * (t.tune === "range" ? 1.15 : 1);
  }

  canRecharge() {
    return this.reserveReady && this.phase === "combat" &&
      (this.surgeCd > 0 || this.overclockCd > 0 || this.towers.some(t => t.sapUntil > this.time));
  }

  recharge() {
    if (!this.canRecharge()) return false;
    this.reserveReady = false;
    this.surgeCd = this.overclockCd = 0;
    for (const t of this.towers) t.sapUntil = 0;
    this.hudDirty = true;
    this.lastEvent = "Reserve spent · sap cleared and abilities ready";
    return true;
  }

  bounty(index: number) {
    const stage = stageOf(this.map.id, this.stage);
    if (this.breach) return 0;
    const base = [stage.reinforcement, stage.escort].some(pack => pack?.waves.includes(index + 1)) ? 35 : 0;
    return base + (this.lureWave && this.lureWave === index + 1 ? 40 : 0);
  }

  cycleTargeting() {
    const t = this.getSelected();
    if (!t) return;
    const order = this.targetOrder(t.type);
    if (!order.length) return;
    const i = order.indexOf(t.targeting);
    this.setTargeting(order[(i + 1) % order.length]);
  }

  setTargeting(policy: Targeting) {
    const t = this.getSelected();
    if (!t) return;
    if (t.targeting === policy || !this.targetOrder(t.type).includes(policy)) return;
    this.priorOrders.get(t.type)?.delete(t.id);
    this.orders++;
    t.targeting = policy;
    this.hudDirty = true;
  }

  /** Air and ground priority exist only on batteries that can hit both lanes. */
  targetOrder(type: TowerId): Targeting[] {
    if (TOWERS[type].field) return [];
    const order: Targeting[] = ["first", "last", "closest", "strongest", "weakest", "elite"];
    const def = TOWERS[type];
    if (def.hitsFlying && !def.airOnly) order.push("air", "ground");
    const hunter = hunterFor(this.map.id, this.stage);
    const guard = sentinelFor(this.map.id, this.stage);
    if (guard && !this.breach && (guard.flying ? def.hitsFlying : !def.airOnly)) order.push("guard");
    if (hunter && !this.breach && (hunter.flying ? def.hitsFlying : !def.airOnly)) order.push("hunt");
    order.push("rush", "shield", "marked", "cast", "counter");
    return order;
  }

  addTrauma(v: number) {
    this.trauma = Math.min(1, this.trauma + v);
  }

  update(dt: number, paused: boolean) {
    const scale = paused ? 1 : this.speed;
    const d = Math.min(dt, 0.08) * scale;
    this.visualTime += d;
    this.trauma = Math.max(0, this.trauma - d * 1.6);
    for (const e of this.enemies) {
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - d * 6);
    }
    for (const b of this.beams) {
      if (!b.alive) continue;
      b.ttl -= d;
      if (b.ttl <= 0) b.alive = false;
    }
    for (const b of this.bursts) {
      if (!b.alive) continue;
      b.ttl -= d;
      if (b.ttl <= 0) b.alive = false;
    }
    for (const f of this.floaters) {
      if (!f.alive) continue;
      f.ttl -= d;
      f.y += d * 1.4;
      if (f.ttl <= 0) f.alive = false;
    }
    for (const g of this.decals) {
      if (!g.alive) continue;
      g.ttl -= d;
      if (g.ttl <= 0) g.alive = false;
    }
    if (paused || this.phase === "won" || this.phase === "lost" || this.phase === "idle") return;
    this.acc += d;
    let steps = 0;
    while (this.acc >= STEP && steps < 8) {
      this.step(STEP);
      this.acc -= STEP;
      steps++;
    }
  }

  step(dt: number) {
    this.time += dt;
    if (this.surgeCd > 0) this.surgeCd = Math.max(0, this.surgeCd - dt);
    if (this.overclockCd > 0) this.overclockCd = Math.max(0, this.overclockCd - dt);
    this.hero.artCd[0] = Math.max(0, this.hero.artCd[0] - dt);
    this.hero.artCd[1] = Math.max(0, this.hero.artCd[1] - dt);
    this.hero.artCd[2] = Math.max(0, this.hero.artCd[2] - dt);
    if (this.hero.swing > 0) this.hero.swing = Math.max(0, this.hero.swing - dt);
    if (this.phase === "build") {
      const pinned = this.selectedTower != null || this.keepOpen || this.ordersOpen || this.planning || this.stopBefore === this.wave + 1;
      if (!this.autoWave || (!this.offer && !pinned)) this.buildClock += dt;
      if (this.autoWave && !pinned && !this.offer && this.wave > 0 && (this.breach || this.wave < this.map.waves.length)) {
        this.autoT += dt;
        if (this.autoT >= AUTO_WAVE_DELAY) this.startWave();
      }
    } else {
      this.buildClock = 0;
    }
    if (this.phase === "combat") this.spawnStep(dt);
    this.moveEnemies(dt);
    this.tickTowers(dt);
    this.tickBase(dt);
    this.tickHero(dt);
    this.tickHeroField(dt);
    this.moveBolts(dt);
    if (this.phase === "combat") this.checkWaveEnd();
  }

  spawnStep(dt: number) {
    this.spawnT += dt;
    while (this.spawnI < this.spawnQueue.length && this.spawnQueue[this.spawnI].t <= this.spawnT) {
      const ev = this.spawnQueue[this.spawnI];
      if (!this.spawnEnemy(ev.type, undefined, ev.pathId, ev.elite)) break;
      this.spawnI++;
    }
  }

  spawnEnemy(
    type: EnemyId,
    at?: { x: number; z: number; y: number; wp: number; progress: number; lane: number; gold?: number; pathId?: number },
    pathId = 0,
    elite = false,
  ) {
    const def = ENEMIES[type];
    const slot = this.enemies.find((e) => !e.alive);
    if (!slot) return false;
    const pid = at?.pathId ?? pathId;
    const wps = this.paths[pid] ?? this.waypoints;
    const start = wps[0];
    const next = wps[1] ?? start;
    const ddx = next.x - start.x;
    const ddz = next.z - start.z;
    const dlen = Math.hypot(ddx, ddz) || 1;
    const look = stageOf(this.map.id, this.stage);
    const waveScale = (1 + (this.wave - 1) * 0.04) * look.hp;
    slot.generation++;
    if (this.hero.focusSlot === slot.slot) {
      this.hero.focusSlot = -1;
      this.hero.focusHits = 0;
      this.hero.focusUntil = 0;
    }
    slot.alive = true;
    slot.type = type;
    slot.maxHp = Math.round(def.hp * waveScale);
    slot.hp = slot.maxHp;
    slot.speed = def.speed * look.speed;
    slot.gold = Math.round((at?.gold ?? def.gold) * look.pay);
    slot.armor = def.armor + look.armor;
    slot.flying = def.flying;
    slot.leak = def.leak;
    slot.scale = def.scale;
    slot.boss = !!def.boss;
    slot.x = at ? at.x : start.x + (ddx / dlen) * 0.6;
    slot.z = at ? at.z : start.z + (ddz / dlen) * 0.6;
    slot.y = at ? at.y : def.flying ? 1.55 : 0.28 * def.scale;
    slot.wp = at ? at.wp : 1;
    const ahead = wps[slot.wp] ?? next;
    slot.yaw = Math.atan2(ahead.x - (at ? at.x : start.x), ahead.z - (at ? at.z : start.z));
    slot.spawnT = this.visualTime;
    slot.dist = slot.slot * 0.37;
    slot.pathId = pid;
    slot.progress = at ? at.progress : 0;
    slot.vx = 0;
    slot.vz = 0;
    slot.slowUntil = 0;
    slot.slowFactor = 1;
    slot.hitFlash = 0;
    slot.lane = at ? at.lane : ((slot.slot % 5) - 2) * 0.16;
    slot.skillT = 0;
    slot.shieldHp = def.skill === "shield" ? Math.round((def.boss ? 90 : 32) * look.hp) : 0;
    slot.hardenUntil = 0;
    slot.sprintUntil = 0;
    slot.phaseUntil = 0;
    slot.markUntil = 0;
    slot.enraged = false;
    slot.elite = false;
    if (elite && !def.boss) {
      slot.elite = true;
      slot.maxHp = Math.round(slot.maxHp * 1.65);
      slot.hp = slot.maxHp;
      slot.armor += 3;
      slot.gold = Math.round(slot.gold * 1.6);
      this.spawnBurst(slot.x, slot.y + 0.45, slot.z, 0.5, "#e7c27a");
      this.spawnFloater(slot.x, slot.y + 0.95, slot.z, "Elite");
    }
    if (this.time < this.exposedUntil) slot.markUntil = this.exposedUntil;
    if (this.kit === "flare" && (slot.boss || slot.elite)) slot.markUntil = this.time + 9;
    if (this.kit === "snare" && slot.flying) this.applySlow(slot, .6, 4);
    if (this.kit === "ambush" && !at) {
      slot.hp -= Math.min(35, slot.maxHp * .1);
      this.spawnBurst(slot.x, slot.y, slot.z, .54, "#ffad65");
    }
    this.emit("spawn", slot.x, slot.y, slot.z, "#ffffff", def.boss ? 2.2 : def.scale, { enemy: type });
    this.spawnGen += 1;
    this.hudDirty = true;
    return true;
  }

  private enemyPace(e: Enemy) {
    const stasis = this.time < this.stasisUntil && !ENEMIES[e.type].immuneSlow;
    const sprint = this.time < e.sprintUntil ? 1.55 : 1;
    const veil = this.time < e.phaseUntil ? 1.45 : 1;
    const slow = this.time < e.slowUntil ? e.slowFactor : 1;
    return e.speed * slow * sprint * veil * (stasis ? 0.5 : 1);
  }

  moveEnemies(dt: number) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const wps = this.paths[e.pathId] ?? this.waypoints;
      if (wps.length < 2) continue;
      if (this.time < e.slowUntil) {
        /* keep */
      } else {
        e.slowFactor = 1;
      }
      const stasis = this.time < this.stasisUntil && !ENEMIES[e.type].immuneSlow;
      const skill = ENEMIES[e.type].skill;
      const mobile = skill === "blink" || skill === "sprint" || skill === "veil";
      if (this.time >= this.disruptUntil) this.tickSkill(e, stasis && mobile ? dt * .5 : dt);
      if (e.wp >= wps.length) {
        this.leak(e);
        continue;
      }
      if (this.time < e.phaseUntil && this.modules.includes("radar") && this.inPerimeter(e.x, e.z)) {
        e.phaseUntil = this.time;
        this.keepReport.scans++;
        this.spawnBurst(e.x, e.y, e.z, 0.62, "#87eaff");
      }
      const pace = this.enemyPace(e);
      const target = wps[e.wp];
      const prev = wps[Math.max(0, e.wp - 1)];
      const pdx = target.x - prev.x;
      const pdz = target.z - prev.z;
      const plen = Math.hypot(pdx, pdz) || 1;
      const nx = -pdz / plen;
      const nz = pdx / plen;
      const tx = target.x + nx * e.lane;
      const tz = target.z + nz * e.lane;
      const dx = tx - e.x;
      const dz = tz - e.z;
      const dist = Math.hypot(dx, dz);
      const step = pace * dt;
      if (dist <= step || dist < 0.04) {
        e.x = tx;
        e.z = tz;
        e.wp += 1;
        e.progress = e.wp;
        if (e.wp >= wps.length) this.leak(e);
        continue;
      }
      const inv = 1 / dist;
      e.vx = dx * inv * pace;
      e.vz = dz * inv * pace;
      e.x += e.vx * dt;
      e.z += e.vz * dt;
      e.dist += step;
      e.yaw = Math.atan2(dx, dz);
      e.progress = e.wp + (1 - dist / plen);
      if (e.flying) {
        e.y = 1.55 + Math.sin(this.time * 3 + e.slot) * 0.08;
      }
    }
  }

  tickSkill(e: Enemy, dt: number) {
    const def = ENEMIES[e.type];
    const skill = def.skill;
    if (!skill) return;
    e.skillT += dt;
    if (skill === "regen") {
      const rate = e.boss ? 16 : def.flying ? 3.2 : 5.5;
      if (e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + rate * dt);
      if (e.skillT >= skillPeriod("regen", e.flying) && e.hp < e.maxHp) {
        e.skillT = 0;
        this.spawnBurst(e.x, e.y + 0.35, e.z, 0.22, "#7dffa8");
      }
      return;
    }
    if (skill === "sprint") {
      if (e.skillT >= skillPeriod("sprint", e.flying)) {
        e.skillT = 0;
        e.sprintUntil = this.time + 0.85;
        this.spawnBurst(e.x, e.y + 0.15, e.z, 0.28, "#d5dee6");
      }
      return;
    }
    if (skill === "shield" && e.skillT >= skillPeriod("shield", e.flying)) {
      e.skillT = 0;
      const recharge = e.boss ? 90 : 32;
      const capacity = Math.round(recharge * stageOf(this.map.id, this.stage).hp);
      e.shieldHp = Math.max(e.shieldHp, Math.min(capacity, e.shieldHp + recharge));
      return;
    }
    if (skill === "call" && e.skillT >= skillPeriod("call", e.flying)) {
      e.skillT = 0;
      let alive = 0;
      for (const o of this.enemies) if (o.alive) alive += 1;
      if (alive >= MAX_ENEMIES - 4) return;
      const wps = this.paths[e.pathId] ?? this.waypoints;
      const back = wps[Math.max(0, e.wp - 1)] ?? { x: e.x, z: e.z };
      this.spawnEnemy("mite", {
        x: back.x,
        z: back.z,
        y: 0.28 * ENEMIES.mite.scale,
        wp: Math.max(1, e.wp),
        progress: Math.max(0, e.progress - 0.35),
        lane: e.lane + (e.slot % 2 === 0 ? 0.2 : -0.2),
        gold: 2,
        pathId: e.pathId,
      });
      this.spawnBurst(e.x, e.y + 0.45, e.z, 0.4, "#7dffa8");
      return;
    }
    if (skill === "blink" && e.skillT >= skillPeriod("blink", e.flying)) {
      e.skillT = 0;
      this.spawnBurst(e.x, e.y + 0.2, e.z, 0.35, "#d0ecff");
      const wps = this.paths[e.pathId] ?? this.waypoints;
      let remain = e.flying ? 2.6 : 1.8;
      while (remain > 0.02 && e.alive && e.wp < wps.length) {
        const target = wps[e.wp];
        const dx = target.x - e.x;
        const dz = target.z - e.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        if (dist <= remain) {
          e.x = target.x;
          e.z = target.z;
          e.wp += 1;
          e.progress = e.wp;
          remain -= dist;
          if (e.wp >= wps.length) return;
        } else {
          e.x += (dx / dist) * remain;
          e.z += (dz / dist) * remain;
          remain = 0;
        }
      }
      this.spawnBurst(e.x, e.y + 0.25, e.z, 0.5, "#d0ecff");
      return;
    }
    if (skill === "anchor" && e.skillT >= skillPeriod("anchor", e.flying)) {
      e.skillT = 0;
      const reach = 1.85 * 1.85;
      for (const o of this.enemies) {
        if (!o.alive || o.slot === e.slot) continue;
        if (dist2(e.x, e.z, o.x, o.z) > reach) continue;
        if (o.slowFactor < 1) {
          o.slowFactor = 1;
          o.slowUntil = 0;
        }
      }
      this.spawnBurst(e.x, 0.45, e.z, 0.7, "#9ec8c0");
      return;
    }
    if (skill === "veil" && e.skillT >= skillPeriod("veil", e.flying)) {
      e.skillT = 0;
      if (this.time < this.exposedUntil) return;
      e.phaseUntil = this.time + 1.15;
      this.spawnBurst(e.x, e.y + 0.3, e.z, 0.4, "#c4b5fd");
      return;
    }
    if (skill === "rally" && e.skillT >= skillPeriod("rally", e.flying)) {
      e.skillT = 0;
      const reach = 2.15 * 2.15;
      for (const o of this.enemies) {
        if (!o.alive || o.slot === e.slot) continue;
        if (dist2(e.x, e.z, o.x, o.z) > reach) continue;
        o.sprintUntil = Math.max(o.sprintUntil, this.time + 0.95);
      }
      this.spawnBurst(e.x, e.y + 0.55, e.z, 0.85, "#e7d39a");
      return;
    }
    if (skill === "jam" && e.skillT >= skillPeriod("jam", e.flying)) {
      e.skillT = 0;
      let best: Tower | null = null;
      let bestD = 6.2 * 6.2;
      for (const t of this.towers) {
        const d = dist2(e.x, e.z, t.x, t.z);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      if (!best) return;
      best.cooldown = Math.max(best.cooldown, 0.62);
      this.spawnBeam(e.x, e.y + 0.45, e.z, best.x, 0.95, best.z, "#e7c27a", 0.18, 0.04, "chain");
      this.spawnBurst(best.x, 0.9, best.z, 0.45, "#e7c27a");
      return;
    }
    if (skill === "graft" && e.skillT >= skillPeriod("graft", e.flying)) {
      e.skillT = 0;
      let best: Enemy | null = null;
      let bestRatio = 0.98;
      const reach = 2.4 * 2.4;
      for (const o of this.enemies) {
        if (!o.alive || o.slot === e.slot || o.maxHp <= 0) continue;
        if (dist2(e.x, e.z, o.x, o.z) > reach) continue;
        const ratio = o.hp / o.maxHp;
        if (ratio < bestRatio) {
          bestRatio = ratio;
          best = o;
        }
      }
      this.spawnBurst(e.x, e.y + 0.4, e.z, 0.32, "#7dffa8");
      if (!best) return;
      const heal = Math.max(8, Math.round(best.maxHp * 0.08));
      best.hp = Math.min(best.maxHp, best.hp + heal);
      this.spawnBeam(e.x, e.y + 0.35, e.z, best.x, best.y + 0.3, best.z, "#7dffa8", 0.16, 0.04, "lance");
      this.spawnBurst(best.x, best.y + 0.35, best.z, 0.42, "#7dffa8");
      return;
    }
    if (skill === "sap" && e.skillT >= skillPeriod("sap", e.flying)) {
      e.skillT = 0;
      let best: Tower | null = null;
      let bestD = 6.5 * 6.5;
      for (const t of this.towers) {
        const d = dist2(e.x, e.z, t.x, t.z);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      if (!best) return;
      best.sapUntil = this.time + 2.6;
      this.spawnBeam(e.x, e.y + 0.4, e.z, best.x, 0.9, best.z, "#c084fc", 0.2, 0.045, "chain");
      this.spawnBurst(best.x, 0.85, best.z, 0.5, "#c084fc");
      return;
    }
    if (skill === "spite" && e.skillT >= skillPeriod("spite", e.flying)) {
      e.skillT = 0;
      this.spawnBurst(e.x, e.y + 0.35, e.z, 0.28, "#e07a5a");
    }
  }

  applySlow(e: Enemy, factor: number, duration: number) {
    if (ENEMIES[e.type].immuneSlow) return;
    // Never let a light pylon pulse cancel a stronger active frost or Surge hit.
    if (e.slowUntil > this.time && e.slowFactor < factor) return;
    const end = this.time + duration;
    e.slowUntil = e.slowFactor === factor ? Math.max(e.slowUntil, end) : end;
    e.slowFactor = factor;
  }

  leak(e: Enemy) {
    e.alive = false;
    let loss = e.leak;
    let caught = 0;
    if (this.baseMantle > 0 && this.mantleReady && loss > 0) {
      caught = Math.min(loss, BASE_MANTLE[this.baseMantle - 1]);
      loss -= caught;
      this.mantleReady = false;
    }
    const blocked = this.barrier && loss > 0;
    if (blocked) {
      loss--;
      this.barrier = false;
    }
    this.keepReport.caught += caught + Number(blocked);
    this.lives = Math.max(0, this.lives - loss);
    this.leaked += 1;
    this.waveLeaks += 1;
    this.leakGen += 1;
    this.hudDirty = true;
    this.lastEvent =
      blocked ? `Barrier absorbed 1 · ${loss} lost` : caught > 0 && loss === 0
        ? `Mantle caught ${caught}`
        : caught > 0
          ? `Mantle caught ${caught} · −${loss}`
          : `Base breached · −${loss}`;
    this.addTrauma(0.55);
    this.sfx = "leak";
    const core = this.endWorld();
    this.emit("leak", core.x, 1.1, core.z, "#ff5a4a", e.boss ? 2 : 1, { enemy: e.type });
    this.spawnDecal(core.x, core.z, 2.6, "#c45c5c", "scorch");
    if (loss > 0 && this.lives > 0 && !this.reprisalSpent && this.modules.includes("reprisal")) {
      this.reprisalSpent = true;
      this.keepReport.pulses++;
      this.spawnBurst(core.x, 0.55, core.z, KEEP_RADIUS, "#ffa859");
      for (const other of this.enemies) {
        if (other.alive && this.inPerimeter(other.x, other.z)) this.keepHit(other, REPRISAL_DAMAGE);
      }
    }
    if (this.lives > 0 && this.waveLeaks === 1 && this.kit === "shock") {
      for (const target of this.enemies.filter(other => other.alive)) {
        this.spawnBeam(core.x, 1, core.z, target.x, target.y, target.z, "#ff9066", .28, .08, "surge");
        this.hurt(target, 40, "surge");
      }
    }
    if (this.lives <= 0) {
      this.phase = "lost";
      this.lastEvent = "Core collapsed";
    }
  }

  tickTowers(dt: number) {
    for (const t of this.towers) {
      t.cooldown = Math.max(0, t.cooldown - dt);
      const def = TOWERS[t.type];
      const stats = towerStats(def, t.level);
      const haste = this.batteryHaste(t);
      const reach = stats.range * this.reachScale(t);
      if (def.field) {
        t.aiming = false;
        if (t.cooldown > 0) continue;
        const n = this.pulseField(t, def, stats, reach);
        if (n > 0) {
          t.cooldown = 1 / (stats.fireRate * haste);
          t.period = t.cooldown;
          t.fireT = this.visualTime;
          this.sfx = "shoot";
        }
        continue;
      }
      const target = this.pickTarget(t, reach, def.hitsFlying, !!def.airOnly);
      t.aiming = !!target;
      if (!target) continue;
      const dx = target.x - t.x;
      const dz = target.z - t.z;
      t.yaw = Math.atan2(dx, dz);
      t.pitch = Math.atan2(target.y + 0.2 - this.muzzleY(t), Math.hypot(dx, dz) || 1);
      if (t.cooldown > 0) continue;
      this.fire(t, target, def, stats);
      t.cooldown = 1 / (stats.fireRate * haste);
      t.period = t.cooldown;
      t.fireT = this.visualTime;
      this.sfx = "shoot";
    }
  }

  tickHero(dt: number) {
    if (this.carryingHero) return;
    if (this.phase === "idle" || this.phase === "won" || this.phase === "lost") return;
    const h = this.hero;
    const stats = h.stats;
    h.cooldown = Math.max(0, h.cooldown - dt);
    const target = this.pickHeroTarget(stats.range, stats.hitsFlying);
    if (!target) {
      h.aiming = false;
      const scout = this.pickHeroTarget(18, true);
      if (scout) {
        const want = Math.atan2(scout.x - h.x, scout.z - h.z);
        h.yaw = lerpAngle(h.yaw, want, 1 - Math.exp(-dt * 3.2));
      }
      return;
    }
    h.aiming = true;
    const dx = target.x - h.x;
    const dz = target.z - h.z;
    h.yaw = Math.atan2(dx, dz);
    if (h.cooldown > 0) return;
    this.fireHero(target);
    if (this.directive === "channel") {
      const slot = h.artCd.indexOf(Math.max(...h.artCd));
      h.artCd[slot] = Math.max(0, h.artCd[slot] - 0.35);
    }
    let haste = this.time < this.overclockUntil ? 1.35 : 1;
    if (this.time < h.buffUntil) {
      if (h.id === "ranger" && h.lastArt === 0) haste *= 1.38;
      if (h.id === "fighter" && h.lastArt === 2) haste *= 1.16;
    }
    h.cooldown = 1 / (stats.fireRate * haste);
    h.swing = HERO_SWING_AUTO;
    h.swingMax = HERO_SWING_AUTO;
    h.swingKind = -1;
    this.sfx = "shoot";
    this.hudDirty = true;
  }

  setHeroField(duration: number, range: number, slow: number, dmg: number) {
    const h = this.hero;
    h.zoneUntil = this.time + duration;
    h.zoneRange = range;
    h.zoneSlow = slow;
    h.zoneDmg = dmg;
    h.zoneAcc = 0;
    this.spawnDecal(h.x, h.z, Math.max(1.2, range * 0.72), h.stats.color, "frost");
  }

  tickHeroField(dt: number) {
    const h = this.hero;
    if (this.carryingHero) return;
    if (this.phase === "idle" || this.phase === "won" || this.phase === "lost") return;
    // Keep fractional time between pulses and include a pulse due exactly at expiry.
    const active = Math.min(dt, h.zoneUntil - (this.time - dt));
    if (active <= 0 || h.zoneRange <= 0) return;
    h.zoneAcc += active;
    if (h.zoneAcc < 0.4 - 1e-8) return;
    h.zoneAcc = Math.max(0, h.zoneAcc - 0.4);
    const flying = h.id !== "fighter";
    const hit = this.hostsInRange(h.zoneRange, flying);
    for (const e of hit) {
      if (h.zoneDmg > 0) this.heroHurt(e, h.zoneDmg, h.stats.kind);
      if (h.zoneSlow > 0) this.applySlow(e, h.zoneSlow, 0.85);
    }
    this.spawnDecal(h.x, h.z, Math.max(1.2, h.zoneRange * 0.72), h.stats.color, "frost");
    if (h.id === "mage") this.spawnBurst(h.x, 0.85, h.z, h.zoneRange * 0.45, h.stats.color);
  }

  pickHeroTarget(range: number, flying: boolean): Enemy | null {
    const r2 = range * range;
    const id = this.hero.id;
    let best: Enemy | null = null;
    let bestScore = -Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (this.time < e.phaseUntil) continue;
      if (e.flying && !flying) continue;
      const d2 = dist2(this.hero.x, this.hero.z, e.x, e.z);
      if (d2 > r2) continue;
      let score = e.progress - d2 * 0.02;
      if (this.directive === "intercept") score = -this.remainingRoute(e);
      else if (this.directive === "execute") score = -e.hp / e.maxHp;
      else if (id === "fighter") {
        score = -d2 + this.clumpScore(e) * 0.85 + (e.boss ? 48 : 0) + e.hp * 0.015;
      } else if (id === "ranger") {
        score = e.progress + (e.flying ? 10 : 0) + (e.boss ? 24 : 0) - d2 * 0.012;
      } else {
        score = this.clumpScore(e) * 1.25 + e.hp * 0.03 + (e.boss ? 36 : 0) - d2 * 0.008;
      }
      if (this.directive === "siege" && (e.boss || e.elite)) score += 1e6;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  clumpScore(e: Enemy) {
    let n = 0;
    for (const o of this.enemies) {
      if (!o.alive || o.slot === e.slot) continue;
      if (dist2(e.x, e.z, o.x, o.z) <= 1.7 * 1.7) n += 1;
    }
    return n;
  }

  heroHurt(e: Enemy, raw: number, kind: DamageKind | string, mark = false) {
    if (!e.alive) return;
    let amount = raw;
    if (this.directive === "intercept" && this.remainingRoute(e) <= 6) amount *= 1.25;
    if (this.directive === "execute" && e.hp <= e.maxHp * 0.32) amount *= 1.2;
    if (this.directive === "siege" && (e.boss || e.elite)) amount *= 1.2;
    const h = this.hero;
    let branded = false;
    let finished = false;
    if (this.holdActive) amount *= 1.18;
    if (e.alive && e.maxHp > 0 && e.hp / e.maxHp <= 0.32) {
      amount *= 1.4;
      finished = true;
      this.spawnBurst(e.x, e.y + 0.42, e.z, 0.62, "#e07a5a");
      this.spawnBeam(h.x, 1.05, h.z, e.x, e.y + 0.3, e.z, "#e07a5a", 0.1, 0.035, "rail");
    }
    if (mark && e.alive) {
      if (h.focusSlot === e.slot && this.time <= h.focusUntil) h.focusHits += 1;
      else {
        h.focusHits = 1;
        h.focusSlot = e.slot;
      }
      h.focusUntil = this.time + 5.5;
      if (h.focusHits >= 3) {
        amount *= 1.75;
        h.focusHits = 0;
        branded = true;
        this.spawnBurst(e.x, e.y + 0.5, e.z, 0.8, "#f3e2b0");
        this.spawnBeam(h.x, 1.12, h.z, e.x, e.y + 0.35, e.z, "#f3e2b0", 0.14, 0.045, "rail");
      }
      this.hudDirty = true;
    }
    const live = e.alive;
    this.lastHitColor = h.stats.color;
    this.lastHitDx = 0;
    this.lastHitDz = 0;
    this.hurt(e, amount, kind);
    if (live && !e.alive) {
      h.kills += 1;
      if (this.directive === "salvage" && this.salvageCredits < 15 && this.phase === "combat") {
        this.salvageCredits += 3;
        this.gold += 3;
        this.goldEarned += 3;
        this.spawnFloater(e.x, e.y + 1.55, e.z, "+3 cr");
      }
      if (this.time <= h.chainUntil) h.chain += 1;
      else h.chain = 1;
      h.chainUntil = this.time + 7;
      if (h.chain >= 3) {
        h.chain = 0;
        let slot: 0 | 1 | 2 = 0;
        if (h.artCd[1] > h.artCd[slot]) slot = 1;
        if (h.artCd[2] > h.artCd[slot]) slot = 2;
        h.artCd[slot] *= 0.5;
        this.lastEvent = `${HEROES[h.id].name} · chain cut`;
        this.spawnBurst(h.x, 1.15, h.z, 0.9, h.stats.color);
      } else if (finished) {
        this.lastEvent = `${HEROES[h.id].name} · finisher`;
      } else if (branded) {
        this.lastEvent = `${HEROES[h.id].name} · brand`;
      } else {
        this.lastEvent = `${HEROES[h.id].name} · ${h.kills} · chain ${h.chain}`;
      }
      this.hudDirty = true;
    } else if (branded) {
      this.lastEvent = `${HEROES[h.id].name} · brand`;
      this.hudDirty = true;
    }
  }

  fireHero(target: Enemy, mark = true) {
    const h = this.hero;
    const stats = h.stats;
    const kind = stats.kind;
    const y = 1.15;
    const hot = this.time < h.buffUntil;
    if (h.id === "fighter") {
      const rush = hot && h.lastArt === 2;
      const dmg = stats.damage * (rush ? 1.4 : 1);
      this.spawnBurst(target.x, target.y + 0.35, target.z, rush ? 0.85 : 0.55, stats.color);
      this.spawnBeam(h.x, 1.15, h.z, target.x, target.y + 0.32, target.z, stats.color, 0.1, 0.05, "rail");
      this.heroHurt(target, dmg, kind, mark);
      if (hot && h.lastArt === 1) this.applySlow(target, 0.62, 1.15);
      const splash =
        (this.hero.loadout.weapon === "void-greatblade" ? 1.35 : 0.85) * (hot && h.lastArt === 0 ? 1.45 : 1);
      for (const e of this.enemies) {
        if (!e.alive || e.slot === target.slot || e.flying) continue;
        if (dist2(target.x, target.z, e.x, e.z) <= splash * splash) {
          this.heroHurt(e, dmg * 0.45, kind);
          if (hot && h.lastArt === 1) this.applySlow(e, 0.7, 0.85);
        }
      }
    } else if (h.id === "ranger") {
      const bolt = this.bolts.find((b) => !b.alive);
      if (!bolt) {
        this.heroHurt(target, stats.damage, kind, mark);
        if (hot && h.lastArt !== 0) this.applySlow(target, h.lastArt === 1 ? 0.58 : 0.64, 0.85);
        return;
      }
      const dx = target.x - h.x;
      const dy = target.y + 0.25 - y;
      const dz = target.z - h.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const speed = 20;
      bolt.alive = true;
      bolt.kind = "bolt";
      bolt.x = h.x;
      bolt.y = y;
      bolt.z = h.z;
      bolt.vx = (dx / len) * speed;
      bolt.vy = (dy / len) * speed;
      bolt.vz = (dz / len) * speed;
      bolt.speed = speed;
      bolt.damage = stats.damage;
      bolt.splash = 0;
      bolt.slow = 0;
      bolt.slowTime = 0;
      bolt.targetSlot = target.slot;
      bolt.targetGeneration = target.generation;
      bolt.source = null;
      bolt.ttl = 2.2;
      bolt.color = stats.color;
      bolt.fromHero = true;
      bolt.brand = mark;
      bolt.airOnly = false;
      bolt.mark = false;
      bolt.markTime = 0;
      this.spawnBurst(h.x + Math.sin(h.yaw) * 0.5, 1.22, h.z + Math.cos(h.yaw) * 0.5, 0.22, stats.color);
      if (hot && h.lastArt === 1) this.applySlow(target, 0.58, 0.95);
      if (hot && h.lastArt === 2) {
        this.applySlow(target, 0.66, 0.8);
        this.spawnBurst(target.x, target.y + 0.28, target.z, 0.4, stats.color);
      }
    } else {
      this.spawnBeam(h.x, 1.35, h.z, target.x, target.y + 0.28, target.z, stats.color, 0.14, 0.07, "lance");
      this.heroHurt(target, stats.damage, kind, mark);
      if (hot && h.lastArt === 0) {
        for (const e of this.enemies) {
          if (!e.alive || e.slot === target.slot) continue;
          if (dist2(target.x, target.z, e.x, e.z) <= 1.2 * 1.2) this.heroHurt(e, stats.damage * 0.32, kind);
        }
        this.spawnBurst(target.x, target.y + 0.3, target.z, 0.95, stats.color);
      }
      if (hot && h.lastArt === 1) {
        const extra = this.pickHeroTarget(stats.range + 0.8, true);
        if (extra && extra.slot !== target.slot) {
          this.spawnBeam(h.x, 1.28, h.z, extra.x, extra.y + 0.26, extra.z, stats.color, 0.1, 0.05, "lance");
          this.heroHurt(extra, stats.damage * 0.45, kind);
        }
      }
      if (hot && h.lastArt === 2) this.applySlow(target, 0.52, 1.45);
    }
  }

  hostsInRange(range: number, flying: boolean) {
    const r2 = range * range;
    const out: Enemy[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.flying && !flying) continue;
      if (dist2(this.hero.x, this.hero.z, e.x, e.z) <= r2) out.push(e);
    }
    return out;
  }

  faceThreat(flying: boolean, reach = 10) {
    const target = this.pickHeroTarget(reach, flying);
    if (!target) return;
    this.hero.yaw = Math.atan2(target.x - this.hero.x, target.z - this.hero.z);
  }

  hostsOnLine(reach: number, width: number, flying: boolean) {
    const h = this.hero;
    const fx = Math.sin(h.yaw);
    const fz = Math.cos(h.yaw);
    const out: Enemy[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.flying && !flying) continue;
      const dx = e.x - h.x;
      const dz = e.z - h.z;
      const along = dx * fx + dz * fz;
      const perp = Math.abs(dx * fz - dz * fx);
      if (this.time >= e.phaseUntil && along >= 0 && along <= reach + 1e-8 && perp < width) out.push(e);
    }
    return out;
  }

  // Visit each target once before repeating. A kill may recycle a pool slot.
  private *distributeShots(targets: Enemy[], count: number) {
    const queue = targets.map(e => ({ e, generation: e.generation }));
    while (queue.length && count > 0) {
      const entry = queue.shift()!;
      if (!entry.e.alive || entry.e.generation !== entry.generation) continue;
      yield entry.e;
      queue.push(entry);
      count--;
    }
  }

  // Aim a piercing art down the densest visible line. Only scan on cast.
  private aimLine(reach: number, width: number, flying: boolean) {
    const h = this.hero;
    let yaw = h.yaw;
    let count = 0;
    for (const target of this.hostsInRange(reach, flying)) {
      if (target.phaseUntil > this.time) continue;
      h.yaw = Math.atan2(target.x - h.x, target.z - h.z);
      const hits = this.hostsOnLine(reach, width, flying).length;
      if (hits > count) {
        yaw = h.yaw;
        count = hits;
      }
    }
    h.yaw = yaw;
    return count;
  }

  castHeroAbility(slot: 0 | 1 | 2) {
    if (this.carryingHero || this.phase !== "combat") return false;
    const h = this.hero;
    if (h.artCd[slot] > 0) return false;
    const line = (h.id === "fighter" && slot === 2) || (h.id === "ranger" && slot === 1);
    const reach = artReach(h.id, slot, h.loadout);
    const width = h.id === "fighter" ? 0.85 : h.loadout.weapon === "rail-longarm" ? 0.82 : 0.72;
    const available = line
      ? this.aimLine(reach, width, h.stats.hitsFlying)
      : this.hostsInRange(reach, h.stats.hitsFlying).length;
    if (!available) {
      this.lastEvent = HEROES[h.id].arts[slot].name + " · no targets in range";
      this.sfx = "deny";
      this.hudDirty = true;
      return false;
    }
    const stats = h.stats;
    const art = HEROES[h.id].arts[slot];
    const cd = artCooldown(h.id, slot, h.loadout);
    h.artCd[slot] = cd;
    h.artMax[slot] = cd;
    h.lastArt = slot;
    h.swingKind = slot;
    h.swing = HERO_SWING_ART;
    h.swingMax = HERO_SWING_ART;
    let n = 0;
    if (h.id === "fighter") {
      if (!line) this.faceThreat(false, reach);
      const great = h.loadout.weapon === "void-greatblade";
      const aegis = h.loadout.armor === "aegis-plate";
      if (slot === 0) {
        h.buffUntil = this.time + 3.6;
        const hit = this.hostsInRange(reach, false);
        for (const e of hit) {
          this.heroHurt(e, stats.damage * (great ? 2.45 : 2.15), stats.kind);
          n += 1;
        }
        const fx = Math.sin(h.yaw);
        const fz = Math.cos(h.yaw);
        const px = Math.cos(h.yaw);
        const pz = -Math.sin(h.yaw);
        this.spawnBurst(h.x + fx * 0.35 - px * 0.85, 1.35, h.z + fz * 0.35 - pz * 0.85, 0.85, stats.color);
        this.spawnBurst(h.x + fx * 1.05, 0.95, h.z + fz * 1.05, 1.7, stats.color);
        this.spawnBurst(h.x + fx * 1.35 + px * 0.75, 0.48, h.z + fz * 1.35 + pz * 0.75, 1.55, stats.color);
        this.spawnBurst(h.x, 0.55, h.z, 1.25, stats.color);
      } else if (slot === 1) {
        h.buffUntil = this.time + 4.2;
        const hit = this.hostsInRange(reach, false);
        for (const e of hit) {
          this.heroHurt(e, stats.damage * 0.95, stats.kind);
          this.applySlow(e, aegis ? 0.28 : 0.34, aegis ? 4.0 : 3.2);
          n += 1;
        }
        this.spawnBurst(h.x, 1.45, h.z, 1.1, stats.color);
        this.spawnBurst(h.x, 0.45, h.z, 2.8, stats.color);
        this.spawnBurst(h.x, 0.18, h.z, 1.7, "#c4a574");
        this.setHeroField(3.8, stats.range + 1.6 + (aegis ? 0.3 : 0), aegis ? 0.36 : 0.44, 0);
      } else {
        h.buffUntil = this.time + 2.8;
        const hit = this.hostsOnLine(reach, width, false);
        for (const e of hit) {
          this.heroHurt(e, stats.damage * 2.6, stats.kind);
          n += 1;
        }
        const fx = Math.sin(h.yaw);
        const fz = Math.cos(h.yaw);
        this.spawnBeam(h.x, 1.05, h.z, h.x + fx * reach, 0.72, h.z + fz * reach, stats.color, 0.2, 0.12, "rail");
        for (const d of [0.9, 2.0, 3.2, 4.2]) {
          this.spawnBurst(h.x + fx * d, 0.95 - d * 0.06, h.z + fz * d, 0.62, stats.color);
        }
      }
    } else if (h.id === "ranger") {
      if (!line) this.faceThreat(true, reach);
      const marked = this.hostsInRange(reach, true);
      marked.sort((a, b) => dist2(h.x, h.z, a.x, a.z) - dist2(h.x, h.z, b.x, b.z));
      const ghost = h.loadout.armor === "ghost-harness";
      if (slot === 0) {
        h.buffUntil = this.time + 4.0;
        const shots = ghost ? 4 : 3;
        const mx = Math.sin(h.yaw);
        const mz = Math.cos(h.yaw);
        this.spawnBurst(h.x + mx * 0.58, 1.22, h.z + mz * 0.58, 0.28, stats.color);
        for (const e of this.distributeShots(marked, shots)) {
          this.heroHurt(e, stats.damage * 1.7, stats.kind);
          if (e.alive) this.fireHero(e, false);
          n += 1;
        }
      } else if (slot === 1) {
        h.buffUntil = this.time + 3.2;
        const targets = this.hostsOnLine(reach, width, true);
        for (const e of targets) {
          this.heroHurt(e, stats.damage * 2.5, stats.kind);
          this.applySlow(e, 0.48, 2.6);
          this.spawnBeam(h.x, 1.2, h.z, e.x, e.y + 0.25, e.z, stats.color, 0.12, 0.08, "rail");
          n += 1;
        }
        const fx = Math.sin(h.yaw);
        const fz = Math.cos(h.yaw);
        this.spawnBeam(h.x, 1.2, h.z, h.x + fx * reach, 1.1, h.z + fz * reach, stats.color, 0.14, 0.09, "rail");
      } else {
        h.buffUntil = this.time + 3.4;
        const shots = marked.slice(0, ghost ? 10 : 8);
        for (const e of shots) {
          this.heroHurt(e, stats.damage * 0.7, stats.kind);
          this.applySlow(e, 0.52, 1.9);
          this.spawnBurst(e.x, e.y + 0.3, e.z, 0.35, stats.color);
          n += 1;
        }
        this.setHeroField(3.2, stats.range * 0.82 + (ghost ? 0.4 : 0), 0.56, 0);
      }
    } else {
      this.faceThreat(true, reach);
      const crozier = h.loadout.weapon === "nova-crozier";
      const silk = h.loadout.armor === "star-silk";
      if (slot === 0) {
        h.buffUntil = this.time + 3.2;
        const hit = this.hostsInRange(reach, true);
        for (const e of hit) {
          this.heroHurt(e, stats.damage * 1.55, stats.kind);
          n += 1;
        }
        this.spawnBurst(h.x, 1.7, h.z, 1.4, stats.color);
        this.spawnBurst(h.x, 1.15, h.z, 3.4, stats.color);
        this.spawnBurst(h.x, 0.55, h.z, 2.3, stats.color);
        this.setHeroField(2.0, reach * 0.72, 0, stats.damage * 0.08);
      } else if (slot === 1) {
        h.buffUntil = this.time + 3.0;
        const marked = this.hostsInRange(reach, true);
        marked.sort((a, b) => dist2(h.x, h.z, a.x, a.z) - dist2(h.x, h.z, b.x, b.z));
        for (const e of this.distributeShots(marked, crozier ? 5 : 4)) {
          this.heroHurt(e, stats.damage * 1.35, stats.kind);
          this.spawnBeam(h.x, 1.35, h.z, e.x, e.y + 0.28, e.z, stats.color, 0.16, 0.08, "lance");
          n += 1;
        }
      } else {
        h.buffUntil = this.time + 4.6;
        const hit = this.hostsInRange(reach, true);
        for (const e of hit) {
          this.heroHurt(e, stats.damage * 1.45, stats.kind);
          this.applySlow(e, silk ? 0.32 : 0.38, silk ? 4.4 : 3.6);
          n += 1;
        }
        this.spawnBurst(h.x, 1.2, h.z, 4.4, stats.color);
        this.spawnBurst(h.x, 0.55, h.z, 2.2, stats.color);
        this.spawnBurst(h.x, 1.7, h.z, 1.6, stats.color);
        this.setHeroField(4.4, reach * 0.88, silk ? 0.34 : 0.42, stats.damage * 0.1);
      }
    }
    this.lastEvent = n ? `${art.name} · ${n}` : `${art.name} · empty`;
    this.addTrauma(0.28);
    this.sfx = "surge";
    this.hudDirty = true;
    return true;
  }

  laneCommit(t: Tower, def: (typeof TOWERS)[TowerId]): "air" | "ground" | null {
    if (def.airOnly) return "air";
    if (!def.hitsFlying) return "ground";
    if (t.targeting === "air" || t.targeting === "ground") return t.targeting;
    return null;
  }

  bothLanes(x: number, z: number, reach: number) {
    const r2 = reach * reach;
    let air = false;
    let ground = false;
    for (const e of this.enemies) {
      if (!e.alive || this.time < e.phaseUntil) continue;
      if (dist2(x, z, e.x, e.z) > r2) continue;
      if (e.flying) air = true;
      else ground = true;
      if (air && ground) return true;
    }
    return false;
  }

  /** A neighbor inside link range is committed to the other lane. */
  crossCover(t: Tower) {
    const commit = this.laneCommit(t, TOWERS[t.type]);
    if (commit == null) return false;
    const want = commit === "air" ? "ground" : "air";
    const r2 = SYN_RANGE * SYN_RANGE;
    for (const o of this.towers) {
      if (o.id === t.id) continue;
      if (dist2(t.x, t.z, o.x, o.z) > r2) continue;
      if (this.laneCommit(o, TOWERS[o.type]) === want) return true;
    }
    return false;
  }

  /** Lane pressure, plus cross cover when a neighbor holds the other lane. */
  lanePress(t: Tower, def: (typeof TOWERS)[TowerId], flying: boolean, reach: number) {
    const commit = this.laneCommit(t, def);
    if (commit == null) return 1;
    if (commit === "air" && !flying) return 1;
    if (commit === "ground" && flying) return 1;
    let bonus = 0;
    if (this.bothLanes(t.x, t.z, reach)) bonus += LANE_PRESS;
    if (this.crossCover(t)) bonus += CROSS_COVER;
    return 1 + bonus;
  }

  paintedCount() {
    let n = 0;
    for (const e of this.enemies) {
      if (e.alive && this.time < e.markUntil) n += 1;
    }
    return n;
  }

  laneHot(t: Tower) {
    const def = TOWERS[t.type];
    if (this.laneCommit(t, def) == null) return false;
    const reach = towerStats(def, t.level).range * this.reachScale(t);
    return this.bothLanes(t.x, t.z, reach);
  }

  pickTarget(t: Tower, range: number, flying: boolean, airOnly = false): Enemy | null {
    const r2 = range * range;
    const policy = t.targeting;
    const kind = TOWERS[t.type].airOnly ? "flak" : TOWERS[t.type].kind;
    let best: Enemy | null = null;
    let bestScore = -Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (this.time < e.phaseUntil) continue;
      if (airOnly && !e.flying) continue;
      if (!airOnly && e.flying && !flying) continue;
      const d2 = dist2(t.x, t.z, e.x, e.z);
      if (d2 > r2) continue;
      // Unmatched hosts share the fallback score. Ties always favor the exit.
      let score = 0;
      switch (policy) {
        case "first": score = -this.remainingRoute(e); break;
        case "last": score = this.remainingRoute(e); break;
        case "closest": score = -d2; break;
        case "strongest": score = e.hp + e.shieldHp; break;
        case "weakest": score = -(e.hp + e.shieldHp); break;
        case "guard": score = Number(isSentinel(e.type)); break;
        case "hunt": score = Number(isHunter(e.type)); break;
        case "elite": score = Number(e.elite || e.boss); break;
        case "air": score = Number(e.flying); break;
        case "ground": score = Number(!e.flying); break;
        case "rush": score = -this.remainingRoute(e) / Math.max(0.001, this.enemyPace(e)); break;
        case "shield": score = e.shieldHp; break;
        case "marked": score = Number(this.time < e.markUntil); break;
        case "counter": score = ENEMIES[e.type].resist?.[kind] ?? 1; break;
        case "cast": {
          const left = telegraphLeft(ENEMIES[e.type].skill, e.flying, e.skillT);
          if (left != null && this.time >= this.disruptUntil) score = 1 / left;
          break;
        }
      }
      if (!best || score > bestScore ||
          (score === bestScore && this.remainingRoute(e) < this.remainingRoute(best))) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  pulseField(t: Tower, def: (typeof TOWERS)[TowerId], stats: ReturnType<typeof towerStats>, reach = stats.range) {
    const r2 = reach * reach;
    const deep = t.level >= 3;
    const syn = linkMultiplier(this.linkCount(t));
    const rank = deep ? 1.12 : 1;
    const power = this.towerPower(t);
    const press = this.lanePress(t, def, false, reach);
    const dmg = stats.damage * syn * rank * power * press;
    const slow = deep ? Math.min(0.52, def.slow) : def.slow;
    const slowTime = def.slowTime + (deep ? 0.45 : 0);
    let n = 0;
    this.lastHitColor = def.color;
    this.lastHitDx = 0;
    this.lastHitDz = 0;
    for (const e of this.enemies) {
      if (!e.alive || e.flying) continue;
      if (this.time < e.phaseUntil) continue;
      if (dist2(t.x, t.z, e.x, e.z) > r2) continue;
      if (dmg > 0) this.hurt(e, dmg, "bolt", t);
      if (def.slow > 0) this.applySlow(e, slow, slowTime);
      n += 1;
    }
    if (n > 0) this.emit("field", t.x, 0, t.z, def.color, reach, { tower: t.type, level: t.level });
    return n;
  }

  muzzleY(t: Tower) {
    const m = MUZZLE[t.type];
    return (m.y + (t.level - 1) * m.lift) * TOWER_SCALE;
  }

  fire(
    t: Tower,
    target: Enemy,
    def: (typeof TOWERS)[TowerId],
    stats: ReturnType<typeof towerStats>,
  ) {
    const m = MUZZLE[t.type];
    const mz = { fwd: m.fwd * TOWER_SCALE, side: m.side * TOWER_SCALE };
    const muzzleY = this.muzzleY(t);
    this.lastHitColor = def.color;
    this.fireGen += 1;
    const syn = linkMultiplier(this.linkCount(t));
    const rank = t.level >= 3 ? 1.12 : 1;
    const power = this.towerPower(t);
    const reach = stats.range * this.reachScale(t);
    const press = this.lanePress(t, def, target.flying, reach);
    const dmg = stats.damage * syn * rank * power * press;
    // Unit aim on the ground plane, and the barrel tip the shot leaves from.
    const adx = target.x - t.x;
    const adz = target.z - t.z;
    const alen = Math.hypot(adx, adz) || 1;
    const ax = adx / alen;
    const az = adz / alen;
    const side = mz.side ? (t.barrel % 2 === 0 ? -mz.side : mz.side) : 0;
    const mx = t.x + ax * mz.fwd + az * side;
    const mzz = t.z + az * mz.fwd - ax * side;
    t.barrel += 1;
    this.emit("muzzle", mx, muzzleY, mzz, def.color, 1, { dx: ax, dz: az, tower: t.type, level: t.level });
    if (def.kind === "bolt" || def.kind === "shell") {
      const lead = def.kind === "shell" ? 0.35 : 0.12;
      const aimX = target.x + target.vx * lead;
      const aimZ = target.z + target.vz * lead;
      const aimY = target.y + 0.2;
      const speed = def.kind === "shell" ? 11 : 18;
      const shots = t.type === "pulse" && t.level >= 3 ? 2 : 1;
      for (let s = 0; s < shots; s++) {
        const bolt = this.bolts.find((b) => !b.alive);
        if (!bolt) break;
        const spread = shots === 2 ? (s === 0 ? -0.08 : 0.08) : 0;
        // Twin shots leave from both barrels; single shots alternate. The
        // flight line is still aimed from the pad centre, as before.
        const sd = shots === 2 ? (s === 0 ? -mz.side : mz.side) : side;
        const ox = t.x + ax * mz.fwd + az * sd;
        const oz = t.z + az * mz.fwd - ax * sd;
        const dx = aimX - ox;
        const dy = aimY - muzzleY;
        const dz = aimZ - oz;
        const len = Math.hypot(dx, dy, dz) || 1;
        bolt.alive = true;
        bolt.kind = def.kind === "shell" ? "shell" : "bolt";
        bolt.x = ox;
        bolt.y = muzzleY;
        bolt.z = oz;
        bolt.sx = ox;
        bolt.sy = muzzleY;
        bolt.sz = oz;
        bolt.dist0 = Math.hypot(dx, dz) || 0.001;
        bolt.level = t.level;
        bolt.vx = (dx / len) * speed + spread * 4;
        bolt.vy = (dy / len) * speed;
        bolt.vz = (dz / len) * speed;
        bolt.speed = speed;
        bolt.damage = dmg;
        const deepFrost = t.level >= 3 && t.type === "frost";
        const deepFlak = t.level >= 3 && t.type === "flak";
        bolt.splash = stats.splash * (deepFrost || deepFlak ? 1.2 : 1);
        bolt.slow = deepFrost ? Math.min(0.32, def.slow) : deepFlak ? Math.min(0.36, def.slow) : def.slow;
        bolt.slowTime = def.slowTime + (t.level >= 3 ? 0.6 : 0);
        bolt.targetSlot = target.slot;
        bolt.targetGeneration = target.generation;
        bolt.source = t;
        bolt.ttl = 2.4;
        bolt.color = def.color;
        bolt.fromHero = false;
        bolt.brand = false;
        bolt.airOnly = !!def.airOnly;
        bolt.mark = t.type === "mark";
        bolt.markTime = t.type === "mark" ? MARK_TIME + (t.level >= 3 ? 0.9 : 0) : 0;
      }
    } else if (def.kind === "beam") {
      const wide = t.level >= 3;
      this.lastHitDx = ax;
      this.lastHitDz = az;
      this.spawnBeam(
        mx,
        muzzleY,
        mzz,
        target.x,
        target.y + 0.2,
        target.z,
        def.color,
        0.1,
        wide ? 0.085 : 0.05,
        "lance",
      );
      this.hurt(target, dmg, "beam", t);
      if (def.slow > 0) {
        const deep = t.level >= 3;
        this.applySlow(target, deep ? Math.min(0.62, def.slow) : def.slow, def.slowTime + (deep ? 0.35 : 0));
      }
      if (wide) {
        // Wide Lance: the overcharged beam splits onto one neighbouring host.
        const split = this.nearestEnemy(target.x, target.z, 1.35, new Set([target.slot]), def.hitsFlying);
        if (split) {
          this.spawnBeam(target.x, target.y + 0.2, target.z, split.x, split.y + 0.2, split.z, def.color, 0.09, 0.06, "lance");
          this.hurt(split, dmg * 0.5, "beam", t);
        }
      }
    } else if (def.kind === "rail") {
      const dx = target.x - t.x;
      const dz = target.z - t.z;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const endX = t.x + ux * reach;
      const endZ = t.z + uz * reach;
      const width = t.level >= 3 ? 0.82 : 0.55;
      this.lastHitDx = ux;
      this.lastHitDz = uz;
      this.spawnBeam(mx, muzzleY, mzz, endX, muzzleY - 0.25, endZ, def.color, t.type === "rail" ? 0.42 : 0.26, width * 0.34, "rail");
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.flying && !def.hitsFlying) continue;
        const px = e.x - t.x;
        const pz = e.z - t.z;
        const along = px * ux + pz * uz;
        if (along < 0 || along > reach) continue;
        const cx = t.x + ux * along;
        const cz = t.z + uz * along;
        if (dist2(cx, cz, e.x, e.z) < width * width) this.hurt(e, dmg, "rail", t);
      }
      this.addTrauma(0.12);
    } else if (def.kind === "chain") {
      const hit = new Set<number>();
      let cur: Enemy | null = target;
      let fromX = mx;
      let fromY = muzzleY;
      let fromZ = mzz;
      const jumps = Math.max(1, stats.chain) + (t.level >= 3 ? 1 : 0);
      for (let i = 0; i < jumps && cur; i++) {
        hit.add(cur.slot);
        const cl = Math.hypot(cur.x - fromX, cur.z - fromZ) || 1;
        this.lastHitDx = (cur.x - fromX) / cl;
        this.lastHitDz = (cur.z - fromZ) / cl;
        this.spawnBeam(fromX, fromY, fromZ, cur.x, cur.y + 0.25, cur.z, def.color, 0.18, 0.045, "chain");
        this.hurt(cur, dmg * (1 - i * 0.18), "chain", t);
        fromX = cur.x;
        fromY = cur.y + 0.25;
        fromZ = cur.z;
        cur = this.nearestEnemy(fromX, fromZ, 3.3, hit, true);
      }
    }
    this.hudDirty = true;
  }

  nearestEnemy(x: number, z: number, range: number, exclude: Set<number>, flying: boolean) {
    const r2 = range * range;
    let best: Enemy | null = null;
    let bestD = Infinity;
    for (const e of this.enemies) {
      if (!e.alive || exclude.has(e.slot)) continue;
      if (this.time < e.phaseUntil) continue;
      if (e.flying && !flying) continue;
      const d = dist2(x, z, e.x, e.z);
      if (d < r2 && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private boltTarget(b: Bolt) {
    const target = this.enemies[b.targetSlot];
    return target?.generation === b.targetGeneration && target.alive ? target : undefined;
  }

  moveBolts(dt: number) {
    for (const b of this.bolts) {
      if (!b.alive) continue;
      b.ttl -= dt;
      if (b.ttl <= 0) {
        b.alive = false;
        continue;
      }
      if (b.kind === "bolt") {
        const t = this.boltTarget(b);
        if (!t) {
          b.alive = false;
          continue;
        }
        const dx = t.x - b.x;
        const dy = t.y + 0.2 - b.y;
        const dz = t.z - b.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        b.vx = (dx / len) * b.speed;
        b.vy = (dy / len) * b.speed;
        b.vz = (dz / len) * b.speed;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.kind === "shell") {
        this.landShell(b);
      } else {
        const t = this.boltTarget(b);
        if (t && dist2(b.x, b.z, t.x, t.z) < 0.38 * 0.38 && Math.abs(b.y - t.y) < 0.9) {
          if (b.mark) t.markUntil = Math.max(t.markUntil, this.time + b.markTime);
          this.lastHitDx = b.vx / b.speed;
          this.lastHitDz = b.vz / b.speed;
          this.lastHitColor = b.color;
          if (b.fromHero) this.heroHurt(t, b.damage, "bolt", b.brand);
          else this.hurt(t, b.damage, "bolt", b.source);
          b.alive = false;
        }
      }
    }
  }

  /**
   * Burst a shell on its host, or else where it was aimed. It flies a little
   * past that point only while the host is still just ahead of it.
   */
  landShell(b: Bolt) {
    const t = this.boltTarget(b);
    if (t && dist2(b.x, b.z, t.x, t.z) < 0.4 * 0.4) {
      this.splashAt(b.x, b.y, b.z, b);
      b.alive = false;
      return;
    }
    const flown = Math.hypot(b.x - b.sx, b.z - b.sz);
    if (flown < b.dist0 && b.ttl >= 0.05) return;
    const ahead = !!t && (t.x - b.x) * b.vx + (t.z - b.z) * b.vz > 0;
    if (ahead && dist2(b.x, b.z, t.x, t.z) <= SHELL_CHASE * SHELL_CHASE && b.ttl >= 0.05) return;
    // A frame can carry it past the mark; pull the burst back onto it.
    let { x, y, z } = b;
    if (!ahead && flown > b.dist0) {
      const k = b.dist0 / flown;
      x = b.sx + (x - b.sx) * k;
      y = b.sy + (y - b.sy) * k;
      z = b.sz + (z - b.sz) * k;
    }
    this.splashAt(x, y, z, b);
    b.alive = false;
  }

  splashAt(x: number, y: number, z: number, b: Bolt) {
    const r2 = b.splash * b.splash;
    this.lastHitColor = b.color;
    this.lastHitDx = 0;
    this.lastHitDz = 0;
    this.emit(b.airOnly ? "flak" : "blast", x, Math.max(0.1, y), z, b.color, b.splash, { level: b.level });
    if (b.slow > 0) this.spawnDecal(x, z, b.splash, b.color, "frost");
    this.addTrauma(0.16);
    const kind = b.airOnly ? "flak" : "shell";
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (b.airOnly ? !e.flying : e.flying) continue;
      if (dist2(x, z, e.x, e.z) <= r2) {
        this.hurt(e, b.damage, kind, b.source);
        if (b.slow > 0) this.applySlow(e, b.slow, b.slowTime);
      }
    }
  }

  hurt(e: Enemy, raw: number, kind: DamageKind | string, source: Tower | null = null) {
    if (!e.alive) return;
    const def = ENEMIES[e.type];
    let armor = e.armor;
    if (this.time < e.hardenUntil) armor += 5;
    if (kind === "rail" || kind === "chain") armor *= 0.35;
    if (source && this.kit === "puncture") armor *= .5;
    const resist = def.resist?.[kind as DamageKind] ?? 1;
    let dmg = Math.max(1, (raw - armor) * resist);
    if (source && this.kit === "rupture" && (this.time < e.slowUntil ||
        (this.time < this.stasisUntil && !def.immuneSlow))) dmg *= 1.2;
    if (source && this.kit === "defense" && this.inPerimeter(e.x, e.z)) dmg *= 1.3;
    dmg *= this.charterHit(e.flying);
    if (this.time < e.markUntil) dmg *= 1 + MARK_TAKEN;
    if (e.shieldHp > 0) {
      const absorb = Math.min(e.shieldHp, dmg);
      e.shieldHp -= absorb;
      dmg -= absorb;
      if (dmg <= 0) {
        e.hitFlash = 0.45;
        this.emit("hit", e.x, e.y + 0.3, e.z, "#9fd8ff", 1, { src: "shield", enemy: e.type });
        return;
      }
    }
    e.hp -= dmg;
    e.hitFlash = 1;
    if (kind !== "surge") {
      this.emit("hit", e.x, e.y + 0.2, e.z, this.lastHitColor, e.boss ? 1.5 : 1, {
        src: kind,
        enemy: e.type,
        dx: this.lastHitDx,
        dz: this.lastHitDz,
      });
    }
    if (def.skill === "harden") e.hardenUntil = this.time + 2.2;
    if (e.hp > 0 && e.boss && !e.enraged && e.maxHp > 0 && e.hp / e.maxHp <= 0.42) {
      e.enraged = true;
      e.sprintUntil = this.time + 2.8;
      e.hardenUntil = Math.max(e.hardenUntil, this.time + 3.2);
      if (def.skill === "shield") e.shieldHp = Math.max(e.shieldHp, 90);
      this.spawnBurst(e.x, e.y + 0.8, e.z, 1.4, "#e07a5a");
      this.lastEvent = `${def.name} · enraged`;
      this.addTrauma(0.35);
      this.hudDirty = true;
    }
    if (e.hp <= 0) this.kill(e, source);
  }

  kill(e: Enemy, source: Tower | null = null) {
    if (this.kit === "siphon") {
      this.surgeCd = Math.max(0, this.surgeCd - .4);
      this.overclockCd = Math.max(0, this.overclockCd - .4);
    }
    if (ENEMIES[e.type].skill === "spite") {
      let best: Tower | null = null;
      let bestD = 7.2 * 7.2;
      for (const t of this.towers) {
        const d = dist2(e.x, e.z, t.x, t.z);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      this.spawnBurst(e.x, e.y + 0.45, e.z, 0.9, "#e07a5a");
      if (best) {
        best.cooldown = Math.max(best.cooldown, 0.75);
        this.spawnBeam(e.x, e.y + 0.4, e.z, best.x, 0.9, best.z, "#e07a5a", 0.2, 0.05, "chain");
        this.spawnBurst(best.x, 0.85, best.z, 0.55, "#e07a5a");
      }
    }
    if (ENEMIES[e.type].skill === "split") {
      const lane = e.lane;
      this.spawnEnemy("mite", {
        x: e.x + 0.18,
        z: e.z,
        y: e.y,
        wp: e.wp,
        progress: e.progress,
        lane: lane + 0.12,
        gold: 2,
        pathId: e.pathId,
      });
      this.spawnEnemy("mite", {
        x: e.x - 0.18,
        z: e.z,
        y: e.y,
        wp: e.wp,
        progress: e.progress,
        lane: lane - 0.12,
        gold: 2,
        pathId: e.pathId,
      });
    }
    e.alive = false;
    if (this.time < this.comboUntil) this.combo = Math.min(8, this.combo + 1);
    else this.combo = 1;
    this.comboUntil = this.time + 1.4;
    const extra = this.combo > 1 ? this.combo - 1 : 0;
    const pay = Math.round((e.gold + extra) * (this.hasCharter("bounty") ? 1.18 : 1));
    if ((e.elite || e.boss) && this.phase === "combat" && !this.brokerPaid && this.modules.includes("broker")) {
      this.brokerPaid = true;
      this.gold += BROKER_PAY;
      this.goldEarned += BROKER_PAY;
      this.keepReport.credits += BROKER_PAY;
      this.spawnFloater(e.x, e.y + 1.8, e.z, `Broker +${BROKER_PAY}`);
    }
    this.gold += pay;
    this.goldEarned += pay;
    this.kills += 1;
    if (isSentinel(e.type)) {
      this.cells++;
      this.spawnFloater(e.x, e.y+1.5, e.z, "+1 cell");
    }
    if (isHunter(e.type)) {
      this.samples++;
      if (this.samples % 3 === 0) this.spawnFloater(e.x, e.y + 1.4, e.z, "Disrupt +1");
    }
    if (source) source.kills += 1;
    this.hudDirty = true;
    this.emit("death", e.x, e.y, e.z, "#ffffff", e.scale, { enemy: e.type, dx: Math.sin(e.yaw), dz: Math.cos(e.yaw) });
    this.spawnFloater(e.x, e.y + 0.8, e.z, `+${pay}`);
    this.sfx = "boom";
    if (e.boss) this.addTrauma(0.45);
    else this.addTrauma(0.06);
  }

  spawnBeam(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    color: string,
    ttl: number,
    width: number,
    style: BeamStyle = "lance",
  ) {
    const b = this.beams.find((x) => !x.alive);
    if (!b) return;
    b.alive = true;
    b.style = style;
    b.x1 = x1;
    b.y1 = y1;
    b.z1 = z1;
    b.x2 = x2;
    b.y2 = y2;
    b.z2 = z2;
    b.ttl = ttl;
    b.maxTtl = ttl;
    b.color = color;
    b.width = width;
    b.seed = Math.random() * 100;
  }

  spawnDecal(x: number, z: number, size: number, color: string, kind: DecalKind = "frost") {
    const d = this.decals.find((g) => !g.alive);
    if (!d) return;
    const life = kind === "frost" ? 2.6 : 0.55;
    d.alive = true;
    d.kind = kind;
    d.x = x;
    d.z = z;
    d.size = size;
    d.color = color;
    d.ttl = life;
    d.maxTtl = life;
  }

  spawnBurst(x: number, y: number, z: number, size: number, color: string) {
    const b = this.bursts.find((x) => !x.alive);
    if (!b) return;
    b.alive = true;
    b.x = x;
    b.y = y;
    b.z = z;
    b.size = size;
    b.color = color;
    b.ttl = 0.32;
    b.maxTtl = 0.32;
    this.emit("burst", x, y, z, color, size);
  }

  spawnFloater(x: number, y: number, z: number, text: string) {
    const f = this.floaters.find((x) => !x.alive);
    if (!f) return;
    f.alive = true;
    f.x = x;
    f.y = y;
    f.z = z;
    f.text = text;
    f.ttl = 0.7;
  }

  livingCount() {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  checkWaveEnd() {
    if (this.phase !== "combat") return;
    if (this.spawnI < this.spawnQueue.length) return;
    if (this.livingCount() > 0) return;
    const clean = this.waveLeaks === 0;
    this.boostedId = null;
    this.exposedUntil = this.stasisUntil = this.disruptUntil = 0;
    this.streak = clean ? this.streak + 1 : 0;
    this.menderStreak = clean && this.modules.includes("mender") ? (this.menderStreak + 1) % 3 : 0;
    if (clean && !this.menderStreak && this.modules.includes("mender") && this.lives < this.maxLives()) {
      this.lives++;
      this.keepReport.healed++;
      const core = this.endWorld();
      this.spawnFloater(core.x, 2, core.z, "Mender +1");
    }
    const reward = clean && this.streak % 3 === 0 ? STREAK_PAY : 0;
    const bounty = clean ? this.bounty(this.wave - 1) + (this.kit === "bounty" ? 18 : 0) : 0;
    const purse = clean ? 6 + this.wave * 2 + reward + bounty : 0;
    if (bounty) this.spawnFloater(0, 3, 0, `Bounty +${bounty}`);
    if (reward) this.spawnFloater(0, 2, 0, `Streak +${reward}`);
    if (purse > 0) {
      this.gold += purse;
      this.goldEarned += purse;
      this.cleanWaves += 1;
    }
    this.holdActive = false;
    this.pendingHold = clean;
    if (!this.breach && this.wave >= this.map.waves.length) {
      this.intactPurse = this.lives * 5;
      this.gold += this.intactPurse;
      this.goldEarned += this.intactPurse;
      this.phase = "won";
      this.hudDirty = true;
      const core = this.endWorld();
      this.emit("won", core.x, 1.2, core.z, "#ffffff", 1);
      this.lastEvent =
        this.intactPurse > 0 ? `Base holds · +${this.intactPurse} intact` : "Base holds";
      this.addTrauma(0.3);
      return;
    }
    this.phase = "build";
    this.buildClock = 0;
    this.autoT = 0;
    this.maybeOffer();
    this.hudDirty = true;
    const breachN = this.wave - this.map.waves.length;
    this.lastEvent = this.breach
      ? clean
        ? `Breach ${breachN} clear · +${purse} clean`
        : `Breach ${breachN} clear · base bled`
      : clean
        ? `Incursion ${this.wave} clear · +${purse} clean`
        : `Incursion ${this.wave} clear · base bled`;
  }

  /** A host is close enough that the next few steps can touch the core. */
  coreContact(): boolean {
    if (this.phase !== "combat") return false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const wps = this.paths[e.pathId] ?? this.waypoints;
      if (wps.length > 0 && wps.length - e.wp <= 4) return true;
    }
    return false;
  }

  threatLine(): string | null {
    if (this.phase === "combat") {
      for (const e of this.enemies) {
        if (e.alive && e.boss) return `${ENEMIES[e.type].name} on the field`;
      }
      for (const e of this.enemies) {
        if (e.alive && e.elite) return "Elite on the field";
      }
      return null;
    }
    if (this.phase !== "build") return null;
    const def = this.waveDef(this.wave);
    if (!def) return null;
    const boss = def.groups.find((g) => ENEMIES[g.enemy].boss);
    if (boss) return `${ENEMIES[boss.enemy].name} inbound`;
    const hot = def.groups.find((g) => {
      const skill = ENEMIES[g.enemy].skill;
      return (
        skill === "veil" ||
        skill === "sap" ||
        skill === "spite" ||
        skill === "call" ||
        skill === "blink" ||
        skill === "graft" ||
        skill === "jam" ||
        skill === "anchor"
      );
    });
    if (hot) {
      const d = ENEMIES[hot.enemy];
      return d.skill ? `${d.name} · ${SKILL_COPY[d.skill]}` : d.name;
    }
    if (this.nextWaveGroups().some((g) => g.elite)) {
      return "An elite trails this wave";
    }
    return null;
  }

  /** Hosts in a group after wave inflation and the stratum's pack size. */
  scaledCount(enemy: EnemyId, base: number, waveIndex: number) {
    if (isHunter(enemy) || isSentinel(enemy)) return base;
    const n = inflateSpawnCount(enemy, base, waveIndex);
    if (ENEMIES[enemy].boss) return n;
    return Math.max(1, Math.round(n * stageOf(this.map.id, this.stage).pack));
  }

  pathCountForIndex(waveIndex: number) {
    const every = gateEvery(stageOf(this.map.id, this.stage));
    return Math.min(this.paths.length, 1 + Math.floor(Math.max(0, waveIndex) / every));
  }

  activePathCount() {
    const idx = this.phase === "combat" ? this.wave - 1 : this.wave;
    return this.pathCountForIndex(Math.max(0, idx));
  }

  activePaths() {
    return this.paths.slice(0, this.activePathCount());
  }

  endWorld() {
    const last = this.waypoints[this.waypoints.length - 1];
    return last ?? { x: 0, y: 0, z: 0 };
  }

  maxLives() {
    return this.lifeBase + this.bonusLives;
  }

  hasCharter(id: CharterId) {
    return this.charters.includes(id);
  }

  /** Opening build, and the build before each new gate. One offer at a time. */
  maybeOffer() {
    if (this.phase !== "build" || this.breach || this.offer) return;
    if (this.wave > 0 && !this.opensGate(this.wave)) return;
    const pool = CHARTER_ORDER.filter((id) => !this.charters.includes(id));
    if (pool.length === 0) return;
    let s = (this.layoutSeed ^ (this.wave + 1) * 97 ^ 0x9e3779b9) >>> 0;
    const rnd = () => {
      s = Math.imul(s, 1664525) + 1013904223;
      s >>>= 0;
      return s / 0xffffffff;
    };
    const bag = [...pool];
    const pick: CharterId[] = [];
    while (pick.length < 3 && bag.length > 0) {
      pick.push(bag.splice(Math.floor(rnd() * bag.length), 1)[0]);
    }
    this.offer = pick;
    this.charterGen += 1;
    this.hudDirty = true;
  }

  rerollCharter() {
    if (!this.rerollReady || this.phase !== "build" || !this.offer) return false;
    const pool = CHARTER_ORDER.filter(id => !this.charters.includes(id) && !this.offer?.includes(id));
    if (!pool.length) return false;
    const offset = this.layoutSeed % pool.length;
    const fresh = [...pool.slice(offset), ...pool.slice(0, offset)];
    this.offer = [...fresh, ...this.offer].slice(0, 3);
    this.rerollReady = false;
    this.charterGen++;
    this.hudDirty = true;
    return true;
  }

  pickCharter(id: CharterId) {
    if (!this.offer?.includes(id) || this.charters.includes(id)) return false;
    this.charters.push(id);
    if (id === "reserve") {
      this.gold += RESERVE_GOLD;
      this.goldEarned += RESERVE_GOLD;
    }
    if (id === "integrity") {
      this.bonusLives += INTEGRITY_LIVES;
      this.lives += INTEGRITY_LIVES;
    }
    this.offer = null;
    this.charterGen += 1;
    this.lastEvent = `Charter · ${CHARTERS[id].name}`;
    this.hudDirty = true;
    this.sfx = "ui";
    return true;
  }

  charterHit(flying: boolean) {
    let m = this.hasCharter("battery") ? 1.08 : 1;
    if (flying && this.hasCharter("sky")) m *= 1.12;
    if (!flying && this.hasCharter("ground")) m *= 1.12;
    return m;
  }

  sightMul() {
    return this.hasCharter("sight") ? 1.08 : 1;
  }

  baseRank(id: BaseAddonId) {
    if (id === "plate") return this.basePlate;
    if (id === "snare") return this.baseSnare;
    if (id === "spire") return this.baseGun;
    return this.baseMantle;
  }

  get lastFitting() {
    return this.fittings.at(-1);
  }

  undoFitting() {
    if (this.phase !== "build") return false;
    const fitting = this.fittings.pop();
    if (!fitting) return false;
    if (fitting.id === "plate") {
      const amount = BASE_PLATE[this.baseClass][--this.basePlate];
      this.lives -= amount;
      this.bonusLives -= amount;
    } else if (fitting.id === "spire") {
      this.baseGun--;
      this.baseGunCd = fitting.cooldown;
    } else if (fitting.id === "mantle") {
      this.baseMantle--;
      this.mantleReady = fitting.ready;
    } else this.baseSnare--;
    this.gold += fitting.cost;
    this.orders++;
    this.hudDirty = true;
    this.lastEvent = `${BASE_ADDONS[fitting.id].name} undone · +${fitting.cost} credits`;
    return true;
  }

  buyBaseAddon(id: BaseAddonId) {
    const spec = BASE_ADDONS[id];
    const rank = this.baseRank(id);
    if (this.phase !== "build" || rank >= BASE_RANK_MAX) {
      this.lastEvent = rank >= BASE_RANK_MAX ? `${spec.name} is at full rank` : "Add-ons fit between incursions";
      this.sfx = "deny";
      this.denyGen += 1;
      this.hudDirty = true;
      return false;
    }
    const cost = spec.costs[rank];
    if (this.gold < cost) {
      this.sfx = "deny";
      this.denyGen += 1;
      this.denyShort = cost - this.gold;
      this.lastEvent = `Need ${this.denyShort} more credits`;
      this.hudDirty = true;
      return false;
    }
    this.fittings.push({ id, cost, ready: this.mantleReady, cooldown: this.baseGunCd });
    this.gold -= cost;
    const next = rank + 1;
    if (id === "plate") {
      const n = BASE_PLATE[this.baseClass][rank];
      this.basePlate = next;
      this.bonusLives += n;
      this.lives += n;
      this.lastEvent = `${BASES[this.baseClass].keep} · plate ${next} +${n}`;
    } else if (id === "snare") {
      this.baseSnare = next;
      this.lastEvent = `${BASES[this.baseClass].keep} · snare ${next}`;
    } else if (id === "spire") {
      this.baseGun = next;
      const guns = BASE_GUN[this.baseClass];
      this.baseGunCd = rank ? this.baseGunCd * guns[rank - 1].rate / guns[rank].rate : 0.35;
      this.lastEvent = `${BASES[this.baseClass].keep} · spire ${next}`;
    } else {
      this.baseMantle = next;
      this.mantleReady = true;
      this.lastEvent = `${BASES[this.baseClass].keep} · mantle ${next}`;
    }
    this.sfx = "ui";
    this.hudDirty = true;
    return true;
  }

  tickBase(dt: number) {
    if (this.phase !== "combat" || (this.baseSnare <= 0 && this.baseGun <= 0)) return;
    const end = this.endWorld();
    const color = BASES[this.baseClass].color;
    this.lastHitColor = color;
    this.lastHitDx = 0;
    this.lastHitDz = 0;
    if (this.baseSnare > 0) {
      const slow = BASE_SNARE[this.baseClass][this.baseSnare - 1];
      const reach = BASE_SNARE_REACH[this.baseSnare - 1];
      const r2 = reach * reach;
      this.baseSnareAcc += dt;
      const pulse = this.baseSnareAcc + 1e-9 >= 0.7;
      if (pulse) {
        this.baseSnareAcc = Math.max(0, this.baseSnareAcc - 0.7);
        this.spawnDecal(end.x, end.z, reach * 0.55, color, "frost");
      }
      const chip = pulse && this.baseSnare >= 3 ? BASE_SNARE_CHIP[this.baseClass] : 0;
      for (const e of this.enemies) {
        if (!e.alive || this.time < e.phaseUntil) continue;
        if (dist2(end.x, end.z, e.x, e.z) > r2) continue;
        // Refresh equal strength until a host leaves, preserving stronger slows.
        this.applySlow(e, slow, 0.45);
        if (chip > 0) this.keepHit(e, chip);
      }
    }
    if (this.baseGun <= 0) return;
    this.baseGunCd = Math.max(0, this.baseGunCd - dt);
    if (this.baseGunCd > 0) return;
    const gun = BASE_GUN[this.baseClass][this.baseGun - 1];
    const reach = BASE_GUN_REACH[this.baseGun - 1];
    const r2 = reach * reach;
    let best: Enemy | null = null;
    let bestP = -Infinity;
    for (const e of this.enemies) {
      if (!e.alive || this.time < e.phaseUntil) continue;
      if (dist2(end.x, end.z, e.x, e.z) > r2) continue;
      const urgency = -this.remainingRoute(e);
      if (urgency >= bestP) {
        bestP = urgency;
        best = e;
      }
    }
    if (!best) return;
    this.baseGunCd = 1 / gun.rate;
    this.spawnBeam(end.x, 1.55, end.z, best.x, best.y + 0.3, best.z, color, 0.14, 0.05, "lance");
    this.spawnBurst(end.x, 1.6, end.z, 0.28, color);
    const x = best.x, z = best.z;
    if (this.keepHit(best, gun.damage)) {
      if (gun.slow > 0) this.applySlow(best, gun.slow, gun.slowTime);
      if (gun.mark) best.markUntil = Math.max(best.markUntil, this.time + gun.markTime);
    }
    if (this.baseClass === "mech" && this.baseGun >= 3) {
      const nearby = this.enemies
        .filter(o => o.alive && o.slot !== best.slot && o.phaseUntil <= this.time && dist2(x, z, o.x, o.z) <= 1.15 ** 2)
        .sort((a, b) => dist2(x, z, a.x, a.z) - dist2(x, z, b.x, b.z));
      for (const other of nearby.slice(0, 3)) this.keepHit(other, gun.damage * 0.4);
    }
  }

  startWorld() {
    return this.waypoints[0] ?? { x: 0, y: 0, z: 0 };
  }
}

export const engine = new GameEngine();
