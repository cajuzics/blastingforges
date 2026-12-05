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
import { applyEffects, refillKinds } from "./effects.mjs";
import { usesPerRun } from "../rules/traits.mjs";
import { turboSplits } from "../rules/devices.mjs";
import { spendTurbo } from "../apps/lab.mjs";
import { appendTrackControls } from "../apps/tracks.mjs";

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
      setTraitOption: (s, d) => Action.setTraitOption(s, d.key, d.value),
      takeSlamFor: (s, d) => Consequences.takeSlamFor(s, d.problemId, d.byUuid),
      answerSlam: (s, d) => Consequences.answerSlam(s, d.problemId, d.choice, {
        discounted: d.discounted ?? null, traitKeys: d.traitKeys ?? []
      }),
      chooseRefill: (s, d) => {
        const effects = s.result?.effects;
        if (!effects?.[d.index]?.pending) return s;
        return { ...s, result: { ...s.result, effects: effects.map((e, i) => (i === d.index ? { ...e, pending: false, kind: d.kind } : e)) } };
      }
    }
  });
}

/* -------------------------------------------- */
/*  Creating and rendering                      */
/* -------------------------------------------- */

function traitKeysOf(actor) {
  return actor?.items.filter(i => i.type === "trait").map(i => i.system.key).filter(Boolean) ?? [];
}

function traitItem(actor, key) {
  return actor?.items.find(i => i.type === "trait" && i.system.key === key) ?? null;
}

export async function createActionCard(actor, { isTrick = false } = {}) {
  const state = Action.newActionState({
    rollerUuid: actor.uuid,
    personality: actor.system.personality,
    isTrick,
    traits: traitKeysOf(actor)
  });
  return createCard("action", state, { speaker: ChatMessage.getSpeaker({ actor }) });
}

/** GM: hand a slam to a character outside a roll. It goes to the player as Accept / Nope!, like any slam. */
export async function createGmSlamCard(actor, text) {
  const base = { ...Action.newActionState({ rollerUuid: actor.uuid, personality: actor.system.personality, traits: traitKeysOf(actor) }), status: "rolled", gmSlam: true };
  const { state } = Consequences.addProblem(base, { id: foundry.utils.randomID(), type: "slam", text });
  return createCard("action", state, { speaker: ChatMessage.getSpeaker({ actor }) });
}

/** GM HUD: pick a character and write the slam ("super ..." makes it a super slam). */
export async function openGmSlamDialog() {
  if (!game.user.isGM) return;
  const chars = game.actors.filter(a => a.type === "character" && a.hasPlayerOwner);
  const list = chars.length ? chars : game.actors.filter(a => a.type === "character");
  if (!list.length) return ui.notifications.warn("BLASTING.Lab.award.noCharacters", { localize: true });
  const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
  const res = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize("BLASTING.Problem.giveSlam") },
    classes: ["blastingforges"],
    content: `<select name="who">${list.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}</select>
      <input type="text" name="text" placeholder="${esc(game.i18n.localize("BLASTING.Problem.placeholder"))}" autofocus>
      <p class="bf-hint">${esc(game.i18n.localize("BLASTING.Problem.giveSlamHint"))}</p>`,
    ok: { label: game.i18n.localize("BLASTING.Problem.giveSlam"), callback: (event, button) => ({ who: button.form.elements.who.value, text: button.form.elements.text.value.trim() }) },
    rejectClose: false
  });
  if (!res) return;
  if (!res.text) return ui.notifications.warn("BLASTING.Warn.DescribeProblem", { localize: true });
  const actor = game.actors.get(res.who);
  if (actor) await createGmSlamCard(actor, res.text);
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
    nopeCost: p.super ? 4 : 2,
    covered: p.coveredUuid ? name(p.coveredUuid) : null,
    avoidedWith: p.avoidedWith ? itemName(p.avoidedWith) : null,
    defenses: p.status === "pending" ? slamDefenses(p) : null
  }));
  return foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    state,
    roller: { name: roller?.name ?? "?", img: roller?.img },
    totals: t,
    contributions,
    problems,
    open: state.status === "open",
    rolled: state.status === "rolled",
    // The GM picks a problem only when the roll calls for one (no 6, or a dare that costs a problem).
    // ...and only until one is chosen.
    gmProblem: state.status === "rolled" && !!r?.problem && !state.problems?.length && !state.gmSlam,
    result: r && {
      ...r,
      dice: r.results.map(v => ({ v, top: v === r.highest })),
      outcomeLabel: `BLASTING.Outcome.${r.outcome}`,
      effects: displayEffects(r.effects)
    },
    traitOptions: traitOptionsContext(state, roller),
    pools: ["attitude", "turbo", "hype"].map(id => ({ id, label: `BLASTING.Pool.${id}` })),
    dareLabel: state.dare ? `${game.i18n.localize(`BLASTING.Dare.gain.${state.dare.gain}`)} · ${game.i18n.localize(`BLASTING.Dare.cost.${state.dare.cost}`)}` : "",
    bonuses: t.bonuses.map(b => ({ ...b, label: `BLASTING.Trait.${b.key}.name` })),
    dareGains: Object.fromEntries(Action.DARE_GAINS.map(g => [g, `BLASTING.Dare.gain.${g}`])),
    dareCosts: Object.fromEntries(Action.DARE_COSTS.map(c => [c, `BLASTING.Dare.cost.${c}`])),
    suggestions: problemSuggestions()
  });
}

/** Display name of a mod or gear key. */
function itemName(key) {
  const mod = `BLASTING.Mod.${key}.name`;
  return game.i18n.has(mod) ? game.i18n.localize(mod) : game.i18n.localize(`BLASTING.GearItem.${key}.name`);
}

/**
 * Ways to avoid or cheapen a pending slam:
 *  - the target's mods that avoid slams (Gravity Spasm, Chrono Clip, Ablatine Plates...);
 *  - other characters' Guardian Mode robots;
 *  - signatures that nope a kind of slam for 1 trouble (Powered Armour, Photonic Jacket).
 * Buttons carry the actor whose resources pay, so each player only sees their own.
 */
function slamDefenses(problem) {
  const target = fromUuidSync(problem.targetUuid);
  const kind = k => game.i18n.localize(`BLASTING.SlamKind.${k}`);
  const avoidFrom = (actor, allyOnly) => actor.items
    .filter(i => ((i.type === "mod" && i.system.installed) || i.type === "gear") && i.system.avoid && !i.system.spent && (!allyOnly || i.system.avoid.ally))
    .map(i => ({
      actorUuid: actor.uuid, modId: i.id,
      label: game.i18n.format("BLASTING.Problem.avoidWith", {
        mod: allyOnly ? `${i.name} · ${actor.name}` : i.name,
        cost: i.system.avoid.turbo ? game.i18n.format("BLASTING.Lab.turboCost", { n: i.system.avoid.turbo })
          : game.i18n.localize(i.system.avoid.singleUse ? "BLASTING.Lab.singleUse" : "BLASTING.Lab.oncePerLab")
      })
    }));
  const avoid = target ? avoidFrom(target, false) : [];
  for (const other of game.actors.filter(a => a.type === "character" && a.uuid !== problem.targetUuid)) avoid.push(...avoidFrom(other, true));
  const cheapNope = (target?.items ?? [])
    .filter(i => (i.type === "signature" || i.type === "gear") && i.system.nope)
    .map(i => ({ source: i.system.key, label: game.i18n.format("BLASTING.Problem.nopeCheap", { name: i.name, kind: kind(i.system.nope) }) }));
  return { avoid, cheapNope, any: avoid.length + cheapNope.length > 0 };
}

/** Trait controls offered to the roller on an open card. */
function traitOptionsContext(state, roller) {
  const has = k => (state.traits ?? []).includes(k);
  const o = { ...Action.newActionState().traitOptions, ...(state.traitOptions ?? {}) };
  const left = k => usesLeft(roller, k);
  const ctx = {
    patient: has("patient") ? { value: o.patient ?? "" } : null,
    sacrificeBody: has("sacrificeBody") ? { checked: o.sacrificeBody, text: o.sacrificeText } : null,
    doubleDare: has("doubleDare") ? { value: o.doubleDare ?? "" } : null,
    lateralThinking: has("lateralThinking") && state.isTrick ? { checked: o.lateralThinking } : null,
    technobabble: has("technobabble") ? { checked: o.technobabble, usesLeft: left("technobabble"), disabled: !o.technobabble && left("technobabble") <= 0 } : null,
    buttonMasher: has("buttonMasher") ? { value: o.buttonMasher ?? "" } : null,
    middleFinger: has("middleFinger") ? { usesLeft: left("middleFinger"), spent: left("middleFinger") <= 0, maxKicks: Action.MIDDLE_FINGER_MAX_KICKS } : null
  };
  ctx.any = Object.values(ctx).some(Boolean);
  ctx.dieOrKick = { die: "BLASTING.Trait.option.die", kick: "BLASTING.Trait.option.kick" };
  ctx.masherChoices = { locked: "BLASTING.Trait.option.masherLocked", other: "BLASTING.Trait.option.masherOther" };
  ctx.twoDiceOrKicks = { die: "BLASTING.Trait.option.twoDice", kick: "BLASTING.Trait.option.twoKicks" };
  return ctx;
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

/** Option panels (dare, trait choices) the local user has open, per message. Purely client-side. */
const OPEN_PANELS = new Map();

function panelSet(message) {
  if (!OPEN_PANELS.has(message.id)) OPEN_PANELS.set(message.id, new Set());
  return OPEN_PANELS.get(message.id);
}

function togglePanel(message, card, key, force) {
  const set = panelSet(message);
  const open = force ?? !set.has(key);
  if (open) set.add(key); else set.delete(key);
  card.querySelector(`.bf-opt-panel[data-panel="${key}"]`)?.classList.toggle("open", open);
}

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
      // Dare: the button opens the choice; confirming lights it; clicking it again clears the dare.
      case "dareToggle": {
        const card = button.closest(".bf-action-card");
        if (state.dare) {
          togglePanel(message, card, "dare", false);
          return mutate(message, "setDare", { dare: null });
        }
        return togglePanel(message, card, "dare");
      }
      case "dareConfirm": {
        const card = button.closest(".bf-action-card");
        const gain = card.querySelector("[name=dareGain]")?.value;
        const cost = card.querySelector("[name=dareCost]")?.value;
        if (!gain || !cost) return ui.notifications.warn("BLASTING.Card.dareIncomplete", { localize: true });
        togglePanel(message, card, "dare", false);
        return mutate(message, "setDare", { dare: { gain, cost } });
      }
      // Trait choices work the same way: open the choice, or clear it when already set.
      case "optToggle": {
        const key = button.dataset.key;
        const card = button.closest(".bf-action-card");
        if (state.traitOptions?.[key]) {
          togglePanel(message, card, key, false);
          return mutate(message, "setTraitOption", { key, value: null });
        }
        return togglePanel(message, card, key);
      }
      case "optFlip": {
        const key = button.dataset.key;
        return mutate(message, "setTraitOption", { key, value: !state.traitOptions?.[key] });
      }
      // Awaited so that any failure shows up as a notification instead of vanishing.
      case "roll":
        return await enqueue(message.id, () => rollCard(message));
      case "middleFinger":
        return await enqueue(message.id, () => rollCard(message, { middleFinger: true }));
      case "refill": {
        const index = Number(button.dataset.index);
        const effect = state.result?.effects?.[index];
        const actor = effect && fromUuidSync(effect.actorUuid);
        const key = `${message.id}.${index}`;
        if (!effect?.pending || !actor?.isOwner || REFILLING.has(key)) return;
        REFILLING.add(key);
        const kind = button.dataset.kind === "kick" ? "kick" : "boost";
        if (await mutate(message, "chooseRefill", { index, kind })) await applyEffects([{ ...effect, pending: false, kind }]);
        return;
      }
      case "talent":
        return await enqueue(message.id, () => useTalentOnCard(message));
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
        const discounted = button.dataset.discounted ? Number(button.dataset.discounted) : null;
        return mutate(message, "answerSlam", {
          problemId: problem.id, choice: button.dataset.choice, traitKeys: traitKeysOf(target),
          discounted, source: button.dataset.source ?? null
        });
      }
      case "avoid": {
        const problem = state.problems?.find(p => p.id === button.dataset.id);
        const actor = fromUuidSync(button.dataset.actor);
        const mod = actor?.items.get(button.dataset.mod);
        if (!problem || problem.status !== "pending" || !actor?.isOwner || !mod?.system.avoid) return;
        if (!(await spendTurbo(actor, mod.system.avoid.turbo ?? 0))) return;
        if (mod.system.avoid.oncePerLab || mod.system.avoid.singleUse) await mod.update({ "system.spent": true });
        return mutate(message, "answerSlam", { problemId: problem.id, choice: "avoid", source: mod.system.key, byUuid: actor.uuid });
      }
      case "takeSlam": {
        const character = game.user.character;
        if (!character?.isOwner) return ui.notifications.warn("BLASTING.Warn.NoCharacter", { localize: true });
        return mutate(message, "takeSlamFor", { problemId: button.dataset.id, byUuid: character.uuid });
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
  // The dare is applied with its Confirm button.
  if (el.name === "dareGain" || el.name === "dareCost") return;
  const traitKey = el.dataset.traitOption;
  if (traitKey) {
    if (el.tagName === "SELECT") panelSet(message).delete(traitKey);
    let value;
    if (el.type === "checkbox") value = el.checked;
    else if (traitKey === "sacrificeText") value = el.value;
    else value = el.value || null;
    return mutate(message, "setTraitOption", { key: traitKey, value });
  }
}

async function rollCard(message, { middleFinger = false } = {}) {
  const state = getState(message);
  const roller = fromUuidSync(state.rollerUuid);
  if (!roller?.isOwner || !message.canUserModify(game.user, "update") || state.status !== "open") return;
  // Traits may have changed since the card opened.
  const traitKeys = traitKeysOf(roller);
  const t = Action.totals({ ...state, traits: traitKeys });

  // Once-per-run traits need a use left.
  const needs = [state.traitOptions?.technobabble && "technobabble", middleFinger && "middleFinger"].filter(Boolean);
  for (const key of needs) {
    if (usesLeft(roller, key) <= 0) {
      return ui.notifications.warn(game.i18n.format("BLASTING.Warn.NoTraitUses", {
        trait: game.i18n.localize(`BLASTING.Trait.${key}.name`)
      }));
    }
  }
  if (middleFinger && t.kicks > Action.MIDDLE_FINGER_MAX_KICKS) {
    return ui.notifications.warn("BLASTING.Warn.MiddleFingerKicks", { localize: true });
  }
  // Button Masher: pay its turbo before rolling.
  const masher = traitKeys.includes("buttonMasher") ? state.traitOptions?.buttonMasher : null;
  if (masher) {
    const t = roller.system.turbo;
    if (!turboSplits({ boost: t.boost.value, kick: t.kick.value }, Action.BUTTON_MASHER_TURBO[masher]).length) {
      return ui.notifications.warn("BLASTING.Lab.noTurbo", { localize: true });
    }
    // The player chooses boost or kick before the dice are rolled.
    if (!(await spendTurbo(roller, Action.BUTTON_MASHER_TURBO[masher]))) return;
  }

  let results = [6];
  if (!middleFinger) {
    const roll = await new Roll(`${t.dice}d6`).evaluate();
    if (game.dice3d) await game.dice3d.showForRoll(roll, game.user, true);
    results = roll.dice[0].results.map(r => r.result);
    // The dice are shown above; adding the roll to the message would make Dice So Nice roll them again.
  }

  const helperPersonalities = Object.fromEntries(
    t.helpers.map(u => [u, fromUuidSync(u)?.system?.personality ?? ""])
  );
  const resolved = Action.resolveAction(state, results, { traitKeys, helperPersonalities, middleFinger });
  // Attitude refills: automatic when only one kind can go up, a choice on the card when both can.
  const next = { ...resolved, result: { ...resolved.result, effects: resolved.result.effects.map(e => {
    if (e.resource !== "attitude") return e;
    const kinds = refillKinds(fromUuidSync(e.actorUuid)?.system?.attitude);
    if (kinds.length === 1) return { ...e, kind: kinds[0] };
    return kinds.length ? { ...e, pending: true } : { ...e, full: true };
  }) } };
  // Spend once-per-run uses and Button Masher turbo right away, before anything else.
  for (const key of needs) await spendTraitUse(roller, key);
  await saveState(message, next);
  await applyEffects(next.result.effects.filter(e => e.resource !== "traitUse" && !e.pending && !e.full));
}

function usesLeft(actor, key) {
  const item = traitItem(actor, key);
  return item ? Math.max(0, usesPerRun(key) - (item.system.used ?? 0)) : 0;
}

async function spendTraitUse(actor, key) {
  const item = traitItem(actor, key);
  if (!item) return;
  await item.update({ "system.used": Math.min(usesPerRun(key), (item.system.used ?? 0) + 1) });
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
/** Refill choices already sent from this client (message id + effect index). */
const REFILLING = new Set();

function bindCard(message, html, state) {
  const card = html.querySelector(".bf-action-card");
  if (!card || !state) return;
  const roller = fromUuidSync(state.rollerUuid);
  const isRoller = !!roller?.isOwner;
  const canHelp = !isRoller && !!game.user.character;
  card.querySelectorAll("[data-roller-only]").forEach(el => { if (!isRoller) el.remove(); });
  card.querySelectorAll("[data-helper-only]").forEach(el => { if (!canHelp) el.remove(); });
  if (!isRoller && !canHelp) card.querySelectorAll("[data-spenders]").forEach(el => el.remove());
  // Re-open the option panels this user had open before the card re-rendered.
  for (const key of OPEN_PANELS.get(message.id) ?? []) card.querySelector(`.bf-opt-panel[data-panel="${key}"]`)?.classList.add("open");
  // Drop Foundry's own message frame: the card is the whole message.
  html.classList.add("bf-chat-card");
  card.querySelectorAll("[data-card-action=remove]").forEach(el => {
    const c = state.contributions.find(x => x.id === el.dataset.id);
    if (!fromUuidSync(c?.poolOwnerUuid)?.isOwner) el.remove();
  });
  // Attitude refill choice: only the refilled character's owner picks; everyone else sees a note.
  card.querySelectorAll("[data-refill-owner]").forEach(el => {
    if (!fromUuidSync(el.dataset.refillOwner)?.isOwner) el.querySelectorAll("button").forEach(b => b.remove());
    else el.querySelector(".bf-refill-wait")?.remove();
  });
  card.querySelectorAll("[data-card-action=answer]").forEach(el => {
    const p = state.problems?.find(x => x.id === el.dataset.id);
    if (!fromUuidSync(p?.targetUuid)?.isOwner) el.remove();
  });
  // Avoid buttons: only for the owner of the actor who pays.
  card.querySelectorAll("[data-card-action=avoid]").forEach(el => {
    if (!fromUuidSync(el.dataset.actor)?.isOwner) el.remove();
  });
  // "Take it for them": players whose character is not the slam's target.
  const mine = game.user.character;
  card.querySelectorAll("[data-card-action=takeSlam]").forEach(el => {
    const p = state.problems?.find(x => x.id === el.dataset.id);
    if (!mine?.isOwner || game.user.isGM || mine.uuid === p?.targetUuid) el.remove();
  });
  if (!isRoller) card.querySelectorAll(".bf-card-open input, .bf-card-open select").forEach(el => { el.disabled = true; });
  // GM: mark a track or move the chase with this roll's outcome.
  const result = card.querySelector(".bf-card-result");
  if (result && state.result) appendTrackControls(result, state.result.outcome);
  card.addEventListener("click", ev => onCardAction(ev, message));
  card.addEventListener("change", ev => onCardChange(ev, message));
}
