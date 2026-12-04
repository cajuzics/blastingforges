import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionOutcome, evaluatePool, actionPoolSize, trickStyle, canUpgradeWithTalent,
  refillsAttitude, markTrouble, disasterPoolSize, resolveDisaster, nopeCost,
  addSlam, cleanupSlams, epilogueDice, epilogueBand, parseSlamText, normalizeSlam
} from "../module/rules/rolls.mjs";
import { FAME_TIER_COSTS } from "../module/rules/constants.mjs";

test("action outcome bands", () => {
  assert.equal(actionOutcome(6), "success");
  assert.equal(actionOutcome(5), "mixed");
  assert.equal(actionOutcome(4), "mixed");
  assert.equal(actionOutcome(3), "failure");
  assert.equal(actionOutcome(1), "failure");
});

test("pool takes the highest die and detects doubles", () => {
  assert.deepEqual(evaluatePool([2, 5, 3]), { highest: 5, outcome: "mixed", doubles: false });
  assert.deepEqual(evaluatePool([2, 2]), { highest: 2, outcome: "failure", doubles: true });
  assert.throws(() => evaluatePool([]));
});

test("pool size adds boosts, dare die, Chill and trait dice", () => {
  assert.equal(actionPoolSize(), 1);
  assert.equal(actionPoolSize({ boosts: 2, dareDie: true, permanentDice: 1, traitDice: 2 }), 7);
});

test("tricks earn 1 style plus kicks, only when they land", () => {
  assert.equal(trickStyle("success", 0), 1);
  assert.equal(trickStyle("mixed", 2), 3);
  assert.equal(trickStyle("failure", 3), 0);
});

test("talent upgrade only applies to failures", () => {
  assert.equal(canUpgradeWithTalent("failure"), true);
  assert.equal(canUpgradeWithTalent("mixed"), false);
});

test("attitude refill rules per personality", () => {
  assert.equal(refillsAttitude("grit", { outcome: "failure" }), true);
  assert.equal(refillsAttitude("grit", { outcome: "mixed" }), false);
  assert.equal(refillsAttitude("guts", { outcome: "failure", isTrick: true }), true);
  assert.equal(refillsAttitude("guts", { outcome: "success" }), false);
  assert.equal(refillsAttitude("smarts", { outcome: "failure", isSelf: false, isNearbyTeammate: true }), true);
  assert.equal(refillsAttitude("heart", { outcome: "success", isSelf: false, helped: true }), true);
  assert.equal(refillsAttitude("heart", { outcome: "mixed" }), false);
  assert.equal(refillsAttitude("chill", { outcome: "failure" }), false);
});

test("marking the last trouble box triggers a disaster once", () => {
  assert.deepEqual(markTrouble(6, 1), { value: 7, triggersDisaster: false });
  assert.deepEqual(markTrouble(7, 1), { value: 8, triggersDisaster: true });
  assert.deepEqual(markTrouble(6, 2), { value: 8, triggersDisaster: true });
  assert.deepEqual(markTrouble(8, 1), { value: 8, triggersDisaster: false });
  assert.deepEqual(markTrouble(3, -5), { value: 0, triggersDisaster: false });
});

test("disaster pool is 1d6 per empty trouble box plus bonus", () => {
  assert.equal(disasterPoolSize(5), 3);
  assert.equal(disasterPoolSize(8), 0);
  assert.equal(disasterPoolSize(8, { bonusDice: 1 }), 1);
});

test("disaster resolution", () => {
  assert.deepEqual(resolveDisaster([2, 6]), { highest: 6, outcome: "easy", style: 1, trouble: 0, doom: 0 });
  assert.deepEqual(resolveDisaster([4]), { highest: 4, outcome: "closeCall", style: 0, trouble: 1, doom: 0 });
  assert.deepEqual(resolveDisaster([1, 3]), { highest: 3, outcome: "disaster", style: 0, trouble: 0, doom: 1 });
  assert.equal(resolveDisaster([]).outcome, "disaster");
});

test("nope costs, including super slams and gear discounts", () => {
  assert.equal(nopeCost(), 2);
  assert.equal(nopeCost({ discounted: 1 }), 1);
  assert.equal(nopeCost({ isSuper: true }), 4);
  assert.equal(nopeCost({ isSuper: true, full: false }), 2);
});

test("slams fill boxes, overflow triggers disaster, cleanup keeps de-intensified super slams", () => {
  let r = addSlam([], { text: "bruised", super: false }, 2);
  r = addSlam(r.slams, { text: "dizzy", super: true }, 2);
  assert.equal(r.slams.length, 2);
  const overflow = addSlam(r.slams, { text: "slimed", super: false }, 2);
  assert.equal(overflow.triggersDisaster, true);
  assert.deepEqual(cleanupSlams(r.slams), [{ text: "dizzy", super: false }]);
});

test("epilogue dice and bands", () => {
  assert.deepEqual(epilogueDice(5, 4), { low: 2, high: 2 });
  assert.equal(epilogueBand(6), 3);
  assert.equal(epilogueBand(4), 2);
  assert.equal(epilogueBand(0), 1);
});

test("fame tier costs", () => {
  assert.deepEqual(FAME_TIER_COSTS, [0, 5, 7, 9, 9, 11]);
});

test("typing super in front of a slam makes it a super slam", () => {
  assert.deepEqual(parseSlamText("Super lascado"), { text: "lascado", super: true });
  assert.deepEqual(parseSlamText("superlascado"), { text: "lascado", super: true });
  assert.deepEqual(parseSlamText("SUPER-zonzo"), { text: "zonzo", super: true });
  assert.deepEqual(parseSlamText("Pé-quebrado"), { text: "Pé-quebrado", super: false });
  assert.deepEqual(parseSlamText("super"), { text: "super", super: false });
  assert.deepEqual(normalizeSlam({ text: "zonzo", super: true }), { text: "zonzo", super: true });
  assert.deepEqual(addSlam([], { text: "Super zonzo", super: false }, 3).slams, [{ text: "zonzo", super: true }]);
});
