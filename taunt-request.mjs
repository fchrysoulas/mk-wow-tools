const ID = "mk-wow-tools";
const COMMAND = "/mk-taunt";
const REQUEST = "warriorTauntRequest";

function assertRequest(proposal, author) {
  const combat = game.combats.active;
  if (!author || !combat?.started || !combat.getFlag(ID, "enabled") || combat.id !== proposal.combatId) {
    throw new Error("Warrior Taunt requires an active encounter with threat enabled.");
  }
  const source = combat.combatants.get(proposal.sourceId);
  const enemy = combat.combatants.get(proposal.enemyId);
  if (!source?.actor?.testUserPermission(author, "OWNER")) throw new Error("Select a Warrior you own.");
  if (combat.round !== proposal.round || combat.turn !== proposal.turn || combat.combatant?.id !== source.id) {
    throw new Error("Warrior Taunt uses a Bonus Action on the Warrior's turn.");
  }
  if (!enemy?.actor || !source.token || source === enemy || source.token.parent !== enemy.token?.parent
    || !globalThis.canvas?.ready || source.token.parent !== canvas.scene || enemy.token.disposition !== CONST.TOKEN_DISPOSITIONS.HOSTILE) {
    throw new Error("Target one enemy in the same encounter on this scene.");
  }
  if (!author.isGM && (enemy.hidden || enemy.token.hidden)) throw new Error("The selected enemy is unavailable.");
  const grid = source.token.parent.grid;
  const units = String(grid.units).trim().toLowerCase();
  const perFoot = {"ft": 1, "ft.": 1, foot: 1, feet: 1, m: 0.3048, meters: 0.3048, metres: 0.3048}[units];
  // Occupied 3D cells account for Large creatures and elevation. The GM
  // measures gridless maps and custom units when confirming the request.
  let measured = false;
  if (typeof perFoot === "number" && !grid.isGridless) {
    const starts = source.token.getOccupiedGridSpaceOffsets();
    const ends = enemy.token.getOccupiedGridSpaceOffsets();
    if (starts.length && ends.length) {
      measured = true;
      if (!starts.some(start => ends.some(end => grid.measurePath([start, end]).distance <= 30 * perFoot + 1e-8))) {
        throw new Error("Warrior Taunt has a range of 30 feet.");
      }
    }
  }
  return {combat, source, enemy, measured};
}

function tauntDC(actor) {
  const prof = actor.system?.attributes?.prof;
  const strength = actor.system?.abilities?.str?.mod;
  if (!Number.isInteger(prof) || !Number.isInteger(strength)) {
    throw new Error("The Warrior needs a Proficiency Bonus and a Strength modifier on their sheet.");
  }
  return 8 + prof + strength;
}

async function submitRequest() {
  const gm = game.users.activeGM;
  if (!gm) throw new Error("An active GM must be connected to resolve Warrior Taunt.");
  const selected = globalThis.canvas?.tokens?.controlled ?? [];
  const targets = [...game.user.targets];
  if (selected.length !== 1 || targets.length !== 1) throw new Error("Select one Warrior you own and target exactly one enemy.");
  const combat = game.combats.active;
  const combatantId = token => combat?.combatants.find(c => c.token?.uuid === token.document.uuid)?.id;
  const proposal = {combatId: combat?.id, round: combat?.round, turn: combat?.turn,
    sourceId: combatantId(selected[0]), enemyId: combatantId(targets[0])};
  assertRequest(proposal, game.user);
  if (!game.user.isGM && (!targets[0].isVisible || targets[0].detectionFilter || targets[0].document.isSecret)) {
    throw new Error("The selected enemy is unavailable.");
  }
  const message = await foundry.documents.ChatMessage.implementation.create({
    content: "Warrior Taunt requested. The GM will confirm eligibility and resolve the Wisdom save.",
    whisper: [gm.id], flags: {[ID]: {[REQUEST]: proposal}}
  });
  if (message) ui.notifications.info("Warrior Taunt request sent to the GM.");
  return message;
}

async function resolveRequest(message, userId, attempt) {
  const author = game.users.get(userId);
  const proposal = message.getFlag(ID, REQUEST);
  if (!proposal || message.author?.id !== userId || !author || !message.whisper.includes(game.user.id)) return;
  const reply = text => foundry.documents.ChatMessage.implementation.create({
    content: foundry.utils.escapeHTML(text), whisper: [...new Set([author.id, game.user.id])]
  });
  let outcome;
  try {
    const {combat, source, enemy} = assertRequest(proposal, author);
    const rollSave = async () => {
      const {measured} = assertRequest(proposal, author);
      const check = measured ? "Range is within 30 feet." : "Confirm the target is within 30 feet.";
      const text = `${author.name} requests ${source.name} taunt ${enemy.name}. ${check} Confirm Warrior 3 training, Defensive Stance, an available Bonus Action, and that the enemy can perceive the Warrior. Roll its DC ${tauntDC(source.actor)} Wisdom save?`;
      const allowed = await foundry.applications.api.DialogV2.confirm({window: {title: "Warrior Taunt"},
        content: foundry.utils.escapeHTML(text), rejectClose: false});
      if (!allowed) return null;
      if (game.users.activeGM?.id !== game.user.id) throw new Error("The active GM changed. Request Taunt again.");
      assertRequest(proposal, author);
      const dc = tauntDC(source.actor);
      const rolls = await enemy.actor.rollSavingThrow({ability: "wis", target: dc}, {configure: true}, {create: false});
      if (!rolls?.length) return null;
      const total = rolls[0].total;
      if (!Number.isFinite(total)) throw new Error("The Wisdom save returned no result.");
      return {dc, total, failed: total < dc};
    };
    const result = await attempt({combat, source, enemy, requestId: message.id, round: proposal.round,
      turn: proposal.turn, rollSave});
    outcome = result
      ? `${source.name} taunts ${enemy.name}. Wisdom save ${result.total} against DC ${result.dc}. ${result.failed ? "Failed. The next attack roll must target the Warrior if legal." : "Succeeded."} Taunt recharges at the start of the Warrior's second subsequent turn.`
      : "Warrior Taunt canceled. The Warrior keeps the use.";
  } catch (error) {
    outcome = error.message || "Warrior Taunt could not be resolved.";
  }
  return reply(outcome);
}

async function install() {
  const user = game.user;
  let macro = game.macros.find(m => m.author?.id === user.id && m.type === "chat" && m.command === COMMAND);
  if (macro && Object.values(user.hotbar).includes(macro.id)) {
    ui.notifications.info("Warrior Taunt is already on your hotbar.");
    return macro;
  }
  if (Array.from({length: 50}, (_, i) => i + 1).every(slot => slot in user.hotbar)) {
    throw new Error("Your hotbar is full. Use /mk-taunt in chat or free a slot.");
  }
  if (!macro) {
    try {
      macro = await foundry.documents.Macro.implementation.create({
        name: "Warrior Taunt", type: "chat", author: user.id, command: COMMAND, img: "icons/svg/target.svg"
      });
    } catch {
      throw new Error("Could not create a chat macro. Use /mk-taunt in chat or the threat panel.");
    }
    if (!macro) throw new Error("Macro creation was canceled. Use /mk-taunt in chat.");
  }
  await user.assignHotbarMacro(macro);
  const slot = Object.keys(user.hotbar).find(key => user.hotbar[key] === macro.id);
  ui.notifications.info(`Warrior Taunt assigned to hotbar slot ${slot}.`);
  return macro;
}

export function registerTauntRequests({attempt}) {
  // Coalesce double clicks on this client while document creation is pending.
  let installing;
  let submitting;
  function report(error) { ui.notifications.warn(error.message || String(error)); }
  function taunt() {
    submitting ??= submitRequest().catch(report).finally(() => { submitting = null; });
    return submitting;
  }
  function installTauntMacro() {
    installing ??= install().catch(report).finally(() => { installing = null; });
    return installing;
  }
  Hooks.on("chatMessage", (_chat, content) => {
    if (content.trim().toLowerCase() !== COMMAND) return;
    void taunt();
    return false;
  });
  Hooks.on("createChatMessage", (message, _operation, userId) => {
    if (!game.user.isGM || game.users.activeGM?.id !== game.user.id || !message.getFlag(ID, REQUEST)) return;
    return resolveRequest(message, userId, attempt).catch(report);
  });
  return {taunt, installTauntMacro};
}
