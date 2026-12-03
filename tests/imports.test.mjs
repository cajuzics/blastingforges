import { test } from "node:test";
import assert from "node:assert/strict";

// Chat modules form an import cycle (cards -> effects -> disaster-card -> cards).
// They must not touch each other's bindings at module load time.
test("chat modules load without circular-import errors", async () => {
  const cards = await import("../module/chat/cards.mjs");
  const action = await import("../module/chat/action-card.mjs");
  const disaster = await import("../module/chat/disaster-card.mjs");
  assert.equal(typeof cards.registerCardType, "function");
  assert.equal(typeof action.registerActionCard, "function");
  assert.equal(typeof disaster.registerDisasterCard, "function");
  // Registration only touches module state, so it can run outside Foundry.
  action.registerActionCard();
  disaster.registerDisasterCard();
});
