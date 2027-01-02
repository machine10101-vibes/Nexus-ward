import { SENTINELS, sentinelFor, isSentinel } from "@/game/sentinels";
import { hunterFor, HUNTERS, isHunter } from "@/game/hunters";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Download, Monitor, Smartphone, Lock, Check, Crosshair, Settings2, Sparkles, Sword } from "lucide-react";
import { MAPS, MAP_ORDER, rollField } from "@/game/maps";
import { STAGE_COUNT, STAGE_RANK, STAGES, gateEvery, stageKey, stageOf, stageOpen } from "@/game/stages";
import { BASES, SKILL_COPY, ENEMIES, TOWERS, towerStats, coverageLabel, inflateSpawnCount, PLANET_THEME, worldBase } from "@/game/config";
import { HEROES, HERO_ORDER, ITEMS, heroStats, itemsForHero } from "@/game/heroes";
import { useGameStore } from "@/game/store";
import { engine, REPAIR_PRICE, STREAK_PAY } from "@/game/engine";
import { audio } from "@/game/audio";
import { DEFAULT_KEYS, RESERVED_CODES, formatKey, loadSave, type ArtBind } from "@/game/save";
import type { BaseClass, ItemSlot, MapId } from "@/game/types";
import { cn } from "@/lib/utils";
import { asset } from "@/lib/asset";
import { STUDIO_CATALOG, studioEntry } from "./studioCatalog";

export function Overlays() {
  const screen = useGameStore((s) => s.screen);
  if (screen === "playing") return null;
  if (screen === "studio") return <StudioOverlay />;
  return (
    <div key={screen} className="absolute inset-0 z-20 overflow-y-auto">
      {screen === "title" && <Title />}
      {screen === "select" && <Select />}
      {screen === "strata" && <Strata />}
      {screen === "hero" && <HeroSelect />}
      {screen === "briefing" && <Briefing />}
      {screen === "loadout" && <Loadout />}
      {screen === "paused" && <Paused />}
      {screen === "won" && <Result won />}
      {screen === "lost" && <Result won={false} />}
      {screen === "help" && <Help />}
      {screen === "settings" && <Settings />}
    </div>
  );
}

function Frame() {
  return (
    <div className="pointer-events-none absolute inset-3 sm:inset-5">
      <span className="hud-corner hud-corner-tl" />
      <span className="hud-corner hud-corner-tr" />
      <span className="hud-corner hud-corner-bl" />
      <span className="hud-corner hud-corner-br" />
    </div>
  );
}

function Shell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="relative flex min-h-full flex-col justify-end bg-gradient-to-t from-bg from-20% via-bg/55 to-transparent px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-16">
      <Frame />
      <div className={cn("mx-auto w-full max-w-xl", className)}>{children}</div>
    </div>
  );
}

const advice = {
  mycelion: "Frost slows the swarm. Add flak before the spores arrive.",
  forge: "Use rails against armor and Tesla spires against drones.",
  aegis: "Cover both lanes. Pair a slowing field with air defense.",
};

function GameDownloads() {
  const client = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).get("client");
  if (client === "android" || client === "windows") {
    return <div className="ward-connected">Nexus Ward · {client === "android" ? "Android" : "Windows"} · Auto-update on</div>;
  }
  return <div className="ward-downloads" aria-label="Download Nexus Ward">
    <a href={asset("/downloads/Nexus-Ward.apk")} download="Nexus-Ward.apk" aria-label="Download Android APK">
      <Smartphone size={20}/><span>Android<small>Download APK</small></span><Download size={15}/>
    </a>
    <a href={asset("/downloads/Nexus-Ward.exe")} download="Nexus-Ward.exe" aria-label="Download Windows EXE">
      <Monitor size={20}/><span>Windows<small>Download EXE · x64</small></span><Download size={15}/>
    </a>
    <small>Online play · Game updates download automatically</small>
  </div>;
}

function Title() {
  const id = useGameStore(s => s.preview);
  const clears = useGameStore(s => s.stageClear);
  const state = useGameStore.getState();
  return (
    <div className="flight-cover">
      <Frame />
      <div className="flight-intro">
        <div className="ward-heading">
          <img src={asset("/brand/ward-192.png")} width="86" height="86" alt="" />
          <div className="flight-label">Orbital defense<br/><strong>3 worlds · 42 levels</strong></div>
        </div>
        <h1>Nexus<br/> Ward</h1>
        <p>Choose your warden. Build your defenses. Hold all four gates.</p>
        <button className="flight-launch" onClick={() => { audio.unlock(); state.setScreen("select"); }}>
          Enter the grid <ArrowRight size={20}/>
        </button>
        <GameDownloads/>
        <div className="flight-links">
          <button onClick={() => { audio.unlock(); state.openHelp(); }}>How to hold</button>
          <button onClick={() => { audio.unlock(); state.openStudio(); }}>Model studio</button>
          <button aria-label="Settings" onClick={() => { audio.unlock(); state.openSettings(); }}><Settings2 size={19}/></button>
        </div>
      </div>
      <div className="orbit-switch">
        {MAP_ORDER.map(world => (
          <button key={world} aria-pressed={id === world} onClick={() => state.setPreview(world)}>
            <i style={{background: PLANET_THEME[world].padEmi}}/> {MAPS[world].name}
            <small>{STAGES[world].filter((_,i) => clears.includes(stageKey(world,i))).length}/{STAGE_COUNT}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function Select() {
  const preview = useGameStore((s) => s.preview);
  const stageClear = useGameStore((s) => s.stageClear);
  const best = loadSave().stageBest;
  return (
    <Shell className="max-w-3xl">
      <button
        type="button"
        className="mb-5 inline-flex items-center gap-2 text-sm text-muted transition-colors duration-[var(--motion-quick)] hover:text-fg"
        onClick={() => useGameStore.getState().setScreen("title")}
      >
        <ArrowLeft className="size-4" />
        Back
      </button>
      <p className="font-display text-2xs uppercase tracking-label text-accent">Select a world</p>
      <h2 className="mt-2 font-display text-3xl tracking-[-0.03em]">The three fronts</h2>
      <div className="world-grid mt-6 grid gap-3 sm:grid-cols-3">
        {MAP_ORDER.map((id) => {
          const m = MAPS[id];
          const on = preview === id;
          const held = STAGES[id].filter((_, i) => stageClear.includes(stageKey(id, i))).length;
          const done = held >= STAGE_COUNT;
          let bestWave = 0;
          let bestName = "";
          STAGES[id].forEach((stage, i) => {
            const score = best[stageKey(id, i)];
            if (score && score.wave >= bestWave) {
              bestWave = score.wave;
              bestName = stage.name;
            }
          });
          return (
            <button
              key={id}
              type="button"
              onMouseEnter={() => useGameStore.getState().setPreview(id)}
              onFocus={() => useGameStore.getState().setPreview(id)}
              onClick={() => useGameStore.getState().startHeroSelect(id)}
              className={cn(
                "group overflow-hidden rounded-xl border p-2 text-left transition-colors duration-[var(--motion-fast)]",
                on ? "border-accent bg-surface" : "border-border bg-surface/70 hover:border-border-strong",
              )}
            >
              <PlanetSwatch id={id} active={on} />
              <div className="px-2 pb-1 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-lg">{m.name}</p>
                  {done ? <Check className="size-4 text-ok" /> : null}
                </div>
                <p className="text-xs uppercase tracking-label text-muted">{m.subtitle}</p>
                <p className="mt-2 text-sm leading-relaxed text-muted">{advice[id]}</p>
                <div className="route-meter">
                  {STAGES[id].map((_,i) => <i key={i} style={{background: stageClear.includes(stageKey(id,i)) ? PLANET_THEME[id].padEmi : undefined}} />)}
                </div>
                <p className="mt-3 font-mono text-2xs tabular-nums text-subtle">
                  {held}/{STAGE_COUNT} strata held · {m.waves.length} incursions
                </p>
                {bestWave > 0 ? (
                  <p className="mt-1 font-mono text-2xs tabular-nums text-subtle">
                    Best · {bestName} · wave {bestWave}
                  </p>
                ) : (
                  <p className="mt-1 font-mono text-2xs text-subtle">Uncharted</p>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Shell>
  );
}

/**
 * Same crust the 3D globe uses. The cinematic planet stills are pre-lit portraits;
 * cropping those next to the live globe made every card look half old, half new.
 */
function PlanetSwatch({ id, active }: { id: MapId; active: boolean }) {
  const src = `url(${asset(`/textures/${id}-ground.jpg`)})`;
  const rim = PLANET_THEME[id].padEmi;
  return (
    <div className="relative h-28 overflow-hidden rounded-lg bg-bg">
      <div
        className="absolute inset-0 opacity-35"
        style={{ backgroundImage: src, backgroundSize: "cover", backgroundPosition: "center", filter: "blur(20px)" }}
      />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_28%,var(--color-bg)_78%)]" />
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 size-[6.15rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-md"
        style={{ background: `radial-gradient(circle, ${rim}55, transparent 68%)` }}
      />
      <div
        className="absolute left-1/2 top-1/2 size-[5.25rem] -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform duration-[var(--motion-slow)] ease-[var(--ease-smooth-out)] group-hover:scale-105"
        style={{
          backgroundImage: src,
          backgroundRepeat: "no-repeat",
          backgroundSize: "190%",
          backgroundPosition: "42% 36%",
          filter: "brightness(1.12) contrast(1.08) saturate(1.1)",
          boxShadow: `inset -16px -10px 22px rgba(0,0,0,0.55), inset 8px 6px 14px rgba(255,255,255,0.1), 0 0 0 1px ${rim}33, 0 0 22px -4px ${rim}`,
        }}
      >
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 32% 28%, rgba(255,255,255,0.2), transparent 38%), radial-gradient(circle at 72% 70%, rgba(0,0,0,0.42), transparent 48%)",
          }}
        />
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background: "radial-gradient(circle at 50% 50%, transparent 58%, rgba(0,0,0,0.45) 100%)",
          }}
        />
        <span
          className={cn(
            "absolute inset-0 rounded-full outline outline-1 -outline-offset-1",
            active ? "outline-accent/45" : "outline-fg/15",
          )}
        />
      </div>
    </div>
  );
}

const HERO_ICON = {
  fighter: Sword,
  ranger: Crosshair,
  mage: Sparkles,
} as const;

function HeroSelect() {
  const preview = useGameStore((s) => s.previewHero);
  const heroSave = useGameStore((s) => s.heroSave);
  const h = HEROES[preview];
  const stats = heroStats(preview, heroSave.loadouts[preview]);
  const state = useGameStore.getState();
  return (
    <div className="warden-select">
      <div className="warden-file">
        <button className="inline-flex items-center gap-2 py-2 text-sm" onClick={() => state.setScreen("strata")}><ArrowLeft size={16}/> Strata</button>
        <div className="flight-label mt-4">Select a warden</div>
        <div className="warden-tabs">
          {HERO_ORDER.map(id => {
            const Icon = HERO_ICON[id];
            return <button key={id} aria-pressed={id === preview} onClick={() => state.setPreviewHero(id)}>
              <Icon size={18} style={{color:HEROES[id].accent}}/>{HEROES[id].title}
            </button>;
          })}
        </div>
        <h2 className="font-display text-3xl tracking-display">{h.name}</h2>
        <div className="mb-3 text-sm" style={{color:h.accent}}>{h.role} · {Math.round(stats.damage)} damage · {stats.range.toFixed(1)} range · {heroSave.owned.filter(item => ITEMS[item]?.hero === preview).length} owned</div>
        <p className="text-sm text-muted">{h.blurb}</p>
        <dl className="arts-list">
          {h.arts.map(art => <div key={art.name}><dt>{art.name} <small>{art.cd}s</small></dt><dd>{art.hint}</dd></div>)}
        </dl>
        <button className="flight-launch" onClick={() => state.confirmHero(preview)}>Choose {h.name} <ArrowRight size={18}/></button>
      </div>
    </div>
  );
}

function RoutePreview({ id, index }: { id: MapId; index: number }) {
  const stage = stageOf(id, index);
  if (!stage.reinforcement) return null;
  const {cols,rows} = MAPS[id];
  const field = rollField(cols, rows, stage.seed, id, stage.wobble);
  const end = field.paths[0].at(-1)!;
  return <div className="survey">
    <svg viewBox={`-1 -1 ${cols+2} ${rows+2}`} role="img" aria-label="Route survey with first gate highlighted">
      {field.pads.map(({c,r},i) => <circle key={i} cx={c} cy={r} r=".38" fill="#afd3dd"/>)}
      {field.paths.map((path,i) => <g key={i} stroke={i ? "#6a869f" : "#66f6d4"}>
        <polyline points={path.map(p => p.c+","+p.r).join(" ")} fill="none" strokeWidth={i ? .44 : .7} strokeLinejoin="round"/>
        <circle cx={path[0].c} cy={path[0].r} r="1" fill="#0a1621" strokeWidth=".6"/>
      </g>).reverse()}
      <circle cx={end.c} cy={end.r} r="1.35" fill="#ffcc80"/>
    </svg>
    <div><b>{field.pads.length} build pads</b><span>Opening route</span><span>Later gates</span><span>Keep</span></div>
  </div>;
}

function HunterCard({ id, index, inspect = false }: { id: MapId; index: number; inspect?: boolean }) {
  const hunter = hunterFor(id,index);
  const guard = sentinelFor(id,index);
  if (!hunter || !guard) return null;
  return <section className="route-intel">
    {[guard,hunter].map(enemy => {
      const sentinel = isSentinel(enemy.id);
      return <div key={enemy.id} className="intel-row" style={{borderLeftColor:enemy.tint}}>
        <div className="intel-id">
          <div>
            <small style={{color:enemy.tint}}>{sentinel?"Sentinel":"Hunter"} · {enemy.flying?"Air":"Ground"}</small>
            <strong>{enemy.name}</strong>
          </div>
          {inspect && <button aria-label={"Inspect "+enemy.name} onClick={()=>{
            const state=useGameStore.getState();
            useGameStore.setState({routeFocus:index});
            state.setStudioId(enemy.id);
            state.openStudio();
          }}>Inspect <Crosshair size={14}/></button>}
        </div>
        <p>{enemy.counter}</p>
        <div className="hunt-waves">{enemy.waves.map((n,i)=><span key={n}>W{n} <b style={{color:enemy.tint}}>×{sentinel?(n>=15?2:1):i+1}</b></span>)}</div>
      </div>;
    })}
  </section>;
}

function Strata() {
  const id = useGameStore(s => s.mapId ?? s.preview);
  const clears = useGameStore(s => s.stageClear);
  const best = loadSave().stageBest;
  const stages = STAGES[id];
  const held = stages.map((_,i) => clears.includes(stageKey(id,i)));
  const next = held.findIndex((done,i) => !done && stageOpen(id,i,clears));
  const [focus, setFocus] = useState(useGameStore.getState().routeFocus ?? (next < 0 ? stages.length - 1 : next));
  const bands = [[0,4,"I–IV"], [4,9,"V–IX"], [9,14,"X–XIV"]] as const;
  const [lower,upper] = bands.find(([lo,hi]) => focus >= lo && focus < hi)!;
  const stage = stages[focus];
  const open = stageOpen(id,focus,clears);
  const score = best[stageKey(id,focus)];
  const extra = stage.reinforcement;
  return (
    <Shell className="max-w-4xl">
      <div className="route-chart">
        <div className="flex items-center justify-between">
          <button className="inline-flex items-center gap-2 py-2 text-sm" onClick={() => useGameStore.getState().setScreen("select")}><ArrowLeft size={16}/> Worlds</button>
          <span className="flight-label">{held.filter(Boolean).length} / {STAGE_COUNT} held</span>
        </div>
        <h2 className="mb-4 font-display text-2xl tracking-display">{MAPS[id].name}</h2>
        <div className="route-split">
          <div>
            <div className="chapter-nav">{bands.map(([lo,hi,label]) => <button key={lo}
              aria-pressed={focus >= lo && focus < hi}
              onClick={() => {
                const first = stages.findIndex((_,i) => i >= lo && i < hi && !held[i]);
                setFocus(first < 0 ? hi-1 : first);
              }}>{label}<small>{held.slice(lo,hi).filter(Boolean).length} / {hi-lo} held</small></button>)}</div>
            <div className="route-list">
            {stages.map((item,i) => i >= lower && i < upper && <button key={item.seed} aria-pressed={i === focus} onClick={() => setFocus(i)}>
              <span>{STAGE_RANK[i]}</span>{item.name}
              {held[i] ? <Check aria-label="Held" size={15}/> : !stageOpen(id,i,clears) ? <Lock aria-label="Locked" size={13}/> : <ArrowRight size={15}/>}
            </button>)}
            </div>
            <RoutePreview id={id} index={focus}/>
          </div>
          <div className="route-detail" style={{backgroundImage: `linear-gradient(135deg, #0a121bde, #081016f7),url(${asset('/textures/'+id+'-ground.jpg')})`}}>
            <span className="flight-label">Stratum {STAGE_RANK[focus]} · {stage.place}</span>
            <h3 className="my-2 font-display text-xl">{stage.name}</h3>
            <p className="text-sm">{stage.blurb}</p>
            <div className="my-4 grid grid-cols-2 gap-2 text-sm text-muted">
              <span>{stage.lives} integrity</span><span>{stage.gold} credits</span>
              <span>×{stage.hp.toFixed(2)} vitality</span><span>×{stage.speed.toFixed(2)} pace</span>
              <span>+{stage.armor} plate</span><span>Gates every {gateEvery(stage)}</span>
            </div>
            <HunterCard id={id} index={focus} inspect/>
            {extra && <p className="mb-3 text-sm text-accent">{ENEMIES[extra.enemy].name} reinforcements · waves {extra.waves.join(", ")}</p>}
            {stage.escort && <p className="mb-3 text-sm text-amber-200">{ENEMIES[stage.escort.enemy].name} escort · waves {stage.escort.waves.join(", ")}</p>}
            <p className="mb-3 text-xs text-muted">{score ? `Best wave ${score.wave} · ${score.cores} integrity` : "Uncharted"} · {extra ? "Fixed routes" : "Random routes"}</p>
            <button disabled={!open} className="flight-launch" onClick={() => useGameStore.getState().pickStage(focus)}>
              {open ? "Select warden" : `Hold ${stages[focus-1]?.name} to unlock`}
              {open ? <ArrowRight size={18}/> : <Lock size={16}/>}
            </button>
          </div>
        </div>
      </div>
    </Shell>
  );
}

function Briefing() {
  const id = useGameStore((s) => s.mapId) ?? "mycelion";
  const stageIndex = useGameStore((s) => s.stage);
  const heroId = useGameStore((s) => s.heroId ?? s.heroSave.last);
  const loadout = useGameStore((s) => s.heroSave.loadouts[heroId]);
  const picked = useGameStore((s) => s.baseClass);
  const h = HEROES[heroId];
  const m = MAPS[id];
  const stage = stageOf(id, stageIndex);
  const native = worldBase(id);
  const active = picked ?? native;
  const first = m.waves[0].groups
    .map((g) => {
      const boss = !!ENEMIES[g.enemy].boss;
      const count = boss ? g.count : Math.max(1, Math.round(inflateSpawnCount(g.enemy, g.count, 0) * stage.pack));
      return `${ENEMIES[g.enemy].name} ×${count}`;
    })
    .join(", ");
  return (
    <Shell className="briefing max-w-3xl">
      <button
        type="button"
        className="mb-5 inline-flex items-center gap-2 text-sm text-muted transition-colors duration-[var(--motion-quick)] hover:text-fg"
        onClick={() => useGameStore.getState().setScreen("hero")}
      >
        <ArrowLeft className="size-4" />
        Wardens
      </button>
      <p className="font-display text-2xs uppercase tracking-label text-accent">
        {m.name} · stratum {STAGE_RANK[stageIndex]}
      </p>
      <h2 className="mt-2 font-display text-4xl tracking-display">{stage.name}</h2>
      <p className="mt-4 text-base leading-relaxed text-muted">{stage.blurb}</p>

      <div className="mt-5 rounded-xl border border-border p-2">
        <div className="rounded-lg bg-surface/60 p-3">
          <p className="font-display text-2xs uppercase tracking-label text-muted">Drop prep</p>
          <p className="mt-1.5 text-sm leading-relaxed text-fg">{advice[id]}</p>
          <div className="gate-plan">
            {[0,1,2,3].map(i => <div key={i}><span>Gate {i+1}</span>Wave {1+i*gateEvery(stage)}</div>)}
          </div>
          <HunterCard id={id} index={stageIndex}/>
          {hunterFor(id,stageIndex) && <p className="text-xs text-muted">Sentinels drop cells for the Workshop. Three hunter kills power Disrupt. Choose Guard or Hunt to focus the matching enemy.</p>}
          {stage.reinforcement && <p className="my-2 text-sm text-accent">{ENEMIES[stage.reinforcement.enemy].name} reinforcements · waves {stage.reinforcement.waves.join(", ")}</p>}
          {stage.escort && <p className="my-2 text-sm text-amber-200">{ENEMIES[stage.escort.enemy].name} escort · waves {stage.escort.waves.join(", ")} · both groups join wave 20</p>}
          {stage.reinforcement && <p className="text-xs text-muted">Clear a reinforcement or escort wave without a leak for 35 extra credits.</p>}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-2xs tabular-nums text-subtle">
            <span>{stage.lives} base integrity</span>
            <span>{stage.gold} opening credits</span>
            <span>{m.waves.length} incursions</span>
            <span>gates every {gateEvery(stage)}</span>
            <span>×{stage.hp.toFixed(2)} vitality · +{stage.armor} plate</span>
            <span>first contact · {first}</span>
          </div>

          <p className="mt-3 text-sm text-fg">
            Warden · {h.name} ({h.title}) · {ITEMS[loadout.weapon ?? h.starterWeapon]?.name ?? "unarmed"} /{" "}
            {ITEMS[loadout.armor ?? h.starterArmor]?.name ?? "unarmored"}
          </p>
          <p className="mt-4 font-display text-2xs uppercase tracking-label text-muted">Base class</p>
          <p className="mt-1 text-sm text-muted">
            The path ends at a keep. This world grew {BASES[native].name.toLowerCase()}. You are holding{" "}
            {BASES[active].keep}.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {(["organic", "mech", "hybrid"] as const satisfies readonly BaseClass[]).map((cls) => {
              const spec = BASES[cls];
              const on = active === cls;
              return (
                <button
                  key={cls}
                  type="button"
                  aria-pressed={on}
                  onClick={() => useGameStore.getState().setBaseClass(cls)}
                  className={cn(
                    "rounded-xl border px-3 py-3 text-left transition-colors",
                    on ? "border-accent bg-surface" : "border-border hover:border-fg/30",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className="size-2 rounded-full" style={{ background: spec.color }} />
                    <span className="font-display text-sm text-fg">{spec.name}</span>
                    {cls === native ? (
                      <span className="font-display text-2xs uppercase tracking-label text-accent">Native</span>
                    ) : null}
                  </span>
                  <span className="mt-1.5 block text-xs leading-snug text-muted">{spec.blurb}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          className="h-12 rounded-xl bg-fg px-8 font-display text-sm text-bg transition-transform duration-[var(--motion-fast)] ease-[var(--ease-smooth-out)] active:scale-[0.96]"
          onClick={() => useGameStore.getState().dropIn()}
        >
          Drop in
        </button>
        <button
          type="button"
          className="h-12 rounded-xl border border-border px-6 font-display text-sm text-fg"
          onClick={() => useGameStore.getState().openLoadout()}
        >
          Loadout
        </button>
      </div>
    </Shell>
  );
}

function Loadout() {
  const previewHero = useGameStore((s) => s.previewHero);
  const heroId = useGameStore((s) => s.heroId) ?? previewHero;
  const heroSave = useGameStore((s) => s.heroSave);
  const who = heroSave.loadouts[heroId] ? heroId : previewHero;
  const h = HEROES[who];
  const loadout = heroSave.loadouts[who];
  const stats = heroStats(who, loadout);
  const slots: ItemSlot[] = ["weapon", "armor"];
  return (
    <div className="flex min-h-full items-end justify-center bg-gradient-to-t from-bg from-25% via-bg/60 to-transparent px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-16">
      <div className="overlay-in mx-auto w-full max-w-3xl rounded-xl border border-border bg-surface/95 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-display text-2xs uppercase tracking-label text-accent">Loadout</p>
            <h2 className="mt-1 font-display text-2xl tracking-[-0.03em]">
              {h.name} · {h.title}
            </h2>
            <ul className="mt-1 space-y-0.5 text-sm text-muted">
              {h.arts.map((art) => (
                <li key={art.name}>
                  <span className="text-fg">{art.name}</span> — {art.hint}
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className="h-10 rounded-lg border border-border px-4 text-sm text-fg"
            onClick={() => useGameStore.getState().closeOverlay()}
          >
            Close
          </button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              ["damage", Math.round(stats.damage)],
              ["range", stats.range.toFixed(1)],
              ["rate", stats.fireRate.toFixed(2)],
              ["armor", Math.round(stats.armor)],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-lg border border-border px-2 py-2">
              <dd className="font-display text-base tabular-nums leading-none">{v}</dd>
              <dt className="hud-label mt-1.5">{k}</dt>
            </div>
          ))}
        </dl>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {slots.map((slot) => {
            const equipped = loadout[slot];
            const item = equipped ? ITEMS[equipped] : null;
            return (
              <div key={slot} className="rounded-xl border border-border p-3">
                <p className="font-display text-2xs uppercase tracking-label text-muted">{slot}</p>
                <p className="mt-1 font-display text-lg">{item?.name ?? "Empty"}</p>
                <p className="mt-1 text-sm text-muted">{item?.blurb ?? "Nothing slotted. Stats fall back to the warden's kit."}</p>
                {item ? (
                  <button
                    type="button"
                    className="mt-3 h-9 rounded-lg border border-border px-3 text-xs text-fg"
                    onClick={() => useGameStore.getState().unequipSlot(slot)}
                  >
                    Unequip
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
        <p className="mt-5 font-display text-2xs uppercase tracking-label text-muted">Inventory</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {itemsForHero(who).map((id) => {
            const item = ITEMS[id];
            const have = heroSave.owned.includes(id);
            const on = loadout[item.slot] === id;
            return (
              <button
                key={id}
                type="button"
                disabled={!have}
                onClick={() => useGameStore.getState().equipItem(id)}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors duration-[var(--motion-quick)]",
                  on ? "border-accent bg-accent/10" : "border-border bg-surface/60",
                  have ? "hover:border-border-strong" : "opacity-45",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-sm">{item.name}</p>
                  <span className="font-display text-2xs uppercase tracking-label text-muted">
                    {have ? item.slot : "locked"}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted">{item.blurb}</p>
                <p className="mt-2 font-mono text-2xs tabular-nums text-subtle">
                  {item.damage ? `+${item.damage} dmg ` : ""}
                  {item.range ? `+${item.range.toFixed(1)} rng ` : ""}
                  {item.armor ? `+${item.armor} arm ` : ""}
                  {item.fireRate ? `${item.fireRate > 0 ? "+" : ""}${item.fireRate.toFixed(2)} rate ` : ""}
                  {item.abilityCd ? `${item.abilityCd}s art` : ""}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Modal({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-b from-bg/45 via-bg/65 to-bg/45 px-5 py-10 backdrop-blur-[1.5px]">
      <div className="overlay-in w-full max-w-md rounded-xl border border-border bg-surface/95 p-2">
        <div className="rounded-lg p-4">{children}</div>
      </div>
    </div>
  );
}

function Paused() {
  return (
    <div className="flex min-h-full items-center justify-center bg-bg/55 px-5 backdrop-blur-[1.5px]">
      <div className="overlay-in w-full max-w-sm rounded-xl border border-border bg-surface/95 p-6">
        <h2 className="font-display text-2xl tracking-[-0.03em]">Paused</h2>
        <p className="mt-2 text-sm text-muted">The grid holds. Resume when ready.</p>
        <div className="mt-6 flex flex-col gap-2">
          <button
            type="button"
            className="h-11 rounded-lg bg-fg text-sm text-bg transition-transform duration-[var(--motion-quick)] active:scale-[0.96]"
            onClick={() => useGameStore.getState().resume()}
          >
            Resume
          </button>
          <button
            type="button"
            className="h-11 rounded-lg border border-border text-sm text-fg"
            onClick={() => useGameStore.getState().openLoadout()}
          >
            Loadout
          </button>
          <button
            type="button"
            className="h-11 rounded-lg border border-border text-sm text-fg"
            onClick={() => useGameStore.getState().openSettings()}
          >
            Settings
          </button>
          <button
            type="button"
            className="h-11 rounded-lg border border-border text-sm text-fg"
            onClick={() => useGameStore.getState().openStudio()}
          >
            Model studio
          </button>
          <button
            type="button"
            className="h-11 rounded-lg border border-border text-sm text-muted"
            onClick={() => useGameStore.getState().abortToSelect()}
          >
            Abandon world
          </button>
        </div>
      </div>
    </div>
  );
}

function Result({ won }: { won: boolean }) {
  useEffect(() => {
    useGameStore.getState().noteResult(won);
  }, [won]);
  const m = engine.map;
  const clears = useGameStore(s => s.stageClear);
  const next = engine.stage + 1;
  const stats: [string, string][] = [
    ["wave", engine.breach ? `${engine.wave} · breach` : `${engine.wave} / ${m.waves.length}`],
    ["kills", `${engine.kills}`],
    ["leaks", `${engine.leaked}`],
    ["clean", `${engine.cleanWaves}`],
    ["salvage", `${engine.goldEarned}`],
  ];
  return (
    <Modal>
      <p className="font-display text-2xs uppercase tracking-label text-accent">
        {m.name} · {stageOf(m.id, engine.stage).name}
      </p>
      <h2 className="mt-2 font-display text-3xl tracking-display">{won ? "The base holds" : "Base collapsed"}</h2>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        {won
          ? `The last incursion broke on the grid. Intact base paid +${engine.intactPurse}. Keep holding and the breach stays open on this same grid.`
          : engine.breach
            ? `The breach reached incursion ${engine.wave}. The base gave out ${engine.wave - m.waves.length} waves past the scripted line.`
            : "The lattice reached the heart. Salvage what you can and drop in again."}
      </p>
      <dl className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-5">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border px-2 py-2">
            <dd className="font-display text-base tabular-nums leading-none text-fg">{v}</dd>
            <dt className="hud-label mt-1.5">{k}</dt>
          </div>
        ))}
      </dl>
      {won && stageOpen(m.id,next,clears) && <button className="flight-launch mt-4" onClick={() => {
        engine.phase = "idle";
        useGameStore.getState().syncHud();
        useGameStore.getState().pickStage(next);
      }}>Next · {stageOf(m.id,next).name} <ArrowRight size={16}/></button>}
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {won && !engine.breach ? (
          <button
            type="button"
            className="h-11 flex-1 rounded-lg bg-fg text-sm text-bg transition-transform duration-[var(--motion-quick)] active:scale-[0.96]"
            onClick={() => useGameStore.getState().keepHolding()}
          >
            Keep holding
          </button>
        ) : null}
        <button
          type="button"
          className={
            won && !engine.breach
              ? "h-11 flex-1 rounded-lg border border-border text-sm text-fg transition-colors duration-[var(--motion-quick)] hover:border-border-strong"
              : "h-11 flex-1 rounded-lg bg-fg text-sm text-bg transition-transform duration-[var(--motion-quick)] active:scale-[0.96]"
          }
          onClick={() => useGameStore.getState().dropIn()}
        >
          Redeploy
        </button>
        <button
          type="button"
          className="h-11 flex-1 rounded-lg border border-border text-sm text-fg transition-colors duration-[var(--motion-quick)] hover:border-border-strong"
          onClick={() => useGameStore.getState().abortToSelect()}
        >
          Other worlds
        </button>
      </div>
    </Modal>
  );
}

const KEYS: [string, string][] = [
  ["1 – 9, 0", "Select battery (0 is Mark)"],
  ["Space", "Deploy wave"],
  ["Q / E", "Surge / Overclock"],
  ["R / T / Y", "Warden arts (rebind in Settings)"],
  ["G", "Pick up / plant warden"],
  ["U / X", "Upgrade / Salvage"],
  ["F / A", "Speed / Auto"],
  ["Esc", "Cancel carry or build, else pause"],
];

function Help() {
  return (
    <Modal>
      <h2 className="font-display text-2xl tracking-[-0.03em]">How to hold</h2>
      <ol className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
        <li>
          <span className="text-fg">1. Choose a world, then a warden</span> — fighter, ranger, or mage. Open Loadout to
          equip and unequip their weapons and armor. Clear a world to unlock heavier kits.
        </li>
        <li>
          <span className="text-fg">2. Choose a battery</span> from the tray, then tap lit hex platforms beside the path. The
          battery stays armed, so you can lay a whole line without re-picking it.
        </li>
        <li>
          <span className="text-fg">3. Deploy the wave</span> when your line is ready. Deploying inside the 16 second
          window pays a credit bonus that shrinks as the window closes, and the planted line fires faster for 3 seconds.
        </li>
        <li>
          <span className="text-fg">4. Air units</span> ignore pulse, frost, bore, lash, and pylon. Lance, tesla, rail, and flak cover the sky.
          Flak bursts a flock and slows it, and it never touches the ground. Bore is a short ground rail that cracks
          armor and ignores the air. Lash is a fast ground snare for sprinters and ignores the sky. A pylon slows every
          ground host standing in its field and never touches the sky. Mark (0) throws a ground dart that paints a
          host, and every battery then hits that host harder. The HUD reads Painted while that paint is up. It never touches the sky. Lance, Tesla, and
          Rail can prefer the sky or the ground, and they still fire the other lane when that one is empty. A battery
          committed to one lane hits 12% harder while the other lane is also inside its reach. A neighbor in link range
          that covers the other lane adds another 6%. Air or Ground on a mixed
          battery is that commitment. When a wave holds its sky until the ground line is out, the chips mark that pack held and the HUD reads Sky held until it starts. Each host also has
          its own plate — some resist a battery, some fold to it, and some regenerate, sprint, split, or shrug frost. A
          ring tightens on the ground, and a column rises, just before a host calls, blinks, veils, rallies, jams, grafts, saps, or anchors.
        </li>
        <li>
          <span className="text-fg">5. Linked batteries</span> of the same type within range deal more damage and cycle faster.
          One neighbor is +15% damage and +6% cycle. A second is +27% and +10%. Three or more cap at +36% and +14%. A
          different battery in that same reach adds range instead:
          +6%, +10%, or +14%. The lattice draws between same-type batteries. A paler line marks a different
          battery in that reach. Each rank changes that
          battery's silhouette. Rank 3 unlocks a unique overdrive.
        </li>
        <li>
          <span className="text-fg">6. Surge (Q)</span> slams every host on the grid.{" "}
          <span className="text-fg">Overclock (E)</span> haste-fires the line.{" "}
          <span className="text-fg">Warden arts (R / T / Y)</span> are the hero's three specials. Rebind them in Settings.{" "}
          <span className="text-fg">G</span> picks the warden up so you can drop them anywhere on the ward. They auto-attack hosts inside the agro ring.
        </li>
        <li>
          <span className="text-fg">7. The base</span> sits in the center of the field. Pick Biological, Mechanical, or Hybrid
          before you drop. Each planet has fourteen strata. I and II are open. Hold a stratum to unlock the next one. V through XIV have fixed routes. X through XIV add a second escort. Stop every leak on a reinforced wave to earn 35 extra credits.
        </li>
        <li>
          Elite targets bosses and elites first. Sync copies an order to every battery of the same type. During a build phase, tune a rank 3 tower for 15% extra range or firing speed. In combat, Recharge resets Surge and Overclock once per run.
          Higher strata are a harder stretch of the same planet: more vitality, more pace, more plate, and new gates sooner
          than every 5 incursions. Four lanes approach from the rim. During build, a charter offers three
          picks at the start and again before each new gate. Auto waits for your choice. Take one, reroll once per run, or deploy to skip. Each pick lasts the drop.
          Repair one integrity for {REPAIR_PRICE} credits per build. Undo new battery placements for a full refund before deployment.
          Every three consecutive clean waves pay {STREAK_PAY} extra credits. Use Stasis twice per run to halve movement for five seconds, except slow-proof hosts.
          Scout shows the next three waves.
          During build, Plate, Snare, Spire, and Mantle each rank up to 3. Plate stacks integrity.
          Snare slows the last stretch and bites at rank 3. Spire fires harder as it ranks. Mantle catches part of the
          first breach each wave, then opens until the next one. Each class changes those add-ons and how the keep
          looks. The base
          flashes and the HUD reads Base contact when a host is four steps from the keep. The leak burst still fires if
          they touch it.
        </li>
        <li>
          <span className="text-fg">8. Keep holding</span> after the base holds. The same grid stays planted and the breach
          opens: rotating packs from that world, with the faction boss every fourth wave. It does not end. Leaving or
          losing saves the deepest incursion with the world.
        </li>
      </ol>
      <div className="mt-5 rounded-lg border border-border p-2">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          {KEYS.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-2">
              <dt className="font-mono text-2xs text-fg">{k}</dt>
              <dd className="text-2xs text-muted">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <button
        type="button"
        className="mt-6 h-11 w-full rounded-lg bg-fg text-sm text-bg transition-transform duration-[var(--motion-quick)] active:scale-[0.96]"
        onClick={() => useGameStore.getState().closeOverlay()}
      >
        Understood
      </button>
    </Modal>
  );
}

function Settings() {
  const s = useGameStore((s) => s.settings);
  const patch = useGameStore((st) => st.patchSettings);
  const heroId = useGameStore((st) => st.heroId ?? st.previewHero);
  const arts = HEROES[heroId].arts;
  const [listen, setListen] = useState<ArtBind | null>(null);
  useEffect(() => {
    if (!listen) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        setListen(null);
        return;
      }
      if (RESERVED_CODES.has(e.code)) return;
      const next = { ...s.keys, [listen]: e.code };
      for (const id of ["art1", "art2", "art3"] as const) {
        if (id !== listen && next[id] === e.code) next[id] = s.keys[listen];
      }
      patch({ keys: next });
      setListen(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listen, patch, s.keys]);
  return (
    <Modal>
      <h2 className="font-display text-2xl tracking-[-0.03em]">Settings</h2>
      <div className="mt-5 space-y-4">
        <Slider label="Master" value={s.master} onChange={(v) => patch({ master: v })} />
        <Slider label="Effects" value={s.sfx} onChange={(v) => patch({ sfx: v })} />
        <Slider label="Drone" value={s.music} onChange={(v) => patch({ music: v })} />
        <Row label="Camera shake" on={s.shake} onClick={() => patch({ shake: !s.shake })} />
        <Row
          label="High fidelity"
          on={s.quality === "high"}
          onClick={() => patch({ quality: s.quality === "high" ? "low" : "high" })}
        />
        <div>
          <p className="font-display text-2xs uppercase tracking-label text-muted">Warden arts</p>
          <p className="mt-1 text-xs text-subtle">Click a bind, then press a key. Esc cancels.</p>
          <div className="mt-2 space-y-1.5">
            {(["art1", "art2", "art3"] as const).map((id, i) => (
              <div key={id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                <div>
                  <p className="text-sm text-fg">{arts[i].name}</p>
                  <p className="font-mono text-2xs text-subtle">{arts[i].hint}</p>
                </div>
                <button
                  type="button"
                  className={cn(
                    "h-9 min-w-12 rounded-md border px-3 font-mono text-sm",
                    listen === id ? "border-accent bg-accent/15 text-accent" : "border-border text-fg",
                  )}
                  onClick={() => setListen(listen === id ? null : id)}
                >
                  {listen === id ? "…" : formatKey(s.keys[id])}
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="mt-2 text-xs text-muted underline-offset-2 hover:text-fg hover:underline"
            onClick={() => patch({ keys: { ...DEFAULT_KEYS } })}
          >
            Reset art binds
          </button>
        </div>
      </div>
      <button
        type="button"
        className="mt-5 h-11 w-full rounded-lg border border-border text-sm text-fg"
        onClick={() => useGameStore.getState().openStudio()}
      >
        Open model studio
      </button>
      <button
        type="button"
        className="mt-6 h-11 w-full rounded-lg bg-fg text-sm text-bg transition-transform duration-[var(--motion-quick)] active:scale-[0.96]"
        onClick={() => useGameStore.getState().closeOverlay()}
      >
        Close
      </button>
    </Modal>
  );
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-sm">
        <span className="text-muted">{label}</span>
        <span className="font-mono tabular-nums text-subtle">{Math.round(value * 100)}</span>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-accent"
      />
    </label>
  );
}

function StudioOverlay() {
  const id = useGameStore((s) => s.studioId);
  const variant = useGameStore((s) => s.studioVariant);
  const spin = useGameStore((s) => s.studioSpin);
  const entry = studioEntry(id);
  const [query, search] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [category, choose] = useState<"All"|"Hunters"|"Sentinels">(() => isHunter(id)?"Hunters":isSentinel(id)?"Sentinels":"All");
  const hunter = isHunter(id) ? HUNTERS[id] : isSentinel(id) ? SENTINELS[id] : null;
  const results = STUDIO_CATALOG.filter(item => (category==="All" || (category==="Hunters"?isHunter(item.id):isSentinel(item.id))) &&
    (item.name+" "+item.group+" "+item.blurb).toLowerCase().includes(query.trim().toLowerCase()));
  const move = (delta:number) => {
    const hosts = results.filter(item=>item.enemy);
    const at = hosts.findIndex(item => item.id === id);
    const next = (at < 0 ? (delta > 0 ? 0 : hosts.length - 1) : (at + delta + hosts.length) % hosts.length);
    useGameStore.getState().setStudioId(hosts[next].id);
  };
  const tower = entry.tower && TOWERS[entry.tower];
  const stats = tower && towerStats(tower, variant);
  let lastGroup = "";
  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      <div className="studio-top pointer-events-auto">
        <button className="studio-browse" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>Models</button>
        <div className="min-w-0 flex-1">
          <p className="font-display text-2xs uppercase tracking-label text-accent">{hunter ? entry.group : "Inspect"}</p>
          <p className="truncate font-display text-lg leading-tight">{entry.name}</p>
          <p className="mt-0.5 hidden text-xs text-muted sm:block">{entry.blurb}</p>
        </div>
        {stats && tower && <div className="readout">
          <span>{coverageLabel(tower)}</span><span><b>{(stats.damage * (variant === 3 ? 1.12 : 1)).toFixed(1)}</b> damage</span><span><b>{stats.range.toFixed(1)}</b> range</span><span><b>{stats.fireRate.toFixed(2)}</b> / sec</span>
        </div>}
        <button
          type="button"
          className="h-9 rounded-lg border border-border px-3 text-sm text-fg"
          onClick={() => useGameStore.getState().closeOverlay()}
        >
          Close
        </button>
      </div>
      <aside className="model-index pointer-events-auto" data-open={drawer}>
        <div className="model-filter">
          <input type="search" placeholder="Find a model" aria-label="Find a model" value={query} onChange={e => search(e.target.value)}/>
          <div className="model-tabs">
            {(["All","Hunters","Sentinels"] as const).map(kind=>
              <button key={kind} aria-pressed={category===kind} onClick={()=>{choose(kind); search("");}}>{kind}</button>)}
          </div>
          <p>{results.length} models{category!=="All"?" · X–XIV":""}</p>
        </div>
        {!results.length && <button className="p-2 text-sm" onClick={() => search("")}>No matches · Clear search</button>}
        {results.map((item) => {
          const head = item.group !== lastGroup;
          lastGroup = item.group;
          return (
            <div key={item.id}>
              {head ? (
                <p className="mt-2 px-2 pb-1 font-display text-2xs uppercase tracking-label text-subtle first:mt-0">
                  {item.group}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => { useGameStore.getState().setStudioId(item.id); setDrawer(false); }}
                className={cn(
                  "mb-0.5 w-full rounded-lg px-2 py-1.5 text-left text-sm transition-colors duration-[var(--motion-quick)]",
                  item.id === id ? "bg-accent text-accent-fg" : "text-fg hover:bg-surface-2",
                )}
              >
                {item.name}
              </button>
            </div>
          );
        })}
      </aside>
      {hunter && <div className="studio-fieldnote">
        <b style={{color:hunter.tint}}>{hunter.flying?"AIR":"GROUND"} · {hunter.skill && SKILL_COPY[hunter.skill]}</b>
        <span>{hunter.counter}</span><small>Waves {hunter.waves.join(" · ")} · {isSentinel(id)?"Drops a cell":"Drops a sample"}</small>
      </div>}
      <div className="studio-foot pointer-events-auto">
        <div className="flex flex-wrap gap-1.5">
          {entry.enemy && results.some(item=>item.enemy) && <div className="model-steps">
            <button aria-label="Previous model" onClick={()=>move(-1)}><ArrowLeft size={16}/></button>
            <button aria-label="Next model" onClick={()=>move(1)}><ArrowRight size={16}/></button>
          </div>}
          {entry.variants?.map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => useGameStore.getState().setStudioVariant(i + 1)}
              className={cn(
                "h-9 rounded-lg border px-3 text-xs",
                Math.min(variant,entry.variants?.length ?? 1) === i + 1 ? "border-accent bg-accent text-accent-fg" : "border-border bg-surface/80 text-fg",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => useGameStore.getState().toggleStudioSpin()}
            className={cn(
              "h-9 rounded-lg border px-3 text-xs",
              spin ? "border-accent bg-accent text-accent-fg" : "border-border bg-surface/80 text-fg",
            )}
          >
            Spin
          </button>
          <button
            type="button"
            onClick={() => useGameStore.getState().fitStudio()}
            className="h-9 rounded-lg border border-border bg-surface/80 px-3 text-xs text-fg"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-between text-sm">
      <span className="text-muted">{label}</span>
      <span className={cn("rounded-md px-2 py-1 text-2xs uppercase tracking-label", on ? "bg-accent text-accent-fg" : "border border-border text-subtle")}>
        {on ? "On" : "Off"}
      </span>
    </button>
  );
}
