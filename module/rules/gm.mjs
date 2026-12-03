/**
 * GM tools: phases, progress/danger tracks, chases, refresh and clean-up.
 * Pure data and helpers, no Foundry dependencies.
 */
import { PHASES } from "./constants.mjs";

/* -------------------------------------------- */
/*  Phases                                      */
/* -------------------------------------------- */

/** The phase that usually follows `phase` (downtime loops back to a new run). */
export function nextPhase(phase) {
  const i = PHASES.indexOf(phase);
  return PHASES[(i + 1) % PHASES.length] ?? PHASES[0];
}

/**
 * When the phase lock is on, these kinds of edits only happen in the listed phases.
 * tinker: devices and mods (Actually Reads the Manual ignores this, see devices.canTinker).
 * beats: buying beats with style or trouble.
 * crewBuy: raising fame and buying crew perks.
 */
export const PHASE_LOCKS = Object.freeze({
  tinker: ["downtime"],
  beats: ["downtime"],
  crewBuy: ["cleanup", "downtime"]
});

export function phaseAllows(kind, { lockByPhase = false, phase = "run" } = {}) {
  if (!lockByPhase) return true;
  const allowed = PHASE_LOCKS[kind];
  return !allowed || allowed.includes(phase);
}

/** The character sheet tab that fits each phase. */
export const PHASE_TABS = Object.freeze({
  run: "main",
  disaster: "main",
  cleanup: "crew",
  downtime: "growth"
});

/* -------------------------------------------- */
/*  Tracks                                      */
/* -------------------------------------------- */

export const TRACK_KINDS = Object.freeze(["progress", "danger"]);
export const TRACK_MIN = 1;
export const TRACK_MAX = 12;
/** A 4-6 track is a good default pace. */
export const TRACK_DEFAULT = 4;

function clampSize(size) {
  const n = Math.round(Number(size) || TRACK_DEFAULT);
  return Math.max(TRACK_MIN, Math.min(TRACK_MAX, n));
}

export function newTrack({ id, name = "", kind = "progress", size = TRACK_DEFAULT, visible = true } = {}) {
  return {
    id: id ?? randomId(),
    name: String(name),
    kind: TRACK_KINDS.includes(kind) ? kind : "progress",
    size: clampSize(size),
    value: 0,
    visible: !!visible
  };
}

/** Mark (or clear, with a negative delta) a track. `filled` is true when it just became full. */
export function markTrack(track, delta = 1) {
  const value = Math.max(0, Math.min(track.size, track.value + delta));
  return { track: { ...track, value }, filled: value >= track.size && track.value < track.size };
}

/** Change a track's length; the marks never exceed the new size. */
export function resizeTrack(track, size) {
  const s = clampSize(size);
  return { ...track, size: s, value: Math.min(track.value, s) };
}

export function isFull(track) {
  return track.value >= track.size;
}

/* -------------------------------------------- */
/*  Chases                                      */
/* -------------------------------------------- */

export const CHASE_DEFAULTS = Object.freeze({ checkpoints: 4, danger: 4 });

/**
 * A chase is a run of checkpoints to a finish line while a danger track fills.
 * The players know how many checkpoints there are, even if the details are a surprise.
 */
export function newChase({ finish = "", stakes = "", checkpoints = CHASE_DEFAULTS.checkpoints, danger = CHASE_DEFAULTS.danger, labels = [] } = {}) {
  const n = Math.max(1, Math.min(TRACK_MAX, Math.round(Number(checkpoints) || CHASE_DEFAULTS.checkpoints)));
  return {
    active: true,
    finish: String(finish),
    stakes: String(stakes),
    checkpoints: Array.from({ length: n }, (_, i) => ({ label: String(labels[i] ?? ""), crossed: false })),
    danger: newTrack({ id: "chase-danger", kind: "danger", size: danger || CHASE_DEFAULTS.danger }),
    result: null
  };
}

export function chaseStatus(chase) {
  const crossed = chase.checkpoints.filter(c => c.crossed).length;
  return {
    crossed,
    total: chase.checkpoints.length,
    escaped: crossed >= chase.checkpoints.length,
    caught: isFull(chase.danger)
  };
}

/**
 * Cross the next checkpoint. On a failure (1-3) the crew still crosses, but slowly:
 * the danger track advances.
 * @param {"success"|"mixed"|"failure"} outcome
 */
export function crossCheckpoint(chase, outcome = "success") {
  if (chase.result) return { chase, escaped: false, caught: false };
  const checkpoints = chase.checkpoints.map(c => ({ ...c }));
  const next = checkpoints.find(c => !c.crossed);
  if (next) next.crossed = true;
  const danger = outcome === "failure" ? markTrack(chase.danger, 1).track : chase.danger;
  return settle({ ...chase, checkpoints, danger });
}

/** Advance or clear the chase's danger track (a problem, bite, or slowing the foe down). */
export function markChaseDanger(chase, delta = 1) {
  if (chase.result) return { chase, escaped: false, caught: false };
  return settle({ ...chase, danger: markTrack(chase.danger, delta).track });
}

/** The way is blocked: the GM adds checkpoints. */
export function addCheckpoints(chase, n = 1) {
  const extra = Array.from({ length: Math.max(0, n) }, () => ({ label: "", crossed: false }));
  return { ...chase, checkpoints: [...chase.checkpoints, ...extra].slice(0, TRACK_MAX * 2) };
}

/** Losing beats escaping: if the danger track fills, the crew is caught. */
function settle(chase) {
  const s = chaseStatus(chase);
  const result = s.caught ? "caught" : (s.escaped ? "escaped" : null);
  return { chase: { ...chase, result }, escaped: result === "escaped", caught: result === "caught" };
}

/* -------------------------------------------- */
/*  Refresh and clean-up                        */
/* -------------------------------------------- */

/**
 * Refresh (start of each run): attitude, turbo and once-per-run uses come back.
 * Returns an actor update for a character's system data (max values are derived).
 */
export function refreshCharacterUpdate(system) {
  return {
    "system.attitude.boost.value": system.attitude.boost.max ?? 0,
    "system.attitude.kick.value": system.attitude.kick.max ?? 0,
    "system.turbo.boost.value": system.turbo.boost.max ?? 0,
    "system.turbo.kick.value": system.turbo.kick.max ?? 0,
    "system.perRunUses": {}
  };
}

/** Refresh for the crew: hype comes back. */
export function refreshCrewUpdate(system) {
  return {
    "system.hype.boost.value": system.hype.boost.max ?? 0,
    "system.hype.kick.value": system.hype.kick.max ?? 0
  };
}

/** During the refresh the GM collects 1 bite per player. */
export function refreshBite(playerCount) {
  return Math.max(0, Math.floor(playerCount));
}

/** Personality style bonus at clean-up: +1 if the character showed their personality this run. */
export const PERSONALITY_STYLE_BONUS = 1;

/**
 * Clearing slams at clean-up: normal slams clear, super slams only lose the intensifier
 * (super bruised becomes bruised) and clear the next time.
 */
export function clearSlams(slams = []) {
  return slams.filter(s => s.super).map(s => ({ ...s, super: false }));
}

/** Clean-up for a character: slams clear, plus the optional personality style bonus. */
export function cleanupCharacterUpdate(system, { personalityBonus = false } = {}) {
  const update = { "system.slams": clearSlams(system.slams) };
  if (personalityBonus) update["system.style.value"] = (system.style.value ?? 0) + PERSONALITY_STYLE_BONUS;
  return update;
}

function randomId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
