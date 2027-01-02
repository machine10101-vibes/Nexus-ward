import { create } from "zustand";
import { AUTO_WAVE_DELAY, worldBase } from "./config";
import { engine } from "./engine";
import { ITEMS } from "./heroes";
import { loadSave, recordResult, saveBase, saveHero, saveSettings, type HeroSave, type Settings } from "./save";
import { stageOpen } from "./stages";
import { audio } from "./audio";
import type { BaseAddonId, BaseClass, HeroId, ItemId, ItemSlot, MapId, Screen, TowerId } from "./types";

export type HudSnap = {
  gold: number;
  lives: number;
  maxLives: number;
  wave: number;
  waveTotal: number;
  phase: "idle" | "build" | "combat" | "won" | "lost";
  kills: number;
  event: string | null;
  selectedId: number | null;
  towers: number;
  spawnGen: number;
  speed: number;
  autoWave: boolean;
  surgeCd: number;
  overclockCd: number;
  overclockOn: boolean;
  combo: number;
  living: number;
  remaining: number;
  waveSize: number;
  bonus: number;
  earlyLeft: number;
  lineOn: boolean;
  painted: number;
  skyHeld: boolean;
  leaked: number;
  autoIn: number;
  denyGen: number;
  rankGen: number;
  orders: number;
  placeGen: number;
  heroId: HeroId | null;
  heroArtCd: [number, number, number];
  heroArtMax: [number, number, number];
  heroKills: number;
  heroChain: number;
  heroBrand: number;
  threat: string | null;
  coreHot: boolean;
  hold: boolean;
  holdArmed: boolean;
  breach: boolean;
  baseClass: BaseClass;
  basePlate: number;
  baseSnare: number;
  baseGun: number;
  baseMantle: number;
  mantleReady: boolean;
  charterGen: number;
  disrupt: number;
  airborne: number;
  exposed: number;
  canRecharge: boolean;
  stasis: number;
};

type GameStore = {
  screen: Screen;
  mapId: MapId | null;
  /** Stratum chosen for the current planet. */
  stage: number;
  stageClear: string[];
  preview: MapId;
  heroId: HeroId | null;
  previewHero: HeroId;
  heroSave: HeroSave;
  helpFrom: Screen;
  settingsFrom: Screen;
  routeFocus?: number;
  studioFrom: Screen;
  loadoutFrom: Screen;
  studioId: string;
  studioVariant: number;
  studioSpin: boolean;
  studioFit: number;
  settings: Settings;
  completed: MapId[];
  baseClass: BaseClass | null;
  hud: HudSnap;
  hoverPad: number | null;
  buildType: TowerId | null;
  carryingHero: boolean;
  setScreen: (s: Screen) => void;
  setPreview: (id: MapId) => void;
  openHelp: () => void;
  openSettings: () => void;
  openStudio: () => void;
  setStudioId: (id: string) => void;
  setStudioVariant: (n: number) => void;
  toggleStudioSpin: () => void;
  fitStudio: () => void;
  closeOverlay: () => void;
  startHeroSelect: (id: MapId) => void;
  pickStage: (stage: number) => void;
  setPreviewHero: (id: HeroId) => void;
  confirmHero: (id: HeroId) => void;
  startBriefing: (id: MapId) => void;
  openLoadout: () => void;
  equipItem: (id: ItemId) => void;
  unequipSlot: (slot: ItemSlot) => void;
  setBaseClass: (id: BaseClass | null) => void;
  buyAddon: (id: BaseAddonId) => void;
  dropIn: () => void;
  abortToSelect: () => void;
  pause: () => void;
  resume: () => void;
  syncHud: () => void;
  patchSettings: (p: Partial<Settings>) => void;
  noteResult: (won: boolean) => void;
  keepHolding: () => void;
};

const save = loadSave();

const emptyHud: HudSnap = {
  gold: 0,
  lives: 0,
  maxLives: 0,
  wave: 0,
  waveTotal: 0,
  phase: "idle",
  kills: 0,
  event: null,
  selectedId: null,
  towers: 0,
  spawnGen: 0,
  speed: 1,
  autoWave: false,
  surgeCd: 0,
  overclockCd: 0,
  overclockOn: false,
  combo: 0,
  living: 0,
  remaining: 0,
  waveSize: 0,
  bonus: 0,
  earlyLeft: 0,
  lineOn: false,
  painted: 0,
  skyHeld: false,
  leaked: 0,
  autoIn: -1,
  denyGen: 0,
  rankGen: 0,
  orders: 0,
  placeGen: 0,
  heroId: null,
  heroArtCd: [0, 0, 0],
  heroArtMax: [16, 18, 20],
  heroKills: 0,
  heroChain: 0,
  heroBrand: 0,
  threat: null,
  coreHot: false,
  hold: false,
  holdArmed: false,
  breach: false,
  baseClass: "organic",
  basePlate: 0,
  baseSnare: 0,
  baseGun: 0,
  baseMantle: 0,
  mantleReady: false,
  charterGen: 0,
  disrupt: 0,
  airborne: 0,
  exposed: 0,
  canRecharge: false,
  stasis: 0,
};

export const useGameStore = create<GameStore>((set, get) => ({
  screen: "title",
  mapId: null,
  stage: 0,
  stageClear: save.stageClear,
  preview: "mycelion",
  heroId: save.hero.last,
  previewHero: save.hero.last,
  heroSave: save.hero,
  helpFrom: "title",
  settingsFrom: "title",
  studioFrom: "title",
  loadoutFrom: "briefing",
  studioId: "pulse",
  studioVariant: 3,
  studioSpin: false,
  studioFit: 0,
  settings: save.settings,
  completed: save.completed,
  baseClass: save.baseClass,
  hud: emptyHud,
  hoverPad: null,
  buildType: "pulse",
  carryingHero: false,
  setScreen: (screen) => set({ screen }),
  setPreview: (preview) => {
    if (get().preview === preview) return;
    set({ preview });
  },
  openHelp: () => set({ helpFrom: get().screen, screen: "help" }),
  openSettings: () => set({ settingsFrom: get().screen, screen: "settings" }),
  openStudio: () => {
    const { screen, studioFrom } = get();
    if (screen === "studio") {
      set({ screen: studioFrom === "studio" ? "title" : studioFrom });
      return;
    }
    audio.ui();
    set({ studioFrom: screen === "playing" ? "paused" : screen, screen: "studio" });
  },
  setStudioId: (studioId) => {
    if (get().studioId === studioId) return;
    set({ studioId, studioVariant: 3, studioFit: get().studioFit + 1 });
  },
  setStudioVariant: (studioVariant) => set({ studioVariant }),
  toggleStudioSpin: () => set({ studioSpin: !get().studioSpin }),
  fitStudio: () => set({ studioFit: get().studioFit + 1, studioSpin: false }),
  closeOverlay: () => {
    const { screen, helpFrom, settingsFrom, studioFrom, loadoutFrom } = get();
    if (screen === "help") set({ screen: helpFrom });
    else if (screen === "settings") set({ screen: settingsFrom });
    else if (screen === "studio") set({ screen: studioFrom === "studio" ? "title" : studioFrom });
    else if (screen === "loadout") set({ screen: loadoutFrom === "loadout" ? "briefing" : loadoutFrom });
  },
  startHeroSelect: (id) => {
    audio.ui();
    set({ routeFocus: undefined, mapId: id, preview: id, stage: 0, screen: "strata", previewHero: get().heroSave.last });
  },
  pickStage: (stage) => {
    const id = get().mapId;
    if (!id || !stageOpen(id, stage, get().stageClear)) return;
    audio.ui();
    set({ routeFocus: stage, stage, screen: "hero" });
  },
  setPreviewHero: (previewHero) => {
    if (get().previewHero === previewHero) return;
    set({ previewHero });
  },
  confirmHero: (id) => {
    audio.ui();
    const heroSave = { ...get().heroSave, last: id };
    saveHero(heroSave);
    set({ heroId: id, previewHero: id, heroSave, screen: "briefing" });
  },
  startBriefing: (id) => {
    audio.ui();
    set({ mapId: id, preview: id, screen: "briefing" });
  },
  openLoadout: () => {
    const { screen } = get();
    audio.ui();
    if (screen === "loadout") {
      get().closeOverlay();
      return;
    }
    set({ loadoutFrom: screen === "playing" ? "paused" : screen, screen: "loadout" });
  },
  equipItem: (id) => {
    const { heroSave, previewHero, heroId } = get();
    const who = heroId ?? previewHero;
    if (!heroSave.owned.includes(id)) return;
    const item = ITEMS[id];
    if (!item || item.hero !== who) return;
    const nextLoad = { ...heroSave.loadouts[who], [item.slot]: id };
    const next = { ...heroSave, last: who, loadouts: { ...heroSave.loadouts, [who]: nextLoad } };
    saveHero(next);
    set({ heroSave: next });
    if (engine.hero.id === who) engine.applyHeroGear(nextLoad);
    audio.ui();
  },
  unequipSlot: (slot) => {
    const { heroSave, previewHero, heroId } = get();
    const who = heroId ?? previewHero;
    const nextLoad = { ...heroSave.loadouts[who], [slot]: null };
    const next = { ...heroSave, last: who, loadouts: { ...heroSave.loadouts, [who]: nextLoad } };
    saveHero(next);
    set({ heroSave: next });
    if (engine.hero.id === who) engine.applyHeroGear(nextLoad);
    audio.ui();
  },
  setBaseClass: (baseClass) => {
    saveBase(baseClass);
    set({ baseClass });
    audio.ui();
  },
  buyAddon: (id) => {
    const ok = engine.buyBaseAddon(id);
    if (ok) audio.ui();
    else audio.deny();
    get().syncHud();
  },
  dropIn: () => {
    const id = get().mapId;
    const heroId = get().heroId ?? get().heroSave.last;
    if (!id) return;
    const stage = stageOpen(id, get().stage, get().stageClear) ? get().stage : 0;
    const base = get().baseClass ?? worldBase(id);
    engine.load(id, heroId, get().heroSave.loadouts[heroId], base, stage);
    audio.wave();
    set({
      screen: "playing",
      heroId,
      buildType: engine.buildType,
      carryingHero: false,
      hud: snapHud(),
    });
  },
  abortToSelect: () => {
    const id = get().mapId;
    let completed = get().completed;
    let heroSave = get().heroSave;
    let stageClear = get().stageClear;
    if (id && engine.breach && engine.wave > 0) {
      const s = recordResult(id, engine.stage, engine.wave, engine.lives, false);
      completed = s.completed;
      heroSave = s.hero;
      stageClear = s.stageClear;
    }
    engine.phase = "idle";
    engine.carryingHero = false;
    set({ screen: "select", mapId: null, hud: emptyHud, carryingHero: false, completed, heroSave, stageClear });
  },
  pause: () => {
    if (get().screen === "playing") set({ screen: "paused" });
  },
  resume: () => {
    if (get().screen === "paused") set({ screen: "playing" });
  },
  syncHud: () => {
    const next = snapHud();
    const cur = get().hud;
    if (
      next.gold === cur.gold &&
      next.lives === cur.lives &&
      next.wave === cur.wave &&
      next.phase === cur.phase &&
      next.event === cur.event &&
      next.selectedId === cur.selectedId &&
      next.kills === cur.kills &&
      next.towers === cur.towers &&
      next.spawnGen === cur.spawnGen &&
      next.speed === cur.speed &&
      next.autoWave === cur.autoWave &&
      Math.ceil(next.surgeCd) === Math.ceil(cur.surgeCd) &&
      Math.ceil(next.overclockCd) === Math.ceil(cur.overclockCd) &&
      next.overclockOn === cur.overclockOn &&
      next.combo === cur.combo &&
      next.living === cur.living &&
      next.remaining === cur.remaining &&
      next.waveSize === cur.waveSize &&
      next.bonus === cur.bonus &&
      Math.ceil(next.earlyLeft) === Math.ceil(cur.earlyLeft) &&
      next.lineOn === cur.lineOn &&
      next.painted === cur.painted &&
      next.skyHeld === cur.skyHeld &&
      next.leaked === cur.leaked &&
      next.denyGen === cur.denyGen &&
      next.rankGen === cur.rankGen &&
      next.orders === cur.orders &&
      next.placeGen === cur.placeGen &&
      next.heroId === cur.heroId &&
      next.heroKills === cur.heroKills &&
      next.heroChain === cur.heroChain &&
      next.heroBrand === cur.heroBrand &&
      next.threat === cur.threat &&
      next.coreHot === cur.coreHot &&
      next.hold === cur.hold &&
      next.holdArmed === cur.holdArmed &&
      next.breach === cur.breach &&
      next.baseClass === cur.baseClass &&
      next.basePlate === cur.basePlate &&
      next.baseSnare === cur.baseSnare &&
      next.baseGun === cur.baseGun &&
      next.baseMantle === cur.baseMantle &&
      next.mantleReady === cur.mantleReady &&
      next.charterGen === cur.charterGen &&
      next.disrupt === cur.disrupt &&
      next.airborne === cur.airborne &&
      next.exposed === cur.exposed &&
      next.canRecharge === cur.canRecharge &&
      next.stasis === cur.stasis &&
      next.heroArtCd.every((v, i) => Math.ceil(v) === Math.ceil(cur.heroArtCd[i])) &&
      Math.ceil(next.autoIn * 10) === Math.ceil(cur.autoIn * 10)
    ) {
      return;
    }
    const screen = get().screen;
    let s = screen;
    if (next.phase === "won" && screen === "playing") s = "won";
    if (next.phase === "lost" && screen === "playing") s = "lost";
    set({ hud: next, screen: s, buildType: engine.buildType, carryingHero: engine.carryingHero });
  },
  patchSettings: (p) => {
    const cur = get().settings;
    const settings = { ...cur, ...p, keys: { ...cur.keys, ...p.keys } };
    set({ settings });
    saveSettings(settings);
    audio.setVolumes(settings);
  },
  noteResult: (won) => {
    const id = get().mapId;
    if (!id) return;
    const s = recordResult(id, engine.stage, engine.wave, engine.lives, won);
    set({ completed: s.completed, heroSave: s.hero, stageClear: s.stageClear });
    if (won) audio.win();
    else audio.lose();
  },
  keepHolding: () => {
    if (!engine.openBreach()) return;
    audio.wave();
    set({ screen: "playing" });
    get().syncHud();
  },
}));

function snapHud(): HudSnap {
  return {
    gold: engine.gold,
    lives: engine.lives,
    maxLives: engine.maxLives(),
    wave: engine.wave,
    waveTotal: engine.map.waves.length,
    phase: engine.phase,
    kills: engine.kills,
    event: engine.lastEvent,
    selectedId: engine.selectedTower,
    towers: engine.towers.length,
    spawnGen: engine.spawnGen,
    speed: engine.speed,
    autoWave: engine.autoWave,
    surgeCd: engine.surgeCd,
    overclockCd: engine.overclockCd,
    overclockOn: engine.time < engine.overclockUntil,
    combo: engine.time < engine.comboUntil ? engine.combo : 0,
    living: engine.livingCount(),
    remaining: Math.max(0, engine.spawnQueue.length - engine.spawnI) + engine.livingCount(),
    waveSize: engine.spawnQueue.length,
    bonus: engine.earlyBonus(),
    earlyLeft: engine.earlyLeft(),
    lineOn: engine.lineReady(),
    painted: engine.paintedCount(),
    skyHeld: engine.skyHeld(),
    leaked: engine.leaked,
    autoIn:
      engine.autoWave && engine.selectedTower == null && !engine.keepOpen && !engine.ordersOpen && !engine.planning && engine.stopBefore !== engine.wave + 1 && !engine.offer &&
      engine.phase === "build" &&
      engine.wave > 0 &&
      (engine.breach || engine.wave < engine.map.waves.length)
        ? Math.max(0, AUTO_WAVE_DELAY - engine.autoT)
        : -1,
    denyGen: engine.denyGen,
    rankGen: engine.rankGen,
    orders: engine.orders,
    placeGen: engine.placeGen,
    heroId: engine.hero.id,
    heroArtCd: [...engine.hero.artCd],
    heroArtMax: [...engine.hero.artMax],
    heroKills: engine.hero.kills,
    heroChain: engine.time <= engine.hero.chainUntil ? engine.hero.chain : 0,
    heroBrand: engine.time <= engine.hero.focusUntil ? engine.hero.focusHits : 0,
    threat: engine.threatLine(),
    coreHot: engine.coreContact(),
    hold: engine.holdActive,
    holdArmed: engine.pendingHold,
    breach: engine.breach,
    baseClass: engine.baseClass,
    basePlate: engine.basePlate,
    baseSnare: engine.baseSnare,
    baseGun: engine.baseGun,
    baseMantle: engine.baseMantle,
    mantleReady: engine.mantleReady,
    charterGen: engine.charterGen,
    disrupt: Math.max(0, Math.ceil(engine.disruptUntil - engine.time)),
    airborne: engine.enemies.reduce((n,e)=>n+Number(e.alive && e.flying),0),
    exposed: Math.max(0, Math.ceil(engine.exposedUntil-engine.time)),
    canRecharge: engine.canRecharge(),
    stasis: Math.max(0, Math.ceil(engine.stasisUntil - engine.time)),
  };
}

/** First-run defaults taken from the device. Explicit settings always win afterwards. */
export function applyEnvironmentDefaults() {
  if (typeof window === "undefined") return;
  const narrow = window.innerWidth < 720;
  const saveNow = loadSave();
  if (narrow && saveNow.settings.quality === "high" && !localStorage.getItem("nexus-ward-qset")) {
    useGameStore.getState().patchSettings({ quality: "low" });
    localStorage.setItem("nexus-ward-qset", "1");
  }
  const calmed = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (calmed && saveNow.settings.shake && !localStorage.getItem("nexus-ward-shakeset")) {
    useGameStore.getState().patchSettings({ shake: false });
    localStorage.setItem("nexus-ward-shakeset", "1");
  }
}
