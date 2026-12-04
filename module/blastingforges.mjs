/**
 * Blasting Forges — entry point.
 */
import CharacterData from "./data/character.mjs";
import CrewData from "./data/crew.mjs";
import { TraitData, SignatureData, ModData, GearData, BeatData, PerkData } from "./data/items.mjs";
import { BlastingActor } from "./documents/actor.mjs";
import CharacterSheet from "./sheets/character-sheet.mjs";
import CrewSheet from "./sheets/crew-sheet.mjs";
import BlastingItemSheet from "./sheets/item-sheet.mjs";
import { registerSettings } from "./settings.mjs";
import { onRenderChatMessage, registerSocket } from "./chat/cards.mjs";
import { createActionCard, registerActionCard } from "./chat/action-card.mjs";
import { createDisasterCard, requestDisasterRolls, registerDisasterCard } from "./chat/disaster-card.mjs";
import { registerRollCards } from "./chat/roll-cards.mjs";
import { buildCompendiums, registerCompendiumSettings } from "./compendium.mjs";
import { openTraitPicker, resetTraitUses, traitItemData } from "./apps/traits.mjs";
import * as traits from "./rules/traits.mjs";
import * as devices from "./rules/devices.mjs";
import * as lab from "./apps/lab.mjs";
import * as rules from "./rules/rolls.mjs";
import * as gm from "./rules/gm.mjs";
import * as phases from "./apps/phases.mjs";
import * as tracks from "./apps/tracks.mjs";
import GmHud from "./apps/gm-hud.mjs";
import * as beats from "./apps/beats.mjs";
import * as beatRules from "./rules/beats.mjs";
import * as multiverse from "./rules/multiverse.mjs";
import { openMap, registerMultiverse } from "./apps/multiverse.mjs";
import * as constants from "./rules/constants.mjs";

const { SYSTEM_ID } = constants;

Hooks.once("init", () => {
  console.log(`${SYSTEM_ID} | Initializing`);

  game.blastingforges = {
    rules, constants, traits, devices, lab, gm, phases, tracks, beats, beatRules, multiverse, openMap, hud: null,
    createActionCard, createDisasterCard, requestDisasterRolls,
    openTraitPicker, resetTraitUses, traitItemData, buildCompendiums
  };
  registerActionCard();
  registerDisasterCard();
  registerRollCards();
  registerMultiverse();

  CONFIG.Actor.documentClass = BlastingActor;
  CONFIG.Actor.dataModels = { character: CharacterData, crew: CrewData };
  CONFIG.Item.dataModels = {
    trait: TraitData,
    signature: SignatureData,
    mod: ModData,
    gear: GearData,
    beat: BeatData,
    perk: PerkData
  };
  CONFIG.Actor.trackableAttributes = {
    character: { bar: [], value: ["trouble.value", "style.value"] },
    crew: { bar: [], value: ["style.value"] }
  };

  registerSettings();
  registerCompendiumSettings();

  const { Actors, Items } = foundry.documents.collections;
  Actors.unregisterSheet("core", foundry.appv1.sheets.ActorSheet);
  Actors.registerSheet(SYSTEM_ID, CharacterSheet, {
    types: ["character"], makeDefault: true, label: "BLASTING.Sheet.Character"
  });
  Actors.registerSheet(SYSTEM_ID, CrewSheet, {
    types: ["crew"], makeDefault: true, label: "BLASTING.Sheet.Crew"
  });
  Items.unregisterSheet("core", foundry.appv1.sheets.ItemSheet);
  Items.registerSheet(SYSTEM_ID, BlastingItemSheet, {
    makeDefault: true, label: "BLASTING.Sheet.Item"
  });

  foundry.applications.handlebars.loadTemplates([
    `systems/${SYSTEM_ID}/templates/actor/parts/crew-body.hbs`,
    `systems/${SYSTEM_ID}/templates/hud/gm-hud.hbs`,
    `systems/${SYSTEM_ID}/templates/apps/multiverse.hbs`
  ]);
});

/**
 * The Crew tab on every character sheet mirrors the crew actor.
 * When a crew changes, re-render the open sheets of its members.
 */
Hooks.once("ready", () => {
  registerSocket();
  // The phase/tracks HUD at the top of the screen (GM controls, players watch).
  game.blastingforges.hud = new GmHud();
  if (game.settings.get(SYSTEM_ID, "showHud")) game.blastingforges.hud.render({ force: true });
  // Fill the system compendiums in the world's language (active GM only, when the stamp changes).
  buildCompendiums().catch(err => console.error(`${SYSTEM_ID} | compendium build failed`, err));
});

/** When the phase changes, open character sheets jump to the tab that fits it and refresh their locks. */
Hooks.on(`${SYSTEM_ID}.gmState`, (key, value) => {
  if (key !== "phase" && key !== "lockByPhase") return;
  for (const app of foundry.applications.instances.values()) {
    if (!(app instanceof CharacterSheet) || !app.rendered) continue;
    if (key === "phase" && gm.PHASE_TABS[value]) app.changeTab(gm.PHASE_TABS[value], "primary");
    app.render();
  }
});

Hooks.on("renderChatMessageHTML", (message, html) => onRenderChatMessage(message, html));

/** GM button in the Actors sidebar: ask every player character for a disaster roll. */
Hooks.on("renderActorDirectory", (app, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html[0];
  if (root.querySelector(".bf-disaster-request")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "bf-disaster-request";
  button.innerHTML = `<i class="fa-solid fa-skull"></i> ${game.i18n.localize("BLASTING.Disaster.requestAll")}`;
  button.addEventListener("click", () => requestDisasterRolls());
  (root.querySelector(".directory-footer") ?? root.querySelector(".header-actions") ?? root).append(button);
});

Hooks.on("updateActor", (actor) => {
  if (actor.type !== "crew") return;
  for (const member of actor.system.members) {
    if (member.sheet?.rendered) member.sheet.render();
  }
});
