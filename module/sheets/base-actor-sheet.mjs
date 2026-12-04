/**
 * Shared behaviour for the system's actor sheets.
 *
 * Array entries (slams, fractures, factions, chronicle) are edited through
 * inputs carrying `data-array`, `data-index` and `data-key` instead of `name`,
 * so each change rewrites the whole array in one clean update.
 *
 * Inputs carrying `data-crew-path` edit the linked crew actor instead of this one
 * (used by the Crew tab on character sheets).
 */
import * as CrewUI from "../apps/crew.mjs";
import { FAME_TIERS, PERKS } from "../rules/crew.mjs";
import { FACTION_MIN, FACTION_MAX } from "../rules/constants.mjs";
import { normalizeSlam } from "../rules/rolls.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

export default class BlastingActorSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["blastingforges", "sheet", "actor"],
    form: { submitOnChange: true },
    window: { resizable: true },
    actions: {
      arrayAdd: BlastingActorSheet.#onArrayAdd,
      arrayRemove: BlastingActorSheet.#onArrayRemove,
      slamDown: BlastingActorSheet.#onSlamDown,
      setCounter: BlastingActorSheet.#onSetCounter,
      crewRaiseFame: function () { return CrewUI.raiseFame(this._crewActor); },
      crewBuyPerk: function () { return CrewUI.buyPerk(this._crewActor); },
      crewAddBrand: function () { return CrewUI.addBrand(this._crewActor); },
      crewRemoveBrand: function (event, target) { return CrewUI.removeBrand(this._crewActor, target.dataset.brand); },
      crewFracture: function () { return CrewUI.takeFracture(this._crewActor); },
      crewEndOfRun: function () { return CrewUI.endOfRun(this._crewActor); },
      crewDeletePerk: BlastingActorSheet.#onDeletePerk,
      toggleEditMode: BlastingActorSheet.#onToggleEditMode,
      crewRemoveMember: function (event, target) { return CrewUI.removeMember(this._crewActor, target.closest("[data-member-uuid]")?.dataset.memberUuid); }
    }
  };

  static async #onDeletePerk(event, target) {
    const crew = this._crewActor;
    const perk = crew?.items.get(target.closest("[data-perk-id]")?.dataset.perkId);
    if (!perk || !crew.isOwner) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.format("BLASTING.Trait.deleteTitle", { name: perk.name }) },
      content: `<p>${game.i18n.localize("BLASTING.CrewUI.deletePerkConfirm")}</p>`,
      rejectClose: false
    });
    if (ok) await perk.delete();
  }

  /** Shared crew context for the crew sheet and the Crew tab of character sheets. */
  static crewContext(crew) {
    const s = crew.system;
    const tier = s.fame.tier;
    return {
      fame: {
        tier,
        label: `BLASTING.FameTier.${tier}`,
        nextCost: s.nextFameCost,
        raiseTooltip: s.nextFameCost === null ? "" : game.i18n.format("BLASTING.CrewUI.raiseFameTip", { cost: s.nextFameCost, name: game.i18n.localize(`BLASTING.FameTier.${Math.min(tier + 1, FAME_TIERS.length - 1)}`) }),
        canRaise: s.nextFameCost !== null && s.style.value >= s.nextFameCost,
        benefits: FAME_TIERS.slice(1, tier + 1).flatMap(t => t.benefits.map(b => `BLASTING.CrewUI.benefit.${b}`)),
        // Benefits are applied when the tier is reached; the star's tooltip keeps them for reference.
        tooltip: [game.i18n.localize(`BLASTING.FameTier.${tier}`),
          ...FAME_TIERS.slice(1, tier + 1).flatMap(t => t.benefits.map(b => "• " + game.i18n.localize(`BLASTING.CrewUI.benefit.${b}`)))].join("<br>"),
        track: FAME_TIERS.map(t => ({ tier: t.tier, reached: t.tier <= tier, label: `BLASTING.FameTier.${t.tier}` }))
      },
      brandList: s.brands.map(b => ({ key: b, name: `BLASTING.Brand.${b}.name`, bonus: `BLASTING.Brand.${b}.bonus` })),
      canAddBrand: s.brands.length < s.brandSlots,
      perks: crew.items.filter(i => i.type === "perk").map(i => ({
        id: i.id, name: i.name, summary: i.system.summary, tier: i.system.tier,
        tierStars: Array.from({ length: i.system.tier ?? 0 }),
        tierLabel: game.i18n.format("BLASTING.CrewUI.perkTier", { tier: i.system.tier, name: game.i18n.localize(`BLASTING.FameTier.${i.system.tier}`) }),
        reroll: !!PERKS[i.system.key]?.reroll
      })),
      fracturesFull: s.fractures.length >= s.fractureSlots,
      factionValues: Object.fromEntries(Array.from({ length: FACTION_MAX - FACTION_MIN + 1 }, (_, i) => {
        const v = FACTION_MIN + i;
        return [String(v), v > 0 ? `+${v}` : String(v)];
      })),
      factions: s.factions.map((f, i) => ({ ...f, index: i, valueKey: String(f.value ?? 0) }))
    };
  }

  /* -------------------------------------------- */
  /*  Edit mode                                   */
  /* -------------------------------------------- */

  /**
   * Edit mode (toggle in the window header). Off: fields marked `data-edit-lock` are disabled
   * and `.bf-edit-only` controls are hidden, so play doesn't change the sheet by accident.
   */
  _editMode = null;

  get editMode() {
    if (this._editMode === null) this._editMode = this._defaultEditMode();
    return this._editMode;
  }

  /** Overridden by subclasses (a brand-new character starts unlocked). */
  _defaultEditMode() { return false; }

  static #onToggleEditMode() {
    this._editMode = !this.editMode;
    this.render();
  }

  async _renderFrame(options) {
    const frame = await super._renderFrame(options);
    if (this.isEditable && this.window?.close) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "header-control icon fa-solid fa-pen-to-square bf-edit-toggle";
      btn.dataset.action = "toggleEditMode";
      this.window.close.before(btn);
    }
    return frame;
  }

  #applyEditMode() {
    const on = this.editMode || !this.isEditable;
    this.element.classList.toggle("bf-edit-off", !on);
    const btn = this.window?.header?.querySelector(".bf-edit-toggle");
    if (btn) {
      btn.classList.toggle("active", this.editMode);
      btn.setAttribute("aria-pressed", String(this.editMode));
      const label = game.i18n.localize(this.editMode ? "BLASTING.SheetUI.lock" : "BLASTING.SheetUI.unlock");
      btn.dataset.tooltip = label;
      btn.setAttribute("aria-label", label);
    }
    if (!on) this.element.querySelectorAll("[data-edit-lock]").forEach(el => { el.disabled = true; });
  }

  /** The document whose arrays/counters a control edits. */
  _targetFor(element) {
    return element.closest("[data-crew-scope]") ? this._crewActor : this.document;
  }

  /** Overridden by the character sheet. */
  get _crewActor() { return null; }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#applyEditMode();
    this.element.querySelectorAll("[data-array]").forEach(input => {
      input.addEventListener("change", this.#onArrayChange.bind(this));
    });
    this.element.querySelectorAll("[data-crew-path]").forEach(input => {
      input.addEventListener("change", this.#onCrewFieldChange.bind(this));
    });
    this.element.querySelectorAll("[data-item-field]").forEach(input => {
      input.addEventListener("change", this.#onItemFieldChange.bind(this));
    });
  }

  /** Inputs with data-item-id + data-item-field edit an embedded item. */
  async #onItemFieldChange(event) {
    event.stopPropagation();
    const input = event.currentTarget;
    const item = this.document.items.get(input.closest("[data-item-id]")?.dataset.itemId);
    if (!item?.isOwner) return;
    await item.update({ [input.dataset.itemField]: BlastingActorSheet._inputValue(input) });
  }

  /** Read a value from an input respecting its type. */
  static _inputValue(input) {
    if (input.type === "checkbox") return input.checked;
    if (input.type === "number" || input.dataset.dtype === "Number") return Number(input.value);
    return input.value;
  }

  async #onArrayChange(event) {
    event.stopPropagation();
    const input = event.currentTarget;
    const target = this._targetFor(input);
    if (!target?.isOwner) return;
    const { array, index, key } = input.dataset;
    const list = foundry.utils.deepClone(foundry.utils.getProperty(target.system, array));
    const i = Number(index);
    foundry.utils.setProperty(list[i], key, BlastingActorSheet._inputValue(input));
    // Typing "super ..." on a slam turns it into a super slam.
    if (array === "slams" && key === "text") list[i] = normalizeSlam(list[i]);
    await target.update({ [`system.${array}`]: list });
  }

  async #onCrewFieldChange(event) {
    event.stopPropagation();
    const input = event.currentTarget;
    const crew = this._crewActor;
    if (!crew?.isOwner) return ui.notifications.warn("BLASTING.Warn.NoCrewPermission", { localize: true });
    await crew.update({ [input.dataset.crewPath]: BlastingActorSheet._inputValue(input) });
  }

  static async #onArrayAdd(event, target) {
    const doc = this._targetFor(target);
    if (!doc?.isOwner) return;
    const array = target.dataset.array;
    const list = foundry.utils.deepClone(foundry.utils.getProperty(doc.system, array));
    const entry = target.dataset.template ? JSON.parse(target.dataset.template) : {};
    list.push(entry);
    await doc.update({ [`system.${array}`]: list });
  }

  static async #onArrayRemove(event, target) {
    const doc = this._targetFor(target);
    if (!doc?.isOwner) return;
    const { array, index } = target.dataset;
    const list = foundry.utils.deepClone(foundry.utils.getProperty(doc.system, array));
    list.splice(Number(index), 1);
    await doc.update({ [`system.${array}`]: list });
  }

  /** The slam's X steps it down: a super slam loses the intensifier first, a plain slam is removed. */
  static async #onSlamDown(event, target) {
    const doc = this._targetFor(target);
    if (!doc?.isOwner) return;
    const index = Number(target.dataset.index);
    const list = foundry.utils.deepClone(doc.system.slams);
    if (!list[index]) return;
    if (list[index].super) list[index].super = false;
    else list.splice(index, 1);
    await doc.update({ "system.slams": list });
  }

  /**
   * Clicking a box on a track (style, trouble, pools) sets the counter.
   * Clicking the current last filled box clears it.
   */
  static async #onSetCounter(event, target) {
    const doc = this._targetFor(target);
    if (!doc?.isOwner) return;
    const path = target.dataset.path;
    const n = Number(target.dataset.value);
    const current = foundry.utils.getProperty(doc, path);
    await doc.update({ [path]: current === n ? n - 1 : n });
  }

  /** Build an array of box descriptors for a track. */
  static track(value, max) {
    return Array.fromRange(max, 1).map(n => ({ n, filled: n <= value }));
  }
}
