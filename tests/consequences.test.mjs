import { test } from "node:test";
import assert from "node:assert/strict";
import { newActionState, resolveAction } from "../module/rules/action.mjs";
import { addProblem, answerSlam, newDisasterState, rollDisasterState, recordDoom } from "../module/rules/consequences.mjs";

const roller = "Actor.r";
const rolled = () => resolveAction(newActionState({ rollerUuid: roller }), [4]);

test("problems only after the roll", () => {
  assert.throws(() => addProblem(newActionState({ rollerUuid: roller }), { id: "p", type: "snag" }));
});

test("snag and bite problems", () => {
  let { state, effects } = addProblem(rolled(), { id: "a", type: "snag", text: "alarm" });
  assert.equal(state.problems[0].status, "done");
  assert.deepEqual(effects, []);
  ({ effects } = addProblem(state, { id: "b", type: "bite" }));
  assert.deepEqual(effects.map(e => [e.resource, e.delta]), [["bite", 1]]);
});

test("accepting a slam writes it on the sheet", () => {
  let { state } = addProblem(rolled(), { id: "s", type: "slam", text: "bruised" });
  const r = answerSlam(state, "s", "accept");
  assert.deepEqual(r.effects, [{ actorUuid: roller, resource: "slam", text: "bruised", super: false, reason: "problem" }]);
  assert.throws(() => answerSlam(r.state, "s", "nope"));
});

test("noping costs 2 trouble, 4 for a super slam, or gear discount", () => {
  let { state } = addProblem(rolled(), { id: "s", type: "slam", text: "bitten", isSuper: true });
  assert.equal(answerSlam(state, "s", "nope").effects[0].delta, 4);
  assert.equal(answerSlam(state, "s", "nope", { discounted: 1 }).effects[0].delta, 2);
  const partial = answerSlam(state, "s", "nopeIntensifier");
  assert.deepEqual(partial.effects.map(e => [e.resource, e.delta ?? e.super]), [["trouble", 2], ["slam", false]]);
  ({ state } = addProblem(rolled(), { id: "n", type: "slam", text: "tired" }));
  assert.equal(answerSlam(state, "n", "nope").effects[0].delta, 2);
  assert.throws(() => answerSlam(state, "n", "nopeIntensifier"));
});

test("disaster roll outcomes and doom", () => {
  const s = newDisasterState({ actorUuid: roller, dice: 3 });
  assert.deepEqual(rollDisasterState(s, [6, 1]).result.effects.map(e => e.resource), ["style"]);
  assert.deepEqual(rollDisasterState(s, [5]).result.effects.map(e => e.resource), ["trouble"]);
  const bad = rollDisasterState(s, [2, 3]);
  assert.equal(bad.result.outcome, "disaster");
  assert.throws(() => recordDoom(bad, "  "));
  const { state, effects } = recordDoom(bad, "broke mom's trust");
  assert.equal(effects[0].resource, "doom");
  assert.throws(() => recordDoom(state, "again"));
  assert.throws(() => recordDoom(rollDisasterState(s, [6]), "nope"));
});

test("automatic disasters skip the roll", () => {
  const s = newDisasterState({ actorUuid: roller, automatic: true, reason: "troubleFull" });
  assert.equal(s.result.outcome, "disaster");
  assert.throws(() => rollDisasterState(s, [6]));
});
