/**
 * Crew rules: fame tiers, perks, brands, hype and fractures.
 * Pure data and helpers, no Foundry dependencies.
 */
import { FAME_TIER_COSTS, BASE_HYPE, BASE_FRACTURE_SLOTS, FACTION_MIN, FACTION_MAX, BRANDS } from "./constants.mjs";

/**
 * Benefits gained when reaching each tier.
 * hype: +1 hype (boost or kick, players choose); thirdBrand: brand slots become 3;
 * factionShift: reminder to move factions; opportunities/challenges: GM reminders.
 */
export const FAME_TIERS = Object.freeze([
  { tier: 0, cost: FAME_TIER_COSTS[0], benefits: [] },
  { tier: 1, cost: FAME_TIER_COSTS[1], benefits: ["opportunities", "challenges", "rebrand"] },
  { tier: 2, cost: FAME_TIER_COSTS[2], benefits: ["neutralFactions", "freePortal"] },
  { tier: 3, cost: FAME_TIER_COSTS[3], benefits: ["fourFactions", "thirdBrand"] },
  { tier: 4, cost: FAME_TIER_COSTS[4], benefits: ["opportunities", "challenges", "hype"] },
  { tier: 5, cost: FAME_TIER_COSTS[5], benefits: [] }
]);

export const MAX_FAME = FAME_TIERS.length - 1;

/**
 * Crew perks, bought with crew style once their tier is reached.
 * Effects: hype (+1 hype), legacyEach (+1 legacy for every member),
 * factions (+1 with N factions), stylePerRun (crew style after each run),
 * reroll (reroll challenges), starting (can be the free starting perk).
 */
export const PERKS = Object.freeze({
  masks: { tier: 0, cost: 2, starting: true },
  advancedPortalTech: { tier: 0, cost: 2, starting: true },
  hazwear: { tier: 1, cost: 2 },
  stickerSpotted: { tier: 1, cost: 4, legacyEach: 1 },
  protectiveFans: { tier: 1, cost: 5, reroll: true },
  blurb: { tier: 1, cost: 5, factions: 2 },
  logicBinders: { tier: 2, cost: 3 },
  smallPressMerch: { tier: 2, cost: 4, hype: 1 },
  improvedHangout: { tier: 2, cost: 4 },
  diehardFans: { tier: 2, cost: 5, legacyEach: 1 },
  nameOnShoe: { tier: 3, cost: 5, hype: 1 },
  eponymous: { tier: 3, cost: 5, legacyEach: 1 },
  article: { tier: 3, cost: 5, factions: 2 },
  tastemakerFans: { tier: 3, cost: 5, stylePerRun: 2 },
  quantumHangout: { tier: 4, cost: 5 },
  imageRights: { tier: 4, cost: 5, legacyEach: 1 },
  screamingFans: { tier: 4, cost: 5, hype: 1 },
  coverStory: { tier: 4, cost: 5, legacyEach: 1 }
});

/** Crew style earned after a run for each brand that applied. */
export const BRAND_STYLE = 3;

export function nextTierCost(tier) {
  return tier >= MAX_FAME ? null : FAME_TIERS[tier + 1].cost;
}

/** @returns {{ ok: boolean, reason?: "max"|"style", cost?: number }} */
export function canRaiseFame(tier, crewStyle) {
  const cost = nextTierCost(tier);
  if (cost === null) return { ok: false, reason: "max" };
  if (crewStyle < cost) return { ok: false, reason: "style", cost };
  return { ok: true, cost };
}

/**
 * Can the crew buy this perk?
 * The first perk can be one of the starting ones (Masks or Advanced Portal Tech) for free.
 * @returns {{ ok: boolean, reason?: string, cost?: number }}
 */
export function canBuyPerk(key, { tier, crewStyle, owned = [] }) {
  const p = PERKS[key];
  if (!p) return { ok: false, reason: "unknown" };
  if (owned.includes(key)) return { ok: false, reason: "owned" };
  if (p.tier > tier) return { ok: false, reason: "tier" };
  const free = p.starting && !owned.some(k => PERKS[k]?.starting);
  const cost = free ? 0 : p.cost;
  if (crewStyle < cost) return { ok: false, reason: "style", cost };
  return { ok: true, cost, free };
}

export function brandSlots(tier) {
  return tier >= 3 ? 3 : 2;
}

/** @returns {{ ok: boolean, reason?: "unknown"|"duplicate"|"full" }} */
export function canAddBrand(brands, brand, tier) {
  if (!BRANDS.includes(brand)) return { ok: false, reason: "unknown" };
  if (brands.includes(brand)) return { ok: false, reason: "duplicate" };
  if (brands.length >= brandSlots(tier)) return { ok: false, reason: "full" };
  return { ok: true };
}

/** Hype maxima: base + bonuses chosen when perks or tier 4 granted +1 hype. */
export function hypeMax(bonus = { boost: 0, kick: 0 }) {
  return { boost: BASE_HYPE.boost + (bonus.boost ?? 0), kick: BASE_HYPE.kick + (bonus.kick ?? 0) };
}

/**
 * Add a fracture. With every box full, the crew breaks up:
 * every member marks 1 doom and one or more must leave.
 */
export function addFracture(fractures, text, slots = BASE_FRACTURE_SLOTS) {
  if (fractures.length >= slots) return { fractures, breakUp: true };
  return { fractures: [...fractures, { text: String(text ?? "") }], breakUp: false };
}

/** Crew style earned at the end of a run: 3 per brand that applied, plus perks like Tastemaker Fans. */
export function endOfRunStyle(appliedBrands, ownedPerks = []) {
  const perkStyle = ownedPerks.reduce((n, k) => n + (PERKS[k]?.stylePerRun ?? 0), 0);
  return appliedBrands.length * BRAND_STYLE + perkStyle;
}

/** Move a faction relationship, clamped to −3..+3. */
export function shiftFaction(value, delta) {
  return Math.max(FACTION_MIN, Math.min(FACTION_MAX, value + delta));
}
