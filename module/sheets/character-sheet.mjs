import BlastingActorSheet from "./base-actor-sheet.mjs";
import { createActionCard } from "../chat/action-card.mjs";
import { openTraitPicker, useTrait } from "../apps/traits.mjs";
import * as Lab from "../apps/lab.mjs";
import * as CrewUI from "../apps/crew.mjs";
import { SYSTEM_ID, PERSONALITIES, BRANDS, FACTION_KINDS, COMPONENT_TYPES } from "../rules/constants.mjs";
import { PHASE_TABS } from "../rules/gm.mjs";
import * as Beats from "../apps/beats.mjs";
import { BEATS, ARC_GROUPS, beatsFor, canBuyBeat, isOneTime } from "../rules/beats.mjs";

const T = path => `systems/${SYSTEM_ID}/templates/actor/${path}`;

/** Style shows 8 diamonds; anything above is shown as "+N". */
const STYLE_VISIBLE = 8;

/**
 * Character sheet with a persistent left column and one tab per moment of play.
 * Visual styling is provisional until stage 10 (final UI).
 */
export default class CharacterSheet extends BlastingActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["character"],
    position: { width: 980, height: 720 },
    actions: {
      rollAction: CharacterSheet.#onRollAction,
      addTrait: CharacterSheet.#onAddTrait,
      useTrait: CharacterSheet.#onUseTrait,
      traitUses: CharacterSheet.#onTraitUses,
      editItem: CharacterSheet.#onEditItem,
      deleteItem: CharacterSheet.#onDeleteItem,
      addSignature: CharacterSheet.#onAddSignature,
      installMod: CharacterSheet.#onInstallMod,
      uninstallMod: CharacterSheet.#onUninstallMod,
      activateMod: CharacterSheet.#onActivateMod,
      exchangeComponents: CharacterSheet.#onExchange,
      addGear: CharacterSheet.#onAddGear,
      contributeStyle: CharacterSheet.#onContributeStyle,
      buyBeat: function (event, target) { return Beats.buyBeat(this.document, target.dataset.beat); },
      beatTab: CharacterSheet.#onBeatTab,
      forgetBeat: function (event, target) { return Beats.forgetBeat(this.document, target.dataset.beat); },
      rollEpilogue: function () { return Beats.rollEpilogue(this.document); } // kept for macros; the button lives in the GM HUD
    }
  };

  static #onAddSignature() { return Lab.openSignaturePicker(this.document); }
  /** Extra component roll outside the beat: GM only (rewards like Swag, fixes). */
  /** Switch the beat category without a full render. */
  static #onBeatTab(event, target) {
    const id = target.dataset.group;
    this._beatTab = id;
    const root = target.closest(".bf-beat-shop");
    root?.querySelectorAll("[data-group]").forEach(el => el.classList.toggle("active", el.dataset.group === id));
  }

  static #onExchange() { return Lab.exchange(this.document); }
  static #onAddGear() { return Lab.openGearPicker(this.document); }
  static #onContributeStyle() { return CrewUI.contributeStyle(this.document); }

  static #onInstallMod(event, target) {
    const sig = this.#item(target);
    if (sig) return Lab.openModInstaller(this.document, sig);
  }

  static #onUninstallMod(event, target) {
    const mod = this.#item(target);
    if (mod) return Lab.uninstallMod(this.document, mod);
  }

  static #onActivateMod(event, target) {
    const mod = this.#item(target);
    if (mod) return Lab.activateMod(this.document, mod, target.dataset.modAction);
  }

  #item(target) {
    return this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static async #onAddTrait() {
    await openTraitPicker(this.document);
  }

  static async #onUseTrait(event, target) {
    const item = this.#item(target);
    if (item) await useTrait(this.document, item);
  }

  /** Pips show uses left: clicking sets how many remain (clicking the last one spends it). */
  static async #onTraitUses(event, target) {
    const item = this.#item(target);
    if (!item?.isOwner) return;
    const n = Number(target.dataset.value);
    const left = item.system.usesLeft === n ? n - 1 : n;
    await item.update({ "system.used": item.system.usesMax - left });
  }

  static #onEditItem(event, target) {
    this.#item(target)?.sheet.render(true);
  }

  static async #onDeleteItem(event, target) {
    const item = this.#item(target);
    if (!item?.isOwner) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.format("BLASTING.Trait.deleteTitle", { name: item.name }) },
      content: `<p>${game.i18n.localize("BLASTING.Trait.deleteConfirm")}</p>`,
      rejectClose: false
    });
    if (ok) await item.delete();
  }

  /** Open a live action card in the chat. data-trick="true" starts it as a trick. */
  static async #onRollAction(event, target) {
    await createActionCard(this.document, { isTrick: target.dataset.trick === "true" });
  }

  /** How long the roll blob must be held to start the card as a "Check it!" trick. */
  static HOLD_MS = 1500;

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#wireRollBlob(this.element.querySelector(".bf-roll-blob"));
  }

  /**
   * The roll blob: a click opens the action card; holding it for HOLD_MS charges it
   * (it grows, a "Check it!" shout floats up) and releasing then opens the card as a trick.
   * Sliding off the button while holding cancels without rolling.
   */
  #wireRollBlob(blob) {
    if (!blob) return;
    let timer = null;
    let charged = false;
    let pressed = false;
    const tooltip = blob.dataset.tooltip;
    const reset = () => {
      clearTimeout(timer);
      pressed = charged = false;
      blob.classList.remove("charging", "charged");
      if (tooltip) blob.dataset.tooltip = tooltip;
    };
    const shout = () => {
      const el = document.createElement("span");
      el.className = "bf-shout";
      el.textContent = game.i18n.localize("BLASTING.Card.checkIt");
      blob.append(el);
      el.addEventListener("animationend", () => el.remove());
    };
    blob.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      reset();
      pressed = true;
      event.preventDefault(); // no focus ring from the press
      // Hide the tooltip while the button is held.
      delete blob.dataset.tooltip;
      game.tooltip?.deactivate?.();
      blob.setPointerCapture?.(event.pointerId);
      blob.classList.add("charging");
      timer = setTimeout(() => { charged = true; blob.classList.add("charged"); shout(); }, CharacterSheet.HOLD_MS);
    });
    blob.addEventListener("pointerup", event => {
      if (!pressed) return;
      const isTrick = charged;
      const inside = blob.contains(document.elementFromPoint(event.clientX, event.clientY));
      reset();
      if (inside || isTrick) createActionCard(this.document, { isTrick });
    });
    blob.addEventListener("pointercancel", reset);
    // Keyboard (Enter/Space) still rolls a plain action.
    blob.addEventListener("click", event => {
      if (event.detail === 0) createActionCard(this.document, { isTrick: false });
    });
  }

  static PARTS = {
    sidebar: { template: T("parts/sidebar.hbs"), scrollable: [".bf-sidebar-scroll"] },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    main: { template: T("character/main.hbs"), scrollable: [""] },
    crew: { template: T("character/crew.hbs"), scrollable: [""] },
    lab: { template: T("character/lab.hbs"), scrollable: [""] },
    growth: { template: T("character/growth.hbs"), scrollable: [""] },
    backpack: { template: T("character/backpack.hbs"), scrollable: [""] }
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "main" }, { id: "crew" }, { id: "lab" }, { id: "growth" }, { id: "backpack" }
      ],
      initial: "main",
      labelPrefix: "BLASTING.Tabs"
    }
  };

  constructor(options = {}) {
    super(options);
    // Open on the tab that fits the current phase; every tab stays navigable.
    const phase = game.settings.get(SYSTEM_ID, "phase");
    if (PHASE_TABS[phase]) this.tabGroups.primary = PHASE_TABS[phase];
  }

  get _crewActor() {
    return this.document.crew;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const system = actor.system;
    const crew = this._crewActor;

    Object.assign(context, {
      system,
      tabs: this._prepareTabs("primary"),
      personalityChoices: Object.fromEntries(
        Object.keys(PERSONALITIES).map(k => [k, `BLASTING.Personality.${k}.name`])
      ),
      personalityKey: system.personality,
      detailKeys: ["look", "family", "bond", "vibes", "board", "raygun"],
      isChill: system.personality === "chill",
      style: {
        boxes: BlastingActorSheet.track(Math.min(system.style.value, STYLE_VISIBLE), STYLE_VISIBLE),
        overflow: Math.max(0, system.style.value - STYLE_VISIBLE)
      },
      trouble: BlastingActorSheet.track(system.trouble.value, system.trouble.max),
      attitude: {
        boost: BlastingActorSheet.track(system.attitude.boost.value, system.attitude.boost.max),
        kick: BlastingActorSheet.track(system.attitude.kick.value, system.attitude.kick.max)
      },
      turbo: {
        boost: BlastingActorSheet.track(system.turbo.boost.value, system.turbo.boost.max),
        kick: BlastingActorSheet.track(system.turbo.kick.value, system.turbo.kick.max)
      },
      slamsFull: system.slams.length >= system.slamSlots,
      chronicle: system.chronicle.map((e, i) => ({ ...e, index: i, isLegacy: e.kind === "legacy" })),
      components: COMPONENT_TYPES.map(c => ({ key: c, value: system.components[c] })),
      crewChoices: Object.fromEntries(
        game.actors.filter(a => a.type === "crew" && a.testUserPermission(game.user, "LIMITED"))
          .map(a => [a.uuid, a.name])
      ),
      crew: crew ? this.#prepareCrew(crew) : null,
      lab: this.#prepareLab(actor),
      beats: this.#prepareBeats(actor),
      items: {
        traits: actor.items.filter(i => i.type === "trait").map(i => this.#prepareTrait(i, system.personality)),
        signatures: actor.items.filter(i => i.type === "signature"),
        mods: actor.items.filter(i => i.type === "mod"),
        gear: actor.items.filter(i => i.type === "gear").map(i => ({
          id: i.id, name: i.name, img: i.img, system: i.system,
          nopeLabel: i.system.nope ? game.i18n.format("BLASTING.Lab.nopeTag", { kind: game.i18n.localize(`BLASTING.SlamKind.${i.system.nope}`) }) : null,
          avoidLabel: i.system.avoid ? game.i18n.format("BLASTING.Lab.avoidTag", {
            kind: game.i18n.localize(`BLASTING.SlamKind.${i.system.avoid.kind}`),
            cost: game.i18n.localize(i.system.avoid.singleUse ? "BLASTING.Lab.singleUse" : "BLASTING.Lab.oncePerLab")
          }) : null
        })),
        beats: actor.items.filter(i => i.type === "beat")
      }
    });
    return context;
  }

  #prepareTrait(item, personality) {
    const s = item.system;
    return {
      id: item.id,
      name: item.name,
      img: item.img,
      key: s.key,
      summary: s.summary,
      specialty: s.specialty,
      hasSpecialty: s.hasSpecialty,
      offPersonality: !!(personality && s.personality && s.personality !== personality),
      personalityLabel: s.personality ? `BLASTING.Personality.${s.personality}.name` : null,
      modeLabel: `BLASTING.Trait.mode.${s.mode}`,
      later: s.later ? `BLASTING.Trait.later.${s.later}` : null,
      // Filled pips are uses still available, like the boost/kick pools.
      uses: s.usesMax ? Array.fromRange(s.usesMax, 1).map(n => ({ n, available: n <= s.usesLeft })) : null,
      allSpent: s.usesMax > 0 && s.usesLeft <= 0,
      canUse: s.mode === "sheet" && s.usesLeft > 0
    };
  }

  /** Beats that come from elsewhere in the book (signature, map): listed apart as quick buys. */
  static EXTRA_BEATS = ["inTheLab", "portalDiscovery"];

  /** A character without a personality is still being made: start unlocked. */
  _defaultEditMode() { return !this.document.system.personality; }

  /** Selected beat category on the Growth tab (kept across renders). */
  _beatTab = null;

  /**
   * The beat shop on the Growth tab: a menu of categories (arcs, beats, extras) and the beats of each,
   * with price, state and why one can't be bought. A category with nothing to buy shows dimmed.
   */
  #prepareBeats(actor) {
    const state = Beats.beatState(actor);
    const unlocked = Beats.canBuyBeatsNow();
    const groups = beatsFor(state.personality);
    const extras = CharacterSheet.EXTRA_BEATS;
    const beat = key => {
      const b = BEATS[key];
      const check = canBuyBeat(key, state);
      const bought = isOneTime(key) && state.bought.includes(key);
      return {
        key,
        name: `BLASTING.Beat.${key}.name`,
        summary: `BLASTING.Beat.${key}.summary`,
        cost: b.cost,
        isStyle: b.currency === "style",
        bought,
        canBuy: unlocked && check.ok,
        reason: check.ok ? (unlocked ? "" : "BLASTING.BeatUI.lockedByPhase") : `BLASTING.BeatUI.reason.${check.reason}`
      };
    };
    const crewStyle = this._crewActor?.system.style?.value;
    const group = g => {
      const beats = groups[g].filter(k => !extras.includes(k)).map(beat);
      return {
        id: g,
        label: g === "personality" && state.personality
          ? game.i18n.format("BLASTING.BeatUI.group.personalityOf", { name: game.i18n.localize(`BLASTING.Personality.${state.personality}.name`) })
          : `BLASTING.BeatUI.group.${g}`,
        isArc: ARC_GROUPS.includes(g),
        isTrait: g === "trait",
        arcDone: state.arcsThisDowntime.includes(g),
        showCrewStyle: g === "crew" && crewStyle != null,
        crewStyle,
        beats,
        any: beats.some(b => b.canBuy)
      };
    };
    const arcs = ["personality", "family", "angst"].filter(g => groups[g].length).map(group);
    const others = ["trait", "crew", "other"].filter(g => groups[g].length).map(group);
    const all = [...arcs, ...others];
    if (!all.some(g => g.id === this._beatTab)) this._beatTab = (all.find(g => g.any) ?? all[0])?.id ?? null;
    for (const g of all) g.active = g.id === this._beatTab;
    return {
      unlocked,
      isGM: game.user.isGM,
      arcs,
      others,
      groups: all,
      extras: extras.filter(k => BEATS[k]).map(beat)
    };
  }

  #prepareLab(actor) {
    const signatures = actor.items.filter(i => i.type === "signature");
    const mods = actor.items.filter(i => i.type === "mod" && i.system.installed);
    const kindLabel = kind => game.i18n.localize(`BLASTING.SlamKind.${kind}`);
    return {
      canTinker: Lab.canTinkerNow(actor),
      canAddSignature: signatures.length < actor.system.signatureSlots,
      signatures: signatures.map(sig => {
        // Mods without a valid signature (e.g. dropped in by hand) show on the first one.
        const own = mods.filter(m => m.system.signatureId === sig.id
          || (sig === signatures[0] && !signatures.some(s => s.id === m.system.signatureId)));
        return {
          id: sig.id, name: sig.name, img: sig.img,
          function: sig.system.function, looks: sig.system.looks,
          secondary: sig.system.secondary,
          nopeLabel: sig.system.nope ? `BLASTING.Lab.nope.${sig.system.nope}` : null,
          freeMod: !sig.system.startingModTaken && !sig.system.secondary,
          canAddMod: (!sig.system.secondary || own.length < 1)
            && ((!sig.system.startingModTaken && !sig.system.secondary) || Lab.labOpen(actor)),
          labClosed: (!sig.system.secondary || own.length < 1)
            && !((!sig.system.startingModTaken && !sig.system.secondary) || Lab.labOpen(actor)),
          mods: own.map(m => ({
            id: m.id, name: m.name, summary: m.system.summary,
            universal: m.system.universal, kitbashed: m.system.kitbashed, spent: m.system.spent,
            oncePerLab: !!m.system.avoid?.oncePerLab,
            avoidLabel: m.system.avoid ? game.i18n.format("BLASTING.Lab.avoidTag", {
              kind: kindLabel(m.system.avoid.kind),
              cost: m.system.avoid.turbo ? game.i18n.format("BLASTING.Lab.turboCost", { n: m.system.avoid.turbo }) : game.i18n.localize("BLASTING.Lab.oncePerLab")
            }) : null,
            actions: m.system.actions.map(a => ({
              id: a.id,
              label: game.i18n.format("BLASTING.Lab.activate", {
                name: game.i18n.localize(`BLASTING.Mod.${m.system.key}.${a.id === "activate" ? "name" : a.id}`),
                cost: a.turbo ? game.i18n.format("BLASTING.Lab.turboCost", { n: a.turbo }) : game.i18n.localize("BLASTING.Lab.noCost")
              })
            }))
          }))
        };
      })
    };
  }

  #prepareCrew(crew) {
    const s = crew.system;
    return {
      actor: crew,
      system: s,
      canEdit: crew.isOwner,
      hype: {
        boost: BlastingActorSheet.track(s.hype.boost.value, s.hype.boost.max),
        kick: BlastingActorSheet.track(s.hype.kick.value, s.hype.kick.max)
      },
      brandChoices: Object.fromEntries(BRANDS.map(b => [b, `BLASTING.Brand.${b}.name`])),
      brands: s.brands.map(b => ({ key: b })),
      factionKinds: Object.fromEntries(FACTION_KINDS.map(k => [k, `BLASTING.FactionKind.${k}`])),
      fractures: s.fractures.map((f, i) => ({ ...f, index: i })),
      members: s.members.map(m => ({ name: m.name, img: m.img, uuid: m.uuid })),
      ...BlastingActorSheet.crewContext(crew)
    };
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (partId in context.tabs) context.tab = context.tabs[partId];
    return context;
  }
}
