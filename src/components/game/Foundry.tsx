import { useEffect, useState } from "react";
import {
  Check,
  Shield,
  Radar,
  Crosshair,
  Heart,
  Undo2,
  Wrench,
  RefreshCw,
  Layers,
  Cpu,
  Zap,
  Coins,
  Radio,
  Snowflake,
} from "lucide-react";
import {
  BASES,
  BASE_ADDONS,
  BASE_SNARE,
  BASE_PLATE,
  BASE_MANTLE,
  BASE_GUN,
  BASE_SNARE_CHIP,
  BASE_SNARE_REACH,
  BASE_GUN_REACH,
  BASE_RANK_MAX,
  ENEMIES,
} from "@/game/config";
import { engine, REPAIR_PRICE } from "@/game/engine";
import { MODULES, moduleIds, MODULE_SLOTS } from "@/game/foundry";
import { CHARTERS, INTEGRITY_LIVES, RESERVE_GOLD, type CharterId } from "@/game/charters";
import { useGameStore } from "@/game/store";
import { audio } from "@/game/audio";
import type { BaseClass, BaseAddonId } from "@/game/types";

const addonIcons = { plate: Layers, snare: Snowflake, spire: Crosshair, mantle: Shield };
const icons = { radar: Radar, relay: Radio, mender: Heart, reprisal: Zap, broker: Coins };
const addons = ["plate", "snare", "spire", "mantle"] as const;

function action(ok: boolean) {
  if (ok) audio.ui();
  else audio.deny();
  useGameStore.getState().syncHud();
}

export function KeepChoice({ native }: { native: BaseClass }) {
  const preference = useGameStore((s) => s.baseClass);
  const active = preference ?? native;
  const [rank, setRank] = useState(1);
  const select = useGameStore((s) => s.setBaseClass);
  return (
    <section className="keep-compare">
      <header>
        <b>Choose a keep</b>
        <div className="forge-mode">
          {[1, 2, 3].map((n) => (
            <button key={n} onClick={() => setRank(n)} aria-pressed={rank === n}>
              Rank {n}
            </button>
          ))}
        </div>
      </header>
      <p>Compare upgrades at each rank. All keeps start without add-ons.</p>
      <div className="keep-choices">
        {(["organic", "mech", "hybrid"] as const).map((cls) => {
          const spec = BASES[cls],
            gun = BASE_GUN[cls][rank - 1];
          return (
            <button key={cls} aria-pressed={active === cls} onClick={() => select(cls)}>
              <b style={{ color: spec.color }}>
                {spec.keep}
                {active === cls && <Check size={16} />}
              </b>
              <small>
                {spec.name}
                {native === cls ? " · native" : ""}
              </small>
              <div>
                <span>Armor</span>
                <strong>+{BASE_PLATE[cls].slice(0, rank).reduce((a, b) => a + b)} HP</strong>
              </div>
              <div>
                <span>Snare</span>
                <strong>{Math.round((1 - BASE_SNARE[cls][rank - 1]) * 100)}% slow</strong>
              </div>
              <div>
                <span>Spire</span>
                <strong>{Number((gun.damage * gun.rate).toFixed(1))} DPS</strong>
              </div>
              <em>
                {gun.slow
                  ? "Slowing thorns"
                  : gun.mark
                    ? "Marks targets"
                    : rank === 3
                      ? "Splash damage"
                      : "Heavy shots"}
              </em>
            </button>
          );
        })}
      </div>
      <button className="native-toggle" aria-pressed={preference === null} onClick={() => select(null)}>
        <RefreshCw size={14} />
        {preference === null ? "Following planet default" : "Use planet default"}
      </button>
    </section>
  );
}

function upgradeEffect(id: BaseAddonId, cls: BaseClass, rank: number) {
  const i = rank - 1;
  if (id === "plate")
    return (
      "+" + BASE_PLATE[cls][i] + " integrity · " + BASE_PLATE[cls].slice(0, rank).reduce((a, b) => a + b) + " total"
    );
  if (id === "mantle") return "Block " + BASE_MANTLE[i] + " on first leak each wave";
  if (id === "snare")
    return (
      Math.round((1 - BASE_SNARE[cls][i]) * 100) +
      "% slow · " +
      BASE_SNARE_REACH[i] +
      " range" +
      (rank === 3 ? " · " + BASE_SNARE_CHIP[cls] + " dmg" : "")
    );
  const gun = BASE_GUN[cls][i];
  return (
    gun.damage +
    " dmg · " +
    BASE_GUN_REACH[i] +
    " range" +
    (gun.mark ? " · mark" : gun.slow ? " · slow" : rank === 3 ? " · splash" : "")
  );
}

export function Foundry() {
  const hud = useGameStore((s) => s.hud);
  const [modules, setModules] = useState(false);
  useEffect(() => {
    engine.keepOpen = true;
    engine.hudDirty = true;
    return () => {
      engine.keepOpen = false;
      engine.hudDirty = true;
    };
  }, []);
  const refund = engine.lastFitting;
  const repaired = engine.repairWave === hud.wave;
  const amount = engine.repairAmount();
  const full = engine.modules.length >= MODULE_SLOTS;
  const count = engine.towers.filter((t) => engine.inPerimeter(t.x, t.z)).length;
  return (
    <section className="ops-panel foundry">
      <header>
        <div>
          <b>{BASES[hud.baseClass].keep}</b>
          <small>
            {hud.lives}/{hud.maxLives} HP · {hud.gold} cr{hud.autoWave ? " · Auto held" : ""}
          </small>
        </div>
        <div className="forge-mode">
          <button aria-pressed={!modules} onClick={() => setModules(false)}>
            Upgrades
          </button>
          <button aria-pressed={modules} onClick={() => setModules(true)}>
            Modules
          </button>
        </div>
      </header>
      {modules ? (
        <>
          <p>
            {engine.modules.length}/{MODULE_SLOTS} slots ·{" "}
            {full ? "Remove one to switch." : "Fit free between waves."} · {count} towers in range
          </p>
          <div className="forge-cards module-cards">
            {moduleIds.map((id) => {
              const mod = MODULES[id],
                Icon = icons[id],
                on = engine.modules.includes(id);
              return (
                <button
                  key={id}
                  disabled={full && !on}
                  aria-pressed={on}
                  onClick={() => action(engine.toggleModule(id))}
                >
                  <b>
                    <Icon size={15} />
                    {mod.name}
                    {on && <Check size={15} />}
                  </b>
                  {mod.detail}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="forge-cards">
            {addons.map((id) => {
              const spec = BASE_ADDONS[id],
                Icon = addonIcons[id],
                rank = engine.baseRank(id),
                max = rank >= BASE_RANK_MAX;
              const cost = spec.costs[rank] ?? 0;
              return (
                <button
                  key={id}
                  data-addon={id}
                  disabled={max || cost > hud.gold}
                  onClick={() => useGameStore.getState().buyAddon(id)}
                >
                  <b>
                    <Icon size={16} />
                    {spec.name}{" "}
                    <span>
                      {rank}
                      {!max && " → " + (rank + 1)}
                    </span>
                    <strong>{max ? "MAX" : cost > hud.gold ? "Short " + (cost - hud.gold) : cost + " cr"}</strong>
                  </b>
                  {upgradeEffect(id, hud.baseClass, max ? rank : rank + 1)}
                </button>
              );
            })}
          </div>
          <footer>
            <button
              disabled={!amount || repaired || hud.gold < REPAIR_PRICE}
              onClick={() => action(engine.repair())}
            >
              <Wrench size={14} />
              {repaired ? "Repaired" : !amount ? "Integrity full" : `Repair +${amount} · ${REPAIR_PRICE} cr`}
            </button>
            <button disabled={!refund} onClick={() => action(engine.undoFitting())}>
              <Undo2 size={14} />
              {refund ? `Undo ${BASE_ADDONS[refund.id].name} · +${refund.cost}` : "Undo upgrade"}
            </button>
          </footer>
        </>
      )}
    </section>
  );
}

export function CharterBoard({ options }: { options: CharterId[] }) {
  const groups = engine.nextWaveGroups();
  const air = groups.reduce((n, g) => n + (ENEMIES[g.enemy].flying ? g.count : 0), 0);
  const ground = groups.reduce((n, g) => n + g.count, 0) - air;
  const impact: Record<CharterId, string> = {
    sky: air + " air targets",
    ground: ground + " ground targets",
    cycle: engine.towers.length + " deployed",
    sight: engine.towers.length + " deployed",
    battery: "Both lanes",
    bounty: "All kills",
    integrity: engine.lives + " → " + (engine.lives + INTEGRITY_LIVES) + " HP",
    reserve: engine.gold + " → " + (engine.gold + RESERVE_GOLD) + " cr",
  };
  return (
    <section className="ops-panel foundry charter-board">
      <header>
        <div>
          <b>Charter · choose one</b>
          <small>
            Wave {engine.wave + 1} · {ground} ground · {air} air
          </small>
        </div>
        <button disabled={!engine.rerollReady} onClick={() => action(engine.rerollCharter())}>
          <RefreshCw size={14} />
          {engine.rerollReady ? "Reroll ×1" : "Reroll used"}
        </button>
      </header>
      <div className="forge-cards">
        {options.map((id) => (
          <button key={id} onClick={() => action(engine.pickCharter(id))}>
            <b>{CHARTERS[id].name}</b>
            {CHARTERS[id].blurb}
            <strong>{impact[id]}</strong>
          </button>
        ))}
      </div>
      <p>
        Deploy to skip this offer.
        {engine.charters.length > 0 && " Active · " + engine.charters.map((id) => CHARTERS[id].name).join(", ")}
      </p>
    </section>
  );
}

export function DefenseReport() {
  const r = engine.keepReport;
  return (
    <section className="defense-report">
      <header>
        <b>
          <Cpu size={16} />
          {BASES[engine.baseClass].keep}
        </b>
        <small>
          {engine.lives}/{engine.maxLives()} HP
        </small>
      </header>
      <div>
        {[
          [r.caught, "Blocked"],
          [r.healed, "Restored"],
          [r.kills, "Keep kills"],
        ].map(([v, k]) => (
          <span key={k}>
            <strong>{v}</strong>
            {k}
          </span>
        ))}
      </div>
      {!!engine.modules.length && <p>Final modules · {engine.modules.map((id) => MODULES[id].name).join(" + ")}</p>}
      {!!(r.scans + r.pulses + r.credits) && (
        <p>
          Reveals {r.scans} · Reprisals {r.pulses} · Broker +{r.credits} cr
        </p>
      )}
    </section>
  );
}
