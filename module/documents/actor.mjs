/**
 * Actor document class.
 */
export class BlastingActor extends Actor {
  /** Default token settings per type. */
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if (allowed === false) return false;
    const prototypeToken = {};
    if (this.type === "character") Object.assign(prototypeToken, { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY });
    if (this.type === "crew") Object.assign(prototypeToken, { actorLink: true });
    this.updateSource({ prototypeToken });
  }

  /** The crew actor this character belongs to, if any. */
  get crew() {
    if (this.type !== "character" || !this.system.crew) return null;
    return fromUuidSync(this.system.crew) ?? null;
  }
}
