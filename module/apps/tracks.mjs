/**
 * World state for the GM tools: progress/danger tracks and the current chase.
 * Stored in world settings, so every client sees changes live; only the GM writes.
 */
import { SYSTEM_ID } from "../rules/constants.mjs";
import * as GM from "../rules/gm.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export function getTracks() {
  return foundry.utils.deepClone(game.settings.get(SYSTEM_ID, "tracks") ?? []);
}

export async function saveTracks(tracks) {
  if (!game.user.isGM) return;
  await game.settings.set(SYSTEM_ID, "tracks", tracks);
}

/** The current chase, or null. */
export function getChase() {
  const c = game.settings.get(SYSTEM_ID, "chase");
  return c?.checkpoints?.length ? foundry.utils.deepClone(c) : null;
}

export async function saveChase(chase) {
  if (!game.user.isGM) return;
  await game.settings.set(SYSTEM_ID, "chase", chase ?? {});
}

async function say(title, body, icon = "fa-flag-checkered") {
  return ChatMessage.create({
    content: `<div class="bf-track-message bf-msg bf-msg-orange"><h3><i class="fa-solid ${icon}"></i> ${esc(title)}</h3>${body ? `<p>${body}</p>` : ""}</div>`
  });
}

/* -------------------------------------------- */
/*  Tracks                                      */
/* -------------------------------------------- */

export async function addTrack(data) {
  const tracks = getTracks();
  tracks.push(GM.newTrack({ ...data, id: foundry.utils.randomID() }));
  await saveTracks(tracks);
}

export async function markTrackById(id, delta = 1) {
  const tracks = getTracks();
  const i = tracks.findIndex(t => t.id === id);
  if (i < 0) return;
  const { track, filled } = GM.markTrack(tracks[i], delta);
  tracks[i] = track;
  await saveTracks(tracks);
  if (filled && track.visible) {
    await say(F(`BLASTING.Tracks.filled.${track.kind}`, { name: track.name || L(`BLASTING.Tracks.kind.${track.kind}`) }), "",
      track.kind === "danger" ? "fa-skull" : "fa-flag-checkered");
  }
}

/** Set a track to exactly `value` marks (clicking a box). */
export async function setTrackValue(id, value) {
  const track = getTracks().find(t => t.id === id);
  if (track) await markTrackById(id, value - track.value);
}

export async function updateTrack(id, changes) {
  const tracks = getTracks();
  const i = tracks.findIndex(t => t.id === id);
  if (i < 0) return;
  let t = { ...tracks[i], ...changes };
  if ("size" in changes) t = GM.resizeTrack(t, changes.size);
  tracks[i] = t;
  await saveTracks(tracks);
}

export async function deleteTrack(id) {
  await saveTracks(getTracks().filter(t => t.id !== id));
}

/* -------------------------------------------- */
/*  Chase                                       */
/* -------------------------------------------- */

async function settleChase(r) {
  await saveChase(r.chase);
  if (r.escaped) await say(L("BLASTING.Chase.escaped"), esc(r.chase.finish));
  if (r.caught) await say(L("BLASTING.Chase.caught"), esc(r.chase.stakes), "fa-skull");
}

export async function startChase(data) {
  const chase = GM.newChase(data);
  await saveChase(chase);
  const body = [
    chase.finish ? `<strong>${esc(L("BLASTING.Chase.finish"))}:</strong> ${esc(chase.finish)}` : "",
    chase.stakes ? `<strong>${esc(L("BLASTING.Chase.stakes"))}:</strong> ${esc(chase.stakes)}` : "",
    esc(F("BLASTING.Chase.course", { n: chase.checkpoints.length, d: chase.danger.size }))
  ].filter(Boolean).join("<br>");
  await say(L("BLASTING.Chase.started"), body, "fa-person-running");
}

export async function crossCheckpoint(outcome) {
  const chase = getChase();
  if (chase) await settleChase(GM.crossCheckpoint(chase, outcome));
}

export async function markChaseDanger(delta) {
  const chase = getChase();
  if (chase) await settleChase(GM.markChaseDanger(chase, delta));
}

export async function addCheckpoint() {
  const chase = getChase();
  if (chase) await saveChase(GM.addCheckpoints(chase, 1));
}

export async function setCheckpointLabel(index, label) {
  const chase = getChase();
  if (!chase?.checkpoints[index]) return;
  chase.checkpoints[index].label = String(label);
  await saveChase(chase);
}

export async function endChase() {
  await saveChase(null);
}

/* -------------------------------------------- */
/*  Controls on resolved action cards (GM)      */
/* -------------------------------------------- */

/**
 * Add GM buttons to a rolled action card: mark a visible track, or move the chase
 * forward using this roll's outcome (a failure still crosses but advances the danger).
 */
export function appendTrackControls(root, outcome) {
  if (!game.user.isGM || !outcome) return;
  if (root.querySelector(".bf-card-tracks")) return;
  const tracks = getTracks();
  const chase = getChase();
  if (!tracks.length && !(chase && !chase.result)) return;
  const box = document.createElement("div");
  box.className = "bf-card-tracks";
  box.dataset.gmOnly = "";
  const buttons = [];
  if (chase && !chase.result) {
    buttons.push(`<button type="button" data-track-action="cross"><i class="fa-solid fa-person-running"></i> ${esc(L("BLASTING.Chase.crossHere"))}${outcome === "failure" ? ` (+1 <i class="fa-solid fa-skull"></i>)` : ""}</button>`);
  }
  for (const t of tracks) {
    buttons.push(`<button type="button" data-track-action="mark" data-id="${t.id}" class="kind-${t.kind}">+1 ${esc(t.name || L(`BLASTING.Tracks.kind.${t.kind}`))} <small>${t.value}/${t.size}</small></button>`);
  }
  box.innerHTML = `<span class="bf-card-label">${esc(L("BLASTING.Tracks.title"))}</span><div class="bf-gm-buttons">${buttons.join("")}</div>`;
  box.addEventListener("click", async event => {
    const b = event.target.closest("[data-track-action]");
    if (!b) return;
    b.disabled = true;
    if (b.dataset.trackAction === "cross") await crossCheckpoint(outcome);
    else await markTrackById(b.dataset.id, 1);
  });
  root.append(box);
}
