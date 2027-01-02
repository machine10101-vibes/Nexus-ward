import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { PerspectiveCamera, Vector3 } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { engine } from "@/game/engine";
import { TOWERS, mixRangeMultiplier, towerStats } from "@/game/config";
import { useGameStore } from "@/game/store";
import { audio } from "@/game/audio";
import { LOOK } from "./theme";
import { World } from "./world/World";
import { HexPad, RangeRing, usePadMaterials } from "./world/Structures";
import { TowerGhost, TowersLayer } from "./towers";
import { EnemyLayer } from "./enemies";
import { FxLayer } from "./fx";
import { HeroDropPlane, HeroLayer } from "./heroField";
import { FloaterLayer, GhostTag, SkillTelegraph, SynergyPreview, mixNear } from "./tactics";

const POLAR = 0.853;
const INTRO = 3.2;

type Frame = { fov: number; dist: number; z: number };

/**
 * The closest camera that holds every pad, lane and the keep between the HUD's
 * top bar and the build tray.
 */
function frameField(points: Vector3[], aspect: number): Frame {
  const fov = aspect < 0.9 ? 48 : 40;
  const cam = new PerspectiveCamera(fov, aspect, 0.1, 900);
  const dir = new Vector3(0, Math.cos(POLAR), Math.sin(POLAR));
  const p = new Vector3();
  let z = 0;
  let dist = 40;
  const span = (d: number) => {
    cam.position.set(0, 0.2, z).addScaledVector(dir, d);
    cam.lookAt(0, 0.2, z);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    let x = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (const q of points) {
      p.copy(q).project(cam);
      x = Math.max(x, Math.abs(p.x));
      lo = Math.min(lo, p.y);
      hi = Math.max(hi, p.y);
    }
    return { x, lo, hi };
  };
  for (let pass = 0; pass < 5; pass++) {
    let near = 10;
    let far = 170;
    for (let i = 0; i < 18; i++) {
      const mid = (near + far) / 2;
      const s = span(mid);
      if (s.x <= 0.94 && s.hi <= 0.8 && s.lo >= -0.66) far = mid;
      else near = mid;
    }
    dist = far;
    const s = span(dist);
    // Slide the aim point until the field sits centred in the clear band.
    z += ((0.07 - (s.lo + s.hi) / 2) * dist * Math.tan((fov * Math.PI) / 360)) / Math.cos(POLAR);
  }
  return { fov, dist: Math.min(96, Math.max(20, dist)), z };
}

function fieldPoints() {
  const out: Vector3[] = [];
  for (const p of engine.padWorld) out.push(new Vector3(p.x, 0.3, p.z));
  for (const path of engine.paths) for (const p of path) out.push(new Vector3(p.x, 0.2, p.z));
  const end = engine.endWorld();
  out.push(new Vector3(end.x, 3.2, end.z));
  return out;
}

function place(camera: { position: Vector3 }, target: Vector3, dist: number, polar: number, azimuth: number) {
  const s = Math.sin(polar) * dist;
  camera.position.set(target.x + Math.sin(azimuth) * s, target.y + Math.cos(polar) * dist, target.z + Math.cos(azimuth) * s);
}

export function BattleScene() {
  const mapId = useGameStore((s) => s.mapId) ?? "mycelion";
  const quality = useGameStore((s) => s.settings.quality);
  const shake = useGameStore((s) => s.settings.shake);
  const screen = useGameStore((s) => s.screen);
  const paused =
    screen === "paused" ||
    screen === "won" ||
    screen === "lost" ||
    screen === "help" ||
    screen === "settings" ||
    screen === "studio" ||
    screen === "loadout";
  const layout = useGameStore(() => engine.layoutGen);
  const controls = useRef<OrbitControlsImpl>(null);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const jolt = useRef(new Vector3());
  const intro = useRef(0);
  const rush = useRef(1);
  const placed = useRef(0);
  const target = useRef(new Vector3(0, 0.2, 0));

  const frame = useMemo(() => {
    void layout;
    return frameField(fieldPoints(), size.width / Math.max(1, size.height));
  }, [layout, size.width, size.height]);

  useEffect(() => {
    camera.fov = frame.fov;
    camera.updateProjectionMatrix();
    target.current.set(0, 0.2, frame.z);
    controls.current?.target.copy(target.current);
    // Reframe on a real change of shape (a rotated phone), not on every nudge
    // of the viewport, so the player's own camera angle survives small resizes.
    if (Math.abs(frame.dist - placed.current) > placed.current * 0.08) {
      placed.current = frame.dist;
      if (intro.current >= INTRO) place(camera, target.current, frame.dist, POLAR, 0);
    }
    controls.current?.update();
  }, [camera, frame]);

  // Any touch on the view hurries the fly-in to its end, so an early tap never
  // leaves the camera parked halfway down.
  useEffect(() => {
    const el = gl.domElement;
    const skip = () => {
      rush.current = 7;
    };
    el.addEventListener("pointerdown", skip);
    el.addEventListener("wheel", skip, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", skip);
      el.removeEventListener("wheel", skip);
    };
  }, [gl]);

  // Take last frame's shake back out before the controls read the camera.
  useFrame((state) => {
    state.camera.position.sub(jolt.current);
    jolt.current.set(0, 0, 0);
  }, -2);

  useFrame((state, dt) => {
    engine.update(dt, paused);
    if (engine.sfx) {
      const fn = audio[engine.sfx];
      if (typeof fn === "function") fn.call(audio);
      engine.sfx = null;
    }
    useGameStore.getState().syncHud();

    if (intro.current < INTRO) {
      intro.current = Math.min(INTRO, intro.current + Math.min(dt, 0.05) * rush.current);
      const k = intro.current / INTRO;
      // Linger on the horizon, sweep down, settle.
      const e = k * k * k * (k * (k * 6 - 15) + 10);
      const aim = target.current;
      place(state.camera, aim, frame.dist * (1.4 - 0.4 * e), 1.34 + (POLAR - 1.34) * e, -0.75 * (1 - e));
      // Open on the horizon and the worlds above it, then settle onto the field.
      const up = (1 - e) * (1 - e);
      state.camera.lookAt(aim.x, aim.y + 9 * up, aim.z);
    }
    if (shake && engine.trauma > 0.02) {
      const t = engine.trauma * engine.trauma;
      const amp = frame.dist / 24;
      jolt.current.set((Math.random() - 0.5) * t * 0.45 * amp, (Math.random() - 0.5) * t * 0.3 * amp, (Math.random() - 0.5) * t * 0.2 * amp);
      state.camera.position.add(jolt.current);
    }
  });

  return (
    <>
      <World mapId={mapId} quality={quality} />
      <Pads />
      <HeroDropPlane />
      <HeroLayer />
      <TowersLayer />
      <EnemyLayer rich={quality === "high"} />
      <SkillTelegraph />
      <FxLayer rich={quality === "high"} />
      <FloaterLayer />
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minPolarAngle={0.48}
        maxPolarAngle={1.12}
        minDistance={frame.dist * 0.45}
        maxDistance={Math.min(110, frame.dist * 1.5)}
      />
    </>
  );
}

function Pads() {
  const look = LOOK[engine.map.id];
  const buildType = useGameStore((s) => s.buildType);
  const hover = useGameStore((s) => s.hoverPad);
  const gold = useGameStore((s) => s.hud.gold);
  // Re-render when a battery is placed or sold so pad states stay in step.
  useGameStore((s) => s.hud.towers);
  useGameStore(() => engine.layoutGen);
  const mats = usePadMaterials(look.accent);
  const pads = engine.padWorld;
  return (
    <group>
      {pads.map((p, i) => {
        const occ = engine.occupied[i] !== -1;
        const previewing = !occ && !!buildType && hover === i;
        return (
          <group
            key={i}
            position={[p.x, 0, p.z]}
            onPointerOver={(e) => {
              e.stopPropagation();
              engine.hoverPad = i;
              useGameStore.setState({ hoverPad: i });
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              if (engine.hoverPad === i) {
                engine.hoverPad = null;
                useGameStore.setState({ hoverPad: null });
              }
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              // Touch has no hover: mirror the pad under the finger before acting on it.
              engine.hoverPad = i;
              useGameStore.setState({ hoverPad: i });
              const before = engine.towers.length;
              const wasCarry = engine.carryingHero;
              engine.selectPad(i);
              if (engine.towers.length > before) audio.place();
              else if (!wasCarry) audio.ui();
              useGameStore.setState({ carryingHero: engine.carryingHero });
              useGameStore.getState().syncHud();
            }}
          >
            <HexPad mats={mats} state={occ ? "used" : hover === i ? "hot" : "idle"} />
            {previewing && buildType ? (
              <>
                <TowerGhost type={buildType} />
                <RangeRing
                  radius={towerStats(TOWERS[buildType], 1).range * mixRangeMultiplier(mixNear(p.x, p.z, buildType)) * engine.sightMul()}
                  color={TOWERS[buildType].color}
                />
                <GhostTag type={buildType} gold={gold} />
              </>
            ) : null}
          </group>
        );
      })}
      <SynergyPreview />
    </group>
  );
}
