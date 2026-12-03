/**
 * Catalog of the 25 personality traits and how the system automates each one.
 * Pure data and helpers, no Foundry dependencies.
 *
 * mode:
 *  - "auto":    applied by the system without input (e.g. Show Off on tricks).
 *  - "card":    an option on the live action card (e.g. Patient, Double Dare).
 *  - "sheet":   a "Use" button on the character sheet (e.g. Pep Talk, Lucky).
 *  - "talent":  mark 1 trouble to turn a 1-3 into a 4/5 (button on the card).
 *  - "passive": narrative only; the sheet shows it as a reminder.
 * later: the part of the trait that arrives with a later stage (lab, downtime, mods).
 */
import { PERSONALITIES } from "./constants.mjs";

export const TRAITS = Object.freeze({
  // The Grit
  patient: { personality: "grit", mode: "card" },
  sacrificeBody: { personality: "grit", mode: "card" },
  diligent: { personality: "grit", mode: "passive", later: "lab" },
  walkItOff: { personality: "grit", mode: "auto" },
  skill: { personality: "grit", mode: "talent", specialty: true },
  // The Guts
  showOff: { personality: "guts", mode: "auto" },
  snake: { personality: "guts", mode: "passive" },
  doubleDare: { personality: "guts", mode: "card" },
  walkingDisaster: { personality: "guts", mode: "auto" },
  rawTalent: { personality: "guts", mode: "talent", specialty: true },
  // The Smarts
  lateralThinking: { personality: "smarts", mode: "card" },
  technobabble: { personality: "smarts", mode: "card", usesPerRun: 2 },
  powerUser: { personality: "smarts", mode: "passive", later: "mods" },
  readsTheManual: { personality: "smarts", mode: "passive", later: "mods" },
  knowHow: { personality: "smarts", mode: "talent", specialty: true },
  // The Heart
  teamPlayer: { personality: "heart", mode: "auto" },
  pepTalk: { personality: "heart", mode: "sheet", usesPerRun: 1 },
  middleFinger: { personality: "heart", mode: "card", usesPerRun: 1 },
  intuition: { personality: "heart", mode: "passive" },
  passion: { personality: "heart", mode: "talent", specialty: true },
  // The Chill
  steezey: { personality: "chill", mode: "auto" },
  ummGuys: { personality: "chill", mode: "passive" },
  buttonMasher: { personality: "chill", mode: "passive", later: "mods" },
  lucky: { personality: "chill", mode: "sheet", usesPerRun: 1 },
  quirk: { personality: "chill", mode: "talent", specialty: true }
});

/** Trait keys grouped by personality, in book order. */
export function traitsByPersonality() {
  const out = Object.fromEntries(Object.keys(PERSONALITIES).map(p => [p, []]));
  for (const [key, t] of Object.entries(TRAITS)) out[t.personality].push(key);
  return out;
}

export function usesPerRun(key) {
  return TRAITS[key]?.usesPerRun ?? 0;
}

/**
 * Can a character with `owned` traits (array of { key, personality }) take `key`?
 * One of your traits may come from another personality.
 * @returns {{ ok: boolean, reason?: "unknown"|"duplicate"|"offPersonality" }}
 */
export function canTakeTrait(owned, personality, key) {
  const t = TRAITS[key];
  if (!t) return { ok: false, reason: "unknown" };
  if (owned.some(o => o.key === key)) return { ok: false, reason: "duplicate" };
  if (personality && t.personality !== personality) {
    const offCount = owned.filter(o => o.personality && o.personality !== personality).length;
    if (offCount >= 1) return { ok: false, reason: "offPersonality" };
  }
  return { ok: true };
}

/** Extra slam boxes granted by traits (Walk It Off). */
export function bonusSlamSlots(traitKeys) {
  return traitKeys.includes("walkItOff") ? 1 : 0;
}
