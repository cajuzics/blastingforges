/**
 * Live action roll card.
 *
 * Flow: the player opens a card from their sheet, describes the action, toggles
 * "check it" (trick), picks a dare and spends boost/kick. Teammates add their own
 * points on the same card. The roller clicks Roll; the result and every automatic
 * effect (style, trouble, refills, bite) are applied and shown on the card.
 * On a problem, the GM picks a snag, a slam or bite on the card; a slam goes to the
 * player as Accept / Nope!.
 *
 * Points are spent from their pool as soon as they are added, and refunded if removed.
 */
import * as Action from "../rules/action.mjs";
import * as Consequences from "../rules/consequences.mjs";
import { SYSTEM_ID } from "../rules/constants.mjs";
import {
  registerCardType, createCard, getState, saveState, enqueue, mutate, displayEffects
} from "./cards.mjs";
import { applyEffects } from "./effects.mjs";

const TEMPLATE = `systems/${SYSTEM_ID}/templates/chat/action-card.hbs`;

export function registerActionCard() {
  registerCardType("action", {
    render: renderCard,
    bind: bindCard,
    operations: {
      setDescription: (s, d) => Action.setDescription(s, d.description),
      setTrick: (s, d) => Action.setTrick(s, d.isTrick),
      setDare: (s, d) => Action.setDare(s, d.dare),
      addContribution: (s, d) => Action.addContribution(s, d.contribution),
      removeContribution: (s, d) => Action.removeContribution(s, d.id),
      addProblem: (s, d) => Consequences.addProblem(s, d.problem),
      answerSlam: (s, d) => Consequences.answerSlam(s, d.problemId, d.choice, { discounted: d.discounted ?? null })
    }
  });
}

/* -------------------------------------------- */
/*  Creating and rendering                      */
/* -------------------------------------------- */

export async function createActionCard(actor, { isTrick = false } = {}) {
  const state = Action.newActionState({
    rollerUuid: actor.uuid,
    personality: actor.system.personality,
    isTrick
  });
  return createCard("action", state, { speaker: ChatMessage.getSpeaker({ actor }) });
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
  const problems = (state.problems ?? []).map(p => ({
    ...p,
    who: name(p.targetUuid),
    typeLabel: `BLASTING.Problem.${p.type}`,
    statusLabel: `BLASTING.Problem.status.${p.status}`,
    pending: p.status === "pending",
    nopeCost: p.super ? 4 : 2
  }));
  return foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    state,
    roller: { name: roller?.name ?? "?", img: roller?.img },
    totals: t,
    contributions,
    problems,
    open: state.status === "open",
    rolled: state.status === "rolled",
    result: r && {
      ...r,
      dice: r.results.map(v => ({ v, top: v === r.highest })),
      outcomeLabel: `BLASTING.Outcome.${r.outcome}`,
      effects: displayEffects(r.effects)
    },
    dareGains: Object.fromEntries(Action.DARE_GAINS.map(g => [g, `BLASTING.Dare.gain.${g}`])),
    dareCosts: Object.fromEntries(Action.DARE_COSTS.map(c => [c, `BLASTING.Dare.cost.${c}`])),
    suggestions: problemSuggestions()
  });
}

/** Generic problem ideas for the GM (scene-specific tables arrive with the GM tools). */
function problemSuggestions() {
  return [1, 2, 3, 4, 5, 6].map(n => game.i18n.localize(`BLASTING.Problem.ideas.${n}`));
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
      case "problem": {
        if (!game.user.isGM) return;
        const root = button.closest(".bf-gm-problem");
        const type = button.dataset.type;
        const text = root.querySelector("[name=problemText]")?.value ?? "";
        const isSuper = root.querySelector("[name=problemSuper]")?.checked ?? false;
        if (type !== "bite" && !text.trim()) return ui.notifications.warn("BLASTING.Warn.DescribeProblem", { localize: true });
        return mutate(message, "addProblem", { problem: { id: foundry.utils.randomID(), type, text, isSuper } });
      }
      case "suggest": {
        const input = button.closest(".bf-gm-problem").querySelector("[name=problemText]");
        if (input) input.value = button.dataset.text;
        return;
      }
      case "answer": {
        const problem = state.problems?.find(p => p.id === button.dataset.id);
        const target = problem && fromUuidSync(problem.targetUuid);
        if (!target?.isOwner) return;
        return mutate(message, "answerSlam", { problemId: problem.id, choice: button.dataset.choice });
      }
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
  if (!roller?.isOwner || !message.canUserModify(game.user, "update") || state.status !== "open") return;
  const t = Action.totals(state);
  const roll = await new Roll(`${t.dice}d6`).evaluate();
  if (game.dice3d) await game.dice3d.showForRoll(roll, game.user, true);
  const results = roll.dice[0].results.map(r => r.result);

  const traitKeys = roller.items.filter(i => i.type === "trait").map(i => i.system.key).filter(Boolean);
  const helperPersonalities = Object.fromEntries(
    t.helpers.map(u => [u, fromUuidSync(u)?.system?.personality ?? ""])
  );
  const next = Action.resolveAction(state, results, { traitKeys, helperPersonalities });
  await saveState(message, next, { rolls: [JSON.stringify(roll.toJSON())] });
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

/** Bind listeners and hide controls the current user can't use. */
function bindCard(message, html, state) {
  const card = html.querySelector(".bf-action-card");
  if (!card || !state) return;
  const roller = fromUuidSync(state.rollerUuid);
  const isRoller = !!roller?.isOwner;
  const canHelp = !isRoller && !!game.user.character;
  card.querySelectorAll("[data-roller-only]").forEach(el => { if (!isRoller) el.remove(); });
  card.querySelectorAll("[data-helper-only]").forEach(el => { if (!canHelp) el.remove(); });
  card.querySelectorAll("[data-card-action=remove]").forEach(el => {
    const c = state.contributions.find(x => x.id === el.dataset.id);
    if (!fromUuidSync(c?.poolOwnerUuid)?.isOwner) el.remove();
  });
  card.querySelectorAll("[data-card-action=answer]").forEach(el => {
    const p = state.problems?.find(x => x.id === el.dataset.id);
    if (!fromUuidSync(p?.targetUuid)?.isOwner) el.remove();
  });
  if (!isRoller) card.querySelectorAll(".bf-card-open input, .bf-card-open select").forEach(el => { el.disabled = true; });
  card.addEventListener("click", ev => onCardAction(ev, message));
  card.addEventListener("change", ev => onCardChange(ev, message));
}
