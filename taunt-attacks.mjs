const installed = new WeakSet();

function feetPerUnit(unit) {
  switch (String(unit ?? "").trim().toLowerCase().replace(/\.$/, "")) {
    case "ft": case "foot": case "feet": return 1;
    case "m": case "meter": case "meters": case "metre": case "metres": return 1 / 0.3048;
    case "mi": case "mile": case "miles": return 5280;
    default: return null;
  }
}

// Use the nearest occupied spaces so a large creature can strike from its
// edge. A gridless scene or unusual elevation calls for the GM's judgment.
function distanceFeet(from, to) {
  const grid = globalThis.canvas?.grid;
  const unit = feetPerUnit(grid?.units);
  if (!unit || !grid.measurePath || from.document.elevation !== to.document.elevation) return null;
  const a = from.document.getOccupiedGridSpaceOffsets?.() ?? [];
  const b = to.document.getOccupiedGridSpaceOffsets?.() ?? [];
  let nearest = Infinity;
  for (const x of a) for (const y of b) nearest = Math.min(nearest, grid.measurePath([x, y]).distance);
  return Number.isFinite(nearest) ? nearest * unit : null;
}

function legalAtDistance(activity, mode, distance) {
  const type = activity.getActionType?.(mode) ?? activity.actionType;
  const range = activity.range ?? activity.item?.system?.range;
  if (!range) return null;
  if (range.units === "touch") return distance <= 5;
  const unit = feetPerUnit(range.units);
  if (!unit) return null;
  let limit;
  if (type === "mwak" || type === "msak") {
    const mixed = activity.item?.system?.properties?.has("thr")
      || activity.item?.system?.attackModes?.some(o => o.value?.startsWith("thrown") || o.value === "ranged");
    limit = range.reach || (mixed ? null : range.value);
  }
  else if (type === "rwak" || type === "rsak") limit = Math.max(range.value || 0, range.long || 0);
  return limit > 0 ? distance <= limit * unit + 0.00001 : null;
}

function legality(activity, from, to, config) {
  if (!to || to.document.parent !== from?.document?.parent) return false;
  if (to.actor?.statuses?.has("coverTotal")) return false;
  if (to.document.level !== from.document.level) return null;
  const distance = distanceFeet(from, to);
  if (distance === null) return null;
  // A native roll dialog can switch a dagger between melee and thrown.
  const modes = activity.item?.system?.attackModes?.filter(option => option.value).map(option => option.value);
  const results = new Set((modes?.length ? modes : [config?.attackMode])
    .map(mode => legalAtDistance(activity, mode, distance)));
  if (results.size !== 1 || results.has(null)) return null;
  if (results.has(false)) return false;
  if (!from.checkCollision || !to.center || to.document.hidden
    || to.actor?.statuses?.has("invisible")
    || from.checkCollision(to.center, {type: "sight", mode: "any"})
    || from.checkCollision(to.center, {type: "move", mode: "any"})) return null;
  return true;
}

function sameIds(a, b) {
  return a.length === b.length && a.every(id => b.includes(id));
}

function targetIds() {
  return Array.from(game.user.targets, token => token.id);
}

// rollAttack reads user.targets and builds both the target AC and chat
// descriptors before its first await in dnd5e 6.0.6 and 6.1.1. Restore the
// user's reticle immediately afterwards, even when the roll dialog stays open.
function launch(original, activity, args, targets, rollId) {
  const [config = {}, dialog, message = {}] = args;
  const roll = {...config, mkWowTauntRoll: rollId};
  delete roll.target;
  if (config.rolls) roll.rolls = config.rolls.map(entry => {
    const options = {...entry.options};
    delete options.target;
    return {...entry, options};
  });
  const system = {...message.data?.system};
  delete system.targets;
  const data = {...message.data, system};
  delete data["system.targets"];
  const previous = targetIds();
  const changed = !sameIds(previous, targets);
  const scene = canvas.scene;
  try {
    if (changed) canvas.tokens.setTargets(targets, {mode: "replace"});
    if (!sameIds(targetIds(), targets)) {
      ui.notifications.warn("Select the intended attack target and roll again. Taunt is still pending.");
      return null;
    }
    return original.call(activity, roll, dialog, {...message, data});
  } finally {
    if (changed && canvas.scene === scene && sameIds(targetIds(), targets)) {
      canvas.tokens.setTargets(previous, {mode: "replace"});
    }
  }
}

export function registerTauntAttacks({resolve, consume}) {
  const prototype = globalThis.CONFIG?.DND5E?.activityTypes?.attack?.documentClass?.prototype;
  if (!prototype || typeof prototype.rollAttack !== "function" || installed.has(prototype)) return;
  installed.add(prototype);
  const original = prototype.rollAttack;
  const pending = new Map();
  const configured = new Map();
  let sequence = 0;
  // Both supported 5e versions pass the actual dice objects to this hook
  // before evaluation. Their totals survive even if a later chat/ammo update
  // throws after the dice were rolled. A modal close leaves them unevaluated.
  globalThis.Hooks?.on("dnd5e.postAttackRollConfiguration", (rolls, config) => {
    if (!configured.has(config.mkWowTauntRoll)) return;
    if (rolls.length > 1) {
      ui.notifications.warn("Roll this enemy’s attacks separately while Taunt is pending.");
      return false;
    }
    configured.set(config.mkWowTauntRoll, rolls);
  });
  prototype.rollAttack = async function (...args) {
    if (args[0]?.evaluate === false) return original.apply(this, args);
    const lookup = () => resolve(this, args[0], args[2]);
    const initial = lookup();
    if (!initial) return original.apply(this, args);
    const key = initial.attackerToken?.document?.uuid ?? initial.id;
    const run = async () => {
      const current = lookup();
      if (!current) return original.apply(this, args);
      if (args[0]?.rolls?.length > 1) {
        ui.notifications.warn("Roll this enemy’s attacks separately while Taunt is pending.");
        return null;
      }
      const {attackerToken, taunterToken, fallbackToken} = current;
      if (!attackerToken?.document || !globalThis.canvas?.tokens?.setTargets || !game.user?.targets) {
        return original.apply(this, args);
      }
      let legal = legality(this, attackerToken, taunterToken, args[0]);
      const reaction = this.activation?.type?.startsWith("reaction") || this.activation?.condition;
      const outOfTurn = current.combat?.combatant && current.combat.combatant.id !== current.enemy?.id;
      if (taunterToken && (reaction || outOfTurn || args[0]?.mkWowAdjudicateTarget)) legal = null;
      if (legal === null) {
        const dialog = globalThis.foundry?.applications?.api?.DialogV2;
        if (!dialog) return null;
        legal = await dialog.confirm({window: {title: "Taunt • Attack target"},
          content: "<p>Can this attack legally target the taunter? Check its trigger, attack mode, range and cover. Choose No when a Reaction requires a different target.</p>",
          rejectClose: false});
        if (typeof legal !== "boolean") return null;
        if (lookup()?.id !== current.id) return original.apply(this, args);
      }
      let ids;
      if (legal) ids = [taunterToken.id];
      else {
        const selected = Array.from(game.user.targets).filter(t => t.id !== taunterToken?.id);
        const normal = selected.length ? selected : [fallbackToken].filter(t => t && t.id !== taunterToken?.id);
        ids = normal.filter(t => legality(this, attackerToken, t, args[0]) !== false).map(t => t.id);
        if (!ids.length) {
          ui.notifications.warn("The taunter is unavailable. Select a legal target and roll again. Taunt is still pending.");
          return null;
        }
      }
      const rollId = ++sequence;
      let rolls;
      configured.set(rollId, []);
      try {
        rolls = await launch(original, this, args, ids, rollId);
        return rolls;
      } finally {
        const observed = configured.get(rollId);
        configured.delete(rollId);
        if ([...(Array.isArray(rolls) ? rolls : []), ...observed].some(r => Number.isFinite(r.total))) {
          await consume(current);
        }
      }
    };
    // Two swings opened together must resolve in order. The second looks up
    // the effect again after the first has been spent, or its dialog canceled.
    const task = (pending.get(key) ?? Promise.resolve()).then(run);
    const tail = task.catch(() => {});
    pending.set(key, tail);
    try { return await task; }
    finally { if (pending.get(key) === tail) pending.delete(key); }
  };
}
