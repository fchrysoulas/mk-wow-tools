const ID = "mk-wow-tools";
const COMMAND = "/mk-taunt";
const REQUEST = "tauntRequest";
const LEGACY_REQUEST = "warriorTauntRequest";
const ICON = "icons/svg/target.svg";

function abilityLabel(value = "") {
  if (typeof value !== "string" || value.length > 80 || !/^[\p{L}\p{M}\p{N} .,'’&():/–—-]*$/u.test(value)) {
    throw new Error("Enter an ability name of up to 80 characters using plain text.");
  }
  return value.trim();
}

function chooseMode() {
  const content = document.createElement("div");
  content.innerHTML = '<p>Already resolved a class ability that redirects the next attack? Record it here. A trained Warrior can ask the GM to roll Taunt instead.</p>'
    + '<label>Class ability name (optional) <input name="ability" maxlength="80" type="text"></label>';
  return foundry.applications.api.DialogV2.wait({window: {title: "Taunt"}, content, rejectClose: false, buttons: [
    {action: "class", label: "Record resolved taunt", default: true,
      callback: (_event, button) => ({mode: "class", ability: button.form.elements.ability.value})},
    {action: "warrior", label: "Roll Warrior Taunt", callback: () => ({mode: "warrior"})}
  ]});
}

function assertRequest(proposal, author) {
  const combat = game.combats.active;
  if (!author || !combat?.started || !combat.getFlag(ID, "enabled") || combat.id !== proposal.combatId) {
    throw new Error("Taunt requires an active encounter with threat enabled.");
  }
  const source = combat.combatants.get(proposal.sourceId);
  const enemy = combat.combatants.get(proposal.enemyId);
  if (!source?.actor?.testUserPermission(author, "OWNER")) throw new Error("Select a character you own.");
  if (combat.round !== proposal.round || combat.turn !== proposal.turn) {
    throw new Error("The encounter turn changed. Request Taunt again if the ability still applies.");
  }
  if (proposal.mode === "warrior" && combat.combatant?.id !== source.id) {
    throw new Error("Warrior Taunt uses a Bonus Action on the Warrior's turn.");
  }
  if (!enemy?.actor || !source.token || source === enemy || source.token.parent !== enemy.token?.parent
    || !globalThis.canvas?.ready || source.token.parent !== canvas.scene || enemy.token.disposition !== CONST.TOKEN_DISPOSITIONS.HOSTILE) {
    throw new Error("Target one enemy in the same encounter on this scene.");
  }
  if (!author.isGM && (enemy.hidden || enemy.token.hidden)) throw new Error("The selected enemy is unavailable.");
  if (proposal.mode === "class") return {combat, source, enemy};
  if (proposal.mode !== "warrior") throw new Error("Choose a supported Taunt mode.");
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

async function submitRequest(options) {
  const gm = game.users.activeGM;
  if (!gm) throw new Error("An active GM must be connected to resolve Taunt.");
  const selected = globalThis.canvas?.tokens?.controlled ?? [];
  const targets = [...game.user.targets];
  if (selected.length !== 1 || targets.length !== 1) throw new Error("Select one character you own and target exactly one enemy.");
  const combat = game.combats.active;
  const combatantId = token => combat?.combatants.find(c => c.token?.uuid === token.document.uuid)?.id;
  const proposal = {combatId: combat?.id, round: combat?.round, turn: combat?.turn,
    sourceId: combatantId(selected[0]), enemyId: combatantId(targets[0])};
  const modeChoice = options ?? await chooseMode();
  if (!modeChoice) return;
  proposal.mode = modeChoice.mode;
  proposal.ability = abilityLabel(modeChoice.ability);
  assertRequest(proposal, game.user);
  if (!game.user.isGM && (!targets[0].isVisible || targets[0].detectionFilter || targets[0].document.isSecret)) {
    throw new Error("The selected enemy is unavailable.");
  }
  const message = await foundry.documents.ChatMessage.implementation.create({
    content: proposal.mode === "warrior" ? "Warrior Taunt requested. The GM will confirm eligibility and resolve the Wisdom save."
      : foundry.utils.escapeHTML(`Resolved taunt requested: ${proposal.ability || "class ability"}. Awaiting GM confirmation.`),
    whisper: [gm.id], flags: {[ID]: {[REQUEST]: proposal}}
  });
  if (message) ui.notifications.info("Taunt request sent to the GM.");
  return message;
}

async function resolveRequest(message, userId, proposal, attempt) {
  const author = game.users.get(userId);
  if (!proposal || message.author?.id !== userId || !author || !message.whisper.includes(game.user.id)) return;
  const reply = text => foundry.documents.ChatMessage.implementation.create({
    content: foundry.utils.escapeHTML(text), whisper: [...new Set([author.id, game.user.id])]
  });
  let outcome;
  try {
    const ability = abilityLabel(proposal.ability) || "class ability";
    const {combat, source, enemy} = assertRequest(proposal, author);
    const warrior = proposal.mode === "warrior";
    const resolveUse = async () => {
      const {measured} = assertRequest(proposal, author);
      const check = measured ? "Range is within 30 feet." : "Confirm the target is within 30 feet.";
      const text = warrior
        ? `${author.name} requests ${source.name} taunt ${enemy.name}. ${check} Confirm Warrior 3 training, Defensive Stance, an available Bonus Action, and that the enemy can perceive the Warrior. Roll its DC ${tauntDC(source.actor)} Wisdom save?`
        : `${author.name} requests that ${source.name} redirect the next attack from ${enemy.name} using ${ability}. Confirm the ability was legally used at this time and range, its cost and recharge were handled, and any required attack or save already produced this effect. Apply the one-attack redirect?`;
      const allowed = await foundry.applications.api.DialogV2.confirm({window: {title: warrior ? "Warrior Taunt" : "Confirm resolved taunt"},
        content: foundry.utils.escapeHTML(text), rejectClose: false});
      if (!allowed) return null;
      if (game.users.activeGM?.id !== game.user.id) throw new Error("The active GM changed. Request Taunt again.");
      assertRequest(proposal, author);
      if (!warrior) return {failed: true};
      const dc = tauntDC(source.actor);
      const rolls = await enemy.actor.rollSavingThrow({ability: "wis", target: dc}, {configure: true}, {create: false});
      if (!rolls?.length) return null;
      const total = rolls[0].total;
      if (!Number.isFinite(total)) throw new Error("The Wisdom save returned no result.");
      return {dc, total, failed: total < dc};
    };
    const result = await attempt({combat, source, enemy, requestId: message.id, round: proposal.round,
      turn: proposal.turn, mode: proposal.mode, resolveUse});
    if (!result) outcome = warrior ? "Warrior Taunt canceled. The Warrior keeps the use." : "Taunt tracking canceled.";
    else if (warrior) {
      outcome = `${source.name} taunts ${enemy.name}. Wisdom save ${result.total} against DC ${result.dc}. ${result.failed ? "Failed. The next attack roll must target the Warrior if legal." : "Succeeded."} Taunt recharges at the start of the Warrior's second subsequent turn.`;
    } else {
      outcome = `${source.name} used ${ability}. The next attack roll by ${enemy.name} must target ${source.name} if legal before the start of ${source.name}'s next turn.`;
    }
  } catch (error) {
    outcome = error.message || "Taunt could not be resolved.";
  }
  return reply(outcome);
}

async function install() {
  const user = game.user;
  const matching = game.macros.filter(m => m.author?.id === user.id && m.type === "chat" && m.command === COMMAND);
  let macro = matching.find(m => Object.values(user.hotbar).includes(m.id)) ?? matching[0];
  if (macro && Object.values(user.hotbar).includes(macro.id)) {
    ui.notifications.info("Taunt is already on your hotbar.");
    return macro;
  }
  if (Array.from({length: 50}, (_, i) => i + 1).every(slot => slot in user.hotbar)) {
    throw new Error("Your hotbar is full. Use /mk-taunt in chat or free a slot.");
  }
  if (!macro) {
    try {
      macro = await foundry.documents.Macro.implementation.create({
        name: "Taunt", type: "chat", author: user.id, command: COMMAND, img: ICON
      });
    } catch {
      throw new Error("Could not create a chat macro. Use /mk-taunt in chat or the threat panel.");
    }
    if (!macro) throw new Error("Macro creation was canceled. Use /mk-taunt in chat.");
  }
  await user.assignHotbarMacro(macro);
  const slot = Object.keys(user.hotbar).find(key => user.hotbar[key] === macro.id);
  ui.notifications.info(`Taunt assigned to hotbar slot ${slot}.`);
  return macro;
}

export function registerTauntRequests({attempt}) {
  // Coalesce double clicks on this client while document creation is pending.
  let installing;
  let submitting;
  function report(error) { ui.notifications.warn(error.message || String(error)); }
  function taunt(options) {
    submitting ??= submitRequest(options).catch(report).finally(() => { submitting = null; });
    return submitting;
  }
  function installTauntMacro() {
    installing ??= install().catch(report).finally(() => { installing = null; });
    return installing;
  }
  Hooks.on("chatMessage", (_chat, content) => {
    const command = /^\/mk-taunt(?:\s+([\s\S]+))?$/i.exec(content.trim());
    if (!command) return;
    const argument = command[1]?.trim();
    if (!argument) void taunt();
    else if (argument.toLowerCase() === "--warrior") void taunt({mode: "warrior"});
    else void taunt({mode: "class", ability: argument});
    return false;
  });
  Hooks.on("createChatMessage", (message, _operation, userId) => {
    if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
    let proposal = message.getFlag(ID, REQUEST);
    if (!proposal) {
      const legacy = message.getFlag(ID, LEGACY_REQUEST);
      if (!legacy) return;
      proposal = {...legacy, mode: "warrior"};
    }
    return resolveRequest(message, userId, proposal, attempt).catch(report);
  });
  // The original macro contained this same chat command. Rename stock copies
  // in place on login so every hotbar slot continues pointing to its own ID.
  const legacyMacros = game.macros?.filter(m => m.author?.id === game.user.id && m.type === "chat"
    && m.command === COMMAND && m.name === "Warrior Taunt" && m.img === ICON) ?? [];
  for (const macro of legacyMacros) void macro.update({name: "Taunt"}).catch(report);
  return {taunt, installTauntMacro};
}
