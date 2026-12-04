/**
 * Downtime UI: buying beats, rolling events and Portal Discovery, and the epilogue.
 * Rules live in rules/beats.mjs; this file only talks to Foundry.
 */
import { SYSTEM_ID } from "../rules/constants.mjs";
import * as B from "../rules/beats.mjs";
import { phaseAllows } from "../rules/gm.mjs";
import { applyEffects } from "../chat/effects.mjs";
import { openTraitPicker } from "./traits.mjs";
import { labBeat } from "./lab.mjs";
import { addDiscoveredPortal, borderPairOptions, worldName } from "./multiverse.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);
const Dialog = () => foundry.applications.api.DialogV2;

export const beatName = key => L(`BLASTING.Beat.${key}.name`);

/** Beats can be bought now? (phase lock; the GM is never locked) */
export function canBuyBeatsNow() {
  return game.user.isGM || phaseAllows("beats", {
    lockByPhase: game.settings.get(SYSTEM_ID, "lockByPhase"),
    phase: game.settings.get(SYSTEM_ID, "phase")
  });
}

export function beatState(actor) {
  const s = actor.system;
  return {
    personality: s.personality,
    style: s.style.value,
    trouble: s.trouble.value,
    bought: s.beats?.bought ?? [],
    arcsThisDowntime: s.beats?.arcsThisDowntime ?? []
  };
}

/** Effect chips shown next to a beat ("+1 trait", "−1 doom"...). */
export function effectChips(effects = {}) {
  const chips = [];
  for (const k of ["trait", "legacy", "doom", "slam", "fracture", "crewStyle", "clearTrouble"]) {
    const v = effects[k];
    if (!v) continue;
    const sign = k === "clearTrouble" ? "−" : (v > 0 ? "+" : "−");
    chips.push({ key: k, text: `${sign}${Math.abs(v)} ${L(`BLASTING.BeatUI.effect.${k}`)}` });
  }
  if (effects.roll) chips.push({ key: "roll", text: L(`BLASTING.BeatUI.roll.${effects.roll}`) });
  if (effects.lab) chips.push({ key: "lab", text: L("BLASTING.Lab.beat") });
  if (effects.teammate) chips.push({ key: "teammate", text: L("BLASTING.BeatUI.effect.teammate") });
  return chips;
}

function chipsText(effects) {
  return effectChips(effects).map(c => c.text).join(", ");
}

async function say(actor, title, body, icon = "fa-film", variant = "cream") {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="bf-beat-message bf-msg bf-msg-${variant}"><h3><i class="fa-solid ${icon}"></i> ${esc(title)}</h3>${body}</div>`
  });
}

async function askText(title, hint, placeholder = "") {
  return Dialog().prompt({
    window: { title },
    content: `<p class="bf-hint">${esc(hint)}</p><input type="text" name="text" placeholder="${esc(placeholder)}" autofocus>`,
    ok: { label: L("BLASTING.CrewUI.confirm"), callback: (event, button) => button.form.elements.text.value.trim() },
    rejectClose: false
  });
}

/* -------------------------------------------- */
/*  Buying a beat                               */
/* -------------------------------------------- */

export async function buyBeat(actor, key) {
  if (!actor?.isOwner) return;
  const beat = B.BEATS[key];
  if (!beat) return;
  if (!canBuyBeatsNow()) return ui.notifications.warn("BLASTING.BeatUI.lockedByPhase", { localize: true });
  const check = B.canBuyBeat(key, beatState(actor));
  if (!check.ok) {
    return ui.notifications.warn(check.reason === "style" ? F("BLASTING.BeatUI.needStyle", { n: check.cost }) : `BLASTING.BeatUI.reason.${check.reason}`,
      { localize: check.reason !== "style" });
  }
  // In the Lab has its own flow (and charges its own style).
  if (beat.effects.lab) return labBeat(actor);

  const s = actor.system;
  const cost = `${beat.cost} ${L(beat.currency === "style" ? "BLASTING.Style" : "BLASTING.Trouble")}`;
  const short = beat.currency === "trouble" && s.trouble.value < beat.cost
    ? `<p class="bf-warning">${esc(F("BLASTING.BeatUI.shortTrouble", { n: s.trouble.value }))}</p>` : "";
  const alts = (beat.or ?? []).map((alt, i) =>
    `<label class="bf-cleanup-option"><input type="radio" name="choice" value="${i}"${i === 0 ? " checked" : ""}> ${esc(chipsText(alt))}</label>`).join("");
  const content = `
    <p><strong>${esc(beatName(key))}</strong> · ${esc(cost)}</p>
    <p class="bf-hint">${esc(L(`BLASTING.Beat.${key}.summary`))}</p>
    ${chipsText(beat.effects) ? `<p>${esc(chipsText(beat.effects))}</p>` : ""}
    ${alts ? `<p class="bf-card-label">${esc(L("BLASTING.BeatUI.choose"))}</p>${alts}` : ""}
    ${short}`;
  const choice = await Dialog().wait({
    window: { title: L("BLASTING.BeatUI.buy"), icon: "fa-solid fa-film" },
    classes: ["blastingforges", "bf-dialog"],
    content,
    buttons: [
      { action: "ok", label: L("BLASTING.BeatUI.buy"), default: true, callback: (event, button) => Number(button.form.elements.choice?.value ?? 0) },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
  if (choice === null || choice === undefined || choice === "cancel") return;

  const { effects, diligent } = B.beatEffects(key, choice, { traitKeys: s.traitKeys, diligentUsed: s.beats.diligentUsed });
  const paid = B.payBeat(key, { style: s.style.value, trouble: s.trouble.value });
  const update = {
    "system.style.value": paid.style,
    "system.trouble.value": Math.max(0, paid.trouble - (effects.clearTrouble ?? 0))
  };
  if (B.isOneTime(key)) update["system.beats.bought"] = [...s.beats.bought, key];
  if (B.ARC_GROUPS.includes(beat.group)) update["system.beats.arcsThisDowntime"] = [...s.beats.arcsThisDowntime, beat.group];
  if (diligent) update["system.beats.diligentUsed"] = true;
  await actor.update(update);

  const lines = [];
  const name = beatName(key);
  const out = [];
  const crew = actor.crew;

  if (effects.doom) out.push(...(effects.doom > 0
    ? Array.from({ length: effects.doom }, () => ({ actorUuid: actor.uuid, resource: "doom", text: name, reason: "beat" }))
    : [{ actorUuid: actor.uuid, resource: "doom", delta: effects.doom, reason: "beat" }]));
  if (effects.legacy) out.push(...(effects.legacy > 0
    ? Array.from({ length: effects.legacy }, () => ({ actorUuid: actor.uuid, resource: "legacy", text: name, reason: "beat" }))
    : [{ actorUuid: actor.uuid, resource: "legacy", delta: effects.legacy, reason: "beat" }]));
  if (effects.fracture) {
    if (crew) {
      out.push(...(effects.fracture > 0
        ? Array.from({ length: effects.fracture }, () => ({ actorUuid: crew.uuid, resource: "fracture", delta: 1, text: name, reason: "beat" }))
        : [{ actorUuid: crew.uuid, resource: "fracture", delta: effects.fracture, reason: "beat" }]));
    } else lines.push(L("BLASTING.BeatUI.noCrewFracture"));
  }
  if (effects.crewStyle) {
    if (crew) out.push({ actorUuid: crew.uuid, resource: "crewStyle", delta: effects.crewStyle, reason: "beat" });
    else lines.push(L("BLASTING.BeatUI.noCrewStyle"));
  }
  for (let n = 0; n < (effects.slam ?? 0); n++) {
    const text = await askText(L("BLASTING.BeatUI.slamTitle"), F("BLASTING.BeatUI.slamHint", { beat: name }), L(`BLASTING.Beat.${key}.slamIdea`));
    out.push({ actorUuid: actor.uuid, resource: "slam", text: text || name, reason: "beat" });
  }
  if (out.length) await applyEffects(out);
  if (effects.clearTrouble) lines.push(F("BLASTING.BeatUI.clearedTrouble", { n: effects.clearTrouble }) + (diligent ? ` (${L("BLASTING.Trait.diligent.name")})` : ""));

  if (effects.teammate) {
    const mate = await pickTeammate(actor);
    if (mate) lines.push(F("BLASTING.BeatUI.teammatePicked", { name: mate.name }));
  }

  let extra = "";
  if (effects.roll === "opportunity") extra = await rollEvent("opportunity", crew);
  else if (effects.roll === "challenge") extra = await rollEvent("challenge", crew);
  else if (effects.roll === "portal") extra = await rollPortal();

  const chips = chipsText(effects);
  await say(actor, name, `
    <p class="bf-beat-cost">${esc(cost)}${chips ? ` · ${esc(chips)}` : ""}</p>
    <p class="bf-hint">${esc(L(`BLASTING.Beat.${key}.summary`))}</p>
    ${lines.length ? `<ul>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
    ${extra}`, undefined, effects.roll ? "black" : "cream");

  for (let n = 0; n < (effects.trait ?? 0); n++) await openTraitPicker(actor);
}

async function pickTeammate(actor) {
  const crew = actor.crew;
  const mates = (crew?.system.members ?? game.actors.filter(a => a.type === "character" && a.hasPlayerOwner))
    .filter(a => a.id !== actor.id);
  if (!mates.length) return null;
  const options = mates.map((m, i) => `<label class="bf-cleanup-option"><input type="radio" name="mate" value="${m.id}"${i === 0 ? " checked" : ""}> ${esc(m.name)}</label>`).join("");
  const id = await Dialog().prompt({
    window: { title: L("BLASTING.BeatUI.effect.teammate") },
    content: options,
    ok: { label: L("BLASTING.CrewUI.confirm"), callback: (event, button) => button.form.querySelector("input[name=mate]:checked")?.value },
    rejectClose: false
  });
  return mates.find(m => m.id === id) ?? null;
}

/** The GM (or the GM's world) can undo a one-time beat so it can be bought again. */
export async function forgetBeat(actor, key) {
  if (!game.user.isGM) return;
  await actor.update({ "system.beats.bought": actor.system.beats.bought.filter(k => k !== key) });
}

/** Start of downtime: arcs can advance again, Diligent's bonus comes back, the lab closes until In the Lab. */
export async function resetDowntime(actor) {
  await actor.update({ "system.beats.arcsThisDowntime": [], "system.beats.diligentUsed": false, "system.beats.labThisDowntime": false });
}

/* -------------------------------------------- */
/*  Events and Portal Discovery                 */
/* -------------------------------------------- */

async function roll(formula) {
  const r = await new Roll(formula).evaluate();
  if (game.dice3d) await game.dice3d.showForRoll(r, game.user, true);
  return r;
}

/** Roll an opportunity or a challenge for the crew; returns HTML for the chat. */
export async function rollEvent(kind, crew) {
  const ctx = { factions: crew?.system.factions ?? [], tier: crew?.system.fame.tier ?? 0 };
  const bonus = kind === "opportunity" ? B.opportunityBonus(ctx) : B.challengeBonus(ctx);
  const r = await roll("1d6");
  const total = r.total + bonus;
  const table = kind === "opportunity" ? B.OPPORTUNITIES : B.CHALLENGES;
  const row = B.eventRow(table, total);
  const prefix = kind === "opportunity" ? "BLASTING.Opportunity" : "BLASTING.Challenge";
  const options = row.map(k => `<li><strong>${esc(L(`${prefix}.${k}.name`))}</strong>: ${esc(L(`${prefix}.${k}.summary`))}</li>`).join(`<li class="bf-or">${esc(L("BLASTING.BeatUI.or"))}</li>`);
  return `<div class="bf-event">
    <p class="bf-card-label">${esc(L(`BLASTING.BeatUI.roll.${kind}`))}: ${r.total}${bonus ? ` + ${bonus}` : ""} = ${total}</p>
    <ul>${options}</ul>
    <p class="bf-hint">${esc(L("BLASTING.BeatUI.pickOne"))}</p>
  </div>`;
}

export async function rollPortal() {
  // Pick world A and a world B that borders it; the discovered portal goes straight onto the map.
  const pair = await Dialog().prompt({
    window: { title: L("BLASTING.BeatUI.roll.portal") },
    content: `<p class="bf-hint">${esc(L("BLASTING.Portal.pick"))}</p>
      <select name="pair"><option value="">${esc(L("BLASTING.Portal.later"))}</option>${borderPairOptions()}</select>`,
    ok: { label: L("BLASTING.CrewUI.confirm"), callback: (event, button) => button.form.elements.pair.value },
    rejectClose: false
  });
  const [worldA, worldB] = (pair || "").split("|");
  const a = await roll("1d6");
  const kind = B.PORTAL_KINDS[a.total];
  let catchKey = "";
  let detail = `${a.total}`;
  if (kind.but) {
    const b = await roll("1d6");
    catchKey = B.PORTAL_CATCHES[b.total];
    detail += ` · ${b.total}`;
  }
  const named = k => L(`BLASTING.Portal.kind.${k}`).replace(/\bA\b/, worldA ? worldName(worldA) : "A").replace(/\bB\b/, worldB ? worldName(worldB) : "B");
  let text = named(kind.key);
  if (catchKey) text += ` ${L("BLASTING.Portal.but")} ${L(`BLASTING.Portal.catch.${catchKey}`)}`;
  let placed = "";
  if (worldA && worldB) {
    const portal = await addDiscoveredPortal(worldA, worldB, kind.key, catchKey);
    if (portal) placed = `<p><i class="fa-solid fa-map"></i> ${esc(F("BLASTING.Portal.added", { from: worldName(portal.from), to: worldName(portal.to) }))}</p>`;
  }
  return `<div class="bf-event">
    <p class="bf-card-label">${esc(L("BLASTING.BeatUI.roll.portal"))}: ${detail}</p>
    <p><strong>${esc(text)}</strong></p>
    ${worldA ? "" : `<p class="bf-hint">${esc(L("BLASTING.Portal.hint"))}</p>`}
    ${placed}
  </div>`;
}

/** A GM roll for an opportunity or challenge outside a beat (e.g. fame tier benefits). */
export async function rollCrewEvent(kind, crew) {
  const html = await rollEvent(kind, crew);
  return ChatMessage.create({
    speaker: crew ? ChatMessage.getSpeaker({ actor: crew }) : undefined,
    content: `<div class="bf-beat-message bf-msg bf-msg-black"><h3><i class="fa-solid fa-dice"></i> ${esc(L(`BLASTING.BeatUI.roll.${kind}`))}</h3>${html}</div>`
  });
}

/* -------------------------------------------- */
/*  Epilogue                                    */
/* -------------------------------------------- */

/** Roll one character's epilogue: 1d6 per 2 doom (low point), 1d6 per 2 legacy (high point). */
export async function rollEpilogue(actor) {
  if (!actor?.isOwner) return;
  const { low, high } = B.epilogueDice({ doom: actor.system.doom, legacy: actor.system.legacy });
  const lowRoll = low ? await roll(`${low}d6`) : null;
  const highRoll = high ? await roll(`${high}d6`) : null;
  const dice = r => r ? r.dice[0].results.map(x => x.result) : [];
  const res = B.epilogueResult(dice(lowRoll), dice(highRoll));
  const part = (which, band, top, rolled) => `
    <div class="bf-epilogue-${which}">
      <p class="bf-card-label">${esc(L(`BLASTING.Epilogue.${which}`))}${rolled.length ? `: ${rolled.join(", ")}` : ""}</p>
      <p>${band ? esc(L(`BLASTING.Epilogue.band.${which}.${band}`)) : esc(L("BLASTING.Epilogue.noLow"))}</p>
    </div>`;
  await say(actor, F("BLASTING.Epilogue.title", { name: actor.name }), `
    <p class="bf-hint">${esc(F("BLASTING.Epilogue.dice", { doom: actor.system.doom, legacy: actor.system.legacy, low, high }))}</p>
    ${part("low", res.low, res.lowTop, dice(lowRoll))}
    ${part("high", res.high, res.highTop, dice(highRoll))}
    <p class="bf-hint">${esc(L("BLASTING.Epilogue.montage"))}</p>`, "fa-hourglass-end", "purple");
}

/** The crew's epilogue questions, each with the member who has final say. */
export async function crewEpilogue(crew) {
  const members = crew?.system.members ?? [];
  const items = B.CREW_EPILOGUE.map(q => {
    const who = members.filter(m => m.system.personality === q.say).map(m => m.name);
    const say = who.length ? who.join(", ") : L(`BLASTING.Personality.${q.say}.name`);
    return `<li><strong>${esc(L(`BLASTING.Epilogue.crew.${q.key}`))}</strong><br><small>${esc(F("BLASTING.Epilogue.finalSay", { who: say }))}</small></li>`;
  }).join("");
  return ChatMessage.create({
    speaker: crew ? ChatMessage.getSpeaker({ actor: crew }) : undefined,
    content: `<div class="bf-beat-message bf-msg bf-msg-mustard"><h3><i class="fa-solid fa-users"></i> ${esc(L("BLASTING.Epilogue.crewTitle"))}</h3><ol>${items}</ol></div>`
  });
}

/** GM: start the season's epilogue for every player character and crew. */
export async function seasonEpilogue() {
  if (!game.user.isGM) return;
  const ok = await Dialog().confirm({
    window: { title: L("BLASTING.Epilogue.season") },
    content: `<p>${esc(L("BLASTING.Epilogue.seasonConfirm"))}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  const chars = game.actors.filter(a => a.type === "character" && a.hasPlayerOwner);
  for (const actor of chars) await rollEpilogue(actor);
  for (const crew of game.actors.filter(a => a.type === "crew")) await crewEpilogue(crew);
}
