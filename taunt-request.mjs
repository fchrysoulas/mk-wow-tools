const ID = "mk-wow-tools";
const STAMP = "tauntUse";
const ACTIVITY_ID = "mkTauntClass0001";

function isTaunt(item, activity) {
  if (!item?.isEmbedded || item.type !== "feat" || item.getFlag(ID, "tauntMode") !== "class" || activity?.id !== ACTIVITY_ID) return false;
  // dnd5e normalizes the prepared cost of non-scalar activations (including
  // a Bonus Action) to null. The pack's authored value is one.
  if (activity.type !== "utility" || activity.activation?.type !== "bonus" || (activity.activation.value ?? 1) !== 1) {
    throw new Error("The Taunt feature needs its Utility activity with an activation cost of one Bonus Action.");
  }
  return true;
}

function activeEncounter() {
  const combat = game.combats.active;
  if (!globalThis.canvas?.ready || !combat?.started || !combat.getFlag(ID, "enabled")) {
    throw new Error("Taunt requires a started encounter on this scene with threat enabled.");
  }
  return combat;
}

function findSource(combat, actor, speaker) {
  if (!actor || (speaker?.scene && speaker.scene !== canvas.scene.id) || (speaker?.actor && speaker.actor !== actor.id)) {
    throw new Error("The Taunt item must belong to a combatant on this scene.");
  }
  let matches = combat.combatants.contents.filter(c => c.token?.parent === canvas.scene && c.actor?.uuid === actor.uuid);
  if (speaker?.token) matches = matches.filter(c => c.token.id === speaker.token);
  else if (actor.isToken) matches = matches.filter(c => c.token.uuid === actor.token?.uuid);
  else {
    const controlled = matches.filter(c => c.token.object?.controlled);
    if (controlled.length) matches = controlled;
  }
  if (matches.length !== 1) throw new Error("Select the acting character's token to identify one combatant for this Taunt.");
  return matches[0];
}

function validate(combat, source, enemy, author) {
  if (!source?.actor?.testUserPermission(author, "OWNER")) throw new Error("You must own the character using the Taunt item.");
  if (!source.token || source.token.parent !== canvas.scene || combat.combatant?.id !== source.id) {
    throw new Error("Use the Taunt Bonus Action on the acting character's turn.");
  }
  if (!enemy?.actor || !enemy.token || source === enemy || source.token.parent !== enemy.token.parent
    || enemy.token.disposition !== CONST.TOKEN_DISPOSITIONS.HOSTILE
    || (!author.isGM && (enemy.hidden || enemy.token.hidden))) {
    throw new Error("Target exactly one available enemy in this encounter.");
  }
}

// D&D5e 6 captures target descriptors before the configuration dialog. Stamp
// only this use's native card; canceling the use creates no card and no effect.
function prepareUse(activity, _config, _dialog, message) {
  try {
    const item = activity.item;
    if (!isTaunt(item, activity)) return;
    if (!game.users.activeGM) throw new Error("An active GM must be connected to resolve Taunt.");
    if (message.create === false) throw new Error("Use the Taunt item with its native chat card enabled.");
    const combat = activeEncounter();
    const data = message.data;
    const source = findSource(combat, item.actor, data.speaker);
    const targets = data.system?.targets;
    const enemy = targets?.length === 1 && combat.combatants.contents.find(c => c.token?.uuid === targets[0].token);
    validate(combat, source, enemy, game.user);
    if (!game.user.isGM && (!enemy.token.object?.isVisible || enemy.token.object.detectionFilter || enemy.token.isSecret)) {
      throw new Error("The selected enemy is unavailable.");
    }
    data.speaker = {...data.speaker, scene: canvas.scene.id, token: source.token.id, actor: source.actor.id};
    data.flags ??= {};
    data.flags[ID] ??= {};
    data.flags[ID][STAMP] = {id: foundry.utils.randomID(), combatId: combat.id, round: combat.round, turn: combat.turn,
      sourceId: source.id, enemyId: enemy.id};
  } catch (error) {
    ui.notifications.warn(error.message);
    return false;
  }
}

function readUse(message, stamp, author) {
  const combat = activeEncounter();
  if (combat.id !== stamp.combatId || combat.round !== stamp.round || combat.turn !== stamp.turn) {
    throw new Error("The encounter turn changed before Taunt could resolve.");
  }
  const source = combat.combatants.get(stamp.sourceId);
  const enemy = combat.combatants.get(stamp.enemyId);
  const {speaker, system} = message;
  if (!source?.token || !enemy?.token || speaker.scene !== source.token.parent.id || speaker.token !== source.token.id
    || speaker.actor !== source.actor?.id || system.targets?.length !== 1 || system.targets[0].token !== enemy.token.uuid) {
    throw new Error("The Taunt card does not match the original combatants.");
  }
  // Resolve the owned copy on the acting actor. Compendium references, card
  // labels and the submitting client's flags cannot grant the ability.
  const item = source.actor.items.get(system.item?.id);
  const activity = item?.system.activities?.get(system.activity?.id);
  if (!item || item.actor !== source.actor || !activity || system.item.uuid !== item.uuid
    || system.activity.uuid !== activity.uuid || system.activity.type !== "utility") {
    throw new Error("The original Taunt feature is unavailable on the acting character.");
  }
  if (!isTaunt(item, activity)) throw new Error("The item is missing its configured Taunt activity.");
  validate(combat, source, enemy, author);
  return {combat, source, enemy, item};
}

async function resolveMessage(message, stamp, author, attempt, handled) {
  let outcome;
  try {
    const {combat, source, enemy, item} = readUse(message, stamp, author);
    const requestId = "item_" + stamp.id;
    const receipts = handled.get(combat) ?? new Set();
    if (receipts.has(requestId) || combat.getFlag(ID, "taunts")?.seen?.[requestId]) return;
    receipts.add(requestId);
    handled.set(combat, receipts);
    const resolveUse = async () => {
      readUse(message, stamp, author);
      const text = `Confirm that ${source.name} can spend a Bonus Action on ${item.name} against ${enemy.name}. Apply the redirect to ${enemy.name}'s next attack roll if ${source.name} is a legal target?`;
      const approved = await foundry.applications.api.DialogV2.confirm({window: {title: "Confirm Taunt"},
        content: foundry.utils.escapeHTML(text), rejectClose: false});
      if (!approved) return false;
      if (game.users.activeGM?.id !== game.user.id) throw new Error("The active GM changed before Taunt could resolve.");
      readUse(message, stamp, author);
      return true;
    };
    const applied = await attempt({combat, source, enemy, requestId, round: stamp.round, turn: stamp.turn, resolveUse});
    outcome = applied
      ? `${source.name} used ${item.name}. The next attack roll by ${enemy.name} must target ${source.name} if legal before the start of ${source.name}'s next turn.`
      : "Taunt canceled.";
  } catch (error) {
    outcome = error.message || "Taunt could not be resolved.";
  }
  return foundry.documents.ChatMessage.implementation.create({
    content: foundry.utils.escapeHTML(outcome), whisper: [...new Set([author.id, game.user.id])]
  });
}

export function registerTauntRequests({attempt}) {
  const handled = new WeakMap();
  Hooks.on("dnd5e.preUseActivity", prepareUse);
  Hooks.on("createChatMessage", (message, _operation, userId) => {
    if (message.type !== "usage" || !game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
    const stamp = message.getFlag(ID, STAMP);
    if (!stamp || typeof stamp.id !== "string" || !/^[a-zA-Z0-9]{16}$/.test(stamp.id) || message.author?.id !== userId) return;
    const author = game.users.get(userId);
    if (author) return resolveMessage(message, {...stamp}, author, attempt, handled).catch(error => ui.notifications.warn(error.message));
  });
}
