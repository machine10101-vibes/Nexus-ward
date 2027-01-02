import {Arsenal, Packs, WaveIndex, Workshop} from "./Arsenal";
import {KITS} from "@/game/arsenal";
import {TowerCard, PlacementGuide} from "./FireControl";
import {Foundry, CharterBoard} from "./Foundry";
import {MODULES} from "@/game/foundry";
import { DIRECTIVES } from "@/game/directives";
import { CommandPanel } from "./WardenPanels";
import { sentinelFor, isSentinel } from "@/game/sentinels";
import { hunterFor, isHunter } from "@/game/hunters";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, Crosshair,
  FastForward,
  Move,
  Minus,
  Pause,
  Play,
  Radio,
  CircleDot,
  Bomb,
  Spline,
  Radar,
  Shield,
  Target,
  Snowflake,
  Sparkles,
  Sword,
  Waves,
  Zap,
} from "lucide-react";
import {
  BASES,
  ENEMIES,
  enemyTraitTag,
  OVERCLOCK_CD,
  PLANET_THEME,
  SURGE_CD,
  TOWERS,
  TOWER_ORDER,
} from "@/game/config";
import { HEROES } from "@/game/heroes";
import { formatKey } from "@/game/save";
import { engine, STREAK_PAY } from "@/game/engine";
import { STAGE_RANK, stageOf } from "@/game/stages";
import { CHARTERS } from "@/game/charters";
import { useGameStore } from "@/game/store";
import { audio } from "@/game/audio";
import type { HeroId, TowerId } from "@/game/types";
import { cn } from "@/lib/utils";

const ICONS: Record<TowerId, typeof Zap> = {
  pulse: Crosshair,
  arc: Zap,
  frost: Snowflake,
  tesla: Radio,
  rail: Minus,
  flak: Bomb,
  bore: CircleDot,
  lash: Spline,
  pylon: Radar,
  mark: Target,
};

export function Hud() {
  const hud = useGameStore((s) => s.hud);
  const buildType = useGameStore((s) => s.buildType);
  const carryingHero = useGameStore((s) => s.carryingHero);
  const screen = useGameStore((s) => s.screen);
  const leakPulse = usePulse(hud.leaked);
  if (screen !== "playing") return null;
  const selected = engine.getSelected();
  const canWave = hud.phase === "build" && (hud.breach || hud.wave < hud.waveTotal);
  const corePct = hud.maxLives ? hud.lives / hud.maxLives : 1;
  const preview = engine.nextWaveGroups();
  const waveN = hud.breach
    ? hud.wave + (hud.phase === "build" ? 1 : 0)
    : Math.min(hud.wave + (hud.phase === "build" ? 1 : 0), hud.waveTotal);
  const wavePct = hud.phase === "combat" && hud.waveSize > 0 ? 1 - hud.remaining / hud.waveSize : 0;
  const critical = corePct <= 0.25;
  const theme = PLANET_THEME[engine.map.id];

  return (
    <div className="battle-hud pointer-events-none absolute inset-0 z-10 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
      <HudFrame critical={critical} leak={leakPulse} />

      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <div className="hud-panel flex shrink-0 items-center gap-2 px-2.5 py-2 sm:gap-3 sm:px-3">
          <CoreRing pct={corePct} lives={hud.lives} leak={leakPulse} />
          <span className="h-9 w-px bg-border" />
          <StatBlock label="credits" value={hud.gold} />
          {hud.phase === "combat" ? (
            <>
              <span className="hidden h-9 w-px bg-border sm:block" />
              <div className="hidden min-w-10 flex-col sm:flex">
                <TickNum value={hud.kills} className="font-display text-lg leading-none" />
                <span className="hud-label mt-1.5">kills</span>
              </div>
            </>
          ) : null}
          {hud.combo >= 2 ? (
            <>
              <span className="hidden h-9 w-px bg-border sm:block" />
              <div className="hidden min-w-10 flex-col sm:flex">
                <span className="font-display text-lg tabular-nums leading-none text-accent">×{hud.combo}</span>
                <span className="hud-label mt-1.5">combo</span>
              </div>
            </>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 justify-center">
          <div className="battle-phase hud-panel w-full max-w-56 px-2 py-2 text-center sm:min-w-40 sm:px-4">
            <div className="flex items-center justify-center gap-2">
              <span className="size-1.5 rounded-full" style={{ background: theme.core }} />
              <p className="hud-label">{engine.map.name}</p>
              <p className="hud-label text-accent">{STAGE_RANK[engine.stage]}</p>
            </div>
            <p className="mt-1 font-display text-2xs uppercase tracking-label text-fg/80">
              {stageOf(engine.map.id, engine.stage).name}
            </p>
            <div className="mt-1.5 flex items-center justify-center gap-1.5 whitespace-nowrap sm:gap-2">
              <span className={cn("phase-dot", hud.phase === "combat" && "phase-dot-hot")} />
              <p className="font-display text-2xs uppercase tracking-label text-muted">
                {hud.phase === "combat" ? "Incursion" : "Build"}
              </p>
              <p className="font-display text-sm tabular-nums leading-none tracking-display text-fg">
                {waveN}
                {hud.breach ? (
                  <span className="text-accent"> breach</span>
                ) : (
                  <span className="text-muted"> / {hud.waveTotal}</span>
                )}
              </p>
            </div>
            <p className="mt-1 font-display text-2xs uppercase tracking-label" style={{ color: BASES[hud.baseClass].color }}>
              {BASES[hud.baseClass].keep}
            </p>
            {engine.activePathCount() > 1 ? (
              <p className="mt-1 font-display text-2xs uppercase tracking-label text-accent">
                {engine.activePathCount()} gates
              </p>
            ) : null}
            <span className="mx-auto mt-2 block h-1 w-full max-w-32 overflow-hidden rounded-full bg-surface-2">
              <span
                className="block h-full rounded-full bg-accent transition-[width] duration-[var(--motion-fast)] ease-[var(--ease-smooth-out)]"
                style={{
                  width: `${Math.max(
                    4,
                    (hud.phase === "combat"
                      ? wavePct
                      : hud.breach
                        ? ((((waveN - hud.waveTotal - 1) % 4) + 4) % 4 + 1) / 4
                        : hud.wave / Math.max(1, hud.waveTotal)) * 100,
                  )}%`,
                }}
              />
            </span>
          </div>
        </div>

        <div className="pointer-events-auto hud-panel flex shrink-0 items-center p-1.5 sm:p-2">
          <button className="sm:hidden size-10" aria-label="Cycle speed" onClick={() => { engine.cycleSpeed(); useGameStore.getState().syncHud(); }}>{hud.speed}×</button>
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => {
                engine.setSpeed(n);
                audio.ui();
                useGameStore.getState().syncHud();
              }}
              className={cn(
                "hidden h-11 min-w-11 items-center justify-center rounded-lg font-display text-xs tabular-nums transition-colors duration-[var(--motion-quick)] sm:inline-flex",
                hud.speed === n ? "bg-accent text-accent-fg" : "text-muted hover:text-fg",
              )}
            >
              {n}×
            </button>
          ))}
          <button
            type="button"
            className="flex size-11 items-center justify-center rounded-lg text-fg transition-colors duration-[var(--motion-quick)] hover:bg-surface-2"
            onClick={() => useGameStore.getState().pause()}
            aria-label="Pause"
          >
            <Pause className="size-4" />
          </button>
        </div>
      </div>

      {/* Below the corner panels rather than between them, so narrow screens keep it legible. */}
      <div className="battle-events mt-2 flex flex-col items-center gap-2">
        <WaveChips groups={preview} combat={hud.phase === "combat"} remaining={hud.remaining} />
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {engine.modules.map(id => <StatusChip key={id}>{MODULES[id].name}
            {id === "mender" ? " "+engine.menderStreak+"/3" : hud.phase==="combat" && ((id==="broker" && engine.brokerPaid)||(id==="reprisal" && engine.reprisalSpent)) ? " ✓" : ""}
          </StatusChip>)}
          {hud.coreHot ? <StatusChip alert>Base contact</StatusChip> : null}
          {hud.phase !== "build" && hud.basePlate > 0 ? <StatusChip>Plate {hud.basePlate}</StatusChip> : null}
          {hud.phase !== "build" && hud.baseSnare > 0 ? <StatusChip>Snare {hud.baseSnare}</StatusChip> : null}
          {hud.phase !== "build" && hud.baseGun > 0 ? <StatusChip>Spire {hud.baseGun}</StatusChip> : null}
          {hud.baseMantle > 0 ? (
            <StatusChip muted={!hud.mantleReady}>{hud.mantleReady ? "Mantle" : "Mantle open"}</StatusChip>
          ) : null}
          {hud.threat ? <StatusChip>{hud.threat}</StatusChip> : null}
          {hud.hold ? <StatusChip>Hold · +18%</StatusChip> : hud.holdArmed ? <StatusChip>Hold armed</StatusChip> : null}
          {engine.charters.length > 0 ? (
            <StatusChip>{engine.charters.map((id) => CHARTERS[id].name).join(" · ")}</StatusChip>
          ) : null}
          {hud.lineOn ? <StatusChip>Line ready</StatusChip> : null}
          {hud.painted > 0 ? <StatusChip>Painted {hud.painted}</StatusChip> : null}
          {hud.skyHeld ? <StatusChip>Sky held</StatusChip> : null}
          {hud.overclockOn ? <StatusChip>Overclock</StatusChip> : null}
          {engine.directive !== "standard" && <StatusChip>{DIRECTIVES[engine.directive].name}{engine.directive==="salvage" ? " +"+engine.salvageCredits+"/15" : ""}</StatusChip>}
          {hud.heroKills > 0 ? <StatusChip>{HEROES[hud.heroId ?? "fighter"].name} · {hud.heroKills}</StatusChip> : null}
          {hud.heroChain > 0 ? <StatusChip>Chain {hud.heroChain}</StatusChip> : null}
          {hud.heroBrand > 0 ? <StatusChip>Brand {hud.heroBrand}</StatusChip> : null}
          {engine.kit && hud.phase==="build" && <StatusChip>{KITS[engine.kit][0]}</StatusChip>}
          {!!hud.exposed && <StatusChip>Revealed · {hud.exposed}s</StatusChip>}
          {hud.phase === "build" && !!engine.stopBefore && <StatusChip>Auto hold · W{engine.stopBefore}{engine.holds.size>1?" +"+(engine.holds.size-1):""}</StatusChip>}
          {engine.barrier && <StatusChip>Barrier +1</StatusChip>}
          {engine.boostedId!==null && <StatusChip>Amplify +30%</StatusChip>}
          {!!hud.disrupt && <StatusChip>Disrupt · {hud.disrupt}s</StatusChip>}
          {hud.autoIn >= 0 ? <StatusChip muted>Auto in {hud.autoIn.toFixed(1)}s</StatusChip> : null}
        </div>
        {hud.phase==="combat" && <aside className="field-census">
          <span>Ground {hud.living-hud.airborne} · Air {hud.airborne} · Incoming {Math.max(0,hud.remaining-hud.living)}</span>
          {engine.kit && <b>{KITS[engine.kit][0]}</b>}
        </aside>}
        {hud.event ? (
          <p className="max-w-full truncate text-center font-mono text-2xs text-muted">{hud.event}</p>
        ) : null}
      </div>

      <div className="absolute inset-x-3 bottom-3 flex flex-col gap-2 sm:inset-x-5 sm:bottom-5">
        {!selected && <Operations key={`${engine.layoutGen}-${hud.phase}-${hud.wave}`}/>}
        {selected ? (
          <div className="pointer-events-auto ml-auto aim-scroll">
            <TowerCard key={selected.id} t={selected} />
          </div>
        ) : null}
        {carryingHero ? (
          <p className="mx-auto rounded-full border border-accent/40 bg-surface/90 px-3 py-1 font-display text-2xs uppercase tracking-label text-accent">
            Drop the warden on open ground · G plant · Esc cancel
          </p>
        ) : buildType && !selected ? <PlacementGuide type={buildType} gold={hud.gold}/> : null}
        <div className="battle-controls flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <Tray buildType={buildType} gold={hud.gold} denyGen={hud.denyGen} />

          <div className="battle-abilities pointer-events-auto hud-panel flex items-center gap-1 self-end p-2 sm:self-auto">
            <AbilityIcon
              label="Surge"
              hint="Q"
              ready={hud.surgeCd <= 0 && hud.phase === "combat" && hud.living > 0}
              cd={hud.surgeCd}
              max={SURGE_CD}
              onClick={() => {
                engine.castSurge();
                useGameStore.getState().syncHud();
              }}
            >
              <Waves className="size-4" />
            </AbilityIcon>
            <AbilityIcon
              label="Overclock"
              hint="E"
              ready={hud.phase==="combat" && hud.overclockCd <= 0}
              cd={hud.overclockCd}
              max={OVERCLOCK_CD}
              hot={hud.overclockOn}
              onClick={() => {
                engine.castOverclock();
                useGameStore.getState().syncHud();
              }}
            >
              <FastForward className="size-4" />
            </AbilityIcon>
            <WardenArts heroId={hud.heroId ?? "fighter"} cds={hud.heroArtCd} max={hud.heroArtMax} />
            <AbilityIcon
              label={carryingHero ? "Plant warden" : "Relocate warden"}
              hint="G"
              ready
              cd={0}
              max={1}
              hot={carryingHero}
              onClick={() => {
                if (engine.carryingHero) {
                  const ghost = engine.heroGhost;
                  if (ghost) engine.dropHero(ghost.x, ghost.z);
                  else engine.cancelCarry();
                } else {
                  engine.pickUpHero();
                }
                useGameStore.setState({ carryingHero: engine.carryingHero, buildType: engine.buildType });
                useGameStore.getState().syncHud();
              }}
            >
              <Move className="size-4" />
            </AbilityIcon>
            {canWave ? (
              <button
                type="button"
                aria-label="Deploy wave"
                onClick={() => {
                  engine.startWave();
                  audio.wave();
                  useGameStore.getState().syncHud();
                }}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-fg pl-3.5 pr-2.5 font-display text-sm text-bg transition-transform duration-[var(--motion-quick)] ease-[var(--ease-smooth-out)] active:scale-[0.96]"
              >
                <Play className="size-4 translate-x-px" />
                <span className="hidden sm:inline">
                  {hud.breach ? "Deploy breach" : hud.wave === 0 ? "Deploy" : "Deploy wave"}
                </span>
                {hud.bonus > 0 ? (
                  <span className="rounded-md bg-bg/12 px-1.5 py-0.5 font-mono text-2xs tabular-nums">
                    +<TickNum value={hud.bonus} />
                    {hud.earlyLeft > 0 ? <span> · {Math.ceil(hud.earlyLeft)}s</span> : null}
                  </span>
                ) : (
                  <span className="sm:hidden">Go</span>
                )}
              </button>
            ) : hud.phase === "combat" ? (
              <div className="flex h-11 min-w-16 flex-col items-center justify-center px-3">
                <span className="font-display text-sm tabular-nums leading-none">{hud.living}</span>
                <span className="hud-label mt-1">live</span>
              </div>
            ) : null}
            <button
              type="button"
              title="Auto-incursion (A)"
              onClick={() => {
                engine.toggleAutoWave();
                audio.ui();
                useGameStore.getState().syncHud();
              }}
              className={cn(
                "hidden h-11 min-w-11 items-center justify-center rounded-lg font-display text-2xs uppercase tracking-label transition-colors duration-[var(--motion-quick)] sm:inline-flex",
                hud.autoWave ? "bg-accent text-accent-fg" : "text-muted hover:text-fg",
              )}
            >
              Auto
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Tray({ buildType, gold, denyGen }: { buildType: TowerId | null; gold: number; denyGen: number }) {
  const denied = useRef(0);
  const [flash, setFlash] = useState<TowerId | null>(null);
  useEffect(() => {
    if (denyGen === denied.current) return;
    denied.current = denyGen;
    setFlash(engine.denyType);
    const t = window.setTimeout(() => setFlash(null), 320);
    return () => window.clearTimeout(t);
  }, [denyGen]);

  return (
    <div className="battery-tray min-w-0 pointer-events-auto hud-panel flex gap-1 overflow-x-auto p-2 sm:w-auto">
      {TOWER_ORDER.map((id, i) => {
        const d = TOWERS[id];
        const Icon = ICONS[id];
        const on = buildType === id;
        const afford = gold >= d.cost;
        return (
          <button
            key={id}
            type="button"
            title={`${d.name} — ${d.desc} · key ${id === "mark" ? "0" : i + 1}`}
            onClick={() => {
              const next = on ? null : id;
              engine.setBuildType(next);
              useGameStore.setState({ buildType: next });
              useGameStore.getState().syncHud();
              audio.ui();
            }}
            className={cn(
              "relative flex min-h-11 min-w-16 flex-1 flex-col items-center gap-1 overflow-hidden rounded-lg px-2.5 py-2 transition-colors duration-[var(--motion-quick)] sm:flex-none",
              on ? "bg-accent text-accent-fg" : afford ? "text-fg hover:bg-surface-2" : "text-subtle",
            )}
          >
            <span
              className="absolute inset-x-0 top-0 h-0.5"
              style={{ background: on ? "var(--color-accent-fg)" : d.color, opacity: afford || on ? 1 : 0.35 }}
            />
            <span className="relative mt-0.5">
              <Icon className="size-4" />
            </span>
            <span className="font-display text-2xs uppercase tracking-label">{d.short}</span>
            <span
              className={cn(
                "flex items-center gap-1.5 font-mono text-2xs tabular-nums",
                flash === id && "hud-cost-deny",
              )}
            >
              {d.cost}
              <span className={cn("text-subtle", on && "text-accent-fg/70")}>{id === "mark" ? 0 : i + 1}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function HudFrame({ critical, leak }: { critical: boolean; leak: boolean }) {
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-2 sm:inset-3",
        critical && "hud-critical",
        leak && "hud-leak",
      )}
    >
      <span className="hud-corner hud-corner-tl" />
      <span className="hud-corner hud-corner-tr" />
      <span className="hud-corner hud-corner-bl" />
      <span className="hud-corner hud-corner-br" />
    </div>
  );
}

/** True for a short beat after `value` grows — used for one-shot HUD punches. */
function usePulse(value: number, ms = 420) {
  const prev = useRef(value);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (value <= prev.current) {
      prev.current = value;
      return;
    }
    prev.current = value;
    setOn(true);
    const t = window.setTimeout(() => setOn(false), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return on;
}

function StatBlock({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex min-w-12 flex-col">
      <TickNum value={value} className="font-display text-lg leading-none" />
      <span className="hud-label mt-1.5">{label}</span>
    </div>
  );
}

function TickNum({ value, className }: { value: number; className?: string }) {
  const prev = useRef(value);
  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value;
    setPop(true);
    const t = window.setTimeout(() => setPop(false), 180);
    return () => window.clearTimeout(t);
  }, [value]);
  return <span className={cn("tabular-nums", pop && "hud-num-pop", className)}>{value}</span>;
}

function CoreRing({ pct, lives, leak }: { pct: number; lives: number; leak: boolean }) {
  const r = 14;
  const c = 2 * Math.PI * r;
  const dash = Math.max(0.08, pct) * c;
  const critical = pct <= 0.25;
  return (
    <div className="flex items-center gap-2.5">
      <svg className={cn("size-10 -rotate-90", leak && "hud-core-hit")} viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-surface-2)" strokeWidth="3.5" />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke={critical || leak ? "var(--color-danger)" : "var(--color-ok)"}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
        />
        <circle cx="18" cy="18" r="5" fill="var(--color-surface-2)" />
        <circle
          cx="18"
          cy="18"
          r="3"
          fill={critical || leak ? "var(--color-danger)" : "var(--color-ok)"}
          style={critical ? { animation: "core-warn 1.2s ease-in-out infinite" } : undefined}
        />
      </svg>
      <div className="flex flex-col">
        <TickNum
          value={lives}
          className={cn("font-display text-lg leading-none", critical ? "text-danger" : "text-fg")}
        />
        <span className="hud-label mt-1.5">base</span>
      </div>
    </div>
  );
}

function Operations() {
  const hud = useGameStore(s => s.hud);
  const [tab, setTab] = useState<"keep" | "charter" | "scout" | "shop" | "arsenal" | "orders" | null>(null);
  const guard = sentinelFor(engine.map.id,engine.stage);
  const building = hud.phase === "build";
  const [page, setPage] = useState(0);
  useEffect(()=>{
    engine.planning = building && (tab==="shop" || tab==="scout" || tab==="arsenal");
    useGameStore.getState().syncHud();
    return ()=>{engine.planning = false};
  },[building,tab]);
  const from = hud.wave + page * 3;
  const nextGuard = guard?.waves.find(n => n > hud.wave);
  const waveEntry = useRef<HTMLDivElement>(null);
  const hunter = !engine.breach && hunterFor(engine.map.id,engine.stage);
  const act = (ok: boolean) => {
    if (ok) audio.ui();
    useGameStore.getState().syncHud();
  };
  const air = engine.towers.filter(t => TOWERS[t.type].hitsFlying).length;
  const ground = engine.towers.filter(t => !TOWERS[t.type].airOnly).length;
  const toggle = (id: typeof tab) => setTab(tab === id ? null : id);
  return (
    <div className="ops" data-expanded={tab != null}>
      {tab === "orders" && building && <CommandPanel/>}
      {tab === "charter" && engine.offer && <CharterBoard options={engine.offer}/>}
      {tab==="shop" && <Workshop act={act}/>}
      {tab==="arsenal" && <Arsenal act={act}/>}
      {tab === "keep" && building && <Foundry/>}
      {tab === "scout" && <div className="ops-panel recon">
        <div className="scout-nav">
          <button aria-label="Previous waves" disabled={!page} onClick={()=>setPage(page-1)}><ArrowLeft size={16}/></button>
          <b>Waves {from+1}–{engine.breach?from+3:Math.min(hud.waveTotal,from+3)}</b>
          <button aria-label="Next waves" disabled={!engine.breach && from+3 >= hud.waveTotal} onClick={()=>setPage(page+1)}><ArrowRight size={16}/></button>
          <span>Coverage · {ground} ground · {air} air</span>
        </div>
        <WaveIndex wave={hud.wave} page={page} jump={n=>{
          setPage(n);
          requestAnimationFrame(()=>document.querySelector(".recon .scout-row")?.scrollIntoView({block:"center"}));
        }}/>
        {guard && nextGuard && !engine.breach && <div className="guard-scan"><b style={{color:guard.tint}}>{guard.name} · {guard.flying?"Air":"Ground"}</b><span>{guard.counter}</span>
          <button onClick={()=>{
            setPage(Math.floor((nextGuard - hud.wave - 1) / 3));
            requestAnimationFrame(() => waveEntry.current?.scrollIntoView({block: "end"}));
          }}>Jump to W{nextGuard}</button>
        </div>}
        {hunter && <div className="scout-lure">
          <div><b style={{color:hunter.tint}}>{hunter.name} · {engine.samples} samples</b>
            <p>{hunter.counter}</p><p>3 samples per Disrupt · breaks shields and pauses timed skills for 5s</p></div>
          <button disabled={!!engine.lureWave && engine.lureWave<=hud.wave} onClick={()=>{setPage(0);act(engine.lureWave?engine.cancelLure():engine.lure());}}>
            {engine.lureWave ? (engine.lureWave>hud.wave?"Cancel W":"Used W")+engine.lureWave : "Lure +2 on W"+(hud.wave+1)}
            <small>+40 cr if clean · once</small>
          </button>
        </div>}
        {[from,from+1,from+2].map(i => {
          const groups = engine.nextWaveGroups(i);
          if (!groups.length) return null;
          const sky = groups.reduce((n,g) => n + (ENEMIES[g.enemy].flying ? g.count : 0),0);
          const total = groups.reduce((n,g) => n + g.count,0);
          return <div key={i} ref={i + 1 === nextGuard ? waveEntry : null} className="scout-row">
            <button className="wave-pin" aria-pressed={engine.holds.has(i+1)} onClick={()=>act(engine.pinWave(i+1))}>
              {engine.holds.has(i+1) ? "Unpin" : "Hold Auto"}
            </button>
            <b>Wave {i+1} · {engine.pathCountForIndex(i)} {engine.pathCountForIndex(i) === 1 ? "gate" : "gates"} · {total-sky} ground · {sky} air</b>
            <div className="lane-bar"><i style={{width: ((total-sky)*100/total)+"%"}}/></div>
            {sky > 0 && !air && <p className="text-amber-200">No anti-air tower · try Flak or Rail</p>}
            {total > sky && !ground && <p className="text-amber-200">No ground tower · try Pulse or Rail</p>}
            {!!engine.bounty(i) && <p className="text-accent">No leaks · +{engine.bounty(i)} extra credits</p>}
            <Packs groups={groups} index={i}/>
          </div>;
        })}
        <div className="text-xs text-accent">★ Boss on timeline, elite in pack · Every 3 clean waves in a row pays +{STREAK_PAY}</div>
      </div>}
      <div className="ops-row">
        {building && engine.offer && <button className="ops-offer" aria-expanded={tab === "charter"} onClick={() => toggle("charter")}>{hud.autoWave ? "Auto held · " : ""}Charter</button>}
        {building && <button className="command-btn" aria-expanded={tab === "orders"} onClick={()=>toggle("orders")}>Warden</button>}
        {building && <button aria-expanded={tab === "keep"} onClick={() => toggle("keep")}>Keep</button>}
        {building && <button aria-expanded={tab === "scout"} onClick={() => toggle("scout")}>Scout</button>}
        {building && <button className="arsenal-open" aria-expanded={tab==="arsenal"} onClick={()=>toggle("arsenal")}>Arsenal{engine.kit?" ✓":""}</button>}
        {guard && building && <button className="workshop-open" aria-expanded={tab==="shop"} onClick={()=>toggle("shop")}><b>Workshop</b> · {engine.cells}</button>}
        {!building && engine.cells>0 && <button className="expose-btn" disabled={!hud.living || !!hud.exposed} onClick={()=>act(engine.workshop("expose"))}>Expose {hud.exposed ? hud.exposed+"s" : "×"+engine.cells}</button>}
        {!building && engine.samples >= 3 && <button className="disrupt-btn" disabled={!!hud.disrupt || !hud.living} onClick={()=>act(engine.disrupt())}>Disrupt ×{Math.floor(engine.samples/3)}</button>}
        {!building && engine.reserveReady && <button title="Reset Surge and Overclock and clear sap once per run" disabled={!hud.canRecharge} onClick={() => act(engine.recharge())}>Recharge ×1</button>}
        {!building && <button title="Halve movement and delay mobility skills for 5s except slow-proof hosts" disabled={!hud.living || !engine.stasisCharges || !!hud.stasis} onClick={() => act(engine.castStasis())}>
          Stasis · {hud.stasis ? `${hud.stasis}s` : `×${engine.stasisCharges}`}
        </button>}
        <button className="sm:hidden" aria-pressed={hud.autoWave} onClick={() => {engine.toggleAutoWave(); act(true);}}>Auto</button>
        <span title="Clean streak">★ {engine.streak % 3}/3</span>
      </div>
    </div>
  );
}

function StatusChip({ children, muted, alert }: { children: ReactNode; muted?: boolean; alert?: boolean }) {
  return (
    <span
      className={cn(
        "rounded-full border bg-surface/90 px-2.5 py-0.5 font-display text-2xs uppercase tracking-label tabular-nums",
        alert ? "border-[#c45c5c]/70 text-[#e7b2b2]" : "border-border",
        muted ? "text-muted" : alert ? "" : "text-accent",
      )}
    >
      {children}
    </span>
  );
}

function WardenArts({
  heroId,
  cds,
  max,
}: {
  heroId: HeroId;
  cds: [number, number, number];
  max: [number, number, number];
}) {
  const keys = useGameStore((s) => s.settings.keys);
  const binds = [keys.art1, keys.art2, keys.art3] as const;
  return (
    <>
      {([0, 1, 2] as const).map((slot) => {
        const art = HEROES[heroId].arts[slot];
        const Icon = slot === 0 ? Sword : slot === 1 ? (heroId === "fighter" ? Shield : heroId === "ranger" ? Minus : Sparkles) : Zap;
        return (
          <AbilityIcon
            key={slot}
            label={art.name}
            hint={formatKey(binds[slot])}
            ready={engine.phase==="combat" && !engine.carryingHero && cds[slot] <= 0}
            cd={cds[slot]}
            max={max[slot]}
            onClick={() => {
              engine.castHeroAbility(slot);
              useGameStore.getState().syncHud();
            }}
          >
            <Icon className="size-4" />
          </AbilityIcon>
        );
      })}
    </>
  );
}

function AbilityIcon({
  label,
  hint,
  ready,
  cd,
  max,
  hot,
  onClick,
  children,
}: {
  label: string;
  hint: string;
  ready: boolean;
  cd: number;
  max: number;
  hot?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const remain = Math.max(0, Math.min(1, 1 - cd / max));
  const r = 15;
  const circ = 2 * Math.PI * r;
  return (
    <button
      type="button"
      disabled={!ready && !hot}
      title={`${label} (${hint})`}
      aria-label={label}
      onClick={() => {
        onClick();
        audio.ui();
      }}
      className={cn(
        "relative flex size-11 items-center justify-center rounded-lg transition-colors duration-[var(--motion-quick)]",
        hot ? "bg-accent text-accent-fg" : ready ? "text-fg hover:bg-surface-2" : "text-subtle",
      )}
    >
      {!ready && !hot ? (
        <svg className="pointer-events-none absolute inset-0 size-full -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r={r}
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth="2"
            strokeDasharray={`${remain * circ} ${circ}`}
          />
        </svg>
      ) : null}
      {children}
      {!ready && cd > 0 ? (
        <span className="absolute -bottom-0.5 font-mono text-2xs tabular-nums text-muted">{Math.ceil(cd)}</span>
      ) : (
        <span className="absolute -bottom-0.5 font-display text-2xs uppercase tracking-label text-subtle">{hint}</span>
      )}
    </button>
  );
}

function WaveChips({
  groups,
  combat,
  remaining,
}: {
  groups: { enemy: import("@/game/types").EnemyId; count: number; elite?: boolean; held?: boolean }[];
  combat: boolean;
  remaining: number;
}) {
  if (!groups.length) return null;
  return (
    <div className="flex max-w-[min(100%,42rem)] flex-wrap items-center justify-center gap-1">
      {groups.map((g, i) => {
        const d = ENEMIES[g.enemy];
        const tag = enemyTraitTag(d);
        return (
          <span
            key={`${g.enemy}${i}`}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface/90 px-2 py-0.5 font-mono text-2xs tabular-nums",
              isSentinel(g.enemy) ? "text-cyan-200 border-cyan-300/50" : isHunter(g.enemy) ? "text-amber-200 border-amber-300/50" : d.boss ? "text-danger" : d.flying ? "text-accent" : "text-muted",
            )}
          >
            <span
              className="size-1.5 rounded-full"
              style={{
                background: d.boss ? "var(--color-danger)" : d.flying ? "var(--color-accent)" : "var(--color-muted)",
              }}
            />
            {d.name} {g.count}
            {d.flying ? <span className="text-subtle">air</span> : null}
            {g.held ? <span className="text-accent">held</span> : null}
            {tag ? <span className="text-subtle">{tag}</span> : null}
            {g.elite ? <span className="text-accent">elite</span> : null}
          </span>
        );
      })}
      {combat ? <span className="shrink-0 font-mono text-2xs tabular-nums text-subtle">{remaining} left</span> : null}
    </div>
  );
}
