/**
 * Pure rule helpers for rolls. No Foundry dependencies, so they can be unit tested.
 */
import {
  OUTCOMES, DISASTER_OUTCOMES, TROUBLE_MAX, PERSONALITIES
} from "./constants.mjs";

/**
 * Classify the highest die of an action roll.
 * @param {number} highest
 * @returns {"success"|"mixed"|"failure"}
 */
export function actionOutcome(highest) {
  if (highest >= 6) return OUTCOMES.SUCCESS;
  if (highest >= 4) return OUTCOMES.MIXED;
  return OUTCOMES.FAILURE;
}

/**
 * Evaluate a pool of d6 results: take the highest, detect doubles.
 * @param {number[]} results
 */
export function evaluatePool(results) {
  if (!results.length) throw new Error("A pool needs at least one die.");
  const highest = Math.max(...results);
  const counts = new Map();
  for (const r of results) counts.set(r, (counts.get(r) ?? 0) + 1);
  const doubles = [...counts.values()].some(c => c >= 2);
  return { highest, outcome: actionOutcome(highest), doubles };
}

/**
 * Number of dice in an action roll.
 * Base 1d6, +1 per boost spent (attitude, turbo, hype, teammates),
 * +1 if the dare grants a die, +permanent dice (The Chill), +trait dice.
 */
export function actionPoolSize({ boosts = 0, dareDie = false, permanentDice = 0, traitDice = 0 } = {}) {
  return 1 + boosts + (dareDie ? 1 : 0) + permanentDice + traitDice;
}

/**
 * Style earned by a trick. Only lands on success or mixed success.
 * Each kick spent on the roll adds +1 style when the trick lands.
 */
export function trickStyle(outcome, kicks = 0) {
  if (outcome === OUTCOMES.FAILURE) return 0;
  return 1 + kicks;
}

/** Talent-type traits upgrade a 1-3 into a 4/5 for 1 trouble. */
export function canUpgradeWithTalent(outcome) {
  return outcome === OUTCOMES.FAILURE;
}

/**
 * Does this personality refill 1 attitude after a roll?
 * @param {string} personality key
 * @param {object} ctx { outcome, isTrick, isSelf, isNearbyTeammate, helped }
 */
export function refillsAttitude(personality, { outcome, isTrick = false, isSelf = true, isNearbyTeammate = false, helped = false } = {}) {
  const rule = PERSONALITIES[personality]?.refill;
  switch (rule) {
    case "anyFailure": return isSelf && outcome === OUTCOMES.FAILURE;
    case "anyTrick": return isSelf && isTrick;
    case "selfOrNearbyFailure": return outcome === OUTCOMES.FAILURE && (isSelf || isNearbyTeammate);
    case "selfOrHelpedSuccess": return outcome === OUTCOMES.SUCCESS && (isSelf || helped);
    default: return false;
  }
}

/* -------------------------------------------- */
/*  Trouble and disaster                        */
/* -------------------------------------------- */

/**
 * Mark trouble and report whether a disaster is triggered.
 * Trouble never goes above the maximum; reaching the last box triggers a disaster.
 */
export function markTrouble(current, amount = 1, max = TROUBLE_MAX) {
  const value = Math.max(0, Math.min(max, current + amount));
  const triggersDisaster = amount > 0 && current < max && value >= max;
  return { value, triggersDisaster };
}

/**
 * Disaster pool: 1d6 per empty trouble box, plus bonus dice (Walking Disaster).
 * With no empty boxes and no bonus, the disaster strikes automatically.
 */
export function disasterPoolSize(trouble, { bonusDice = 0, max = TROUBLE_MAX } = {}) {
  return Math.max(0, max - trouble) + bonusDice;
}

export function disasterOutcome(highest) {
  if (highest >= 6) return DISASTER_OUTCOMES.EASY;
  if (highest >= 4) return DISASTER_OUTCOMES.CLOSE_CALL;
  return DISASTER_OUTCOMES.DISASTER;
}

/**
 * Resolve a disaster roll from its dice (empty array = automatic disaster).
 * Returns the outcome and the resource changes it applies.
 */
export function resolveDisaster(results) {
  if (!results.length) {
    return { highest: 0, outcome: DISASTER_OUTCOMES.DISASTER, style: 0, trouble: 0, doom: 1 };
  }
  const highest = Math.max(...results);
  const outcome = disasterOutcome(highest);
  return {
    highest,
    outcome,
    style: outcome === DISASTER_OUTCOMES.EASY ? 1 : 0,
    trouble: outcome === DISASTER_OUTCOMES.CLOSE_CALL ? 1 : 0,
    doom: outcome === DISASTER_OUTCOMES.DISASTER ? 1 : 0
  };
}

/* -------------------------------------------- */
/*  Slams                                       */
/* -------------------------------------------- */

/**
 * Trouble cost to nope a slam.
 * @param {object} opts
 * @param {boolean} opts.isSuper     super slams need two nopes to avoid entirely
 * @param {boolean} opts.full        nope the whole super slam (true) or only the intensifier (false)
 * @param {number}  opts.discounted  cost per nope when gear applies (e.g. 1), otherwise 2
 */
export function nopeCost({ isSuper = false, full = true, discounted = null } = {}) {
  const perNope = discounted ?? 2;
  const nopes = isSuper && full ? 2 : 1;
  return perNope * nopes;
}

/**
 * Add a slam. Returns the new list and whether a disaster is triggered
 * (no free box left).
 */
export function addSlam(slams, slam, slots) {
  if (slams.length >= slots) return { slams, triggersDisaster: true };
  return { slams: [...slams, normalizeSlam(slam)], triggersDisaster: false };
}

/**
 * Typing "super" in front of a slam makes it a super slam:
 * "Super bruised", "super-bruised" and "superbruised" all become { text: "bruised", super: true }.
 * A slam already marked super stays super. "Super" alone is left as text.
 */
export function parseSlamText(text = "") {
  const raw = String(text ?? "").trim();
  const m = raw.match(/^super[\s\-_:]*(.+)$/i);
  if (!m) return { text: raw, super: false };
  return { text: m[1].trim(), super: true };
}

/** A slam with its "super" prefix turned into the flag. */
export function normalizeSlam(slam = {}) {
  const parsed = parseSlamText(slam.text);
  return { ...slam, text: parsed.text, super: Boolean(slam.super) || parsed.super };
}

/** Clean-up: super slams lose only the intensifier, normal slams clear. */
export function cleanupSlams(slams) {
  return slams.filter(s => s.super).map(s => ({ ...s, super: false }));
}

/* -------------------------------------------- */
/*  Epilogue and fame                           */
/* -------------------------------------------- */

/** Epilogue dice: 1d6 per 2 doom (low point), 1d6 per 2 legacy (high point). */
export function epilogueDice(doom, legacy) {
  return { low: Math.floor(doom / 2), high: Math.floor(legacy / 2) };
}

/** Epilogue band from the highest die (0 dice = mildest band). */
export function epilogueBand(highest) {
  if (highest >= 6) return 3;
  if (highest >= 4) return 2;
  return 1;
}
