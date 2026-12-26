import {
  ENEMIES,
  MAX_BEAMS,
  MAX_BOLTS,
  MAX_ENEMIES,
  MAX_FLOATERS,
  MUZZLE,
  OVERCLOCK_CD,
  OVERCLOCK_DUR,
  STEP,
  SURGE_CD,
  SYN_RANGE,
  TOWERS,
  towerStats,
  upgradeCost,
} from "./config";
import { MAPS, cellToWorld } from "./maps";
import type {
  Beam,
  BeamKind,
  Bolt,
  Enemy,
  EnemyId,
  Floater,
  FxEvent,
  FxKind,
  MapDef,
  MapId,
  Targeting,
  Tower,
  TowerId,
} from "./types";

export type CombatPhase = "idle" | "build" | "combat" | "won" | "lost";

type SpawnEvent = { t: number; type: EnemyId };

function dist2(ax: number, ay: number, bx: number, by: number) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export class GameEngine {
  map: MapDef = MAPS.mycelion;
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
  padWorld: { x: number; z: number }[] = [];
  occupied: number[] = [];

  towers: Tower[] = [];
  enemies: Enemy[] = [];
  bolts: Bolt[] = [];
  beams: Beam[] = [];
  floaters: Floater[] = [];
  /** Cosmetic event queue. The renderer drains it every frame. */
  fx: FxEvent[] = [];

  spawnQueue: SpawnEvent[] = [];
  spawnT = 0;
  spawnI = 0;
  remainingInWave = 0;

  nextTowerId = 1;
  hudDirty = true;
  lastEvent: string | null = null;
  spawnGen = 0;
  sfx: "place" | "shoot" | "boom" | "leak" | "wave" | "ui" | "surge" | "overclock" | null = null;
  speed = 1;
  autoWave = false;
  autoT = 0;
  buildClock = 0;
  combo = 0;
  comboUntil = 0;
  goldEarned = 0;
  surgeCd = 0;
  overclockCd = 0;
  overclockUntil = 0;
  lastBonus = 0;
  lastShooter: Tower | null = null;
  fireGen = 0;
  /** Travel direction of the shot that last landed; steers impact sparks. */
  lastHitDx = 0;
  lastHitDz = 0;
  lastHitColor = "#ffffff";

  constructor() {
    this.resetPools();
  }

  resetPools() {
    this.enemies = Array.from({ length: MAX_ENEMIES }, (_, slot) => this.emptyEnemy(slot));
    this.bolts = Array.from({ length: MAX_BOLTS }, (_, slot) => this.emptyBolt(slot));
    this.beams = Array.from({ length: MAX_BEAMS }, (_, slot) => this.emptyBeam(slot));
    this.floaters = Array.from({ length: MAX_FLOATERS }, (_, slot) => this.emptyFloater(slot));
  }

  emptyEnemy(slot: number): Enemy {
    return {
      slot,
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
      progress: 0,
      vx: 0,
      vz: 0,
      slowUntil: 0,
      slowFactor: 1,
      hitFlash: 0,
      lane: 0,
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
      ttl: 0,
      color: "#fff",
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
      kind: "beam",
      seed: 0,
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

  load(id: MapId) {
    const map = MAPS[id];
    this.map = map;
    this.phase = "build";
    this.gold = map.startGold;
    this.lives = map.lives;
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
    this.occupied = Array(map.pads.length).fill(-1);
    this.nextTowerId = 1;
    this.spawnQueue = [];
    this.spawnI = 0;
    this.spawnT = 0;
    this.remainingInWave = 0;
    this.resetPools();
    this.fx = [];
    this.waypoints = map.path.map((p) => {
      const w = cellToWorld(p.c, p.r, map.cols, map.rows);
      return { x: w.x, y: 0, z: w.z };
    });
    this.padWorld = map.pads.map((p) => cellToWorld(p.c, p.r, map.cols, map.rows));
    this.hudDirty = true;
    this.lastEvent = `${map.name} · core online`;
    this.spawnGen = 0;
    this.sfx = null;
    this.speed = 1;
    this.autoWave = false;
    this.autoT = 0;
    this.buildClock = 0;
    this.combo = 0;
    this.comboUntil = 0;
    this.goldEarned = 0;
    this.surgeCd = 0;
    this.overclockCd = 0;
    this.overclockUntil = 0;
    this.lastBonus = 0;
  }

  startWave() {
    if (this.phase !== "build") return false;
    if (this.wave >= this.map.waves.length) return false;
    const bonus = this.earlyBonus();
    if (bonus > 0) {
      this.gold += bonus;
      this.goldEarned += bonus;
      this.lastBonus = bonus;
    } else {
      this.lastBonus = 0;
    }
    const def = this.map.waves[this.wave];
    this.spawnQueue = [];
    for (const g of def.groups) {
      for (let i = 0; i < g.count; i++) {
        this.spawnQueue.push({ t: g.delay + i * g.interval, type: g.enemy });
      }
    }
    this.spawnQueue.sort((a, b) => a.t - b.t);
    this.spawnI = 0;
    this.spawnT = 0;
    this.remainingInWave = this.spawnQueue.length;
    this.phase = "combat";
    this.wave += 1;
    this.hudDirty = true;
    this.lastEvent = bonus > 0 ? `Incursion ${this.wave} · +${bonus} early` : `Incursion ${this.wave} of ${this.map.waves.length}`;
    this.addTrauma(0.18);
    this.sfx = "wave";
    this.autoT = 0;
    const gate = this.startWorld();
    this.emit("wave", gate.x, 1.2, gate.z, "#ffffff", 1);
    return true;
  }

  earlyBonus() {
    if (this.wave === 0) return 0;
    const max = 10 + this.wave * 3;
    const t = Math.min(1, this.buildClock / 16);
    return Math.round(max * (1 - t));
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
    if (this.phase === "idle" || this.phase === "won" || this.phase === "lost") return false;
    if (this.surgeCd > 0) return false;
    this.surgeCd = SURGE_CD;
    const core = this.endWorld();
    this.emit("surge", core.x, 1.3, core.z, "#bfe6ff", 1);
    let n = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      this.spawnBeam(e.x, e.y + 9, e.z, e.x, e.y, e.z, "#bfe6ff", 0.34, 0.09, "surge");
      this.emit("surgehit", e.x, e.y, e.z, "#bfe6ff", e.boss ? 1.6 : 1);
      this.hurt(e, 36, "surge");
      e.slowFactor = 0.38;
      e.slowUntil = this.time + 2.8;
      n += 1;
    }
    this.addTrauma(0.42);
    this.sfx = "surge";
    this.lastEvent = n ? `Ion surge · ${n} marked` : "Ion surge · empty grid";
    this.hudDirty = true;
    return true;
  }

  castOverclock() {
    if (this.phase === "idle" || this.phase === "won" || this.phase === "lost") return false;
    if (this.overclockCd > 0) return false;
    this.overclockCd = OVERCLOCK_CD;
    this.overclockUntil = this.time + OVERCLOCK_DUR;
    this.addTrauma(0.22);
    this.emit("overclock", 0, 0, 0, "#ffe9c2", 1);
    this.sfx = "overclock";
    this.lastEvent = "Grid overclock";
    this.hudDirty = true;
    return true;
  }

  synergy(t: Tower) {
    const r2 = SYN_RANGE * SYN_RANGE;
    for (const o of this.towers) {
      if (o.id === t.id || o.type !== t.type) continue;
      if (dist2(t.x, t.z, o.x, o.z) <= r2) return true;
    }
    return false;
  }

  nextWaveGroups() {
    const idx = this.phase === "combat" ? this.wave - 1 : this.wave;
    const def = this.map.waves[idx];
    if (!def) return [] as { enemy: EnemyId; count: number }[];
    return def.groups.map((g) => ({ enemy: g.enemy, count: g.count }));
  }

  placeOnPad(pad: number) {
    if (this.phase === "won" || this.phase === "lost") return false;
    const type = this.buildType;
    if (!type) return false;
    if (pad < 0 || pad >= this.padWorld.length) return false;
    if (this.occupied[pad] !== -1) {
      this.selectedTower = this.occupied[pad];
      this.buildType = null;
      this.hudDirty = true;
      return false;
    }
    const def = TOWERS[type];
    if (this.gold < def.cost) {
      this.lastEvent = "Insufficient credits";
      this.hudDirty = true;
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
      invested: def.cost,
      kills: 0,
      pitch: 0,
      hasTarget: false,
      fireT: -10,
      period: 1 / def.fireRate,
      barrel: 0,
      builtT: this.visualTime,
      upgradeT: -10,
    };
    this.towers.push(tower);
    this.emit("build", w.x, 0, w.z, def.color, 1, { tower: type, level: 1 });
    this.occupied[pad] = tower.id;
    this.selectedTower = tower.id;
    this.hudDirty = true;
    this.lastEvent = `${def.name} deployed`;
    this.addTrauma(0.08);
    this.sfx = "place";
    return true;
  }

  selectPad(pad: number) {
    if (this.occupied[pad] !== -1) {
      this.selectedTower = this.occupied[pad];
      this.buildType = null;
      this.hudDirty = true;
      return;
    }
    this.placeOnPad(pad);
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
      this.lastEvent = "Insufficient credits";
      this.hudDirty = true;
      return false;
    }
    this.gold -= cost;
    t.level += 1;
    t.invested += cost;
    t.upgradeT = this.visualTime;
    this.emit("upgrade", t.x, 0, t.z, def.color, 1, { tower: t.type, level: t.level });
    this.hudDirty = true;
    this.lastEvent = `${def.name} · rank ${t.level}`;
    this.addTrauma(0.1);
    return true;
  }

  sellSelected() {
    const t = this.getSelected();
    if (!t) return false;
    const refund = Math.floor(t.invested * 0.6);
    this.gold += refund;
    this.emit("sell", t.x, 0, t.z, TOWERS[t.type].color, 1, { tower: t.type, level: t.level });
    this.occupied[t.pad] = -1;
    this.towers = this.towers.filter((x) => x.id !== t.id);
    this.selectedTower = null;
    this.hudDirty = true;
    this.lastEvent = `Salvaged +${refund}`;
    return true;
  }

  cycleTargeting() {
    const t = this.getSelected();
    if (!t) return;
    const order: Targeting[] = ["first", "last", "closest", "strongest", "weakest"];
    t.targeting = order[(order.indexOf(t.targeting) + 1) % order.length];
    this.hudDirty = true;
  }

  setTargeting(policy: Targeting) {
    const t = this.getSelected();
    if (!t) return;
    t.targeting = policy;
    this.hudDirty = true;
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
    for (const f of this.floaters) {
      if (!f.alive) continue;
      f.ttl -= d;
      f.y += d * 1.4;
      if (f.ttl <= 0) f.alive = false;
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
    if (this.phase === "build") {
      this.buildClock += dt;
      if (this.autoWave && this.wave > 0 && this.wave < this.map.waves.length) {
        this.autoT += dt;
        if (this.autoT >= 1.6) this.startWave();
      }
    } else {
      this.buildClock = 0;
    }
    if (this.phase === "combat") this.spawnStep(dt);
    this.moveEnemies(dt);
    this.tickTowers(dt);
    this.moveBolts(dt);
    if (this.phase === "combat") this.checkWaveEnd();
  }

  spawnStep(dt: number) {
    this.spawnT += dt;
    while (this.spawnI < this.spawnQueue.length && this.spawnQueue[this.spawnI].t <= this.spawnT) {
      this.spawnEnemy(this.spawnQueue[this.spawnI].type);
      this.spawnI++;
    }
  }

  spawnEnemy(type: EnemyId) {
    const def = ENEMIES[type];
    const slot = this.enemies.find((e) => !e.alive);
    if (!slot) return;
    const start = this.waypoints[0];
    const next = this.waypoints[1] ?? start;
    const ddx = next.x - start.x;
    const ddz = next.z - start.z;
    const dlen = Math.hypot(ddx, ddz) || 1;
    const waveScale = 1 + (this.wave - 1) * 0.04;
    slot.alive = true;
    slot.type = type;
    slot.maxHp = Math.round(def.hp * waveScale);
    slot.hp = slot.maxHp;
    slot.speed = def.speed;
    slot.gold = def.gold;
    slot.armor = def.armor;
    slot.flying = def.flying;
    slot.leak = def.leak;
    slot.scale = def.scale;
    slot.boss = !!def.boss;
    slot.x = start.x + (ddx / dlen) * 0.6;
    slot.z = start.z + (ddz / dlen) * 0.6;
    slot.y = def.flying ? 1.55 : 0.28 * def.scale;
    slot.wp = 1;
    slot.progress = 0;
    slot.vx = 0;
    slot.vz = 0;
    slot.slowUntil = 0;
    slot.slowFactor = 1;
    slot.hitFlash = 0;
    slot.lane = ((slot.slot % 5) - 2) * 0.16;
    slot.yaw = Math.atan2(ddx, ddz);
    slot.spawnT = this.visualTime;
    slot.dist = slot.slot * 0.37;
    this.emit("spawn", slot.x, slot.y, slot.z, "#ffffff", def.boss ? 2.2 : def.scale, { enemy: type });
    this.spawnGen += 1;
    this.hudDirty = true;
  }

  moveEnemies(dt: number) {
    const wps = this.waypoints;
    if (wps.length < 2) return;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (this.time < e.slowUntil) {
        /* keep */
      } else {
        e.slowFactor = 1;
      }
      if (e.wp >= wps.length) {
        this.leak(e);
        continue;
      }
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
      const step = e.speed * e.slowFactor * dt;
      if (dist <= step || dist < 0.04) {
        e.x = tx;
        e.z = tz;
        e.wp += 1;
        e.progress = e.wp;
        if (e.wp >= wps.length) this.leak(e);
        continue;
      }
      const inv = 1 / dist;
      e.vx = dx * inv * e.speed * e.slowFactor;
      e.vz = dz * inv * e.speed * e.slowFactor;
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

  leak(e: Enemy) {
    e.alive = false;
    this.lives = Math.max(0, this.lives - e.leak);
    this.leaked += 1;
    this.hudDirty = true;
    this.lastEvent = "Core breached";
    this.addTrauma(0.55);
    this.sfx = "leak";
    const core = this.endWorld();
    this.emit("leak", core.x, 1.1, core.z, "#ff5a4a", e.boss ? 2 : 1, { enemy: e.type });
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
      const haste = this.time < this.overclockUntil ? 1.55 : 1;
      const target = this.pickTarget(t, stats.range, def.hitsFlying);
      t.hasTarget = !!target;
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

  pickTarget(t: Tower, range: number, flying: boolean): Enemy | null {
    const r2 = range * range;
    let best: Enemy | null = null;
    let bestScore = -Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.flying && !flying) continue;
      const d2 = dist2(t.x, t.z, e.x, e.z);
      if (d2 > r2) continue;
      let score = 0;
      if (t.targeting === "first") score = e.progress;
      else if (t.targeting === "last") score = -e.progress;
      else if (t.targeting === "closest") score = -d2;
      else if (t.targeting === "strongest") score = e.hp;
      else score = -e.hp;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  muzzleY(t: Tower) {
    const m = MUZZLE[t.type];
    return m.y + (t.level - 1) * m.lift;
  }

  fire(
    t: Tower,
    target: Enemy,
    def: (typeof TOWERS)[TowerId],
    stats: ReturnType<typeof towerStats>,
  ) {
    const mz = MUZZLE[t.type];
    const muzzleY = this.muzzleY(t);
    this.lastShooter = t;
    this.lastHitColor = def.color;
    this.fireGen += 1;
    const syn = this.synergy(t) ? 1.15 : 1;
    const rank = t.level >= 3 ? 1.12 : 1;
    const dmg = stats.damage * syn * rank;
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
        // Twin shots leave from both barrels; single shots alternate.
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
        bolt.splash = stats.splash * (t.level >= 3 && t.type === "frost" ? 1.2 : 1);
        bolt.slow = t.level >= 3 && t.type === "frost" ? Math.min(0.32, def.slow) : def.slow;
        bolt.slowTime = def.slowTime + (t.level >= 3 ? 0.6 : 0);
        bolt.targetSlot = target.slot;
        bolt.ttl = 2.4;
        bolt.color = def.color;
      }
    } else if (def.kind === "beam") {
      this.spawnBeam(mx, muzzleY, mzz, target.x, target.y + 0.2, target.z, def.color, 0.16, 0.05 + t.level * 0.012, "beam");
      this.lastHitDx = ax;
      this.lastHitDz = az;
      this.hurt(target, dmg, "beam");
    } else if (def.kind === "rail") {
      const dx = target.x - t.x;
      const dz = target.z - t.z;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const endX = t.x + ux * stats.range;
      const endZ = t.z + uz * stats.range;
      this.spawnBeam(mx, muzzleY, mzz, endX, muzzleY - 0.25, endZ, def.color, 0.42, 0.1 + t.level * 0.02, "rail");
      const width = t.level >= 3 ? 0.82 : 0.55;
      this.lastHitDx = ux;
      this.lastHitDz = uz;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.flying && !def.hitsFlying) continue;
        const px = e.x - t.x;
        const pz = e.z - t.z;
        const along = px * ux + pz * uz;
        if (along < 0 || along > stats.range) continue;
        const cx = t.x + ux * along;
        const cz = t.z + uz * along;
        if (dist2(cx, cz, e.x, e.z) < width * width) this.hurt(e, dmg, "rail");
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
        this.spawnBeam(fromX, fromY, fromZ, cur.x, cur.y + 0.25, cur.z, def.color, 0.2, 0.05 - i * 0.004, "chain");
        this.hurt(cur, dmg * (1 - i * 0.18), "chain");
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
      if (e.flying && !flying) continue;
      const d = dist2(x, z, e.x, e.z);
      if (d < r2 && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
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
        const t = this.enemies[b.targetSlot];
        if (t?.alive) {
          const dx = t.x - b.x;
          const dy = t.y + 0.2 - b.y;
          const dz = t.z - b.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          b.vx = (dx / len) * b.speed;
          b.vy = (dy / len) * b.speed;
          b.vz = (dz / len) * b.speed;
        }
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.kind === "shell") {
        const t = this.enemies[b.targetSlot];
        const tx = t?.alive ? t.x : b.x + b.vx;
        const tz = t?.alive ? t.z : b.z + b.vz;
        // A shell bursts on its target, or where it was aimed once it lands.
        const landed = dist2(b.x, b.z, b.sx, b.sz) >= b.dist0 * b.dist0;
        if (dist2(b.x, b.z, tx, tz) < 0.4 * 0.4 || landed || b.ttl < 0.05) {
          this.splashAt(b.x, Math.max(0.1, b.y), b.z, b);
          b.alive = false;
        }
      } else {
        const t = this.enemies[b.targetSlot];
        if (t?.alive && dist2(b.x, b.z, t.x, t.z) < 0.38 * 0.38 && Math.abs(b.y - t.y) < 0.9) {
          this.lastHitDx = b.vx / b.speed;
          this.lastHitDz = b.vz / b.speed;
          this.lastHitColor = b.color;
          this.hurt(t, b.damage, "bolt");
          b.alive = false;
        } else if (b.y <= 0.05) {
          // A bolt whose target is gone spends itself on the ground.
          this.emit("ground", b.x, 0.05, b.z, b.color, 0.6);
          b.alive = false;
        }
      }
    }
  }

  splashAt(x: number, y: number, z: number, b: Bolt) {
    const r2 = b.splash * b.splash;
    this.lastHitColor = b.color;
    this.lastHitDx = 0;
    this.lastHitDz = 0;
    this.emit("frost", x, y, z, b.color, b.splash, { level: b.level });
    this.addTrauma(0.16);
    for (const e of this.enemies) {
      if (!e.alive || e.flying) continue;
      if (dist2(x, z, e.x, e.z) <= r2) {
        this.hurt(e, b.damage, "shell");
        if (b.slow > 0) {
          e.slowFactor = b.slow;
          e.slowUntil = this.time + b.slowTime;
        }
      }
    }
  }

  hurt(e: Enemy, raw: number, kind: string) {
    if (!e.alive) return;
    let armor = e.armor;
    if (kind === "rail" || kind === "chain") armor *= 0.35;
    const dmg = Math.max(1, raw - armor);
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
    if (e.hp <= 0) this.kill(e);
  }

  kill(e: Enemy) {
    e.alive = false;
    if (this.time < this.comboUntil) this.combo = Math.min(8, this.combo + 1);
    else this.combo = 1;
    this.comboUntil = this.time + 1.4;
    const extra = this.combo > 1 ? this.combo - 1 : 0;
    const pay = e.gold + extra;
    this.gold += pay;
    this.goldEarned += pay;
    this.kills += 1;
    if (this.lastShooter) this.lastShooter.kills += 1;
    this.hudDirty = true;
    this.emit("death", e.x, e.y, e.z, "#ffffff", e.scale, { enemy: e.type, dx: Math.sin(e.yaw), dz: Math.cos(e.yaw) });
    this.spawnFloater(e.x, e.y + 0.8, e.z, extra ? `+${pay}` : `+${e.gold}`);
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
    kind: BeamKind = "beam",
  ) {
    const b = this.beams.find((x) => !x.alive);
    if (!b) return;
    b.kind = kind;
    b.seed = (this.fireGen * 7919 + b.slot * 104729) % 9973;
    b.alive = true;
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
    if (this.wave >= this.map.waves.length) {
      this.phase = "won";
      this.hudDirty = true;
      const core = this.endWorld();
      this.emit("won", core.x, 1.2, core.z, "#ffffff", 1);
      this.lastEvent = "Core holds";
      this.addTrauma(0.3);
      return;
    }
    this.phase = "build";
    this.buildClock = 0;
    this.autoT = 0;
    this.hudDirty = true;
    this.lastEvent = `Wave ${this.wave} cleared`;
    if (this.combo >= 4) this.lastEvent = `Wave ${this.wave} cleared · combo ${this.combo}`;
  }

  endWorld() {
    const last = this.waypoints[this.waypoints.length - 1];
    return last ?? { x: 0, y: 0, z: 0 };
  }

  startWorld() {
    return this.waypoints[0] ?? { x: 0, y: 0, z: 0 };
  }
}

export const engine = new GameEngine();
