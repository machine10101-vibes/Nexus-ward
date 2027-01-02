// The default leaves the Warden's class-specific targeting intact.
export const DIRECTIVES = {
  standard: {
    name: "Standard",
    effect: "Use the Warden’s usual targeting.",
  },
  intercept: {
    name: "Intercept",
    effect:
      "Target the enemy nearest the exit. Deal +25% within 6 units of the exit.",
  },
  execute: {
    name: "Execute",
    effect:
      "Target the lowest health percentage. Deal +20% at or below 32% health.",
  },
  siege: {
    name: "Siege",
    effect: "Prioritize bosses and elites. Deal +20% against both.",
  },
  salvage: {
    name: "Salvage",
    effect: "Earn 3 extra credits per Warden kill, up to 15 each wave.",
  },
  channel: {
    name: "Channel",
    effect: "Each basic attack cuts the longest active art cooldown by 0.35s.",
  },
} as const;

export type Directive = keyof typeof DIRECTIVES;
export const directiveIds = Object.keys(DIRECTIVES) as Directive[];
