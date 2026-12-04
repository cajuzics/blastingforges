/**
 * The HUD at the top of the screen: current phase, bite, tracks and the chase.
 * The GM drives it; players see the same thing read-only (hidden tracks stay hidden).
 */
import { SYSTEM_ID, PHASES } from "../rules/constants.mjs";
import * as GM from "../rules/gm.mjs";
import * as Tracks from "./tracks.mjs";
import * as Phases from "./phases.mjs";
import { adjustBite } from "../chat/effects.mjs";
import { requestDisasterRolls } from "../chat/disaster-card.mjs";
import { rollCrewEvent, seasonEpilogue } from "./beats.mjs";
import { openMap } from "./multiverse.mjs";
import { awardComponents } from "./lab.mjs";
import { openGmSlamDialog } from "../chat/action-card.mjs";

const firstCrew = () => game.actors.find(a => a.type === "crew") ?? null;

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = key => game.i18n.localize(key);

const PHASE_ICONS = { run: "fa-person-snowboarding", disaster: "fa-skull", cleanup: "fa-broom", downtime: "fa-house" };

function boxes(track) {
  return Array.from({ length: track.size }, (_, i) => ({ index: i, value: i + 1, marked: i < track.value }));
}

export default class GmHud extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "bf-gm-hud",
    classes: ["blastingforges", "bf-hud"],
    tag: "aside",
    window: { frame: false, positioned: false },
    actions: {
      setPhase: GmHud.#onSetPhase,
      nextPhase: () => Phases.setPhase(GM.nextPhase(Phases.currentPhase())),
      toggleLock: () => Phases.toggleLock(),
      toggleCollapse: GmHud.#onToggleCollapse,
      openMap: () => openMap(),
      bite: (event, target) => adjustBite(Number(target.dataset.delta)),
      refresh: () => Phases.refresh(),
      cleanup: () => Phases.cleanup(),
      disaster: () => requestDisasterRolls(),
      opportunity: () => rollCrewEvent("opportunity", firstCrew()),
      challenge: () => rollCrewEvent("challenge", firstCrew()),
      epilogue: () => seasonEpilogue(),
      awardComponents: () => awardComponents(),
      giveSlam: () => openGmSlamDialog(),
      addTrack: GmHud.#onAddTrack,
      trackBox: GmHud.#onTrackBox,
      trackMark: (event, target) => Tracks.markTrackById(GmHud.#trackId(target), Number(target.dataset.delta)),
      trackVisible: GmHud.#onTrackVisible,
      trackEdit: GmHud.#onTrackEdit,
      trackDelete: (event, target) => Tracks.deleteTrack(GmHud.#trackId(target)),
      startChase: GmHud.#onStartChase,
      chaseCross: (event, target) => Tracks.crossCheckpoint(target.dataset.outcome),
      chaseDanger: (event, target) => Tracks.markChaseDanger(Number(target.dataset.delta)),
      chaseAddCheckpoint: () => Tracks.addCheckpoint(),
      chaseLabel: GmHud.#onChaseLabel,
      chaseEnd: () => Tracks.endChase()
    }
  };

  static PARTS = {
    hud: { template: `systems/${SYSTEM_ID}/templates/hud/gm-hud.hbs` }
  };

  /**
   * Collapsed state for this session. The GM always starts compact; players keep their last choice.
   * After a while without touching the HUD, the GM's HUD folds back up.
   */
  collapsed = game.user.isGM ? true : game.settings.get(SYSTEM_ID, "hudCollapsed");
  #idleTimer = null;

  static IDLE_MS = 2 * 60 * 1000;

  #resetIdle() {
    clearTimeout(this.#idleTimer);
    if (!game.user.isGM || this.collapsed) return;
    this.#idleTimer = setTimeout(() => { this.collapsed = true; this.render(); }, GmHud.IDLE_MS);
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("pointerdown", () => this.#resetIdle());
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#resetIdle();
  }

  async _prepareContext(options) {
    const isGM = game.user.isGM;
    const phase = Phases.currentPhase();
    const tracks = Tracks.getTracks()
      .filter(t => isGM || t.visible)
      .map(t => ({ ...t, boxes: boxes(t), full: GM.isFull(t), kindLabel: `BLASTING.Tracks.kind.${t.kind}` }));
    const chase = Tracks.getChase();
    let chaseContext = null;
    if (chase) {
      const status = GM.chaseStatus(chase);
      chaseContext = {
        ...chase,
        status,
        nextIndex: chase.checkpoints.findIndex(c => !c.crossed),
        checkpoints: chase.checkpoints.map((c, i) => ({ ...c, index: i, number: i + 1 })),
        dangerBoxes: boxes(chase.danger),
        resultLabel: chase.result ? `BLASTING.Chase.${chase.result}` : null
      };
    }
    return {
      isGM,
      collapsed: this.collapsed,
      phase,
      phaseLabel: `BLASTING.Phase.${phase}`,
      phases: PHASES.map(p => ({ id: p, label: `BLASTING.Phase.${p}`, icon: PHASE_ICONS[p], active: p === phase })),
      nextPhaseLabel: `BLASTING.Phase.${GM.nextPhase(phase)}`,
      locked: game.settings.get(SYSTEM_ID, "lockByPhase"),
      isDowntime: phase === "downtime",
      useBite: game.settings.get(SYSTEM_ID, "useBite"),
      bite: game.settings.get(SYSTEM_ID, "bite"),
      tracks,
      chase: chaseContext,
      hasContent: tracks.length > 0 || !!chaseContext
    };
  }

  static #trackId(target) {
    return target.closest("[data-track-id]")?.dataset.trackId;
  }

  static #onSetPhase(event, target) {
    return Phases.setPhase(target.dataset.phase);
  }

  static async #onToggleCollapse() {
    this.collapsed = !this.collapsed;
    if (!game.user.isGM) await game.settings.set(SYSTEM_ID, "hudCollapsed", this.collapsed);
    this.render();
  }

  static #onTrackBox(event, target) {
    if (!game.user.isGM) return;
    const id = GmHud.#trackId(target);
    const track = Tracks.getTracks().find(t => t.id === id);
    if (!track) return;
    // Clicking the last marked box clears it; any other box sets the track to it.
    const value = Number(target.dataset.value);
    return Tracks.setTrackValue(id, value === track.value ? value - 1 : value);
  }

  static #onTrackVisible(event, target) {
    const id = GmHud.#trackId(target);
    const track = Tracks.getTracks().find(t => t.id === id);
    if (track) return Tracks.updateTrack(id, { visible: !track.visible });
  }

  static async #trackForm(track = {}) {
    const kinds = GM.TRACK_KINDS.map(k => `<option value="${k}"${(track.kind ?? "progress") === k ? " selected" : ""}>${L(`BLASTING.Tracks.kind.${k}`)}</option>`).join("");
    const content = `
      <div class="form-group"><label>${L("BLASTING.Tracks.name")}</label><input type="text" name="name" value="${foundry.utils.escapeHTML(track.name ?? "")}" autofocus></div>
      <div class="form-group"><label>${L("BLASTING.Tracks.kindLabel")}</label><select name="kind">${kinds}</select></div>
      <div class="form-group"><label>${L("BLASTING.Tracks.size")}</label><input type="number" name="size" min="${GM.TRACK_MIN}" max="${GM.TRACK_MAX}" value="${track.size ?? GM.TRACK_DEFAULT}"></div>
      <p class="bf-hint">${L("BLASTING.Tracks.sizeHint")}</p>
      <label class="bf-cleanup-option"><input type="checkbox" name="visible"${track.visible === false ? "" : " checked"}> ${L("BLASTING.Tracks.visible")}</label>`;
    return foundry.applications.api.DialogV2.wait({
      window: { title: L(track.id ? "BLASTING.Tracks.edit" : "BLASTING.Tracks.add"), icon: "fa-solid fa-chart-simple" },
      classes: ["blastingforges", "bf-dialog"],
      content,
      buttons: [
        {
          action: "ok", label: L("BLASTING.CrewUI.confirm"), default: true,
          callback: (event, button) => {
            const f = button.form.elements;
            return { name: f.name.value.trim(), kind: f.kind.value, size: Number(f.size.value), visible: f.visible.checked };
          }
        },
        { action: "cancel", label: L("Cancel") }
      ],
      rejectClose: false
    });
  }

  static async #onAddTrack() {
    const data = await GmHud.#trackForm();
    if (data && data !== "cancel") await Tracks.addTrack(data);
  }

  static async #onTrackEdit(event, target) {
    const id = GmHud.#trackId(target);
    const track = Tracks.getTracks().find(t => t.id === id);
    if (!track) return;
    const data = await GmHud.#trackForm(track);
    if (data && data !== "cancel") await Tracks.updateTrack(id, data);
  }

  static async #onStartChase() {
    const d = GM.CHASE_DEFAULTS;
    const content = `
      <p class="bf-hint">${L("BLASTING.Chase.hint")}</p>
      <div class="form-group"><label>${L("BLASTING.Chase.finish")}</label><input type="text" name="finish" placeholder="${L("BLASTING.Chase.finishPlaceholder")}" autofocus></div>
      <div class="form-group"><label>${L("BLASTING.Chase.stakes")}</label><input type="text" name="stakes" placeholder="${L("BLASTING.Chase.stakesPlaceholder")}"></div>
      <div class="form-group"><label>${L("BLASTING.Chase.checkpoints")}</label><input type="number" name="checkpoints" min="1" max="${GM.TRACK_MAX}" value="${d.checkpoints}"></div>
      <div class="form-group"><label>${L("BLASTING.Chase.danger")}</label><input type="number" name="danger" min="1" max="${GM.TRACK_MAX}" value="${d.danger}"></div>`;
    const data = await foundry.applications.api.DialogV2.wait({
      window: { title: L("BLASTING.Chase.start"), icon: "fa-solid fa-person-running" },
      classes: ["blastingforges", "bf-dialog"],
      content,
      buttons: [
        {
          action: "ok", label: L("BLASTING.Chase.start"), default: true,
          callback: (event, button) => {
            const f = button.form.elements;
            return { finish: f.finish.value.trim(), stakes: f.stakes.value.trim(), checkpoints: Number(f.checkpoints.value), danger: Number(f.danger.value) };
          }
        },
        { action: "cancel", label: L("Cancel") }
      ],
      rejectClose: false
    });
    if (data && data !== "cancel") await Tracks.startChase(data);
  }

  static async #onChaseLabel(event, target) {
    if (!game.user.isGM) return;
    const index = Number(target.dataset.index);
    const chase = Tracks.getChase();
    const current = chase?.checkpoints[index]?.label ?? "";
    const label = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.format("BLASTING.Chase.checkpointN", { n: index + 1 }) },
      content: `<input type="text" name="label" value="${foundry.utils.escapeHTML(current)}" placeholder="${L("BLASTING.Chase.checkpointPlaceholder")}" autofocus>`,
      ok: { label: L("BLASTING.CrewUI.confirm"), callback: (event, button) => button.form.elements.label.value.trim() },
      rejectClose: false
    });
    if (label !== null && label !== undefined) await Tracks.setCheckpointLabel(index, label);
  }
}
