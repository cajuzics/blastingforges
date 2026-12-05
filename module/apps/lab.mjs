/**
 * Lab UI: signatures, mods, components, gear and the In the Lab beat.
 * Rules live in rules/devices.mjs; this file only talks to Foundry.
 */
import { SYSTEM_ID, COMPONENT_TYPES } from "../rules/constants.mjs";
import {
  SIGNATURES, MODS, GEAR, modsFor, canAfford, applyCost, exchangeComponents, labComponent,
  canInstall, turboSplits, canTinker, isKitbashed
} from "../rules/devices.mjs";
import { applyEffects, chooseRefillSplit } from "../chat/effects.mjs";
import { phaseAllows } from "../rules/gm.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);
const Dialog = () => foundry.applications.api.DialogV2;

const SIGNATURE_ICON = "icons/svg/lightning.svg";
const MOD_ICON = "icons/svg/upgrade.svg";
const GEAR_ICON = "icons/svg/item-bag.svg";

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

function traitKeys(actor) {
  return actor.system.traitKeys ?? [];
}

/** Devices can be edited now? (phase lock, or Actually Reads the Manual). */
export function canTinkerNow(actor) {
  if (game.user.isGM) return true;
  return canTinker({
    lockByPhase: game.settings.get(SYSTEM_ID, "lockByPhase"),
    phase: game.settings.get(SYSTEM_ID, "phase"),
    traitKeys: traitKeys(actor)
  });
}

function guardTinker(actor) {
  if (canTinkerNow(actor)) return true;
  ui.notifications.warn("BLASTING.Lab.lockedByPhase", { localize: true });
  return false;
}

/** "1 lens, 2 gems" with component icons. */
export function costLabel(cost) {
  const parts = COMPONENT_TYPES.filter(k => cost?.[k]).map(k => `${cost[k]} ${L(`BLASTING.Component.${k}`)}`);
  return parts.length ? parts.join(", ") : L("BLASTING.Lab.free");
}

async function announce(actor, title, body) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="bf-lab-message bf-msg bf-msg-blue">${actor ? `<span class="bf-msg-who">${esc(actor.name)}</span>` : ""}<h3><i class="fa-solid fa-screwdriver-wrench"></i> ${esc(title)}</h3>${body}</div>`
  });
}

async function choose(title, hint, rows, okLabel) {
  return Dialog().wait({
    window: { title },
    classes: ["blastingforges", "bf-trait-picker"],
    position: { width: 520 },
    content: `${hint ? `<p class="bf-hint">${esc(hint)}</p>` : ""}<div class="bf-pick-list">${rows}</div>`,
    buttons: [
      { action: "ok", label: okLabel, default: true, callback: (event, button) => button.form.elements.choice?.value || null },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
}

function radio(value, html, { disabled = false, checked = false } = {}) {
  return `<label class="bf-pick-row ${disabled ? "disabled" : ""}">
    <input type="radio" name="choice" value="${esc(value)}" ${disabled ? "disabled" : ""} ${checked ? "checked" : ""}>
    <span>${html}</span></label>`;
}

/**
 * Spend N turbo, letting the player choose boost or kick when both work.
 * @returns {Promise<boolean>} false when there isn't enough turbo or the player cancels
 */
export async function spendTurbo(actor, amount) {
  if (!amount) return true;
  const t = actor.system.turbo;
  const splits = turboSplits({ boost: t.boost.value, kick: t.kick.value }, amount);
  if (!splits.length) {
    ui.notifications.warn("BLASTING.Lab.noTurbo", { localize: true });
    return false;
  }
  let pick = splits[0];
  if (splits.length > 1) {
    const label = s => [s.boost && `${s.boost} ${L("BLASTING.Boost")}`, s.kick && `${s.kick} ${L("BLASTING.Kick")}`].filter(Boolean).join(" + ");
    const rows = splits.map((s, i) => radio(String(i), esc(label(s)), { checked: i === 0 })).join("");
    const idx = await choose(F("BLASTING.Lab.spendTurboTitle", { n: amount }), L("BLASTING.Lab.spendTurboHint"), rows, L("BLASTING.Lab.spend"));
    if (idx === null || idx === undefined) return false;
    pick = splits[Number(idx)];
  }
  await actor.update({
    "system.turbo.boost.value": t.boost.value - pick.boost,
    "system.turbo.kick.value": t.kick.value - pick.kick
  });
  return true;
}

/**
 * A mod's summary for a given signature. A few mods appear under two signatures with
 * different wording (Heavy-Duty Servos on the robot vs. the armour): those carry
 * `BLASTING.Mod.<key>.bySignature.<signature>`.
 */
export function modSummary(key, signatureKey) {
  const own = `BLASTING.Mod.${key}.bySignature.${signatureKey}`;
  return signatureKey && game.i18n.has(own) ? L(own) : L(`BLASTING.Mod.${key}.summary`);
}

/** The signature whose wording a mod uses when installed on `signatureKey` (its own list, else its first). */
function modSource(modKey, signatureKey) {
  const sigs = MODS[modKey]?.signatures ?? [];
  return sigs.includes(signatureKey) || sigs.includes("universal") ? signatureKey : sigs[0];
}

/* -------------------------------------------- */
/*  Signatures                                  */
/* -------------------------------------------- */

export function signatureItemData(key, { secondary = false } = {}) {
  return {
    name: L(`BLASTING.Signature.${key}.name`),
    type: "signature",
    img: SIGNATURE_ICON,
    system: { key, secondary, function: `<p>${esc(L(`BLASTING.Signature.${key}.function`))}</p>` }
  };
}

export async function openSignaturePicker(actor) {
  const owned = actor.items.filter(i => i.type === "signature");
  if (owned.length >= actor.system.signatureSlots) {
    return ui.notifications.warn("BLASTING.Lab.noSignatureSlot", { localize: true });
  }
  const secondary = owned.length >= 1;
  const rows = Object.keys(SIGNATURES).map(k => radio(k,
    `<strong>${esc(L(`BLASTING.Signature.${k}.name`))}</strong><br><small>${esc(L(`BLASTING.Signature.${k}.function`))}</small>`,
    { disabled: owned.some(o => o.system.key === k) })).join("");
  const hint = secondary ? L("BLASTING.Lab.secondaryHint") : L("BLASTING.Lab.signatureHint");
  const key = await choose(L("BLASTING.Lab.pickSignature"), hint, rows, L("BLASTING.Lab.addSignature"));
  if (!key || !SIGNATURES[key]) return;
  await actor.createEmbeddedDocuments("Item", [signatureItemData(key, { secondary })]);
}

/* -------------------------------------------- */
/*  Mods                                        */
/* -------------------------------------------- */

function modsOn(actor, signature) {
  return actor.items.filter(i => i.type === "mod" && i.system.installed && i.system.signatureId === signature.id);
}

/** Installing paid mods needs In the Lab this downtime (the GM is never locked). */
export function labOpen(actor) {
  return game.user.isGM || !!actor.system.beats?.labThisDowntime;
}

export async function openModInstaller(actor, signature) {
  if (!guardTinker(actor)) return;
  const sigKey = signature.system.key;
  const installed = modsOn(actor, signature).map(m => m.system.key);
  const free = !signature.system.startingModTaken && !signature.system.secondary;
  if (!free && !labOpen(actor)) return ui.notifications.warn("BLASTING.Lab.needLabBeat", { localize: true });
  const comps = actor.system.components;
  const row = (k, from = sigKey) => {
    const m = MODS[k];
    const check = canInstall({ signatureKey: sigKey, modKey: k, installedOnSignature: installed, secondary: signature.system.secondary });
    const affordable = free || canAfford(comps, m.cost);
    const why = !check.ok ? L(`BLASTING.Lab.why.${check.reason}`) : (!affordable ? L("BLASTING.Lab.why.cost") : "");
    return radio(k, `<strong>${esc(L(`BLASTING.Mod.${k}.name`))}</strong>
      <span class="bf-cost">${esc(costLabel(m.cost))}</span>${why ? ` <small class="bf-why">${esc(why)}</small>` : ""}<br>
      <small>${esc(modSummary(k, modSource(k, from)))}</small>`, { disabled: !check.ok || !affordable });
  };
  const { own, universal } = modsFor(sigKey);
  const others = Object.keys(SIGNATURES).filter(s => s !== sigKey).map(s => {
    const list = modsFor(s).own.filter(k => isKitbashed(sigKey, k));
    return list.length ? `<details class="bf-pick-group"><summary>${esc(L(`BLASTING.Signature.${s}.name`))}</summary>${list.map(k => row(k, s)).join("")}</details>` : "";
  }).join("");
  const rows = `<h4>${esc(signature.name)}</h4>${own.map(row).join("")}
    <h4>${esc(L("BLASTING.Lab.universal"))}</h4>${universal.map(row).join("")}
    <details class="bf-pick-group"><summary>${esc(L("BLASTING.Lab.kitbashed"))}</summary>${others}</details>`;
  const hint = free ? L("BLASTING.Lab.startingModHint") : F("BLASTING.Lab.componentsHint", { list: costLabel(comps) });
  const key = await choose(F("BLASTING.Lab.installTitle", { name: signature.name }), hint, rows, L("BLASTING.Lab.install"));
  if (key) await installMod(actor, signature, key, { free });
}

export async function installMod(actor, signature, modKey, { free = false } = {}) {
  const m = MODS[modKey];
  const check = canInstall({
    signatureKey: signature.system.key, modKey, secondary: signature.system.secondary,
    installedOnSignature: modsOn(actor, signature).map(x => x.system.key)
  });
  if (!check.ok) return ui.notifications.warn(`BLASTING.Lab.why.${check.reason}`, { localize: true });
  const paid = free ? { lens: 0, coil: 0, disc: 0, gem: 0 } : m.cost;
  let components;
  try { components = applyCost(actor.system.components, paid); }
  catch { return ui.notifications.warn("BLASTING.Lab.why.cost", { localize: true }); }

  const name = L(`BLASTING.Mod.${modKey}.name`);
  const update = { "system.components": components };
  if (m.onInstall?.legacy) {
    update["system.chronicle"] = [...actor.system.chronicle, { kind: "legacy", text: name, earnedAt: Date.now() }];
  }
  await actor.update(update);
  await actor.createEmbeddedDocuments("Item", [{
    name, type: "mod", img: MOD_ICON,
    system: {
      key: modKey, summary: `<p>${esc(modSummary(modKey, modSource(modKey, signature.system.key)))}</p>`, cost: paid,
      universal: m.signatures.includes("universal"), installed: true, signatureId: signature.id, kitbashed: check.kitbashed
    }
  }]);
  if (free) await signature.update({ "system.startingModTaken": true });
  await announce(actor, F("BLASTING.Lab.installed", { mod: name }), `<p>${esc(signature.name)} · ${esc(free ? L("BLASTING.Lab.startingMod") : costLabel(paid))}</p>`);
}

/** Uninstall and salvage the components that were paid for it. */
export async function uninstallMod(actor, mod) {
  if (!guardTinker(actor)) return;
  const ok = await Dialog().confirm({
    window: { title: F("BLASTING.Lab.uninstallTitle", { mod: mod.name }) },
    content: `<p>${esc(F("BLASTING.Lab.uninstallConfirm", { list: costLabel(mod.system.cost) }))}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  await actor.update({ "system.components": applyCost(actor.system.components, mod.system.cost, 1) });
  await mod.delete();
}

/** "Activate" buttons for mods that spend turbo or move resources (Omega Engine, Temporal Scrubber...). */
export async function activateMod(actor, mod, actionId) {
  const action = mod.system.actions.find(a => a.id === actionId);
  if (!action) return;
  if (!(await spendTurbo(actor, action.turbo ?? 0))) return;
  const effects = [];
  const label = L(`BLASTING.Mod.${mod.system.key}.${actionId === "activate" ? "name" : actionId}`);
  let extra = "";
  if (action.trouble) effects.push({ actorUuid: actor.uuid, resource: "trouble", delta: action.trouble, reason: "mod" });
  if (action.hype && actor.crew) {
    const split = await chooseRefillSplit(actor.crew.system.hype, action.hype, label);
    effects.push({ actorUuid: actor.crew.uuid, resource: "hype", delta: action.hype, split, reason: "mod" });
    extra = `<p>${esc(F("BLASTING.Refill.split", split))}</p>`;
  }
  if (effects.length) await applyEffects(effects);
  await announce(actor, label, (mod.system.summary || `<p>${esc(L(`BLASTING.Mod.${mod.system.key}.summary`))}</p>`) + extra);
}

/* -------------------------------------------- */
/*  Components and the In the Lab beat          */
/* -------------------------------------------- */

async function chooseComponent(title) {
  const rows = COMPONENT_TYPES.map((k, i) => radio(k, esc(L(`BLASTING.Component.${k}`)), { checked: i === 0 })).join("");
  return choose(title, "", rows, L("BLASTING.Lab.take"));
}

/** Roll 1d6 on the lab table and add the component(s). Diligent may reroll once. */
export async function rollComponent(actor, { allowReroll = traitKeys(actor).includes("diligent") } = {}) {
  const gained = [];
  let rerollLeft = allowReroll;
  let again = true;
  while (again) {
    const roll = await new Roll("1d6").evaluate();
    if (game.dice3d) await game.dice3d.showForRoll(roll, game.user, true);
    let r = labComponent(roll.total);
    if (rerollLeft) {
      const label = r.component ? L(`BLASTING.Component.${r.component}`) : L(`BLASTING.Lab.table.${roll.total}`);
      const reroll = await Dialog().confirm({
        window: { title: L("BLASTING.Trait.diligent.name") },
        content: `<p>${esc(F("BLASTING.Lab.rerollPrompt", { result: `${roll.total} · ${label}` }))}</p>`,
        rejectClose: false
      });
      if (reroll) {
        rerollLeft = false;
        continue;
      }
    }
    // 5 = choose, 6 = choose and roll again.
    const component = r.component ?? await chooseComponent(F("BLASTING.Lab.chooseRolled", { n: roll.total }));
    if (component) gained.push(component);
    again = r.rollAgain;
  }
  if (!gained.length) return;
  const comps = { ...actor.system.components };
  for (const k of gained) comps[k] += 1;
  await actor.update({ "system.components": comps });
  await announce(actor, L("BLASTING.Lab.rolledComponent"), `<p>+ ${gained.map(k => esc(L(`BLASTING.Component.${k}`))).join(", ")}</p>`);
}

export async function exchange(actor) {
  if (!guardTinker(actor)) return;
  const comps = actor.system.components;
  const from = COMPONENT_TYPES.filter(k => comps[k] >= 3);
  if (!from.length) return ui.notifications.warn("BLASTING.Lab.noExchange", { localize: true });
  const options = from.flatMap(f => COMPONENT_TYPES.filter(t => t !== f).map(t => radio(`${f}|${t}`,
    esc(F("BLASTING.Lab.exchangeRow", { from: L(`BLASTING.Component.${f}`), to: L(`BLASTING.Component.${t}`) })))));
  const choice = await choose(L("BLASTING.Lab.exchange"), L("BLASTING.Lab.exchangeHint"), options.join(""), L("BLASTING.Lab.exchange"));
  if (!choice) return;
  const [f, t] = choice.split("|");
  await actor.update({ "system.components": exchangeComponents(comps, f, t) });
}

/**
 * In the Lab (downtime beat, 1 style): reset once-per-lab mods, then offer the random component roll.
 * Installing, uninstalling and exchanging stay available on the Lab tab.
 */
export async function labBeat(actor) {
  // In the Lab is a downtime beat: under the phase lock it waits for downtime (the GM is never locked).
  if (!game.user.isGM && !phaseAllows("beats", {
    lockByPhase: game.settings.get(SYSTEM_ID, "lockByPhase"),
    phase: game.settings.get(SYSTEM_ID, "phase")
  })) return ui.notifications.warn("BLASTING.BeatUI.lockedByPhase", { localize: true });
  if (actor.system.style.value < 1) return ui.notifications.warn("BLASTING.Lab.noStyle", { localize: true });
  const ok = await Dialog().confirm({
    window: { title: L("BLASTING.Lab.beat") },
    content: `<p>${esc(L("BLASTING.Lab.beatConfirm"))}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  await actor.update({ "system.style.value": actor.system.style.value - 1, "system.beats.labThisDowntime": true });
  // Take the player straight to the Lab tab.
  if (actor.sheet?.rendered) actor.sheet.changeTab("lab", "primary");
  // Once-per-lab defences come back (Ablatine Plates, 3D-Printed Ablatine); single-use ones don't.
  const spent = actor.items.filter(i => i.system.spent && i.system.avoid?.oncePerLab).map(i => ({ _id: i.id, "system.spent": false }));
  if (spent.length) await actor.updateEmbeddedDocuments("Item", spent);
  await announce(actor, L("BLASTING.Lab.beat"), `<p>${esc(L("BLASTING.Lab.beatMessage"))}</p>`);
  await rollComponent(actor);
}

/* -------------------------------------------- */
/*  Gear                                        */
/* -------------------------------------------- */

export async function openGearPicker(actor) {
  const owned = actor.items.filter(i => i.type === "gear").map(i => i.system.key);
  const row = ([k, g]) => radio(k,
    `<strong>${esc(L(`BLASTING.GearItem.${k}.name`))}</strong> <span class="bf-cost">${esc(costLabel(g.cost))}</span><br>
    <small>${esc(L(`BLASTING.GearItem.${k}.summary`))}</small>`, { disabled: owned.includes(k) });
  const entries = Object.entries(GEAR);
  const rows = entries.filter(([, g]) => !g.special).map(row).join("")
    + `<details class="bf-pick-group"><summary>${esc(L("BLASTING.Lab.specialGear"))}</summary>${entries.filter(([, g]) => g.special).map(row).join("")}</details>`;
  const result = await Dialog().wait({
    window: { title: L("BLASTING.Lab.pickGear") },
    classes: ["blastingforges", "bf-trait-picker"],
    position: { width: 520 },
    content: `<p class="bf-hint">${esc(L("BLASTING.Lab.gearHint"))}</p><div class="bf-pick-list">${rows}</div>`,
    buttons: [
      { action: "build", label: L("BLASTING.Lab.build"), default: true, callback: (e, b) => ({ key: b.form.elements.choice?.value, pay: true }) },
      { action: "free", label: L("BLASTING.Lab.addFree"), callback: (e, b) => ({ key: b.form.elements.choice?.value, pay: false }) },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
  if (!result?.key || !GEAR[result.key]) return;
  const g = GEAR[result.key];
  if (result.pay) {
    if (!canAfford(actor.system.components, g.cost)) return ui.notifications.warn("BLASTING.Lab.why.cost", { localize: true });
    await actor.update({ "system.components": applyCost(actor.system.components, g.cost) });
  }
  await actor.createEmbeddedDocuments("Item", [{
    name: L(`BLASTING.GearItem.${result.key}.name`), type: "gear", img: GEAR_ICON,
    system: { key: result.key, summary: `<p>${esc(L(`BLASTING.GearItem.${result.key}.summary`))}</p>`, cost: g.cost }
  }]);
}

/* -------------------------------------------- */
/*  GM: award components (run rewards, opportunities, looting) */
/* -------------------------------------------- */

/**
 * GM dialog to hand out components: for each player character, set specific amounts
 * and/or roll on the lab table (an even draw among the four components; the d6 lab table and Diligent are only for In the Lab).
 */
export async function awardComponents() {
  if (!game.user.isGM) return;
  const pcs = game.actors.filter(a => a.type === "character" && a.hasPlayerOwner);
  if (!pcs.length) return ui.notifications.warn("BLASTING.Lab.award.noCharacters", { localize: true });
  const head = COMPONENT_TYPES.map(k => `<th data-tooltip="${esc(L(`BLASTING.Component.${k}`))}"><span class="bf-ico ico-${k}"></span></th>`).join("");
  const rows = pcs.map(a => `<tr>
    <td><label><input type="checkbox" name="pick-${a.id}" checked> ${esc(a.name)}</label></td>
    ${COMPONENT_TYPES.map(k => `<td><input type="number" name="n-${a.id}-${k}" value="0" min="0" step="1"></td>`).join("")}
    <td><input type="checkbox" name="roll-${a.id}" data-tooltip="${esc(L("BLASTING.Lab.award.rollTip"))}"></td>
  </tr>`).join("");
  const content = `<p class="bf-hint">${esc(L("BLASTING.Lab.award.hint"))}</p>
    <table class="bf-award-table"><thead><tr><th></th>${head}<th>${esc(L("BLASTING.Lab.award.roll"))}</th></tr></thead><tbody>${rows}</tbody></table>`;
  const plan = await Dialog().wait({
    window: { title: L("BLASTING.Lab.award.title") },
    classes: ["blastingforges", "bf-award"],
    position: { width: 520 },
    content,
    buttons: [
      {
        action: "ok", label: L("BLASTING.Lab.award.give"), default: true,
        callback: (event, button) => {
          const el = button.form.elements;
          return pcs.filter(a => el[`pick-${a.id}`]?.checked).map(a => ({
            actor: a,
            amounts: Object.fromEntries(COMPONENT_TYPES.map(k => [k, Math.max(0, Math.floor(Number(el[`n-${a.id}-${k}`]?.value) || 0))])),
            roll: !!el[`roll-${a.id}`]?.checked
          }));
        }
      },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
  if (!plan?.length) return;
  for (const { actor, amounts, roll } of plan) {
    // No reward table in the book: a random award is an even draw among the four components.
    if (roll) {
      const draw = await new Roll(`1d${COMPONENT_TYPES.length}`).evaluate();
      if (game.dice3d) await game.dice3d.showForRoll(draw, game.user, true);
      amounts[COMPONENT_TYPES[draw.total - 1]] += 1;
    }
    const given = COMPONENT_TYPES.filter(k => amounts[k] > 0);
    if (given.length) {
      const comps = { ...actor.system.components };
      for (const k of given) comps[k] += amounts[k];
      await actor.update({ "system.components": comps });
      await announce(actor, L("BLASTING.Lab.award.title"),
        `<p>+ ${given.map(k => `${amounts[k]} ${esc(L(`BLASTING.Component.${k}`))}`).join(", ")}</p>`);
    }
  }
}
