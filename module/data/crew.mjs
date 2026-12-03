import { counter, boostKickPool } from "./fields.mjs";
import {
  BRANDS, BASE_FRACTURE_SLOTS, FACTION_KINDS, FACTION_MIN, FACTION_MAX
} from "../rules/constants.mjs";
import { hypeMax, brandSlots, nextTierCost } from "../rules/crew.mjs";

const { SchemaField, StringField, BooleanField, ArrayField, HTMLField, NumberField } = foundry.data.fields;

/**
 * Data model for the crew: the shared sheet every member mirrors in their Crew tab.
 */
export default class CrewData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Crew"];

  static defineSchema() {
    return {
      motto: new StringField({ initial: "" }),
      brands: new ArrayField(new StringField({ choices: BRANDS })),
      hangout: new StringField({ initial: "" }),
      hype: boostKickPool(),
      style: new SchemaField({ value: counter() }),
      fame: new SchemaField({ tier: counter({ max: 5 }) }),
      fractures: new ArrayField(new SchemaField({ text: new StringField({ initial: "" }) })),
      bonusFractureSlots: counter(),
      bonusHype: new SchemaField({ boost: counter(), kick: counter() }),
      factions: new ArrayField(new SchemaField({
        name: new StringField({ required: true, initial: "" }),
        kind: new StringField({ choices: FACTION_KINDS, initial: "crew" }),
        value: new NumberField({ integer: true, min: FACTION_MIN, max: FACTION_MAX, initial: 0 }),
        unstable: new BooleanField({ initial: false })
      })),
      notes: new HTMLField({ initial: "" })
    };
  }

  prepareDerivedData() {
    const hype = hypeMax(this.bonusHype);
    this.hype.boost.max = hype.boost;
    this.hype.kick.max = hype.kick;
    this.fractureSlots = BASE_FRACTURE_SLOTS + this.bonusFractureSlots;
    this.brandSlots = brandSlots(this.fame.tier);
    this.nextFameCost = nextTierCost(this.fame.tier);
    this.perkKeys = (this.parent?.items ?? []).filter(i => i.type === "perk").map(i => i.system.key);
  }

  /** Characters whose `crew` field points at this crew. */
  get members() {
    const uuid = this.parent.uuid;
    return game.actors.filter(a => a.type === "character" && a.system.crew === uuid);
  }
}
