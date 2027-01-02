import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, engine, stages, config, save;
before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    resolve: { tsconfigPaths: true },
    optimizeDeps: { noDiscovery: true },
  });
  ({ engine } = await server.ssrLoadModule("/src/game/engine.ts"));
  stages = await server.ssrLoadModule("/src/game/stages.ts");
  config = await server.ssrLoadModule("/src/game/config.ts");
  save = await server.ssrLoadModule("/src/game/save.ts");
});
after(() => server?.close());

test("42 levels, four routes per level, previews agree with all 840 wave queues", () => {
  const keys = new Set();
  const layouts = new Set();
  for (const [world, levels] of Object.entries(stages.STAGES)) {
    assert.equal(levels.length, 14);
    const clears = [];
    for (const [i, level] of levels.entries()) {
      assert.ok(stages.STAGE_RANK[i]);
      keys.add(level.name);
      if (i > 1) assert.equal(stages.stageOpen(world, i, []), false);
      assert.ok(stages.stageOpen(world, i, clears));
      clears.push(stages.stageKey(world, i));
      engine.load(world, "fighter", undefined, undefined, i);
      assert.equal(engine.map.waves.length, 20);
      assert.equal(engine.paths.length, 4);
      assert.ok(engine.padWorld.length >= 20);
      for (const path of engine.paths) {
        assert.deepEqual(path.at(-1), { x: 0, y: 0, z: 0 });
        assert.ok(path.every((p) => Number.isFinite(p.x + p.z)));
      }
      if (i >= 4) {
        layouts.add(JSON.stringify(engine.paths));
        assert.equal(engine.layoutSeed, level.seed);
        assert.equal(level.reinforcement.waves.length, 4);
        if (i >= 9) {
          assert.equal(level.escort.waves.length, 4);
          assert.notEqual(level.reinforcement.enemy, level.escort.enemy);
          assert.deepEqual(
            engine
              .waveDef(19)
              .groups.slice(-2)
              .map((g) => g.enemy),
            [level.reinforcement.enemy, level.escort.enemy],
          );
        }
        for (const pack of [level.reinforcement, level.escort].filter(
          Boolean,
        )) {
          for (const n of pack.waves) {
            assert.ok(
              engine
                .waveDef(n - 1)
                .groups.some(
                  (g) => g.enemy === pack.enemy && g.delay === pack.delay,
                ),
            );
          }
        }
      }
      let offers = 0;
      for (let w = 0; w < 20; w++) {
        if (engine.offer) {
          offers++;
          assert.ok(engine.pickCharter(engine.offer[0]));
        }
        const preview = engine.nextWaveGroups();
        assert.ok(engine.startWave());
        assert.equal(
          engine.spawnQueue.length,
          preview.reduce((a, g) => a + g.count, 0),
        );
        assert.equal(
          engine.spawnQueue.filter((e) => e.elite).length,
          preview.filter((g) => g.elite).length,
        );
        assert.ok(
          engine.spawnQueue.every(
            (e) => Number.isFinite(e.t) && e.pathId < engine.activePathCount(),
          ),
        );
        engine.spawnI = engine.spawnQueue.length;
        engine.checkWaveEnd();
      }
      assert.equal(offers, 4);
      assert.equal(engine.phase, "won");
      assert.ok(engine.openBreach());
      assert.ok(engine.startWave());
      assert.equal(engine.wave, 21);
    }
    assert.equal(stages.stageOpen(world, 14, clears), false);
  }
  assert.equal(keys.size, 42);
  assert.equal(layouts.size, 30);
});

test("old clears unlock V, completion requires fourteen, scores survive reload", () => {
  let data = JSON.stringify({
    version: 4,
    completed: ["forge"],
    stageClear: [0, 1, 2, 3].map((n) => "forge:" + n),
    stageBest: { "forge:3": { wave: 24, cores: 2 } },
  });
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => data,
      setItem: (_, v) => {
        data = v;
      },
    },
  });
  try {
    assert.ok(stages.stageOpen("forge", 4, save.loadSave().stageClear));
    assert.ok(!save.loadSave().completed.includes("forge"));
    for (let i = 4; i < 9; i++) save.recordResult("forge", i, 20, 5, true);
    assert.ok(stages.stageOpen("forge", 9, save.loadSave().stageClear));
    assert.ok(!save.loadSave().completed.includes("forge"));
    for (let i = 9; i < 14; i++) save.recordResult("forge", i, 20, 5, true);
    save.recordResult("forge", 8, 12, 0, false);
    assert.deepEqual(save.loadSave().completed, ["forge"]);
    assert.equal(save.loadSave().stageBest["forge:3"].wave, 24);
    assert.equal(save.loadSave().stageBest["forge:8"].wave, 20);
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else delete globalThis.localStorage;
  }
});

test("charter choice stops auto and allows only one reroll", () => {
  engine.load("forge");
  engine.wave = 5;
  engine.autoWave = true;
  const old = engine.offer;
  engine.step(config.AUTO_WAVE_DELAY + 1);
  assert.equal(engine.phase, "build");
  assert.ok(engine.rerollCharter());
  assert.ok(engine.offer.every((id) => !old.includes(id)));
  assert.equal(engine.rerollCharter(), false);
  engine.pickCharter(engine.offer[0]);
  engine.step(config.AUTO_WAVE_DELAY + 1);
  assert.equal(engine.phase, "combat");
});

test("undo refunds upgraded placements, deployed towers use normal salvage", () => {
  engine.load("aegis");
  const initial = engine.gold;
  engine.placeOnPad(0);
  engine.selectedTower = engine.towers[0].id;
  assert.ok(engine.upgradeSelected());
  assert.ok(engine.sellSelected());
  assert.equal(engine.gold, initial);
  engine.placeOnPad(0);
  engine.startWave();
  const tower = engine.towers[0];
  assert.equal(
    engine.refundFor(tower),
    Math.floor(tower.invested * config.SALVAGE_RATE),
  );
});

test("streak payout, repair limits and stasis recharge only on a new run", () => {
  engine.load("mycelion");
  assert.equal(engine.repair(), false);
  engine.lives -= 2;
  const credit = engine.gold;
  assert.ok(engine.repair());
  assert.equal(engine.gold, credit - 55);
  assert.equal(engine.repair(), false);
  for (let i = 1; i <= 4; i++) {
    engine.startWave();
    const gold = engine.gold;
    engine.waveLeaks = i === 4 ? 1 : 0;
    engine.spawnI = engine.spawnQueue.length;
    engine.checkWaveEnd();
    assert.equal(
      engine.gold - gold,
      i === 4 ? 0 : 6 + i * 2 + (i === 3 ? 45 : 0),
    );
  }
  assert.equal(engine.streak, 0);
  assert.ok(engine.repair());
  assert.equal(engine.castStasis(), false);
  engine.startWave();
  engine.spawnStep(0.1);
  assert.equal(engine.repair(), false);
  assert.ok(engine.castStasis());
  assert.equal(engine.castStasis(), false);
  engine.time += 5;
  assert.ok(engine.castStasis());
  engine.time += 5;
  assert.equal(engine.castStasis(), false);
  engine.load("forge");
  assert.equal(engine.stasisCharges, 2);
});

test("a saturated pool delays queued enemies until a slot is free", () => {
  engine.load("mycelion");
  engine.startWave();
  for (const e of engine.enemies) e.alive = true;
  engine.spawnStep(1);
  assert.equal(engine.spawnI, 0);
  engine.enemies[0].alive = false;
  engine.spawnStep(0);
  assert.equal(engine.spawnI, 1);
  assert.equal(engine.skyHeld(), false);
});

function gun(type, pad = 0) {
  engine.setBuildType(type);
  assert.ok(engine.placeOnPad(pad));
  engine.selectPad(pad);
  return engine.getSelected();
}
function host(tower, x = 2) {
  assert.ok(engine.spawnEnemy("husk"));
  const e = engine.enemies.findLast((e) => e.alive);
  return Object.assign(e, { x: tower.x + x, z: tower.z, hp: 1, shieldHp: 0 });
}
function shoot(t, e) {
  const def = config.TOWERS[t.type];
  engine.fire(t, e, def, config.towerStats(def, t.level));
}

test("an old bolt and brand cannot transfer to the next occupant of a pool slot", () => {
  engine.load("mycelion", "ranger");
  const t = gun("pulse");
  const old = host(t);
  shoot(t, old);
  engine.hero.focusSlot = old.slot;
  engine.hero.focusHits = 2;
  old.alive = false;
  const other = host(t);
  assert.equal(other.slot, old.slot);
  assert.equal(engine.hero.focusHits, 0);
  for (let i = 0; i < 60; i++) engine.moveBolts(1 / 60);
  assert.equal(other.hp, 1);
  assert.equal(
    engine.bolts.some((b) => b.alive),
    false,
  );
});

test("the hit that kills a host gets credit even with another tower firing", () => {
  engine.load("mycelion");
  const t = gun("pulse"),
    second = gun("arc", 1);
  const first = host(t),
    next = host(second);
  shoot(t, first);
  shoot(second, next);
  for (let i = 0; i < 60; i++) engine.moveBolts(1 / 60);
  assert.deepEqual([t.kills, second.kills], [1, 1]);
  engine.hurt(host(t), 1000, "surge");
  assert.equal(second.kills, 1);
});

test("first and last compare route distance, elite falls back and sync stays within type", () => {
  engine.load("aegis", "fighter", undefined, undefined, 10);
  const one = gun("pulse"),
    two = gun("pulse", 1),
    other = gun("arc", 2);
  const near = host(one),
    far = host(one);
  Object.assign(near, {
    pathId: 0,
    wp: engine.paths[0].length - 1,
    x: 0.1,
    z: 0,
    progress: 1,
  });
  Object.assign(far, { pathId: 1, wp: 1, progress: 100 });
  engine.selectPad(0);
  assert.equal(engine.pickTarget(one, 100, false), near);
  engine.setTargeting("last");
  assert.equal(engine.pickTarget(one, 100, false), far);
  engine.setTargeting("elite");
  assert.equal(engine.pickTarget(one, 100, false), near);
  far.elite = true;
  assert.equal(engine.pickTarget(one, 100, false), far);
  assert.ok(engine.syncFamily());
  assert.equal(two.targeting, "elite");
  assert.equal(other.targeting, "first");
  assert.deepEqual(engine.targetOrder("pylon"), []);
});

test("tuned rail hits through extended range, cycle boost changes cadence only during setup", () => {
  engine.load("mycelion", "fighter", undefined, undefined, 13);
  const t = gun("rail");
  assert.equal(engine.tuneSelected("cycle"), false);
  assert.ok(engine.upgradeSelected());
  assert.ok(engine.upgradeSelected());
  const stats = config.towerStats(config.TOWERS.rail, 3);
  assert.ok(engine.tuneSelected("range"));
  assert.equal(engine.reachScale(t), 1.15);
  const e = host(t, stats.range * 1.1);
  engine.tickTowers(0.01);
  assert.equal(e.alive, false);
  assert.ok(engine.tuneSelected("cycle"));
  assert.equal(engine.reachScale(t), 1);
  host(t);
  engine.tickTowers(10);
  assert.ok(Math.abs(t.period - 1 / (stats.fireRate * 1.15)) < 0.001);
  engine.startWave();
  assert.equal(engine.tuneSelected("range"), false);
});

test("reserve resets both cooldowns once and only when needed in combat", () => {
  engine.load("forge");
  assert.equal(engine.recharge(), false);
  engine.startWave();
  assert.equal(engine.recharge(), false);
  engine.castOverclock();
  engine.castSurge();
  assert.ok(engine.recharge());
  assert.equal(engine.surgeCd + engine.overclockCd, 0);
  engine.castOverclock();
  assert.equal(engine.recharge(), false);
  engine.load("forge");
  assert.ok(engine.reserveReady);
});

test("reinforcement bounty requires a clean wave and never doubles on overlap", () => {
  for (const leaks of [0, 1]) {
    engine.load("aegis", "mage", undefined, undefined, 9);
    assert.equal(engine.bounty(19), 35);
    engine.wave = 5;
    engine.startWave();
    const before = engine.gold;
    engine.waveLeaks = leaks;
    engine.spawnI = engine.spawnQueue.length;
    engine.checkWaveEnd();
    assert.equal(engine.gold - before, leaks ? 0 : 18 + 35);
  }
});

test("15 unique hunters stay on their own routes with exact counts and working counters", async () => {
  const { hunterFor, isHunter, HUNTERS } = await server.ssrLoadModule("/src/game/hunters.ts");
  const { STUDIO_CATALOG } = await server.ssrLoadModule("/src/components/game/studioCatalog.ts");
  const seen = new Set();
  for (const map of Object.keys(stages.STAGES)) {
    for (let i = 0; i < 14; i++) {
      engine.load(map, "fighter", undefined, undefined, i);
      const h = hunterFor(map, i);
      if (i < 9) {
        assert.equal(h, undefined);
        assert.equal(engine.lure(), false);
      } else {
        assert.ok(h);
        assert.ok(!seen.has(h.id));
        seen.add(h.id);
        assert.ok(STUDIO_CATALOG.some((m) => m.enemy === h.id));
        assert.equal(h.waves.length, 4);
        assert.equal(h.waves.at(-1), 20);
        assert.ok(
          Object.values(config.TOWERS).some(
            (t) => (h.flying ? t.hitsFlying : !t.airOnly) && h.resist[t.airOnly ? "flak" : t.kind] > 1,
          ),
        );
        assert.ok(engine.spawnEnemy(h.id));
        const e = engine.enemies[0];
        assert.ok(e.maxHp > 0);
        engine.tickSkill(e, 12);
        assert.ok(Number.isFinite(e.x + e.y + e.z));
      }
      for (let j = 0; j < 20; j++) {
        const groups = engine.nextWaveGroups(j).filter((g) => isHunter(g.enemy));
        const size = h ? h.waves.indexOf(j + 1) + 1 : 0;
        assert.equal(groups.length, size ? 1 : 0);
        if (size) {
          assert.equal(groups[0].enemy, h.id);
          assert.equal(groups[0].count, size);
        }
      }
    }
  }
  assert.equal(seen.size, 15);
  assert.equal(Object.keys(HUNTERS).length, seen.size);
});

test("Hunt respects lanes, falls back and prioritizes a visible hunter", () => {
  engine.load("mycelion", "fighter", undefined, undefined, 11);
  assert.ok(!engine.targetOrder("pulse").includes("hunt"));
  const t = gun("rail");
  const ordinary = host(t);
  engine.setTargeting("hunt");
  assert.equal(t.targeting, "hunt");
  assert.equal(engine.pickTarget(t, 10, true), ordinary);
  engine.spawnEnemy("wick");
  const h = Object.assign(engine.enemies[1], { x: t.x + 4, z: t.z });
  assert.equal(engine.pickTarget(t, 10, true), h);
  h.phaseUntil = 1;
  assert.equal(engine.pickTarget(t, 10, true), ordinary);
});

test("Lure adds exactly two hunters once, pays only on clean defense, and resets", () => {
  for (const leaked of [0, 1]) {
    engine.load("forge", "fighter", undefined, undefined, 9);
    assert.equal(engine.bounty(0), 0);
    assert.ok(engine.lure());
    assert.equal(engine.lure(), false);
    assert.equal(engine.nextWaveGroups().find((g) => g.enemy === "solar").count, 2);
    assert.equal(engine.bounty(0), 40);
    engine.startWave();
    assert.equal(engine.spawnQueue.filter((g) => g.type === "solar").length, 2);
    const before = engine.gold;
    engine.waveLeaks = leaked;
    engine.spawnI = engine.spawnQueue.length;
    engine.checkWaveEnd();
    assert.equal(engine.gold - before, leaked ? 0 : 48);
    assert.equal(engine.lure(), false);
  }
});

test("Three hunter kills unlock Disrupt without spending it on empty waves", () => {
  engine.load("forge", "fighter", undefined, undefined, 9);
  engine.startWave();
  for (let i = 0; i < 3; i++) {
    assert.equal(engine.disrupt(), false);
    engine.spawnEnemy("solar");
    engine.hurt(engine.enemies[0], 99999, "rail");
  }
  assert.equal(engine.samples, 3);
  assert.equal(engine.disrupt(), false);
  engine.spawnEnemy("siege");
  const e = engine.enemies[0];
  e.phaseUntil = 9;
  assert.ok(e.shieldHp > 0);
  assert.ok(engine.disrupt());
  assert.equal(e.phaseUntil, engine.time);
  assert.equal(e.shieldHp, 0);
  engine.moveEnemies(0.1);
  assert.equal(e.skillT, 0);
  assert.equal(engine.samples, 0);
  engine.time += 5;
  engine.moveEnemies(0.1);
  assert.ok(e.skillT > 0);
  engine.load("aegis");
  assert.equal(engine.disruptUntil, 0);
});

test("Pin stops Auto on the chosen wave and manual launch clears it", () => {
  engine.load("mycelion");
  engine.wave = 1;
  engine.toggleAutoWave();
  assert.equal(engine.pinWave(21), false);
  assert.ok(engine.pinWave(2));
  engine.autoT = config.AUTO_WAVE_DELAY;
  engine.step(0.05);
  assert.equal(engine.phase, "build");
  assert.ok(engine.startWave());
  assert.equal(engine.stopBefore, 0);
  assert.equal(engine.autoWave, true);
});

test("Surge keeps its cooldown until contact, and shorter or weaker slows preserve it", () => {
  engine.load("mycelion");
  assert.equal(engine.castSurge(), false);
  engine.startWave();
  assert.equal(engine.castSurge(), false);
  assert.equal(engine.surgeCd, 0);
  engine.spawnEnemy("resin");
  assert.ok(engine.castSurge());
  const e = engine.enemies[0];
  engine.applySlow(e, 0.7, 1);
  engine.applySlow(e, 0.38, 0.5);
  assert.equal(e.slowFactor, 0.38);
  assert.equal(e.slowUntil, 2.8);
  engine.time = 3;
  engine.applySlow(e, 0.7, 1);
  assert.equal(e.slowFactor, 0.7);
});

test("Stasis slows mobility timers but leaves slow-proof enemies alone", () => {
  engine.load("aegis");
  engine.startWave();
  engine.spawnEnemy("mirror");
  engine.spawnEnemy("siege");
  assert.ok(engine.castStasis());
  engine.moveEnemies(0.08);
  assert.equal(engine.enemies[0].skillT, 0.04);
  assert.equal(engine.enemies[1].skillT, 0.08);
});

test("Shield recharge adds plate up to stage capacity and Max/Min count shields", () => {
  engine.load("forge", "fighter", undefined, undefined, 9);
  const t = gun("rail");
  const ordinary = host(t);
  ordinary.hp = 80;
  engine.spawnEnemy("siege");
  const e = Object.assign(engine.enemies[1], { x: t.x + 2, z: t.z, hp: 50 });
  const full = e.shieldHp;
  assert.ok(full > 32);
  engine.tickSkill(e, 7);
  assert.equal(e.shieldHp, full);
  e.shieldHp = full - 10;
  engine.tickSkill(e, 7);
  assert.equal(e.shieldHp, full);
  engine.setTargeting("strongest");
  assert.equal(engine.pickTarget(t, 10, true), e);
  engine.setTargeting("weakest");
  assert.equal(engine.pickTarget(t, 10, true), ordinary);
});

test("15 Sentinels are exclusive to their level, match preview, and coexist with hunters", async () => {
  const { isSentinel, sentinelFor, SENTINELS } = await server.ssrLoadModule("/src/game/sentinels.ts");
  const { isHunter } = await server.ssrLoadModule("/src/game/hunters.ts");
  const { STUDIO_CATALOG } = await server.ssrLoadModule("/src/components/game/studioCatalog.ts");
  const seen = new Set();
  for (const map of Object.keys(stages.STAGES)) {
    for (let i = 0; i < 14; i++) {
      engine.load(map, "fighter", undefined, undefined, i);
      const guard = sentinelFor(map, i);
      if (i < 9) assert.equal(guard, undefined);
      else {
        assert.ok(guard && !seen.has(guard.id));
        seen.add(guard.id);
        assert.ok(!isHunter(guard.id));
        assert.ok(STUDIO_CATALOG.some((m) => m.enemy === guard.id));
        assert.equal(new Set(guard.waves).size, 4);
        assert.ok(
          Object.values(config.TOWERS).some(
            (t) => (guard.flying ? t.hitsFlying : !t.airOnly) && guard.resist[t.airOnly ? "flak" : t.kind] > 1,
          ),
        );
      }
      let total = 0;
      for (let w = 1; w <= 20; w++) {
        const count = guard?.waves.includes(w) ? (w >= 15 ? 2 : 1) : 0;
        const preview = engine.nextWaveGroups().filter((g) => isSentinel(g.enemy));
        assert.equal(preview.length, count ? 1 : 0);
        if (count) assert.equal(preview[0].count, count);
        assert.ok(engine.startWave());
        const actual = engine.spawnQueue.filter((e) => isSentinel(e.type));
        assert.equal(actual.length, count);
        for (const e of actual) assert.equal(e.type, guard.id);
        if (w === 20 && guard) assert.ok(engine.spawnQueue.some((e) => isHunter(e.type)));
        total += actual.length;
        engine.spawnI = engine.spawnQueue.length;
        engine.checkWaveEnd();
      }
      assert.equal(total, guard ? 6 : 0);
    }
  }
  assert.equal(seen.size, 15);
  assert.equal(seen.size, Object.keys(SENTINELS).length);
});

test("Guard obeys lanes, falls back and ignores cloaked sentinels", () => {
  engine.load("mycelion", "fighter", undefined, undefined, 9);
  assert.ok(!engine.targetOrder("pulse").includes("guard"));
  const t = gun("rail");
  const regular = host(t);
  engine.setTargeting("guard");
  assert.equal(t.targeting, "guard");
  assert.equal(engine.pickTarget(t, 10, true), regular);
  engine.spawnEnemy("amberfly");
  const e = Object.assign(engine.enemies[1], { x: t.x + 4, z: t.z });
  assert.equal(engine.pickTarget(t, 10, true), e);
  e.phaseUntil = 1;
  assert.equal(engine.pickTarget(t, 10, true), regular);
});

test("one cell per Sentinel kill, separate from samples, trade only during setup", () => {
  engine.load("forge", "fighter", undefined, undefined, 9);
  assert.equal(engine.workshop("trade"), false);
  engine.startWave();
  engine.spawnEnemy("auger");
  engine.hurt(engine.enemies[0], 10000, "rail");
  engine.hurt(engine.enemies[0], 10000, "rail");
  assert.equal(engine.cells, 1);
  assert.equal(engine.samples, 0);
  assert.equal(engine.workshop("trade"), false);
  engine.spawnI = engine.spawnQueue.length;
  engine.checkWaveEnd();
  const before = engine.gold;
  assert.ok(engine.workshop("trade"));
  assert.equal(engine.gold, before + 35);
  assert.equal(engine.cells, 0);
  engine.load("forge");
  assert.equal(engine.cells, 0);
});

test("Amplify fits one battery, returns unused cells on sale and ends at wave clear", () => {
  engine.load("aegis", "mage", undefined, undefined, 12);
  engine.cells = 4;
  assert.equal(engine.workshop("boost"), false);
  const t = gun("pylon");
  assert.ok(engine.workshop("boost"));
  assert.equal(engine.towerPower(t), 1.3);
  assert.equal(engine.workshop("boost"), false);
  engine.sellSelected();
  assert.equal(engine.cells, 4);
  const second = gun("pulse");
  assert.ok(engine.workshop("boost"));
  engine.startWave();
  assert.equal(engine.towerPower(second), 1.3);
  engine.spawnI = engine.spawnQueue.length;
  engine.checkWaveEnd();
  assert.equal(engine.towerPower(second), 1);
  assert.equal(engine.cells, 2);
});

test("Barrier spends after mantle, never erases a leak and cannot stack", () => {
  engine.load("mycelion");
  engine.cells = 4;
  assert.ok(engine.workshop("barrier"));
  assert.equal(engine.workshop("barrier"), false);
  assert.equal(engine.cells, 2);
  engine.baseMantle = 1;
  engine.startWave();
  const lives = engine.lives;
  for (const id of ["mite", "mite", "mite"]) {
    engine.spawnEnemy(id);
    engine.leak(engine.enemies[0]);
    assert.equal(engine.barrier, engine.waveLeaks === 1);
  }
  assert.equal(engine.lives, lives - 1);
  assert.equal(engine.waveLeaks, 3);
  engine.load("mycelion");
  assert.equal(engine.barrier, false);
  assert.equal(engine.cells, 0);
});

test("Expose reveals current enemies and preserves stronger mark durations", () => {
  engine.load("forge");
  engine.cells = 1;
  assert.equal(engine.workshop("expose"), false);
  engine.startWave();
  assert.equal(engine.workshop("expose"), false);
  engine.spawnEnemy("arcwing");
  engine.spawnEnemy("drone");
  engine.enemies[0].phaseUntil = 10;
  engine.enemies[1].markUntil = 9;
  assert.ok(engine.workshop("expose"));
  assert.equal(engine.cells, 0);
  assert.equal(engine.enemies[0].phaseUntil, 0);
  assert.equal(engine.enemies[0].markUntil, 6);
  assert.equal(engine.enemies[1].markUntil, 9);
});

test("fresh upgrade is fully refundable until launch and reload progress carries across ranks", () => {
  engine.load("forge", "fighter", undefined, undefined, 12);
  const t = gun("pulse");
  engine.startWave();
  engine.spawnI = engine.spawnQueue.length;
  engine.checkWaveEnd();
  const refund = engine.refundFor(t),
    spent = t.invested;
  t.cooldown = t.period / 2;
  const period = t.period;
  assert.ok(engine.upgradeSelected());
  assert.ok(t.period < period);
  assert.equal(t.cooldown / t.period, 0.5);
  assert.equal(engine.refundFor(t), refund + t.invested - spent);
  engine.startWave();
  assert.equal(engine.refundFor(t), Math.floor(t.invested * config.SALVAGE_RATE));
});

test("reserve clears sap, Overclock preserves remaining time and add-on notices show the shortfall", () => {
  engine.load("forge");
  const t = gun("pulse");
  engine.gold = 15;
  assert.equal(engine.buyBaseAddon("plate"), false);
  assert.equal(engine.lastEvent, "Need 60 more credits");
  assert.equal(engine.castOverclock(), false);
  engine.startWave();
  assert.ok(engine.castOverclock());
  t.sapUntil = 2;
  assert.equal(engine.towerPower(t), 0.62);
  assert.ok(engine.recharge());
  assert.equal(engine.towerPower(t), 1);
  engine.time = 1;
  assert.ok(engine.castOverclock());
  assert.equal(engine.overclockUntil, 2 * config.OVERCLOCK_DUR);
});

function wardenFight(id = "fighter", order = "standard") {
  engine.load("mycelion", id);
  if (order !== "standard") assert.equal(engine.commandWarden(order), true);
  assert.ok(engine.startWave());
  return engine.hero;
}

function practiceHost(dx = 1, dz = 0, hp = 5000) {
  assert.ok(engine.spawnEnemy("mite"));
  const e = engine.enemies.find((o) => o.alive && o.maxHp < 5000);
  Object.assign(e, { x: engine.hero.x + dx, z: engine.hero.z + dz, hp, maxHp: 5000, armor: 0 });
  return e;
}

test("equipping a kit preserves reload and art completion fractions", () => {
  const h = wardenFight("mage");
  h.cooldown = 0.5 / h.stats.fireRate;
  h.artCd = h.artMax.map((t) => t / 2);
  const old = h.artMax[0];
  engine.applyHeroGear({ weapon: "nova-crozier", armor: "star-silk" });
  assert.ok(h.artMax[0] < old);
  assert.deepEqual(
    h.artCd,
    h.artMax.map((t) => t / 2),
  );
  assert.ok(Math.abs(h.cooldown * h.stats.fireRate - 0.5) < 1e-7);
});

test("all nine arts preserve cooldowns during setup, while carried and on empty casts", () => {
  for (const id of ["fighter", "ranger", "mage"]) {
    engine.load("forge", id);
    for (let i = 0; i < 3; i++) assert.equal(engine.castHeroAbility(i), false);
    engine.startWave();
    for (let i = 0; i < 3; i++) assert.equal(engine.castHeroAbility(i), false);
    practiceHost();
    engine.pickUpHero();
    for (let i = 0; i < 3; i++) assert.equal(engine.castHeroAbility(i), false);
    assert.deepEqual(engine.hero.artCd, [0, 0, 0]);
    engine.cancelCarry();
    for (let i = 0; i < 3; i++) assert.equal(engine.castHeroAbility(i), true);
  }
});

test("Ion Rush and Rail Pin favor the best line over an isolated boss", () => {
  for (const [id, slot] of [
    ["fighter", 2],
    ["ranger", 1],
  ]) {
    wardenFight(id);
    const lone = practiceHost(-2, 0);
    lone.boss = true;
    const group = [1, 2, 3].map((z) => practiceHost(0, z));
    assert.ok(engine.castHeroAbility(slot));
    assert.equal(lone.hp, 5000);
    assert.ok(group.every((e) => e.hp < 5000));
  }
});

test("fields retain timer remainder and resolve the last tick exactly at expiry", () => {
  const h = wardenFight("mage");
  const e = practiceHost();
  engine.setHeroField(2, 4, 0, 10);
  const start = engine.time;
  for (let i = 1; i <= 121; i++) {
    engine.time = start + i / 60;
    engine.tickHeroField(1 / 60);
  }
  assert.equal(e.hp, 4950);
  assert.ok(h.zoneAcc < 1e-7);
});

test("Volley and Lance Storm spend the entire shot budget on surviving targets", () => {
  for (const [id, slot, shots] of [
    ["ranger", 0, 3],
    ["mage", 1, 4],
  ]) {
    wardenFight(id);
    const first = practiceHost(1, 0, 1);
    const survivor = practiceHost(2, 0);
    assert.ok(engine.castHeroAbility(slot));
    assert.equal(first.alive, false);
    assert.equal(engine.lastEvent.endsWith("· " + shots), true);
    assert.ok(5000 - survivor.hp > engine.hero.stats.damage * (shots - 1));
    assert.ok(engine.bolts.every((b) => !b.alive || b.targetSlot !== first.slot));
  }
});

test("orders are exclusive, locked during combat and reset on new runs", () => {
  engine.load("forge", "mage");
  assert.equal(engine.commandWarden("unknown"), false);
  assert.ok(engine.commandWarden("siege"));
  assert.ok(engine.commandWarden("channel"));
  engine.startWave();
  assert.equal(engine.commandWarden("execute"), false);
  assert.equal(engine.directive, "channel");
  engine.load("aegis", "ranger");
  assert.equal(engine.directive, "standard");
});

test("Intercept checks actual route length and boosts damage near the exit", () => {
  const h = wardenFight("ranger", "intercept");
  const end = engine.endWorld();
  h.x = end.x;
  h.z = end.z;
  const far = practiceHost(7);
  const close = practiceHost(2);
  for (const e of [far, close]) e.wp = engine.paths[0].length - 1;
  assert.equal(engine.pickHeroTarget(9, true), close);
  engine.heroHurt(close, 100, "test");
  engine.heroHurt(far, 100, "test");
  assert.equal(close.hp, 4875);
  assert.equal(far.hp, 4900);
});

test("Execute targets lowest health fraction and multiplies the finisher", () => {
  wardenFight("fighter", "execute");
  practiceHost();
  const low = practiceHost(2, 0, 1600);
  assert.equal(engine.pickHeroTarget(4, false), low);
  engine.heroHurt(low, 100, "test");
  assert.equal(low.hp, 1432);
});

test("Siege prioritizes elites or bosses within the Warden's lane", () => {
  wardenFight("fighter", "siege");
  const ordinary = practiceHost();
  const elite = practiceHost(3);
  elite.elite = true;
  assert.equal(engine.pickHeroTarget(4, false), elite);
  engine.heroHurt(elite, 100, "test");
  assert.equal(elite.hp, 4880);
  elite.flying = true;
  assert.equal(engine.pickHeroTarget(4, false), ordinary);
});

test("Salvage caps at 15 and only pays for Warden kills", () => {
  wardenFight("fighter", "salvage");
  const e = practiceHost();
  engine.hurt(e, 10000, "test");
  assert.equal(engine.salvageCredits, 0);
  for (let i = 0; i < 6; i++) {
    const victim = practiceHost();
    const prev = engine.gold;
    engine.heroHurt(victim, 10000, "test");
    assert.equal(engine.gold - prev, victim.gold + engine.combo - 1 + (i < 5 ? 3 : 0));
  }
  assert.equal(engine.salvageCredits, 15);
  engine.phase = "build";
  engine.startWave();
  assert.equal(engine.salvageCredits, 0);
});

test("Channel cuts just one timer per basic attack and never goes negative", () => {
  const h = wardenFight("fighter", "channel");
  practiceHost();
  h.artCd = [0.1, 1, 0.9];
  engine.tickHero(0.01);
  assert.deepEqual(h.artCd, [0.1, 0.65, 0.9]);
  engine.tickHero(0.01);
  assert.deepEqual(h.artCd, [0.1, 0.65, 0.9]);
  h.cooldown = 0;
  h.artCd = [0, 0.2, 0];
  engine.tickHero(0.01);
  assert.deepEqual(h.artCd, [0, 0, 0]);
});

test("reading Warden orders holds Auto without spending the early bonus window", () => {
  engine.load("forge", "ranger");
  engine.wave = 1;
  engine.offer = null;
  engine.autoWave = true;
  engine.autoT = config.AUTO_WAVE_DELAY - 0.01;
  engine.ordersOpen = true;
  const prior = engine.buildClock;
  engine.step(1 / 60);
  assert.equal(engine.phase, "build");
  assert.equal(engine.buildClock, prior);
  engine.ordersOpen = false;
  engine.step(1 / 60);
  assert.equal(engine.phase, "combat");
});

function perimeterHost(distance, health = 5000) {
  const e = practiceHost(0, 0, health);
  const end = engine.endWorld();
  Object.assign(e, { x: end.x + distance, z: end.z, wp: engine.waypoints.length - 1 });
  return e;
}

function finishIncursion(leaks = 0) {
  engine.waveLeaks = leaks;
  engine.spawnI = engine.spawnQueue.length;
  engine.checkWaveEnd();
  assert.equal(engine.phase, "build");
}

test("keep fittings unwind in reverse order and can't be refunded after deployment", () => {
  for (const cls of ["organic", "mech", "hybrid"]) {
    engine.load("mycelion", "fighter", undefined, cls);
    engine.gold = 3000;
    const lives = engine.lives;
    for (const id of ["plate", "mantle", "spire", "snare"]) {
      for (let i = 0; i < 3; i++) assert.ok(engine.buyBaseAddon(id));
    }
    for (let i = 0; i < 12; i++) assert.ok(engine.undoFitting());
    assert.equal(engine.gold, 3000);
    assert.equal(engine.lives, lives);
    assert.equal(engine.maxLives(), lives);
    assert.equal(engine.mantleReady, false);
    assert.equal(engine.undoFitting(), false);
    engine.buyBaseAddon("plate");
    engine.startWave();
    assert.equal(engine.undoFitting(), false);
    finishIncursion();
    assert.equal(engine.undoFitting(), false);
  }
});

test("emergency repairs restore two at one third or below and still pay once per setup", () => {
  engine.load("mycelion");
  engine.lives = Math.floor(engine.maxLives() / 3);
  const hp = engine.lives,
    gold = engine.gold;
  assert.ok(engine.repair());
  assert.equal(engine.lives, hp + 2);
  assert.equal(engine.gold, gold - 55);
  assert.equal(engine.keepReport.healed, 2);
  assert.equal(engine.repair(), false);
  engine.load("mycelion");
  engine.lives--;
  assert.ok(engine.repair());
  assert.equal(engine.lives, engine.maxLives());
});

test("spire upgrades and refunds preserve the fraction of the firing interval", () => {
  engine.load("forge");
  engine.gold = 1000;
  engine.buyBaseAddon("spire");
  engine.baseGunCd = 0.4 / config.BASE_GUN.mech[0].rate;
  engine.buyBaseAddon("spire");
  assert.ok(Math.abs(engine.baseGunCd * config.BASE_GUN.mech[1].rate - 0.4) < 1e-9);
  engine.undoFitting();
  assert.ok(Math.abs(engine.baseGunCd * config.BASE_GUN.mech[0].rate - 0.4) < 1e-9);
});

test("mechanical splash selects three nearest visible neighbors in any spawn order", () => {
  engine.load("forge");
  engine.baseGun = 3;
  engine.startWave();
  const [primary, far, hidden, a, b, c] = [0, 1, 0.1, 0.4, 0.8, 0.6].map((x) => perimeterHost(x));
  hidden.phaseUntil = 10;
  engine.tickBase(0.01);
  assert.equal(primary.hp, 4980);
  assert.equal(hidden.hp, 5000);
  assert.equal(far.hp, 5000);
  for (const target of [a, b, c]) assert.equal(target.hp, 4992);
});

test("snare refreshes through exit without overriding stronger slows or dropping pulse time", () => {
  engine.load("mycelion");
  engine.baseSnare = 3;
  engine.startWave();
  const target = perimeterHost(0.4);
  engine.tickBase(0.36);
  engine.time += 0.36;
  engine.tickBase(0.36);
  assert.ok(target.slowUntil >= 0.8);
  assert.equal(target.hp, 4997);
  assert.ok(Math.abs(engine.baseSnareAcc - 0.02) < 1e-8);
  engine.applySlow(target, 0.2, 2);
  engine.tickBase(0.02);
  assert.equal(target.slowFactor, 0.2);
});

test("two free module slots lock on deploy and reset on a new run", () => {
  engine.load("aegis");
  const gold = engine.gold;
  assert.ok(!engine.toggleModule("bad"));
  assert.ok(engine.toggleModule("radar"));
  assert.ok(engine.toggleModule("mender"));
  assert.ok(!engine.toggleModule("reprisal"));
  assert.ok(engine.toggleModule("radar"));
  assert.ok(engine.toggleModule("relay"));
  assert.equal(engine.gold, gold);
  engine.startWave();
  assert.ok(!engine.toggleModule("relay"));
  engine.load("forge");
  assert.deepEqual(engine.modules, []);
});

test("Radar breaks phase inside six units before the next attack", () => {
  engine.load("mycelion");
  engine.toggleModule("radar");
  engine.startWave();
  const a = perimeterHost(5.9),
    b = perimeterHost(6.1);
  a.phaseUntil = b.phaseUntil = 10;
  engine.moveEnemies(0.01);
  assert.equal(a.phaseUntil, engine.time);
  assert.equal(b.phaseUntil, 10);
  assert.equal(engine.keepReport.scans, 1);
});

test("Relay gives nearby towers 12 percent extra rate without stacking", () => {
  engine.load("mycelion");
  engine.setBuildType("pulse");
  assert.ok(engine.placeOnPad(0));
  const t = engine.towers[0],
    core = engine.endWorld();
  t.x = core.x + 6;
  t.z = core.z;
  const rate = engine.batteryHaste(t);
  engine.toggleModule("relay");
  assert.equal(engine.batteryHaste(t), rate * 1.12);
  t.x += 0.01;
  assert.equal(engine.batteryHaste(t), rate);
});

test("Mender restores one for three consecutive fitted clean waves", () => {
  engine.load("mycelion");
  const lives = --engine.lives;
  engine.toggleModule("mender");
  for (const loss of [0, 1, 0, 0]) {
    engine.startWave();
    finishIncursion(loss);
  }
  assert.equal(engine.lives, lives);
  engine.toggleModule("mender");
  engine.startWave();
  finishIncursion();
  assert.equal(engine.menderStreak, 0);
  engine.toggleModule("mender");
  for (let i = 0; i < 6; i++) {
    engine.startWave();
    finishIncursion();
  }
  assert.equal(engine.lives, lives + 1);
  assert.equal(engine.keepReport.healed, 1);
});

test("Reprisal waits for unblocked damage, fires once and respects its radius", () => {
  engine.load("mycelion");
  engine.toggleModule("reprisal");
  engine.baseMantle = 1;
  engine.startWave();
  const a = perimeterHost(1),
    b = perimeterHost(7);
  engine.leak(perimeterHost(0));
  assert.equal(engine.keepReport.caught, 1);
  assert.equal(a.hp, 5000);
  engine.leak(perimeterHost(0));
  engine.leak(perimeterHost(0));
  assert.equal(engine.keepReport.pulses, 1);
  assert.equal(a.hp, 4960);
  assert.equal(b.hp, 5000);
});

test("Broker pays once per wave across both elite and boss kills", () => {
  engine.load("mycelion");
  engine.toggleModule("broker");
  for (let wave = 1; wave <= 2; wave++) {
    engine.startWave();
    for (const kind of ["normal", "elite", "boss"]) {
      const e = perimeterHost(2);
      if (kind !== "normal") e[kind] = true;
      const previous = engine.gold;
      engine.hurt(e, 10000, "test");
      assert.equal(engine.gold - previous, e.gold + engine.combo - 1 + (kind === "elite" ? 12 : 0));
    }
    assert.equal(engine.keepReport.credits, wave * 12);
    finishIncursion();
  }
});

test("reading the keep panel holds Auto until closed", () => {
  engine.load("forge");
  engine.offer = null;
  engine.wave = 1;
  engine.autoWave = engine.keepOpen = true;
  engine.autoT = config.AUTO_WAVE_DELAY - 0.01;
  engine.step(0.02);
  assert.equal(engine.phase, "build");
  engine.keepOpen = false;
  engine.step(0.02);
  assert.equal(engine.phase, "combat");
});

test("direct keep kills count once and the report resets with a new run", () => {
  engine.load("forge");
  engine.startWave();
  engine.baseGun = 3;
  perimeterHost(0.2, 2);
  perimeterHost(0.4, 1);
  engine.tickBase(1 / 60);
  assert.equal(engine.keepReport.kills, 2);
  assert.equal(engine.kills, 2);
  engine.load("aegis");
  assert.equal(engine.keepReport.kills, 0);
});

test("the keep catalog has individual previews and an all-class entry", async () => {
  const { STUDIO_CATALOG } = await server.ssrLoadModule("/src/components/game/studioCatalog.ts");
  const keeps = STUDIO_CATALOG.filter((x) => x.world === "core");
  assert.deepEqual(
    keeps.map((k) => k.id),
    ["keep-organic", "keep-mech", "keep-hybrid", "core"],
  );
  assert.ok(keeps.every((k) => k.variants.length === 3));
  assert.equal(new Set(STUDIO_CATALOG.map((e) => e.id)).size, STUDIO_CATALOG.length);
});

// Both hosts are on the final straight. Spawn the farther one first to test pool-order ties.
function firingLine(type = "arc") {
  engine.load("mycelion");
  const t = gun(type);
  const lane = { pathId: 0, wp: engine.paths[0].length - 1, z: 0, speed: 2, hp: 50 };
  const far = Object.assign(host(t), lane, { x: 6 });
  const near = Object.assign(host(t), lane, { x: 4 });
  const pick = () => engine.pickTarget(t, 100, config.TOWERS[type].hitsFlying, !!config.TOWERS[type].airOnly);
  return { t, near, far, pick };
}

test("equal strength, health and proximity favor the host nearer the exit", () => {
  const { t, near, pick } = firingLine();
  t.x = 5;
  for (const mode of ["weakest", "strongest", "closest"]) {
    engine.setTargeting(mode);
    assert.equal(pick(), near);
  }
});

test("Rush estimates time to exit including current sprints and slows", () => {
  const { near, far, pick } = firingLine();
  engine.setTargeting("rush");
  assert.equal(pick(), near);
  far.sprintUntil = 1;
  assert.equal(pick(), far);
  far.slowUntil = 1;
  far.slowFactor = 0.5;
  assert.equal(pick(), near);
  far.slowUntil = 0;
  assert.equal(pick(), far);
});

test("Shield tracks the largest active barrier and falls back when depleted", () => {
  const { near, far, pick } = firingLine();
  engine.setTargeting("shield");
  near.shieldHp = 3;
  far.shieldHp = 8;
  assert.equal(pick(), far);
  far.shieldHp = near.shieldHp = 0;
  assert.equal(pick(), near);
});

test("Marked respects paint expiry and cloak", () => {
  const { near, far, pick } = firingLine();
  engine.setTargeting("marked");
  far.markUntil = 2;
  assert.equal(pick(), far);
  far.phaseUntil = 1;
  assert.equal(pick(), near);
  engine.time = 2;
  assert.equal(pick(), near);
});

test("Cast chooses the earliest telegraph, ignoring disrupted or out-of-window skills", () => {
  const { near, far, pick } = firingLine();
  engine.setTargeting("cast");
  far.type = near.type = "nidus";
  near.skillT = config.skillPeriod("call", false) - 0.5;
  far.skillT = near.skillT + 0.3;
  assert.equal(pick(), far);
  engine.disruptUntil = 1;
  assert.equal(pick(), near);
  engine.disruptUntil = 0;
  far.skillT = 0;
  assert.equal(pick(), near);
});

test("Counter reads beam, chain and flak multipliers independently", () => {
  for (const type of ["arc", "tesla", "flak"]) {
    const { near, far, pick } = firingLine(type);
    engine.setTargeting("counter");
    near.type = "mite";
    far.type = "spore";
    near.flying = far.flying = true;
    assert.equal(pick(), type === "tesla" ? near : far);
  }
});

test("every new order respects range, cloak, flight restrictions and area towers", () => {
  for (const type of ["pulse", "flak"]) {
    const { near, far, pick, t } = firingLine(type);
    near.flying = type === "flak";
    far.flying = !near.flying;
    for (const mode of ["rush", "shield", "marked", "cast", "counter"]) {
      engine.setTargeting(mode);
      assert.equal(t.targeting, mode);
      near.phaseUntil = 0;
      assert.equal(pick(), near);
      near.phaseUntil = 1;
      assert.equal(pick(), null);
      near.phaseUntil = 0;
      assert.equal(engine.pickTarget(t, 0, true), null);
      assert.ok(!engine.targetOrder("pylon").includes(mode));
    }
  }
});

test("undo sync leaves subsequent individual orders alone and expires at launch", () => {
  engine.load("mycelion");
  const a = gun("pulse");
  engine.setTargeting("elite");
  const b = gun("pulse", 1);
  const c = gun("pulse", 2);
  engine.setTargeting("rush");
  assert.ok(engine.syncFamily());
  assert.equal(a.targeting, "rush");
  engine.selectPad(1);
  engine.setTargeting("marked");
  assert.ok(engine.undoSync());
  assert.deepEqual([a.targeting, b.targeting, c.targeting], ["elite", "marked", "rush"]);
  assert.ok(!engine.undoSync());
  assert.ok(engine.syncFamily());
  engine.startWave();
  assert.ok(!engine.undoSync());
});

test("retuning rescales a partly loaded shot in both directions", () => {
  engine.load("mycelion");
  const t = gun("pulse");
  engine.upgradeSelected();
  engine.upgradeSelected();
  t.period = 2;
  t.cooldown = 0.75;
  assert.ok(engine.tuneSelected("cycle"));
  assert.ok(Math.abs(t.cooldown - 0.75 / 1.15) < 1e-9);
  assert.ok(engine.tuneSelected("range"));
  assert.ok(Math.abs(t.cooldown - 0.75) < 1e-9);
  assert.ok(Math.abs(t.period - 2) < 1e-9);
});

test("rank refund reverses fresh spending and tuning without selling or duplicating credits", () => {
  engine.load("mycelion");
  const before = engine.gold;
  const t = gun("pulse");
  const spent = t.invested;
  engine.upgradeSelected();
  engine.upgradeSelected();
  engine.tuneSelected("cycle");
  assert.ok(engine.undoRank());
  assert.equal(t.tune, null);
  assert.equal(t.level, 2);
  assert.ok(engine.undoRank());
  assert.equal(t.invested, spent);
  assert.ok(!engine.undoRank());
  engine.sellSelected();
  assert.equal(engine.gold, before);
});

test("rank refunds stop at the last launch, even on a veteran tower", () => {
  engine.load("mycelion");
  const t = gun("pulse");
  engine.upgradeSelected();
  engine.startWave();
  assert.ok(!engine.undoRank());
  engine.phase = "build";
  const refund = engine.refundFor(t);
  assert.ok(engine.upgradeSelected());
  assert.ok(engine.undoRank());
  assert.equal(engine.refundFor(t), refund);
  assert.ok(!engine.undoRank());
});

test("selecting a tower holds automatic deployment and the early bonus timer", () => {
  engine.load("mycelion");
  gun("arc");
  engine.wave = 1;
  engine.offer = null;
  engine.autoWave = true;
  engine.autoT = config.AUTO_WAVE_DELAY - 0.01;
  const clock = engine.buildClock;
  engine.step(0.02);
  assert.equal(engine.buildClock, clock);
  assert.equal(engine.phase, "build");
  engine.selectedTower = null;
  engine.step(0.02);
  assert.equal(engine.phase, "combat");
});

test("Scout queues and cancels separate holds, recovers an unused lure and pauses Auto", () => {
  engine.load("mycelion", "fighter", undefined, undefined, 9);
  engine.wave = 1;
  assert.ok(engine.pinWave(5));
  assert.ok(engine.pinWave(2));
  assert.equal(engine.stopBefore, 2);
  assert.ok(engine.pinWave(2));
  assert.equal(engine.stopBefore, 5);
  assert.ok(engine.lure());
  const pack = engine.nextWaveGroups();
  assert.ok(engine.cancelLure());
  assert.notDeepEqual(engine.nextWaveGroups(), pack);
  engine.pickCharter(engine.offer[0]);
  engine.toggleAutoWave();
  engine.autoT = config.AUTO_WAVE_DELAY;
  engine.planning = true;
  engine.step(.06);
  assert.equal(engine.phase, "build");
  assert.equal(engine.buildClock, 0);
  engine.planning = false;
  engine.step(.06);
  assert.equal(engine.phase, "combat");
  assert.equal(engine.stopBefore, 5);
  engine.load("forge");
  assert.equal(engine.holds.size, 0);
});

test("Workshop conserves cells and credits, blocks repeat Expose and marks late arrivals", () => {
  engine.load("forge");
  const gold = engine.gold;
  engine.cells = 4;
  assert.ok(engine.workshop("barrier"));
  assert.ok(engine.workshop("release"));
  assert.equal(engine.workshop("release"), false);
  assert.equal(engine.cells, 4);
  assert.ok(engine.workshop("recycleAll"));
  assert.equal(engine.gold, gold + 140);
  assert.equal(engine.workshop("recycleAll"), false);
  engine.cells = 2;
  engine.startWave();
  engine.spawnEnemy("drone");
  assert.ok(engine.workshop("expose"));
  assert.equal(engine.workshop("expose"), false);
  assert.equal(engine.cells, 1);
  engine.time = 2;
  engine.spawnEnemy("shade");
  const e = engine.enemies[1];
  assert.equal(e.markUntil, 6);
  engine.tickSkill(e, 10);
  assert.equal(e.phaseUntil, 0);
});

test("Surge strips shields, Stasis ends sprints, Recharge clears sap alone and Overclock accelerates a reload once", () => {
  engine.load("forge");
  engine.setBuildType("pulse");
  assert.ok(engine.placeOnPad(0));
  const t = engine.towers[0];
  engine.startWave();
  t.sapUntil = 9;
  assert.ok(engine.recharge());
  assert.equal(t.sapUntil, 0);
  t.period = t.cooldown = 1.55;
  assert.ok(engine.castOverclock());
  assert.equal(t.cooldown, 1);
  engine.overclockCd = 0;
  assert.ok(engine.castOverclock());
  assert.equal(t.cooldown, 1);
  engine.spawnEnemy("drone");
  const e = engine.enemies[0];
  e.sprintUntil = 5;
  assert.ok(engine.castStasis());
  assert.equal(e.sprintUntil, 0);
  e.shieldHp = 120;
  assert.ok(engine.castSurge());
  assert.equal(e.shieldHp, 120 - 25 - (36 - e.armor));
});

test("Arsenal persists between waves, resets on load and cannot change in combat", () => {
  engine.load("forge");
  assert.equal(engine.equipKit("bad"), false);
  assert.ok(engine.equipKit("bounty"));
  assert.ok(engine.equipKit("bounty"));
  assert.equal(engine.kit, null);
  engine.equipKit("bounty");
  engine.startWave();
  const gold = engine.gold;
  assert.equal(engine.equipKit("echo"), false);
  engine.spawnI = engine.spawnQueue.length;
  engine.checkWaveEnd();
  assert.equal(engine.gold, gold + 8 + 18);
  assert.equal(engine.kit, "bounty");
  engine.load("mycelion");
  assert.equal(engine.kit, null);
});

test("Gate mines, Sky net, Signal flare and Second wind resolve at their own triggers", () => {
  for(const id of ["ambush","snare","flare","echo"]) {
    engine.load("mycelion");
    engine.equipKit(id);
    engine.hero.artCd = [3,6,9];
    engine.startWave();
    engine.spawnEnemy("spore",undefined,0,true);
    const e = engine.enemies[0];
    if(id==="ambush") assert.equal(e.hp, e.maxHp*.9);
    if(id==="snare") assert.equal(e.slowFactor,.6);
    if(id==="flare") assert.equal(e.markUntil,9);
    if(id==="echo") assert.deepEqual(engine.hero.artCd,[0,0,3]);
  }
});

test("Breach rounds, Cold fracture and Last stand modify tower hits only", () => {
  for(const id of ["puncture","rupture","defense"]) {
    engine.load("mycelion");
    engine.equipKit(id);
    engine.setBuildType("pulse");
    engine.placeOnPad(0);
    engine.startWave();
    engine.spawnEnemy("titan");
    const e = engine.enemies[0];
    e.armor = 10;
    Object.assign(e, engine.endWorld());
    engine.applySlow(e,.5,2);
    engine.hurt(e,110,"frost");
    assert.equal(e.maxHp - e.hp,100);
    engine.hurt(e,110,"frost",engine.towers[0]);
    assert.equal(e.maxHp - e.hp,100+({puncture:105,rupture:120,defense:130})[id]);
  }
});

test("Flux siphon floors cooldowns at zero and Backlash triggers only once per wave", () => {
  engine.load("mycelion");
  engine.equipKit("siphon");
  engine.startWave();
  engine.spawnEnemy("mite");
  engine.surgeCd = 1;
  engine.overclockCd = .2;
  engine.hurt(engine.enemies[0],100,"surge");
  assert.equal(engine.surgeCd,.6);
  assert.equal(engine.overclockCd,0);
  engine.load("forge");
  engine.equipKit("shock");
  engine.startWave();
  for(const id of ["mite","mite","dread"]) engine.spawnEnemy(id);
  const boss = engine.enemies[2];
  const shield = boss.shieldHp;
  engine.leak(engine.enemies[0]);
  assert.equal(boss.shieldHp,shield - (40 - boss.armor));
  const hp = boss.hp + boss.shieldHp;
  engine.leak(engine.enemies[1]);
  assert.equal(boss.hp + boss.shieldHp,hp);
});
