import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FAME_TIERS, PERKS, nextTierCost, canRaiseFame, canBuyPerk, brandSlots, canAddBrand, hypeMax,
  addFracture, endOfRunStyle, shiftFaction
} from "../module/rules/crew.mjs";

test("fame tiers cost 5, 7, 9, 9, 11 crew style", () => {
  assert.deepEqual(FAME_TIERS.map(t => t.cost), [0, 5, 7, 9, 9, 11]);
  assert.equal(nextTierCost(0), 5);
  assert.equal(nextTierCost(5), null);
  assert.deepEqual(canRaiseFame(0, 4), { ok: false, reason: "style", cost: 5 });
  assert.deepEqual(canRaiseFame(0, 5), { ok: true, cost: 5 });
  assert.equal(canRaiseFame(5, 99).reason, "max");
});

test("perks: tier, price, ownership and the free starting perk", () => {
  assert.equal(Object.keys(PERKS).length, 18);
  assert.deepEqual(canBuyPerk("masks", { tier: 0, crewStyle: 0, owned: [] }), { ok: true, cost: 0, free: true });
  assert.equal(canBuyPerk("advancedPortalTech", { tier: 0, crewStyle: 0, owned: ["masks"] }).reason, "style");
  assert.equal(canBuyPerk("advancedPortalTech", { tier: 0, crewStyle: 2, owned: ["masks"] }).cost, 2);
  assert.equal(canBuyPerk("masks", { tier: 0, crewStyle: 9, owned: ["masks"] }).reason, "owned");
  assert.equal(canBuyPerk("coverStory", { tier: 3, crewStyle: 9, owned: [] }).reason, "tier");
  assert.equal(canBuyPerk("coverStory", { tier: 4, crewStyle: 5, owned: [] }).ok, true);
  assert.equal(canBuyPerk("nope", { tier: 5, crewStyle: 9 }).reason, "unknown");
});

test("brands: two, a third at Major Players", () => {
  assert.equal(brandSlots(2), 2);
  assert.equal(brandSlots(3), 3);
  assert.equal(canAddBrand(["punks", "hackers"], "weirdos", 2).reason, "full");
  assert.equal(canAddBrand(["punks", "hackers"], "weirdos", 3).ok, true);
  assert.equal(canAddBrand(["punks"], "punks", 0).reason, "duplicate");
  assert.equal(canAddBrand([], "rockstars", 0).reason, "unknown");
});

test("hype grows with chosen bonuses", () => {
  assert.deepEqual(hypeMax(), { boost: 2, kick: 1 });
  assert.deepEqual(hypeMax({ boost: 1, kick: 2 }), { boost: 3, kick: 3 });
});

test("a fracture with every box full breaks the crew up", () => {
  let r = addFracture([], "jealousy", 3);
  assert.deepEqual(r, { fractures: [{ text: "jealousy" }], breakUp: false });
  r = addFracture([{ text: "a" }, { text: "b" }, { text: "c" }], "d", 3);
  assert.equal(r.breakUp, true);
  assert.equal(r.fractures.length, 3);
});

test("end of run crew style: 3 per brand plus Tastemaker Fans", () => {
  assert.equal(endOfRunStyle(["punks"], []), 3);
  assert.equal(endOfRunStyle(["punks", "hackers"], ["tastemakerFans", "masks"]), 8);
});

test("faction moves stay within -3..+3", () => {
  assert.equal(shiftFaction(3, 1), 3);
  assert.equal(shiftFaction(-2, -2), -3);
  assert.equal(shiftFaction(0, 1), 1);
});
