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

test("27 levels, four routes per level, previews agree with all 540 wave queues", () => {
  const keys = new Set();
  const layouts = new Set();
  for (const [world, levels] of Object.entries(stages.STAGES)) {
    assert.equal(levels.length, 9);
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
        for (const n of level.reinforcement.waves) {
          assert.equal(
            engine.waveDef(n - 1).groups.at(-1).enemy,
            level.reinforcement.enemy,
          );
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
    assert.equal(stages.stageOpen(world, 9, clears), false);
  }
  assert.equal(keys.size, 27);
  assert.equal(layouts.size, 15);
});

test("old clears unlock V, completion requires nine, scores survive reload", () => {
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
