import { SYSTEM_ID, PHASES } from "./rules/constants.mjs";

export function registerSettings() {
  /** Current game phase, driven by the GM phase HUD (stage 7). */
  game.settings.register(SYSTEM_ID, "phase", {
    name: "BLASTING.Settings.Phase.Name",
    scope: "world",
    config: false,
    type: new foundry.data.fields.StringField({ choices: PHASES, initial: "run" })
  });

  /** Lock edits that belong to another phase (e.g. buying beats outside downtime). */
  game.settings.register(SYSTEM_ID, "lockByPhase", {
    name: "BLASTING.Settings.LockByPhase.Name",
    hint: "BLASTING.Settings.LockByPhase.Hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: false })
  });

  /** Optional rule: GM bite. */
  game.settings.register(SYSTEM_ID, "useBite", {
    name: "BLASTING.Settings.UseBite.Name",
    hint: "BLASTING.Settings.UseBite.Hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: true })
  });

  /** GM bite pool (public counter). */
  game.settings.register(SYSTEM_ID, "bite", {
    name: "BLASTING.Settings.Bite.Name",
    scope: "world",
    config: false,
    type: new foundry.data.fields.NumberField({ integer: true, min: 0, initial: 0 })
  });
}
