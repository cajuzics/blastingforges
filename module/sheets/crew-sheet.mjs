import BlastingActorSheet from "./base-actor-sheet.mjs";
import { SYSTEM_ID, BRANDS, FACTION_KINDS } from "../rules/constants.mjs";

/**
 * The crew's own sheet. It shows the same content as the Crew tab on every member's sheet,
 * since both edit the same actor.
 */
export default class CrewSheet extends BlastingActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["crew"],
    position: { width: 760, height: 680 }
  };

  static PARTS = {
    body: { template: `systems/${SYSTEM_ID}/templates/actor/crew-sheet.hbs`, scrollable: [""] }
  };

  get _crewActor() {
    return this.document;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const s = this.document.system;
    context.crew = {
      actor: this.document,
      system: s,
      canEdit: this.document.isOwner,
      hype: {
        boost: BlastingActorSheet.track(s.hype.boost.value, s.hype.boost.max),
        kick: BlastingActorSheet.track(s.hype.kick.value, s.hype.kick.max)
      },
      brandChoices: Object.fromEntries(BRANDS.map(b => [b, `BLASTING.Brand.${b}.name`])),
      factionKinds: Object.fromEntries(FACTION_KINDS.map(k => [k, `BLASTING.FactionKind.${k}`])),
      factions: s.factions.map((f, i) => ({ ...f, index: i })),
      fractures: s.fractures.map((f, i) => ({ ...f, index: i })),
      members: s.members.map(m => ({ name: m.name, img: m.img, uuid: m.uuid })),
      ...BlastingActorSheet.crewContext(this.document)
    };
    context.isCrewSheet = true;
    return context;
  }
}
