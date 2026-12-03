import BlastingActorSheet from "./base-actor-sheet.mjs";
import { createActionCard } from "../chat/action-card.mjs";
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
      rollAction: CharacterSheet.#onRollAction
    }
  };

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
        traits: actor.items.filter(i => i.type === "trait"),
        signatures: actor.items.filter(i => i.type === "signature"),
        mods: actor.items.filter(i => i.type === "mod"),
        gear: actor.items.filter(i => i.type === "gear"),
        beats: actor.items.filter(i => i.type === "beat")
      }
    });
    return context;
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
