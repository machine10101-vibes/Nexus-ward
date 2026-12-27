import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
let server, engine, config, heroes;

before(async () => {
  // Vite only as a loader for the game's TypeScript: no app config, no plugins.
  server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    resolve: { tsconfigPaths: true },
    optimizeDeps: { noDiscovery: true },
  });
  ({ engine } = await server.ssrLoadModule("/src/game/engine.ts"));
  config = await server.ssrLoadModule("/src/game/config.ts");
  heroes = await server.ssrLoadModule("/src/game/heroes.ts");
});
after(() => server?.close());

/** One battery fires at one motionless host four units away; returns where the shell burst. */
function volley(type, after) {
  engine.load("mycelion", "fighter", heroes.emptyLoadouts().fighter, undefined, 1);
  engine.gold = 9999;
  engine.buildType = type;
  engine.selectPad(0);
  const tower = engine.towers[0];
  engine.spawnEnemy(config.TOWERS[type].airOnly ? "spore" : "husk");
  const host = engine.enemies.find((e) => e.alive);
  Object.assign(host, { x: tower.x + 4, z: tower.z, vx: 0, vz: 0 });
  const def = config.TOWERS[type];
  engine.fire(tower, host, def, config.towerStats(def, 1));
  const shell = engine.bolts.find((b) => b.alive);
  assert.equal(shell.kind, "shell");

  let burst = null;
  const splashAt = engine.splashAt;
  engine.splashAt = (x, y, z, b) => {
    burst = { x, z, hp: host.hp };
    splashAt.call(engine, x, y, z, b);
    burst.damage = burst.hp - host.hp;
  };
  after(host);
  for (let i = 0; i < 300 && shell.alive; i++) engine.moveBolts(1 / 60);
  engine.splashAt = splashAt;
  return { burst, aim: { x: tower.x + 4, z: tower.z }, host };
}

const off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

for (const type of ["frost", "flak"]) {
  describe(`${type} shell`, () => {
    test("bursts where it was aimed when its host dies first", () => {
      const { burst, aim } = volley(type, (host) => (host.alive = false));
      assert.ok(off(burst, aim) < 0.01, `burst ${off(burst, aim).toFixed(2)} from the aim point`);
    });

    test("bursts where it was aimed when its host has stepped aside", () => {
      const { burst, aim } = volley(type, (host) => (host.z += 6));
      assert.ok(off(burst, aim) < 0.01, `burst ${off(burst, aim).toFixed(2)} from the aim point`);
    });

    test("still follows through onto a host that ran a little further on", () => {
      const { burst, host } = volley(type, (h) => (h.x += 0.9));
      assert.ok(off(burst, host) < 0.4, `burst ${off(burst, host).toFixed(2)} from the host`);
      assert.ok(burst.damage > 0);
    });

    test("does not chase a host far past the aim point", () => {
      const { burst, aim } = volley(type, (host) => (host.x += 12));
      assert.ok(off(burst, aim) < 1.5, `burst ${off(burst, aim).toFixed(2)} from the aim point`);
    });
  });
}
