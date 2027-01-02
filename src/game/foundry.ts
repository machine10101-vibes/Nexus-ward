export const MODULE_SLOTS = 2;
export const KEEP_RADIUS = 6;
export const RELAY_BONUS = 0.12;
export const REPRISAL_DAMAGE = 40;
export const BROKER_PAY = 12;
export const MODULES = {
  radar: { name: "Radar", detail: "Reveal cloaked enemies within 6 units of the keep." },
  relay: { name: "Relay", detail: "Towers within 6 units of the keep fire 12% faster." },
  mender: { name: "Mender", detail: "Repair 1 integrity every third consecutive clean wave while fitted." },
  reprisal: { name: "Reprisal", detail: "After surviving a damaging leak, hit enemies within 6 units for 40 damage once per wave." },
  broker: { name: "Broker", detail: "Earn 12 credits for the first elite or boss killed each wave." },
} as const;
export type ModuleId = keyof typeof MODULES;
export const moduleIds = Object.keys(MODULES) as ModuleId[];
export function newKeepReport() {
  return { caught: 0, healed: 0, kills: 0, scans: 0, pulses: 0, credits: 0 };
}
