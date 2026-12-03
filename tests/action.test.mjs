import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newActionState, setDescription, setTrick, addContribution, removeContribution,
  setDare, totals, resolveAction, useTalent
} from "../module/rules/action.mjs";

const roller = "Actor.roller";
const helper = "Actor.helper";
const crew = "Actor.crew";
const c = (id, pool, kind, contributorUuid = roller, poolOwnerUuid = contributorUuid) =>
  ({ id, pool, kind, contributorUuid, poolOwnerUuid });

test("totals count boosts, kicks, dare and the Chill die", () => {
  let s = newActionState({ rollerUuid: roller, personality: "chill" });
  assert.equal(totals(s).dice, 2);
  s = addContribution(s, c("a", "turbo", "boost"));
  s = addContribution(s, c("b", "hype", "kick", roller, crew));
  s = setDare(s, { gain: "die", cost: "trouble" });
  assert.deepEqual(totals(s), { boosts: 1, kicks: 1, dice: 4, permanentDice: 1, helpers: [], bonuses: [] });
});

test("contributions are idempotent by id and removable", () => {
  let s = newActionState({ rollerUuid: roller, personality: "grit" });
  s = addContribution(s, c("a", "attitude", "boost"));
  s = addContribution(s, c("a", "attitude", "boost"));
  assert.equal(s.contributions.length, 1);
  s = removeContribution(s, "a");
  assert.equal(s.contributions.length, 0);
});

test("invalid pools and dares are rejected", () => {
  const s = newActionState({ rollerUuid: roller });
  assert.throws(() => addContribution(s, c("x", "luck", "boost")));
  assert.throws(() => setDare(s, { gain: "die", cost: "nothing" }));
});

test("state functions do not mutate their input", () => {
  const s = newActionState({ rollerUuid: roller });
  const s2 = setDescription(setTrick(s, true), "kickflip over a centipede");
  assert.equal(s.isTrick, false);
  assert.equal(s2.isTrick, true);
  assert.equal(s2.description, "kickflip over a centipede");
});

test("a landed trick earns style plus kicks; Guts refills on any trick", () => {
  let s = newActionState({ rollerUuid: roller, personality: "guts", isTrick: true });
  s = addContribution(s, c("k1", "attitude", "kick"));
  s = addContribution(s, c("k2", "attitude", "kick"));
  const r = resolveAction(s, [5, 2, 1]).result;
  assert.equal(r.outcome, "mixed");
  assert.deepEqual(r.effects.find(e => e.reason === "trick"), { actorUuid: roller, resource: "style", delta: 3, reason: "trick" });
  assert.ok(r.effects.some(e => e.reason === "refill" && e.actorUuid === roller));
  assert.equal(r.worseProblems, true);
  assert.equal(r.problem, true);
});

test("a failed trick earns no style", () => {
  const s = newActionState({ rollerUuid: roller, personality: "grit", isTrick: true });
  const r = resolveAction(s, [3]).result;
  assert.equal(r.effects.some(e => e.resource === "style"), false);
  assert.ok(r.effects.some(e => e.reason === "refill")); // Grit refills on failure
});

test("dare effects", () => {
  let s = setDare(newActionState({ rollerUuid: roller }), { gain: "clearTrouble", cost: "bite" });
  let r = resolveAction(s, [6]).result;
  assert.deepEqual(r.effects.map(e => [e.resource, e.delta]), [["trouble", -1], ["bite", 1]]);
  s = setDare(newActionState({ rollerUuid: roller }), { gain: "die", cost: "extraProblem" });
  r = resolveAction(s, [6, 6]).result;
  assert.equal(r.problem, true); // extra problem even on a 6
});

test("Heart helpers refill when the helped roll succeeds", () => {
  let s = newActionState({ rollerUuid: roller, personality: "grit" });
  s = addContribution(s, c("h", "attitude", "boost", helper));
  const r = resolveAction(s, [6, 1], { helperPersonalities: { [helper]: "heart" } }).result;
  assert.ok(r.effects.some(e => e.actorUuid === helper && e.resource === "attitude"));
});

test("Steezey marks style on doubles", () => {
  const s = newActionState({ rollerUuid: roller, personality: "chill" });
  const r = resolveAction(s, [4, 4], { traitKeys: ["steezey"] }).result;
  assert.ok(r.effects.some(e => e.reason === "steezey"));
});

test("talent upgrades a failure to a mixed success for 1 trouble, once", () => {
  const s = resolveAction(newActionState({ rollerUuid: roller, personality: "smarts", isTrick: true }), [2], { traitKeys: ["knowHow"] });
  assert.equal(s.result.talentAvailable, true);
  const { state, effects } = useTalent(s);
  assert.equal(state.result.outcome, "mixed");
  assert.deepEqual(effects.map(e => [e.resource, e.delta]), [["trouble", 1], ["style", 1]]);
  assert.throws(() => useTalent(state));
});

test("no changes after the roll", () => {
  const s = resolveAction(newActionState({ rollerUuid: roller }), [6]);
  assert.throws(() => addContribution(s, c("z", "turbo", "boost")));
  assert.throws(() => resolveAction(s, [6]));
});
