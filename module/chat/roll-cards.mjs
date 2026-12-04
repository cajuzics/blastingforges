/**
 * Small roll cards that live in the chat: Portal Discovery and the character epilogue.
 * The card is posted first; its owner (or the GM) rolls from the card, and the result
 * is written into the same card.
 */
import { registerCardType, createCard, mutate } from "./cards.mjs";
import * as B from "../rules/beats.mjs";
import { rollPortal } from "../apps/beats.mjs";
import { borderPairOptions, worldName } from "../apps/multiverse.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

function header(state, title) {
  const actor = state.actorUuid ? fromUuidSync(state.actorUuid) : null;
  return `${actor ? `<span class="bf-msg-who">${esc(actor.name)}</span>` : ""}<h3>${esc(title)}</h3>`;
}

function canRoll(state) {
  if (game.user.isGM) return true;
  const actor = state.actorUuid ? fromUuidSync(state.actorUuid) : null;
  return !!actor?.isOwner;
}

/* -------------------------------------------- */
/*  Portal Discovery                            */
/* -------------------------------------------- */

function renderPortal(state) {
  let body;
  if (state.result) {
    const r = state.result;
    const pair = state.pair ? state.pair.split("|").map(worldName).join(" ↔ ") : "";
    body = `${pair ? `<p class="bf-card-label">${esc(pair)}</p>` : ""}
      <div class="bf-event"><p class="bf-card-label">${esc(L("BLASTING.BeatUI.roll.portal"))}: ${esc(r.detail)}</p>
      <p><strong>${esc(r.text)}</strong></p>
      ${r.placed ? `<p>${esc(r.placed)}</p>` : (r.hasWorlds ? "" : `<p class="bf-hint">${esc(L("BLASTING.Portal.hint"))}</p>`)}</div>`;
  } else {
    body = `<p class="bf-hint">${esc(L("BLASTING.Portal.pick"))}</p>
      <select name="pair" data-roll-only><option value="">${esc(L("BLASTING.Portal.later"))}</option>${borderPairOptions()}</select>
      <button type="button" class="bf-roll-button" data-roll-only data-roll-action="portal">${esc(L("BLASTING.Card.roll"))}</button>`;
  }
  return `<div class="bf-msg bf-msg-black bf-roll-msg">${header(state, L("BLASTING.BeatUI.roll.portal"))}${body}</div>`;
}

export async function createPortalCard(actor) {
  return createCard("portal", { actorUuid: actor?.uuid ?? null, pair: "", result: null },
    { speaker: actor ? ChatMessage.getSpeaker({ actor }) : undefined });
}

/* -------------------------------------------- */
/*  Epilogue                                    */
/* -------------------------------------------- */

function epiloguePart(which, part) {
  const band = which === "low" ? part.band : (part.band ?? "low");
  const text = band ? L(`BLASTING.Epilogue.band.${which}.${band}`) : L("BLASTING.Epilogue.noLow");
  return `<div class="bf-event bf-epilogue-${which}">
    <p class="bf-card-label">${esc(L(`BLASTING.Epilogue.${which}`))}${part.dice.length ? `: ${part.dice.join(", ")}` : ""}</p>
    <p>${esc(text)}</p></div>`;
}

function renderEpilogue(state) {
  const parts = [];
  parts.push(`<p class="bf-hint">${esc(F("BLASTING.Epilogue.dice", { doom: state.doom, legacy: state.legacy, low: state.lowDice, high: state.highDice }))}</p>`);
  if (state.low) parts.push(epiloguePart("low", state.low));
  if (state.high) parts.push(epiloguePart("high", state.high));
  if (!state.low) parts.push(`<button type="button" class="bf-roll-button" data-roll-only data-roll-action="low">${esc(L("BLASTING.Epilogue.rollLow"))}</button>`);
  else if (!state.high) parts.push(`<button type="button" class="bf-roll-button" data-roll-only data-roll-action="high">${esc(L("BLASTING.Epilogue.rollHigh"))}</button>`);
  else parts.push(`<p class="bf-hint">${esc(L("BLASTING.Epilogue.montage"))}</p>`);
  const actor = fromUuidSync(state.actorUuid);
  return `<div class="bf-msg bf-msg-purple bf-roll-msg">${header({ actorUuid: null }, F("BLASTING.Epilogue.title", { name: actor?.name ?? "?" }))}${parts.join("")}</div>`;
}

export async function createEpilogueCard(actor) {
  const { low, high } = B.epilogueDice({ doom: actor.system.doom, legacy: actor.system.legacy });
  // No low-point dice: there is no low point, so the card starts at the high point.
  const state = {
    actorUuid: actor.uuid, doom: actor.system.doom, legacy: actor.system.legacy,
    lowDice: low, highDice: high, low: low ? null : { dice: [], band: null }, high: null
  };
  return createCard("epilogue", state, { speaker: ChatMessage.getSpeaker({ actor }) });
}

async function rollDice(n) {
  if (!n) return [];
  const r = await new Roll(`${n}d6`).evaluate();
  if (game.dice3d) await game.dice3d.showForRoll(r, game.user, true);
  return r.dice[0].results.map(x => x.result);
}

/* -------------------------------------------- */
/*  Registration and interaction                */
/* -------------------------------------------- */

const busy = new Set();

function bind(message, html, state) {
  const root = html.querySelector(".bf-roll-msg");
  if (!root || !state) return;
  if (!canRoll(state)) root.querySelectorAll("[data-roll-only]").forEach(el => el.remove());
  root.addEventListener("click", async ev => {
    const btn = ev.target.closest("[data-roll-action]");
    if (!btn || busy.has(message.id)) return;
    ev.preventDefault();
    busy.add(message.id);
    btn.disabled = true;
    try {
      const action = btn.dataset.rollAction;
      if (action === "portal") {
        const pair = root.querySelector("[name=pair]")?.value ?? "";
        const [a, b] = pair.split("|");
        const result = await rollPortal(a ?? "", b ?? "");
        await mutate(message, "setPortal", { pair, result });
      } else {
        const dice = await rollDice(action === "low" ? state.lowDice : state.highDice);
        const top = dice.length ? Math.max(...dice) : null;
        const band = top === null ? null : B.epilogueBand(top);
        await mutate(message, "setEpilogue", { which: action, part: { dice, band } });
      }
    } catch (err) {
      ui.notifications.error(err.message);
    } finally {
      busy.delete(message.id);
    }
  });
}

export function registerRollCards() {
  registerCardType("portal", {
    render: async state => renderPortal(state),
    bind,
    operations: {
      setPortal: (s, d) => (s.result ? s : { ...s, pair: d.pair, result: d.result })
    }
  });
  registerCardType("epilogue", {
    render: async state => renderEpilogue(state),
    bind,
    operations: {
      setEpilogue: (s, d) => (s[d.which] ? s : { ...s, [d.which]: d.part })
    }
  });
}
