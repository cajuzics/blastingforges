import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SIGNATURES, MODS, GEAR, UNIVERSAL, SLAM_KINDS, modsFor, isKitbashed, canAfford, applyCost, exchangeComponents,
  labComponent, turboMax, canInstall, turboSpend, signatureSlots, canTinker, totalCost
} from "../module/rules/devices.mjs";
import { COMPONENT_TYPES } from "../module/rules/constants.mjs";

test("12 signatures, each with 5 own mods, plus 2 universal mods", () => {
  assert.equal(Object.keys(SIGNATURES).length, 12);
  for (const sig of Object.keys(SIGNATURES)) assert.equal(modsFor(sig).own.length, 5, sig);
  assert.deepEqual(modsFor("kineticDeck").universal, ["powerCell", "stabilizer"]);
  for (const [k, m] of Object.entries(MODS)) {
    assert.ok(m.signatures.every(s => s === UNIVERSAL || SIGNATURES[s]), k);
    assert.ok(totalCost(m.cost) > 0, k);
    if (m.avoid) assert.ok(SLAM_KINDS.includes(m.avoid.kind), k);
  }
  for (const g of Object.values(GEAR)) assert.ok(totalCost(g.cost) > 0);
});

test("kitbashed mods come from another signature", () => {
  assert.equal(isKitbashed("kineticDeck", "chronoClip"), true);
  assert.equal(isKitbashed("kineticDeck", "stasisAnchor"), false);
  assert.equal(isKitbashed("kineticDeck", "powerCell"), false);
  assert.equal(isKitbashed("poweredArmour", "heavyDutyServos"), false);
});

test("paying and salvaging components", () => {
  const comp = { lens: 1, coil: 1, disc: 0, gem: 2 };
  assert.equal(canAfford(comp, MODS.powerCell.cost), true);
  assert.equal(canAfford(comp, MODS.stabilizer.cost), false);
  const after = applyCost(comp, MODS.powerCell.cost);
  assert.deepEqual(after, { lens: 1, coil: 1, disc: 0, gem: 0 });
  assert.deepEqual(applyCost(after, MODS.powerCell.cost, 1), comp);
  assert.throws(() => applyCost(after, MODS.stabilizer.cost));
});

test("exchange three matching components for one", () => {
  assert.deepEqual(exchangeComponents({ lens: 3, coil: 0, disc: 0, gem: 0 }, "lens", "gem"), { lens: 0, coil: 0, disc: 0, gem: 1 });
  assert.throws(() => exchangeComponents({ lens: 2, coil: 0, disc: 0, gem: 0 }, "lens", "gem"));
  assert.throws(() => exchangeComponents({ lens: 3 }, "lens", "lens"));
});

test("random lab component table", () => {
  assert.deepEqual(labComponent(1), { component: "coil", choose: false, rollAgain: false });
  assert.deepEqual(labComponent(5), { component: null, choose: true, rollAgain: false });
  assert.deepEqual(labComponent(6), { component: null, choose: true, rollAgain: true });
  for (let d = 1; d <= 4; d++) assert.ok(COMPONENT_TYPES.includes(labComponent(d).component));
  assert.throws(() => labComponent(7));
});

test("turbo grows with Power Cell and Stabilizer", () => {
  assert.deepEqual(turboMax([]), { boost: 2, kick: 2 });
  assert.deepEqual(turboMax(["powerCell", "stabilizer", "chronoClip"]), { boost: 3, kick: 3 });
});

test("install rules: no duplicates, secondary signature holds one mod", () => {
  assert.deepEqual(canInstall({ signatureKey: "kineticDeck", modKey: "stasisAnchor" }), { ok: true, kitbashed: false });
  assert.equal(canInstall({ signatureKey: "kineticDeck", modKey: "chronoClip" }).kitbashed, true);
  assert.equal(canInstall({ signatureKey: "kineticDeck", modKey: "stasisAnchor", installedOnSignature: ["stasisAnchor"] }).reason, "duplicate");
  assert.equal(canInstall({ signatureKey: "kineticDeck", modKey: "powerCell", installedOnSignature: ["stasisAnchor"], secondary: true }).reason, "secondaryFull");
  assert.equal(canInstall({ signatureKey: "kineticDeck", modKey: "nope" }).reason, "unknown");
});

test("spending turbo takes boost first, then kick", () => {
  assert.deepEqual(turboSpend({ boost: 1, kick: 2 }, 2), { boost: 0, kick: 1 });
  assert.equal(turboSpend({ boost: 0, kick: 1 }, 2), null);
});

test("Power User and Actually Reads the Manual", () => {
  assert.equal(signatureSlots([]), 1);
  assert.equal(signatureSlots(["powerUser"]), 2);
  assert.equal(canTinker({ lockByPhase: false, phase: "run" }), true);
  assert.equal(canTinker({ lockByPhase: true, phase: "run" }), false);
  assert.equal(canTinker({ lockByPhase: true, phase: "downtime" }), true);
  assert.equal(canTinker({ lockByPhase: true, phase: "run", traitKeys: ["readsTheManual"] }), true);
});

test("a slam can be avoided by a mod, or noped at a discount", async () => {
  const { newActionState, resolveAction } = await import("../module/rules/action.mjs");
  const { addProblem, answerSlam } = await import("../module/rules/consequences.mjs");
  let s = resolveAction(newActionState({ rollerUuid: "Actor.a" }), [4]);
  s = addProblem(s, { id: "p", type: "slam", text: "smashed" }).state;
  const avoided = answerSlam(s, "p", "avoid", { source: "chronoClip" });
  assert.deepEqual(avoided.effects, []);
  assert.equal(avoided.state.problems[0].status, "avoided");
  assert.equal(avoided.state.problems[0].avoidedWith, "chronoClip");
  assert.throws(() => answerSlam(s, "p", "avoid", {}));
  const cheap = answerSlam(s, "p", "nope", { discounted: 1, source: "poweredArmour" });
  assert.deepEqual(cheap.effects.map(e => e.delta), [1]);
  assert.equal(cheap.state.problems[0].discountedBy, "poweredArmour");
});

test("every signature, mod and gear has a name and text", async () => {
  const { readFileSync } = await import("node:fs");
  const en = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8")).BLASTING;
  for (const k of Object.keys(SIGNATURES)) assert.ok(en.Signature[k]?.name && en.Signature[k]?.function, k);
  for (const [k, m] of Object.entries(MODS)) {
    assert.ok(en.Mod[k]?.name && en.Mod[k]?.summary, k);
    for (const a of m.actions ?? []) if (a.id !== "activate") assert.ok(en.Mod[k][a.id], `${k}.${a.id}`);
  }
  for (const k of Object.keys(GEAR)) assert.ok(en.GearItem[k]?.name && en.GearItem[k]?.summary, k);
  for (const k of SLAM_KINDS) assert.ok(en.SlamKind[k], k);
});

test("turbo can be paid with boost or kick, the player chooses", async () => {
  const { turboSplits } = await import("../module/rules/devices.mjs");
  assert.deepEqual(turboSplits({ boost: 2, kick: 2 }, 1), [{ boost: 1, kick: 0 }, { boost: 0, kick: 1 }]);
  assert.deepEqual(turboSplits({ boost: 1, kick: 2 }, 2), [{ boost: 1, kick: 1 }, { boost: 0, kick: 2 }]);
  assert.deepEqual(turboSplits({ boost: 0, kick: 1 }, 1), [{ boost: 0, kick: 1 }]);
  assert.deepEqual(turboSplits({ boost: 0, kick: 0 }, 1), []);
});

test("special gear defences use known slam kinds", () => {
  for (const [k, g] of Object.entries(GEAR)) {
    if (g.nope) assert.ok(SLAM_KINDS.includes(g.nope), k);
    if (g.avoid) assert.ok(SLAM_KINDS.includes(g.avoid.kind), k);
  }
  assert.equal(GEAR.slamPatch.avoid.singleUse, true);
  assert.equal(GEAR.printedAblatine.avoid.oncePerLab, true);
});
