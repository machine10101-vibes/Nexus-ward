import {useState} from "react";
import {Crosshair, Shield, Zap, Flag, Disc, BadgeCheck, Orbit, HeartPulse, Snowflake, Radar, Plane, ChevronDown, Check} from "lucide-react";
import {engine} from "@/game/engine";
import {KITS, kitIds, type Kit} from "@/game/arsenal";
import {ENEMIES, enemyTraitLine} from "@/game/config";
import {stageOf} from "@/game/stages";
import type {EnemyId} from "@/game/types";

const icons = {snare: Plane, puncture: Crosshair, ambush: Disc, rupture: Snowflake, bounty: BadgeCheck, siphon: Zap, echo: HeartPulse, flare: Radar, defense: Shield, shock: Orbit};
type Act = (ok:boolean) => void;

export function Arsenal({act}:{act:Act}) {
  const next = engine.nextWaveGroups();
  const air = next.some(g=>ENEMIES[g.enemy].flying && !ENEMIES[g.enemy].immuneSlow);
  const special = next.some(g=>g.elite || ENEMIES[g.enemy].boss);
  const suggestion: Kit = special ? "flare" : air ? "snare" : next.some(g=>ENEMIES[g.enemy].armor>2) ? "puncture" : "ambush";
  return <div className="ops-panel kit-panel">
    <div className="kit-head"><strong>Field arsenal</strong><span>W{engine.wave+1} · {engine.kit ? KITS[engine.kit][0] : "No kit fitted"}</span></div>
    <p>Choose one free kit. It stays equipped until you switch or tap it again.</p>
    <div className="kit-grid">
      {kitIds.map(id=>{
        const Icon = icons[id];
        const active = engine.kit===id;
        return <button key={id} data-kit={id} aria-pressed={active} onClick={()=>act(engine.equipKit(id))}>
          <Icon size={19}/><span><b>{KITS[id][0]}{active ? <Check size={15}/> : suggestion===id && <small>Suggested</small>}</b>{KITS[id][1]}</span>
        </button>;
      })}
    </div>
  </div>
}

export function WaveIndex({wave, page, jump}:{wave:number;page:number;jump:(n:number)=>void}) {
  const total = engine.map.waves.length;
  if(engine.breach) return null;
  return <div className="wave-index">{Array.from({length:total-wave},(_,i)=>{
    const n = i+wave+1;
    const boss = engine.waveDef(n-1)?.groups.some(g=>ENEMIES[g.enemy].boss);
    const held = engine.holds.has(n);
    return <button key={n} data-boss={boss} data-hold={held} aria-current={Math.floor(i/3)===page}
      aria-label={`Show wave ${n}${boss?", boss":""}${held?", hold":""}`}
      onClick={()=>jump(Math.floor(i/3))}>{held && <Flag size={10}/>}{n}{boss && "★"}</button>
  })}</div>;
}

type Group = {enemy:EnemyId; count:number; elite:boolean; held:boolean};
export function Packs({groups, index}:{groups:Group[];index:number}) {
  const [slot,select] = useState(-1);
  const g = groups[slot];
  const def = g && ENEMIES[g.enemy];
  const level = stageOf(engine.map.id,engine.stage);
  const hp = def && Math.round(def.hp*(1+index*.04)*level.hp);
  return <>
    <div className="scout-list">{groups.map((item,j)=>{
      const d=ENEMIES[item.enemy];
      return <button key={j} className="intel-pack" aria-expanded={j===slot} onClick={()=>select(slot===j?-1:j)}>
        {d.flying && <Plane size={13}/>}{d.name} ×{item.count}{item.elite?" ★":""}<ChevronDown size={12}/>
      </button>
    })}</div>
    {def && <div className="intel-detail">
      <b>{def.name} · {def.flying?"Air":"Ground"}{g.held?" · Delayed arrival":""}</b>
      <div>{hp} HP · {def.armor+level.armor} armor · {(def.speed*level.speed).toFixed(2)} speed · {def.leak} leak</div>
      {g.elite && <div>Elite tail · {Math.round(hp*1.65)} HP · {def.armor+level.armor+3} armor</div>}
      {enemyTraitLine(def) || "Standard defenses"}
    </div>}
  </>;
}

export function Workshop({act}:{act:Act}) {
  const n=engine.cells;
  const [confirm,ask]=useState<number|null>(null);
  return <div className="ops-panel cell-shop">
    <div className="kit-head"><strong>Workshop</strong><span>{n} cells · {engine.gold} cr</span></div>
    <p>Defeat Sentinels to collect cells. Spend them before this run ends.</p>
    <div className="cell-grid">
      <button disabled={!n} onClick={()=>{ask(null);act(engine.workshop("trade"))}}><b>Recycle · 1 cell</b>{n?engine.gold+" → "+(engine.gold+35)+" cr":"Earn 35 credits"}</button>
      <button disabled={n<2} onClick={()=>{if(confirm!==n)ask(n);else{ask(null);act(engine.workshop("recycleAll"))}}}><b>{confirm===n?"Confirm all":"Recycle all"} · {n}</b>{n>1?engine.gold+" → "+(engine.gold+n*35)+" cr":"Needs at least 2 cells"}</button>
      <button disabled={n<2&&!engine.barrier} onClick={()=>{ask(null);act(engine.workshop(engine.barrier?"release":"barrier"))}}><b>{engine.barrier?"Recover · +2 cells":"Barrier · 2 cells"}</b>{engine.barrier?"Remove unused barrier":"Block 1 damage on a leak"}</button>
      <div><b>{engine.boostedId!==null?"Amplify active":"Amplify · 2 cells"}</b>Select a tower for +30% damage for one wave.</div>
    </div>
    <p>In combat · Expose costs 1 cell. Mark arrivals and block veils for 6s.</p>
  </div>
}
