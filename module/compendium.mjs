/**
 * System compendiums, built from the rules data in the world's language.
 *
 * Foundry needs compendiums as databases, and the system ships none: the active GM fills
 * them on the first load (and again when the system version or the language changes).
 * Everything here is mechanics and short summaries in our own words; the book text lives
 * only in the separate private module.
 */
import { SYSTEM_ID, COMPONENT_TYPES, PERSONALITIES } from "./rules/constants.mjs";
import { TRAITS } from "./rules/traits.mjs";
import { SIGNATURES, MODS, GEAR, labComponent } from "./rules/devices.mjs";
import { PERKS } from "./rules/crew.mjs";
import * as B from "./rules/beats.mjs";
import { traitItemData } from "./apps/traits.mjs";
import { signatureItemData, modSummary } from "./apps/lab.mjs";

/** Bump when the generated content changes, so worlds rebuild their compendiums. */
export const CONTENT_VERSION = 2;

const L = key => game.i18n.localize(key);
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const p = text => `<p>${esc(text)}</p>`;

const MOD_ICON = "icons/svg/upgrade.svg";
const GEAR_ICON = "icons/svg/item-bag.svg";
const PERK_ICON = "icons/svg/aura.svg";
const TABLE_ICON = "icons/svg/d6-grey.svg";

/** Stable 16-character id from a key, so links into the compendiums survive rebuilds. */
export function stableId(key) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 + c, 2246822519) >>> 0;
  }
  let out = "";
  for (let i = 0; i < 16; i++) {
    const n = (i % 2 ? h1 : h2) >>> ((i * 3) % 24);
    out += chars[(n + i * 7) % chars.length];
    if (i % 2) h1 = Math.imul(h1, 2654435761) >>> 0; else h2 = Math.imul(h2 ^ 0x5bd1e995, 1540483477) >>> 0;
  }
  return out;
}

function costText(cost) {
  const parts = COMPONENT_TYPES.filter(k => cost?.[k]).map(k => `${cost[k]} ${L(`BLASTING.Component.${k}`)}`);
  return parts.length ? parts.join(", ") : L("BLASTING.Lab.free");
}

/* -------------------------------------------- */
/*  Content                                     */
/* -------------------------------------------- */

function folder(pack, key, name, type, sort = 0) {
  return { _id: stableId(`${pack}.folder.${key}`), name, type, sort };
}

function traitsPack() {
  const folders = Object.keys(PERSONALITIES).map((k, i) => folder("traits", k, L(`BLASTING.Personality.${k}.name`), "Item", i));
  const docs = Object.keys(TRAITS).map(key => ({
    ...traitItemData(key),
    _id: stableId(`trait.${key}`),
    folder: TRAITS[key].personality ? stableId(`traits.folder.${TRAITS[key].personality}`) : null
  }));
  return { folders, docs };
}

function signaturesPack() {
  const docs = Object.keys(SIGNATURES).map(key => {
    const d = signatureItemData(key);
    return { ...d, _id: stableId(`signature.${key}`) };
  });
  return { folders: [], docs };
}

function modsPack() {
  const groups = ["universal", ...Object.keys(SIGNATURES)];
  const folders = groups.map((g, i) => folder("mods", g,
    g === "universal" ? L("BLASTING.Lab.universal") : L(`BLASTING.Signature.${g}.name`), "Item", i));
  // A mod listed under two signatures gets one entry in each folder, with that signature's wording.
  const docs = Object.entries(MODS).flatMap(([key, m]) => {
    const universal = m.signatures.includes("universal");
    const groups = universal ? ["universal"] : m.signatures;
    return groups.map((group, i) => ({
      _id: stableId(i ? `mod.${key}.${group}` : `mod.${key}`),
      name: L(`BLASTING.Mod.${key}.name`), type: "mod", img: MOD_ICON,
      folder: stableId(`mods.folder.${group}`),
      system: {
        key, cost: m.cost, universal, installed: false,
        summary: p(universal ? L(`BLASTING.Mod.${key}.summary`) : modSummary(key, group)) + p(`${L("BLASTING.Pack.cost")}: ${costText(m.cost)}`)
      }
    }));
  });
  return { folders, docs };
}

function gearPack() {
  const docs = Object.entries(GEAR).map(([key, g]) => ({
    _id: stableId(`gear.${key}`),
    name: L(`BLASTING.GearItem.${key}.name`), type: "gear", img: GEAR_ICON,
    system: { key, cost: g.cost, summary: p(L(`BLASTING.GearItem.${key}.summary`)) + p(`${L("BLASTING.Pack.cost")}: ${costText(g.cost)}`) }
  }));
  return { folders: [], docs };
}

function perksPack() {
  const tiers = [...new Set(Object.values(PERKS).map(x => x.tier))].sort((a, b) => a - b);
  const folders = tiers.map(t => folder("perks", `tier${t}`, L(`BLASTING.FameTier.${t}`), "Item", t));
  const docs = Object.entries(PERKS).map(([key, x]) => ({
    _id: stableId(`perk.${key}`),
    name: L(`BLASTING.Perk.${key}.name`), type: "perk", img: PERK_ICON,
    folder: stableId(`perks.folder.tier${x.tier}`),
    system: { key, tier: x.tier, cost: x.cost, summary: p(L(`BLASTING.Perk.${key}.summary`)) + p(`${L("BLASTING.Pack.crewStyleCost")}: ${x.cost}`) }
  }));
  return { folders, docs };
}

/** A d6 table result in the v13+ shape (name + description). */
function result(n, name, description = "") {
  return { _id: stableId(`result.${name}.${n}`), type: "text", name, description, range: [n, n], weight: 1, img: TABLE_ICON };
}

function eventTable(kind, table) {
  const prefix = kind === "opportunity" ? "BLASTING.Opportunity" : "BLASTING.Challenge";
  return {
    _id: stableId(`table.${kind}`),
    name: L(`BLASTING.BeatUI.roll.${kind}`), img: TABLE_ICON, formula: "1d6",
    description: p(L("BLASTING.Pack.eventHint")),
    results: table.map((row, i) => result(i + 1,
      row.map(k => L(`${prefix}.${k}.name`)).join(` ${L("BLASTING.BeatUI.or")} `),
      row.map(k => `<p><strong>${esc(L(`${prefix}.${k}.name`))}:</strong> ${esc(L(`${prefix}.${k}.summary`))}</p>`).join("")))
  };
}

function tablesPack() {
  const docs = [
    eventTable("opportunity", B.OPPORTUNITIES),
    eventTable("challenge", B.CHALLENGES),
    {
      _id: stableId("table.portal"), name: L("BLASTING.BeatUI.roll.portal"), img: TABLE_ICON, formula: "1d6",
      description: p(L("BLASTING.Pack.portalHint")),
      results: Object.entries(B.PORTAL_KINDS).map(([n, k]) => result(Number(n),
        L(`BLASTING.Portal.kind.${k.key}`) + (k.but ? ` ${L("BLASTING.Portal.but")}…` : "")))
    },
    {
      _id: stableId("table.portalCatch"), name: L("BLASTING.Pack.portalCatch"), img: TABLE_ICON, formula: "1d6",
      results: Object.entries(B.PORTAL_CATCHES).map(([n, k]) => result(Number(n), L(`BLASTING.Portal.catch.${k}`)))
    },
    {
      _id: stableId("table.lab"), name: L("BLASTING.Pack.labTable"), img: TABLE_ICON, formula: "1d6",
      description: p(L("BLASTING.Pack.labHint")),
      results: [1, 2, 3, 4, 5, 6].map(n => {
        const r = labComponent(n);
        return result(n, r.component ? L(`BLASTING.Component.${r.component}`) : L(`BLASTING.Lab.table.${n}`));
      })
    },
    {
      _id: stableId("table.problems"), name: L("BLASTING.Problem.ideasTitle"), img: TABLE_ICON, formula: "1d6",
      results: [1, 2, 3, 4, 5, 6].map(n => result(n, L(`BLASTING.Problem.ideas.${n}`)))
    }
  ];
  return { folders: [], docs };
}

function macro(key, img, command) {
  return { _id: stableId(`macro.${key}`), name: L(`BLASTING.Pack.macro.${key}`), type: "script", img, command };
}

function macrosPack() {
  const actor = "const actor = canvas.tokens?.controlled[0]?.actor ?? game.user.character;\nif (!actor) return ui.notifications.warn(game.i18n.localize(\"BLASTING.Warn.NoCharacter\"));\n";
  const docs = [
    macro("action", "icons/svg/dice-target.svg", `${actor}game.blastingforges.createActionCard(actor);`),
    macro("trick", "icons/svg/explosion.svg", `${actor}game.blastingforges.createActionCard(actor, { isTrick: true });`),
    macro("map", "icons/svg/compass.svg", "game.blastingforges.openMap();"),
    macro("hud", "icons/svg/clockwork.svg", "const hud = game.blastingforges.hud;\nif (hud.rendered) hud.close(); else hud.render({ force: true });")
  ];
  return { folders: [], docs };
}

/** Pack name -> content builder. Names match system.json. */
export const PACKS = {
  traits: traitsPack,
  signatures: signaturesPack,
  mods: modsPack,
  gear: gearPack,
  perks: perksPack,
  tables: tablesPack,
  macros: macrosPack
};

/* -------------------------------------------- */
/*  Building                                    */
/* -------------------------------------------- */

/** Changes with the system, the content, the language and any module that overrides our texts. */
function stamp() {
  const texts = stableId(JSON.stringify(game.i18n.translations.BLASTING ?? {}));
  return `${game.system.version}|${CONTENT_VERSION}|${game.i18n.lang}|${texts}`;
}

/** Fill (or refill) the system compendiums. Only the active GM writes them. */
export async function buildCompendiums({ force = false } = {}) {
  if (!game.users.activeGM?.isSelf) return false;
  if (!force && game.settings.get(SYSTEM_ID, "compendiumStamp") === stamp()) return false;
  for (const [name, build] of Object.entries(PACKS)) {
    const pack = game.packs.get(`${SYSTEM_ID}.${name}`);
    if (!pack) continue;
    const { folders, docs } = build();
    const wasLocked = pack.locked;
    if (wasLocked) await pack.configure({ locked: false });
    try {
      const index = await pack.getIndex();
      if (index.size) await pack.documentClass.deleteDocuments([...index.keys()], { pack: pack.collection });
      if (pack.folders.size) await Folder.deleteDocuments(pack.folders.map(f => f.id), { pack: pack.collection });
      if (folders.length) await Folder.createDocuments(folders, { pack: pack.collection, keepId: true });
      await pack.documentClass.createDocuments(docs, { pack: pack.collection, keepId: true });
    } finally {
      if (wasLocked) await pack.configure({ locked: true });
    }
  }
  await game.settings.set(SYSTEM_ID, "compendiumStamp", stamp());
  ui.notifications.info("BLASTING.Pack.built", { localize: true });
  return true;
}

export function registerCompendiumSettings() {
  game.settings.register(SYSTEM_ID, "compendiumStamp", { scope: "world", config: false, type: String, default: "" });
}
