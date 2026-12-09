import assert from "node:assert/strict";
import test from "node:test";
import { registerTauntAttacks } from "../taunt-attacks.mjs";

function setup() {
  const scene = {};
  function token(id, column, ac) {
    const actor = {statuses: new Set(), system: {attributes: {ac: {value: ac}}}};
    const doc = {id, actor, uuid: "Scene.S.Token." + id, parent: scene, elevation: 0,
      getOccupiedGridSpaceOffsets: () => [{i: 0, j: column, k: 0}]};
    return {id, actor, document: doc, center: {x: column, y: 0}, checkCollision: () => false};
  }
  const enemy = token("enemy", 0, 10), tank = token("tank", 1, 21), healer = token("healer", 1, 12);
  const tokens = new Map([enemy, tank, healer].map(t => [t.id, t]));
  globalThis.canvas = {scene, tokens: {setTargets: ids => { game.user.targets = new Set(ids.map(id => tokens.get(id))); }},
    grid: {units: "ft", measurePath: ([a,b]) => ({distance: Math.abs(a.j - b.j) * 5})}};
  globalThis.game = {user: {targets: new Set([healer])}};
  globalThis.ui = {notifications: {warn() {}}};
  const snapshots = [];
  const hooks = new Map();
  globalThis.Hooks = {on: (name, callback) => hooks.set(name, callback)};
  const state = {active: true, spent: 0, reply: true, prompts: 0};
  globalThis.foundry = {applications: {api: {DialogV2: {confirm: async () => {
    state.prompts++;
    return state.reply;
  }}}}};
  class Attack {
    constructor(attacker) { this.attacker = attacker; this.range = {units: "ft", reach: 5}; }
    get actionType() { return "mwak"; }
    getActionType(mode) { return mode === "thrown" ? "rwak" : this.actionType; }
    async rollAttack(config = {}, dialog, message = {}) {
      // dnd5e takes this snapshot synchronously before opening its native dialog.
      const descriptors = Array.from(game.user.targets, t => ({token: t.document.uuid, ac: t.actor.system.attributes.ac.value}));
      const ac = config.target ?? (descriptors.length === 1 ? descriptors[0].ac : undefined);
      const targets = message.data?.system?.targets ?? descriptors;
      snapshots.push({ac, targets, config});
      if (config.wait) await config.wait;
      if (config.cancel) return null;
      const roll = {total: null, options: {target: ac}, parent: {system: {targets}}};
      const built = config.bonusRoll ? [roll, {...roll}] : [roll];
      if (hooks.get("dnd5e.postAttackRollConfiguration")?.(built, config, dialog, message) === false) return null;
      if (config.failBeforeEvaluation) throw new Error("dice unavailable");
      roll.total = 1;
      if (config.failAfterEvaluation) throw new Error("ammo update failed");
      return built;
    }
  }
  globalThis.CONFIG = {DND5E: {activityTypes: {attack: {documentClass: Attack}}}};
  const context = {id: "taunt", attackerToken: enemy, taunterToken: tank, fallbackToken: healer,
    combat: {combatant: {id: "enemy"}}, enemy: {id: "enemy"}};
  registerTauntAttacks({
    resolve: activity => state.active && activity.attacker === enemy ? context : null,
    consume: () => { state.active = false; state.spent++; canvas.tokens.setTargets([healer.id]); }
  });
  return {state, context, Attack, attack: new Attack(enemy), enemy, tank, healer, snapshots};
}

test("a missed attack uses the taunter's AC and descriptor and spends the effect", async () => {
  const {attack, tank, healer, state} = setup();
  const stale = [{token: healer.document.uuid, ac: 12}];
  const [roll] = await attack.rollAttack({target: 12, rolls: [{options: {target: 12}}]}, {},
    {data: {system: {targets: stale}}});
  assert.equal(roll.total, 1);
  assert.equal(roll.options.target, 21);
  assert.deepEqual(roll.parent.system.targets, [{token: tank.document.uuid, ac: 21}]);
  assert.equal(state.spent, 1);
  const [next] = await attack.rollAttack();
  assert.deepEqual(next.parent.system.targets, stale);
});

test("an out-of-reach melee swing spends Taunt against the ordinary target", async () => {
  const {attack, tank, healer, state} = setup();
  tank.document.getOccupiedGridSpaceOffsets = () => [{i: 0, j: 3, k: 0}];
  canvas.tokens.setTargets([tank.id]);
  const [roll] = await attack.rollAttack();
  assert.equal(roll.parent.system.targets[0].token, healer.document.uuid);
  assert.equal(roll.options.target, 12);
  assert.equal(state.spent, 1);
});

test("long range includes the weapon's long distance and uses the nearest occupied space", async () => {
  const {attack, tank, state} = setup();
  attack.getActionType = () => "rwak";
  attack.range = {units: "ft", value: 30, long: 60};
  tank.document.getOccupiedGridSpaceOffsets = () => [{i: 0, j: 13, k: 0}, {i: 0, j: 12, k: 0}];
  const [roll] = await attack.rollAttack();
  assert.equal(roll.parent.system.targets[0].token, tank.document.uuid);
  assert.equal(state.prompts, 0);
});

test("a closed rules prompt or canceled attack leaves Taunt pending and preserves selection", async () => {
  const {attack, context, state, healer, snapshots} = setup();
  context.combat.combatant.id = "otherTurn";
  state.reply = null;
  assert.equal(await attack.rollAttack(), null);
  assert.equal(snapshots.length, 0);
  state.reply = true;
  assert.equal(await attack.rollAttack({cancel: true}), null);
  assert.deepEqual([...game.user.targets], [healer]);
  assert.equal(state.spent, 0);
  state.reply = false;
  const [reaction] = await attack.rollAttack();
  assert.equal(reaction.parent.system.targets[0].token, healer.document.uuid);
  assert.equal(state.spent, 1);
  assert.equal(state.prompts, 3);
});

test("overlapping swings use Taunt exactly once and another attacker's roll proceeds normally", async () => {
  const {attack, Attack, state, healer, tank, snapshots} = setup();
  const gate = Promise.withResolvers();
  const first = attack.rollAttack({wait: gate.promise});
  const second = attack.rollAttack();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...game.user.targets], [healer]);
  const [other] = await new Attack(healer).rollAttack();
  assert.equal(other.options.target, 12);
  assert.equal(snapshots.length, 2);
  gate.resolve();
  const [[firstRoll], [secondRoll]] = await Promise.all([first, second]);
  assert.equal(firstRoll.parent.system.targets[0].token, tank.document.uuid);
  assert.equal(secondRoll.parent.system.targets[0].token, healer.document.uuid);
  assert.equal(state.spent, 1);
});

test("canceling the first swing lets the next queued swing spend Taunt", async () => {
  const {attack, tank, state} = setup();
  const [canceled, [rolled]] = await Promise.all([attack.rollAttack({cancel: true}), attack.rollAttack()]);
  assert.equal(canceled, null);
  assert.equal(rolled.parent.system.targets[0].token, tank.document.uuid);
  assert.equal(state.spent, 1);
});

test("mixed-mode weapons request a ruling when the attack mode determines legal range", async () => {
  const {attack, tank, state, healer} = setup();
  attack.item = {system: {attackModes: [{value: "melee"}, {value: "thrown"}]}};
  attack.range = {units: "ft", reach: 5, value: 20, long: 60};
  tank.document.getOccupiedGridSpaceOffsets = () => [{i: 0, j: 4, k: 0}];
  state.reply = false;
  const [roll] = await attack.rollAttack();
  assert.equal(state.prompts, 1);
  assert.equal(roll.parent.system.targets[0].token, healer.document.uuid);
});

test("an aggregate request cannot spend multiple attack rolls on the taunter", async () => {
  const {attack, state, snapshots} = setup();
  assert.equal(await attack.rollAttack({rolls: [{}, {}]}), null);
  assert.equal(state.spent, 0);
  assert.equal(snapshots.length, 0);
});

test("the ordinary roll takes its native snapshot before yielding to the caller", async () => {
  const {attack, tank, healer, state} = setup();
  state.active = false;
  const result = attack.rollAttack();
  canvas.tokens.setTargets([tank.id]);
  const [roll] = await result;
  assert.equal(roll.parent.system.targets[0].token, healer.document.uuid);
});

test("a missing taunter and fallback leave a GM free to select a legal target", async () => {
  const {attack, healer, context, state} = setup();
  context.taunterToken = null;
  context.fallbackToken = null;
  canvas.tokens.setTargets([]);
  assert.equal(await attack.rollAttack(), null);
  assert.equal(state.spent, 0);
  canvas.tokens.setTargets([healer.id]);
  const [roll] = await attack.rollAttack();
  assert.equal(roll.parent.system.targets[0].token, healer.document.uuid);
  assert.equal(state.spent, 1);
});

test("a post-roll failure still spends the completed attack, and an evaluation failure does not", async () => {
  const {attack, state} = setup();
  await assert.rejects(attack.rollAttack({failBeforeEvaluation: true}), /dice unavailable/);
  assert.equal(state.spent, 0);
  await assert.rejects(attack.rollAttack({failAfterEvaluation: true}), /ammo update failed/);
  assert.equal(state.spent, 1);
});

test("a second roll inserted at configuration time cannot spend the one-roll redirect twice", async () => {
  const {attack, state} = setup();
  assert.equal(await attack.rollAttack({bonusRoll: true}), null);
  assert.equal(state.spent, 0);
});
