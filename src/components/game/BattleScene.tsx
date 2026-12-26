import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { Vector3, type Group, type PerspectiveCamera } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { engine } from "@/game/engine";
import { MAX_FLOATERS, TOWERS, towerStats } from "@/game/config";
import { useGameStore } from "@/game/store";
import { audio } from "@/game/audio";
import { LOOK } from "./theme";
import { World } from "./world/World";
import { HexPad, RangeRing, usePadMaterials } from "./world/Structures";
import { FIELD_HX, FIELD_HZ } from "./world/terrain";
import { TowerGhost, TowersLayer } from "./towers";
import { EnemyLayer } from "./enemies";
import { FxLayer } from "./fx";

const TARGET = new Vector3(0, 0.3, 0.6);
const POLAR = 0.93;
const INTRO = 3.2;

/** Camera distance at which the whole arena fits the viewport width. */
function fitDistance(aspect: number, fovDeg: number, alongX: boolean) {
  const half = (alongX ? FIELD_HX : FIELD_HZ) + 1.6;
  const depth = alongX ? FIELD_HZ : FIELD_HX;
  const hfov = Math.atan(Math.tan((fovDeg * Math.PI) / 360) * aspect);
  // The near edge of the arena is the widest thing on screen.
  const d = half / Math.tan(hfov) + depth * Math.sin(POLAR) * 0.72;
  const tall = (depth + 2.2) / Math.tan((fovDeg * Math.PI) / 360) * Math.cos(POLAR) * 1.05;
  return Math.max(d, tall, 19);
}

export function BattleScene() {
  const mapId = useGameStore((s) => s.mapId) ?? "mycelion";
  const quality = useGameStore((s) => s.settings.quality);
  const shake = useGameStore((s) => s.settings.shake);
  const screen = useGameStore((s) => s.screen);
  const paused = screen === "paused" || screen === "won" || screen === "lost" || screen === "help" || screen === "settings";
  const controls = useRef<OrbitControlsImpl>(null);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const jolt = useRef(new Vector3());
  const intro = useRef(0);
  const rush = useRef(1);
  const placed = useRef({ dist: 0, azimuth: 0 });

  // Portrait screens look down the long axis of the arena instead of across it.
  const frame = useMemo(() => {
    const aspect = size.width / Math.max(1, size.height);
    const portrait = aspect < 0.9;
    const fov = portrait ? 52 : 40;
    const dist = Math.min(64, fitDistance(aspect, fov, !portrait));
    // The gate sits nearest so the core and its beam stand clear at the far end.
    return { fov, dist, azimuth: portrait ? -Math.PI / 2 : 0 };
  }, [size.width, size.height]);

  useEffect(() => {
    camera.fov = frame.fov;
    camera.updateProjectionMatrix();
    // Reframe on a real change of shape (a rotated phone), not on every nudge
    // of the viewport, so the player's own camera angle survives small resizes.
    const last = placed.current;
    const moved = last.azimuth !== frame.azimuth || Math.abs(frame.dist - last.dist) > last.dist * 0.08;
    if (moved) {
      placed.current = { dist: frame.dist, azimuth: frame.azimuth };
      if (intro.current >= INTRO) place(camera, frame.dist, POLAR, frame.azimuth);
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
      place(
        state.camera,
        frame.dist * (1.5 - 0.5 * e),
        1.36 + (POLAR - 1.36) * e,
        frame.azimuth - 0.75 * (1 - e),
      );
      // Open on the horizon and the worlds above it, then settle onto the field.
      const up = (1 - e) * (1 - e);
      state.camera.lookAt(TARGET.x, TARGET.y + 7.5 * up, TARGET.z);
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
      <TowersLayer />
      <EnemyLayer rich={quality === "high"} />
      <FxLayer rich={quality === "high"} />
      <FloaterLayer />
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minPolarAngle={0.3}
        maxPolarAngle={1.4}
        minDistance={9}
        maxDistance={Math.max(46, frame.dist * 1.35)}
        target={TARGET}
      />
    </>
  );
}

function place(camera: { position: Vector3 }, dist: number, polar: number, azimuth: number) {
  const s = Math.sin(polar) * dist;
  camera.position.set(TARGET.x + Math.sin(azimuth) * s, TARGET.y + Math.cos(polar) * dist, TARGET.z + Math.cos(azimuth) * s);
}

function Pads() {
  const look = LOOK[engine.map.id];
  const buildType = useGameStore((s) => s.buildType);
  const hover = useGameStore((s) => s.hoverPad);
  // Re-render when a battery is placed or sold so pad states stay in step.
  useGameStore((s) => s.hud.towers);
  const mats = usePadMaterials(look.accent);
  const pads = engine.padWorld;
  return (
    <group>
      {pads.map((p, i) => {
        const occ = engine.occupied[i] !== -1;
        const hot = hover === i && !occ && !!buildType;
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
              const before = engine.towers.length;
              engine.selectPad(i);
              if (engine.towers.length > before) audio.place();
              else audio.ui();
              useGameStore.getState().syncHud();
            }}
          >
            <HexPad mats={mats} state={occ ? "used" : hot || hover === i ? "hot" : "idle"} />
            {hot && buildType ? (
              <>
                <TowerGhost type={buildType} />
                <RangeRing radius={towerStats(TOWERS[buildType], 1).range} color={TOWERS[buildType].color} />
              </>
            ) : null}
          </group>
        );
      })}
    </group>
  );
}

function FloaterLayer() {
  const refs = useRef<(Group | null)[]>(Array(MAX_FLOATERS).fill(null));
  const labels = useRef<(HTMLSpanElement | null)[]>(Array(MAX_FLOATERS).fill(null));
  useFrame(() => {
    for (let i = 0; i < MAX_FLOATERS; i++) {
      const f = engine.floaters[i];
      const g = refs.current[i];
      const el = labels.current[i];
      if (!g || !el) continue;
      if (!f.alive) {
        // drei's Html ignores a hidden parent, so the label hides itself.
        if (el.style.display !== "none") el.style.display = "none";
        continue;
      }
      g.position.set(f.x, f.y + 0.15, f.z);
      const k = Math.max(0, Math.min(1, f.ttl / 0.7));
      if (el.style.display !== "") el.style.display = "";
      if (el.textContent !== f.text) el.textContent = f.text;
      el.style.opacity = String(Math.min(1, k * 1.4));
      el.style.transform = `scale(${0.8 + k * 0.3})`;
    }
  });
  return (
    <group>
      {engine.floaters.map((f) => (
        <group
          key={f.slot}
          ref={(el) => {
            refs.current[f.slot] = el;
          }}
        >
          <Html sprite center pointerEvents="none" zIndexRange={[8, 8]} style={{ pointerEvents: "none" }}>
            <span
              ref={(el) => {
                labels.current[f.slot] = el;
              }}
              className="hud-floater"
              style={{ display: "none" }}
            />
          </Html>
        </group>
      ))}
    </group>
  );
}
