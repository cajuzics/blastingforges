/**
 * Pure rules for problems (snags, slams, bite) and disasters.
 */
import { NOPE_COST } from "./constants.mjs";
import { nopeCost, resolveDisaster } from "./rolls.mjs";

export const PROBLEM_TYPES = Object.freeze(["snag", "slam", "bite"]);

/**
 * Add a problem chosen by the GM to a rolled action state.
 * Slams start "pending" until the player accepts or nopes them.
 */
export function addProblem(state, { id, type, text = "", isSuper = false, targetUuid = null }) {
  if (state.status !== "rolled") throw new Error("Problems are added after the roll.");
  if (!PROBLEM_TYPES.includes(type)) throw new Error(`Unknown problem type ${type}`);
  const problem = {
    id, type, text: String(text),
    super: type === "slam" && Boolean(isSuper),
    targetUuid: targetUuid ?? state.rollerUuid,
    status: type === "slam" ? "pending" : "done"
  };
  const effects = type === "bite" ? [{ actorUuid: null, resource: "bite", delta: 1, reason: "problem" }] : [];
  return { state: { ...state, problems: [...(state.problems ?? []), problem] }, effects };
}

/**
 * The player answers a pending slam.
 * - "accept": write the slam on the sheet.
 * - "nope": avoid it entirely (2 trouble, or 4 for a super slam).
 * - "nopeIntensifier": super slams only; pay one nope and take the plain slam.
 * @param {number|null} discounted  per-nope cost when gear applies (e.g. 1)
 */
export function answerSlam(state, problemId, choice, { discounted = null } = {}) {
  const problems = state.problems ?? [];
  const p = problems.find(x => x.id === problemId);
  if (!p || p.type !== "slam" || p.status !== "pending") throw new Error("This slam was already answered.");
  const effects = [];
  let status;
  if (choice === "accept") {
    effects.push({ actorUuid: p.targetUuid, resource: "slam", text: p.text, super: p.super, reason: "problem" });
    status = "accepted";
  } else if (choice === "nope") {
    const cost = nopeCost({ isSuper: p.super, full: true, discounted });
    effects.push({ actorUuid: p.targetUuid, resource: "trouble", delta: cost, reason: "nope" });
    status = "noped";
  } else if (choice === "nopeIntensifier" && p.super) {
    const cost = nopeCost({ isSuper: true, full: false, discounted });
    effects.push({ actorUuid: p.targetUuid, resource: "trouble", delta: cost, reason: "nope" });
    effects.push({ actorUuid: p.targetUuid, resource: "slam", text: p.text, super: false, reason: "problem" });
    status = "partial";
  } else {
    throw new Error(`Invalid answer ${choice}`);
  }
  const next = problems.map(x => x.id === problemId ? { ...x, status } : x);
  return { state: { ...state, problems: next }, effects };
}

/* -------------------------------------------- */
/*  Disaster                                    */
/* -------------------------------------------- */

/**
 * @param {object} opts
 * @param {boolean} opts.automatic  disaster strikes without a roll (8th trouble, no slam box)
 * @param {string}  opts.reason     "endOfRun" | "troubleFull" | "slamsFull" | "bite"
 */
export function newDisasterState({ actorUuid, dice = 0, automatic = false, reason = "endOfRun" }) {
  const state = { version: 1, actorUuid, dice, automatic, reason, status: "open", result: null, doom: null };
  if (automatic) {
    state.status = "rolled";
    state.result = { results: [], highest: 0, outcome: "disaster", effects: [] };
  }
  return state;
}

export function rollDisasterState(state, results) {
  if (state.status !== "open") throw new Error("This disaster was already resolved.");
  const r = resolveDisaster(results);
  const effects = [];
  if (r.style) effects.push({ actorUuid: state.actorUuid, resource: "style", delta: r.style, reason: "disaster" });
  if (r.trouble) effects.push({ actorUuid: state.actorUuid, resource: "trouble", delta: r.trouble, reason: "disaster" });
  return { ...state, status: "rolled", result: { results, highest: r.highest, outcome: r.outcome, effects } };
}

/** Record the doom earned from a disaster (text written by the player or GM). */
export function recordDoom(state, text) {
  if (state.result?.outcome !== "disaster") throw new Error("Only a disaster gives doom.");
  if (state.doom) throw new Error("Doom was already recorded.");
  const doom = String(text ?? "").trim();
  if (!doom) throw new Error("Describe the doom.");
  return {
    state: { ...state, doom },
    effects: [{ actorUuid: state.actorUuid, resource: "doom", text: doom, reason: "disaster" }]
  };
}

export { NOPE_COST };
