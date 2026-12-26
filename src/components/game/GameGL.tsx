import { Canvas } from "@react-three/fiber";
import { AdaptiveDpr, AdaptiveEvents } from "@react-three/drei";
import { EffectComposer, Bloom, BrightnessContrast, HueSaturation, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace } from "three";
import { useGameStore } from "@/game/store";
import { engine } from "@/game/engine";
import { stageOf } from "@/game/stages";
import { MenuScene } from "./MenuScene";
import { BattleScene } from "./BattleScene";
import { StudioScene } from "./StudioScene";
import { LOOK } from "./theme";

export function GameGL() {
  const screen = useGameStore((s) => s.screen);
  const quality = useGameStore((s) => s.settings.quality);
  const phase = useGameStore((s) => s.hud.phase);
  const overclock = useGameStore((s) => s.hud.overclockOn);
  const mapId = useGameStore((s) => s.mapId);
  const inStudio = screen === "studio";
  const inBattle =
    phase !== "idle" &&
    screen !== "title" &&
    screen !== "select" &&
    screen !== "hero" &&
    screen !== "strata" &&
    screen !== "briefing" &&
    screen !== "studio";
  const mode = inStudio ? "studio" : inBattle ? "battle" : "menu";
  // Deeper strata run a little richer and harder in contrast.
  const grade = inBattle ? stageOf(engine.map.id, engine.stage) : null;
  const bloom = inStudio ? 0.55 : inBattle ? LOOK[mapId ?? "mycelion"].bloom + (overclock ? 0.22 : 0) : 0.85;

  return (
    <Canvas
      key={`${mode}-${quality}`}
      className="h-full w-full touch-none"
      shadows={quality === "high"}
      dpr={quality === "high" ? [1, 1.75] : [1, 1.25]}
      camera={
        inStudio
          ? { position: [3.1, 2.15, 4.05], fov: 42, near: 0.08, far: 120 }
          : inBattle
            ? { position: [0, 30, 34], fov: 40, near: 0.2, far: 700 }
            : { position: [0, 0.35, 8.4], fov: 40, near: 0.1, far: 180 }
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
      {inStudio ? <StudioScene /> : inBattle ? <BattleScene /> : <MenuScene />}
      {quality === "high" ? (
        // The composer takes over tone mapping, so it has to sit in the chain;
        // without it highlights clip and the two quality levels disagree. The
        // stratum grade is applied to the tone-mapped picture.
        <EffectComposer enableNormalPass={false} multisampling={4}>
          <Bloom intensity={bloom} luminanceThreshold={0.9} luminanceSmoothing={0.25} mipmapBlur radius={0.8} />
          <Vignette eskil={false} offset={0.18} darkness={0.62} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <HueSaturation saturation={grade ? 0.04 + grade.gradeSat : 0.02} />
          <BrightnessContrast brightness={0} contrast={grade ? grade.gradeContrast * 0.4 : 0.02} />
        </EffectComposer>
      ) : null}
      {inBattle ? <AdaptiveDpr /> : null}
      <AdaptiveEvents />
    </Canvas>
  );
}
