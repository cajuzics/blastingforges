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
import { createActionCard, onRenderChatMessage, registerSocket } from "./chat/action-card.mjs";
import * as rules from "./rules/rolls.mjs";
import * as constants from "./rules/constants.mjs";

const { SYSTEM_ID } = constants;

Hooks.once("init", () => {
  console.log(`${SYSTEM_ID} | Initializing`);

  game.blastingforges = { rules, constants, createActionCard };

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
    `systems/${SYSTEM_ID}/templates/actor/parts/crew-body.hbs`
  ]);
});

/**
 * The Crew tab on every character sheet mirrors the crew actor.
 * When a crew changes, re-render the open sheets of its members.
 */
Hooks.once("ready", () => registerSocket());

Hooks.on("renderChatMessageHTML", (message, html) => onRenderChatMessage(message, html));

Hooks.on("updateActor", (actor) => {
  if (actor.type !== "crew") return;
  for (const member of actor.system.members) {
    if (member.sheet?.rendered) member.sheet.render();
  }
});
