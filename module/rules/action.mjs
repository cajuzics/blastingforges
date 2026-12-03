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

/**
 * @typedef {object} Contribution
 * @property {string} id            unique id within the card
 * @property {string} contributorUuid  the character who helps (or the roller)
 * @property {string} poolOwnerUuid    the actor whose pool is spent (character, or crew for hype)
 * @property {"attitude"|"turbo"|"hype"} pool
 * @property {"boost"|"kick"} kind
 */

export function newActionState({ rollerUuid, personality = "", description = "", isTrick = false } = {}) {
  return {
    version: 1,
    rollerUuid,
    personality,
    description,
    isTrick,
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
  return { ...state, dare: { gain: dare.gain, cost: dare.cost } };
}

/** Totals shown on the card before rolling. */
export function totals(state) {
  const boosts = state.contributions.filter(c => c.kind === "boost").length;
  const kicks = state.contributions.filter(c => c.kind === "kick").length + (state.dare?.gain === "kick" ? 1 : 0);
  const permanentDice = PERSONALITIES[state.personality]?.permanentDice ?? 0;
  const dice = actionPoolSize({ boosts, dareDie: state.dare?.gain === "die", permanentDice });
  const helpers = [...new Set(state.contributions.map(c => c.contributorUuid))].filter(u => u !== state.rollerUuid);
  return { boosts, kicks, dice, permanentDice, helpers };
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
export function resolveAction(state, results, { traitKeys = [], helperPersonalities = {} } = {}) {
  assertOpen(state);
  const { highest, outcome, doubles } = evaluatePool(results);
  const t = totals(state);
  const effects = [];
  const add = (actorUuid, resource, delta, reason) => effects.push({ actorUuid, resource, delta, reason });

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
  if (doubles && traitKeys.includes(TRAIT_KEYS.steezey)) add(state.rollerUuid, "style", 1, "steezey");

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
      worseProblems: state.isTrick,
      talentAvailable: hasTalent && canUpgradeWithTalent(outcome),
      talentUsed: false,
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
  if (state.isTrick) extra.push({ actorUuid: state.rollerUuid, resource: "style", delta: trickStyle(OUTCOMES.MIXED, r.kicks), reason: "trick" });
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
