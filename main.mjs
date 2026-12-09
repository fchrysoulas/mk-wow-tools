import { registerApplicationHooks } from "./application.mjs";
import { applyEvent } from "./ledger.mjs";
import { registerPanel } from "./panel.mjs";
import { predictTarget } from "./prediction.mjs";
import { meterClass } from "./meter-classes.mjs";
import { registerOverhead } from "./overhead.mjs";
import { registerTauntRequests } from "./taunt-request.mjs";
import { registerTauntAttacks } from "./taunt-attacks.mjs";
import { activeTaunt, checkTauntUse, recordTaunt } from "./taunt-state.mjs";

const ID = "mk-wow-tools";
const flag = (combat, key) => combat.getFlag(ID, key);
const writer = () => game.user.isGM && game.users.activeGM?.id === game.user.id;
const hostile = c => c.token?.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE;
const party = c => c.token && !hostile(c) && (c.actor?.type === "character" || c.actor?.hasPlayerOwner);
const combatants = combat => combat.combatants.contents;
const witnessing = (combat, c) => !c.defeated && flag(combat, "witnesses")?.[c.id] !== false;
let writes = Promise.resolve();

// All GM controls and automatic events share one writer and queue. Read flags
// inside the queue to include changes that arrived during a prior server write.
function enqueue(combat, operation) {
  const task = writes.then(async () => {
    if (!writer()) throw new Error("The active GM manages threat.");
    if (!combat || !game.combats.has(combat.id)) return;
    await operation();
  });
  writes = task.catch(() => {});
  return task;
}

function visible(c) {
  if (game.user.isGM) return true;
  const token = c.token?.object;
  return !c.hidden && !c.token?.hidden && !c.token?.isSecret && c.visible !== false
    && !!token?.isVisible && !token.detectionFilter;
}

function conscious(c) {
  const hp = c.actor?.system?.attributes?.hp?.value;
  return !c.defeated && !c.isDefeated && !(Number.isFinite(hp) && hp <= 0)
    && !c.actor?.statuses?.has("dead") && !c.actor?.statuses?.has("unconscious");
}

function targetIds(combat, enemy) {
  return combatants(combat).filter(c => party(c) && conscious(c) && c.token.parent === enemy.token.parent).map(c => c.id);
}

function threatTarget(combat, enemy, {includeTaunt = true} = {}) {
  const ledger = flag(combat, "ledger");
  const scores = ledger?.scores?.[enemy.id];
  const candidates = targetIds(combat, enemy);
  const preferred = predictTarget(scores, candidates, ledger?.leaders?.[enemy.id]);
  const override = flag(combat, "overrides")?.[enemy.id];
  let id = preferred.id;
  let reason = "";
  if (candidates.includes(override)) {
    id = override;
    reason = "GM override";
  }
  if (includeTaunt) {
    const taunt = activeTaunt(combat, enemy.id, flag(combat, "taunts"));
    if (taunt && candidates.includes(taunt.sourceId)) {
      id = taunt.sourceId;
      reason = "Taunt";
    }
  }
  return {target: combat.combatants.get(id), reason, tied: preferred.tied, scores};
}

const attempts = new Set();

async function attemptTaunt({combat, source, enemy, requestId, round, turn, mode, resolveUse}) {
  const key = source.uuid ?? `${combat.id}/${source.id}`;
  function validate() {
    if (!writer() || combat !== game.combats.active || !combat.started || !flag(combat, "enabled")
        || !combat.combatant || combat.round !== round || combat.turn !== turn) {
      throw new Error("The encounter or turn changed. Request Taunt again.");
    }
    if (mode === "warrior" && combat.combatant.id !== source.id) throw new Error("Warrior Taunt requires your own turn.");
    if (combat.combatants.get(source.id) !== source || combat.combatants.get(enemy.id) !== enemy
        || !party(source) || !hostile(enemy) || !conscious(source) || !conscious(enemy)
        || source.token.parent !== enemy.token.parent) throw new Error("These combatants cannot resolve Taunt.");
    checkTauntUse(flag(combat, "taunts"), source.id, requestId, round, mode);
  }
  validate();
  if (attempts.has(key)) throw new Error("A Taunt request is already being resolved for this character.");
  attempts.add(key);
  try {
    const result = await resolveUse();
    if (!result) return null;
    await enqueue(combat, async () => {
      validate();
      const sourceTurn = combat.turns.findIndex(c => c.id === source.id);
      if (sourceTurn < 0) throw new Error("The character is no longer in initiative.");
      const state = recordTaunt(flag(combat, "taunts"), {
        sourceId: source.id, enemyId: enemy.id, requestId, round, failed: result.failed, mode,
        expiresRound: turn < sourceTurn ? round : round + 1
      });
      await combat.setFlag(ID, "taunts", state);
    });
    return result;
  } finally { attempts.delete(key); }
}

function resolveTauntedAttack(activity, config = {}, messageConfig = {}) {
  const combat = game.combats.active;
  if (!writer() || !combat?.started || !flag(combat, "enabled") || !globalThis.canvas?.ready) return null;
  const state = flag(combat, "taunts");
  if (!state?.pending || !Object.values(state.pending).some(Boolean)) return null;
  const actor = activity.actor ?? activity.item?.actor;
  if (!actor) return null;
  const matches = combatants(combat).filter(c => hostile(c) && c.token?.parent === canvas.scene && c.actor?.uuid === actor.uuid);
  if (!matches.length) return null;
  const controlled = matches.filter(c => c.token.object?.controlled);
  const card = config?.event?.target?.closest?.("[data-message-id]");
  const originId = messageConfig?.data?.system?.origin ?? card?.dataset.messageId;
  const speaker = messageConfig?.data?.speaker ?? (originId && game.messages.get(originId)?.speaker);
  let enemy;
  if (actor.isToken) enemy = matches.find(c => c.token.uuid === actor.token?.uuid);
  else if (speaker?.token) enemy = matches.find(c => c.token.id === speaker.token && (!speaker.scene || c.token.parent.id === speaker.scene));
  else if (matches.length === 1) enemy = matches[0];
  else if (controlled.length === 1) enemy = controlled[0];
  else if (matches.some(c => activeTaunt(combat, c.id, state))) {
    throw new Error("Select the attacking enemy token so Foundry can resolve its Taunt.");
  }
  if (!enemy) return null;
  const taunt = activeTaunt(combat, enemy.id, state);
  if (!taunt) return null;
  const source = combat.combatants.get(taunt.sourceId);
  const {target} = threatTarget(combat, enemy, {includeTaunt: false});
  return {id: taunt.id, combat, enemy, attackerToken: enemy.token.object,
    taunterToken: source && conscious(source) ? source.token?.object : null,
    fallbackToken: target?.token?.object ?? null, round: combat.round, turnId: combat.combatant?.id};
}

function consumeTaunt(context) {
  const {combat, enemy, id, round, turnId} = context;
  return enqueue(combat, async () => {
    const state = flag(combat, "taunts");
    if (state?.pending?.[enemy.id]?.id !== id) return;
    await combat.setFlag(ID, "taunts", {...state, pending: {...state.pending, [enemy.id]: null}});
    if (combat !== game.combats.active || !combat.started || !flag(combat, "enabled") || !globalThis.canvas?.ready
        || canvas.scene !== enemy.token?.parent || round !== combat.round || turnId !== combat.combatant?.id) return;
    const {target} = threatTarget(combat, enemy);
    canvas.tokens.setTargets(target?.token ? [target.token.id] : [], {mode: "replace"});
  });
}

async function targetOnTurnStart(combat, previous, current) {
  if (!writer() || !current.combatantId || !flag(combat, "enabled")) return;
  if (previous?.combatantId === current.combatantId && previous.round === current.round) return;
  // An HP application may already have queued a ledger update when Next Turn
  // is clicked. Only use the result if this turn is still current.
  await writes;
  const pending = flag(combat, "taunts")?.pending;
  if (pending && Object.keys(pending).some(id => pending[id] && !activeTaunt(combat, id, {pending}))) {
    await enqueue(combat, async () => {
      const state = flag(combat, "taunts");
      const remaining = {...state.pending};
      for (const id of Object.keys(remaining)) {
        if (!activeTaunt(combat, id, state)) remaining[id] = null;
      }
      await combat.setFlag(ID, "taunts", {...state, pending: remaining});
    });
  }
  if (!writer() || combat !== game.combats.active || !combat.started || !flag(combat, "enabled")) return;
  const enemy = combat.combatant;
  if (combat.round !== current.round || enemy?.id !== current.combatantId || !hostile(enemy) || !conscious(enemy)) return;
  if (!globalThis.canvas?.ready || enemy.token.parent !== canvas.scene) return;
  const {target} = threatTarget(combat, enemy);
  const tokenId = target?.token?.id;
  canvas.tokens.setTargets(tokenId ? [tokenId] : [], {mode: "replace"});
}

// Resolve against the full ledger first. A concealed winner must never
// promote a visible runner-up or reveal which effect chose the winner.
function describeTarget(combat, enemy) {
  const {target, reason, tied, scores} = threatTarget(combat, enemy);
  if (target && visible(target)) return {name: target.name, reason};
  if (target) return {status: "Target unknown"};
  if (tied) return {status: "Threat tied"};
  return {status: Object.values(scores ?? {}).some(value => value > 0) ? "No eligible target" : "No threat yet"};
}

export function overheadLabels() {
  const labels = new Map();
  const combat = game.combats.active;
  if (!combat?.started || !flag(combat, "enabled")) return labels;
  const participants = combatants(combat);
  for (const enemy of participants.filter(c => hostile(c) && conscious(c) && visible(c))) {
    const target = describeTarget(combat, enemy);
    labels.set(enemy.token.uuid, target.status ?? `Target: ${target.name}`);
  }
  return labels;
}

function view() {
  const combat = game.combats.active;
  const data = { active: !!combat, enabled: false, enemies: [], sources: [], isGM: writer(), gmViewer: game.user.isGM };
  if (!combat) return data;
  const enabled = flag(combat, "enabled");
  data.enabled = !!enabled;
  data.autoEnableOnStart = !combat.started && enabled == null;
  if (!data.enabled) return data;
  const participants = combatants(combat).filter(visible);
  const tanks = flag(combat, "tanks") ?? {};
  const scores = flag(combat, "ledger")?.scores ?? {};
  data.sources = participants.filter(party).map(c => {
    const {color, classOptions, displayClass} = meterClass(c.actor);
    return {
      id: c.id, name: c.name, tank: tanks[c.id] === true, isMine: !game.user.isGM && !!c.actor?.isOwner,
      color, ...(data.isGM ? {classOptions, displayClass} : {})
    };
  });
  const enemies = participants.filter(hostile);
  if (!game.user.isGM) {
    // Foundry keeps targets in selection order. Match the exact scene token
    // against visible combatants, including distinct copies of one actor.
    const enemyByToken = new Map(enemies.map(c => [c.token.uuid, c.id]));
    data.targetedEnemyId = null;
    for (const token of game.user.targets ?? []) {
      const enemyId = enemyByToken.get(token.document.uuid);
      if (enemyId) data.targetedEnemyId = enemyId;
    }
  }
  data.enemies = enemies.map(c => {
    let target;
    if (!combat.started) target = {status: "Combat not started"};
    else if (!conscious(c)) target = {status: c.defeated || c.isDefeated ? "Defeated" : "Unconscious"};
    else target = describeTarget(combat, c);
    return {
      id: c.id, name: c.name, witness: flag(combat, "witnesses")?.[c.id] !== false,
      targetLabel: target.status ?? target.name, targetReason: target.reason ?? "",
      override: data.isGM ? flag(combat, "overrides")?.[c.id] : null,
      pendingTaunt: data.isGM ? activeTaunt(combat, c.id, flag(combat, "taunts"))?.id : null,
      entries: data.sources.map(source => ({
        id: source.id, name: source.name, isMine: source.isMine, color: source.color, score: scores[c.id]?.[source.id] ?? 0
      })).sort((a, b) => b.score - a.score)
    };
  });
  return data;
}

function enable(value) {
  const combat = game.combats.active;
  return enqueue(combat, () => combat.setFlag(ID, "enabled", Boolean(value)));
}

function configure(key, id, value, eligible) {
  const combat = game.combats.active;
  return enqueue(combat, async () => {
    const c = combat.combatants.get(id);
    if (!c || !eligible(c)) throw new Error("That combatant is no longer available.");
    await combat.setFlag(ID, key, { ...flag(combat, key), [id]: Boolean(value) });
  });
}

async function save(combat, event) {
  const state = flag(combat, "ledger") ?? {};
  const next = applyEvent(state, event);
  if (next === state) return;
  next.leaders = {...state.leaders};
  for (const enemyId of event.enemyIds) {
    const enemy = combat.combatants.get(enemyId);
    if (!enemy) continue;
    const candidates = targetIds(combat, enemy);
    const before = predictTarget(state.scores?.[enemyId], candidates, state.leaders?.[enemyId]);
    next.leaders[enemyId] = predictTarget(next.scores[enemyId], candidates, before.id).id;
  }
  await combat.setFlag(ID, "ledger", next);
}

function overrideTarget(enemyId, targetId) {
  const combat = game.combats.active;
  return enqueue(combat, async () => {
    const enemy = combat.combatants.get(enemyId);
    if (!enemy || !hostile(enemy)) throw new Error("Enemy is no longer available.");
    if (targetId && !targetIds(combat, enemy).includes(targetId)) throw new Error("Choose a conscious party member on this scene.");
    await combat.setFlag(ID, "overrides", {...flag(combat, "overrides"), [enemyId]: targetId || null});
  });
}

function record({kind, sourceId, enemyIds, amount}) {
  const combat = game.combats.active;
  return enqueue(combat, async () => {
    if (!flag(combat, "enabled") || !combat.started) throw new Error("Start combat and enable threat first.");
    const source = combat.combatants.get(sourceId);
    if (!source || !party(source)) throw new Error("Choose a participating character or pet.");
    if (!Array.isArray(enemyIds) || !enemyIds.length || !enemyIds.every(id => {
      const enemy = combat.combatants.get(id);
      return enemy && hostile(enemy);
    })) throw new Error("Choose the affected enemy or enemies.");
    if (!["damage", "healing", "adjust"].includes(kind) || !Number.isSafeInteger(amount)
      || amount === 0 || (kind !== "adjust" && amount < 0)) throw new Error("Enter a valid whole amount.");
    await save(combat, {id: foundry.utils.randomID(), kind, sourceId, enemyIds, amount,
      tank: flag(combat, "tanks")?.[sourceId] === true});
  });
}

function identify(participants, tokenUuid, actorUuid) {
  if (tokenUuid) return participants.find(c => c.token?.uuid === tokenUuid);
  if (!actorUuid) return;
  const matches = participants.filter(c => c.actor?.uuid === actorUuid);
  if (matches.length === 1) return matches[0];
}

// Foundry UUIDs contain dots which carry special meaning in document updates.
const eventKey = id => "k_" + encodeURIComponent(id).replaceAll(".", "%2E");

function onApplied(event) {
  if (!writer() || !event.eventId) return;
  const matches = [];
  for (const combat of game.combats) {
    if (!combat.started || !combat.active || !flag(combat, "enabled")) continue;
    const participants = combatants(combat);
    const source = identify(participants, event.sourceTokenUuid, event.sourceActorUuid);
    const target = identify(participants, event.targetTokenUuid, event.targetActorUuid);
    if (!source || !party(source) || !target) continue;
    if (event.kind === "damage" ? !hostile(target) : hostile(target)) continue;
    matches.push({combat, source, target});
  }
  if (matches.length !== 1) return;
  const {combat, source, target} = matches[0];
  const witnesses = combatants(combat).filter(c => hostile(c) && witnessing(combat, c)).map(c => c.id);
  const scored = {
    id: eventKey(event.eventId), kind: event.kind, sourceId: source.id,
    enemyIds: event.kind === "damage" ? [target.id] : witnesses, amount: event.amount,
    tank: flag(combat, "tanks")?.[source.id] === true,
    pulseId: event.pulseId ? eventKey(event.pulseId) : null
  };
  return enqueue(combat, () => save(combat, scored)).catch(error => {
    console.error("MK WoW Tools | Could not save applied threat", error);
    ui.notifications.error("MK WoW Tools could not save threat. Check the tracker and correct the totals.");
  });
}

Hooks.once("ready", () => {
  if (game.system.id !== "dnd5e") return;
  // Foundry fires combatStart on the initiating client before the round-one
  // update. Commit the default with that update so every client sees it on turn one.
  Hooks.on("combatStart", (combat, update) => {
    if (flag(combat, "enabled") == null) update[`flags.${ID}.enabled`] = true;
  });
  const tauntApi = registerTauntRequests({attempt: attemptTaunt});
  const api = {...tauntApi, view, enable, record, overrideTarget,
    setDisplayClass(sourceId, classId) {
      const combat = game.combats.active;
      return enqueue(combat, async () => {
        const source = combat.combatants.get(sourceId);
        if (!source || !party(source)) throw new Error("Choose a participating character.");
        if (classId === "") return source.actor.unsetFlag(ID, "displayClass");
        if (!meterClass(source.actor).classOptions.some(option => option.id === classId)) {
          throw new Error("Choose a class on this character's sheet.");
        }
        await source.actor.setFlag(ID, "displayClass", classId);
      });
    },
    spendTaunt(enemyId, id) {
      const combat = game.combats.active;
      const enemy = combat?.combatants.get(enemyId);
      if (!id || !enemy || !writer()) throw new Error("The active GM must resolve this Taunt.");
      return consumeTaunt({combat, enemy, id, round: combat.round, turnId: combat.combatant?.id});
    },
    tank: (id, value) => configure("tanks", id, value, party),
    witness: (id, value) => configure("witnesses", id, value, hostile)};
  const panel = registerPanel(api);
  game.modules.get(ID).api = { ...api, open: panel?.open };
  registerApplicationHooks(onApplied);
  registerTauntAttacks({resolve: resolveTauntedAttack, consume: consumeTaunt});
  registerOverhead(overheadLabels);
  Hooks.on("combatTurnChange", targetOnTurnStart);
  ui.combat?.render();
});
