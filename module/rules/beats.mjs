/**
 * Downtime beats, events (opportunities and challenges), Portal Discovery and the epilogue.
 * Pure data and helpers, no Foundry dependencies. Texts live in the language files as
 * short summaries; the full book text belongs to the private module.
 *
 * A beat's `effects` are applied in order:
 *  trait (+N traits), slam (+N slams), doom (±N), legacy (±N), fracture (±N crew fractures),
 *  crewStyle (+N), clearTrouble (N), roll ("opportunity" | "challenge" | "portal"), lab (In the Lab),
 *  teammate (prompt to pick a teammate who notices or is there).
 * `or` lists alternative effect sets; the player picks one.
 */

/** Order of the arc groups and what each one holds. */
export const BEAT_GROUPS = Object.freeze(["trait", "family", "angst", "personality", "crew", "other"]);

/** Arcs: one-time beats bought in order, at most one per arc each downtime. */
export const ARC_GROUPS = Object.freeze(["family", "angst", "personality"]);

const S = (cost, rest = {}) => ({ currency: "style", cost, ...rest });
const T = (cost, rest = {}) => ({ currency: "trouble", cost, ...rest });

export const BEATS = Object.freeze({
  // Trait beats (one-time)
  originStory: S(3, { group: "trait", effects: { trait: 1 } }),
  sharpened: S(4, { group: "trait", effects: { trait: 1 } }),

  // Family arc
  troubleAtHome: T(2, { group: "family", effects: { slam: 1, teammate: true } }),
  finalWarning: T(3, { group: "family", effects: { doom: 1 } }),
  lastStraw: T(4, { group: "family", effects: { slam: 1, doom: 1 } }),
  redemption: S(4, { group: "family", effects: { doom: -2 }, or: [{ legacy: 1 }, { trait: 1 }] }),

  // Angst arc
  angst: T(2, { group: "angst", effects: { slam: 1, teammate: true } }),
  struggling: T(3, { group: "angst", effects: { doom: 1 } }),
  darkness: T(4, { group: "angst", effects: { fracture: 1 } }),
  catharsis: S(4, { group: "angst", effects: { doom: -1, fracture: -1 }, or: [{ legacy: 1 }, { trait: 1 }] }),

  // Personality beats: a trait beat plus an arc, only for that personality
  grinding: S(2, { group: "trait", personality: "grit", effects: { trait: 1 } }),
  aGoal: S(1, { group: "personality", personality: "grit", effects: { slam: 1 } }),
  setbacks: S(2, { group: "personality", personality: "grit", effects: { slam: 1 } }),
  quitting: T(4, { group: "personality", personality: "grit", effects: { doom: 1, fracture: 1 } }),
  perseverance: S(3, { group: "personality", personality: "grit", effects: { doom: -1, fracture: -1, legacy: 2, trait: 1 } }),

  swagger: S(2, { group: "trait", personality: "guts", effects: { trait: 1 } }),
  spotlight: S(3, { group: "personality", personality: "guts", effects: { legacy: 1, fracture: 1 } }),
  starPower: S(2, { group: "personality", personality: "guts", effects: { legacy: 1, fracture: 1 } }),
  goingSolo: T(4, { group: "personality", personality: "guts", effects: { fracture: 1, doom: 1, slam: 1 } }),
  theIInTeam: S(1, { group: "personality", personality: "guts", effects: { legacy: -1, doom: -1, fracture: -2, crewStyle: 7, trait: 1 } }),

  research: S(2, { group: "trait", personality: "smarts", effects: { trait: 1 } }),
  inspiration: S(1, { group: "personality", personality: "smarts", effects: { teammate: true } }),
  results: S(2, { group: "personality", personality: "smarts", effects: { legacy: 1, teammate: true } }),
  unintendedConsequences: T(4, { group: "personality", personality: "smarts", effects: {}, or: [{ doom: 1 }, { fracture: 1 }] }),
  fullRealization: S(3, { group: "personality", personality: "smarts", effects: { legacy: 1, trait: 1 }, or: [{ doom: -1 }, { fracture: -1 }] }),

  devotion: S(2, { group: "trait", personality: "heart", effects: { trait: 1 } }),
  dalliance: S(2, { group: "personality", personality: "heart", effects: { legacy: 1 } }),
  catchingFeelings: S(1, { group: "personality", personality: "heart", effects: { legacy: 1, fracture: 1 } }),
  usOrThem: T(4, { group: "personality", personality: "heart", effects: { doom: 1, legacy: -1, fracture: 1 } }),
  loveConquersAll: S(3, { group: "personality", personality: "heart", effects: { doom: -1, fracture: -2, legacy: 1, trait: 1 } }),

  justVibin: S(2, { group: "trait", personality: "chill", effects: { trait: 1 } }),
  caughtInAPlot: S(1, { group: "personality", personality: "chill", effects: {} }),
  serendipity: S(2, { group: "personality", personality: "chill", effects: { legacy: 1 } }),
  inTooDeep: T(4, { group: "personality", personality: "chill", effects: { doom: 1, teammate: true } }),
  somehowWorksOut: S(3, { group: "personality", personality: "chill", effects: { doom: -1, legacy: 1, trait: 1 } }),

  // Crew beats (repeatable)
  opportunity: S(2, { group: "crew", effects: { roll: "opportunity" } }),
  challenge: T(5, { group: "crew", effects: { roll: "challenge" } }),
  fight: T(5, { group: "crew", effects: { fracture: 1 } }),
  makeUp: S(5, { group: "crew", effects: { fracture: -1 } }),

  // Other beats (repeatable)
  beingGood: S(1, { group: "other", effects: { clearTrouble: 2 } }),
  youEarnedIt: S(5, { group: "other", effects: { legacy: 1 } }),
  takeAnL: T(5, { group: "other", effects: { doom: 1 } }),
  inTheLab: S(1, { group: "other", effects: { lab: true } }),
  portalDiscovery: S(2, { group: "other", effects: { roll: "portal" } })
});

/** Diligent (The Grit): Being Good clears 1 more trouble, once per downtime. */
export const DILIGENT_BONUS = 1;

export function isOneTime(key) {
  const b = BEATS[key];
  return !!b && (b.group === "trait" || ARC_GROUPS.includes(b.group));
}

/** Beats of an arc, in the order they must be bought. */
export function arcBeats(group, personality = null) {
  return Object.keys(BEATS).filter(k => BEATS[k].group === group && (group !== "personality" || BEATS[k].personality === personality));
}

/** The beats a character can see, grouped (personality beats only for their personality). */
export function beatsFor(personality) {
  const out = Object.fromEntries(BEAT_GROUPS.map(g => [g, []]));
  for (const [key, b] of Object.entries(BEATS)) {
    if (b.personality && b.personality !== personality) continue;
    out[b.group].push(key);
  }
  return out;
}

/**
 * Can this character buy the beat now?
 * Style beats need the style; trouble beats can always be bought (trouble just clears to 0).
 * @param {object} p
 * @param {string} p.personality
 * @param {number} p.style
 * @param {number} p.trouble
 * @param {string[]} p.bought        one-time beats already bought
 * @param {string[]} p.arcsThisDowntime  arcs that already advanced this downtime
 * @returns {{ ok: boolean, reason?: string, cost?: number }}
 */
export function canBuyBeat(key, { personality = "", style = 0, trouble = 0, bought = [], arcsThisDowntime = [] } = {}) {
  const b = BEATS[key];
  if (!b) return { ok: false, reason: "unknown" };
  if (b.personality && b.personality !== personality) return { ok: false, reason: "personality" };
  if (isOneTime(key) && bought.includes(key)) return { ok: false, reason: "bought" };
  if (ARC_GROUPS.includes(b.group)) {
    const arc = arcBeats(b.group, personality);
    const next = arc.find(k => !bought.includes(k));
    if (next !== key) return { ok: false, reason: "order" };
    if (arcsThisDowntime.includes(b.group)) return { ok: false, reason: "arcThisDowntime" };
  }
  if (b.currency === "style" && style < b.cost) return { ok: false, reason: "style", cost: b.cost };
  return { ok: true, cost: b.cost };
}

/** Resources after paying for a beat. */
export function payBeat(key, { style = 0, trouble = 0 } = {}) {
  const b = BEATS[key];
  if (b.currency === "style") return { style: style - b.cost, trouble };
  return { style, trouble: Math.max(0, trouble - b.cost) };
}

/** The effects of a beat once the player picked an alternative (index into `or`). */
export function beatEffects(key, choice = null, { traitKeys = [], diligentUsed = false } = {}) {
  const b = BEATS[key];
  const effects = { ...b.effects };
  if (b.or?.length) {
    const alt = b.or[choice ?? 0] ?? b.or[0];
    for (const [k, v] of Object.entries(alt)) effects[k] = (effects[k] ?? 0) + v;
  }
  let diligent = false;
  if (key === "beingGood" && traitKeys.includes("diligent") && !diligentUsed) {
    effects.clearTrouble += DILIGENT_BONUS;
    diligent = true;
  }
  return { effects, diligent };
}

/* -------------------------------------------- */
/*  Opportunities and challenges                */
/* -------------------------------------------- */

/** Faction relationship labels by value. */
export const FACTION_LEVELS = Object.freeze({
  "-3": "enemies", "-2": "rivals", "-1": "unfriendly", 0: "neutral", 1: "friendly", 2: "tight", 3: "allied"
});

/** Up & Comers is tier 1, Rising Stars is tier 4. */
const TIER_BONUSES = [1, 4];

/** Modifiers for the opportunity roll (players roll). */
export function opportunityBonus({ factions = [], tier = 0 } = {}) {
  let n = 0;
  if (factions.filter(f => f.value >= 1).length >= 5) n++;
  if (factions.some(f => f.value >= 3)) n++;
  for (const t of TIER_BONUSES) if (tier >= t) n++;
  return n;
}

/** Modifiers for the challenge roll (the GM rolls). */
export function challengeBonus({ factions = [], tier = 0 } = {}) {
  let n = 0;
  if (factions.filter(f => f.value <= -2).length >= 5) n++;
  if (factions.some(f => f.value <= -3)) n++;
  for (const t of TIER_BONUSES) if (tier >= t) n++;
  return n;
}

/** Each event row has two options; the table chooses one. Rows 1-8, then 9+. */
export const OPPORTUNITIES = Object.freeze([
  ["hotSpot", "irony"], ["soloOffer", "trend"], ["contest", "nameDropped"], ["collab", "teamUp"],
  ["rager", "whoYouKnow"], ["liveAndDirect", "viral"], ["dreamRun", "swag"], ["oneShot", "vipAccess"],
  ["bigInJapan", "planarEclipse"]
]);

export const CHALLENGES = Object.freeze([
  ["factionChurn", "planarTectonics"], ["biasOfTheWeek", "hushHush"], ["misunderstood", "cooperation"],
  ["threats", "inTheMiddle"], ["calledOut", "rumours"], ["impostors", "climateChange"],
  ["snitches", "invasion"], ["ghosted", "skateStoppers"], ["hunted", "smearTactics"]
]);

/** Row for a total: 1..8, anything 9 or more is the last row. */
export function eventRow(table, total) {
  const i = Math.max(1, Math.min(table.length, Math.floor(total))) - 1;
  return table[i];
}

/* -------------------------------------------- */
/*  Portal Discovery                            */
/* -------------------------------------------- */

/** First d6: what kind of portal zone. Results flagged `but` roll the catch table. */
export const PORTAL_KINDS = Object.freeze({
  1: { key: "oneWayA", but: false },
  2: { key: "oneWayB", but: false },
  3: { key: "oneWayA", but: true },
  4: { key: "oneWayB", but: true },
  5: { key: "twoWay", but: false },
  6: { key: "twoWay", but: true }
});

export const PORTAL_CATCHES = Object.freeze({
  1: "hardToFind", 2: "factionSecret", 3: "guarded", 4: "dangerous", 5: "sporadic", 6: "tooThick"
});

/* -------------------------------------------- */
/*  Epilogue                                    */
/* -------------------------------------------- */

/** 1d6 per 2 doom for the low point, 1d6 per 2 legacy for the high point. */
export function epilogueDice({ doom = 0, legacy = 0 } = {}) {
  return { low: Math.floor(doom / 2), high: Math.floor(legacy / 2) };
}

/** Band of the highest die: 6, 4-5 or 1-3. */
export function epilogueBand(highest) {
  if (highest >= 6) return "six";
  if (highest >= 4) return "mid";
  return "low";
}

/**
 * Result of the epilogue rolls. With no low-point dice there is no low point;
 * with no high-point dice the high point is the 1-3 band (it always ends on a high point).
 */
export function epilogueResult(lowDice = [], highDice = []) {
  const lowTop = lowDice.length ? Math.max(...lowDice) : null;
  const highTop = highDice.length ? Math.max(...highDice) : null;
  return {
    low: lowTop === null ? null : epilogueBand(lowTop),
    high: highTop === null ? "low" : epilogueBand(highTop),
    lowTop,
    highTop
  };
}

/** Crew epilogue questions and which personality has final say. */
export const CREW_EPILOGUE = Object.freeze([
  { key: "epicStory", say: "guts" },
  { key: "perfectMemory", say: "chill" },
  { key: "contribution", say: "smarts" },
  { key: "together", say: "grit" },
  { key: "hangOut", say: "heart" }
]);
