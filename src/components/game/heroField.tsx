import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Color, DoubleSide, MeshBasicMaterial, type Group, type Mesh } from "three";
import { engine } from "@/game/engine";
import { CELL } from "@/game/config";
import { useGameStore } from "@/game/store";
import { audio } from "@/game/audio";
import { HeroModel } from "./hero";
import { useShader } from "./shader";

const PI = Math.PI;
const HERO_SIZE = 1.34;

function syncHeroCarry() {
  useGameStore.setState({ carryingHero: engine.carryingHero, buildType: engine.buildType });
  useGameStore.getState().syncHud();
}

const reachVert = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const reachFrag = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float radius;
uniform float hot;
varying vec2 vP;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float d = r * radius;
  float rim = smoothstep(0.11, 0.0, abs(d - radius + 0.1));
  float wash = smoothstep(0.35, 1.0, r) * (0.07 + hot * 0.05);
  float a0 = atan(vP.y, vP.x);
  float dash = 0.55 + 0.45 * step(0.4, fract(a0 * radius * 0.8 - time * 0.3));
  float a = rim * dash * (0.62 + hot * 0.3) + wash;
  gl_FragColor = vec4(color * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** How far the warden can reach; brighter while it has something to shoot. */
function AgroRing({ radius, color }: { radius: number; color: string }) {
  const outer = Math.max(1.2, radius);
  const mat = useShader(
    () => ({
      uniforms: { color: { value: new Color(color) }, time: { value: 0 }, radius: { value: outer }, hot: { value: 0 } },
      vertexShader: reachVert,
      fragmentShader: reachFrag,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      premultipliedAlpha: true,
    }),
    [color],
  );
  useFrame(() => {
    mat.uniforms.time.value = engine.visualTime;
    mat.uniforms.radius.value = outer;
    mat.uniforms.hot.value = engine.hero.aiming ? 1 : 0;
  });
  return (
    <mesh rotation={[-PI / 2, 0, 0]} position={[0, 0.085, 0]} scale={outer} material={mat} renderOrder={3}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

function useFlat(color: string, opacity: number, gain = 1.4) {
  return useMemo(() => {
    const m = new MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, toneMapped: false, blending: AdditiveBlending, side: DoubleSide });
    m.color.set(color).multiplyScalar(gain);
    return m;
  }, [color, opacity, gain]);
}

/** While the warden is being carried, the whole field takes the drop. */
export function HeroDropPlane() {
  const carrying = useGameStore((s) => s.carryingHero);
  if (!carrying) return null;
  const map = engine.map;
  return (
    <mesh
      rotation={[-PI / 2, 0, 0]}
      position={[0, 0.02, 0]}
      onPointerMove={(e) => {
        e.stopPropagation();
        engine.setHeroGhost(e.point.x, e.point.z);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (engine.dropHero(e.point.x, e.point.z)) audio.place();
        syncHeroCarry();
      }}
    >
      <planeGeometry args={[map.cols * CELL + 9, map.rows * CELL + 9]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

export function HeroLayer() {
  const hero = engine.hero;
  const stamp = useGameStore(
    (s) => `${s.hud.heroId}-${s.heroSave.loadouts[s.hud.heroId ?? "fighter"]?.weapon}-${s.heroSave.loadouts[s.hud.heroId ?? "fighter"]?.armor}`,
  );
  const carrying = useGameStore((s) => s.carryingHero);
  const color = hero.stats.color;
  const base = useFlat(color, 0.6);
  const hold = useFlat("#e7c27a", 0.85);
  const chainA = useFlat(color, 0.75, 1.8);
  const chainB = useFlat(color, 0.45, 1.8);
  const field = useFlat(color, 0.3);
  const ghostMat = useFlat(color, 0.7);

  const group = useRef<Group>(null);
  const fieldRef = useRef<Mesh>(null);
  const chain = useRef<Group>(null);
  const holdRing = useRef<Mesh>(null);
  const ghost = useRef<Group>(null);
  useFrame(() => {
    const g = group.current;
    if (g) {
      g.position.set(hero.x, hero.y, hero.z);
      g.rotation.y = hero.yaw;
      g.visible = !engine.carryingHero;
    }
    if (holdRing.current) holdRing.current.visible = engine.holdActive;
    const links = chain.current;
    if (links) {
      const live = hero.chain > 0 && engine.time <= hero.chainUntil;
      links.visible = live;
      if (live) {
        links.rotation.y = engine.visualTime * (1.6 + hero.chain);
        links.scale.setScalar(0.85 + hero.chain * 0.12);
      }
    }
    const ring = fieldRef.current;
    if (ring) {
      const live = hero.zoneUntil > engine.time && hero.zoneRange > 0;
      ring.visible = live;
      if (live) {
        ring.scale.setScalar(Math.max(1.1, hero.zoneRange * 0.55));
        ring.rotation.z = engine.visualTime * 0.8;
        field.opacity = 0.24 + Math.sin(engine.visualTime * 6) * 0.08;
      }
    }
    const gh = ghost.current;
    const spot = engine.heroGhost;
    if (gh && spot) {
      gh.position.set(spot.x, 0.14, spot.z);
      gh.visible = engine.carryingHero;
      ghostMat.color.set(engine.canPlaceHero(spot.x, spot.z) ? hero.stats.color : "#c45a4a").multiplyScalar(1.4);
    }
  });

  return (
    <>
      <group ref={group} position={[hero.x, hero.y, hero.z]}>
        <HeroModel key={stamp} id={hero.id} weapon={hero.loadout.weapon} armor={hero.loadout.armor} scale={HERO_SIZE} animate="combat" />
        {/* A generous invisible handle for picking the warden up. */}
        <mesh
          position={[0, 0.9, 0]}
          onPointerDown={(e) => {
            e.stopPropagation();
            engine.pickUpHero();
            audio.ui();
            syncHeroCarry();
          }}
        >
          <capsuleGeometry args={[0.48, 1.15, 4, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        <mesh rotation={[-PI / 2, 0, 0]} position={[0, 0.09, 0]} material={base}>
          <ringGeometry args={[0.34, 0.42, 6]} />
        </mesh>
        <mesh ref={holdRing} rotation={[-PI / 2, 0, 0]} position={[0, 0.095, 0]} material={hold} visible={false}>
          <ringGeometry args={[0.48, 0.55, 32]} />
        </mesh>
        <AgroRing radius={hero.stats.range} color={hero.stats.color} />
        <group ref={chain} position={[0, 1.05, 0]} visible={false}>
          <mesh rotation={[1.15, 0, 0]} material={chainA}>
            <torusGeometry args={[0.5, 0.014, 6, 36]} />
          </mesh>
          <mesh rotation={[1.35, 0.7, 0.25]} material={chainB}>
            <torusGeometry args={[0.36, 0.01, 6, 28]} />
          </mesh>
        </group>
        <mesh ref={fieldRef} rotation={[-PI / 2, 0, 0]} position={[0, 0.08, 0]} material={field} visible={false}>
          <ringGeometry args={[0.72, 1.05, 9]} />
        </mesh>
      </group>
      {carrying ? (
        <group ref={ghost} position={[hero.x, 0.14, hero.z]}>
          <HeroModel key={`${stamp}-ghost`} id={hero.id} weapon={hero.loadout.weapon} armor={hero.loadout.armor} scale={HERO_SIZE * 0.92} animate="idle" ghost />
          <mesh rotation={[-PI / 2, 0, 0]} position={[0, 0.03, 0]} material={ghostMat}>
            <ringGeometry args={[0.32, 0.46, 28]} />
          </mesh>
          <AgroRing radius={hero.stats.range} color={hero.stats.color} />
        </group>
      ) : null}
    </>
  );
}
