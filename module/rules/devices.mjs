/**
 * Signature devices, mods, gear and components.
 * Pure data and helpers, no Foundry dependencies. Names and summaries live in the
 * language files (BLASTING.Signature.*, BLASTING.Mod.*, BLASTING.GearItem.*).
 *
 * Mod automation flags:
 *  - turbo:   permanent turbo bonus while installed ({ boost } or { kick }).
 *  - avoid:   avoid a slam of a kind by spending turbo ({ turbo, kind, ally?, oncePerLab? }).
 *  - actions: "Activate" buttons on the sheet ({ id, turbo, hype, trouble }).
 *  - onInstall: one-time effects when installed ({ legacy }).
 */
import { COMPONENT_TYPES, BASE_TURBO, LAB_COMPONENT_TABLE } from "./constants.mjs";

const c = (lens = 0, coil = 0, disc = 0, gem = 0) => ({ lens, coil, disc, gem });

/** Signature devices. nope: slam kind its function lets you nope for 1 trouble. */
export const SIGNATURES = Object.freeze({
  gravityBlaster: {},
  realityCannon: {},
  roboticCompanion: {},
  poweredArmour: { nope: "physical" },
  skipmodeRunners: {},
  riftninjaSneakers: {},
  photonicJacket: { nope: "energy" },
  negafrictionSword: {},
  hyperopticVisor: {},
  kineticDeck: {},
  voidwearBackpack: {},
  hardlightBoard: {}
});

export const UNIVERSAL = "universal";

export const MODS = Object.freeze({
  // Universal
  powerCell: { signatures: [UNIVERSAL], cost: c(0, 0, 0, 2), turbo: { kick: 1 } },
  stabilizer: { signatures: [UNIVERSAL], cost: c(0, 1, 1, 0), turbo: { boost: 1 } },
  // Gravity blaster
  enduranceEngine: { signatures: ["gravityBlaster"], cost: c(0, 1, 0, 1) },
  agilityPin: { signatures: ["gravityBlaster"], cost: c(1, 0, 1, 0) },
  impulseRig: { signatures: ["gravityBlaster"], cost: c(1, 1, 0, 0) },
  gravitySpasm: { signatures: ["gravityBlaster"], cost: c(1, 0, 0, 1), avoid: { turbo: 1, kind: "physical" } },
  fieldInverter: { signatures: ["gravityBlaster"], cost: c(1, 2, 0, 1) },
  // Reality cannon
  parameterDial: { signatures: ["realityCannon"], cost: c(0, 0, 2, 0) },
  exponentCoil: { signatures: ["realityCannon"], cost: c(0, 1, 0, 1) },
  subjectivityDiode: { signatures: ["realityCannon"], cost: c(1, 0, 0, 1) },
  matterLens: { signatures: ["realityCannon"], cost: c(1, 0, 1, 0) },
  conceptInverter: { signatures: ["realityCannon"], cost: c(0, 0, 2, 2) },
  // Robotic companion
  weapons: { signatures: ["roboticCompanion"], cost: c(1, 0, 0, 1) },
  guardianMode: { signatures: ["roboticCompanion"], cost: c(1, 0, 0, 1), avoid: { turbo: 1, kind: "physical", ally: true } },
  neuralNetwork: { signatures: ["roboticCompanion"], cost: c(0, 0, 4, 0), onInstall: { legacy: 1 } },
  // Shared by robotic companion and powered armour
  heavyDutyServos: { signatures: ["roboticCompanion", "poweredArmour"], cost: c(0, 1, 0, 1) },
  mobilityBoosters: { signatures: ["roboticCompanion", "poweredArmour"], cost: c(0, 1, 1, 0) },
  // Powered armour
  weaponsSystem: { signatures: ["poweredArmour"], cost: c(1, 0, 0, 1) },
  ablatinePlates: { signatures: ["poweredArmour"], cost: c(1, 0, 1, 0), avoid: { turbo: 0, kind: "physical", oncePerLab: true } },
  omegaEngine: { signatures: ["poweredArmour"], cost: c(0, 2, 0, 2), actions: [{ id: "activate", turbo: 2 }] },
  // Shared by both sneakers
  antiNegafrictionOutsoles: { signatures: ["skipmodeRunners", "riftninjaSneakers"], cost: c(0, 0, 1, 1) },
  // Skipmode runners
  energyTenser: { signatures: ["skipmodeRunners"], cost: c(0, 1, 1, 0) },
  temporalScrubber: { signatures: ["skipmodeRunners"], cost: c(1, 0, 0, 1), actions: [{ id: "activate", turbo: 0, hype: 1, trouble: 1 }] },
  chronoClip: { signatures: ["skipmodeRunners"], cost: c(0, 0, 1, 1), avoid: { turbo: 1, kind: "physical" } },
  causalityHoop: { signatures: ["skipmodeRunners"], cost: c(1, 1, 0, 2), actions: [{ id: "activate", turbo: 2 }] },
  // Riftninja sneakers
  hyperphaser: { signatures: ["riftninjaSneakers"], cost: c(1, 0, 0, 1) },
  poweredMidsoles: { signatures: ["riftninjaSneakers"], cost: c(0, 1, 0, 1) },
  reactionSwitch: { signatures: ["riftninjaSneakers"], cost: c(0, 1, 1, 0), avoid: { turbo: 1, kind: "physical" } },
  planeHaunt: {
    signatures: ["riftninjaSneakers"], cost: c(2, 0, 0, 2),
    actions: [{ id: "activate", turbo: 1 }, { id: "cover", turbo: 1, trouble: -2 }]
  },
  // Photonic jacket
  flashPatterns: { signatures: ["photonicJacket"], cost: c(1, 0, 1, 0) },
  ambiancePanel: { signatures: ["photonicJacket"], cost: c(0, 1, 0, 1) },
  photoBypass: { signatures: ["photonicJacket"], cost: c(1, 1, 0, 0) },
  hardlightUpscaling: { signatures: ["photonicJacket"], cost: c(1, 0, 1, 0) },
  conceptPrism: { signatures: ["photonicJacket"], cost: c(2, 0, 1, 1), actions: [{ id: "activate", turbo: 1 }] },
  // Negafriction sword
  slipRattle: { signatures: ["negafrictionSword"], cost: c(0, 1, 1, 0) },
  fieldProjector: { signatures: ["negafrictionSword"], cost: c(1, 1, 0, 0) },
  refCoating: { signatures: ["negafrictionSword"], cost: c(1, 0, 0, 1), avoid: { turbo: 1, kind: "energy" } },
  negafrictionWake: { signatures: ["negafrictionSword"], cost: c(0, 0, 1, 1) },
  subdimensionalEdge: { signatures: ["negafrictionSword"], cost: c(1, 1, 0, 2) },
  // Hyperoptic visor
  realmwareLens: { signatures: ["hyperopticVisor"], cost: c(1, 0, 1, 0) },
  omniscienceAperture: { signatures: ["hyperopticVisor"], cost: c(1, 1, 0, 0), avoid: { turbo: 1, kind: "dodgeable" } },
  spacetimePeriscope: { signatures: ["hyperopticVisor"], cost: c(1, 1, 0, 0) },
  poweredCrunkFilter: { signatures: ["hyperopticVisor"], cost: c(0, 0, 1, 1) },
  neuralImaging: { signatures: ["hyperopticVisor"], cost: c(2, 1, 1, 0) },
  // Kinetic deck
  proximityLock: { signatures: ["kineticDeck"], cost: c(0, 0, 2, 0) },
  stasisAnchor: { signatures: ["kineticDeck"], cost: c(0, 1, 0, 1) },
  densityPedal: { signatures: ["kineticDeck"], cost: c(0, 1, 0, 1) },
  inertialVortex: { signatures: ["kineticDeck"], cost: c(0, 1, 1, 0), avoid: { turbo: 1, kind: "kinetic" } },
  dimensionalBallast: { signatures: ["kineticDeck"], cost: c(0, 2, 1, 1) },
  // Voidwear backpack
  astralIntake: { signatures: ["voidwearBackpack"], cost: c(0, 1, 1, 0), actions: [{ id: "activate", turbo: 1 }] },
  omniSiphon: { signatures: ["voidwearBackpack"], cost: c(0, 1, 0, 1) },
  chaosVent: { signatures: ["voidwearBackpack"], cost: c(0, 1, 1, 0), actions: [{ id: "activate", turbo: 1 }] },
  collapsiblePanels: { signatures: ["voidwearBackpack"], cost: c(0, 1, 0, 0) },
  reversibleZipper: { signatures: ["voidwearBackpack"], cost: c(0, 2, 1, 1) },
  // Hardlight board
  photonVent: { signatures: ["hardlightBoard"], cost: c(0, 1, 0, 1) },
  energyLattice: { signatures: ["hardlightBoard"], cost: c(1, 1, 0, 0) },
  photonExciter: { signatures: ["hardlightBoard"], cost: c(1, 1, 0, 0) },
  flickerSwitch: { signatures: ["hardlightBoard"], cost: c(1, 0, 0, 1), avoid: { turbo: 1, kind: "physical" } },
  matterPhotonizer: { signatures: ["hardlightBoard"], cost: c(1, 2, 0, 1), actions: [{ id: "activate", turbo: 2 }] }
});

/** Standard gear (perk gear arrives with the crew in stage 6). portalDice: bonus to Portal Discovery. */
export const GEAR = Object.freeze({
  grapplingHook: { cost: c(0, 1, 0, 0) },
  spacetimeAmpimeter: { cost: c(0, 0, 1, 0), portalDice: 1 },
  hackingTools: { cost: c(0, 0, 1, 0) },
  multiversalMaps: { cost: c(0, 0, 1, 0) },
  repairTools: { cost: c(0, 1, 0, 0) },
  smallDrone: { cost: c(0, 0, 1, 0) },
  proCamera: { cost: c(1, 0, 0, 0) },
  mask: { cost: c(1, 1, 0, 0) },
  peelbackKit: { cost: c(0, 1, 1, 0) },
  hazwear: { cost: c(0, 2, 0, 0) },
  backupPortalDevice: { cost: c(1, 0, 0, 0) },
  logicBinder: { cost: c(0, 0, 1, 1) },
  advancedPortalTech: { cost: c(0, 1, 0, 1), portalDice: 1 },
  // Special gear (the book's second gear column): nope: cheaper nope for a kind of slam,
  // avoid: avoid a slam ({ oncePerLab } resets In the Lab, { singleUse } is gone once used).
  sludgeFlares: { cost: c(0, 1, 0, 0), special: true },
  hardlightMarker: { cost: c(1, 1, 0, 0), special: true },
  maserGrenades: { cost: c(0, 0, 0, 1), special: true },
  smartCord: { cost: c(0, 1, 1, 0), special: true },
  fustMix: { cost: c(0, 0, 1, 0), special: true },
  beamFilter: { cost: c(1, 0, 1, 0), special: true },
  gravityStickers: { cost: c(0, 0, 0, 1), special: true },
  panicFuelLine: { cost: c(1, 0, 0, 0), special: true },
  stasisStickers: { cost: c(1, 0, 0, 0), special: true },
  augBand: { cost: c(1, 0, 1, 0), special: true },
  particleBondTights: { cost: c(1, 1, 0, 0), special: true, nope: "laceration" },
  printedAblatine: { cost: c(1, 0, 1, 0), special: true, avoid: { turbo: 0, kind: "physical", oncePerLab: true } },
  knockoffTee: { cost: c(0, 0, 0, 2), special: true, nope: "energy" },
  escapeBag: { cost: c(0, 1, 1, 0), special: true },
  awfBracelet: { cost: c(0, 2, 0, 0), special: true, nope: "slime" },
  duraweaveJacket: { cost: c(0, 1, 1, 0), special: true, nope: "blunt" },
  linkPatchDuo: { cost: c(0, 1, 1, 1), special: true },
  slamPatch: { cost: c(1, 0, 1, 0), special: true, avoid: { turbo: 0, kind: "physical", singleUse: true } }
});

export const SLAM_KINDS = Object.freeze(["physical", "energy", "kinetic", "dodgeable", "laceration", "slime", "blunt"]);

/** Mods a signature offers: its own list, then the universal ones. */
export function modsFor(signatureKey) {
  const own = Object.keys(MODS).filter(k => MODS[k].signatures.includes(signatureKey));
  const universal = Object.keys(MODS).filter(k => MODS[k].signatures.includes(UNIVERSAL));
  return { own, universal };
}

/** Kitbashed: a mod bought from another signature's list. */
export function isKitbashed(signatureKey, modKey) {
  const m = MODS[modKey];
  return !!m && !m.signatures.includes(signatureKey) && !m.signatures.includes(UNIVERSAL);
}

export function totalCost(cost) {
  return COMPONENT_TYPES.reduce((n, k) => n + (cost?.[k] ?? 0), 0);
}

export function canAfford(components, cost) {
  return COMPONENT_TYPES.every(k => (components?.[k] ?? 0) >= (cost?.[k] ?? 0));
}

/** Components after paying (sign = -1) or salvaging (sign = +1) a cost. */
export function applyCost(components, cost, sign = -1) {
  const out = {};
  for (const k of COMPONENT_TYPES) {
    out[k] = (components?.[k] ?? 0) + sign * (cost?.[k] ?? 0);
    if (out[k] < 0) throw new Error("Not enough components.");
  }
  return out;
}

/** In the Lab: exchange three matching components for one of your choice. */
export function exchangeComponents(components, from, to) {
  if (!COMPONENT_TYPES.includes(from) || !COMPONENT_TYPES.includes(to)) throw new Error("Unknown component.");
  if (from === to) throw new Error("Pick a different component.");
  if ((components?.[from] ?? 0) < 3) throw new Error("You need three matching components.");
  return { ...components, [from]: components[from] - 3, [to]: (components[to] ?? 0) + 1 };
}

/**
 * In the Lab: random component roll (1d6).
 * @returns {{ component: string|null, choose: boolean, rollAgain: boolean }}
 */
export function labComponent(die) {
  const r = LAB_COMPONENT_TABLE[die];
  if (!r) throw new Error(`Invalid die ${die}`);
  if (r === "choose") return { component: null, choose: true, rollAgain: false };
  if (r === "chooseAndRollAgain") return { component: null, choose: true, rollAgain: true };
  return { component: r, choose: false, rollAgain: false };
}

/** Turbo maxima from installed mods (Power Cell +1 kick, Stabilizer +1 boost). */
export function turboMax(installedModKeys) {
  const out = { boost: BASE_TURBO.boost, kick: BASE_TURBO.kick };
  for (const k of installedModKeys) {
    out.boost += MODS[k]?.turbo?.boost ?? 0;
    out.kick += MODS[k]?.turbo?.kick ?? 0;
  }
  return out;
}

/**
 * Can this mod be installed on this signature?
 * Power User's secondary signature has room for one mod only.
 */
export function canInstall({ signatureKey, modKey, installedOnSignature = [], secondary = false }) {
  if (!MODS[modKey]) return { ok: false, reason: "unknown" };
  if (installedOnSignature.includes(modKey)) return { ok: false, reason: "duplicate" };
  if (secondary && installedOnSignature.length >= 1) return { ok: false, reason: "secondaryFull" };
  return { ok: true, kitbashed: isKitbashed(signatureKey, modKey) };
}

/** Turbo points to spend for N "turbo": boost first, then kick. */
export function turboSpend(turbo, amount) {
  let boost = turbo.boost;
  let kick = turbo.kick;
  for (let n = 0; n < amount; n++) {
    if (boost > 0) boost--;
    else if (kick > 0) kick--;
    else return null;
  }
  return { boost, kick };
}

/**
 * Every way to pay N turbo from the pool: [{ boost, kick }] spent amounts.
 * The player chooses when there is more than one.
 */
export function turboSplits(turbo, amount) {
  const out = [];
  for (let b = amount; b >= 0; b--) {
    const k = amount - b;
    if (b <= turbo.boost && k <= turbo.kick) out.push({ boost: b, kick: k });
  }
  return out;
}

/** Number of signatures a character may have (Power User adds a secondary one). */
export function signatureSlots(traitKeys) {
  return traitKeys.includes("powerUser") ? 2 : 1;
}

/** Editing devices outside downtime needs Actually Reads the Manual when phases are locked. */
export function canTinker({ lockByPhase = false, phase = "run", traitKeys = [] } = {}) {
  return !lockByPhase || phase === "downtime" || traitKeys.includes("readsTheManual");
}
