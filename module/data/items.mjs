/**
 * Item data models. Stage 1 defines the shapes; behaviour arrives in later stages.
 */
import { COMPONENT_TYPES, PERSONALITIES } from "../rules/constants.mjs";
import { counter } from "./fields.mjs";
import { TRAITS, usesPerRun } from "../rules/traits.mjs";
import { SIGNATURES, MODS, GEAR } from "../rules/devices.mjs";

const { SchemaField, StringField, BooleanField, HTMLField, NumberField } = foundry.data.fields;

/** Summary text only: the full book text lives in a separate private module. */
function baseSchema() {
  return {
    key: new StringField({ initial: "" }),
    summary: new HTMLField({ initial: "" })
  };
}

function componentCost() {
  return new SchemaField(Object.fromEntries(COMPONENT_TYPES.map(c => [c, counter()])));
}

export class TraitData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Item"];
  static defineSchema() {
    return {
      ...baseSchema(),
      personality: new StringField({ blank: true, initial: "", choices: () => ["", ...Object.keys(PERSONALITIES)] }),
      /** Free text for Talent-style traits ("You've always been amazing at ___"). */
      specialty: new StringField({ initial: "" }),
      /** Uses spent this run (Technobabble, Pep Talk, Middle Finger, Lucky). Reset on refresh. */
      used: counter()
    };
  }

  prepareDerivedData() {
    const def = TRAITS[this.key];
    this.mode = def?.mode ?? "passive";
    this.usesMax = usesPerRun(this.key);
    this.usesLeft = Math.max(0, this.usesMax - this.used);
    this.hasSpecialty = !!def?.specialty;
    this.later = def?.later ?? null;
  }
}

export class SignatureData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Item"];
  static defineSchema() {
    return {
      ...baseSchema(),
      function: new HTMLField({ initial: "" }),
      looks: new StringField({ initial: "" }),
      /** Power User's second signature: shares the turbo pool, room for one mod. */
      secondary: new BooleanField({ initial: false }),
      /** The free starting mod was already picked. */
      startingModTaken: new BooleanField({ initial: false })
    };
  }

  prepareDerivedData() {
    this.nope = SIGNATURES[this.key]?.nope ?? null;
  }
}

export class ModData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Item"];
  static defineSchema() {
    return {
      ...baseSchema(),
      cost: componentCost(),
      universal: new BooleanField({ initial: false }),
      installed: new BooleanField({ initial: false }),
      /** Id of the signature item this mod is installed on. */
      signatureId: new StringField({ initial: "" }),
      kitbashed: new BooleanField({ initial: false }),
      /** Once-per-lab mods (Ablatine Plates) already used. Reset by In the Lab. */
      spent: new BooleanField({ initial: false })
    };
  }

  prepareDerivedData() {
    const def = MODS[this.key];
    this.avoid = def?.avoid ?? null;
    this.actions = def?.actions ?? [];
    this.turboBonus = def?.turbo ?? null;
  }
}

export class GearData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Item"];
  static defineSchema() {
    return {
      ...baseSchema(),
      cost: componentCost(),
      uses: new SchemaField({ value: counter(), max: counter() }),
      /** Avoid-a-slam gear already used (3D-Printed Ablatine until In the Lab, Slam Patch for good). */
      spent: new BooleanField({ initial: false })
    };
  }

  prepareDerivedData() {
    const def = GEAR[this.key];
    this.avoid = def?.avoid ?? null;
    this.nope = def?.nope ?? null;
  }
}

export class BeatData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Item"];
  static defineSchema() {
    return {
      ...baseSchema(),
      group: new StringField({ initial: "other" }),
      arc: new StringField({ initial: "" }),
      order: new NumberField({ integer: true, initial: 0 }),
      currency: new StringField({ choices: ["style", "trouble"], initial: "style" }),
      cost: counter()
    };
  }
}

export class PerkData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["BLASTING.Item"];
  static defineSchema() {
    return {
      ...baseSchema(),
      tier: counter({ max: 5 }),
      cost: counter()
    };
  }
}
