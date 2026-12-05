/**
 * Core for "live" chat cards whose state lives in message flags.
 *
 * Each card type registers:
 *  - render(state) -> HTML string
 *  - operations: { name(state, data) -> state | { state, effects } }
 *  - bind(message, html, state): listeners for the rendered card
 *
 * Only the message author or a GM can update a chat message, so operations requested
 * by other users are relayed through the system socket to the active GM (or to the
 * author when no GM is online). Changes are queued per message, so concurrent clicks
 * never overwrite each other. Effects returned by an operation are applied once,
 * by whoever applied the operation.
 */
import { SYSTEM_ID } from "../rules/constants.mjs";
import { applyEffects } from "./effects.mjs";

export const FLAG = "card";
export const SOCKET = `system.${SYSTEM_ID}`;

const TYPES = new Map();
const queues = new Map();
const socketHandlers = new Map();

export function registerCardType(type, definition) {
  TYPES.set(type, definition);
}

export function registerSocketHandler(action, fn) {
  socketHandlers.set(action, fn);
}

export function getCard(message) {
  return message.getFlag(SYSTEM_ID, FLAG) ?? null;
}

export function getState(message) {
  return getCard(message)?.state ?? null;
}

export async function createCard(type, state, messageData = {}) {
  const def = TYPES.get(type);
  return ChatMessage.create({
    ...messageData,
    content: await def.render(state),
    flags: { [SYSTEM_ID]: { [FLAG]: { type, state } } }
  });
}

export async function saveState(message, state, extra = {}) {
  const def = TYPES.get(getCard(message).type);
  return message.update({
    ...extra,
    content: await def.render(state),
    [`flags.${SYSTEM_ID}.${FLAG}.state`]: state
  });
}

export function enqueue(messageId, fn) {
  const prev = queues.get(messageId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(messageId, next);
  return next;
}

/** Apply an operation on the latest state, inside the message queue. Caller must be allowed to update. */
function applyOperation(messageId, op, data) {
  return enqueue(messageId, async () => {
    const message = game.messages.get(messageId);
    if (!message) return;
    const card = getCard(message);
    const fn = TYPES.get(card.type)?.operations?.[op];
    if (!fn) throw new Error(`Unknown operation ${card.type}.${op}`);
    const out = fn(card.state, data);
    const { state, effects = [] } = out?.state ? out : { state: out };
    await saveState(message, state);
    if (effects.length) await applyEffects(effects);
  });
}

function responsibleUser(message) {
  return game.users.activeGM ?? (message.author?.active ? message.author : null);
}

/**
 * Apply an operation locally if this user can update the message, otherwise relay it.
 * Returns false when nobody can apply it.
 */
export async function mutate(message, op, data = {}) {
  if (message.canUserModify(game.user, "update")) {
    await applyOperation(message.id, op, data);
    return true;
  }
  const target = responsibleUser(message);
  if (!target) {
    ui.notifications.warn("BLASTING.Warn.NeedGM", { localize: true });
    return false;
  }
  game.socket.emit(SOCKET, { action: "mutateCard", target: target.id, messageId: message.id, op, data });
  return true;
}

export function onRenderChatMessage(message, html) {
  // System cards and notices are the whole message: drop Foundry's frame and sender line.
  if (html.querySelector?.(".bf-msg, .bf-action-card, .bf-disaster-card")) html.classList.add("bf-chat-card");
  const card = getCard(message);
  if (!card) return;
  const def = TYPES.get(card.type);
  def?.bind?.(message, html, card.state);
  // Generic visibility helpers.
  if (!game.user.isGM) html.querySelectorAll("[data-gm-only]").forEach(el => el.remove());
}

export function registerSocket() {
  registerSocketHandler("mutateCard", p => applyOperation(p.messageId, p.op, p.data));
  registerSocketHandler("applyEffects", p => game.user.isGM && applyEffects(p.effects));
  game.socket.on(SOCKET, async payload => {
    if (payload.target !== game.user.id) return;
    try {
      await socketHandlers.get(payload.action)?.(payload);
    } catch (err) {
      console.error(`${SYSTEM_ID} | relayed change failed`, err);
      ui.notifications.error(err.message);
    }
  });
}

/** Format effects for display on a card. */
export function displayEffects(effects = []) {
  const name = uuid => (uuid ? fromUuidSync(uuid)?.name : null) ?? game.i18n.localize("BLASTING.GM");
  return effects.map(e => ({
    ...e,
    who: name(e.actorUuid),
    label: `BLASTING.Resource.${e.resource}`,
    reasonLabel: `BLASTING.Reason.${e.reason}`,
    signed: e.delta === undefined ? "" : (e.delta > 0 ? `+${e.delta}` : `${e.delta}`),
    detail: e.text ? `“${e.text}”` : "",
    kindLabel: e.kind ? `BLASTING.Refill.${e.kind}` : ""
  }));
}
