// One reusable field kit per battle. Changing it is free between waves.
export const KITS = {
  snare: ["Sky net", "Slow incoming air units by 40% for 4s unless immune."],
  puncture: ["Breach rounds", "Tower hits ignore half the target’s armor."],
  ambush: ["Gate mines", "Each arrival loses 10% of its HP, up to 35."],
  rupture: ["Cold fracture", "Towers deal 20% extra damage to slowed targets."],
  bounty: ["Clean contract", "Earn 18 extra credits for each leak-free wave."],
  siphon: ["Flux siphon", "Each kill cuts 0.4s off Surge and Overclock."],
  echo: ["Second wind", "Launch a wave to take 6s off all Warden arts."],
  flare: ["Signal flare", "Mark bosses and elites for their first 9s."],
  defense: ["Last stand", "Towers hit 30% harder inside the keep perimeter."],
  shock: ["Backlash", "First leak each wave sends a 40-power shock through the field."],
} as const;
export type Kit = keyof typeof KITS;
export const kitIds = Object.keys(KITS) as Kit[];
