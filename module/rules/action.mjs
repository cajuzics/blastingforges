/**
 * Pure state machine for a "live" action roll card.
 *
 * The card state lives in the chat message flags. Every change goes through these
 * functions, which return a new state and never mutate the input.
 */
import { OUTCOMES, PERSONALITIES, TALENT_TRAITS, TRAIT_KEYS } from "./constants.mjs";
import { evaluatePool, actionPoolSize, trickStyle, refillsAttitude, canUpgradeWithTalent } from "./rolls.mjs";

export const POOLS = Object.freeze(["attitude", "turbo", "hype"]);
export const DARE_GAINS = Object.freeze(["die", "kick", "clearTrouble"]);
export const DARE_COSTS = Object.freeze(["bite", "extraProblem", "trouble"]);

/** Trait options chosen on the card before rolling (see rules/traits.mjs). */
export const TRAIT_OPTIONS = Object.freeze({
  patient: [null, "die", "kick"], //      The Grit: +1d6 or +1 kick
  sacrificeBody: [false, true], //        The Grit: take a slam for +2d6
  doubleDare: [null, "die", "kick"], //   The Guts: mark 2 trouble for +2d6 or +2 kick (instead of a dare)
  lateralThinking: [false, true], //      The Smarts: creative trick, 1 style even on a failure
  technobabble: [false, true], //         The Smarts: 1 style and +1d6 (twice per run)
  buttonMasher: [null, "locked", "other"] // The Chill: use a locked mod (1 turbo) or another device's (2 turbo)
});

/** Turbo spent by Button Masher. */
export const BUTTON_MASHER_TURBO = Object.freeze({ locked: 1, other: 2 });

/** Middle Finger (The Heart): an automatic 6 with at most this many kicks. */
export const MIDDLE_FINGER_MAX_KICKS = 2;

function emptyTraitOptions() {
  return { patient: null, sacrificeBody: false, sacrificeText: "", doubleDare: null, lateralThinking: false, technobabble: false, buttonMasher: null };
}

/**
 * @typedef {object} Contribution
 * @property {string} id            unique id within the card
 * @property {string} contributorUuid  the character who helps (or the roller)
 * @property {string} poolOwnerUuid    the actor whose pool is spent (character, or crew for hype)
 * @property {"attitude"|"turbo"|"hype"} pool
 * @property {"boost"|"kick"} kind
 */

export function newActionState({ rollerUuid, personality = "", description = "", isTrick = false, traits = [] } = {}) {
  return {
    version: 1,
    rollerUuid,
    personality,
    description,
    isTrick,
    /** Trait keys the roller had when the card opened (refreshed on the roll). */
    traits: [...traits],
    traitOptions: emptyTraitOptions(),
    contributions: [],
    dare: null,
    status: "open",
    result: null
  };
}

function assertOpen(state) {
  if (state.status !== "open") throw new Error("This roll has already been made.");
}

export function setDescription(state, description) {
  assertOpen(state);
  return { ...state, description: String(description ?? "") };
}

export function setTrick(state, isTrick) {
  assertOpen(state);
  return { ...state, isTrick: Boolean(isTrick) };
}

export function addContribution(state, contribution) {
  assertOpen(state);
  if (!POOLS.includes(contribution.pool)) throw new Error(`Unknown pool ${contribution.pool}`);
  if (!["boost", "kick"].includes(contribution.kind)) throw new Error(`Unknown kind ${contribution.kind}`);
  if (state.contributions.some(c => c.id === contribution.id)) return state;
  return { ...state, contributions: [...state.contributions, { ...contribution }] };
}

export function removeContribution(state, id) {
  assertOpen(state);
  return { ...state, contributions: state.contributions.filter(c => c.id !== id) };
}

/** Only one dare per action roll. Pass null to clear it. */
export function setDare(state, dare) {
  assertOpen(state);
  if (dare === null) return { ...state, dare: null };
  if (!DARE_GAINS.includes(dare.gain)) throw new Error(`Unknown dare gain ${dare.gain}`);
  if (!DARE_COSTS.includes(dare.cost)) throw new Error(`Unknown dare cost ${dare.cost}`);
  // Double Dare replaces the dare.
  const traitOptions = { ...options(state), doubleDare: null };
  return { ...state, dare: { gain: dare.gain, cost: dare.cost }, traitOptions };
}

function options(state) {
  return { ...emptyTraitOptions(), ...(state.traitOptions ?? {}) };
}

/**
 * Set one trait option. The roller must have the trait.
 * Double Dare clears the dare; Lateral Thinking needs a trick.
 */
export function setTraitOption(state, key, value) {
  assertOpen(state);
  if (key === "sacrificeText") return { ...state, traitOptions: { ...options(state), sacrificeText: String(value ?? "") } };
  if (!(key in TRAIT_OPTIONS)) throw new Error(`Unknown trait option ${key}`);
  if (!TRAIT_OPTIONS[key].includes(value)) throw new Error(`Invalid value for ${key}`);
  const traitKey = key;
  if (value && !(state.traits ?? []).includes(traitKey)) throw new Error(`The roller doesn't have ${key}.`);
  const next = { ...state, traitOptions: { ...options(state), [key]: value } };
  if (key === "doubleDare" && value) next.dare = null;
  return next;
}

/**
 * Dice and kicks added by the roller's traits.
 * @returns {{ key: string, dice: number, kicks: number }[]}
 */
export function traitBonuses(state) {
  const o = options(state);
  const has = k => (state.traits ?? []).includes(k);
  const out = [];
  if (state.isTrick && has("showOff")) out.push({ key: "showOff", dice: 1, kicks: 0 });
  if (o.patient) out.push({ key: "patient", dice: o.patient === "die" ? 1 : 0, kicks: o.patient === "kick" ? 1 : 0 });
  if (o.sacrificeBody) out.push({ key: "sacrificeBody", dice: 2, kicks: 0 });
  if (o.doubleDare) out.push({ key: "doubleDare", dice: o.doubleDare === "die" ? 2 : 0, kicks: o.doubleDare === "kick" ? 2 : 0 });
  if (o.technobabble) out.push({ key: "technobabble", dice: 1, kicks: 0 });
  if (o.lateralThinking && state.isTrick) out.push({ key: "lateralThinking", dice: 0, kicks: 0 });
  if (o.buttonMasher) out.push({ key: "buttonMasher", dice: 0, kicks: 0 });
  return out;
}

/** Totals shown on the card before rolling. */
export function totals(state) {
  const bonuses = traitBonuses(state);
  const sum = k => bonuses.reduce((n, b) => n + b[k], 0);
  const boosts = state.contributions.filter(c => c.kind === "boost").length;
  const kicks = state.contributions.filter(c => c.kind === "kick").length + (state.dare?.gain === "kick" ? 1 : 0) + sum("kicks");
  const permanentDice = PERSONALITIES[state.personality]?.permanentDice ?? 0;
  const dice = actionPoolSize({ boosts: boosts + sum("dice"), dareDie: state.dare?.gain === "die", permanentDice });
  const helpers = [...new Set(state.contributions.map(c => c.contributorUuid))].filter(u => u !== state.rollerUuid);
  return { boosts, kicks, dice, permanentDice, helpers, bonuses };
}

/**
 * Resolve the roll with its dice results.
 *
 * @param {object} state
 * @param {number[]} results  d6 results
 * @param {object} ctx
 * @param {string[]} ctx.traitKeys            trait keys the roller has
 * @param {Object<string,string>} ctx.helperPersonalities  helper uuid -> personality key
 * @returns {object} new state with `result`, including the list of effects to apply
 */
export function resolveAction(state, results, { traitKeys = null, helperPersonalities = {}, middleFinger = false } = {}) {
  assertOpen(state);
  if (traitKeys) state = { ...state, traits: [...traitKeys] };
  traitKeys = state.traits ?? [];
  const o = options(state);
  const t = totals(state);
  if (middleFinger) {
    if (!traitKeys.includes("middleFinger")) throw new Error("The roller doesn't have Middle Finger.");
    if (t.kicks > MIDDLE_FINGER_MAX_KICKS) throw new Error(`Middle Finger allows at most ${MIDDLE_FINGER_MAX_KICKS} kicks.`);
    results = [6];
  }
  const { highest, outcome, doubles } = evaluatePool(results);
  const effects = [];
  const add = (actorUuid, resource, delta, reason) => effects.push({ actorUuid, resource, delta, reason });
  const roller = state.rollerUuid;

  // Trick: +1 style, +1 per kick, if it lands.
  if (state.isTrick) {
    const style = trickStyle(outcome, t.kicks);
    if (style) add(state.rollerUuid, "style", style, "trick");
  }

  // Dare gain "clear 1 trouble" and cost "mark 1 trouble" / "GM gains 1 bite".
  if (state.dare?.gain === "clearTrouble") add(state.rollerUuid, "trouble", -1, "dare");
  if (state.dare?.cost === "trouble") add(state.rollerUuid, "trouble", 1, "dare");
  if (state.dare?.cost === "bite") add(null, "bite", 1, "dare");

  // Steezey (The Chill): mark 1 style when rolling doubles.
  if (doubles && traitKeys.includes(TRAIT_KEYS.steezey)) add(roller, "style", 1, "steezey");

  // Card trait options.
  if (o.sacrificeBody && traitKeys.includes("sacrificeBody")) {
    effects.push({ actorUuid: roller, resource: "slam", text: o.sacrificeText, super: false, reason: "sacrificeBody" });
  }
  if (o.doubleDare && traitKeys.includes("doubleDare")) add(roller, "trouble", 2, "doubleDare");
  if (o.technobabble && traitKeys.includes("technobabble")) {
    add(roller, "style", 1, "technobabble");
    effects.push({ actorUuid: roller, resource: "traitUse", key: "technobabble", reason: "technobabble" });
  }
  const lateralStyle = state.isTrick && o.lateralThinking && traitKeys.includes("lateralThinking") && outcome === OUTCOMES.FAILURE;
  if (lateralStyle) add(roller, "style", 1, "lateralThinking");
  if (middleFinger) effects.push({ actorUuid: roller, resource: "traitUse", key: "middleFinger", reason: "middleFinger" });

  // Attitude refills.
  if (refillsAttitude(state.personality, { outcome, isTrick: state.isTrick, isSelf: true })) {
    add(state.rollerUuid, "attitude", 1, "refill");
  }
  for (const helper of t.helpers) {
    const p = helperPersonalities[helper];
    if (refillsAttitude(p, { outcome, isTrick: false, isSelf: false, helped: true })) {
      add(helper, "attitude", 1, "refill");
    }
  }

  const hasTalent = traitKeys.some(k => TALENT_TRAITS.includes(k));
  return {
    ...state,
    status: "rolled",
    result: {
      results,
      highest,
      outcome,
      doubles,
      dice: t.dice,
      kicks: t.kicks,
      problem: outcome !== OUTCOMES.SUCCESS || state.dare?.cost === "extraProblem",
      // Tricks and Button Masher make potential problems worse.
      worseProblems: state.isTrick || !!(o.buttonMasher && traitKeys.includes("buttonMasher")),
      talentAvailable: hasTalent && canUpgradeWithTalent(outcome),
      talentUsed: false,
      middleFinger,
      lateralStyle,
      effects
    }
  };
}

/**
 * Talent-type trait: mark 1 trouble to upgrade a 1-3 into a 4/5.
 * Returns the new state and the extra effects to apply.
 */
export function useTalent(state) {
  const r = state.result;
  if (state.status !== "rolled" || !r?.talentAvailable || r.talentUsed) throw new Error("Talent is not available.");
  const extra = [{ actorUuid: state.rollerUuid, resource: "trouble", delta: 1, reason: "talent" }];
  // A trick that was a failure now lands: award its style.
  // Lateral Thinking already gave 1 style for the failure: only the difference is added.
  if (state.isTrick) {
    const style = trickStyle(OUTCOMES.MIXED, r.kicks) - (r.lateralStyle ? 1 : 0);
    if (style > 0) extra.push({ actorUuid: state.rollerUuid, resource: "style", delta: style, reason: "trick" });
  }
  return {
    state: {
      ...state,
      result: {
        ...r,
        outcome: OUTCOMES.MIXED,
        talentAvailable: false,
        talentUsed: true,
        effects: [...r.effects, ...extra]
      }
    },
    effects: extra
  };
}
