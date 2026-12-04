/**
 * Apply resource effects produced by the rules to actors and world settings.
 * What this user can't update is relayed to the active GM.
 */
import { SYSTEM_ID, TROUBLE_MAX, SOCKET_ACTIONS } from "../rules/constants.mjs";
import { markTrouble, addSlam } from "../rules/rolls.mjs";
import { createDisasterCard } from "./disaster-card.mjs";
import { usesPerRun } from "../rules/traits.mjs";
import { addFracture } from "../rules/crew.mjs";

/** Remove the `n` most recent chronicle entries of a kind (losing legacy or clearing doom). */
function dropLatest(chronicle, kind, n) {
  const out = [...chronicle];
  for (let left = n; left > 0; left--) {
    const i = out.findLastIndex(e => e.kind === kind);
    if (i < 0) break;
    out.splice(i, 1);
  }
  return out;
}

const SOCKET = `system.${SYSTEM_ID}`;

export async function applyEffects(effects) {
  const relay = [];
  for (const e of effects) {
    if (e.resource === "bite") {
      if (game.user.isGM) await adjustBite(e.delta);
      else relay.push(e);
      continue;
    }
    const actor = fromUuidSync(e.actorUuid);
    if (!actor) continue;
    if (actor.isOwner) await applyResource(actor, e);
    else relay.push(e);
  }
  if (relay.length) {
    const gm = game.users.activeGM;
    if (gm) game.socket.emit(SOCKET, { action: SOCKET_ACTIONS.applyEffects, target: gm.id, effects: relay });
    else ui.notifications.warn("BLASTING.Warn.NeedGM", { localize: true });
  }
}

export async function adjustBite(delta) {
  if (!game.settings.get(SYSTEM_ID, "useBite")) return;
  const bite = game.settings.get(SYSTEM_ID, "bite");
  await game.settings.set(SYSTEM_ID, "bite", Math.max(0, bite + delta));
}

async function applyResource(actor, e) {
  const s = actor.system;
  switch (e.resource) {
    case "style":
      return actor.update({ "system.style.value": Math.max(0, s.style.value + e.delta) });

    case "trouble": {
      const { value, triggersDisaster } = markTrouble(s.trouble.value, e.delta, TROUBLE_MAX);
      await actor.update({ "system.trouble.value": value });
      if (triggersDisaster) await createDisasterCard(actor, { automatic: true, reason: "troubleFull" });
      return;
    }

    case "attitude": {
      // Refill one point: boost first, then kick, never above the maximum.
      const a = s.attitude;
      if (a.boost.value < a.boost.max) return actor.update({ "system.attitude.boost.value": a.boost.value + 1 });
      if (a.kick.value < a.kick.max) return actor.update({ "system.attitude.kick.value": a.kick.value + 1 });
      return;
    }

    case "slam": {
      const { slams, triggersDisaster } = addSlam(s.slams, { text: e.text, super: !!e.super }, s.slamSlots);
      if (triggersDisaster) return createDisasterCard(actor, { automatic: true, reason: "slamsFull" });
      const update = { "system.slams": slams };
      // Walk It Off (The Grit): mark 1 style every time you take a slam.
      if (s.traitKeys?.includes("walkItOff")) update["system.style.value"] = s.style.value + 1;
      return actor.update(update);
    }

    case "clearSlam": {
      const slams = s.slams.filter((_, i) => i !== e.index);
      return actor.update({ "system.slams": slams });
    }

    case "hype": {
      // Refill crew hype: boost first, then kick, never above the maximum.
      const h = s.hype;
      if (!h) return;
      let boost = h.boost.value;
      let kick = h.kick.value;
      for (let n = 0; n < e.delta; n++) {
        if (boost < h.boost.max) boost++;
        else if (kick < h.kick.max) kick++;
      }
      return actor.update({ "system.hype.boost.value": boost, "system.hype.kick.value": kick });
    }

    case "traitUse": {
      const item = actor.items.find(i => i.type === "trait" && i.system.key === e.key);
      if (!item) return;
      return item.update({ "system.used": Math.min(usesPerRun(e.key), (item.system.used ?? 0) + 1) });
    }

    case "legacy":
      if (e.delta < 0) return actor.update({ "system.chronicle": dropLatest(s.chronicle, "legacy", -e.delta) });
      return actor.update({
        "system.chronicle": [...s.chronicle, { kind: "legacy", text: e.text ?? "", earnedAt: Date.now() }]
      });

    case "crewStyle":
      return actor.update({ "system.style.value": Math.max(0, s.style.value + e.delta) });

    case "doom":
      if (e.delta < 0) return actor.update({ "system.chronicle": dropLatest(s.chronicle, "doom", -e.delta) });
      return actor.update({
        "system.chronicle": [...s.chronicle, { kind: "doom", text: e.text, earnedAt: Date.now() }]
      });

    case "fracture": {
      // Crew fractures: mend the most recent ones, or add one (a full crew breaks up).
      if (e.delta < 0) return actor.update({ "system.fractures": s.fractures.slice(0, Math.max(0, s.fractures.length + e.delta)) });
      const r = addFracture(s.fractures, e.text, s.fractureSlots);
      if (!r.breakUp) return actor.update({ "system.fractures": r.fractures });
      const doom = e.text || game.i18n.localize("BLASTING.CrewUI.breakUpDoom");
      await applyEffects(s.members.map(m => ({ actorUuid: m.uuid, resource: "doom", text: doom, reason: "fracture" })));
      return ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="bf-crew-message bf-msg bf-msg-mustard"><h3><i class="fa-solid fa-heart-crack"></i> ${foundry.utils.escapeHTML(game.i18n.localize("BLASTING.CrewUI.breakUpTitle"))}</h3><p>${foundry.utils.escapeHTML(game.i18n.localize("BLASTING.CrewUI.breakUpMessage"))}</p></div>`
      });
    }
  }
}
