import { Canvas } from "@react-three/fiber";
import { AdaptiveDpr, AdaptiveEvents } from "@react-three/drei";
import { EffectComposer, Bloom, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace } from "three";
import { useGameStore } from "@/game/store";
import { engine } from "@/game/engine";
import { MenuScene } from "./MenuScene";
import { BattleScene } from "./BattleScene";
import { LOOK } from "./theme";

export function GameGL() {
  const screen = useGameStore((s) => s.screen);
  const quality = useGameStore((s) => s.settings.quality);
  const phase = useGameStore((s) => s.hud.phase);
  const overclock = useGameStore((s) => s.hud.overclockOn);
  const mapId = useGameStore((s) => s.mapId);
  const inBattle =
    phase !== "idle" && screen !== "title" && screen !== "select" && screen !== "briefing";
  const bloom = inBattle ? LOOK[mapId ?? "mycelion"].bloom + (overclock ? 0.22 : 0) : 0.85;

  return (
    <Canvas
      key={`${inBattle ? "battle" : "menu"}-${quality}`}
      className="h-full w-full touch-none"
      shadows={quality === "high"}
      dpr={quality === "high" ? [1, 1.75] : [1, 1.25]}
      camera={
        inBattle
          ? { position: [0, 15.5, 17.5], fov: 40, near: 0.2, far: 420 }
          : { position: [0, 0.35, 8.4], fov: 40, near: 0.1, far: 120 }
      }
      gl={{
        antialias: quality !== "high",
        toneMapping: ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
        powerPreference: "high-performance",
      }}
      onCreated={(state) => {
        state.gl.outputColorSpace = SRGBColorSpace;
        state.gl.shadowMap.type = PCFShadowMap;
        if (import.meta.env.DEV) (window as unknown as { __three?: unknown }).__three = state;
      }}
      onPointerMissed={() => {
        if (useGameStore.getState().screen !== "playing") return;
        engine.selectedTower = null;
        useGameStore.getState().syncHud();
      }}
    >
      {inBattle ? <BattleScene /> : <MenuScene />}
      {quality === "high" ? (
        // The composer takes over tone mapping, so it has to end the chain;
        // without it highlights clip and the two quality levels disagree.
        <EffectComposer enableNormalPass={false} multisampling={4}>
          <Bloom intensity={bloom} luminanceThreshold={0.9} luminanceSmoothing={0.25} mipmapBlur radius={0.8} />
          <Vignette eskil={false} offset={0.18} darkness={0.62} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      ) : null}
      <AdaptiveDpr />
      <AdaptiveEvents />
    </Canvas>
  );
}
