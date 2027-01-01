import { Suspense, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { ContactShadows } from "@react-three/drei";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Object3D,
  type Group,
  type InstancedMesh,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type PerspectiveCamera,
} from "three";
import { useGameStore } from "@/game/store";
import type { MapId } from "@/game/types";
import { PlanetGlobe, PlanetRing, PLANET_PALETTE } from "./Planet";
import { HEROES } from "@/game/heroes";
import { HeroModel } from "./hero";
import { Moon, SkyDome, StarField } from "./Sky";
import { LOOK } from "./theme";
import { box, cyl, merge, MAT, rng, tor } from "./kit";

const SUN: [number, number, number] = [0.82, 0.3, 0.48];
const R = 2.35;

/** What circles each world on the menu. */
const ORBIT: Record<MapId, { debris: number; belt: number; moons: [string, string]; yaw: number; sky: number }> = {
  mycelion: { debris: 0.0, belt: 0, moons: ["#b9d8cc", "#5f8f80"], yaw: 0.5, sky: 1.9 },
  forge: { debris: 0.5, belt: 1, moons: ["#c9a58c", "#6a4a3a"], yaw: -0.35, sky: 0.75 },
  aegis: { debris: 0.9, belt: 1, moons: ["#c2d2e2", "#6f8296"], yaw: 0.2, sky: 0.9 },
};

export function MenuScene() {
  const preview = useGameStore((s) => s.preview);
  const rig = useRef<Group>(null);
  const size = useThree((s) => s.size);
  const look = LOOK[preview];
  const pal = PLANET_PALETTE[preview];
  const orbit = ORBIT[preview];
  const screen = useGameStore((s) => s.screen);
  const previewHero = useGameStore((s) => s.previewHero);
  const loadout = useGameStore((s) => s.heroSave.loadouts[s.previewHero]);
  // Choosing a warden or their kit brings the figure to the front.
  const showHero = screen === "hero" || screen === "loadout";

  useFrame((state) => {
    const cam = state.camera as PerspectiveCamera;
    const t = state.clock.elapsedTime;
    const aspect = size.width / Math.max(1, size.height);
    if (showHero) {
      // A phone leaves only a corner free, so stand further off there.
      const phone = size.width <= 760;
      const far = screen === "hero" ? (phone ? Math.max(1.6, 0.82 / aspect) : 0.78) : phone ? 1.9 : 1;
      cam.position.set(2.14 * far + Math.sin(t * 0.1) * 0.08, 0.8 + 0.65 * far + Math.sin(t * 0.07) * 0.03, 4.93 * far);
      cam.lookAt(0, 0.8, 0);
      // Both screens are mostly cards, so slide the picture to stand the figure
      // in the clear: beside the heading on warden select, and in the margin
      // left of the kit panel (or above it, where there is no margin).
      const margin = (size.width - Math.min(size.width - 40, 768)) / 2;
      const inMargin = screen === "loadout" && margin >= 180;
      const right = screen === "hero" ? (phone ? 0 : 0.21) : inMargin ? margin / 2 / size.width - 0.5 : 0;
      const up = screen === "hero" ? (phone ? 0.28 : 0.02) : inMargin ? 0 : 0.23;
      cam.setViewOffset(size.width, size.height, -right * size.width, up * size.height, size.width, size.height);
      return;
    }
    if (cam.view?.enabled) cam.clearViewOffset();
    // Pull back on tall screens so the whole world still fits.
    const dist = 8.4 + Math.max(0, 1.25 - aspect) * 7.5;
    cam.position.x = Math.sin(t * 0.06) * 0.55;
    cam.position.y = 0.3 + Math.sin(t * 0.045) * 0.2;
    cam.position.z = dist;
    cam.lookAt(0, 0, 0);
    if (rig.current) {
      // Wide screens leave the lower left to the title; nudge the world aside.
      const cover = screen === "title";
      const narrow = size.width <= 760;
      const off = cover ? (narrow ? 0 : Math.min(2.35, aspect * 1.23)) : Math.min(1.5, Math.max(0, aspect - 1.15) * 1.6);
      const rise = cover && narrow ? dist * 0.166 : 0.42 * Math.min(1, off);
      rig.current.position.x = off;
      rig.current.position.y = rise;
    }
  });

  return (
    <>
      <color attach="background" args={["#020304"]} />
      <ambientLight intensity={0.12} />
      <directionalLight position={[SUN[0] * 20, SUN[1] * 20, SUN[2] * 20]} intensity={2.6} color="#fff4e6" />
      <directionalLight position={[-6, -2, 3]} intensity={0.35} color={pal.atmo} />
      <Suspense fallback={null}>
        <SkyDome id={preview} haze="#000000" top="#010203" bright={orbit.sky} yaw={orbit.yaw} lift={0.05} sun={[-0.7, 0.35, -0.6]} sunColor="#000000" />
      </Suspense>
      <StarField count={1500} seed={3} />
      {showHero ? (
        <>
          <hemisphereLight intensity={0.55} color="#f2ece4" groundColor="#2a2622" />
          <directionalLight position={[1.1, 2.2, 2.4]} intensity={1.1} color="#f2d8b4" />
          <directionalLight position={[-3, 2.4, 2]} intensity={0.7} color="#c0d4ec" />
          <directionalLight position={[-1.2, 1.6, -2.4]} intensity={2.2} color={HEROES[previewHero].accent} />
          <group position={[0, -2.6, -6]}>
            <Suspense fallback={null}>
              <PlanetGlobe id={preview} radius={R * 0.42} spin={0.035} sun={SUN} />
            </Suspense>
          </group>
          {screen === "hero" && <WardenDais color={HEROES[previewHero].accent}/>}
          <HeroModel key={`${previewHero}-${loadout.weapon}-${loadout.armor}`} id={previewHero} weapon={loadout.weapon} armor={loadout.armor} scale={1.5} />
          <ContactShadows position={[0, 0.01, 0]} opacity={0.6} scale={2.8} blur={2.2} far={1.8} />
        </>
      ) : null}
      <group ref={rig} visible={!showHero}>
        <Suspense fallback={null}>
          <PlanetGlobe id={preview} radius={R} spin={0.035} sun={SUN} />
        </Suspense>
        <group rotation={[Math.PI / 2 - 0.34, 0.12, 0.2]}>
          <PlanetRing radius={R} tint={pal.ring} sun={SUN} opacity={orbit.debris} inner={1.5} outer={2.2} />
        </group>
        <WardRing color={look.core} />
        <DebrisBelt show={orbit.belt} />
        <Moon position={[4.6, 1.15, -2.6]} radius={0.3} color={orbit.moons[0]} sun={SUN} orbit={[0.018, 0]} />
        <Moon position={[-4.2, -0.7, 2.2]} radius={0.14} color={orbit.moons[1]} sun={SUN} orbit={[0.03, 1.4]} />
      </group>
      {showHero ? null : <Dust color={pal.atmo} />}
    </>
  );
}

function WardenDais({ color }: { color: string }) {
  const ring = useRef<Group>(null);
  const parts = useMemo(() => {
    const ticks = [];
    for (let i = 0; i < 60; i++) {
      const a = Math.PI * i / 30;
      ticks.push(box(i % 5 ? 0.036 : 0.1, 0.008, 0.012, {
        p: [0.83 * Math.cos(a), 0.008, 0.83 * Math.sin(a)], r: [0, -a, 0],
      }));
    }
    return {
      shell: merge([
        cyl(0.92, 1.04, 0.12, 48, {p:[0,-0.07,0], c:"#142136",c2:"#547087"}),
        cyl(1.03, 0.95, 0.1, 48, {p:[0,-0.19,0], c:"#070d19",c2:"#263342"}),
        cyl(0.72, 0.75, 0.02, 48, {p:[0,-0.01,0], c:"#1d3042"}),
      ]),
      dial: merge([...ticks,tor(0.73,0.009,{r:[Math.PI/2,0,0]},5,80),
        tor(1.027,0.012,{p:[0,-0.132,0],r:[Math.PI/2,0,0]},5,96)]),
    };
  },[]);
  useFrame((_,dt) => { if (ring.current) ring.current.rotation.y += dt * 0.18; });
  return <>
    <mesh geometry={parts.shell} material={MAT.metal}/>
    <group ref={ring}><mesh geometry={parts.dial}><meshBasicMaterial color={color} toneMapped={false}/></mesh></group>
    <pointLight color={color} position={[0,0.28,0.55]} intensity={0.42} distance={1.6}/>
  </>;
}

/** The ward itself: a defence ring in low orbit, with stations and running lights. */
function WardRing({ color }: { color: string }) {
  const spin = useRef<Group>(null);
  const line = useRef<Mesh>(null);
  const glowMat = useRef<MeshBasicMaterial>(null);
  const pulses = useRef<(Mesh | null)[]>([]);
  const target = useMemo(() => new Color(), []);
  const station = useMemo(() => {
    const wings = [-1,1].flatMap(side => {
      const panels = [];
      for (let i=0;i<4;i++){
        const x = side*(0.176+i*0.065);
        panels.push(box(0.059,0.014,0.178,{p:[x,0,0],c:"#365683",c2:"#92d9ff"}));
        panels.push(box(0.004,0.021,0.184,{p:[x+0.03,0,0],c:"#e6bb83"}));
      }
      return panels;
    });
    const hull = merge([
      ...wings,
      box(0.82,0.025,0.03,{c:"#bb9764"}),
      cyl(0.08,0.11,0.06,8,{p:[0,0.09,0],c:"#afc7d4"}),
      cyl(0.018,0.045,0.13,8,{p:[0,0.18,0],c:"#f2d5a1"}),
      box(0.2, 0.07, 0.11, { c: "#c9d2da" }),
      box(0.09, 0.1, 0.16, { c: "#8e99a4" }),
      box(0.34, 0.012, 0.09, { p: [0, 0.05, 0], c: "#2a3b55" }),
      cyl(0.018, 0.018, 0.2, 6, { p: [0, -0.1, 0], c: "#7d8792" }),
    ]);
    const glow = merge([
      box(0.026,0.025,0.026,{p:[0,0.25,0]}),
      box(0.81,0.012,0.012,{p:[0,0,-0.09]}),
      box(0.81,0.012,0.012,{p:[0,0,0.09]}),
      box(0.05, 0.02, 0.17, { p: [0, 0.02, 0], c: "#ffffff" }),
      box(0.012, 0.012, 0.012, { p: [0, -0.2, 0], c: "#ffffff" }),
    ]);
    const truss = merge([tor(3.5, 0.012, { c: "#8a95a0" }, 5, 160), tor(3.56, 0.006, { c: "#5c6670" }, 4, 120)]);
    return { hull, glow, truss };
  }, []);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    if (spin.current) spin.current.rotation.z += dt * 0.03;
    target.set(color).multiplyScalar(1.6);
    if (glowMat.current) glowMat.current.color.lerp(target, 1 - Math.exp(-dt * 3));
    if (line.current) {
      const m = line.current.material as MeshBasicMaterial;
      m.color.lerp(target, 1 - Math.exp(-dt * 3));
      m.opacity = 0.55 + Math.sin(t * 1.3) * 0.1;
    }
    for (let i = 0; i < pulses.current.length; i++) {
      const p = pulses.current[i];
      if (!p) continue;
      const a = t * 0.35 + (i / pulses.current.length) * Math.PI * 2;
      p.position.set(Math.cos(a) * 3.5, Math.sin(a) * 3.5, 0);
      (p.material as MeshBasicMaterial).color.copy(target).multiplyScalar(1.4);
    }
  });

  return (
    <group rotation={[Math.PI / 2 - 0.42, 0.22, 0.28]}>
      <group ref={spin}>
        <mesh geometry={station.truss} material={MAT.metal} />
        <mesh ref={line}>
          <torusGeometry args={[3.5, 0.011, 6, 160]} />
          <meshBasicMaterial transparent opacity={0.6} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        {Array.from({ length: 6 }, (_, i) => {
          const a = (i / 6) * Math.PI * 2;
          return (
            <group key={i} position={[Math.cos(a) * 3.5, Math.sin(a) * 3.5, 0]} rotation={[0, 0, a]}>
              <group rotation={[Math.PI / 2, Math.PI / 2, 0]}>
                <mesh geometry={station.hull} material={MAT.armor} />
                <mesh geometry={station.glow}>
                  <meshBasicMaterial ref={i === 0 ? glowMat : undefined} vertexColors toneMapped={false} color={color} />
                </mesh>
              </group>
            </group>
          );
        })}
      </group>
      {Array.from({ length: 3 }, (_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            pulses.current[i] = el;
          }}
        >
          <sphereGeometry args={[0.035, 8, 8]} />
          <meshBasicMaterial toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Tumbling wreckage and rock caught in orbit. */
function DebrisBelt({ show }: { show: number }) {
  const mesh = useRef<InstancedMesh>(null);
  const group = useRef<Group>(null);
  const count = 150;
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const r = rng(41);
    const d = new Object3D();
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const rad = 3.9 + r() * 1.5;
      d.position.set(Math.cos(a) * rad, (r() - 0.5) * 0.22, Math.sin(a) * rad);
      d.rotation.set(r() * 6, r() * 6, r() * 6);
      const s = 0.012 + r() * r() * 0.06;
      d.scale.set(s * (0.6 + r()), s * (0.6 + r()), s * (0.6 + r()));
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }, []);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    g.rotation.y += dt * 0.02;
    const s = g.scale.x + (show - g.scale.x) * (1 - Math.exp(-dt * 2.5));
    g.scale.setScalar(Math.max(0.0001, s));
    g.visible = s > 0.02;
  });
  return (
    <group rotation={[0.36, 0, 0.2]}>
      <group ref={group} scale={0.0001}>
        <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
          <icosahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#7d8088" roughness={0.85} metalness={0.2} flatShading />
        </instancedMesh>
      </group>
    </group>
  );
}

/** A few lit motes close to the lens, for depth. */
function Dust({ color }: { color: string }) {
  const mesh = useRef<InstancedMesh>(null);
  const mat = useRef<MeshStandardMaterial>(null);
  const count = 40;
  const seeds = useMemo(() => {
    const r = rng(9);
    return Array.from({ length: count }, () => [r() * 14 - 7, r() * 8 - 4, r() * 6 + 0.5, r() * 6.28, 0.5 + r()] as const);
  }, []);
  const d = useMemo(() => new Object3D(), []);
  const c = useMemo(() => new Color(), []);
  useFrame((state, dt) => {
    const m = mesh.current;
    if (!m) return;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      d.position.set(s[0] + Math.sin(t * 0.1 * s[4] + s[3]) * 0.5, s[1] + Math.cos(t * 0.08 * s[4] + s[3]) * 0.4, s[2]);
      d.scale.setScalar(0.012 + 0.008 * Math.sin(t * s[4] + s[3]));
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    if (mat.current) mat.current.emissive.lerp(c.set(color), 1 - Math.exp(-dt * 3));
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]} frustumCulled={false}>
      <sphereGeometry args={[1, 6, 6]} />
      <meshStandardMaterial
        ref={mat}
        color="#000000"
        emissive={color}
        emissiveIntensity={1.4}
        transparent
        opacity={0.7}
        side={DoubleSide}
        depthWrite={false}
      />
    </instancedMesh>
  );
}
