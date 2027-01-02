import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Sword,
  Crosshair,
  Sparkles,
  Check,
  Lock,
} from "lucide-react";
import {
  HEROES,
  HERO_ORDER,
  ITEMS,
  artCooldown,
  artReach,
  heroStats,
  itemsForHero,
  type HeroLoadout,
} from "@/game/heroes";
import { useGameStore } from "@/game/store";
import type { HeroId, ItemSlot } from "@/game/types";
import { DIRECTIVES, directiveIds } from "@/game/directives";
import { engine } from "@/game/engine";
import { audio } from "@/game/audio";

const icons = { fighter: Sword, ranger: Crosshair, mage: Sparkles };
const slots = [0, 1, 2] as const;

function measures(id: HeroId, kit: HeroLoadout) {
  const s = heroStats(id, kit);
  return [s.damage, s.fireRate, s.range, s.armor, artCooldown(id, 0, kit)];
}

function Stats({ id, kit }: { id: HeroId; kit: HeroLoadout }) {
  const values = measures(id, kit);
  return (
    <div className="kit-stats">
      {["Damage", "Hits/s", "Reach", "Armor", "Art 1"].map((label, i) => (
        <div key={label}>
          <b>
            {Number(values[i].toFixed(2))}
            {i === 4 ? "s" : ""}
          </b>
          {label}
        </div>
      ))}
    </div>
  );
}

export function HeroSelect() {
  const id = useGameStore((s) => s.previewHero);
  const kit = useGameStore((s) => s.heroSave.loadouts[id]);
  const h = HEROES[id];
  const state = useGameStore.getState();
  return (
    <div className="warden-select">
      <div className="warden-file">
        <div className="kit-head">
          <button
            className="kit-back"
            onClick={() => state.setScreen("strata")}
          >
            <ArrowLeft size={16} /> Strata
          </button>
          <small>Select a warden</small>
        </div>
        <div className="warden-tabs">
          {HERO_ORDER.map((key) => {
            const Icon = icons[key];
            return (
              <button
                key={key}
                aria-pressed={id === key}
                onClick={() => state.setPreviewHero(key)}
              >
                <Icon size={16} />
                {HEROES[key].title}
              </button>
            );
          })}
        </div>
        <div className="kit-head">
          <h2>{h.name}</h2>
          <span className="kit-lane">
            {h.hitsFlying ? "Air + ground" : "Ground only"}
          </span>
        </div>
        <p className="kit-copy">{h.blurb}</p>
        <Stats id={id} kit={kit} />
        <dl className="arts-list">
          {slots.map((slot) => (
            <div key={slot}>
              <dt>
                <b>{h.arts[slot].name}</b>
                <small>
                  {Number(artReach(id, slot, kit).toFixed(2))} reach ·{" "}
                  {artCooldown(id, slot, kit)}s
                </small>
              </dt>
              <dd>{h.arts[slot].hint}</dd>
            </div>
          ))}
        </dl>
        <button className="flight-launch" onClick={() => state.confirmHero(id)}>
          Choose {h.name} <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}

export function KitBrief({ id, kit }: { id: HeroId; kit: HeroLoadout }) {
  const h = HEROES[id];
  return (
    <div className="kit-brief">
      <div>
        <small>
          Field kit · {h.hitsFlying ? "Air + ground" : "Ground only"}
        </small>
        <h3>
          {h.name} <span> / {h.title}</span>
        </h3>
        <p>
          {kit.weapon ? ITEMS[kit.weapon].name : "Unarmed"} ·{" "}
          {kit.armor ? ITEMS[kit.armor].name : "Unarmored"}
        </p>
      </div>
      <button onClick={() => useGameStore.getState().openLoadout()}>
        Edit gear <ArrowRight size={14} />
      </button>
    </div>
  );
}

export function Loadout() {
  const id = useGameStore((s) => s.heroId ?? s.previewHero);
  const save = useGameStore((s) => s.heroSave);
  const [slot, select] = useState<ItemSlot>("weapon");
  const kit = save.loadouts[id];
  const h = HEROES[id];
  const current = measures(id, kit);
  const state = useGameStore.getState();
  return (
    <div className="kit-wrap">
      <section className="kit-panel overlay-in">
        <div className="kit-head">
          <div>
            <small>Loadout · {h.title}</small>
            <h2>{h.name}</h2>
          </div>
          <button className="kit-back" onClick={() => state.closeOverlay()}>
            Close
          </button>
        </div>
        <Stats id={id} kit={kit} />
        <div className="kit-tabs">
          {(["weapon", "armor"] as const).map((key) => {
            const equipped = kit[key];
            return (
              <button
                key={key}
                aria-pressed={slot === key}
                onClick={() => select(key)}
              >
                <small>{key}</small>
                <b>{equipped ? ITEMS[equipped].name : "Empty"}</b>
              </button>
            );
          })}
        </div>
        <div className="kit-head">
          <h3>Compare {slot}</h3>
          <button
            className="kit-back"
            disabled={!kit[slot]}
            onClick={() => state.unequipSlot(slot)}
          >
            Unequip
          </button>
        </div>
        <div className="kit-options">
          {itemsForHero(id, slot).map((key) => {
            const owned = save.owned.includes(key),
              active = kit[slot] === key;
            const item = ITEMS[key];
            const next = measures(id, { ...kit, [slot]: key });
            return (
              <button
                key={key}
                disabled={!owned || active}
                aria-pressed={active}
                onClick={() => state.equipItem(key)}
              >
                <b>{item.name}</b>
                <span>{item.blurb}</span>
                <div>
                  {next.map((v, i) => {
                    const d = Number((v - current[i]).toFixed(2));
                    if (!d) return null;
                    return (
                      <em key={i} data-good={i === 4 ? d < 0 : d > 0}>
                        {d > 0 ? "+" : ""}
                        {d}
                        {[" dmg", " hits/s", " reach", " armor", "s art 1"][i]}
                      </em>
                    );
                  })}
                </div>
                <strong>
                  {active ? (
                    <>
                      <Check size={15} /> Equipped
                    </>
                  ) : owned ? (
                    "Equip " + slot
                  ) : (
                    <>
                      <Lock size={14} /> Win a level to unlock
                    </>
                  )}
                </strong>
              </button>
            );
          })}
        </div>
        <div className="kit-timers">
          {slots.map((i) => (
            <div key={i}>
              {h.arts[i].name} <b>{artCooldown(id, i, kit)}s</b>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function CommandPanel() {
  useEffect(() => {
    engine.ordersOpen = true;
    engine.hudDirty = true;
    return () => {
      engine.ordersOpen = false;
      engine.hudDirty = true;
    };
  }, []);
  const h = engine.hero;
  return (
    <section className="ops-panel command-panel">
      <div className="kit-head">
        <h3>{HEROES[h.id].name} · Orders</h3>
        <small>{engine.autoWave ? "Auto held" : "One active"}</small>
      </div>
      <p>
        Choose between waves. Orders last until changed or the run ends.
      </p>
      <div>
        {directiveIds.map((id) => {
          const choice = DIRECTIVES[id];
          return (
            <button
              key={id}
              aria-pressed={engine.directive === id}
              onClick={() => {
                if (engine.commandWarden(id)) {
                  audio.ui();
                  useGameStore.getState().syncHud();
                }
              }}
            >
              <b>
                {choice.name}
                {engine.directive === id && <Check size={15} />}
              </b>
              {choice.effect}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function PauseReadout() {
  const h = engine.hero;
  return (
    <div className="pause-readout">
      <small>
        {engine.map.name} · {engine.phase === "build" ? "Setup" : "Combat"} ·
        Wave {engine.phase === "build" ? engine.wave + 1 : engine.wave}
      </small>
      <div className="kit-head">
        <h3>{HEROES[h.id].name}</h3>
        <b>{DIRECTIVES[engine.directive].name}</b>
      </div>
      <p>
        {engine.lives} integrity · {engine.gold} credits · {h.kills} Warden
        kills
      </p>
      <div className="kit-timers">
        {slots.map((i) => (
          <div key={i}>
            {HEROES[h.id].arts[i].name}
            <b>{h.artCd[i] > 0 ? Math.ceil(h.artCd[i]) + "s" : "Ready"}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
