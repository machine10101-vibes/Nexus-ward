import { BufferAttribute, BufferGeometry, Color } from "three";
import type { MapId } from "@/game/types";
import { CELL } from "@/game/config";
import { MAPS } from "@/game/maps";
import { fbm2, lerp, smoothstep } from "../kit";
import type { StageLook } from "../theme";

/** Half extents of the playable grid, shared by every map. */
export const FIELD_HX = (MAPS.mycelion.cols * CELL) / 2;
export const FIELD_HZ = (MAPS.mycelion.rows * CELL) / 2;

/** Distance outside the arena floor, a rounded rectangle; 0 anywhere on it. */
export function fieldDist(x: number, z: number, margin = 1.3) {
  const r = 2.6;
  const qx = Math.abs(x) - (FIELD_HX + margin - r);
  const qz = Math.abs(z) - (FIELD_HZ + margin - r);
  const ox = Math.max(qx, 0);
  const oz = Math.max(qz, 0);
  return Math.max(0, Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0) - r);
}

const ridge = (v: number) => 1 - Math.abs(2 * v - 1);

/** Ground height. The arena is level; each world shapes its surroundings. */
export function heightAt(id: MapId, x: number, z: number, relief = 1, phase = 0) {
  const d = fieldDist(x, z);
  if (d <= 0) return 0;
  const ramp = smoothstep(0.2, 8.5, d);
  const r = Math.hypot(x, z);
  const far = smoothstep(44, 130, r);
  // Each stratum is a different stretch of the same planet.
  const nx = x + phase * 9;
  const nz = z + phase * 5;
  const peaks = Math.pow(ridge(fbm2(nx * 0.021 + 40, nz * 0.021 + 13, 4)), 1.6) * 21 + 3;
  let h: number;
  if (id === "mycelion") {
    // Rolling fungal downs with hollows that fill with glowing water.
    const hills = (fbm2(nx * 0.052 + 3, nz * 0.052 + 7, 4) - 0.43) * 9.5;
    const lumps = (fbm2(nx * 0.2 + 9, nz * 0.2 + 2, 3) - 0.5) * 1.2;
    h = hills + lumps;
  } else if (id === "forge") {
    // Machined terraces stepping down into slag channels.
    const raw = (fbm2(nx * 0.048 + 11, nz * 0.048 + 5, 4) - 0.41) * 10.5;
    const step = Math.round(raw / 1.35) * 1.35;
    const edge = (fbm2(nx * 0.3, nz * 0.3, 2) - 0.5) * 0.25;
    h = lerp(raw, step, 0.82) + edge;
  } else {
    // Sharp broken ridges, split by a rift that runs behind the arena.
    const crest = Math.pow(ridge(fbm2(nx * 0.045 + 21, nz * 0.045 + 17, 4)), 2.1) * 8.5 - 2.4;
    const shards = (fbm2(nx * 0.24 + 5, nz * 0.24 + 8, 3) - 0.5) * 1.4;
    const line = Math.abs(z + FIELD_HZ + 10.5 - x * 0.16 + Math.sin(x * 0.19) * 1.6);
    const rift = smoothstep(4.2, 0.6, line) * 7.5;
    h = crest + shards - rift;
  }
  return (ramp * h + far * peaks) * relief;
}

/**
 * Ground mesh. The grid is denser near the arena, where the camera spends its
 * time, and stretches out towards the horizon.
 */
export function buildTerrain(id: MapId, look: StageLook, segments: number, reach = 210) {
  const n = segments + 1;
  const pos = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  const col = new Float32Array(n * n * 3);
  const near = new Color(look.groundTint);
  const farC = new Color(look.groundFar);
  const glow = new Color(look.liquid);
  const haze = new Color(look.haze);
  const tmp = new Color();
  const warp = (t: number) => Math.sign(t) * Math.pow(Math.abs(t), 1.55) * reach;
  const tile = id === "forge" ? 6.8 : id === "aegis" ? 8.5 : 9.5;
  const gain = id === "mycelion" ? 2.3 : id === "forge" ? 1.35 : 1.2;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = warp((i / segments) * 2 - 1);
      const z = warp((j / segments) * 2 - 1);
      const h = heightAt(id, x, z, look.relief, look.phase);
      const k = j * n + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      uv[k * 2] = x / tile;
      uv[k * 2 + 1] = z / tile;
      const d = fieldDist(x, z);
      // Broad patches of tone break up the texture repeat.
      const patch = 0.72 + fbm2(x * 0.11 + 50, z * 0.11 + 60, 3) * 0.6;
      tmp.copy(near).lerp(farC, smoothstep(2, 26, d));
      tmp.multiplyScalar(gain * patch * lerp(1, 0.78, smoothstep(0, 5, d)));
      // Low ground near the liquid picks up its light.
      const shore = smoothstep(look.liquidLevel + 2.2, look.liquidLevel, h) * smoothstep(0.5, 3, d);
      tmp.lerp(glow, shore * 0.3);
      // Height gives the distant peaks some air.
      tmp.lerp(haze, smoothstep(60, 190, Math.hypot(x, z)) * 0.5);
      col[k * 3] = tmp.r;
      col[k * 3 + 1] = tmp.g;
      col[k * 3 + 2] = tmp.b;
    }
  }
  const idx = new Uint32Array(segments * segments * 6);
  let p = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      idx[p++] = a;
      idx[p++] = c;
      idx[p++] = b;
      idx[p++] = b;
      idx[p++] = c;
      idx[p++] = d;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("uv", new BufferAttribute(uv, 2));
  g.setAttribute("color", new BufferAttribute(col, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export type PathSample = { x: number; z: number; tx: number; tz: number; s: number };

/**
 * Centre line of the route, with the square corners of the grid rounded off.
 * Returns evenly spaced samples carrying their tangent and distance travelled.
 */
export function samplePath(way: { x: number; z: number }[], fillet = 0.6): PathSample[] {
  if (way.length < 2) return [];
  // Keep only the corners.
  const pts: { x: number; z: number }[] = [way[0]];
  for (let i = 1; i < way.length - 1; i++) {
    const a = way[i - 1];
    const b = way[i];
    const c = way[i + 1];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) > 1e-4) pts.push(b);
  }
  pts.push(way[way.length - 1]);
  // Run the road in from beyond the gate.
  {
    const a = pts[0];
    const b = pts[1];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    pts[0] = { x: a.x - ((b.x - a.x) / l) * 2.4, z: a.z - ((b.z - a.z) / l) * 2.4 };
  }
  const line: { x: number; z: number }[] = [];
  const push = (x: number, z: number) => {
    const last = line[line.length - 1];
    if (!last || Math.hypot(last.x - x, last.z - z) > 1e-3) line.push({ x, z });
  };
  const straight = (ax: number, az: number, bx: number, bz: number) => {
    const l = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.round(l / 0.6));
    for (let k = 0; k <= steps; k++) push(lerp(ax, bx, k / steps), lerp(az, bz, k / steps));
  };
  let cx = pts[0].x;
  let cz = pts[0].z;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const prev = pts[i - 1];
    const next = pts[i + 1];
    const la = Math.hypot(p.x - prev.x, p.z - prev.z);
    const lb = Math.hypot(next.x - p.x, next.z - p.z);
    const r = Math.min(fillet, la / 2, lb / 2);
    const ix = p.x - ((p.x - prev.x) / la) * r;
    const iz = p.z - ((p.z - prev.z) / la) * r;
    const ox = p.x + ((next.x - p.x) / lb) * r;
    const oz = p.z + ((next.z - p.z) / lb) * r;
    straight(cx, cz, ix, iz);
    for (let k = 1; k <= 7; k++) {
      const t = k / 8;
      const u = 1 - t;
      push(u * u * ix + 2 * u * t * p.x + t * t * ox, u * u * iz + 2 * u * t * p.z + t * t * oz);
    }
    cx = ox;
    cz = oz;
  }
  const end = pts[pts.length - 1];
  straight(cx, cz, end.x, end.z);
  const out: PathSample[] = [];
  let s = 0;
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (i > 0) s += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
    out.push({ x: line[i].x, z: line[i].z, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l, s });
  }
  return out;
}

export const ROAD_HALF = 0.72;

/** Flat deck of the route. uv.x runs across the road, uv.y is distance along it. */
export function buildRoad(samples: PathSample[], half = ROAD_HALF, y = 0.03) {
  const n = samples.length;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const nor = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i++) {
    const p = samples[i];
    const nx = -p.tz;
    const nz = p.tx;
    pos.set([p.x + nx * half, y, p.z + nz * half, p.x - nx * half, y, p.z - nz * half], i * 6);
    uv.set([0, p.s, 1, p.s], i * 4);
    nor.set([0, 1, 0, 0, 1, 0], i * 6);
  }
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("uv", new BufferAttribute(uv, 2));
  g.setAttribute("normal", new BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Raised kerbs along both edges of the route. */
export function buildKerbs(
  samples: PathSample[],
  skip?: (x: number, z: number) => boolean,
  half = ROAD_HALF,
  width = 0.11,
  height = 0.085,
) {
  const n = samples.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const p = samples[i];
      const nx = -p.tz * side;
      const nz = p.tx * side;
      const a = half - 0.01;
      const b = half + width;
      pos.push(p.x + nx * a, 0, p.z + nz * a);
      pos.push(p.x + nx * (a + 0.02), height, p.z + nz * (a + 0.02));
      pos.push(p.x + nx * (b - 0.02), height, p.z + nz * (b - 0.02));
      pos.push(p.x + nx * b, 0, p.z + nz * b);
      uv.push(0, p.s, 0.33, p.s, 0.66, p.s, 1, p.s);
    }
    for (let i = 0; i < n - 1; i++) {
      // Leave a gap where this kerb would run across another road's deck.
      if (skip) {
        const p = samples[i];
        const q = samples[i + 1];
        const e = half + width / 2;
        if (skip(p.x - p.tz * side * e, p.z + p.tx * side * e) || skip(q.x - q.tz * side * e, q.z + q.tx * side * e)) continue;
      }
      for (let k = 0; k < 3; k++) {
        const a = base + i * 4 + k;
        const b = a + 1;
        const c = a + 4;
        const d = c + 1;
        if (side === 1) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
