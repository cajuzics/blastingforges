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
const KINDS = ["boost", "kick"];

/** The kinds (boost/kick) of a pool that are below their maximum. */
export function refillKinds(pool) {
  return KINDS.filter(k => pool?.[k] && pool[k].value < pool[k].max);
}

/**
 * Ways to split `delta` points of refill between boost and kick without going over the maxima.
 * More than one way means the players choose.
 */
export function refillSplits(pool, delta) {
  const mb = Math.max(0, (pool?.boost?.max ?? 0) - (pool?.boost?.value ?? 0));
  const mk = Math.max(0, (pool?.kick?.max ?? 0) - (pool?.kick?.value ?? 0));
  const total = Math.min(delta, mb + mk);
  const out = [];
  for (let boost = Math.min(total, mb); boost >= Math.max(0, total - mk); boost--) out.push({ boost, kick: total - boost });
  return out.length ? out : [{ boost: 0, kick: 0 }];
}

/** Ask how to split a refill when there is a real choice; otherwise return the only split. */
export async function chooseRefillSplit(pool, delta, title) {
  const splits = refillSplits(pool, delta);
  if (splits.length === 1) return splits[0];
  const L = key => game.i18n.localize(key);
  const label = s => game.i18n.format("BLASTING.Refill.split", s);
  const rows = splits.map((s, i) => `<label class="bf-pick-row"><input type="radio" name="split" value="${i}" ${i === 0 ? "checked" : ""}><span>${foundry.utils.escapeHTML(label(s))}</span></label>`).join("");
  const pick = await foundry.applications.api.DialogV2.wait({
    window: { title },
    classes: ["blastingforges", "bf-trait-picker"],
    content: `<p class="bf-hint">${foundry.utils.escapeHTML(L("BLASTING.Refill.chooseHint"))}</p><div class="bf-pick-list">${rows}</div>`,
    buttons: [{ action: "ok", label: L("BLASTING.Refill.confirm"), default: true, callback: (event, button) => Number(button.form.elements.split.value) }],
    rejectClose: false
  });
  return splits[pick ?? 0];
}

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
      // Refill one point of the chosen kind (or the only one that can go up), never above the maximum.
      const a = s.attitude;
      const kind = e.kind ?? refillKinds(a)[0];
      if (!kind || a[kind].value >= a[kind].max) return;
      return actor.update({ [`system.attitude.${kind}.value`]: a[kind].value + 1 });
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
      // Refill crew hype with the split the players chose (or the only possible one), never above the maxima.
      const h = s.hype;
      if (!h) return;
      const split = e.split ?? refillSplits(h, e.delta)[0];
      return actor.update({
        "system.hype.boost.value": Math.min(h.boost.max, h.boost.value + split.boost),
        "system.hype.kick.value": Math.min(h.kick.max, h.kick.value + split.kick)
      });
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
