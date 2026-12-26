/**
 * Modelling kit. Every tower, enemy and prop is assembled from primitives that
 * are transformed, vertex-coloured and merged into a handful of geometries, so
 * a detailed model costs two or three draw calls instead of dozens.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  LatheGeometry,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type V3 = [number, number, number];

export type PartOpts = {
  /** Position. */
  p?: V3;
  /** Euler rotation, XYZ order. */
  r?: V3;
  /** Scale, uniform or per axis. */
  s?: V3 | number;
  /** Vertex colour. */
  c?: string;
  /** Second colour: blends from `c` at the bottom of the part to this at the top. */
  c2?: string;
};

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _ca = new Color();
const _cb = new Color();

/** Bake a transform and a colour into a primitive, ready for merging. */
export function part(src: BufferGeometry, o: PartOpts = {}): BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (src.index) src.dispose();
  const pos = g.attributes.position;
  const n = pos.count;
  const col = new Float32Array(n * 3);
  _ca.set(o.c ?? "#ffffff");
  if (o.c2) {
    _cb.set(o.c2);
    g.computeBoundingBox();
    const lo = g.boundingBox!.min.y;
    const span = Math.max(1e-5, g.boundingBox!.max.y - lo);
    for (let i = 0; i < n; i++) {
      const k = (pos.getY(i) - lo) / span;
      col[i * 3] = _ca.r + (_cb.r - _ca.r) * k;
      col[i * 3 + 1] = _ca.g + (_cb.g - _ca.g) * k;
      col[i * 3 + 2] = _ca.b + (_cb.b - _ca.b) * k;
    }
  } else {
    for (let i = 0; i < n; i++) {
      col[i * 3] = _ca.r;
      col[i * 3 + 1] = _ca.g;
      col[i * 3 + 2] = _ca.b;
    }
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  const sc = o.s ?? 1;
  if (typeof sc === "number") _s.setScalar(sc);
  else _s.set(sc[0], sc[1], sc[2]);
  const r = o.r ?? [0, 0, 0];
  _q.setFromEuler(_e.set(r[0], r[1], r[2]));
  const p = o.p ?? [0, 0, 0];
  _m.compose(_p.set(p[0], p[1], p[2]), _q, _s);
  g.applyMatrix4(_m);
  return g;
}

/** Merge baked parts into one geometry. Empty input yields an empty geometry. */
export function merge(parts: (BufferGeometry | null | undefined | false)[]): BufferGeometry {
  const list = parts.filter(Boolean) as BufferGeometry[];
  if (!list.length) return new BufferGeometry();
  for (const g of list) {
    // Primitives disagree on optional attributes; keep the common set.
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv" && name !== "color") g.deleteAttribute(name);
    }
    if (!g.attributes.uv) {
      g.setAttribute("uv", new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (!g.attributes.normal) g.computeVertexNormals();
  }
  const out = mergeGeometries(list, false) ?? new BufferGeometry();
  for (const g of list) g.dispose();
  out.computeBoundingSphere();
  return out;
}

/** Re-apply a transform or colour to an already baked piece (e.g. to mirror it). */
export function place(g: BufferGeometry, o: PartOpts): BufferGeometry {
  const out = g.clone();
  const sc = o.s ?? 1;
  if (typeof sc === "number") _s.setScalar(sc);
  else _s.set(sc[0], sc[1], sc[2]);
  const r = o.r ?? [0, 0, 0];
  _q.setFromEuler(_e.set(r[0], r[1], r[2]));
  const p = o.p ?? [0, 0, 0];
  _m.compose(_p.set(p[0], p[1], p[2]), _q, _s);
  out.applyMatrix4(_m);
  if (_s.x * _s.y * _s.z < 0) flipWinding(out);
  return out;
}

function flipWinding(g: BufferGeometry) {
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name];
    const sz = a.itemSize;
    const arr = a.array as Float32Array;
    for (let i = 0; i < a.count; i += 3) {
      for (let k = 0; k < sz; k++) {
        const t = arr[(i + 1) * sz + k];
        arr[(i + 1) * sz + k] = arr[(i + 2) * sz + k];
        arr[(i + 2) * sz + k] = t;
      }
    }
  }
}

/* ------------------------------------------------------------ primitives */

export const box = (w: number, h: number, d: number, o?: PartOpts) => part(new BoxGeometry(w, h, d), o);
export const cyl = (rt: number, rb: number, h: number, seg = 10, o?: PartOpts) =>
  part(new CylinderGeometry(rt, rb, h, seg), o);
export const tube = (rt: number, rb: number, h: number, seg = 10, o?: PartOpts) =>
  part(new CylinderGeometry(rt, rb, h, seg, 1, true), o);
export const sph = (r: number, o?: PartOpts, ws = 12, hs = 9) => part(new SphereGeometry(r, ws, hs), o);
export const dome = (r: number, o?: PartOpts, ws = 12, hs = 6, arc = Math.PI / 2) =>
  part(new SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, arc), o);
export const cone = (r: number, h: number, seg = 8, o?: PartOpts) => part(new ConeGeometry(r, h, seg), o);
export const tor = (R: number, r: number, o?: PartOpts, rs = 6, ts = 20, arc = Math.PI * 2) =>
  part(new TorusGeometry(R, r, rs, ts, arc), o);
export const ico = (r: number, detail = 0, o?: PartOpts) => part(new IcosahedronGeometry(r, detail), o);
export const oct = (r: number, o?: PartOpts) => part(new OctahedronGeometry(r, 0), o);
export const cap = (r: number, len: number, o?: PartOpts, seg = 8) => part(new CapsuleGeometry(r, len, 3, seg), o);
/** Surface of revolution from a [radius, height] profile. */
export const lathe = (profile: [number, number][], seg = 12, o?: PartOpts) =>
  part(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), seg), o);

const _up = new Vector3(0, 1, 0);
const _dir = new Vector3();
const _qs = new Quaternion();
const _es = new Euler();
/** A tapered limb from point `a` to point `b`. */
export function strut(a: V3, b: V3, ra: number, rb: number, seg = 6, c?: string, c2?: string) {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dir.length() || 1e-4;
  _qs.setFromUnitVectors(_up, _dir.multiplyScalar(1 / len));
  _es.setFromQuaternion(_qs, "XYZ");
  return part(new CylinderGeometry(rb, ra, len, seg), {
    p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    r: [_es.x, _es.y, _es.z],
    c,
    c2,
  });
}

/** Deterministic random stream, so every model and scatter is stable between loads. */
export function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Smooth 2D value noise in [0, 1]. */
export function noise2(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function hash2(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function fbm2(x: number, y: number, octaves = 4) {
  let a = 0.5;
  let f = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * f, y * f) * a;
    norm += a;
    a *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Shortest-arc angle interpolation. */
export function lerpAngle(a: number, b: number, t: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/* -------------------------------------------------------------- materials */

/**
 * Shared surface materials. Colour comes from the vertices, so one material
 * serves every model of its kind. Glow materials skip tone mapping and are
 * pushed past white so bloom picks them up.
 */
export const MAT = {
  metal: new MeshStandardMaterial({ vertexColors: true, metalness: 0.62, roughness: 0.4 }),
  armor: new MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.48 }),
  flesh: new MeshStandardMaterial({ vertexColors: true, metalness: 0.04, roughness: 0.62 }),
  stone: new MeshStandardMaterial({ vertexColors: true, metalness: 0.08, roughness: 0.88 }),
  glow: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  glowSoft: new MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    transparent: true,
    opacity: 0.5,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  }),
  ghost: new MeshBasicMaterial({
    color: "#9fd8ff",
    transparent: true,
    opacity: 0.2,
    blending: AdditiveBlending,
    depthWrite: false,
  }),
  ghostGlow: new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.7,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }),
};
MAT.glow.color.setScalar(1.7);
MAT.glowSoft.color.setScalar(1.4);

/** Brighten a colour past display white for bloom. */
export function hdr(hex: string, k: number, out = new Color()) {
  return out.set(hex).multiplyScalar(k);
}
