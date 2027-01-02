import assert from "node:assert/strict";
import test from "node:test";
import { Group } from "three";
import { createServer } from "vite";

// Probe the actual game builders and animation callbacks without installing
// test hooks in the client or starting a WebGL context in Node.
test("every combat and studio enemy has a cached, finite, animated rig", async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    resolve: { tsconfigPaths: true },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "inspect-enemy-rigs",
        enforce: "pre",
        transform(source, path) {
          if (path.endsWith("/components/game/enemies.tsx")) return source + "\nexport {rigOf,animate};";
        },
      },
    ],
  });
  try {
    const { ENEMIES } = await server.ssrLoadModule("/src/game/config.ts");
    const { STUDIO_CATALOG } = await server.ssrLoadModule("/src/components/game/studioCatalog.ts");
    const { rigOf, animate } = await server.ssrLoadModule("/src/components/game/enemies.tsx");
    const ids = Object.keys(ENEMIES);
    assert.deepEqual(new Set(STUDIO_CATALOG.map((entry) => entry.enemy).filter(Boolean)), new Set(ids));
    const bodies = new Set();
    for (const id of ids) {
      const rig = rigOf(id);
      assert.strictEqual(rig, rigOf(id), id);
      assert.ok(!bodies.has(rig.hull), id);
      bodies.add(rig.hull);
      assert.ok(rig.hull.boundingBox.max.y <= rig.top, id);
      assert.ok(rig.glow && rig.hull, id);
      for (const part of [rig, ...rig.parts]) {
        for (const geometry of [part.hull, part.glow].filter(Boolean)) {
          const attributes = geometry.attributes;
          const n = attributes.position?.count;
          assert.ok(n > 0 && n % 3 === 0, id);
          for (const name of ["position", "normal", "color", "uv"]) {
            assert.equal(attributes[name].count, n, id + " " + name);
            assert.ok(attributes[name].array.every(Number.isFinite), id + " " + name);
          }
        }
      }
      const joints = rig.parts.map(() => new Group());
      for (const time of [0, 0.23, 3.4, 14]) {
        animate(rig, joints, time, time * 0.62, 1);
        for (const joint of joints) {
          joint.updateMatrix();
          assert.ok(joint.matrix.elements.every(Number.isFinite), id);
        }
      }
    }
  } finally {
    await server.close();
  }
});
