import { test } from "node:test";
import assert from "node:assert/strict";
import { TRAITS, traitsByPersonality, canTakeTrait, bonusSlamSlots, usesPerRun } from "../module/rules/traits.mjs";
import { TALENT_TRAITS, WALKING_DISASTER, TRAIT_KEYS } from "../module/rules/constants.mjs";
import {
  newActionState, setTrick, setDare, setTraitOption, addContribution, totals, resolveAction, useTalent
} from "../module/rules/action.mjs";
import {
  addProblem, answerSlam, takeSlamFor, newDisasterState, rollDisasterState, takeDisaster, recordDoom
} from "../module/rules/consequences.mjs";

const roller = "Actor.roller";
const mate = "Actor.mate";
const kick = id => ({ id, pool: "attitude", kind: "kick", contributorUuid: roller, poolOwnerUuid: roller });
const withTraits = (traits, extra = {}) => newActionState({ rollerUuid: roller, personality: "grit", traits, ...extra });

test("the catalog has 5 traits for each of the 5 personalities", () => {
  const groups = traitsByPersonality();
  assert.equal(Object.keys(TRAITS).length, 25);
  for (const keys of Object.values(groups)) assert.equal(keys.length, 5);
  for (const k of TALENT_TRAITS) assert.equal(TRAITS[k].mode, "talent");
  assert.ok(TRAITS[WALKING_DISASTER]);
  for (const k of Object.values(TRAIT_KEYS)) assert.ok(TRAITS[k], k);
  assert.equal(usesPerRun("technobabble"), 2);
  assert.equal(usesPerRun("snake"), 0);
});

test("only one trait may come from another personality, no duplicates", () => {
  assert.deepEqual(canTakeTrait([], "grit", "showOff"), { ok: true });
  const owned = [{ key: "patient", personality: "grit" }, { key: "showOff", personality: "guts" }];
  assert.equal(canTakeTrait(owned, "grit", "lucky").reason, "offPersonality");
  assert.equal(canTakeTrait(owned, "grit", "patient").reason, "duplicate");
  assert.equal(canTakeTrait(owned, "grit", "skill").ok, true);
  assert.equal(canTakeTrait(owned, "grit", "nope").reason, "unknown");
});

test("Walk It Off adds a slam box", () => {
  assert.equal(bonusSlamSlots(["walkItOff"]), 1);
  assert.equal(bonusSlamSlots(["skill"]), 0);
});

test("Show Off adds a die to tricks only", () => {
  const s = withTraits(["showOff"]);
  assert.equal(totals(s).dice, 1);
  assert.equal(totals(setTrick(s, true)).dice, 2);
});

test("Patient gives +1d6 or +1 kick; options need the trait", () => {
  const s = withTraits(["patient"]);
  assert.equal(totals(setTraitOption(s, "patient", "die")).dice, 2);
  assert.equal(totals(setTraitOption(s, "patient", "kick")).kicks, 1);
  assert.throws(() => setTraitOption(withTraits([]), "patient", "die"));
  assert.throws(() => setTraitOption(s, "patient", "lots"));
});

test("Sacrifice Your Body: +2d6 and a slam that is applied directly", () => {
  let s = setTraitOption(withTraits(["sacrificeBody"]), "sacrificeBody", true);
  s = setTraitOption(s, "sacrificeText", "exhausted");
  assert.equal(totals(s).dice, 3);
  const r = resolveAction(s, [2, 3, 4]);
  assert.deepEqual(r.result.effects.find(e => e.resource === "slam"),
    { actorUuid: roller, resource: "slam", text: "exhausted", super: false, reason: "sacrificeBody" });
});

test("Double Dare replaces the dare and marks 2 trouble", () => {
  let s = withTraits(["doubleDare"]);
  s = setDare(s, { gain: "die", cost: "trouble" });
  s = setTraitOption(s, "doubleDare", "kick");
  assert.equal(s.dare, null);
  assert.equal(totals(s).kicks, 2);
  const r = resolveAction(s, [6]);
  assert.deepEqual(r.result.effects.filter(e => e.reason === "doubleDare").map(e => e.delta), [2]);
  assert.equal(setDare(s, { gain: "die", cost: "bite" }).traitOptions.doubleDare, null);
});

test("Lateral Thinking: 1 style on a failed trick, and no double style after a talent", () => {
  let s = setTrick(withTraits(["lateralThinking", "skill"]), true);
  s = setTraitOption(s, "lateralThinking", true);
  const r = resolveAction(s, [2]);
  assert.deepEqual(r.result.effects.filter(e => e.resource === "style").map(e => e.reason), ["lateralThinking"]);
  const { effects } = useTalent(r);
  // Trick lands at 4/5 with no kicks: 1 style in total, already given.
  assert.equal(effects.filter(e => e.resource === "style").length, 0);
  // On a success Lateral Thinking adds nothing.
  assert.equal(resolveAction(s, [6]).result.effects.filter(e => e.reason === "lateralThinking").length, 0);
});

test("Technobabble: +1d6, 1 style and one use spent", () => {
  const s = setTraitOption(withTraits(["technobabble"]), "technobabble", true);
  assert.equal(totals(s).dice, 2);
  const r = resolveAction(s, [3]);
  assert.ok(r.result.effects.some(e => e.reason === "technobabble" && e.resource === "style"));
  assert.ok(r.result.effects.some(e => e.resource === "traitUse" && e.key === "technobabble"));
});

test("Middle Finger: automatic 6, at most 2 kicks, one use spent", () => {
  let s = withTraits(["middleFinger"]);
  s = addContribution(s, kick("a"));
  const r = resolveAction(s, [], { middleFinger: true });
  assert.deepEqual(r.result.results, [6]);
  assert.equal(r.result.outcome, "success");
  assert.ok(r.result.effects.some(e => e.resource === "traitUse" && e.key === "middleFinger"));
  s = addContribution(addContribution(s, kick("b")), kick("c"));
  assert.throws(() => resolveAction(s, [], { middleFinger: true }));
  assert.throws(() => resolveAction(withTraits([]), [], { middleFinger: true }));
});

test("traits are refreshed from the roll context", () => {
  const s = setTrick(withTraits([]), true);
  const r = resolveAction(s, [6, 6], { traitKeys: ["steezey"] });
  assert.ok(r.result.effects.some(e => e.reason === "steezey"));
});

test("a teammate can take a slam; Team Player gives them 1 style", () => {
  let s = resolveAction(withTraits([]), [4]);
  s = addProblem(s, { id: "p", type: "slam", text: "bruised" }).state;
  s = takeSlamFor(s, "p", mate);
  assert.equal(s.problems[0].targetUuid, mate);
  assert.equal(s.problems[0].coveredUuid, roller);
  assert.throws(() => takeSlamFor(s, "p", mate));
  const { effects } = answerSlam(s, "p", "nope", { traitKeys: ["teamPlayer"] });
  assert.deepEqual(effects.map(e => [e.actorUuid, e.resource, e.delta]), [[mate, "trouble", 2], [mate, "style", 1]]);
  const plain = answerSlam(s, "p", "accept", { traitKeys: [] });
  assert.equal(plain.effects.length, 1);
});

test("Walking Disaster: take a teammate's disaster, mark 2 style and receive the doom", () => {
  let s = rollDisasterState(newDisasterState({ actorUuid: roller, dice: 2 }), [1, 2]);
  const taken = takeDisaster(s, mate);
  assert.deepEqual(taken.effects, [{ actorUuid: mate, resource: "style", delta: 2, reason: "walkingDisaster" }]);
  assert.throws(() => takeDisaster(taken.state, "Actor.other"));
  const doom = recordDoom(taken.state, "grounded for a month");
  assert.equal(doom.effects[0].actorUuid, mate);
  assert.throws(() => takeDisaster(rollDisasterState(newDisasterState({ actorUuid: roller, dice: 1 }), [6]), mate));
});

test("every trait, mode and effect reason has a label", async () => {
  const { readFileSync } = await import("node:fs");
  const en = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8")).BLASTING;
  for (const [key, t] of Object.entries(TRAITS)) {
    assert.ok(en.Trait[key]?.name && en.Trait[key]?.summary, key);
    assert.ok(en.Trait.mode[t.mode], t.mode);
    if (t.later) assert.ok(en.Trait.later[t.later], t.later);
  }
  for (const r of ["sacrificeBody", "doubleDare", "lateralThinking", "technobabble", "middleFinger", "teamPlayer", "walkingDisaster", "pepTalk", "lucky"]) {
    assert.ok(en.Reason[r], r);
  }
  for (const r of ["hype", "clearSlam", "traitUse"]) assert.ok(en.Resource[r], r);
});

test("Button Masher makes problems worse", async () => {
  const { BUTTON_MASHER_TURBO } = await import("../module/rules/action.mjs");
  const s = setTraitOption(withTraits(["buttonMasher"]), "buttonMasher", "other");
  assert.equal(BUTTON_MASHER_TURBO[s.traitOptions.buttonMasher], 2);
  assert.equal(resolveAction(s, [4]).result.worseProblems, true);
  assert.equal(resolveAction(withTraits([]), [4]).result.worseProblems, false);
});
