import { lazy, Suspense, useEffect, useState } from "react";
import { useGameStore, applyEnvironmentDefaults } from "@/game/store";
import { engine } from "@/game/engine";
import { audio } from "@/game/audio";
import { TOWER_ORDER } from "@/game/config";
import type { ArtBind } from "@/game/save";
import { watchReleases } from "./watchReleases";
import { Hud } from "./Hud";
import { Overlays } from "./Overlays";

const GameGL = lazy(() => import("./GameGL").then((m) => ({ default: m.GameGL })));

export function NexusWardApp() {
  const [glReady, setGlReady] = useState(false);

  useEffect(() => watchReleases(), []);

  useEffect(() => {
    applyEnvironmentDefaults();
    audio.setVolumes(useGameStore.getState().settings);
    setGlReady(true);
    const w = window as unknown as {
      __engine?: typeof engine;
      __syncHud?: () => void;
      __store?: typeof useGameStore;
    };
    w.__engine = engine;
    w.__store = useGameStore;
    w.__syncHud = () => useGameStore.getState().syncHud();
    const onKey = (e: KeyboardEvent) => {
      const s = useGameStore.getState();
      if (e.code === "Escape") {
        if (s.screen === "playing") {
          if (engine.cancelBuild()) {
            useGameStore.setState({ buildType: null, carryingHero: engine.carryingHero });
            s.syncHud();
            audio.ui();
          } else {
            s.pause();
          }
        } else if (s.screen === "paused") s.resume();
        else if (s.screen === "help" || s.screen === "settings" || s.screen === "studio" || s.screen === "loadout") s.closeOverlay();
        return;
      }
      if (e.code === "KeyV" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
        s.openStudio();
        return;
      }
      if (s.screen !== "playing") return;
      if (e.code === "Space") {
        e.preventDefault();
        engine.startWave();
        s.syncHud();
      }
      if (e.code === "KeyQ") {
        engine.castSurge();
        s.syncHud();
      }
      if (e.code === "KeyE") {
        engine.castOverclock();
        s.syncHud();
      }
      const arts: ArtBind[] = ["art1", "art2", "art3"];
      const artSlot = arts.findIndex((id) => s.settings.keys[id] === e.code);
      if (artSlot >= 0) {
        engine.castHeroAbility(artSlot as 0 | 1 | 2);
        s.syncHud();
      }
      if (e.code === "KeyG") {
        if (engine.carryingHero) {
          const ghost = engine.heroGhost;
          if (ghost) engine.dropHero(ghost.x, ghost.z);
          else engine.cancelCarry();
        } else {
          engine.pickUpHero();
        }
        useGameStore.setState({ carryingHero: engine.carryingHero, buildType: engine.buildType });
        s.syncHud();
      }
      if (e.code === "KeyL") {
        s.openLoadout();
      }
      if (e.code === "KeyF") {
        engine.cycleSpeed();
        s.syncHud();
      }
      if (e.code === "KeyA" && !e.metaKey && !e.ctrlKey) {
        engine.toggleAutoWave();
        s.syncHud();
      }
      const num = e.code.match(/^Digit([1-9])$/);
      const pick = num ? TOWER_ORDER[Number(num[1]) - 1] : e.code === "Digit0" ? "mark" : null;
      if (pick) {
        const next = engine.buildType === pick ? null : pick;
        engine.setBuildType(next);
        useGameStore.setState({ buildType: next });
        s.syncHud();
        audio.ui();
      }
      if (e.code === "KeyU") {
        engine.upgradeSelected();
        s.syncHud();
      }
      if (e.code === "KeyX") {
        engine.sellSelected();
        s.syncHud();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-bg text-fg">
      {glReady ? (
        <Suspense fallback={null}>
          <GameGL />
        </Suspense>
      ) : null}
      <Hud />
      <Overlays />
    </main>
  );
}
