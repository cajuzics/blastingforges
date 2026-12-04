/**
 * Phase changes and the GM's between-phase steps: Refresh (start of a run) and Clean-up (end of a run).
 */
import { SYSTEM_ID, PERSONALITIES } from "../rules/constants.mjs";
import * as GM from "../rules/gm.mjs";
import { resetTraitUses } from "./traits.mjs";
import { endOfRun } from "./crew.mjs";
import { requestDisasterRolls } from "../chat/disaster-card.mjs";
import { adjustBite } from "../chat/effects.mjs";
import { saveTracks, saveChase } from "./tracks.mjs";
import { resetDowntime } from "./beats.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const Dialog = () => foundry.applications.api.DialogV2;

export function currentPhase() {
  return game.settings.get(SYSTEM_ID, "phase");
}

/** Characters played by someone (falls back to every character in a world without players). */
export function playerCharacters() {
  const all = game.actors.filter(a => a.type === "character");
  const played = all.filter(a => a.hasPlayerOwner);
  return played.length ? played : all;
}

export function crews() {
  return game.actors.filter(a => a.type === "crew");
}

async function say(title, lines = [], icon = "fa-flag") {
  const body = lines.filter(Boolean).map(l => `<li>${l}</li>`).join("");
  return ChatMessage.create({
    content: `<div class="bf-gm-message bf-msg bf-msg-pink"><h3><i class="fa-solid ${icon}"></i> ${esc(title)}</h3>${body ? `<ul>${body}</ul>` : ""}</div>`
  });
}

/**
 * Move to a phase. Entering a run offers the Refresh, entering the disaster phase offers
 * the disaster rolls, entering clean-up opens the Clean-up.
 */
export async function setPhase(phase) {
  if (!game.user.isGM) return;
  const from = currentPhase();
  // Clicking Downtime again starts a new downtime (arcs, Diligent and the lab open up again).
  if (phase === from) {
    if (phase !== "downtime") return;
    const again = await Dialog().confirm({
      window: { title: L("BLASTING.Phase.downtime") },
      content: `<p>${esc(L("BLASTING.Phase.newDowntime"))}</p>`,
      rejectClose: false
    });
    if (!again) return;
    await newDowntime();
    return say(L("BLASTING.Phase.newDowntimeDone"), [], "fa-clock-rotate-left");
  }
  const ask = async key => Dialog().confirm({
    window: { title: L(`BLASTING.Phase.${phase}`) },
    content: `<p>${esc(L(key))}</p>`,
    yes: { label: L("Yes") }, no: { label: L("BLASTING.Phase.justChange") },
    rejectClose: false
  });
  await game.settings.set(SYSTEM_ID, "phase", phase);
  await say(F("BLASTING.Phase.changed", { phase: L(`BLASTING.Phase.${phase}`) }), [esc(L(`BLASTING.Phase.hint.${phase}`))], "fa-clock-rotate-left");
  if (phase === "run" && await ask("BLASTING.Phase.askRefresh")) await refresh();
  else if (phase === "disaster" && await ask("BLASTING.Phase.askDisaster")) await requestDisasterRolls();
  else if (phase === "cleanup") await cleanup();
  // A new downtime: every arc can advance once more and Diligent's bonus comes back.
  if (phase === "downtime") await newDowntime();
}

/** Every character (owned by a player or not) starts the downtime fresh. */
async function newDowntime() {
  for (const actor of game.actors.filter(a => a.type === "character")) await resetDowntime(actor);
}

export async function toggleLock() {
  if (!game.user.isGM) return;
  await game.settings.set(SYSTEM_ID, "lockByPhase", !game.settings.get(SYSTEM_ID, "lockByPhase"));
}

/** Refresh: attitude, turbo, hype and per-run trait uses come back; the GM gains 1 bite per player. */
export async function refresh() {
  if (!game.user.isGM) return;
  const chars = playerCharacters();
  for (const actor of chars) {
    await actor.update(GM.refreshCharacterUpdate(actor.system));
    await resetTraitUses(actor);
  }
  for (const crew of crews()) await crew.update(GM.refreshCrewUpdate(crew.system));
  const lines = [esc(F("BLASTING.Refresh.pools", { n: chars.length })), esc(L("BLASTING.Refresh.hype")), esc(L("BLASTING.Refresh.traits"))];
  if (game.settings.get(SYSTEM_ID, "useBite")) {
    const bite = GM.refreshBite(game.users.filter(u => !u.isGM && u.character).length || chars.length);
    await adjustBite(bite);
    lines.push(esc(F("BLASTING.Refresh.bite", { n: bite })));
  }
  await say(L("BLASTING.Refresh.title"), lines, "fa-battery-full");
}

/**
 * Clean-up: personality style bonuses, slams clear (super slams lose the intensifier),
 * crew brand bonuses, and a reminder to shift factions.
 */
export async function cleanup() {
  if (!game.user.isGM) return;
  const chars = playerCharacters();
  const rows = chars.map(a => {
    const p = a.system.personality;
    const bonus = p && PERSONALITIES[p] ? L(`BLASTING.Personality.${p}.styleBonus`) : L("BLASTING.Cleanup.noPersonality");
    const slams = a.system.slams.length;
    return `<label class="bf-cleanup-row">
      <input type="checkbox" name="bonus" value="${a.id}"${p ? "" : " disabled"}>
      <span><strong>${esc(a.name)}</strong> <small>(+${GM.PERSONALITY_STYLE_BONUS} ${esc(L("BLASTING.Style"))})</small><br><small>${esc(bonus)}</small></span>
      <small class="bf-cleanup-slams">${esc(F("BLASTING.Cleanup.slams", { n: slams }))}</small>
    </label>`;
  }).join("");
  const content = `<p class="bf-hint">${esc(L("BLASTING.Cleanup.hint"))}</p>
    <div class="bf-cleanup-list">${rows || `<p class="bf-empty">${esc(L("BLASTING.Cleanup.noCharacters"))}</p>`}</div>
    <label class="bf-cleanup-option"><input type="checkbox" name="brands" checked> ${esc(L("BLASTING.Cleanup.brands"))}</label>
    <label class="bf-cleanup-option"><input type="checkbox" name="tracks" checked> ${esc(L("BLASTING.Cleanup.tracks"))}</label>`;
  const picked = await Dialog().wait({
    window: { title: L("BLASTING.Cleanup.title"), icon: "fa-solid fa-broom" },
    classes: ["blastingforges", "bf-dialog"],
    content,
    buttons: [
      {
        action: "ok", label: L("BLASTING.Cleanup.run"), default: true,
        callback: (event, button) => {
          const f = button.form;
          return {
            bonus: [...f.querySelectorAll("input[name=bonus]:checked")].map(el => el.value),
            brands: f.elements.brands.checked,
            tracks: f.elements.tracks.checked
          };
        }
      },
      { action: "cancel", label: L("Cancel") }
    ],
    rejectClose: false
  });
  if (!picked || picked === "cancel") return;

  const lines = [];
  for (const actor of chars) {
    const personalityBonus = picked.bonus.includes(actor.id);
    const before = actor.system.slams.length;
    await actor.update(GM.cleanupCharacterUpdate(actor.system, { personalityBonus }));
    const left = actor.system.slams.length;
    const bits = [];
    if (before) bits.push(F("BLASTING.Cleanup.cleared", { n: before - left }));
    if (left) bits.push(F("BLASTING.Cleanup.superLeft", { n: left }));
    if (personalityBonus) bits.push(F("BLASTING.Cleanup.bonusGained", { n: GM.PERSONALITY_STYLE_BONUS }));
    if (bits.length) lines.push(`<strong>${esc(actor.name)}</strong>: ${esc(bits.join(", "))}`);
  }
  if (picked.tracks) {
    await saveTracks([]);
    await saveChase(null);
  }
  lines.push(esc(L("BLASTING.Cleanup.factions")));
  await say(L("BLASTING.Cleanup.title"), lines, "fa-broom");
  if (picked.brands) for (const crew of crews()) await endOfRun(crew);
}
