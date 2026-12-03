import BlastingActorSheet from "./base-actor-sheet.mjs";
import { createActionCard } from "../chat/action-card.mjs";
import { openTraitPicker, useTrait } from "../apps/traits.mjs";
import { SYSTEM_ID, PERSONALITIES, BRANDS, FACTION_KINDS, COMPONENT_TYPES } from "../rules/constants.mjs";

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
      deleteItem: CharacterSheet.#onDeleteItem
    }
  };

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

  static PARTS = {
    sidebar: { template: T("parts/sidebar.hbs") },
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
      items: {
        traits: actor.items.filter(i => i.type === "trait").map(i => this.#prepareTrait(i, system.personality)),
        signatures: actor.items.filter(i => i.type === "signature"),
        mods: actor.items.filter(i => i.type === "mod"),
        gear: actor.items.filter(i => i.type === "gear"),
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
      factions: s.factions.map((f, i) => ({ ...f, index: i })),
      fractures: s.fractures.map((f, i) => ({ ...f, index: i })),
      members: s.members.map(m => ({ name: m.name, img: m.img, uuid: m.uuid }))
    };
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (partId in context.tabs) context.tab = context.tabs[partId];
    return context;
  }
}
