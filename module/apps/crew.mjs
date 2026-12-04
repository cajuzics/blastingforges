/**
 * Crew UI: fame, perks, brands, fractures, end-of-run style and style contributions.
 * Rules live in rules/crew.mjs; this file only talks to Foundry.
 */
import { BRANDS, SYSTEM_ID } from "../rules/constants.mjs";
import { phaseAllows } from "../rules/gm.mjs";
import {
  FAME_TIERS, PERKS, canRaiseFame, canBuyPerk, canAddBrand, brandSlots, addFracture, endOfRunStyle, shiftFaction, BRAND_STYLE
} from "../rules/crew.mjs";
import { applyEffects } from "../chat/effects.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);
const Dialog = () => foundry.applications.api.DialogV2;
const PERK_ICON = "icons/svg/aura.svg";

function guard(crew) {
  if (crew?.isOwner) return true;
  ui.notifications.warn("BLASTING.Warn.NoCrewPermission", { localize: true });
  return false;
}

/** Fame and perks are bought at clean-up or downtime when the phase lock is on (the GM is never locked). */
function guardBuy(crew) {
  if (!guard(crew)) return false;
  if (game.user.isGM || phaseAllows("crewBuy", {
    lockByPhase: game.settings.get(SYSTEM_ID, "lockByPhase"),
    phase: game.settings.get(SYSTEM_ID, "phase")
  })) return true;
  ui.notifications.warn("BLASTING.CrewUI.lockedByPhase", { localize: true });
  return false;
}

function ownedPerks(crew) {
  return crew.items.filter(i => i.type === "perk").map(i => i.system.key);
}

async function announce(crew, title, body) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: crew }),
    content: `<div class="bf-crew-message bf-msg bf-msg-mustard">${crew ? `<span class="bf-msg-who">${esc(crew.name)}</span>` : ""}<h3><i class="fa-solid fa-people-group"></i> ${esc(title)}</h3>${body}</div>`
  });
}

function radio(name, value, html, { disabled = false, checked = false, type = "radio" } = {}) {
  return `<label class="bf-pick-row ${disabled ? "disabled" : ""}">
    <input type="${type}" name="${name}" value="${esc(value)}" ${disabled ? "disabled" : ""} ${checked ? "checked" : ""}>
    <span>${html}</span></label>`;
}

async function form(title, content, okLabel, read) {
  return Dialog().wait({
    window: { title },
    classes: ["blastingforges", "bf-trait-picker"],
    position: { width: 500 },
    content,
    buttons: [
      { action: "ok", label: okLabel, default: true, callback: (event, button) => read(button.form) },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
}

/** Ask whether a "+1 hype" goes to boost or kick, then raise that maximum. */
async function addHypeSlot(crew, source) {
  const pick = await form(F("BLASTING.CrewUI.hypeTitle", { source }),
    `<p class="bf-hint">${esc(L("BLASTING.CrewUI.hypeHint"))}</p>
     ${radio("kind", "boost", esc(L("BLASTING.Boost")), { checked: true })}${radio("kind", "kick", esc(L("BLASTING.Kick")))}`,
    L("BLASTING.CrewUI.confirm"), f => f.elements.kind.value);
  const kind = pick ?? "boost";
  const b = crew.system.bonusHype;
  await crew.update({ [`system.bonusHype.${kind}`]: b[kind] + 1 });
}

/** +1 with N factions of the players' choice. */
async function plusFactions(crew, n, source) {
  const factions = crew.system.factions;
  if (!factions.length) return ui.notifications.info("BLASTING.CrewUI.noFactions", { localize: true });
  const rows = factions.map((f, i) => radio("faction", String(i), `${esc(f.name || "?")} (${f.value > 0 ? "+" : ""}${f.value})`, { type: "checkbox" })).join("");
  const picked = await form(F("BLASTING.CrewUI.factionsTitle", { source, n }),
    `<p class="bf-hint">${esc(F("BLASTING.CrewUI.factionsHint", { n }))}</p>${rows}`,
    L("BLASTING.CrewUI.confirm"),
    f => [...f.querySelectorAll("input[name=faction]:checked")].map(el => Number(el.value)));
  if (!picked?.length) return;
  const list = foundry.utils.deepClone(factions);
  for (const i of picked.slice(0, n)) list[i].value = shiftFaction(list[i].value, 1);
  await crew.update({ "system.factions": list });
}

/** Benefits that need input or a reminder when a tier is reached. */
async function applyTierBenefits(crew, tier) {
  const t = FAME_TIERS[tier];
  const lines = t.benefits.map(b => `<li>${esc(L(`BLASTING.CrewUI.benefit.${b}`))}</li>`).join("");
  await announce(crew, F("BLASTING.CrewUI.reachedTier", { tier: L(`BLASTING.FameTier.${tier}`) }), `<ul>${lines}</ul>`);
  if (t.benefits.includes("hype")) await addHypeSlot(crew, L(`BLASTING.FameTier.${tier}`));
}

export async function raiseFame(crew) {
  if (!guardBuy(crew)) return;
  const s = crew.system;
  const check = canRaiseFame(s.fame.tier, s.style.value);
  if (!check.ok) {
    return ui.notifications.warn(check.reason === "max" ? "BLASTING.CrewUI.maxFame" : F("BLASTING.CrewUI.needStyle", { n: check.cost }),
      { localize: check.reason === "max" });
  }
  const next = s.fame.tier + 1;
  const ok = await Dialog().confirm({
    window: { title: L("BLASTING.CrewUI.raiseFame") },
    content: `<p>${esc(F("BLASTING.CrewUI.raiseConfirm", { tier: L(`BLASTING.FameTier.${next}`), n: check.cost }))}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  await crew.update({ "system.fame.tier": next, "system.style.value": s.style.value - check.cost });
  await applyTierBenefits(crew, next);
}

export async function buyPerk(crew) {
  if (!guardBuy(crew)) return;
  const s = crew.system;
  const owned = ownedPerks(crew);
  const rows = FAME_TIERS.map(t => {
    const keys = Object.keys(PERKS).filter(k => PERKS[k].tier === t.tier);
    if (!keys.length) return "";
    const items = keys.map(k => {
      const c = canBuyPerk(k, { tier: s.fame.tier, crewStyle: s.style.value, owned });
      const price = c.free ? L("BLASTING.CrewUI.freeStarting") : F("BLASTING.CrewUI.styleCost", { n: PERKS[k].cost });
      const why = c.ok ? "" : ` <small class="bf-why">${esc(L(`BLASTING.CrewUI.why.${c.reason}`))}</small>`;
      return radio("perk", k, `<strong>${esc(L(`BLASTING.Perk.${k}.name`))}</strong> <span class="bf-cost">${esc(price)}</span>${why}<br>
        <small>${esc(L(`BLASTING.Perk.${k}.summary`))}</small>`, { disabled: !c.ok });
    }).join("");
    return `<details class="bf-pick-group" ${t.tier <= s.fame.tier ? "open" : ""}><summary>${t.tier} · ${esc(L(`BLASTING.FameTier.${t.tier}`))}</summary>${items}</details>`;
  }).join("");
  const key = await form(L("BLASTING.CrewUI.buyPerk"),
    `<p class="bf-hint">${esc(F("BLASTING.CrewUI.perkHint", { n: s.style.value }))}</p><div class="bf-pick-list">${rows}</div>`,
    L("BLASTING.CrewUI.buy"), f => f.elements.perk?.value || null);
  if (!key) return;
  const c = canBuyPerk(key, { tier: crew.system.fame.tier, crewStyle: crew.system.style.value, owned: ownedPerks(crew) });
  if (!c.ok) return ui.notifications.warn(`BLASTING.CrewUI.why.${c.reason}`, { localize: true });
  const p = PERKS[key];
  const name = L(`BLASTING.Perk.${key}.name`);
  await crew.update({ "system.style.value": crew.system.style.value - c.cost });
  await crew.createEmbeddedDocuments("Item", [{
    name, type: "perk", img: PERK_ICON,
    system: { key, tier: p.tier, cost: c.cost, summary: `<p>${esc(L(`BLASTING.Perk.${key}.summary`))}</p>` }
  }]);
  if (p.hype) await addHypeSlot(crew, name);
  if (p.factions) await plusFactions(crew, p.factions, name);
  if (p.legacyEach) {
    await applyEffects(crew.system.members.map(m => ({ actorUuid: m.uuid, resource: "legacy", text: name, reason: "perk" })));
  }
  await announce(crew, F("BLASTING.CrewUI.boughtPerk", { perk: name }), `<p>${esc(L(`BLASTING.Perk.${key}.summary`))}</p>`);
}

export async function addBrand(crew) {
  if (!guard(crew)) return;
  const s = crew.system;
  const rows = BRANDS.map(b => {
    const c = canAddBrand(s.brands, b, s.fame.tier);
    return radio("brand", b, `<strong>${esc(L(`BLASTING.Brand.${b}.name`))}</strong><br><small>${esc(L(`BLASTING.Brand.${b}.bonus`))}</small>`, { disabled: !c.ok });
  }).join("");
  const brand = await form(L("BLASTING.CrewUI.addBrand"),
    `<p class="bf-hint">${esc(F("BLASTING.CrewUI.brandHint", { n: brandSlots(s.fame.tier) }))}</p><div class="bf-pick-list">${rows}</div>`,
    L("BLASTING.CrewUI.confirm"), f => f.elements.brand?.value || null);
  if (!brand) return;
  const c = canAddBrand(crew.system.brands, brand, crew.system.fame.tier);
  if (!c.ok) return ui.notifications.warn(`BLASTING.CrewUI.brandWhy.${c.reason}`, { localize: true });
  await crew.update({ "system.brands": [...crew.system.brands, brand] });
}

/** Take a character out of the crew: their sheet goes back to having no crew. */
export async function removeMember(crew, memberUuid) {
  if (!guard(crew)) return;
  const member = memberUuid ? await fromUuid(memberUuid) : null;
  if (!member) return;
  if (!member.isOwner) return ui.notifications.warn("BLASTING.CrewUI.removeMemberNoPermission", { localize: true });
  const ok = await Dialog().confirm({
    window: { title: L("BLASTING.CrewUI.removeMember") },
    content: `<p>${esc(F("BLASTING.CrewUI.removeMemberConfirm", { name: member.name, crew: crew.name }))}</p>`,
    rejectClose: false
  });
  if (ok) await member.update({ "system.crew": null });
}

export async function removeBrand(crew, brand) {
  if (!guard(crew)) return;
  await crew.update({ "system.brands": crew.system.brands.filter(b => b !== brand) });
}

/** Take a fracture. If every box is full, the crew breaks up and every member marks 1 doom. */
export async function takeFracture(crew) {
  if (!guard(crew)) return;
  const text = await form(L("BLASTING.CrewUI.takeFracture"),
    `<p class="bf-hint">${esc(L("BLASTING.CrewUI.fractureHint"))}</p><input type="text" name="text" autofocus>`,
    L("BLASTING.CrewUI.confirm"), f => f.elements.text.value.trim());
  if (text === null || text === undefined) return;
  const r = addFracture(crew.system.fractures, text, crew.system.fractureSlots);
  if (!r.breakUp) return crew.update({ "system.fractures": r.fractures });
  const ok = await Dialog().confirm({
    window: { title: L("BLASTING.CrewUI.breakUpTitle") },
    content: `<p>${esc(L("BLASTING.CrewUI.breakUpConfirm"))}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  const doom = text || L("BLASTING.CrewUI.breakUpDoom");
  await applyEffects(crew.system.members.map(m => ({ actorUuid: m.uuid, resource: "doom", text: doom, reason: "fracture" })));
  await announce(crew, L("BLASTING.CrewUI.breakUpTitle"), `<p>${esc(L("BLASTING.CrewUI.breakUpMessage"))}</p>`);
}

/** After a run: +3 crew style per brand that applied, plus perks like Tastemaker Fans. */
export async function endOfRun(crew) {
  if (!guard(crew)) return;
  const s = crew.system;
  const perks = ownedPerks(crew);
  const rows = s.brands.map(b => radio("brand", b,
    `<strong>${esc(L(`BLASTING.Brand.${b}.name`))}</strong> (+${BRAND_STYLE})<br><small>${esc(L(`BLASTING.Brand.${b}.bonus`))}</small>`, { type: "checkbox" })).join("");
  const extra = perks.filter(k => PERKS[k].stylePerRun).map(k => `<li>${esc(L(`BLASTING.Perk.${k}.name`))}: +${PERKS[k].stylePerRun}</li>`).join("");
  const picked = await form(L("BLASTING.CrewUI.endOfRun"),
    `<p class="bf-hint">${esc(L("BLASTING.CrewUI.endOfRunHint"))}</p>${rows || `<p class="bf-empty">${esc(L("BLASTING.CrewUI.noBrands"))}</p>`}${extra ? `<ul>${extra}</ul>` : ""}`,
    L("BLASTING.CrewUI.confirm"), f => [...f.querySelectorAll("input[name=brand]:checked")].map(el => el.value));
  if (!picked) return;
  const gain = endOfRunStyle(picked, perks);
  if (!gain) return;
  await crew.update({ "system.style.value": s.style.value + gain });
  await announce(crew, L("BLASTING.CrewUI.endOfRun"), `<p>${esc(F("BLASTING.CrewUI.gainedStyle", { n: gain }))}</p>`);
}

/** A member gives some of their own style to the crew (to buy fame and perks). */
export async function contributeStyle(character) {
  const crew = character.crew;
  if (!crew || !character.isOwner) return;
  const max = character.system.style.value;
  if (max < 1) return ui.notifications.warn("BLASTING.CrewUI.noStyle", { localize: true });
  const n = await form(L("BLASTING.CrewUI.contribute"),
    `<p class="bf-hint">${esc(F("BLASTING.CrewUI.contributeHint", { crew: crew.name, max }))}</p>
     <input type="number" name="n" min="1" max="${max}" value="1">`,
    L("BLASTING.CrewUI.confirm"), f => Number(f.elements.n.value));
  if (!n || n < 1) return;
  const amount = Math.min(n, max);
  await character.update({ "system.style.value": max - amount });
  await applyEffects([{ actorUuid: crew.uuid, resource: "crewStyle", delta: amount, reason: "contribution" }]);
  await announce(crew, L("BLASTING.CrewUI.contribute"), `<p>${esc(F("BLASTING.CrewUI.contributed", { name: character.name, n: amount }))}</p>`);
}
