import { SENTINEL_ROUTES, SENTINELS, isSentinel, type SentinelId } from "@/game/sentinels";
import { HUNTS, HUNTERS, isHunter, type HunterId } from "@/game/hunters";
import { BASES, ENEMIES, TOWERS, TOWER_ORDER, enemyTraitLine } from "@/game/config";
import { HEROES, HERO_ORDER } from "@/game/heroes";
import type { BaseClass, EnemyId, HeroId, MapId, TowerId } from "@/game/types";

export type StudioKind = "tower" | "enemy" | "world" | "hero";

export type StudioEntry = {
  id: string;
  name: string;
  group: string;
  kind: StudioKind;
  blurb: string;
  variants?: string[];
  tower?: TowerId;
  enemy?: EnemyId;
  world?: "globe" | "core" | "gate" | "pad";
  map?: MapId;
  hero?: HeroId;
  keep?: BaseClass;
};

const ENEMY_ORDER: EnemyId[] = [
  "mite",
  "brood",
  "husk",
  "spore",
  "myrmidon",
  "bloom",
  "titan",
  "colossus",
  "thorn",
  "drone",
  "walker",
  "siege",
  "gunship",
  "bulwark",
  "razor",
  "dread",
  "leviathan",
  "sentry",
  "chimera",
  "wraith",
  "amalgam",
  "specter",
  "overlord",
  "sovereign",
  "relic",
  "nidus",
  "skiff",
  "bastion",
  "shade",
  "herald",
  "howler",
  "marrow",
  "gnaw",
  "cinder",
  ...HUNTS.mycelion, ...HUNTS.forge, ...HUNTS.aegis,
  ...SENTINEL_ROUTES.mycelion,...SENTINEL_ROUTES.forge,...SENTINEL_ROUTES.aegis,
];

const FACTION_GROUP: Record<Exclude<EnemyId, HunterId | SentinelId>, string> = {
  mite: "Organic hosts",
  brood: "Organic hosts",
  husk: "Organic hosts",
  spore: "Organic hosts",
  myrmidon: "Organic hosts",
  bloom: "Organic hosts",
  titan: "Organic hosts",
  colossus: "Organic hosts",
  thorn: "Organic hosts",
  drone: "Mechanical hosts",
  walker: "Mechanical hosts",
  siege: "Mechanical hosts",
  gunship: "Mechanical hosts",
  bulwark: "Mechanical hosts",
  razor: "Mechanical hosts",
  dread: "Mechanical hosts",
  leviathan: "Mechanical hosts",
  sentry: "Mechanical hosts",
  chimera: "Hybrid hosts",
  wraith: "Hybrid hosts",
  amalgam: "Hybrid hosts",
  specter: "Hybrid hosts",
  overlord: "Hybrid hosts",
  sovereign: "Hybrid hosts",
  relic: "Hybrid hosts",
  nidus: "Organic hosts",
  skiff: "Mechanical hosts",
  bastion: "Hybrid hosts",
  shade: "Organic hosts",
  herald: "Hybrid hosts",
  howler: "Mechanical hosts",
  marrow: "Organic hosts",
  gnaw: "Hybrid hosts",
  cinder: "Mechanical hosts",
};

export const STUDIO_CATALOG: StudioEntry[] = [
  ...HERO_ORDER.map((id) => ({
    id,
    name: `${HEROES[id].name} · ${HEROES[id].title}`,
    group: "Wardens",
    kind: "hero" as const,
    blurb: HEROES[id].blurb,
    variants: ["Starter kit", "Cleared kit"],
    hero: id,
  })),
  ...TOWER_ORDER.map((id) => ({
    id,
    name: TOWERS[id].name,
    group: "Batteries",
    kind: "tower" as const,
    blurb: TOWERS[id].desc,
    variants: ["Rank 1", "Rank 2", "Rank 3"],
    tower: id,
  })),
  ...ENEMY_ORDER.map((id) => ({
    id,
    name: ENEMIES[id].name + (ENEMIES[id].boss ? " · boss" : ENEMIES[id].flying ? " · air" : ""),
    group: isSentinel(id) ? ({organic: "Mycelion sentinels", mech: "Kron Forge sentinels", hybrid: "Aegis Rift sentinels"})[SENTINELS[id].faction] : isHunter(id) ? ({organic: "Mycelion hunters", mech: "Kron Forge hunters", hybrid: "Aegis Rift hunters"})[HUNTERS[id].faction] : FACTION_GROUP[id],
    kind: "enemy" as const,
    blurb: `${ENEMIES[id].hp} hp · ${ENEMIES[id].speed.toFixed(2)} speed · ${ENEMIES[id].gold} cr · ${enemyTraitLine(ENEMIES[id])}`,
    enemy: id,
  })),
  {
    id: "globe-mycelion",
    name: "Mycelion",
    group: "Worlds",
    kind: "world",
    blurb: "Living crust. Veins and spore weather.",
    world: "globe",
    map: "mycelion",
  },
  {
    id: "globe-forge",
    name: "Kron Forge",
    group: "Worlds",
    kind: "world",
    blurb: "Plate metal and slag seas.",
    world: "globe",
    map: "forge",
  },
  {
    id: "globe-aegis",
    name: "Aegis Rift",
    group: "Worlds",
    kind: "world",
    blurb: "Rift stone and ice shelves.",
    world: "globe",
    map: "aegis",
  },
  ...(["organic","mech","hybrid"] as const).map(keep => ({
    id: "keep-" + keep,
    name: BASES[keep].keep,
    group: "Keeps",
    kind: "world" as const,
    blurb: BASES[keep].blurb,
    variants: ["Hull", "Fitted", "Overdrive"],
    world: "core" as const,
    keep,
  })),
  {
    id: "core",
    name: "Ward bases",
    group: "Keeps",
    kind: "world",
    blurb: "Biological, mechanical, and hybrid keeps. Fitted and overdrive show the add-on ranks.",
    variants: ["Hull", "Fitted", "Overdrive"],
    world: "core",
  },
  {
    id: "gate",
    name: "Spawn gate",
    group: "Worlds",
    kind: "world",
    blurb: "Where the hosts step onto the grid.",
    world: "gate",
  },
  {
    id: "pad",
    name: "Hex platform",
    group: "Worlds",
    kind: "world",
    blurb: "Lit pad. Batteries sit here.",
    world: "pad",
  },
];

export function studioEntry(id: string): StudioEntry {
  return STUDIO_CATALOG.find((e) => e.id === id) ?? STUDIO_CATALOG[0];
}
