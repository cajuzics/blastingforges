/**
 * Live action roll card.
 *
 * Flow: the player opens a card from their sheet, describes the action, toggles
 * "check it" (trick), picks a dare and spends boost/kick. Teammates add their own
 * points on the same card. The roller clicks Roll; the result and every automatic
 * effect (style, trouble, refills, bite) are applied and shown on the card.
 *
 * Points are spent from their pool as soon as they are added, and refunded if removed.
 * Only the message author or a GM can update a chat message, so other users' changes
 * are relayed through the socket to the active GM (or to the author when no GM is online).
 */
import * as Action from "../rules/action.mjs";
import { SYSTEM_ID, TROUBLE_MAX } from "../rules/constants.mjs";
import { markTrouble } from "../rules/rolls.mjs";

const FLAG = "card";
const TEMPLATE = `systems/${SYSTEM_ID}/templates/chat/action-card.hbs`;
const SOCKET = `system.${SYSTEM_ID}`;

/* -------------------------------------------- */
/*  Creating and rendering                      */
/* -------------------------------------------- */

export async function createActionCard(actor, { isTrick = false } = {}) {
  const state = Action.newActionState({
    rollerUuid: actor.uuid,
    personality: actor.system.personality,
    isTrick
  });
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: await renderCard(state),
    flags: { [SYSTEM_ID]: { [FLAG]: { type: "action", state } } }
  });
}

async function renderCard(state) {
  const roller = fromUuidSync(state.rollerUuid);
  const t = Action.totals(state);
  const r = state.result;
  const name = uuid => fromUuidSync(uuid)?.name ?? "?";
  const contributions = state.contributions.map(c => ({
    ...c,
    who: name(c.contributorUuid),
    isHelper: c.contributorUuid !== state.rollerUuid,
    icon: c.kind === "boost" ? "fa-dice-six" : "fa-bolt"
  }));
  return foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    state,
    roller: { name: roller?.name ?? "?", img: roller?.img },
    totals: t,
    contributions,
    open: state.status === "open",
    result: r && {
      ...r,
      dice: r.results.map(v => ({ v, top: v === r.highest })),
      outcomeLabel: `BLASTING.Outcome.${r.outcome}`,
      effects: r.effects.map(e => ({
        ...e,
        who: e.actorUuid ? name(e.actorUuid) : game.i18n.localize("BLASTING.GM"),
        label: `BLASTING.Resource.${e.resource}`,
        reasonLabel: `BLASTING.Reason.${e.reason}`,
        signed: e.delta > 0 ? `+${e.delta}` : `${e.delta}`
      }))
    },
    dareGains: Object.fromEntries(Action.DARE_GAINS.map(g => [g, `BLASTING.Dare.gain.${g}`])),
    dareCosts: Object.fromEntries(Action.DARE_COSTS.map(c => [c, `BLASTING.Dare.cost.${c}`]))
  });
}

function getState(message) {
  return message.getFlag(SYSTEM_ID, FLAG)?.state ?? null;
}

/**
 * Serialize state changes per message so quick consecutive clicks
 * (or several helpers at once) never overwrite each other.
 */
const queues = new Map();
function enqueue(messageId, fn) {
  const prev = queues.get(messageId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(messageId, next);
  return next;
}

/** Read the latest state, apply an operation and save, inside the message's queue. */
function applyOperation(messageId, op, data) {
  return enqueue(messageId, async () => {
    const message = game.messages.get(messageId);
    if (!message) return;
    await saveState(message, OPERATIONS[op](getState(message), data));
  });
}

async function saveState(message, state) {
  return message.update({
    content: await renderCard(state),
    [`flags.${SYSTEM_ID}.${FLAG}.state`]: state
  });
}

/* -------------------------------------------- */
/*  Mutations (local or relayed)                */
/* -------------------------------------------- */

/** The user responsible for applying relayed changes: the active GM, else the author. */
function responsibleUser(message) {
  return game.users.activeGM ?? (message.author?.active ? message.author : null);
}

const OPERATIONS = {
  setDescription: (s, d) => Action.setDescription(s, d.description),
  setTrick: (s, d) => Action.setTrick(s, d.isTrick),
  setDare: (s, d) => Action.setDare(s, d.dare),
  addContribution: (s, d) => Action.addContribution(s, d.contribution),
  removeContribution: (s, d) => Action.removeContribution(s, d.id)
};

/**
 * Apply an operation to a card's state, locally if allowed or through the socket.
 * Returns false when nobody can apply it (caller should refund spent points).
 */
async function mutate(message, op, data) {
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

/** Apply resource effects to actors, relaying what this user cannot update. */
async function applyEffects(effects) {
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
    if (gm) game.socket.emit(SOCKET, { action: "applyEffects", target: gm.id, effects: relay });
    else ui.notifications.warn("BLASTING.Warn.NeedGM", { localize: true });
  }
}

async function adjustBite(delta) {
  if (!game.settings.get(SYSTEM_ID, "useBite")) return;
  const bite = game.settings.get(SYSTEM_ID, "bite");
  await game.settings.set(SYSTEM_ID, "bite", Math.max(0, bite + delta));
}

async function applyResource(actor, { resource, delta }) {
  const s = actor.system;
  switch (resource) {
    case "style":
      return actor.update({ "system.style.value": Math.max(0, s.style.value + delta) });
    case "trouble": {
      const { value, triggersDisaster } = markTrouble(s.trouble.value, delta, TROUBLE_MAX);
      await actor.update({ "system.trouble.value": value });
      if (triggersDisaster) {
        ChatMessage.create({
          speaker: ChatMessage.getSpeaker({ actor }),
          content: `<div class="bf-chat-alert">${game.i18n.format("BLASTING.Alert.TroubleFull", { name: actor.name })}</div>`
        });
      }
      return;
    }
    case "attitude": {
      // Refill one point: boost first, then kick, never above the maximum.
      const a = s.attitude;
      if (a.boost.value < a.boost.max) return actor.update({ "system.attitude.boost.value": a.boost.value + 1 });
      if (a.kick.value < a.kick.max) return actor.update({ "system.attitude.kick.value": a.kick.value + 1 });
      return;
    }
  }
}

/* -------------------------------------------- */
/*  Spending points                             */
/* -------------------------------------------- */

/** The actor whose pool a contribution spends: the character, or its crew for hype. */
function poolOwner(character, pool) {
  return pool === "hype" ? character.crew : character;
}

async function spend(poolActor, pool, kind, delta) {
  const path = `system.${pool}.${kind}.value`;
  const current = foundry.utils.getProperty(poolActor, path);
  const max = foundry.utils.getProperty(poolActor, `system.${pool}.${kind}.max`);
  const next = current + delta;
  if (next < 0 || next > max) return false;
  await poolActor.update({ [path]: next });
  return true;
}

/** The character this user acts with on a card: the roller if they own it, else their assigned character. */
function actingCharacter(state) {
  const roller = fromUuidSync(state.rollerUuid);
  if (roller?.isOwner && !game.user.isGM) return roller;
  if (game.user.character) return game.user.character;
  return roller?.isOwner ? roller : null;
}

/* -------------------------------------------- */
/*  Card interaction                            */
/* -------------------------------------------- */

async function onCardAction(event, message) {
  const button = event.target.closest("[data-card-action]");
  if (!button) return;
  event.preventDefault();
  const state = getState(message);
  const action = button.dataset.cardAction;

  try {
    switch (action) {
      case "add": {
        const character = actingCharacter(state);
        if (!character) return ui.notifications.warn("BLASTING.Warn.NoCharacter", { localize: true });
        const { pool, kind } = button.dataset;
        const owner = poolOwner(character, pool);
        if (!owner?.isOwner) return ui.notifications.warn("BLASTING.Warn.NoPool", { localize: true });
        if (!(await spend(owner, pool, kind, -1))) return ui.notifications.warn("BLASTING.Warn.PoolEmpty", { localize: true });
        const contribution = {
          id: foundry.utils.randomID(), pool, kind,
          contributorUuid: character.uuid, poolOwnerUuid: owner.uuid
        };
        if (!(await mutate(message, "addContribution", { contribution }))) await spend(owner, pool, kind, 1);
        return;
      }
      case "remove": {
        const c = state.contributions.find(x => x.id === button.dataset.id);
        const owner = c && fromUuidSync(c.poolOwnerUuid);
        if (!owner?.isOwner) return;
        if (await mutate(message, "removeContribution", { id: c.id })) await spend(owner, c.pool, c.kind, 1);
        return;
      }
      case "trick":
        return mutate(message, "setTrick", { isTrick: !state.isTrick });
      case "roll":
        return enqueue(message.id, () => rollCard(message));
      case "talent":
        return enqueue(message.id, () => useTalentOnCard(message));
    }
  } catch (err) {
    ui.notifications.error(err.message);
  }
}

async function onCardChange(event, message) {
  const el = event.target;
  const state = getState(message);
  if (el.name === "description") return mutate(message, "setDescription", { description: el.value });
  if (el.name === "dareGain" || el.name === "dareCost") {
    const root = el.closest(".bf-action-card");
    const gain = root.querySelector("[name=dareGain]").value;
    const cost = root.querySelector("[name=dareCost]").value;
    const dare = gain && cost ? { gain, cost } : null;
    if (!dare && !state.dare) return;
    return mutate(message, "setDare", { dare });
  }
}

async function rollCard(message) {
  const state = getState(message);
  const roller = fromUuidSync(state.rollerUuid);
  if (!roller?.isOwner || !message.canUserModify(game.user, "update")) return;
  const t = Action.totals(state);
  const roll = await new Roll(`${t.dice}d6`).evaluate();
  if (game.dice3d) await game.dice3d.showForRoll(roll, game.user, true);
  const results = roll.dice[0].results.map(r => r.result);

  const traitKeys = roller.items.filter(i => i.type === "trait").map(i => i.system.key).filter(Boolean);
  const helperPersonalities = Object.fromEntries(
    t.helpers.map(u => [u, fromUuidSync(u)?.system?.personality ?? ""])
  );
  const next = Action.resolveAction(state, results, { traitKeys, helperPersonalities });
  await message.update({
    rolls: [JSON.stringify(roll.toJSON())],
    content: await renderCard(next),
    [`flags.${SYSTEM_ID}.${FLAG}.state`]: next
  });
  await applyEffects(next.result.effects);
}

async function useTalentOnCard(message) {
  const state = getState(message);
  const roller = fromUuidSync(state.rollerUuid);
  if (!roller?.isOwner || !message.canUserModify(game.user, "update")) return;
  const { state: next, effects } = Action.useTalent(state);
  await saveState(message, next);
  await applyEffects(effects);
}

/* -------------------------------------------- */
/*  Hooks and socket                            */
/* -------------------------------------------- */

/** Bind listeners and hide controls the current user can't use. */
export function onRenderChatMessage(message, html) {
  const card = html.querySelector(".bf-action-card");
  if (!card) return;
  const state = getState(message);
  if (!state) return;
  const roller = fromUuidSync(state.rollerUuid);
  const isRoller = !!roller?.isOwner;
  const canHelp = !isRoller && !!game.user.character;
  card.classList.toggle("is-roller", isRoller);
  card.classList.toggle("can-help", canHelp);
  card.querySelectorAll("[data-roller-only]").forEach(el => { if (!isRoller) el.remove(); });
  card.querySelectorAll("[data-helper-only]").forEach(el => { if (!canHelp) el.remove(); });
  card.querySelectorAll("[data-card-action=remove]").forEach(el => {
    const c = state.contributions.find(x => x.id === el.dataset.id);
    if (!fromUuidSync(c?.poolOwnerUuid)?.isOwner) el.remove();
  });
  if (!isRoller) card.querySelectorAll("input, select").forEach(el => { el.disabled = true; });
  card.addEventListener("click", ev => onCardAction(ev, message));
  card.addEventListener("change", ev => onCardChange(ev, message));
}

export function registerSocket() {
  game.socket.on(SOCKET, async payload => {
    if (payload.target !== game.user.id) return;
    try {
      if (payload.action === "mutateCard") {
        await applyOperation(payload.messageId, payload.op, payload.data);
      } else if (payload.action === "applyEffects" && game.user.isGM) {
        await applyEffects(payload.effects);
      }
    } catch (err) {
      console.error(`${SYSTEM_ID} | relayed change failed`, err);
    }
  });
}
