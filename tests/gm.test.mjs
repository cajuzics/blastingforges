import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nextPhase, phaseAllows, PHASE_TABS, newTrack, markTrack, resizeTrack, isFull,
  newChase, crossCheckpoint, markChaseDanger, addCheckpoints, chaseStatus,
  refreshCharacterUpdate, refreshCrewUpdate, refreshBite, clearSlams, cleanupCharacterUpdate
} from "../module/rules/gm.mjs";

test("phases cycle run → disaster → clean-up → downtime → run", () => {
  assert.equal(nextPhase("run"), "disaster");
  assert.equal(nextPhase("disaster"), "cleanup");
  assert.equal(nextPhase("cleanup"), "downtime");
  assert.equal(nextPhase("downtime"), "run");
  assert.equal(nextPhase("bogus"), "run");
  assert.equal(PHASE_TABS.downtime, "growth");
});

test("phase lock only applies when enabled", () => {
  assert.equal(phaseAllows("tinker", { lockByPhase: false, phase: "run" }), true);
  assert.equal(phaseAllows("tinker", { lockByPhase: true, phase: "run" }), false);
  assert.equal(phaseAllows("tinker", { lockByPhase: true, phase: "downtime" }), true);
  assert.equal(phaseAllows("crewBuy", { lockByPhase: true, phase: "cleanup" }), true);
  assert.equal(phaseAllows("beats", { lockByPhase: true, phase: "cleanup" }), false);
  assert.equal(phaseAllows("unknown", { lockByPhase: true, phase: "run" }), true);
});

test("tracks mark, clamp, resize and report when they fill", () => {
  const t = newTrack({ name: "Croc", size: 3 });
  assert.equal(t.kind, "progress");
  assert.equal(t.value, 0);
  let r = markTrack(t, 2);
  assert.equal(r.track.value, 2);
  assert.equal(r.filled, false);
  r = markTrack(r.track, 5);
  assert.equal(r.track.value, 3);
  assert.equal(r.filled, true);
  assert.equal(markTrack(r.track, 1).filled, false, "already full");
  assert.equal(markTrack(t, -4).track.value, 0);
  assert.equal(resizeTrack(r.track, 2).value, 2);
  assert.equal(resizeTrack(t, 99).size, 12);
  assert.equal(newTrack({ kind: "weird" }).kind, "progress");
  assert.ok(isFull(r.track));
});

test("chase: failures still cross but advance the danger track", () => {
  let c = newChase({ checkpoints: 3, danger: 2, finish: "Portal" });
  assert.equal(c.checkpoints.length, 3);
  let r = crossCheckpoint(c, "failure");
  assert.equal(chaseStatus(r.chase).crossed, 1);
  assert.equal(r.chase.danger.value, 1);
  r = crossCheckpoint(r.chase, "mixed");
  assert.equal(r.chase.danger.value, 1);
  r = crossCheckpoint(r.chase, "success");
  assert.equal(r.escaped, true);
  assert.equal(r.chase.result, "escaped");
  // Once settled, the chase doesn't move.
  assert.equal(crossCheckpoint(r.chase, "failure").chase.danger.value, 1);
});

test("chase: danger filling means caught, even on the last checkpoint", () => {
  let c = newChase({ checkpoints: 2, danger: 1 });
  let r = crossCheckpoint(c, "success");
  r = crossCheckpoint(r.chase, "failure");
  assert.equal(r.caught, true);
  assert.equal(r.chase.result, "caught");
  c = markChaseDanger(newChase({ danger: 3 }), 2).chase;
  assert.equal(c.danger.value, 2);
  assert.equal(markChaseDanger(c, -1).chase.danger.value, 1);
  assert.equal(addCheckpoints(c, 2).checkpoints.length, 6);
});

test("refresh fills pools and resets per-run uses; GM gets 1 bite per player", () => {
  const sys = {
    attitude: { boost: { value: 0, max: 3 }, kick: { value: 1, max: 1 } },
    turbo: { boost: { value: 0, max: 3 }, kick: { value: 0, max: 2 } }
  };
  assert.deepEqual(refreshCharacterUpdate(sys), {
    "system.attitude.boost.value": 3,
    "system.attitude.kick.value": 1,
    "system.turbo.boost.value": 3,
    "system.turbo.kick.value": 2,
    "system.perRunUses": {}
  });
  assert.deepEqual(refreshCrewUpdate({ hype: { boost: { value: 0, max: 2 }, kick: { value: 0, max: 1 } } }),
    { "system.hype.boost.value": 2, "system.hype.kick.value": 1 });
  assert.equal(refreshBite(4), 4);
  assert.equal(refreshBite(-1), 0);
});

test("clean-up clears slams; super slams only lose the intensifier", () => {
  const slams = [{ text: "bruised", super: false }, { text: "tired", super: true }];
  assert.deepEqual(clearSlams(slams), [{ text: "tired", super: false }]);
  assert.deepEqual(clearSlams(clearSlams(slams)), []);
  const u = cleanupCharacterUpdate({ slams, style: { value: 2 } }, { personalityBonus: true });
  assert.equal(u["system.style.value"], 3);
  assert.equal(u["system.slams"].length, 1);
  assert.equal(cleanupCharacterUpdate({ slams: [], style: { value: 2 } })["system.style.value"], undefined);
});
