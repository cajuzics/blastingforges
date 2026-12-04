import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WORLDS, WORLD_KEYS, BORDERS, borders, neighbours, hazNeeds, newPortal, portalFromDiscovery,
  findRoute, isFaithy, reachable, usable, outline
} from "../module/rules/multiverse.mjs";

test("twelve worlds, Null is home", () => {
  assert.equal(WORLD_KEYS.length, 12);
  assert.equal(WORLDS.null.home, true);
  for (const k of WORLD_KEYS) assert.ok(outline(k).length >= 5, k);
});

test("borders follow the book's map", () => {
  const expected = {
    calorium: ["empyrean", "operaeblum"],
    operaeblum: ["calorium", "empyrean", "prismatia", "vastiche"],
    vastiche: ["null", "operaeblum", "prismatia", "thennisSpar"],
    null: ["goldenJungle", "thennisSpar", "vastiche"],
    empyrean: ["calorium", "operaeblum", "popularia", "prismatia"],
    popularia: ["empyrean", "prismatia", "wakingPits"],
    prismatia: ["empyrean", "operaeblum", "popularia", "thennisSpar", "vastiche", "wakingPits"],
    thennisSpar: ["desnine", "goldenJungle", "null", "prismatia", "vastiche", "wakingPits"],
    goldenJungle: ["desnine", "null", "thennisSpar"],
    wakingPits: ["desnine", "popularia", "prismatia", "quahalia", "thennisSpar"],
    quahalia: ["desnine", "wakingPits"],
    desnine: ["goldenJungle", "quahalia", "thennisSpar", "wakingPits"]
  };
  for (const [k, list] of Object.entries(expected)) assert.deepEqual(neighbours(k), list, k);
  assert.equal(BORDERS.length, 23);
  // "To get from Thennis Spar to Popularia, you'll cut through The Waking Pits."
  assert.equal(borders("thennisSpar", "popularia"), false);
  assert.equal(borders("thennisSpar", "wakingPits"), true);
});

test("haz needs crew perks", () => {
  assert.deepEqual(hazNeeds("vastiche", []), { haz: 1, needed: ["masks"], missing: ["masks"] });
  assert.deepEqual(hazNeeds("quahalia", ["logicBinders"]).missing, []);
  assert.deepEqual(hazNeeds("null").needed, []);
});

test("portals only between bordering worlds", () => {
  assert.equal(newPortal({ from: "null", to: "quahalia" }).reason, "notBordering");
  assert.equal(newPortal({ from: "null", to: "null" }).reason, "same");
  assert.equal(newPortal({ from: "null", to: "nowhere" }).reason, "unknown");
  assert.ok(newPortal({ from: "null", to: "vastiche" }).ok);
  const a = portalFromDiscovery("vastiche", "null", "oneWayA").portal;
  assert.deepEqual([a.from, a.to, a.twoWay], ["null", "vastiche", false]);
  const b = portalFromDiscovery("vastiche", "null", "oneWayB").portal;
  assert.deepEqual([b.from, b.to], ["vastiche", "null"]);
  assert.equal(portalFromDiscovery("vastiche", "null", "twoWay").portal.twoWay, true);
});

test("routes follow portal direction; one-way out with no way back is faithy", () => {
  const out = [{ id: "1", from: "null", to: "vastiche", twoWay: false, complication: "" }];
  assert.deepEqual(findRoute("null", "vastiche", out).worlds, ["null", "vastiche"]);
  assert.equal(findRoute("vastiche", "null", out), null);
  assert.equal(isFaithy("vastiche", out), true);
  const loop = [...out,
    { id: "2", from: "vastiche", to: "prismatia", twoWay: false, complication: "" },
    { id: "3", from: "prismatia", to: "thennisSpar", twoWay: true, complication: "" },
    { id: "4", from: "thennisSpar", to: "null", twoWay: false, complication: "" }];
  assert.deepEqual(findRoute("vastiche", "null", loop).worlds, ["vastiche", "prismatia", "thennisSpar", "null"]);
  assert.equal(isFaithy("vastiche", loop), false);
  assert.deepEqual(reachable(loop).sort(), ["null", "prismatia", "thennisSpar", "vastiche"]);
});

test("too-thick zones need Advanced Portal Tech", () => {
  const thick = [{ id: "1", from: "null", to: "vastiche", twoWay: true, complication: "tooThick" }];
  assert.equal(usable(thick[0], []), false);
  assert.equal(findRoute("null", "vastiche", thick), null);
  assert.ok(findRoute("null", "vastiche", thick, ["advancedPortalTech"]));
});
