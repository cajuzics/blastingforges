/**
 * The multiverse map: an interactive graph of the twelve worlds, known portals,
 * routes and where each character is. State lives in a world setting; players' changes
 * (a discovered portal, moving their own character) are relayed to the GM.
 */
import { SYSTEM_ID } from "../rules/constants.mjs";
import * as MV from "../rules/multiverse.mjs";
import { PORTAL_CATCHES } from "../rules/beats.mjs";
import { registerSocketHandler, SOCKET } from "../chat/cards.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = key => game.i18n.localize(key);
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export const worldName = key => L(`BLASTING.World.${key}.name`);

/* -------------------------------------------- */
/*  State                                       */
/* -------------------------------------------- */

export function getState() {
  const s = foundry.utils.deepClone(game.settings.get(SYSTEM_ID, "multiverse") ?? {});
  return { portals: s.portals ?? [], locations: s.locations ?? {}, notes: s.notes ?? {} };
}

async function saveState(state) {
  await game.settings.set(SYSTEM_ID, "multiverse", state);
}

/** Apply one change as the GM. `userId` is who asked (players can only do some things). */
async function apply(op, data, userId) {
  const user = game.users.get(userId);
  const isGM = !!user?.isGM;
  const state = getState();
  switch (op) {
    case "addPortal": {
      const r = MV.newPortal({ ...data, id: foundry.utils.randomID() });
      if (!r.ok) return;
      const dup = state.portals.find(p => p.from === r.portal.from && p.to === r.portal.to && p.twoWay === r.portal.twoWay);
      if (dup) return;
      state.portals.push(r.portal);
      break;
    }
    case "updatePortal": {
      if (!isGM) return;
      const p = state.portals.find(x => x.id === data.id);
      if (!p) return;
      for (const k of ["twoWay", "complication", "note"]) if (k in (data.changes ?? {})) p[k] = data.changes[k];
      break;
    }
    case "removePortal":
      if (!isGM) return;
      state.portals = state.portals.filter(p => p.id !== data.id);
      break;
    case "setLocation": {
      const actor = game.actors.get(data.actorId);
      if (!actor || !(isGM || actor.testUserPermission(user, "OWNER"))) return;
      if (data.world && !MV.WORLDS[data.world]) return;
      if (data.world) state.locations[data.actorId] = data.world;
      else delete state.locations[data.actorId];
      break;
    }
    case "setNote":
      if (!isGM || !MV.WORLDS[data.world]) return;
      state.notes[data.world] = String(data.text ?? "");
      break;
    default:
      return;
  }
  await saveState(state);
}

/** Change the map: directly as the GM, relayed otherwise. */
export async function change(op, data = {}) {
  if (game.user.isGM) return apply(op, data, game.user.id);
  const gm = game.users.activeGM;
  if (!gm) return ui.notifications.warn("BLASTING.Warn.NeedGM", { localize: true });
  game.socket.emit(SOCKET, { action: "multiverse", target: gm.id, op, data, userId: game.user.id });
}

export function registerMultiverse() {
  registerSocketHandler("multiverse", p => game.user.isGM && apply(p.op, p.data, p.userId));
}

/** Add a portal from a Portal Discovery roll. */
export async function addDiscoveredPortal(a, b, kindKey, complication = "") {
  const r = MV.portalFromDiscovery(a, b, kindKey, complication);
  if (!r.ok) return null;
  await change("addPortal", { from: r.portal.from, to: r.portal.to, twoWay: r.portal.twoWay, complication });
  return r.portal;
}

/** Options for picking a world A and a bordering world B, grouped by A. */
export function borderPairOptions() {
  return MV.WORLD_KEYS.map(a => `<optgroup label="${esc(worldName(a))}">${
    MV.neighbours(a).map(b => `<option value="${a}|${b}">${esc(worldName(a))} → ${esc(worldName(b))}</option>`).join("")
  }</optgroup>`).join("");
}

/** The crew whose perks count for hazards and thick zones: the user's character's crew, or the first crew. */
function viewerCrew() {
  return game.user.character?.crew ?? game.actors.find(a => a.type === "crew") ?? null;
}

/* -------------------------------------------- */
/*  App                                         */
/* -------------------------------------------- */

const CATCH_NUMBER = Object.fromEntries(Object.entries(PORTAL_CATCHES).map(([n, k]) => [k, n]));

function mid(a, b, t = 0.5) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export default class MultiverseMap extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "bf-multiverse",
    classes: ["blastingforges", "bf-multiverse"],
    window: { title: "BLASTING.Map.title", icon: "fa-solid fa-map", resizable: true },
    position: { width: 1000, height: 720 },
    actions: {
      selectWorld: MultiverseMap.#onSelectWorld,
      moveHere: MultiverseMap.#onMoveHere,
      clearLocation: MultiverseMap.#onClearLocation,
      addPortal: MultiverseMap.#onAddPortal,
      removePortal: (event, target) => change("removePortal", { id: target.dataset.id }),
      togglePortal: MultiverseMap.#onTogglePortal,
      clearRoute: MultiverseMap.#onClearRoute
    }
  };

  static PARTS = {
    map: { template: `systems/${SYSTEM_ID}/templates/apps/multiverse.hbs` }
  };

  selected = MV.HOME;
  route = { from: "", to: "" };

  async _prepareContext() {
    const isGM = game.user.isGM;
    const state = getState();
    const crew = viewerCrew();
    const perks = crew?.system.perkKeys ?? [];
    const reach = new Set(MV.reachable(state.portals, perks));
    const route = this.route.from && this.route.to ? MV.findRoute(this.route.from, this.route.to, state.portals, perks) : null;
    const routeWorlds = new Set(route?.worlds ?? []);
    const routePortals = new Set((route?.portals ?? []).map(p => p.id));

    const people = Object.entries(state.locations)
      .map(([id, world]) => ({ actor: game.actors.get(id), world }))
      .filter(x => x.actor);

    const worlds = MV.WORLD_KEYS.map(key => {
      const w = MV.WORLDS[key];
      const here = people.filter(p => p.world === key);
      return {
        key,
        name: worldName(key),
        points: MV.outline(key).map(p => p.join(",")).join(" "),
        x: w.label[0],
        y: w.label[1],
        haz: w.haz,
        civ: !!w.civ,
        home: !!w.home,
        selected: key === this.selected,
        reachable: reach.has(key),
        onRoute: routeWorlds.has(key),
        tokens: here.map((p, i) => ({ img: p.actor.img, name: p.actor.name, x: w.label[0] - 14 + i * 20, y: w.label[1] + 12 }))
      };
    });

    const portals = state.portals.map(p => {
      const a = MV.WORLDS[p.from].label;
      const b = MV.WORLDS[p.to].label;
      const start = mid(a, b, 0.18);
      const end = mid(a, b, 0.82);
      const badge = mid(a, b, 0.5);
      return {
        ...p,
        x1: start[0], y1: start[1], x2: end[0], y2: end[1], bx: badge[0], by: badge[1],
        number: p.complication ? (CATCH_NUMBER[p.complication] ?? "!") : "",
        onRoute: routePortals.has(p.id),
        unusable: !MV.usable(p, perks)
      };
    });

    const sel = this.selected;
    const needs = MV.hazNeeds(sel, perks);
    const catchLabel = c => (c ? (PORTAL_CATCHES[CATCH_NUMBER[c]] ? L(`BLASTING.Portal.catch.${c}`) : c) : "");
    const portalRow = p => ({
      ...p,
      label: `${worldName(p.from)} ${p.twoWay ? "↔" : "→"} ${worldName(p.to)}`,
      catchLabel: catchLabel(p.complication),
      unusable: !MV.usable(p, perks)
    });
    const mine = game.user.character;
    const owned = game.actors.filter(a => a.type === "character" && (isGM || a.isOwner));

    return {
      isGM,
      worlds,
      portals,
      worldOptions: MV.WORLD_KEYS.map(k => ({ key: k, name: worldName(k) })),
      route: { ...this.route, found: route, steps: route ? route.worlds.map(worldName).join(" → ") : "" },
      noRoute: !!(this.route.from && this.route.to && !route),
      selected: {
        key: sel,
        name: worldName(sel),
        summary: L(`BLASTING.World.${sel}.summary`),
        haz: needs.haz,
        civ: !!MV.WORLDS[sel].civ,
        home: !!MV.WORLDS[sel].home,
        needed: needs.needed.map(k => L(`BLASTING.Perk.${k}.name`)),
        missing: needs.missing.map(k => L(`BLASTING.Perk.${k}.name`)),
        crewName: crew?.name ?? "",
        faithy: MV.isFaithy(sel, state.portals, perks),
        neighbours: MV.neighbours(sel).map(k => ({ key: k, name: worldName(k) })),
        portals: state.portals.filter(p => p.from === sel || p.to === sel).map(portalRow),
        people: people.filter(p => p.world === sel).map(p => ({ id: p.actor.id, name: p.actor.name, img: p.actor.img, canMove: isGM || p.actor.isOwner })),
        note: state.notes[sel] ?? ""
      },
      movers: owned.map(a => ({ id: a.id, name: a.name, isMine: a.id === mine?.id })),
      catches: Object.entries(PORTAL_CATCHES).map(([n, k]) => ({ key: k, label: `${n}. ${L(`BLASTING.Portal.catch.${k}`)}` }))
    };
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const html = this.element;
    html.querySelectorAll("select[name=routeFrom], select[name=routeTo]").forEach(el => el.addEventListener("change", () => {
      this.route[el.name === "routeFrom" ? "from" : "to"] = el.value;
      this.render();
    }));
    html.querySelector("textarea[name=note]")?.addEventListener("change", ev => change("setNote", { world: this.selected, text: ev.target.value }));
  }

  static #onSelectWorld(event, target) {
    this.selected = target.dataset.world;
    this.render();
  }

  static #onMoveHere(event, target) {
    const id = target.closest(".bf-mv-move")?.querySelector("select[name=mover]")?.value;
    if (id) return change("setLocation", { actorId: id, world: this.selected });
  }

  static #onClearLocation(event, target) {
    return change("setLocation", { actorId: target.dataset.id, world: null });
  }

  static async #onAddPortal(event, target) {
    const form = target.closest(".bf-mv-addportal");
    const to = form.querySelector("select[name=portalTo]").value;
    const direction = form.querySelector("select[name=portalDir]").value;
    const complication = form.querySelector("select[name=portalCatch]").value;
    const [from, dest] = direction === "in" ? [to, this.selected] : [this.selected, to];
    await change("addPortal", { from, to: dest, twoWay: direction === "two", complication });
  }

  static #onTogglePortal(event, target) {
    const p = getState().portals.find(x => x.id === target.dataset.id);
    if (p) return change("updatePortal", { id: p.id, changes: { twoWay: !p.twoWay } });
  }

  static #onClearRoute() {
    this.route = { from: "", to: "" };
    this.render();
  }
}

/** Open (or bring forward) the map. */
export function openMap() {
  const app = foundry.applications.instances.get("bf-multiverse") ?? new MultiverseMap();
  return app.render({ force: true });
}
