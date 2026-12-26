import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { AdditiveBlending, Color, DoubleSide, MeshBasicMaterial, type Group, type Mesh } from "three";
import { engine } from "@/game/engine";
import {
  ENEMIES,
  MAX_ENEMIES,
  MAX_FLOATERS,
  SKILL_TINT,
  SKILL_WIND,
  SYN_RANGE,
  TOWERS,
  coverageLabel,
  linkCycle,
  linkMultiplier,
  mixRangeMultiplier,
  telegraphLeft,
} from "@/game/config";
import { useGameStore } from "@/game/store";
import type { TowerId } from "@/game/types";

const PI = Math.PI;

/** How many batteries of another kind would stand within link range of a spot. */
export function mixNear(x: number, z: number, type: TowerId) {
  const r2 = SYN_RANGE * SYN_RANGE;
  let n = 0;
  for (const t of engine.towers) {
    if (t.type === type) continue;
    const dx = t.x - x;
    const dz = t.z - z;
    if (dx * dx + dz * dz <= r2) n += 1;
  }
  return n;
}

/** Cost, coverage and link bonuses, floating over the pad under the pointer. */
export function GhostTag({ type, gold }: { type: TowerId; gold: number }) {
  const def = TOWERS[type];
  const short = def.cost - gold;
  const pad = engine.hoverPad != null ? engine.padWorld[engine.hoverPad] : null;
  let links = 0;
  if (pad) {
    const r2 = SYN_RANGE * SYN_RANGE;
    for (const t of engine.towers) {
      if (t.type !== type) continue;
      const dx = t.x - pad.x;
      const dz = t.z - pad.z;
      if (dx * dx + dz * dz <= r2) links += 1;
    }
  }
  const bonus = links > 0 ? Math.round((linkMultiplier(links) - 1) * 100) : 0;
  const cycle = links > 0 ? Math.round((linkCycle(links) - 1) * 100) : 0;
  const reach = pad ? Math.round((mixRangeMultiplier(mixNear(pad.x, pad.z, type)) - 1) * 100) : 0;
  return (
    <Html position={[0, 2.2, 0]} center sprite pointerEvents="none" zIndexRange={[9, 9]} style={{ pointerEvents: "none" }}>
      <div className="ghost-tag">
        <span className="ghost-tag-cost">
          {def.short} · {def.cost} cr
        </span>
        <span>{coverageLabel(def)}</span>
        {bonus > 0 ? <span>+{bonus}% link</span> : null}
        {cycle > 0 ? <span>+{cycle}% cycle</span> : null}
        {reach > 0 ? <span>+{reach}% reach</span> : null}
        {short > 0 ? <span className="ghost-tag-short">need {short} more</span> : <span>{gold - def.cost} cr left</span>}
      </div>
    </Html>
  );
}

/** Dashes from the hovered pad to same-type batteries that would link with it. */
export function SynergyPreview() {
  const buildType = useGameStore((s) => s.buildType);
  const hover = useGameStore((s) => s.hoverPad);
  const mat = useMemo(
    () => new MeshBasicMaterial({ transparent: true, opacity: 0.75, blending: AdditiveBlending, depthWrite: false, toneMapped: false }),
    [],
  );
  useFrame(() => {
    if (buildType) mat.color.set(TOWERS[buildType].color).multiplyScalar(1.5);
  });
  if (!buildType || hover == null || engine.occupied[hover] !== -1) return null;
  const pad = engine.padWorld[hover];
  if (!pad) return null;
  const r2 = SYN_RANGE * SYN_RANGE;
  const links = engine.towers.filter((t) => t.type === buildType && (t.x - pad.x) ** 2 + (t.z - pad.z) ** 2 <= r2);
  return (
    <group>
      {links.map((t) => {
        const len = Math.hypot(t.x - pad.x, t.z - pad.z) || 0.001;
        const ticks = Math.max(2, Math.round(len / 0.34));
        return (
          <group key={t.id} position={[pad.x, 0.24, pad.z]} rotation={[0, Math.atan2(t.x - pad.x, t.z - pad.z), 0]}>
            {Array.from({ length: ticks }, (_, k) => (
              <mesh key={k} position={[0, 0, ((k + 0.5) / ticks) * len]} material={mat}>
                <boxGeometry args={[0.06, 0.04, 0.14]} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

/** A host winding up a skill shows it: a closing ring and a rising column in the skill's colour. */
export function SkillTelegraph() {
  const rings = useRef<(Mesh | null)[]>(Array(MAX_ENEMIES).fill(null));
  const closers = useRef<(Mesh | null)[]>(Array(MAX_ENEMIES).fill(null));
  const columns = useRef<(Mesh | null)[]>(Array(MAX_ENEMIES).fill(null));
  const mats = useMemo(
    () =>
      Array.from(
        { length: MAX_ENEMIES },
        () => new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: AdditiveBlending, side: DoubleSide }),
      ),
    [],
  );
  const tint = useMemo(() => new Color(), []);
  useFrame(() => {
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const ring = rings.current[i];
      const closer = closers.current[i];
      const column = columns.current[i];
      if (!ring || !closer || !column) continue;
      const e = engine.enemies[i];
      const skill = e?.alive ? ENEMIES[e.type].skill : undefined;
      const left = e?.alive ? telegraphLeft(skill, e.flying, e.skillT) : null;
      if (left == null) {
        ring.visible = closer.visible = column.visible = false;
        continue;
      }
      const k = 1 - left / SKILL_WIND;
      const wide = 0.75 + e.scale * 0.35;
      const m = mats[i];
      m.color.copy(tint.set(skill ? SKILL_TINT[skill] : "#ffffff")).multiplyScalar(1.3 + k);
      m.opacity = 0.45 + k * 0.5;
      ring.visible = closer.visible = column.visible = true;
      ring.position.set(e.x, 0.1, e.z);
      ring.scale.setScalar(wide * 1.25);
      // The inner ring closes onto the outer one as the skill lands.
      closer.position.set(e.x, 0.11, e.z);
      closer.scale.setScalar(wide * (2.6 - 1.35 * k));
      column.position.set(e.x, (e.flying ? e.y : 0) + 0.9, e.z);
      column.scale.set(wide * (0.5 + k * 0.6), 1 + k * 0.4, wide * (0.5 + k * 0.6));
      column.rotation.y = engine.visualTime * 3;
    }
  });
  return (
    <group>
      {mats.map((m, i) => (
        <group key={i}>
          <mesh ref={(el) => void (rings.current[i] = el)} rotation={[-PI / 2, 0, 0]} material={m} visible={false} renderOrder={6}>
            <ringGeometry args={[0.7, 0.8, 40]} />
          </mesh>
          <mesh ref={(el) => void (closers.current[i] = el)} rotation={[-PI / 2, 0, 0]} material={m} visible={false} renderOrder={6}>
            <ringGeometry args={[0.74, 0.77, 40]} />
          </mesh>
          <mesh ref={(el) => void (columns.current[i] = el)} material={m} visible={false} renderOrder={6}>
            <cylinderGeometry args={[0.02, 0.2, 1.6, 6, 1, true]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function FloaterLayer() {
  const refs = useRef<(Group | null)[]>(Array(MAX_FLOATERS).fill(null));
  const labels = useRef<(HTMLSpanElement | null)[]>(Array(MAX_FLOATERS).fill(null));
  useFrame(() => {
    for (let i = 0; i < MAX_FLOATERS; i++) {
      const f = engine.floaters[i];
      const g = refs.current[i];
      const el = labels.current[i];
      if (!g || !el) continue;
      if (!f.alive) {
        // drei's Html ignores a hidden parent, so the label hides itself.
        if (el.style.display !== "none") el.style.display = "none";
        continue;
      }
      g.position.set(f.x, f.y + 0.15, f.z);
      const k = Math.max(0, Math.min(1, f.ttl / 0.7));
      if (el.style.display !== "") el.style.display = "";
      if (el.textContent !== f.text) el.textContent = f.text;
      el.style.opacity = String(Math.min(1, k * 1.4));
      el.style.transform = `scale(${0.8 + k * 0.3})`;
    }
  });
  return (
    <group>
      {engine.floaters.map((f) => (
        <group key={f.slot} ref={(el) => void (refs.current[f.slot] = el)}>
          <Html sprite center pointerEvents="none" zIndexRange={[8, 8]} style={{ pointerEvents: "none" }}>
            <span ref={(el) => void (labels.current[f.slot] = el)} className="hud-floater" style={{ display: "none" }} />
          </Html>
        </group>
      ))}
    </group>
  );
}
