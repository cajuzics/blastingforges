/**
 * Game constants. Pure data, no Foundry dependencies.
 */

export const SYSTEM_ID = "blastingforges";

/** Maximum trouble boxes. Marking the last one triggers a disaster roll. */
export const TROUBLE_MAX = 8;

/** Base slam boxes on a character sheet (traits can add more). */
export const BASE_SLAM_SLOTS = 2;

/** Base fracture boxes on the crew sheet. */
export const BASE_FRACTURE_SLOTS = 3;

/** Trouble marked to nope a slam, before gear discounts. */
export const NOPE_COST = 2;

/** Outcome bands of an action roll (highest die). */
export const OUTCOMES = Object.freeze({
  SUCCESS: "success", // 6
  MIXED: "mixed", //     4-5
  FAILURE: "failure" //  1-3
});

/** Outcome bands of a disaster roll. */
export const DISASTER_OUTCOMES = Object.freeze({
  EASY: "easy", //         6: avoid disaster, mark 1 style
  CLOSE_CALL: "closeCall", // 4-5: avoid disaster, mark 1 trouble
  DISASTER: "disaster" //  1-3: disaster strikes, mark doom
});

/**
 * Personalities and their attitude pools.
 * boost = +1d6 each, kick = +impact each.
 * The Chill has no pool: a permanent, unshareable +1d6.
 */
export const PERSONALITIES = Object.freeze({
  grit: { boost: 3, kick: 1, refill: "anyFailure" },
  guts: { boost: 1, kick: 3, refill: "anyTrick" },
  smarts: { boost: 2, kick: 1, refill: "selfOrNearbyFailure" },
  heart: { boost: 2, kick: 1, refill: "selfOrHelpedSuccess" },
  chill: { boost: 0, kick: 0, refill: null, permanentDice: 1 }
});

/** Signature (turbo) pool before mods. Stabilizer +1 boost, Power Cell +1 kick. */
export const BASE_TURBO = Object.freeze({ boost: 2, kick: 2 });

/** Crew hype pool before perks. */
export const BASE_HYPE = Object.freeze({ boost: 2, kick: 1 });

export const COMPONENT_TYPES = Object.freeze(["lens", "coil", "disc", "gem"]);

/** Result of the In the Lab random component roll (1d6). */
export const LAB_COMPONENT_TABLE = Object.freeze({
  1: "coil",
  2: "disc",
  3: "lens",
  4: "gem",
  5: "choose",
  6: "chooseAndRollAgain"
});

export const BRANDS = Object.freeze([
  "shredders", "hackers", "goodKids", "punks", "partiers",
  "weirdos", "couriers", "ultranauts", "underdogs"
]);

/** Style cost to reach each fame tier (index = tier). */
export const FAME_TIER_COSTS = Object.freeze([0, 5, 7, 9, 9, 11]);

export const FACTION_KINDS = Object.freeze(["crew", "sponsor", "authority", "crowd"]);

/** Faction relationship range. "unstable" is a separate flag. */
export const FACTION_MIN = -3;
export const FACTION_MAX = 3;

/** Stable trait keys used by automation (Item system.key). */
export const TRAIT_KEYS = Object.freeze({
  skill: "skill", //       The Grit
  rawTalent: "rawTalent", // The Guts
  knowHow: "knowHow", //   The Smarts
  passion: "passion", //   The Heart
  quirk: "quirk", //       The Chill
  steezey: "steezey"
});

/** Traits that let you mark 1 trouble to turn a 1-3 into a 4/5. */
export const TALENT_TRAITS = Object.freeze(["skill", "rawTalent", "knowHow", "passion", "quirk"]);

export const SOCKET_ACTIONS = Object.freeze({
  mutateCard: "mutateCard",
  applyEffects: "applyEffects"
});

/** Trait that adds +1d6 to disaster rolls (The Guts). */
export const WALKING_DISASTER = "walkingDisaster";

/** Game phases controlled by the GM phase HUD. */
export const PHASES = Object.freeze(["run", "disaster", "cleanup", "downtime"]);
