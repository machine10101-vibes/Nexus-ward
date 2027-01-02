import { useState } from "react";
import { X, Undo2, ChevronRight, Crosshair } from "lucide-react";
import {
  TOWERS,
  RANK_NOTES,
  coverageLabel,
  linkMultiplier,
  linkCycle,
  mixRangeMultiplier,
  towerStats,
  upgradeCost,
} from "@/game/config";
import { engine } from "@/game/engine";
import { sentinelFor } from "@/game/sentinels";
import { audio } from "@/game/audio";
import { useGameStore } from "@/game/store";
import type { Targeting, Tower, TowerId } from "@/game/types";

const modes: Record<Targeting, [string, string]> = {
  first: ["First", "Least distance left to the keep."],
  last: ["Last", "Most distance left on the route."],
  closest: ["Near", "Closest to this tower."],
  strongest: ["Strong", "Most health and shield combined."],
  weakest: ["Weak", "Least health and shield combined."],
  elite: ["Elite", "Elite or boss first, then nearest the exit."],
  guard: ["Guard", "Sentinel first, then nearest the exit."],
  hunt: ["Hunt", "Hunter first, then nearest the exit."],
  air: ["Air", "Air first, then ground. Enables lane bonuses."],
  ground: ["Ground", "Ground first, then air. Enables lane bonuses."],
  rush: [
    "Rush",
    "Earliest arrival at current speed, including slows and sprints.",
  ],
  shield: ["Shield", "Largest remaining shield, then nearest the exit."],
  marked: ["Marked", "Attack painted enemies while their damage mark lasts."],
  cast: ["Cast", "Soonest telegraphed skill, then nearest the exit."],
  counter: ["Counter", "Highest damage multiplier for this weapon type."],
};

function refresh() {
  audio.ui();
  useGameStore.getState().syncHud();
}

export function PlacementGuide({
  type,
  gold,
}: {
  type: TowerId;
  gold: number;
}) {
  const def = TOWERS[type];
  return (
    <div className="aim-guide hud-panel">
      <b style={{ color: def.color }}>{def.name}</b>
      <span>
        {coverageLabel(def)} · {def.range} range
      </span>
      <strong>
        {gold < def.cost
          ? "Need " + (def.cost - gold) + " cr"
          : gold - def.cost + " cr left"}
      </strong>
      <small>Tap a lit pad to build · {def.desc}</small>
    </div>
  );
}

// Primary volley before enemy-specific armor, lane bonuses, splash and secondary hits.
function forecast(t: Tower) {
  const stats = towerStats(TOWERS[t.type], t.level);
  const rate = stats.fireRate * engine.batteryHaste(t);
  const volley =
    stats.damage *
    linkMultiplier(engine.linkCount(t)) *
    engine.towerPower(t) *
    (t.level === 3 ? 1.12 : 1) *
    (t.level === 3 && t.type === "pulse" ? 2 : 1);
  return {
    volley,
    rate,
    dps: volley * rate,
    range: stats.range * engine.reachScale(t),
  };
}

function Orders({ t }: { t: Tower }) {
  const peers = engine.towers.filter(
    (o) => o.type === t.type && o.targeting !== t.targeting,
  ).length;
  return (
    <>
      <p className="aim-note">
        <b>{modes[t.targeting][0]}</b> · {modes[t.targeting][1]}
      </p>
      <div className="aim-grid">
        {engine.targetOrder(t.type).map((mode) => (
          <button
            key={mode}
            title={modes[mode][1]}
            aria-pressed={t.targeting === mode}
            onClick={() => {
              engine.setTargeting(mode);
              refresh();
            }}
          >
            {modes[mode][0]}
          </button>
        ))}
      </div>
      <div className="aim-actions">
        {peers > 0 && (
          <button
            onClick={() => {
              engine.syncFamily();
              refresh();
            }}
          >
            Sync {peers} more · {TOWERS[t.type].short}
          </button>
        )}
        {engine.canUndoSync(t.type) && (
          <button
            onClick={() => {
              engine.undoSync();
              refresh();
            }}
          >
            <Undo2 size={14} /> Undo sync
          </button>
        )}
      </div>
    </>
  );
}

export function TowerCard({ t }: { t: Tower }) {
  const hud = useGameStore((s) => s.hud);
  const [view, setView] = useState("Upgrade");
  const def = TOWERS[t.type],
    notes = RANK_NOTES[t.type];
  const setup = hud.phase === "build";
  const tabs = ["Upgrade"];
  if (!def.field) tabs.push("Targeting");
  if (setup && sentinelFor(engine.map.id, engine.stage) && !engine.breach)
    tabs.push("Workshop");
  const tab = tabs.includes(view) ? view : "Upgrade";
  const refund = engine.refundFor(t),
    undo = engine.rankRefund(t);
  const links = engine.linkCount(t),
    mix = engine.mixCount(t);
  const stats = forecast(t);
  const next = t.level < 3 ? forecast({ ...t, level: t.level + 1 }) : null;
  const cost = upgradeCost(def.cost, t.level);
  const boost = engine.boostedId === t.id;
  const cells = engine.cells;
  const pct = (n: number) => Math.round((n - 1) * 100);
  const bonuses = [
    links &&
      links +
        " linked · +" +
        pct(linkMultiplier(links)) +
        "% damage · +" +
        pct(linkCycle(links)) +
        "% speed",
    mix && "+" + pct(mixRangeMultiplier(mix)) + "% reach",
    engine.linkedToRelay(t) && "Relay +12%",
    engine.time < t.sapUntil && "Sapped −38%",
    engine.laneHot(t) && "Lane +12%",
    engine.crossCover(t) && "Cross +6%",
    boost && "Amplified +30%",
    setup && hud.autoWave && "Auto held",
  ].filter(Boolean);
  return (
    <section className="aim-panel hud-panel" aria-label="Tower controls">
      <header>
        <div>
          <b style={{ color: def.color }}>{def.name}</b>
          <span>
            Rank {t.level} · {coverageLabel(def)} · {t.kills} kills
          </span>
        </div>
        <button
          aria-label="Close tower controls"
          onClick={() => {
            engine.selectedTower = null;
            refresh();
          }}
        >
          <X size={18} />
        </button>
      </header>
      <nav>
        {tabs.map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => setView(name)}
          >
            {name}
          </button>
        ))}
      </nav>
      {tab === "Targeting" ? (
        <Orders t={t} />
      ) : tab === "Workshop" ? (
        <>
          <div className="aim-boost">
            <span>Amplify · one wave</span>
            <b>{cells} cells</b>
          </div>
          <div className="aim-boost">
            <strong>
              {stats.dps.toFixed(1)}{" "}
              {!boost && " → " + (stats.dps * 1.3).toFixed(1)} DPS
            </strong>
            <span>{boost ? "Active" : "+30% damage"}</span>
          </div>
          <p>
            Earn one cell per Sentinel. Sell the boosted tower before launch to
            get both cells back.
          </p>
          <button
            className="aim-buy"
            disabled={cells < 2 || engine.boostedId !== null}
            onClick={() => {
              engine.workshop("boost");
              refresh();
            }}
          >
            {boost
              ? "Amplified"
              : engine.boostedId !== null
                ? "Another tower is amplified"
                : cells < 2
                  ? "Need " + (2 - cells) + " more"
                  : "Amplify · 2 cells"}
          </button>
        </>
      ) : (
        <>
          <div className="aim-stats">
            {(["dps", "volley", "rate", "range"] as const).map((key, i) => {
              const decimals = i === 2 ? 2 : 1;
              return (
                <div key={key}>
                  <span>{["Base DPS", "Volley", "Rate / s", "Range"][i]}</span>
                  <b>{stats[key].toFixed(decimals)}</b>
                  {next && (
                    <strong>
                      <ChevronRight size={12} />
                      {next[key].toFixed(decimals)}
                    </strong>
                  )}
                </div>
              );
            })}
          </div>
          {bonuses.length > 0 && (
            <p className="aim-bonus">{bonuses.join(" · ")}</p>
          )}
          <p>
            <b>{t.level === 1 ? "Rank 2" : notes.overdrive}</b> ·{" "}
            {t.level === 1 ? notes.r2 : notes.r3}
          </p>
          {!next && (
            <div className="aim-actions">
              <button
                disabled={!setup}
                aria-pressed={t.tune === "range"}
                onClick={() => {
                  engine.tuneSelected("range");
                  refresh();
                }}
              >
                +15% reach ·{" "}
                {forecast({ ...t, tune: "range" }).range.toFixed(1)}
              </button>
              <button
                disabled={!setup}
                aria-pressed={t.tune === "cycle"}
                onClick={() => {
                  engine.tuneSelected("cycle");
                  refresh();
                }}
              >
                +15% rate · {forecast({ ...t, tune: "cycle" }).rate.toFixed(2)}
                /s
              </button>
            </div>
          )}
          <div className="aim-boost">
            <span>
              <Crosshair size={13} />{" "}
              {def.field ? "All ground" : modes[t.targeting][0]}
            </span>
            {undo > 0 && (
              <button
                onClick={() => {
                  engine.undoRank();
                  refresh();
                }}
              >
                <Undo2 size={14} /> Undo rank +{undo}
              </button>
            )}
          </div>
          <div className="aim-actions">
            {next && (
              <button
                className="aim-buy"
                title="Upgrade (U)"
                disabled={hud.gold < cost}
                onClick={() => {
                  engine.upgradeSelected();
                  refresh();
                }}
              >
                {hud.gold < cost
                  ? "Need " + (cost - hud.gold) + " cr"
                  : "Rank " + (t.level + 1) + " · " + cost + " cr"}
              </button>
            )}
            <button
              title="Sell tower (X)"
              onClick={() => {
                engine.sellSelected();
                refresh();
              }}
            >
              {refund === t.invested ? "Sell" : "Salvage"} +{refund}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
