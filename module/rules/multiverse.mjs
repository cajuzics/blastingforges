/**
 * The local multiverse: twelve worlds on a planar continent, their borders, portals and routes.
 * Pure data and helpers, no Foundry dependencies.
 *
 * Portals only link worlds that border each other. Most are one-way; some are two-way.
 * A portal may carry a complication (the Portal Discovery catch, or free text).
 */

/** Map outline vertices (an 800×700 drawing space). */
const V = {
  A: [75, 175], B: [265, 125], C: [360, 65], D: [435, 125], E: [500, 75], F: [655, 185],
  G: [675, 245], H: [610, 300], I: [540, 215], J: [500, 300], K: [430, 305], L: [330, 330],
  M: [320, 240], N: [80, 300], O: [255, 350], P: [320, 410], Q: [255, 470], R: [100, 390],
  S: [500, 415], T: [510, 500], U: [440, 525], W: [715, 410], X: [665, 495], Y: [650, 590],
  Z: [470, 600], AA: [400, 625], AB: [280, 565], AC: [75, 240], VV: [600, 490]
};

/**
 * Worlds. haz: 0-3 (1 masks, 2 hazwear, 3 logic binders). civ: active human civilization.
 * home: the crew's home world. outline: polygon vertex names. label: where the name sits.
 */
export const WORLDS = Object.freeze({
  calorium: { haz: 2, outline: ["A", "B", "C", "M", "AC"], label: [205, 190] },
  operaeblum: { haz: 0, civ: true, outline: ["C", "D", "K", "L", "M"], label: [380, 220] },
  vastiche: { haz: 1, outline: ["D", "E", "I", "J", "K"], label: [480, 215] },
  null: { haz: 0, civ: true, home: true, outline: ["E", "F", "G", "H", "I"], label: [595, 205] },
  empyrean: { haz: 3, outline: ["AC", "M", "L", "O", "N"], label: [195, 290] },
  popularia: { haz: 0, civ: true, outline: ["N", "O", "P", "Q", "R"], label: [190, 395] },
  prismatia: { haz: 0, outline: ["L", "K", "J", "S", "P", "O"], label: [410, 365] },
  thennisSpar: { haz: 0, civ: true, outline: ["I", "H", "VV", "T", "S", "J"], label: [555, 380] },
  goldenJungle: { haz: 0, outline: ["H", "G", "W", "X", "VV"], label: [660, 390] },
  wakingPits: { haz: 2, outline: ["P", "S", "T", "U", "Q"], label: [385, 465] },
  quahalia: { haz: 3, outline: ["Q", "U", "Z", "AA", "AB"], label: [360, 565] },
  desnine: { haz: 1, outline: ["U", "T", "VV", "X", "Y", "Z"], label: [570, 550] }
});

export const WORLD_KEYS = Object.freeze(Object.keys(WORLDS));
export const HOME = "null";

/** Polygon points for drawing a world. */
export function outline(key) {
  return (WORLDS[key]?.outline ?? []).map(v => V[v]);
}

/** Borders are the outline edges two worlds share. */
function edgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function computeBorders() {
  const owners = new Map();
  for (const [key, w] of Object.entries(WORLDS)) {
    const o = w.outline;
    for (let i = 0; i < o.length; i++) {
      const k = edgeKey(o[i], o[(i + 1) % o.length]);
      if (!owners.has(k)) owners.set(k, new Set());
      owners.get(k).add(key);
    }
  }
  const pairs = new Set();
  for (const set of owners.values()) {
    const list = [...set];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) pairs.add(edgeKey(list[i], list[j]));
    }
  }
  return [...pairs].sort().map(p => p.split("|"));
}

/** Every pair of bordering worlds, as [a, b]. */
export const BORDERS = Object.freeze(computeBorders());

export function borders(a, b) {
  return a !== b && BORDERS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function neighbours(key) {
  return BORDERS.flatMap(([a, b]) => (a === key ? [b] : b === key ? [a] : [])).sort();
}

/* -------------------------------------------- */
/*  Hazards                                     */
/* -------------------------------------------- */

/** Crew perk that lets you survive each Haz level. */
export const HAZ_GEAR = Object.freeze({ 1: "masks", 2: "hazwear", 3: "logicBinders" });

/** Gear (crew perks) needed to survive a world, and which of it the crew is missing. */
export function hazNeeds(key, perkKeys = []) {
  const haz = WORLDS[key]?.haz ?? 0;
  const needed = haz ? [HAZ_GEAR[haz]] : [];
  return { haz, needed, missing: needed.filter(p => !perkKeys.includes(p)) };
}

/* -------------------------------------------- */
/*  Portals and routes                          */
/* -------------------------------------------- */

/** Portal Discovery catches that make a zone too thick without Advanced Portal Tech. */
export const THICK = "tooThick";

/**
 * @returns {{ ok: boolean, reason?: "unknown"|"same"|"notBordering", portal?: object }}
 */
export function newPortal({ id, from, to, twoWay = false, complication = "", note = "" } = {}) {
  if (!WORLDS[from] || !WORLDS[to]) return { ok: false, reason: "unknown" };
  if (from === to) return { ok: false, reason: "same" };
  if (!borders(from, to)) return { ok: false, reason: "notBordering" };
  return {
    ok: true,
    portal: { id: id ?? `${from}-${to}-${Date.now().toString(36)}`, from, to, twoWay: !!twoWay, complication: String(complication), note: String(note) }
  };
}

/**
 * Turn a Portal Discovery result into a portal. The player picked world A and a world B that borders it.
 * oneWayA: from B into A · oneWayB: from A into B · twoWay: both ways.
 */
export function portalFromDiscovery(a, b, kindKey, complication = "") {
  const twoWay = kindKey === "twoWay";
  const [from, to] = kindKey === "oneWayA" ? [b, a] : [a, b];
  return newPortal({ from, to, twoWay, complication });
}

/** Can the crew use this portal? Too-thick zones need Advanced Portal Tech. */
export function usable(portal, perkKeys = []) {
  return portal.complication !== THICK || perkKeys.includes("advancedPortalTech");
}

/** Directed hops a set of portals allows. */
export function hops(portals = [], perkKeys = []) {
  const out = new Map(WORLD_KEYS.map(k => [k, []]));
  for (const p of portals) {
    if (!usable(p, perkKeys)) continue;
    out.get(p.from)?.push({ to: p.to, portal: p });
    if (p.twoWay) out.get(p.to)?.push({ to: p.from, portal: p });
  }
  return out;
}

/** Shortest route between two worlds through known portals (fewest hops), or null. */
export function findRoute(from, to, portals = [], perkKeys = []) {
  if (!WORLDS[from] || !WORLDS[to]) return null;
  if (from === to) return { worlds: [from], portals: [] };
  const graph = hops(portals, perkKeys);
  const prev = new Map([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const here = queue.shift();
    for (const { to: next, portal } of graph.get(here)) {
      if (prev.has(next)) continue;
      prev.set(next, { here, portal });
      if (next === to) {
        const worlds = [to];
        const used = [];
        let step = prev.get(to);
        while (step) {
          worlds.unshift(step.here);
          used.unshift(step.portal);
          step = prev.get(step.here);
        }
        return { worlds, portals: used };
      }
      queue.push(next);
    }
  }
  return null;
}

/** A "faithy" run: a world with no known way back home. */
export function isFaithy(world, portals = [], perkKeys = []) {
  return world !== HOME && !findRoute(world, HOME, portals, perkKeys);
}

/** Worlds the crew can reach from home through known portals. */
export function reachable(portals = [], perkKeys = [], from = HOME) {
  return WORLD_KEYS.filter(k => findRoute(from, k, portals, perkKeys));
}
