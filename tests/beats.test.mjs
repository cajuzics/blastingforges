import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BEATS, BEAT_GROUPS, isOneTime, arcBeats, beatsFor, canBuyBeat, payBeat, beatEffects,
  opportunityBonus, challengeBonus, OPPORTUNITIES, CHALLENGES, eventRow,
  PORTAL_KINDS, epilogueDice, epilogueResult, CREW_EPILOGUE
} from "../module/rules/beats.mjs";

test("catalog: every beat has a group, currency and cost", () => {
  for (const [k, b] of Object.entries(BEATS)) {
    assert.ok(BEAT_GROUPS.includes(b.group), k);
    assert.ok(["style", "trouble"].includes(b.currency), k);
    assert.ok(b.cost >= 1, k);
  }
  assert.equal(isOneTime("originStory"), true);
  assert.equal(isOneTime("redemption"), true);
  assert.equal(isOneTime("beingGood"), false);
  assert.equal(isOneTime("fight"), false);
});

test("personality beats only show for that personality", () => {
  const grit = beatsFor("grit");
  assert.ok(grit.trait.includes("grinding"));
  assert.ok(!grit.trait.includes("swagger"));
  assert.deepEqual(grit.personality, ["aGoal", "setbacks", "quitting", "perseverance"]);
  assert.deepEqual(arcBeats("family"), ["troubleAtHome", "finalWarning", "lastStraw", "redemption"]);
  assert.equal(canBuyBeat("swagger", { personality: "grit", style: 9 }).reason, "personality");
});

test("arcs go in order, once per downtime; one-time beats only once", () => {
  const base = { personality: "heart", style: 10, trouble: 0 };
  assert.equal(canBuyBeat("finalWarning", base).reason, "order");
  assert.equal(canBuyBeat("troubleAtHome", base).ok, true);
  assert.equal(canBuyBeat("finalWarning", { ...base, bought: ["troubleAtHome"] }).ok, true);
  assert.equal(canBuyBeat("finalWarning", { ...base, bought: ["troubleAtHome"], arcsThisDowntime: ["family"] }).reason, "arcThisDowntime");
  assert.equal(canBuyBeat("angst", { ...base, arcsThisDowntime: ["family"] }).ok, true, "other arcs are separate");
  assert.equal(canBuyBeat("originStory", { ...base, bought: ["originStory"] }).reason, "bought");
  assert.equal(canBuyBeat("beingGood", { ...base, bought: ["beingGood"] }).ok, true);
});

test("style beats need style; trouble beats can always be bought", () => {
  assert.deepEqual(canBuyBeat("youEarnedIt", { style: 4 }), { ok: false, reason: "style", cost: 5 });
  assert.equal(canBuyBeat("takeAnL", { trouble: 1 }).ok, true);
  assert.deepEqual(payBeat("takeAnL", { style: 3, trouble: 2 }), { style: 3, trouble: 0 });
  assert.deepEqual(payBeat("youEarnedIt", { style: 6, trouble: 2 }), { style: 1, trouble: 2 });
});

test("alternatives and Diligent", () => {
  assert.deepEqual(beatEffects("redemption", 1).effects, { doom: -2, trait: 1 });
  assert.deepEqual(beatEffects("redemption", 0).effects, { doom: -2, legacy: 1 });
  assert.deepEqual(beatEffects("unintendedConsequences", 1).effects, { fracture: 1 });
  const d = beatEffects("beingGood", null, { traitKeys: ["diligent"] });
  assert.equal(d.effects.clearTrouble, 3);
  assert.equal(d.diligent, true);
  assert.equal(beatEffects("beingGood", null, { traitKeys: ["diligent"], diligentUsed: true }).effects.clearTrouble, 2);
  assert.equal(BEATS.beingGood.effects.clearTrouble, 2, "catalog not mutated");
});

test("event bonuses and rows", () => {
  const five = Array.from({ length: 5 }, () => ({ value: 1 }));
  assert.equal(opportunityBonus({ factions: five, tier: 0 }), 1);
  assert.equal(opportunityBonus({ factions: [...five, { value: 3 }], tier: 4 }), 4);
  assert.equal(challengeBonus({ factions: [{ value: -3 }], tier: 1 }), 2);
  assert.equal(OPPORTUNITIES.length, 9);
  assert.equal(CHALLENGES.length, 9);
  assert.deepEqual(eventRow(OPPORTUNITIES, 12), ["bigInJapan", "planarEclipse"]);
  assert.deepEqual(eventRow(CHALLENGES, 1), ["factionChurn", "planarTectonics"]);
  assert.equal(PORTAL_KINDS[6].but, true);
});

test("epilogue: dice per 2 doom/legacy; always ends on a high point", () => {
  assert.deepEqual(epilogueDice({ doom: 5, legacy: 4 }), { low: 2, high: 2 });
  assert.deepEqual(epilogueResult([2, 6], [4]), { low: "six", high: "mid", lowTop: 6, highTop: 4 });
  assert.deepEqual(epilogueResult([], []), { low: null, high: "low", lowTop: null, highTop: null });
  assert.equal(CREW_EPILOGUE.length, 5);
});
