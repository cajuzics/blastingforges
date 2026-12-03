import { counter, boostKickPool } from "./fields.mjs";
import {
  TROUBLE_MAX, BASE_SLAM_SLOTS, PERSONALITIES, BASE_TURBO, COMPONENT_TYPES
} from "../rules/constants.mjs";
import { bonusSlamSlots } from "../rules/traits.mjs";

const {
  SchemaField, StringField, BooleanField, ArrayField, HTMLField,
  DocumentUUIDField, NumberField, ObjectField
} = foundry.data.fields;

/**
 * Data model for a player character (a slugblaster).
 */
export default class CharacterData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Character"];

  static defineSchema() {
    return {
      details: new SchemaField({
        look: new StringField({ initial: "" }),
        family: new StringField({ initial: "" }),
        bond: new StringField({ initial: "" }),
        vibes: new StringField({ initial: "" }),
        stickers: new StringField({ initial: "" }),
        board: new StringField({ initial: "" }),
        raygun: new StringField({ initial: "" })
      }),
      personality: new StringField({
        required: true, blank: true, initial: "",
        choices: () => ["", ...Object.keys(PERSONALITIES)]
      }),
      crew: new DocumentUUIDField({ type: "Actor", nullable: true, initial: null }),
      attitude: boostKickPool(),
      turbo: boostKickPool(),
      trouble: new SchemaField({ value: counter({ max: TROUBLE_MAX }) }),
      style: new SchemaField({ value: counter() }),
      slams: new ArrayField(new SchemaField({
        text: new StringField({ initial: "" }),
        super: new BooleanField({ initial: false })
      })),
      bonusSlamSlots: counter(),
      /** Legacy and doom in the order they were earned (stars and skulls). */
      chronicle: new ArrayField(new SchemaField({
        kind: new StringField({ required: true, choices: ["legacy", "doom"], initial: "legacy" }),
        text: new StringField({ initial: "" }),
        earnedAt: new NumberField({ integer: true, initial: () => Date.now() })
      })),
      components: new SchemaField(Object.fromEntries(
        COMPONENT_TYPES.map(c => [c, counter()])
      )),
      /** Once-per-run uses spent, keyed by trait or ability id. Reset on refresh. */
      perRunUses: new ObjectField(),
      notes: new HTMLField({ initial: "" })
    };
  }

  /** Derived maxima and convenience values. */
  prepareDerivedData() {
    const p = PERSONALITIES[this.personality];
    this.attitude.boost.max = p?.boost ?? 0;
    this.attitude.kick.max = p?.kick ?? 0;
    this.attitude.permanentDice = p?.permanentDice ?? 0;

    // Turbo maxima will include Stabilizer / Power Cell mods once signatures exist (stage 5).
    this.turbo.boost.max = BASE_TURBO.boost;
    this.turbo.kick.max = BASE_TURBO.kick;

    this.trouble.max = TROUBLE_MAX;
    this.trouble.empty = TROUBLE_MAX - this.trouble.value;
    // Embedded items are prepared before the actor's derived data.
    this.traitKeys = (this.parent?.items ?? []).filter(i => i.type === "trait").map(i => i.system.key).filter(Boolean);
    this.slamSlots = BASE_SLAM_SLOTS + this.bonusSlamSlots + bonusSlamSlots(this.traitKeys);

    this.legacy = this.chronicle.filter(e => e.kind === "legacy").length;
    this.doom = this.chronicle.filter(e => e.kind === "doom").length;
  }
}
