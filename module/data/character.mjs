import { counter, boostKickPool } from "./fields.mjs";
import {
  TROUBLE_MAX, BASE_SLAM_SLOTS, PERSONALITIES, COMPONENT_TYPES
} from "../rules/constants.mjs";
import { bonusSlamSlots } from "../rules/traits.mjs";
import { turboMax, signatureSlots } from "../rules/devices.mjs";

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
      /** Downtime beats: one-time beats bought, arcs advanced this downtime, Diligent's bonus used. */
      beats: new SchemaField({
        bought: new ArrayField(new StringField()),
        arcsThisDowntime: new ArrayField(new StringField()),
        diligentUsed: new BooleanField({ initial: false }),
        /** Did In the Lab happen this downtime? Installing mods (beyond the free starting one) needs it. */
        labThisDowntime: new BooleanField({ initial: false })
      }),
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

    // Embedded items are prepared before the actor's derived data.
    const items = this.parent?.items ?? [];
    this.traitKeys = items.filter(i => i.type === "trait").map(i => i.system.key).filter(Boolean);
    // Turbo: base + Stabilizer (+1 boost) / Power Cell (+1 kick), shared by every signature.
    const installed = items.filter(i => i.type === "mod" && i.system.installed).map(i => i.system.key);
    const turbo = turboMax(installed);
    this.turbo.boost.max = turbo.boost;
    this.turbo.kick.max = turbo.kick;
    this.signatureSlots = signatureSlots(this.traitKeys);

    this.trouble.max = TROUBLE_MAX;
    this.trouble.empty = TROUBLE_MAX - this.trouble.value;
    this.slamSlots = BASE_SLAM_SLOTS + this.bonusSlamSlots + bonusSlamSlots(this.traitKeys);

    this.legacy = this.chronicle.filter(e => e.kind === "legacy").length;
    this.doom = this.chronicle.filter(e => e.kind === "doom").length;
  }
}
