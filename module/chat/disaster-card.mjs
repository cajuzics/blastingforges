/**
 * Disaster card.
 *
 * - End of run: the GM asks every player character to roll (one card each).
 *   The pool is 1d6 per empty trouble box (+1d6 Walking Disaster).
 * - Automatic: marking the 8th trouble box or taking a slam with no free box
 *   makes the disaster strike without a roll.
 * On a disaster, the card asks for the doom text and records it as a skull on the sheet.
 */
import * as Consequences from "../rules/consequences.mjs";
import { disasterPoolSize } from "../rules/rolls.mjs";
import { SYSTEM_ID, WALKING_DISASTER } from "../rules/constants.mjs";
import { registerCardType, createCard, getState, mutate, displayEffects } from "./cards.mjs";

const TEMPLATE = `systems/${SYSTEM_ID}/templates/chat/disaster-card.hbs`;

export function registerDisasterCard() {
  registerCardType("disaster", {
    render: renderCard,
    bind: bindCard,
    operations: {
      roll: (s, d) => {
        const next = Consequences.rollDisasterState(s, d.results);
        return { state: next, effects: next.result.effects };
      },
      recordDoom: (s, d) => Consequences.recordDoom(s, d.text),
      takeDisaster: (s, d) => Consequences.takeDisaster(s, d.byUuid)
    }
  });
}

function hasWalkingDisaster(actor) {
  return !!actor?.items.some(i => i.type === "trait" && i.system.key === WALKING_DISASTER);
}

function disasterDice(actor) {
  return disasterPoolSize(actor.system.trouble.value, { bonusDice: hasWalkingDisaster(actor) ? 1 : 0 });
}

export async function createDisasterCard(actor, { automatic = false, reason = "endOfRun" } = {}) {
  const dice = disasterDice(actor);
  // No empty trouble box and no bonus die: the disaster strikes automatically.
  const auto = automatic || dice === 0;
  const state = Consequences.newDisasterState({ actorUuid: actor.uuid, dice, automatic: auto, reason });
  return createCard("disaster", state, { speaker: ChatMessage.getSpeaker({ actor }) });
}

/** GM: one disaster card per player character (characters owned by a non-GM user). */
export async function requestDisasterRolls() {
  if (!game.user.isGM) return;
  const characters = game.actors.filter(a => a.type === "character" && a.hasPlayerOwner);
  for (const actor of characters) await createDisasterCard(actor, { reason: "endOfRun" });
  if (!characters.length) ui.notifications.info("BLASTING.Warn.NoPlayerCharacters", { localize: true });
}

async function renderCard(state) {
  const actor = fromUuidSync(state.actorUuid);
  const r = state.result;
  return foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    state,
    actor: { name: actor?.name ?? "?", img: actor?.img },
    reasonLabel: `BLASTING.Disaster.reason.${state.reason}`,
    open: state.status === "open",
    result: r && {
      ...r,
      dice: r.results.map(v => ({ v, top: v === r.highest })),
      outcomeLabel: `BLASTING.Disaster.outcome.${r.outcome}`,
      isDisaster: r.outcome === "disaster",
      effects: displayEffects(r.effects)
    },
    needsDoom: r?.outcome === "disaster" && !state.doom,
    canBeTaken: r?.outcome === "disaster" && !state.doom && !state.takenBy,
    takenBy: state.takenBy ? (fromUuidSync(state.takenBy)?.name ?? "?") : null,
    ideas: [1, 2, 3, 4, 5, 6].map(n => ({ n, text: game.i18n.localize(`BLASTING.Disaster.ideas.${n}`) }))
  });
}

async function onCardAction(event, message) {
  const button = event.target.closest("[data-card-action]");
  if (!button) return;
  event.preventDefault();
  const state = getState(message);
  if (button.dataset.cardAction === "takeDisaster") {
    const mine = game.user.character;
    if (!hasWalkingDisaster(mine) || !mine.isOwner) return;
    return mutate(message, "takeDisaster", { byUuid: mine.uuid }).catch(err => ui.notifications.error(err.message));
  }
  // The doom is written by whoever receives it.
  const actor = fromUuidSync(Consequences.doomTarget(state));
  if (!actor?.isOwner) return;
  try {
    switch (button.dataset.cardAction) {
      case "roll": {
        if (state.status !== "open") return;
        const roll = await new Roll(`${state.dice}d6`).evaluate();
        if (game.dice3d) await game.dice3d.showForRoll(roll, game.user, true);
        const results = roll.dice[0].results.map(r => r.result);
        return mutate(message, "roll", { results });
      }
      case "randomIdea": {
        const roll = await new Roll("1d6").evaluate();
        const input = button.closest(".bf-doom").querySelector("[name=doomText]");
        input.value = game.i18n.localize(`BLASTING.Disaster.ideas.${roll.total}`);
        return;
      }
      case "doom": {
        const text = button.closest(".bf-doom").querySelector("[name=doomText]").value;
        if (!text.trim()) return ui.notifications.warn("BLASTING.Warn.DescribeDoom", { localize: true });
        return mutate(message, "recordDoom", { text });
      }
    }
  } catch (err) {
    ui.notifications.error(err.message);
  }
}

function bindCard(message, html, state) {
  const card = html.querySelector(".bf-disaster-card");
  if (!card || !state) return;
  const owner = !!fromUuidSync(state.actorUuid)?.isOwner;
  const doomOwner = !!fromUuidSync(Consequences.doomTarget(state))?.isOwner;
  card.querySelectorAll("[data-owner-only]").forEach(el => { if (!owner) el.remove(); });
  card.querySelectorAll("[data-doom-owner-only]").forEach(el => { if (!doomOwner) el.remove(); });
  // Walking Disaster: another player's character with the trait can take it.
  const mine = game.user.character;
  card.querySelectorAll("[data-card-action=takeDisaster]").forEach(el => {
    if (game.user.isGM || !mine?.isOwner || mine.uuid === state.actorUuid || !hasWalkingDisaster(mine)) el.remove();
  });
  card.addEventListener("click", ev => onCardAction(ev, message));
}

