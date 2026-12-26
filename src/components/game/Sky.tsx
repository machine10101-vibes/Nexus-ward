import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  LinearFilter,
  MirroredRepeatWrapping,
  SRGBColorSpace,
  Vector3,
  type Mesh,
  type Points,
  type Texture,
} from "three";
import type { MapId } from "@/game/types";
import { TEXTURES } from "./theme";
import { rng } from "./kit";
import { useShader } from "./shader";

const MAP_IDS: MapId[] = ["mycelion", "forge", "aegis"];
const MAP_INDEX: Record<MapId, number> = { mycelion: 0, forge: 1, aegis: 2 };

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  gl_Position = p.xyww;
}
`;

/* The nebula paintings are flat 16:9 plates. Each is laid twice around the
 * horizon, mirrored, so it joins itself, then faded out towards the zenith and
 * into the haze so the ground can melt into it. */
const skyFrag = /* glsl */ `
uniform sampler2D mapA;
uniform sampler2D mapB;
uniform float mixAB;
uniform vec3 haze;
uniform vec3 top;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform float hazeAmt;
uniform float bright;
uniform float yaw;
uniform float lift;
varying vec3 vDir;
#define PI 3.14159265
void main() {
  vec3 d = normalize(vDir);
  float az = atan(d.x, -d.z) + yaw;
  float el = asin(clamp(d.y, -1.0, 1.0));
  // One plate spans the forward half of the horizon; its mirror covers the rear.
  vec2 uv = vec2(az / PI + 0.5, 0.5 + (el - lift) / 1.7);
  vec3 neb = texture2D(mapA, uv).rgb;
  if (mixAB > 0.001) neb = mix(neb, texture2D(mapB, uv).rgb, mixAB);
  float fade = smoothstep(0.0, 0.2, uv.y) * smoothstep(1.0, 0.72, uv.y);
  vec3 col = top + neb * fade * bright;
  // Sun: tight disc, wide bloom of scattered light.
  float sd = max(dot(d, sunDir), 0.0);
  col += sunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 60.0) * 0.5 + pow(sd, 6.0) * 0.12);
  // Horizon haze, and solid haze below it.
  float h = 1.0 - smoothstep(-0.02, 0.17, d.y);
  col = mix(col, haze * (1.0 + pow(sd, 4.0) * 0.8), h * h * hazeAmt);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function prepSky(tex: Texture) {
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = MirroredRepeatWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  // No mip chain: the wrap-around seam would otherwise show as a blurred line.
  tex.generateMipmaps = false;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
}

useTexture.preload(MAP_IDS.map(TEXTURES.sky));

const _c = new Color();

export function SkyDome({
  id,
  haze,
  top,
  hazeAmt = 0,
  sun = [0.6, 0.5, 0.4],
  sunColor = "#ffffff",
  bright = 1,
  yaw = 0,
  lift = 0.32,
}: {
  id: MapId;
  haze: string;
  top: string;
  hazeAmt?: number;
  sun?: [number, number, number];
  sunColor?: string;
  bright?: number;
  /** Turns the nebula around the horizon. */
  yaw?: number;
  /** Elevation of the plate's centre, radians. */
  lift?: number;
}) {
  const maps = useTexture(MAP_IDS.map(TEXTURES.sky)) as Texture[];
  useLayoutEffect(() => {
    maps.forEach(prepSky);
  }, [maps]);
  const shown = useRef<MapId>(id);
  const fade = useRef(1);
  const mat = useShader(
    () => ({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
      mapA: { value: maps[MAP_INDEX[id]] },
      mapB: { value: maps[MAP_INDEX[id]] },
      mixAB: { value: 0 },
      haze: { value: new Color(haze) },
      top: { value: new Color(top) },
      sunDir: { value: new Vector3(...sun).normalize() },
      sunColor: { value: new Color(sunColor) },
      hazeAmt: { value: hazeAmt },
      bright: { value: bright },
      yaw: { value: yaw },
      lift: { value: lift },
      },
    }),
    [maps],
  );
  const uniforms = mat.uniforms;
  useFrame((_, dt) => {
    const u = uniforms;
    if (shown.current !== id) {
      if (fade.current >= 1) {
        u.mapA.value = maps[MAP_INDEX[shown.current]];
        u.mapB.value = maps[MAP_INDEX[id]];
        fade.current = 0;
      }
      fade.current = Math.min(1, fade.current + dt * 1.5);
      u.mixAB.value = fade.current;
      if (fade.current >= 1) {
        shown.current = id;
        u.mapA.value = maps[MAP_INDEX[id]];
        u.mixAB.value = 0;
      }
    }
    const k = 1 - Math.exp(-dt * 3);
    u.haze.value.lerp(_c.set(haze), k);
    u.top.value.lerp(_c.set(top), k);
    u.sunColor.value.lerp(_c.set(sunColor), k);
    u.sunDir.value.set(sun[0], sun[1], sun[2]).normalize();
    u.hazeAmt.value = hazeAmt;
    u.bright.value += (bright - u.bright.value) * k;
    u.yaw.value += (yaw - u.yaw.value) * k;
    u.lift.value = lift;
  });
  return (
    <mesh frustumCulled={false} renderOrder={-10} material={mat}>
      <sphereGeometry args={[1, 48, 24]} />
    </mesh>
  );
}

const starVert = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;
uniform float time;
uniform float scale;
varying vec3 vColor;
varying float vTw;
void main() {
  vColor = aColor;
  vTw = 0.72 + 0.28 * sin(time * (0.6 + aPhase * 1.7) + aPhase * 40.0);
  vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  gl_Position = p.xyww;
  gl_PointSize = aSize * scale;
}
`;

const starFrag = /* glsl */ `
varying vec3 vColor;
varying float vTw;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q);
  float core = smoothstep(0.5, 0.0, d);
  float a = core * core * vTw;
  gl_FragColor = vec4(vColor * a * 1.6, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Crisp, twinkling stars in front of the painted sky. Glued to the camera. */
export function StarField({ count = 1400, seed = 7, minY = -1 }: { count?: number; seed?: number; minY?: number }) {
  const ref = useRef<Points>(null);
  const mat = useShader(() => ({
    uniforms: { time: { value: 0 }, scale: { value: 1 } },
    vertexShader: starVert,
    fragmentShader: starFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
  }));
  const uniforms = mat.uniforms;
  const geo = useMemo(() => {
    const r = rng(seed);
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const col = new Float32Array(count * 3);
    const tints = [new Color("#ffffff"), new Color("#bcd8ff"), new Color("#ffe2c4"), new Color("#c8fff0")];
    for (let i = 0; i < count; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let tries = 0; tries < 8; tries++) {
        const u = r() * 2 - 1;
        const a = r() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        x = Math.cos(a) * s;
        y = u;
        z = Math.sin(a) * s;
        if (y >= minY) break;
      }
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      const big = r();
      size[i] = big > 0.988 ? 3.4 + r() * 1.6 : big > 0.92 ? 2.0 + r() * 1.0 : 1.0 + r() * 0.9;
      phase[i] = r();
      const t = tints[Math.floor(r() * tints.length)];
      const b = 0.45 + r() * 0.55;
      col[i * 3] = t.r * b;
      col[i * 3 + 1] = t.g * b;
      col[i * 3 + 2] = t.b * b;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new BufferAttribute(size, 1));
    geo.setAttribute("aPhase", new BufferAttribute(phase, 1));
    geo.setAttribute("aColor", new BufferAttribute(col, 3));
    return geo;
  }, [count, seed, minY]);
  useFrame((state) => {
    uniforms.time.value = state.clock.elapsedTime;
    uniforms.scale.value = state.gl.getPixelRatio();
  });
  return (
    <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={-9} />
  );
}

const moonVert = /* glsl */ `
          varying vec3 vN; varying vec3 vO;
          void main() { vO = position; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `;

const moonFrag = /* glsl */ `
          uniform vec3 sunDir; uniform vec3 tint; varying vec3 vN; varying vec3 vO;
          float h(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
          float n(vec3 p) { vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
          void main() {
            vec3 p = normalize(vO);
            float t = n(p * 3.0) * 0.5 + n(p * 7.0) * 0.3 + n(p * 17.0) * 0.2;
            float crater = smoothstep(0.62, 0.7, n(p * 5.0 + 9.0));
            vec3 alb = tint * (0.55 + t * 0.7) * (1.0 - crater * 0.35);
            float l = max(dot(normalize(vN), sunDir), 0.0);
            gl_FragColor = vec4(alb * (0.03 + l * 1.4), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `;

/** A plain shaded moon. Cheap enough to scatter a few. */
export function Moon({
  position,
  radius,
  color,
  sun = [0.8, 0.32, 0.5],
  orbit,
}: {
  position: [number, number, number];
  radius: number;
  color: string;
  sun?: [number, number, number];
  /** Optional slow orbit about the origin: [radians per second, phase]. */
  orbit?: [number, number];
}) {
  const ref = useRef<Mesh>(null);
  const mat = useShader(() => ({
    uniforms: {
      sunDir: { value: new Vector3(...sun).normalize() },
      tint: { value: new Color(color) },
    },
    vertexShader: moonVert,
    fragmentShader: moonFrag,
  }));
  const uniforms = mat.uniforms;
  const r0 = Math.hypot(position[0], position[2]);
  const a0 = Math.atan2(position[2], position[0]);
  useFrame((state, dt) => {
    uniforms.tint.value.lerp(_c.set(color), 1 - Math.exp(-dt * 3));
    uniforms.sunDir.value.set(sun[0], sun[1], sun[2]).normalize();
    if (!ref.current) return;
    ref.current.rotation.y += dt * 0.05;
    if (orbit) {
      const a = a0 + orbit[1] + state.clock.elapsedTime * orbit[0];
      ref.current.position.set(Math.cos(a) * r0, position[1], Math.sin(a) * r0);
    }
  });
  return (
    <mesh ref={ref} position={position} material={mat}>
      <icosahedronGeometry args={[radius, 5]} />
    </mesh>
  );
}
