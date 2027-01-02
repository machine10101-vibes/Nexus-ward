import { Suspense, useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useGameStore } from "@/game/store";
import { ENEMIES } from "@/game/config";
import { HEROES } from "@/game/heroes";
import { PlanetGlobe } from "./Planet";
import { StarField } from "./Sky";
import { FACTION_LOOK, LOOK } from "./theme";
import { HeroModel } from "./hero";
import { TowerDisplay } from "./towers";
import { EnemyDisplay } from "./enemies";
import { Keep } from "./world/Keep";
import { HexPad, SpawnGate, usePadMaterials } from "./world/Structures";
import { studioEntry } from "./studioCatalog";

type StudioControls = {
  target: { set: (x: number, y: number, z: number) => void };
  object: { position: { set: (x: number, y: number, z: number) => void } };
  update: () => void;
};

export function StudioScene() {
  const id = useGameStore((s) => s.studioId);
  const variant = useGameStore((s) => s.studioVariant);
  const spin = useGameStore((s) => s.studioSpin);
  const fit = useGameStore((s) => s.studioFit);
  const {width, height} = useThree(s => s.size);
  const {tower, enemy, keep} = studioEntry(id);
  const tall = tower === "arc" || tower === "tesla";
  const center = id === "core" ? .8 : tall ? 1.66 : tower ? .91 : .72;
  const controls = useRef<StudioControls>(null);

  useLayoutEffect(() => {
    const c = controls.current;
    if (!c) return;
    if (keep) {
      const zoom = Math.max(1, 0.98 * height / width);
      c.target.set(0, 0.72, 0);
      c.object.position.set(3.2 * zoom, 0.72 + 2.37 * zoom, 4.75 * zoom);
    } else if (id === "core") {
      c.target.set(0, 0.8, 0);
      c.object.position.set(0.3, 4.4, 10.4);
    } else if (tower) {
      const zoom = Math.max(tall ? 1.22 : .85, .59 * height / width);
      c.target.set(0, center, 0);
      c.object.position.set(2.85 * zoom, center + 1.5 * zoom, 4 * zoom);
    } else {
      c.target.set(0, 0.72, 0);
      // Leave room to rotate wide wings on narrow portrait displays.
      const zoom = enemy ? Math.max(1, .84 * height / width) : 1;
      c.object.position.set(3.1 * zoom, .72 + 1.43 * zoom, 4.05 * zoom);
    }
    c.update();
  }, [fit, id, tower, enemy, keep, center, tall, width, height]);

  return (
    <>
      <color attach="background" args={["#12141a"]} />
      <fog attach="fog" args={["#12141a", 14, 32]} />
      <hemisphereLight intensity={0.92} color="#f2f4f8" groundColor="#2a2e34" />
      <ambientLight intensity={0.34} />
      <directionalLight position={[4.5, 7.2, 5.2]} intensity={2.28} color="#fff4dc" castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} />
      <directionalLight position={[-6, 3.2, -2]} intensity={1.35} color="#93d9ff" />
      <directionalLight position={[-2, 4, 7]} intensity={0.38} color="#ffe0b8" />
      <pointLight position={[0.25, 1.7, 1.3]} intensity={3.6} distance={4} color="#fff2dc" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[6.4, 48]} />
        <meshStandardMaterial color="#101d26" roughness={0.64} metalness={0.08} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <ringGeometry args={[1.54, 1.565, 96]} />
        <meshBasicMaterial color="#60f2df" transparent opacity={0.55} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <ringGeometry args={[2.18, 2.28, 56]} />
        <meshBasicMaterial color="#6a8898" transparent opacity={0.28} />
      </mesh>
      <gridHelper args={[8, 16, "#3a4450", "#232830"]} position={[0, 0.004, 0]} />
      <Suspense fallback={null}>
        <StudioSubject id={id} variant={variant} />
      </Suspense>
      <OrbitControls
        ref={controls as never}
        enableDamping
        dampingFactor={0.08}
        autoRotate={spin}
        autoRotateSpeed={0.85}
        minDistance={1.15}
        maxDistance={16}
        target={[0, center, 0]}
        makeDefault
      />
    </>
  );
}

function PadDisplay() {
  const mats = usePadMaterials(LOOK.mycelion.accent);
  return (
    <group position={[0, 0.02, 0]} scale={1.5}>
      <HexPad mats={mats} state="hot" />
    </group>
  );
}

function StudioSubject({ id, variant }: { id: string; variant: number }) {
  const entry = studioEntry(id);
  if (entry.kind === "hero" && entry.hero) {
    const h = HEROES[entry.hero];
    const cleared = variant >= 2;
    const weapon = cleared
      ? entry.hero === "fighter"
        ? "void-greatblade"
        : entry.hero === "ranger"
          ? "rail-longarm"
          : "nova-crozier"
      : h.starterWeapon;
    const armor = cleared
      ? entry.hero === "fighter"
        ? "aegis-plate"
        : entry.hero === "ranger"
          ? "ghost-harness"
          : "star-silk"
      : h.starterArmor;
    return <HeroModel key={`${entry.hero}-${variant}`} id={entry.hero} weapon={weapon} armor={armor} scale={1.55} />;
  }
  if (entry.kind === "tower" && entry.tower) {
    const level = Math.min(3, Math.max(1, variant));
    return (
      <group scale={1.1}>
        <TowerDisplay key={`${entry.tower}-${level}`} type={entry.tower} level={level} />
      </group>
    );
  }
  if (entry.kind === "enemy" && entry.enemy) {
    const def = ENEMIES[entry.enemy];
    return (
      <group position={[0, def.flying ? 0.75 : 0.01, 0]} scale={def.boss ? 0.95 : 1.4}>
        <EnemyDisplay type={entry.enemy} />
      </group>
    );
  }
  if (entry.world === "globe" && entry.map) {
    return (
      <>
        <StarField count={700} seed={5} />
        <group position={[0, 1.15, 0]}>
          <PlanetGlobe id={entry.map} radius={1.15} spin={0.08} />
        </group>
      </>
    );
  }
  if (entry.world === "core") {
    const rank = variant >= 3 ? 3 : variant === 2 ? 1 : 0;
    if (entry.keep) return <group scale={0.62}>
      <Keep key={entry.keep} cls={entry.keep} health={1} plate={rank} snare={rank} gun={rank} mantle={rank} mantleReady/>
    </group>;
    return (
      <group>
        {(["organic", "mech", "hybrid"] as const).map((cls, i) => (
          <group key={cls} position={[(i - 1) * 2.9, 0, 0]} scale={0.58}>
            <Keep cls={cls} health={1} plate={rank} snare={rank} gun={rank} mantle={rank} mantleReady />
          </group>
        ))}
      </group>
    );
  }
  if (entry.world === "gate") {
    return (
      <group scale={0.6}>
        <SpawnGate color={FACTION_LOOK.organic.mark} yaw={0} />
      </group>
    );
  }
  return <PadDisplay />;
}
