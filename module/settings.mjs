import { SYSTEM_ID, PHASES } from "./rules/constants.mjs";

/** Re-render the GM HUD and let other parts of the system react to GM state. */
const refreshHud = key => value => {
  game.blastingforges?.hud?.render();
  Hooks.callAll(`${SYSTEM_ID}.gmState`, key, value);
};

export function registerSettings() {
  /** Current game phase, driven by the GM phase HUD (stage 7). */
  game.settings.register(SYSTEM_ID, "phase", {
    name: "BLASTING.Settings.Phase.Name",
    scope: "world",
    config: false,
    type: new foundry.data.fields.StringField({ choices: PHASES, initial: "run" }),
    onChange: refreshHud("phase")
  });

  /** Lock edits that belong to another phase (e.g. buying beats outside downtime). */
  game.settings.register(SYSTEM_ID, "lockByPhase", {
    name: "BLASTING.Settings.LockByPhase.Name",
    hint: "BLASTING.Settings.LockByPhase.Hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: false }),
    onChange: refreshHud("lockByPhase")
  });

  /** Optional rule: GM bite. */
  game.settings.register(SYSTEM_ID, "useBite", {
    name: "BLASTING.Settings.UseBite.Name",
    hint: "BLASTING.Settings.UseBite.Hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: true }),
    onChange: refreshHud("useBite")
  });

  /** GM bite pool (public counter). */
  game.settings.register(SYSTEM_ID, "bite", {
    name: "BLASTING.Settings.Bite.Name",
    scope: "world",
    config: false,
    type: new foundry.data.fields.NumberField({ integer: true, min: 0, initial: 0 }),
    onChange: refreshHud("bite")
  });

  /** Progress and danger tracks shown on the HUD (stage 7). */
  game.settings.register(SYSTEM_ID, "tracks", {
    scope: "world",
    config: false,
    type: new foundry.data.fields.ArrayField(new foundry.data.fields.ObjectField()),
    default: [],
    onChange: refreshHud("tracks")
  });

  /** The current chase (empty object when there is none). */
  game.settings.register(SYSTEM_ID, "chase", {
    scope: "world",
    config: false,
    type: new foundry.data.fields.ObjectField(),
    default: {},
    onChange: refreshHud("chase")
  });

  /** The multiverse map: known portals, where each character is, GM notes per world (stage 9). */
  game.settings.register(SYSTEM_ID, "multiverse", {
    scope: "world",
    config: false,
    type: new foundry.data.fields.ObjectField(),
    default: { portals: [], locations: {}, notes: {} },
    onChange: () => foundry.applications.instances.get("bf-multiverse")?.render()
  });

  /** Show the GM HUD (phases, tracks, chase) on this client. */
  game.settings.register(SYSTEM_ID, "showHud", {
    name: "BLASTING.Settings.ShowHud.Name",
    hint: "BLASTING.Settings.ShowHud.Hint",
    scope: "client",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: true }),
    onChange: value => game.blastingforges?.hud?.[value ? "render" : "close"]?.({ force: true })
  });

  /** Collapsed state of the HUD on this client. */
  game.settings.register(SYSTEM_ID, "hudCollapsed", {
    scope: "client",
    config: false,
    type: new foundry.data.fields.BooleanField({ initial: false })
  });
}
