import { registerApplicationHooks } from "./application.mjs";
import { applyEvent } from "./ledger.mjs";
import { registerPanel } from "./panel.mjs";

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
  return !c.hidden && !c.token?.hidden && c.visible !== false && !!c.token?.object?.isVisible;
}

function view() {
  const combat = game.combats.active;
  const data = { active: !!combat, enabled: false, enemies: [], sources: [], isGM: writer() };
  if (!combat) return data;
  data.enabled = !!flag(combat, "enabled");
  if (!data.enabled) return data;
  const participants = combatants(combat).filter(visible);
  const tanks = flag(combat, "tanks") ?? {};
  const scores = flag(combat, "ledger")?.scores ?? {};
  data.sources = participants.filter(party).map(c => ({
    id: c.id, name: c.name, tank: tanks[c.id] === true, isMine: !game.user.isGM && !!c.actor?.isOwner
  }));
  data.enemies = participants.filter(hostile).map(c => ({
    id: c.id, name: c.name, witness: flag(combat, "witnesses")?.[c.id] !== false,
    entries: data.sources.map(source => ({
      id: source.id, name: source.name, isMine: source.isMine, score: scores[c.id]?.[source.id] ?? 0
    })).sort((a, b) => b.score - a.score)
  }));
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
  if (next !== state) await combat.setFlag(ID, "ledger", next);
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
  const api = {view, enable, record,
    tank: (id, value) => configure("tanks", id, value, party),
    witness: (id, value) => configure("witnesses", id, value, hostile)};
  const panel = registerPanel(api);
  game.modules.get(ID).api = { ...api, open: panel?.open };
  registerApplicationHooks(onApplied);
  ui.combat?.render();
});
