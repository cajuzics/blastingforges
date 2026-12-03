import { SYSTEM_ID } from "../rules/constants.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/**
 * Generic item sheet: renders every schema field of the item's system data.
 * Dedicated sheets per item type arrive in later stages.
 */
export default class BlastingItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["blastingforges", "sheet", "item"],
    position: { width: 480, height: 520 },
    form: { submitOnChange: true },
    window: { resizable: true }
  };

  static PARTS = {
    body: { template: `systems/${SYSTEM_ID}/templates/item/item-sheet.hbs`, scrollable: [""] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.document;
    context.item = item;
    context.system = item.system;
    context.fields = item.system.schema.fields;
    context.flatFields = this.#flatten(item.system.schema.fields, item.system, "system");
    return context;
  }

  /** Flatten nested schema fields into [{field, value, name}] for a generic form. */
  #flatten(fields, source, prefix) {
    const out = [];
    for (const [key, field] of Object.entries(fields)) {
      const name = `${prefix}.${key}`;
      if (field instanceof foundry.data.fields.SchemaField) {
        out.push(...this.#flatten(field.fields, source?.[key], name));
      } else {
        out.push({ field, value: source?.[key], name });
      }
    }
    return out;
  }
}
