import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  FogExp2,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
  type DirectionalLight,
  type InstancedMesh,
  type Texture,
} from "three";
import { engine } from "@/game/engine";
import { PLANET_THEME } from "@/game/config";
import { cellToWorld, unionCells } from "@/game/maps";
import { useGameStore } from "@/game/store";
import type { MapId } from "@/game/types";
import { FACTION_LOOK, TEXTURES, stageLook, type StageLook } from "../theme";
import { hdr, rng } from "../kit";
import { useShader } from "../shader";
import { PlanetGlobe } from "../Planet";
import { SkyDome, StarField } from "../Sky";
import { Decor } from "./Decor";
import { KeepLive } from "./Keep";
import { SpawnGate } from "./Structures";
import { FIELD_HX, FIELD_HZ, ROAD_HALF, buildKerbs, buildRoad, buildTerrain, samplePath, type PathSample } from "./terrain";

const SIBLINGS: Record<MapId, [MapId, MapId]> = {
  mycelion: ["aegis", "forge"],
  forge: ["mycelion", "aegis"],
  aegis: ["forge", "mycelion"],
};

export function World({ mapId, quality }: { mapId: MapId; quality: "high" | "low" }) {
  // The field is rolled again on every drop, and gates open as the run goes on.
  const layoutGen = useGameStore(() => engine.layoutGen);
  const openGates = useGameStore(() => engine.activePathCount());
  const stage = useGameStore(() => engine.stage);
  const look = stageLook(mapId, stage);
  const rich = quality === "high";
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const sun = useRef<DirectionalLight>(null);
  const hostile = FACTION_LOOK[engine.map.faction].mark;

  const fog = useMemo(() => new FogExp2(look.haze, look.fog), [look]);
  useEffect(() => {
    scene.fog = fog;
    return () => {
      scene.fog = null;
    };
  }, [scene, fog]);
  // The camera stands well back to take in the field; the air is thinned to match.
  useFrame(() => {
    fog.density = look.fog * Math.min(1, 30 / Math.max(1, camera.position.length()));
  });

  useLayoutEffect(() => {
    const l = sun.current;
    if (!l) return;
    l.target.position.set(0, 0, 0);
    l.target.updateMatrixWorld();
  }, []);

  const roads = useMemo(() => {
    void layoutGen;
    return engine.paths.map((pts) => samplePath(pts));
  }, [layoutGen]);
  const gates = useMemo(() => {
    void layoutGen;
    return engine.paths.map((pts) => {
      const a = pts[0];
      const b = pts[1] ?? a;
      return { x: a.x, z: a.z, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
    });
  }, [layoutGen]);
  const cells = useMemo(() => {
    void layoutGen;
    const map = engine.map;
    const taken = new Set<string>();
    for (const c of unionCells(...engine.cellPaths)) taken.add(`${c.c},${c.r}`);
    for (const c of engine.padCells) taken.add(`${c.c},${c.r}`);
    const out: { x: number; z: number }[] = [];
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        if (!taken.has(`${c},${r}`)) out.push(cellToWorld(c, r, map.cols, map.rows));
      }
    }
    return out;
  }, [layoutGen]);
  // Scenery keeps clear of the keep and of every gate mouth.
  const open = useMemo(
    () => cells.filter((c) => Math.hypot(c.x, c.z) > 4.2 && gates.every((g) => Math.hypot(c.x - g.x, c.z - g.z) > 2.6)),
    [cells, gates],
  );
  const keepOut = useMemo(() => gates.map((g) => ({ x: g.x, z: g.z, r: 4.2 })), [gates]);
  const sib = SIBLINGS[mapId];
  const sunPos: [number, number, number] = [look.sun[0] * 46, look.sun[1] * 46, look.sun[2] * 46];

  return (
    <>
      <color attach="background" args={[look.haze]} />
      <hemisphereLight args={[look.hemiSky, look.hemiGround, look.hemiPower]} />
      <directionalLight
        ref={sun}
        position={sunPos}
        intensity={look.sunPower}
        color={look.sunColor}
        castShadow={rich}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={6}
        shadow-camera-far={104}
        shadow-camera-left={-29}
        shadow-camera-right={29}
        shadow-camera-top={27}
        shadow-camera-bottom={-27}
        shadow-bias={-0.0004}
        shadow-normalBias={0.035}
      />
      <directionalLight position={[-14, 7, -16]} intensity={0.75} color={look.rim} />
      <Suspense fallback={null}>
        <SkyDome id={mapId} haze={look.haze} top={look.skyTop} hazeAmt={1} sun={look.sun} sunColor={look.sunColor} bright={1.5} lift={0.3} />
        {/* A sibling world rising over the ridgeline, and a far one above it. */}
        <group position={[-92, 74, -276]}>
          <PlanetGlobe id={sib[0]} radius={54} spin={0.006} sun={look.sun} detail={0} />
        </group>
        <group position={[150, 98, -200]}>
          <PlanetGlobe id={sib[1]} radius={15} spin={0.01} sun={look.sun} detail={0} tilt={-0.4} />
        </group>
        {/* A small moon hanging over the far edge of the field. */}
        <group position={[-20, 9, -25]}>
          <PlanetGlobe id={sib[1]} radius={3.1} spin={0.02} sun={look.sun} detail={0} />
        </group>
      </Suspense>
      <StarField count={rich ? 900 : 400} seed={5} minY={0.06} />
      <Suspense fallback={<FlatGround color={look.hemiGround} />}>
        <Terrain id={mapId} look={look} rich={rich} />
      </Suspense>
      <Liquid id={mapId} look={look} />
      {roads.map((samples, i) => (
        <Road key={`${layoutGen}-${i}`} id={mapId} look={look} samples={samples} others={roads} index={i} open={i < openGates} />
      ))}
      <ArenaTrim color={look.accent} />
      {rich ? <HexGrid key={`${layoutGen}-${cells.length}`} color={look.accent} cells={cells} /> : null}
      <KeepLive />
      {gates.slice(0, openGates).map((g, i) => (
        <group key={`${layoutGen}-${i}`} position={[g.x, 0, g.z]} scale={0.92}>
          <SpawnGate color={hostile} yaw={g.yaw} />
        </group>
      ))}
      <Decor id={mapId} look={look} keepOut={keepOut} field={open} rich={rich} />
      <Weather id={mapId} look={look} count={Math.round((rich ? 700 : 300) * look.mist)} />
      <pointLight position={[0, 3.4, -12]} intensity={14} distance={30} color={PLANET_THEME[mapId].padEmi} />
    </>
  );
}

function FlatGround({ color }: { color: string }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[400, 400]} />
      <meshStandardMaterial color={color} roughness={1} />
    </mesh>
  );
}

/* --------------------------------------------------------------- terrain */

function Terrain({ id, look, rich }: { id: MapId; look: StageLook; rich: boolean }) {
  const tex = useTexture(TEXTURES.ground(id)) as Texture;
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    tex.colorSpace = SRGBColorSpace;
    tex.wrapS = tex.wrapT = RepeatWrapping;
    tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
  }, [tex, gl]);
  const geo = useMemo(() => buildTerrain(id, look, rich ? 190 : 110), [id, look, rich]);
  useEffect(() => () => geo.dispose(), [geo]);

  const mat = useMemo(() => {
    const m = new MeshStandardMaterial({
      map: tex,
      vertexColors: true,
      roughness: id === "forge" ? 0.58 : 0.9,
      metalness: id === "forge" ? 0.5 : 0.05,
      bumpMap: rich ? tex : null,
      bumpScale: id === "forge" ? 5 : 7,
    });
    const uniforms = {
      uVein: { value: hdr(look.vein, look.veinPower) },
      uTime: { value: 0 },
    };
    m.userData.uniforms = uniforms;
    // Bright, saturated seams in the ground art are made to glow and breathe.
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uVein;\nuniform float uTime;\nfloat gVein = 0.0;")
        .replace(
          "#include <map_fragment>",
          /* glsl */ `
          #ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D(map, vMapUv);
            gVein = smoothstep(0.24, 0.62, dot(sampledDiffuseColor.rgb, vec3(-1.5, 0.7, 1.0)));
            diffuseColor *= sampledDiffuseColor;
          #endif
          `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          /* glsl */ `
          #include <emissivemap_fragment>
          totalEmissiveRadiance += uVein * gVein * (0.7 + 0.3 * sin(uTime * 1.1 + vMapUv.x * 5.0 + vMapUv.y * 3.0));
          `,
        );
    };
    return m;
  }, [tex, id, rich, look]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame((state) => {
    mat.userData.uniforms.uTime.value = state.clock.elapsedTime;
  });
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

/* ---------------------------------------------------------------- liquid */

const liquidVert = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const liquidFrag = /* glsl */ `
uniform vec3 color;
uniform vec3 deep;
uniform vec3 fogColor;
uniform float fogDensity;
uniform float time;
uniform float crust;
varying vec3 vW;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * n(p);
    p = p * 2.03 + 11.7;
    a *= 0.5;
  }
  return s;
}
void main() {
  vec2 p = vW.xz;
  float flow = fbm(p * 0.22 + vec2(time * 0.025, time * 0.018));
  float cells = fbm(p * 0.7 + flow * 2.4 - vec2(time * 0.04, 0.0));
  // Thin bright filaments where the noise crosses its midline.
  float veins = pow(1.0 - abs(2.0 * cells - 1.0), 7.0);
  float swell = smoothstep(0.35, 0.75, flow);
  // Water stays dark and carries thin light; slag is a dark crust over heat.
  vec3 water = deep + color * (0.05 * swell + veins * 0.4 + pow(veins, 3.0) * 0.55);
  vec3 slag = deep * (1.0 - swell) + color * (pow(swell, 2.2) * 0.85 + veins * 2.1);
  vec3 col = mix(water, slag, crust);
  float dist = length(vW - cameraPosition);
  float fog = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
  col = mix(col, fogColor, fog);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Whatever pools in the low ground: lit water, slag, or rift light. */
function Liquid({ id, look }: { id: MapId; look: StageLook }) {
  const mat = useShader(
    () => ({
      uniforms: {
        color: { value: hdr(look.liquid, id === "forge" ? 1.5 : 1.15) },
        deep: { value: new Color(look.liquidDeep) },
        fogColor: { value: new Color(look.haze) },
        fogDensity: { value: look.fog },
        time: { value: 0 },
        crust: { value: id === "forge" ? 1 : 0 },
      },
      vertexShader: liquidVert,
      fragmentShader: liquidFrag,
    }),
    [id, look],
  );
  useFrame((state) => {
    mat.uniforms.time.value = state.clock.elapsedTime;
  });
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, look.liquidLevel, 0]} material={mat} renderOrder={1}>
      <planeGeometry args={[440, 440]} />
    </mesh>
  );
}

/* ------------------------------------------------------------------ road */

/**
 * One lane: a lit deck with kerbs, with energy running towards the keep. A lane
 * whose gate has not opened yet lies dark.
 */
function Road({
  id,
  look,
  samples,
  others,
  index,
  open,
}: {
  id: MapId;
  look: StageLook;
  samples: PathSample[];
  others: PathSample[][];
  index: number;
  open: boolean;
}) {
  const geo = useMemo(() => {
    const near = (ROAD_HALF + 0.04) ** 2;
    // Kerbs stop at junctions so no lane is walled off by another.
    const crossed = (x: number, z: number) =>
      others.some((o, j) => j !== index && o.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < near));
    // Each deck sits a hair above the last, so crossings do not shimmer.
    return { deck: buildRoad(samples, ROAD_HALF, 0.03 + index * 0.0015), kerb: buildKerbs(samples, crossed) };
  }, [samples, others, index]);
  useEffect(
    () => () => {
      geo.deck.dispose();
      geo.kerb.dispose();
    },
    [geo],
  );
  const mats = useMemo(() => {
    const uniforms = {
      uGlow: { value: hdr(look.accent, 1) },
      uTime: { value: 0 },
      uHot: { value: 0 },
      uOpen: { value: open ? 1 : 0 },
      // x: chevrons, y: slab seams, z: drifting spores
      uStyle: { value: id === "forge" ? new Vector3(1, 1, 0) : id === "aegis" ? new Vector3(0.35, 1, 0.3) : new Vector3(0.15, 0, 1) },
    };
    const deck = new MeshStandardMaterial({
      color: look.road,
      roughness: id === "forge" ? 0.42 : 0.7,
      metalness: id === "forge" ? 0.75 : 0.25,
    });
    deck.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vRoad;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoad = uv;");
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          /* glsl */ `
          #include <common>
          varying vec2 vRoad;
          uniform vec3 uGlow;
          uniform vec3 uStyle;
          uniform float uTime;
          uniform float uHot;
          uniform float uOpen;
          float rh(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
          `,
        )
        .replace(
          "#include <color_fragment>",
          /* glsl */ `
          #include <color_fragment>
          float rx = abs(vRoad.x - 0.5) * 2.0;
          float seam = smoothstep(0.035, 0.0, abs(fract(vRoad.y * 0.62) - 0.5) - 0.465) * uStyle.y;
          float lane = smoothstep(0.03, 0.0, abs(rx - 0.34)) * 0.35 * uStyle.y;
          diffuseColor.rgb *= 1.0 - seam * 0.55;
          diffuseColor.rgb *= 0.82 + 0.3 * rh(floor(vec2(vRoad.x * 3.0, vRoad.y * 0.62)));
          diffuseColor.rgb += lane * 0.03;
          `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          /* glsl */ `
          #include <emissivemap_fragment>
          float edge = smoothstep(0.045, 0.0, abs(rx - 0.9));
          float halo = smoothstep(0.55, 1.0, rx) * 0.16;
          float pulse = pow(max(0.0, sin(vRoad.y * 0.3 - uTime * (1.2 + uHot * 1.6))), 10.0);
          float c = fract(vRoad.y * 0.26 + rx * 0.21 - uTime * (0.19 + uHot * 0.28));
          float chev = smoothstep(0.0, 0.05, c) * (1.0 - smoothstep(0.075, 0.12, c)) * (1.0 - smoothstep(0.54, 0.68, rx)) * (0.65 + 0.35 * uStyle.x);
          vec2 cell = vec2(floor(vRoad.x * 7.0), floor(vRoad.y * 2.4 - uTime * 0.5));
          float sp = step(0.9, rh(cell)) * smoothstep(0.5, 0.0, length(fract(vec2(vRoad.x * 7.0, vRoad.y * 2.4 - uTime * 0.5)) - 0.5) * 2.0);
          float e = edge * (0.75 + pulse * 1.6) + halo * (0.6 + pulse) + chev * (0.84 + pulse * 1.2 + uHot * 0.35) + sp * uStyle.z * 0.7;
          float shut = edge * 0.12 + halo * 0.06;
          totalEmissiveRadiance += uGlow * mix(shut, e * (1.05 + uHot * 0.45) + 0.045, uOpen);
          `,
        );
    };
    const kerb = new MeshStandardMaterial({ color: look.kerb, roughness: 0.5, metalness: 0.6 });
    return { deck, kerb, uniforms };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, look]);
  useEffect(
    () => () => {
      mats.deck.dispose();
      mats.kerb.dispose();
    },
    [mats],
  );
  useFrame((state, dt) => {
    mats.uniforms.uTime.value = state.clock.elapsedTime;
    mats.uniforms.uOpen.value += ((open ? 1 : 0) - mats.uniforms.uOpen.value) * (1 - Math.exp(-dt * 2));
    const hot = engine.phase === "combat" && open ? 1 : 0;
    mats.uniforms.uHot.value += (hot - mats.uniforms.uHot.value) * (1 - Math.exp(-dt * 3));
  });
  return (
    <>
      <mesh geometry={geo.deck} material={mats.deck} receiveShadow />
      <mesh geometry={geo.kerb} material={mats.kerb} castShadow receiveShadow />
    </>
  );
}

/* ------------------------------------------------------------- arena trim */

/** Lit boundary strip around the buildable floor. */
function ArenaTrim({ color }: { color: string }) {
  const geo = useMemo(() => {
    const hx = FIELD_HX + 0.55;
    const hz = FIELD_HZ + 0.55;
    const r = 2.2;
    const pts: { x: number; z: number }[] = [];
    const corner = (cx: number, cz: number, a0: number) => {
      for (let k = 0; k <= 10; k++) {
        const a = a0 + (k / 10) * (Math.PI / 2);
        pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
      }
    };
    corner(hx - r, hz - r, 0);
    corner(-hx + r, hz - r, Math.PI / 2);
    corner(-hx + r, -hz + r, Math.PI);
    corner(hx - r, -hz + r, Math.PI * 1.5);
    pts.push(pts[0]);
    const samples: PathSample[] = [];
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      if (i > 0) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      samples.push({ x: pts[i].x, z: pts[i].z, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l, s });
    }
    return { line: buildRoad(samples, 0.035, 0.022), base: buildRoad(samples, 0.16, 0.014) };
  }, []);
  const mat = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useFrame((state) => {
    const combat = engine.phase === "combat" ? 1 : 0;
    hdr(color, 0.9 + combat * 0.5 + Math.sin(state.clock.elapsedTime * 1.6) * 0.15, mat.color);
  });
  return (
    <>
      <mesh geometry={geo.base} receiveShadow>
        <meshStandardMaterial color="#10141a" roughness={0.5} metalness={0.7} />
      </mesh>
      <mesh geometry={geo.line} material={mat} />
    </>
  );
}

/** Faint tactical grid on the cells that are neither road nor pad. */
function HexGrid({ color, cells }: { color: string; cells: { x: number; z: number }[] }) {
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const d = new Object3D();
    cells.forEach((p, i) => {
      d.position.set(p.x, 0.016, p.z);
      d.rotation.set(-Math.PI / 2, 0, Math.PI / 6);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [cells]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, cells.length]}>
      <ringGeometry args={[0.76, 0.8, 6]} />
      <meshBasicMaterial color={color} transparent opacity={0.085} depthWrite={false} blending={AdditiveBlending} />
    </instancedMesh>
  );
}

/* --------------------------------------------------------------- weather */

const weatherVert = /* glsl */ `
attribute vec3 aSeed;
uniform float time;
uniform float scale;
uniform vec3 box;
uniform vec3 drift;
uniform float size;
varying float vA;
void main() {
  vec3 p = position + drift * time * (0.45 + aSeed.x);
  p.x += sin(time * (0.25 + aSeed.y * 0.5) + aSeed.z * 6.28) * 0.9;
  p.z += cos(time * (0.2 + aSeed.x * 0.4) + aSeed.y * 6.28) * 0.9;
  p = mod(p + box * 0.5, box) - box * 0.5;
  float up = (p.y + box.y * 0.5) / box.y;
  p.y += box.y * 0.5 + 0.15;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.55 + 0.45 * sin(time * (1.5 + aSeed.z * 4.0) + aSeed.x * 30.0);
  vA = tw * smoothstep(0.0, 0.08, up) * smoothstep(1.0, 0.7, up) * smoothstep(90.0, 30.0, -mv.z);
  gl_PointSize = size * (0.5 + aSeed.y) * scale / max(1.0, -mv.z);
}
`;

const weatherFrag = /* glsl */ `
uniform vec3 color;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  a = a * a * vA;
  gl_FragColor = vec4(color * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Spores, embers or rift motes hanging in the air. Animated on the GPU. */
function Weather({ id, look, count }: { id: MapId; look: StageLook; count: number }) {
  const geo = useMemo(() => {
    const r = rng(id.length * 31 + count);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (r() - 0.5) * 86;
      pos[i * 3 + 1] = (r() - 0.5) * 13;
      pos[i * 3 + 2] = (r() - 0.5) * 76;
      seed[i * 3] = r();
      seed[i * 3 + 1] = r();
      seed[i * 3 + 2] = r();
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new BufferAttribute(seed, 3));
    return g;
  }, [id, count]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useShader(
    () => ({
      uniforms: {
        time: { value: 0 },
        scale: { value: 1 },
        box: { value: new Vector3(86, 13, 76) },
        drift: { value: id === "forge" ? new Vector3(0.5, 1.5, 0.2) : id === "aegis" ? new Vector3(0.45, 0.1, 0.25) : new Vector3(0.12, 0.3, 0.06) },
        size: { value: id === "forge" ? 58 : 78 },
        color: {
          value: hdr(id === "forge" ? "#ff8a3a" : look.accent, id === "forge" ? 2.2 : 1.6).lerp(new Color(look.mistColor), 0.35),
        },
      },
      vertexShader: weatherVert,
      fragmentShader: weatherFrag,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      premultipliedAlpha: true,
    }),
    [id, look],
  );
  const speed = useRef(0);
  useFrame((state, dt) => {
    speed.current += dt;
    mat.uniforms.time.value = speed.current;
    mat.uniforms.scale.value = state.gl.getPixelRatio() * (state.size.height / 720);
  });
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={8} />;
}
