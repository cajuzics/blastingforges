/**
 * Trait UI helpers: the picker that adds traits to a character, and the
 * "Use" flows for traits activated from the sheet (Pep Talk, Lucky).
 */
import { PERSONALITIES } from "../rules/constants.mjs";
import { TRAITS, traitsByPersonality, canTakeTrait } from "../rules/traits.mjs";
import { applyEffects, chooseRefillSplit } from "../chat/effects.mjs";

const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const L = key => game.i18n.localize(key);

/** Core Foundry icons until the final art arrives (stage 10). */
const ICONS = { grit: "icons/svg/shield.svg", guts: "icons/svg/fire.svg", smarts: "icons/svg/book.svg", heart: "icons/svg/heal.svg", chill: "icons/svg/sun.svg" };

/** Item data for a trait from the catalog, with the system's own short summary. */
export function traitItemData(key) {
  const t = TRAITS[key];
  return {
    name: L(`BLASTING.Trait.${key}.name`),
    type: "trait",
    img: ICONS[t.personality],
    system: { key, personality: t.personality, summary: `<p>${esc(L(`BLASTING.Trait.${key}.summary`))}</p>` }
  };
}

function ownedTraits(actor) {
  return actor.items.filter(i => i.type === "trait").map(i => ({ key: i.system.key, personality: i.system.personality }));
}

/** Dialog listing the 25 traits, the character's personality first. */
export async function openTraitPicker(actor) {
  const personality = actor.system.personality;
  const owned = ownedTraits(actor);
  const groups = traitsByPersonality();
  const order = [personality, ...Object.keys(PERSONALITIES).filter(p => p !== personality)].filter(p => groups[p]);

  const sections = order.map(p => {
    const rows = groups[p].map(key => {
      const check = canTakeTrait(owned, personality, key);
      const why = check.ok ? "" : `<small class="bf-why">${esc(L(`BLASTING.Trait.picker.${check.reason}`))}</small>`;
      return `<label class="bf-pick-row ${check.ok ? "" : "disabled"}">
        <input type="radio" name="trait" value="${key}" ${check.ok ? "" : "disabled"}>
        <span><strong>${esc(L(`BLASTING.Trait.${key}.name`))}</strong> ${why}<br>
        <small>${esc(L(`BLASTING.Trait.${key}.summary`))}</small></span>
      </label>`;
    }).join("");
    const own = p === personality ? ` <em>${esc(L("BLASTING.Trait.picker.yours"))}</em>` : "";
    return `<details class="bf-pick-group" ${p === personality || !personality ? "open" : ""}>
      <summary>${esc(L(`BLASTING.Personality.${p}.name`))}${own}</summary>${rows}</details>`;
  }).join("");

  const hint = personality ? L("BLASTING.Trait.picker.hint") : L("BLASTING.Trait.picker.noPersonality");
  const key = await DialogV2.wait({
    window: { title: L("BLASTING.Trait.picker.title") },
    classes: ["blastingforges", "bf-trait-picker"],
    position: { width: 520 },
    content: `<p class="bf-hint">${esc(hint)}</p><div class="bf-pick-list">${sections}</div>`,
    buttons: [
      { action: "ok", label: L("BLASTING.Trait.picker.add"), default: true, callback: (event, button) => button.form.elements.trait?.value || null },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
  if (!key || !TRAITS[key]) return null;
  const check = canTakeTrait(ownedTraits(actor), personality, key);
  if (!check.ok) return ui.notifications.warn(`BLASTING.Trait.picker.${check.reason}`, { localize: true });
  const [item] = await actor.createEmbeddedDocuments("Item", [traitItemData(key)]);
  return item;
}

/** Reset the once-per-run uses of every trait (called by the refresh step). */
export async function resetTraitUses(actor) {
  const updates = actor.items.filter(i => i.type === "trait" && i.system.used > 0).map(i => ({ _id: i.id, "system.used": 0 }));
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
}

async function announce(actor, key, body) {
  const title = L(`BLASTING.Trait.${key}.name`);
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="bf-trait-message bf-msg bf-msg-lime">${actor ? `<span class="bf-msg-who">${esc(actor.name)}</span>` : ""}<h3><i class="fa-solid fa-star"></i> ${esc(title)}</h3>${body}</div>`
  });
}

/** "Use" button on the sheet. */
export async function useTrait(actor, item) {
  if (!actor.isOwner) return;
  const key = item.system.key;
  if (item.system.usesLeft <= 0) {
    return ui.notifications.warn(game.i18n.format("BLASTING.Warn.NoTraitUses", { trait: item.name }));
  }
  if (key === "pepTalk") return usePepTalk(actor, item);
  if (key === "lucky") return useLucky(actor, item);
}

async function useLucky(actor) {
  const ok = await DialogV2.confirm({
    window: { title: L("BLASTING.Trait.lucky.name") },
    content: `<p>${esc(L("BLASTING.Trait.use.luckyConfirm"))}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  await applyEffects([{ actorUuid: actor.uuid, resource: "traitUse", key: "lucky", reason: "lucky" }]);
  await announce(actor, "lucky", `<p>${esc(L("BLASTING.Trait.use.luckyMessage"))}</p>`);
}

/** Pep Talk (The Heart): refill 3 hype, or clear a slam for a teammate. */
async function usePepTalk(actor) {
  const crew = actor.crew;
  const mates = (crew?.system.members ?? game.actors.filter(a => a.type === "character"))
    .filter(a => a.uuid !== actor.uuid);
  const rows = [];
  if (crew) {
    rows.push(`<label class="bf-pick-row"><input type="radio" name="choice" value="hype" checked>
      <span>${esc(game.i18n.format("BLASTING.Trait.use.pepHype", { crew: crew.name }))}</span></label>`);
  }
  for (const mate of mates) {
    mate.system.slams.forEach((slam, i) => {
      rows.push(`<label class="bf-pick-row"><input type="radio" name="choice" value="slam|${mate.uuid}|${i}">
        <span>${esc(game.i18n.format("BLASTING.Trait.use.pepSlam", { name: mate.name, slam: slam.text || "?" }))}</span></label>`);
    });
  }
  if (!rows.length) return ui.notifications.warn("BLASTING.Trait.use.pepNothing", { localize: true });

  const choice = await DialogV2.wait({
    window: { title: L("BLASTING.Trait.pepTalk.name") },
    classes: ["blastingforges", "bf-trait-picker"],
    content: `<p class="bf-hint">${esc(L("BLASTING.Trait.use.pepPrompt"))}</p><div class="bf-pick-list">${rows.join("")}</div>`,
    buttons: [
      { action: "ok", label: L("BLASTING.Trait.use.button"), default: true, callback: (event, button) => button.form.elements.choice?.value || null },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
  if (!choice) return;

  const effects = [{ actorUuid: actor.uuid, resource: "traitUse", key: "pepTalk", reason: "pepTalk" }];
  let text;
  if (choice === "hype") {
    const split = await chooseRefillSplit(crew.system.hype, 3, L("BLASTING.Trait.pepTalk.name"));
    effects.push({ actorUuid: crew.uuid, resource: "hype", delta: 3, split, reason: "pepTalk" });
    text = `${game.i18n.format("BLASTING.Trait.use.pepHype", { crew: crew.name })} ${game.i18n.format("BLASTING.Refill.split", split)}`;
  } else {
    const [, uuid, index] = choice.split("|");
    const mate = fromUuidSync(uuid);
    effects.push({ actorUuid: uuid, resource: "clearSlam", index: Number(index), reason: "pepTalk" });
    text = game.i18n.format("BLASTING.Trait.use.pepSlam", { name: mate?.name ?? "?", slam: mate?.system.slams[Number(index)]?.text || "?" });
  }
  await applyEffects(effects);
  await announce(actor, "pepTalk", `<p>${esc(text)}</p><p><em>${esc(L("BLASTING.Trait.use.pepQuestion"))}</em></p>`);
}
