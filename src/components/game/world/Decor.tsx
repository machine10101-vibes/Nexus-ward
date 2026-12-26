import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Object3D, type BufferGeometry, type Group, type InstancedMesh, type Material } from "three";
import type { MapId } from "@/game/types";
import { MAT, rng } from "../kit";
import { LOOK } from "../theme";
import { FIELD_HX, FIELD_HZ, fieldDist, heightAt } from "./terrain";
import * as P from "./props";

type Inst = { x: number; y: number; z: number; yaw: number; s: number; tilt: number; roll: number };
type Zone = { x: number; z: number; r: number };

/**
 * Scatter instances in a band around the arena. `back` weights placement
 * towards the far side, which is what the default camera looks at.
 */
function scatter(
  id: MapId,
  seed: number,
  count: number,
  dMin: number,
  dMax: number,
  o: { scale?: [number, number]; back?: number; gap?: number; keepOut?: Zone[]; wet?: boolean; tilt?: number; sink?: number } = {},
): Inst[] {
  const r = rng(seed);
  const out: Inst[] = [];
  const level = LOOK[id].liquidLevel;
  const [s0, s1] = o.scale ?? [0.8, 1.25];
  const gap = o.gap ?? 0;
  let tries = 0;
  while (out.length < count && tries < count * 60) {
    tries++;
    const x = (r() * 2 - 1) * (FIELD_HX + dMax + 2);
    let z = (r() * 2 - 1) * (FIELD_HZ + dMax + 2);
    if (o.back && r() < o.back) z = -Math.abs(z);
    const d = fieldDist(x, z);
    const size = s0 + r() * (s1 - s0);
    // Bigger pieces stand further back so nothing leans over the arena edge.
    if (d < dMin + (size - s0) * 1.1 || d > dMax) continue;
    const y = heightAt(id, x, z);
    if (!o.wet && y < level + 0.35) continue;
    if (o.keepOut?.some((k) => Math.hypot(k.x - x, k.z - z) < k.r)) continue;
    if (gap && out.some((p) => Math.hypot(p.x - x, p.z - z) < gap)) continue;
    out.push({
      x,
      y: y - (o.sink ?? 0.04),
      z,
      yaw: r() * Math.PI * 2,
      s: size,
      tilt: (r() - 0.5) * (o.tilt ?? 0.12),
      roll: (r() - 0.5) * (o.tilt ?? 0.12),
    });
  }
  return out;
}

const _d = new Object3D();

function Instances({
  geo,
  mat,
  items,
  shadow = false,
}: {
  geo: BufferGeometry | undefined;
  mat: Material;
  items: Inst[];
  shadow?: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      _d.position.set(it.x, it.y, it.z);
      _d.rotation.set(it.tilt, it.yaw, it.roll);
      _d.scale.setScalar(it.s);
      _d.updateMatrix();
      m.setMatrixAt(i, _d.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items]);
  if (!geo || !items.length) return null;
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} castShadow={shadow} receiveShadow={shadow} />;
}

/** One prop variant, placed many times: body, glow and soft-glow passes. */
function Kind({ prop, items, shadow }: { prop: P.Prop; items: Inst[]; shadow?: boolean }) {
  return (
    <>
      <Instances geo={prop.hull} mat={MAT[prop.mat]} items={items} shadow={shadow} />
      <Instances geo={prop.glow} mat={MAT.glow} items={items} />
      <Instances geo={prop.soft} mat={MAT.glowSoft} items={items} />
    </>
  );
}

type Layer = { prop: P.Prop; items: Inst[]; shadow?: boolean };

function buildLayers(id: MapId, keepOut: Zone[], rich: boolean): Layer[] {
  const n = (v: number) => Math.round(v * (rich ? 1 : 0.55));
  const L: Layer[] = [];
  if (id === "mycelion") {
    for (let v = 0; v < 3; v++) {
      L.push({
        prop: P.shroomTall(11 + v),
        items: scatter(id, 100 + v, n(9), 3.2, 30, { scale: [0.8, 1.9], back: 0.55, gap: 3, keepOut, tilt: 0.1 }),
        shadow: true,
      });
      L.push({ prop: P.shroomTall(31 + v), items: scatter(id, 130 + v, n(8), 32, 90, { scale: [2.4, 5.5], gap: 8, tilt: 0.08 }) });
    }
    for (let v = 0; v < 4; v++) {
      L.push({ prop: P.shroomCluster(40 + v), items: scatter(id, 200 + v, n(26), 0.4, 20, { scale: [0.8, 1.9], keepOut }) });
    }
    for (let v = 0; v < 2; v++) {
      L.push({ prop: P.pod(50 + v), items: scatter(id, 300 + v, n(14), 1.2, 22, { scale: [0.8, 1.7], keepOut }), shadow: true });
      L.push({ prop: P.tendril(60 + v), items: scatter(id, 400 + v, n(14), 1.0, 24, { scale: [0.8, 2.0], keepOut }), shadow: true });
      L.push({ prop: P.blades(70 + v), items: scatter(id, 500 + v, n(60), 0.2, 26, { scale: [0.8, 2.2], keepOut }) });
      L.push({
        prop: P.boulder(80 + v, "#13251f", "#3f6a58"),
        items: scatter(id, 600 + v, n(22), 0.6, 34, { scale: [0.7, 2.6], keepOut, tilt: 0.5 }),
        shadow: true,
      });
    }
  } else if (id === "forge") {
    for (let v = 0; v < 2; v++) {
      L.push({ prop: P.stack(11 + v), items: scatter(id, 100 + v, n(7), 4.5, 34, { scale: [0.9, 1.5], back: 0.6, gap: 5, keepOut, tilt: 0 }), shadow: true });
      L.push({ prop: P.stack(21 + v), items: scatter(id, 120 + v, n(8), 36, 100, { scale: [2.2, 4.5], gap: 9, tilt: 0 }) });
      L.push({ prop: P.tank(30 + v), items: scatter(id, 200 + v, n(9), 2.2, 26, { scale: [0.85, 1.4], gap: 3, keepOut, tilt: 0 }), shadow: true });
      L.push({ prop: P.pylon(40 + v), items: scatter(id, 300 + v, n(11), 1.4, 28, { scale: [0.9, 1.5], gap: 3, keepOut, tilt: 0 }), shadow: true });
      L.push({ prop: P.machine(50 + v), items: scatter(id, 400 + v, n(14), 1.2, 26, { scale: [0.8, 1.5], gap: 2.4, keepOut, tilt: 0 }), shadow: true });
      L.push({ prop: P.pipeRun(60 + v), items: scatter(id, 500 + v, n(10), 1.6, 24, { scale: [0.9, 1.3], gap: 3, keepOut, tilt: 0 }), shadow: true });
      L.push({ prop: P.slag(70 + v), items: scatter(id, 600 + v, n(34), 0.4, 34, { scale: [0.7, 2.4], keepOut, tilt: 0.4 }), shadow: true });
    }
    L.push({ prop: P.foundry(5), items: scatter(id, 700, n(3), 9, 30, { scale: [1.1, 1.5], back: 1, gap: 14, keepOut, tilt: 0 }), shadow: true });
    L.push({ prop: P.foundry(6), items: scatter(id, 701, n(4), 34, 90, { scale: [2.2, 3.6], gap: 20, tilt: 0 }) });
  } else {
    for (let v = 0; v < 3; v++) {
      L.push({ prop: P.crystals(11 + v), items: scatter(id, 100 + v, n(16), 0.5, 30, { scale: [0.8, 2.3], keepOut, wet: true }) , shadow: true});
      L.push({ prop: P.monolith(20 + v), items: scatter(id, 200 + v, n(6), 3, 30, { scale: [0.9, 1.7], back: 0.5, gap: 4, keepOut, tilt: 0.14 }), shadow: true });
      L.push({ prop: P.slab(40 + v), items: scatter(id, 400 + v, n(22), 0.4, 30, { scale: [0.8, 2.2], keepOut, tilt: 0.3 }), shadow: true });
    }
    for (let v = 0; v < 2; v++) {
      L.push({ prop: P.rib(30 + v), items: scatter(id, 300 + v, n(6), 3.5, 28, { scale: [0.9, 1.6], gap: 6, keepOut, tilt: 0.2 }), shadow: true });
      L.push({ prop: P.growth(50 + v), items: scatter(id, 500 + v, n(20), 0.5, 24, { scale: [0.8, 1.8], keepOut }) });
      L.push({ prop: P.monolith(60 + v), items: scatter(id, 600 + v, n(7), 34, 100, { scale: [3, 7], gap: 9, tilt: 0.2 }) });
      L.push({ prop: P.ruinArch(70 + v), items: scatter(id, 700 + v, n(2), 11, 34, { scale: [1, 1.5], back: 1, gap: 16, keepOut, tilt: 0.1, sink: 0.6 }), shadow: true });
    }
    L.push({
      prop: P.boulder(80, "#1b222b", "#586778"),
      items: scatter(id, 800, n(30), 0.6, 36, { scale: [0.7, 2.8], keepOut, tilt: 0.5 }),
      shadow: true,
    });
  }
  return L;
}

export function Decor({ id, keepOut, rich }: { id: MapId; keepOut: Zone[]; rich: boolean }) {
  const layers = useMemo(() => buildLayers(id, keepOut, rich), [id, keepOut, rich]);
  return (
    <group>
      {layers.map((l, i) => (
        <Kind key={i} prop={l.prop} items={l.items} shadow={l.shadow} />
      ))}
      {id === "forge" ? <Gears /> : null}
      {id === "aegis" ? <FloatingShards /> : null}
    </group>
  );
}

/** Two great cogs turning in the slag beyond the arena. */
function Gears() {
  const a = useRef<Group>(null);
  const b = useRef<Group>(null);
  const prop = useMemo(() => P.gear(), []);
  useFrame((_, dt) => {
    if (a.current) a.current.rotation.y += dt * 0.12;
    if (b.current) b.current.rotation.y -= dt * 0.12 * (14 / 14);
  });
  const ya = heightAt("forge", -19, -13);
  const yb = heightAt("forge", 20, -12);
  return (
    <>
      <group position={[-19, ya + 0.6, -13]} rotation={[1.2, 0.3, 0.1]}>
        <group ref={a}>
          <mesh geometry={prop.hull} material={MAT.metal} castShadow />
          <mesh geometry={prop.glow} material={MAT.glow} />
        </group>
      </group>
      <group position={[20, yb + 0.5, -12]} rotation={[-1.25, -0.4, 0.15]} scale={1.3}>
        <group ref={b}>
          <mesh geometry={prop.hull} material={MAT.metal} castShadow />
          <mesh geometry={prop.glow} material={MAT.glow} />
        </group>
      </group>
    </>
  );
}

/** Rocks the rift holds aloft, bobbing and turning. */
function FloatingShards() {
  const refs = useRef<(Group | null)[]>([]);
  const list = useMemo(() => {
    const r = rng(77);
    const out: { prop: P.Prop; x: number; y: number; z: number; s: number; ph: number }[] = [];
    let tries = 0;
    while (out.length < 12 && tries < 400) {
      tries++;
      const x = (r() * 2 - 1) * (FIELD_HX + 22);
      const z = (r() * 2 - 1) * (FIELD_HZ + 22);
      const d = fieldDist(x, z);
      if (d < 3 || d > 24) continue;
      // Nothing hangs between the default camera and the arena.
      if (z > -2 && Math.abs(x) < FIELD_HX + 9) continue;
      const far = Math.min(1, d / 20);
      out.push({ prop: P.shard(90 + out.length), x, y: 2.6 + r() * 3 + far * 4, z, s: 0.7 + r() * 1.3 + far, ph: r() * 6.28 });
    }
    return out;
  }, []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (let i = 0; i < list.length; i++) {
      const g = refs.current[i];
      if (!g) continue;
      const it = list[i];
      g.position.y = it.y + Math.sin(t * 0.5 + it.ph) * 0.35;
      g.rotation.y = t * 0.08 + it.ph;
    }
  });
  return (
    <>
      {list.map((it, i) => (
        <group
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={[it.x, it.y, it.z]}
          scale={it.s}
        >
          <mesh geometry={it.prop.hull} material={MAT.stone} castShadow />
          {it.prop.glow ? <mesh geometry={it.prop.glow} material={MAT.glow} /> : null}
          {it.prop.soft ? <mesh geometry={it.prop.soft} material={MAT.glowSoft} /> : null}
        </group>
      ))}
    </>
  );
}
