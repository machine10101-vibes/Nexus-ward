import { createServer } from "vite";
const server = await createServer({
  configFile: false,
  logLevel: "silent",
  appType: "custom",
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  resolve: { tsconfigPaths: true },
  optimizeDeps: { noDiscovery: true },
});
const { engine: e } = await server.ssrLoadModule("/src/game/engine.ts");
for (const w of ["mycelion", "forge", "aegis"])
  for (let s = 9; s < 14; s++)
    for (let k = 0; k < 5; k++) {
      e.load(
        w,
        ["ranger", "mage", "fighter", "ranger", "ranger"][k],
        undefined,
        undefined,
        s,
      );
      const pads = e.padWorld
        .map((p, i) => ({
          i,
          score: e.paths.reduce(
            (n, path, j) =>
              n +
              path.reduce(
                (v, q) =>
                  v +
                  Math.max(0, 1 - Math.hypot(p.x - q.x, p.z - q.z) / 10) **
                    (k == 1 ? 1 : 2),
                0,
              ) *
                (j === 0 ? [2, 3, 1, 5, 6][k] : 1),
            0,
          ),
        }))
        .sort((a, b) => b.score - a.score);
      while (e.phase === "build") {
        if (e.offer)
          e.pickCharter(
            [
              "battery",
              "cycle",
              "bounty",
              "sight",
              "reserve",
              "ground",
              "integrity",
              "sky",
            ].find((id) => e.offer.includes(id)),
          );
        for (let i = 0; i < 80; i++) {
          const t = e.towers.find((t) => t.level < 3);
          if (t && (e.towers.length >= (k == 1 ? 3 : 2) || k === 3)) {
            e.selectedTower = t.id;
            if (!e.upgradeSelected()) break;
            if (t.level === 3) e.tuneSelected("cycle");
          } else {
            e.setBuildType("rail");
            if (!pads.length || !e.placeOnPad(pads[0].i)) break;
            pads.shift();
          }
        }
        e.repair();
        e.startWave();
        for (let n = 0; e.phase === "combat" && n < 5000; n++) {
          if (n % 12 === 0 && e.livingCount()) {
            if (e.livingCount() > 3) e.castOverclock();
            if (e.livingCount() > 6) e.castSurge();
            for (let a = 0; a < 3; a++)
              if (e.hero.artCd[a] <= 0) e.castHeroAbility(a);
            if (e.coreContact() && e.livingCount() > 3) e.castStasis();
          }
          e.update(1 / 30, false);
        }
      }
      console.log(
        w,
        s + 1,
        k,
        e.phase,
        e.wave,
        e.lives,
        e.towers.length,
        e.kills,
      );
      if (e.phase === "won") break;
      if (k === 4) process.exitCode = 1;
    }
await server.close();
