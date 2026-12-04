/**
 * Pure rules for problems (snags, slams, bite) and disasters.
 */
import { NOPE_COST } from "./constants.mjs";
import { nopeCost, resolveDisaster, parseSlamText } from "./rolls.mjs";

export const PROBLEM_TYPES = Object.freeze(["snag", "slam", "bite"]);

/**
 * Add a problem chosen by the GM to a rolled action state.
 * Slams start "pending" until the player accepts or nopes them.
 */
export function addProblem(state, { id, type, text = "", isSuper = false, targetUuid = null }) {
  if (state.status !== "rolled") throw new Error("Problems are added after the roll.");
  if (!PROBLEM_TYPES.includes(type)) throw new Error(`Unknown problem type ${type}`);
  const parsed = type === "slam" ? parseSlamText(text) : { text: String(text), super: false };
  const problem = {
    id, type, text: parsed.text,
    super: type === "slam" && (Boolean(isSuper) || parsed.super),
    targetUuid: targetUuid ?? state.rollerUuid,
    status: type === "slam" ? "pending" : "done"
  };
  const effects = type === "bite" ? [{ actorUuid: null, resource: "bite", delta: 1, reason: "problem" }] : [];
  return { state: { ...state, problems: [...(state.problems ?? []), problem] }, effects };
}

/**
 * A teammate steps in and takes a pending slam for its target.
 * The slam's original target is kept in `coveredUuid`.
 */
export function takeSlamFor(state, problemId, byUuid) {
  const problems = state.problems ?? [];
  const p = problems.find(x => x.id === problemId);
  if (!p || p.type !== "slam" || p.status !== "pending") throw new Error("This slam was already answered.");
  if (!byUuid || byUuid === p.targetUuid) throw new Error("Pick another character to take the slam.");
  const coveredUuid = p.coveredUuid ?? p.targetUuid;
  const next = problems.map(x => x.id === problemId ? { ...x, targetUuid: byUuid, coveredUuid } : x);
  return { ...state, problems: next };
}

/**
 * The player answers a pending slam.
 * - "accept": write the slam on the sheet.
 * - "nope": avoid it entirely (2 trouble, or 4 for a super slam).
 * - "nopeIntensifier": super slams only; pay one nope and take the plain slam.
 * @param {number|null} discounted  per-nope cost when gear applies (e.g. 1)
 */
export function answerSlam(state, problemId, choice, { discounted = null, traitKeys = [], source = null, byUuid = null } = {}) {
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
  } else if (choice === "avoid") {
    // A mod (Gravity Spasm, Chrono Clip, Guardian Mode...) avoids the slam; its cost is paid by the caller.
    if (!source) throw new Error("Name what avoids the slam.");
    status = "avoided";
  } else if (choice === "nopeIntensifier" && p.super) {
    const cost = nopeCost({ isSuper: true, full: false, discounted });
    effects.push({ actorUuid: p.targetUuid, resource: "trouble", delta: cost, reason: "nope" });
    effects.push({ actorUuid: p.targetUuid, resource: "slam", text: p.text, super: false, reason: "problem" });
    status = "partial";
  } else {
    throw new Error(`Invalid answer ${choice}`);
  }
  // Team Player (The Heart): 1 style when taking or noping a slam for someone else.
  if (p.coveredUuid && p.coveredUuid !== p.targetUuid && traitKeys.includes("teamPlayer")) {
    effects.push({ actorUuid: p.targetUuid, resource: "style", delta: 1, reason: "teamPlayer" });
  }
  const extra = choice === "avoid" ? { avoidedWith: source, avoidedBy: byUuid ?? p.targetUuid } : {};
  if (discounted !== null && choice !== "avoid") extra.discountedBy = source;
  const next = problems.map(x => x.id === problemId ? { ...x, status, ...extra } : x);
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
  const state = { version: 1, actorUuid, dice, automatic, reason, status: "open", result: null, doom: null, takenBy: null };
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

/**
 * Walking Disaster (The Guts): take a teammate's disaster (they must agree at the table).
 * The doom goes to the one who takes it, who also marks 2 style.
 */
export function takeDisaster(state, byUuid) {
  if (state.result?.outcome !== "disaster") throw new Error("Only a disaster can be taken.");
  if (state.doom) throw new Error("Doom was already recorded.");
  if (state.takenBy) throw new Error("Someone already took this disaster.");
  if (!byUuid || byUuid === state.actorUuid) throw new Error("Pick another character.");
  return {
    state: { ...state, takenBy: byUuid },
    effects: [{ actorUuid: byUuid, resource: "style", delta: 2, reason: "walkingDisaster" }]
  };
}

/** Who receives the doom of a disaster card. */
export function doomTarget(state) {
  return state.takenBy ?? state.actorUuid;
}

/** Record the doom earned from a disaster (text written by the player or GM). */
export function recordDoom(state, text) {
  if (state.result?.outcome !== "disaster") throw new Error("Only a disaster gives doom.");
  if (state.doom) throw new Error("Doom was already recorded.");
  const doom = String(text ?? "").trim();
  if (!doom) throw new Error("Describe the doom.");
  return {
    state: { ...state, doom },
    effects: [{ actorUuid: doomTarget(state), resource: "doom", text: doom, reason: "disaster" }]
  };
}

export { NOPE_COST };
