const MODULE = "mk-wow-tools";
const MARKER = "nativeApplication";
const MARKER_PATH = `flags.${MODULE}.${MARKER}`;

function hpChange(changes, field) {
  return changes[`system.attributes.hp.${field}`] ?? changes.system?.attributes?.hp?.[field];
}

// 5e's post-apply "amount" is after resistance but before capping at maximum
// HP. Credit only HP restored, or HP and temporary HP actually lost.
export function appliedAmount(signedAmount, before, changes) {
  const hp = hpChange(changes, "value") ?? before.value;
  const temp = hpChange(changes, "temp") ?? before.temp;
  if (signedAmount < 0) return Math.max(0, Math.min(-signedAmount, hp - before.value));
  const lost = Math.max(0, before.value - hp) + Math.max(0, before.temp - temp);
  return Math.max(0, Math.min(signedAmount, lost));
}

function sourceOf(message) {
  const speaker = message?.speaker;
  if (!speaker) return;
  const tokenUuid = speaker.scene && speaker.token ? `Scene.${speaker.scene}.Token.${speaker.token}` : null;
  const actorUuid = speaker.actor ? `Actor.${speaker.actor}` : null;
  if (tokenUuid || actorUuid) return {sourceTokenUuid: tokenUuid, sourceActorUuid: actorUuid};
}

export function registerApplicationHooks(onApplied) {
  const observedHp = new WeakMap();
  // dnd5e 6.0.6/6.1.1 creates an actor update here. The tray supplies
  // origin; ChatMessage5e.applyChatCardDamage supplies originatingMessage.
  Hooks.on("dnd5e.preApplyDamage", (actor, amount, updates, options) => {
    const message = options?.originatingMessage ?? options?.origin;
    if (!Number.isSafeInteger(amount) || !amount || message?.documentName !== "ChatMessage") return;
    if (!message.id || !sourceOf(message)) return;
    updates[MARKER_PATH] = {messageId: message.id, amount, eventId: foundry.utils.randomID()};
  });

  // Carry provenance on this exact update, including unlinked token actors.
  // Lift the temporary field into the broadcast operation before persistence.
  // A canceled update never reaches the post-update hook.
  Hooks.on("preUpdateActor", (actor, changed, operation) => {
    const flags = changed.flags?.[MODULE];
    const stamp = changed[MARKER_PATH] ?? flags?.[MARKER];
    if (!stamp) return;
    delete changed[MARKER_PATH];
    if (flags) {
      delete flags[MARKER];
      if (!Object.keys(flags).length) delete changed.flags[MODULE];
      if (!Object.keys(changed.flags).length) delete changed.flags;
    }
    const hp = actor.system?.attributes?.hp;
    if (!Number.isFinite(hp?.value)) return;
    operation[MODULE] = {...operation[MODULE], [MARKER]: {
      ...stamp, before: {value: hp.value, temp: hp.temp ?? 0}
    }};
  });

  Hooks.on("updateActor", (actor, changed, operation) => {
    if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
    const hp = actor.system?.attributes?.hp;
    if (!Number.isFinite(hp?.value)) return;
    const previous = observedHp.get(actor);
    observedHp.set(actor, {uuid: actor.uuid, value: hp.value, temp: hp.temp ?? 0});
    const stamp = operation[MODULE]?.[MARKER];
    if (!stamp?.before || !stamp.eventId || !Number.isSafeInteger(stamp.amount)) return;
    const message = game.messages.get(stamp.messageId);
    const source = sourceOf(message);
    if (!source) return;
    // Two clients can submit absolute HP values from the same old sheet.
    // Use the GM's last observed state for successive commits to this actor.
    const before = previous?.uuid === actor.uuid ? previous : stamp.before;
    const amount = appliedAmount(stamp.amount, before, changed);
    if (!Number.isSafeInteger(amount) || amount <= 0) return;
    return onApplied({
      kind: stamp.amount > 0 ? "damage" : "healing",
      amount, ...source,
      targetTokenUuid: actor.isToken ? actor.token?.uuid ?? null : null,
      targetActorUuid: actor.uuid,
      eventId: stamp.eventId, pulseId: message.uuid
    });
  });
}
