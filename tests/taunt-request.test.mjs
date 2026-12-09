import assert from "node:assert/strict";
import test from "node:test";
import { registerTauntRequests } from "../taunt-request.mjs";

function setup() {
  const hooks = new Map(), messages = [], warnings = [], attempts = [], saves = [];
  const player = {id: "p", name: "Player", hotbar: {1: "keep"}};
  const gm = {id: "gm", name: "GM", isGM: true};
  const users = new Map([[player.id, player], [gm.id, gm]]);
  users.activeGM = gm;
  const grid = {units: "ft", measurePath: ([a, b]) => ({distance: Math.abs(a.i - b.i) * 5})};
  const scene = {grid};
  const source = {id: "s", name: "Warrior", token: {uuid: "Token.s", parent: scene,
    getOccupiedGridSpaceOffsets: () => [{i: 0}]}, actor: {
    testUserPermission: user => user.id === player.id,
    system: {abilities: {str: {mod: 3}}, attributes: {prof: 2}}
  }};
  const enemy = {id: "e", name: "Guard", token: {uuid: "Token.e", parent: scene,
    disposition: -1, getOccupiedGridSpaceOffsets: () => [{i: 6}]}, actor: {
    async rollSavingThrow(...args) { saves.push(args); return [{total: 12}]; }
  }};
  const members = [source, enemy];
  const combat = {id: "c", round: 1, turn: 0, combatant: source, started: true, getFlag: () => true,
    combatants: {get: id => members.find(c => c.id === id), find: callback => members.find(callback)}};
  player.targets = new Set([{document: enemy.token, isVisible: true}]);
  globalThis.canvas = {scene, ready: true, tokens: {controlled: [{document: source.token}]}};
  globalThis.CONST = {TOKEN_DISPOSITIONS: {HOSTILE: -1}};
  globalThis.game = {users, user: player, combats: {active: combat}, macros: []};
  globalThis.Hooks = {on: (name, cb) => hooks.set(name, cb)};
  globalThis.ui = {notifications: {info() {}, warn(text) { warnings.push(text); }}};
  globalThis.foundry = {utils: {escapeHTML: String}, applications: {api: {DialogV2: {confirm: async () => true}}},
    documents: {ChatMessage: {implementation: {async create(data) {
      const message = {...data, id: "m" + messages.length, author: game.user,
        getFlag: (module, key) => data.flags?.[module]?.[key]};
      messages.push(message);
      return message;
    }}}, Macro: {implementation: {async create(data) {
      const macro = {...data, id: "taunt", author: player};
      game.macros.push(macro);
      return macro;
    }}}}};
  const api = registerTauntRequests({async attempt(input) {
    attempts.push(input);
    return input.rollSave();
  }});
  const receive = (msg, originatingUser = player.id) => hooks.get("createChatMessage")(msg, {}, originatingUser);
  return {api, player, gm, messages, saves, attempts, warnings, hooks, combat, source, enemy, receive};
}

test("one owned token and target produce one private request and one native GM save", async () => {
  const {api, player, gm, messages, saves, attempts, receive} = setup();
  const [msg, same] = await Promise.all([api.taunt(), api.taunt()]);
  assert.equal(msg, same);
  assert.deepEqual(msg.whisper, [gm.id]);
  await receive(msg);
  assert.equal(attempts.length, 0, "a player does not process a GM request");
  game.user = gm;
  await receive(msg, gm.id);
  assert.equal(attempts.length, 0, "the document author must match the server creation user");
  await receive(msg);
  assert.equal(attempts[0].requestId, msg.id);
  assert.equal(attempts[0].round, 1);
  assert.deepEqual(saves, [[{ability: "wis", target: 13}, {configure: true}, {create: false}]]);
  assert.match(messages.at(-1).content, /Wisdom save 12 against DC 13\. Failed/);
  assert.deepEqual(messages.at(-1).whisper, [player.id, gm.id]);
});

test("range, ownership, stale turns and GM refusal protect the roll", async () => {
  const {api, gm, enemy, messages, saves, combat, source, receive, warnings} = setup();
  const msg = await api.taunt();
  game.user = gm;
  foundry.applications.api.DialogV2.confirm = async () => false;
  await receive(msg);
  assert.match(messages.at(-1).content, /canceled/i);
  foundry.applications.api.DialogV2.confirm = async () => {
    enemy.token.getOccupiedGridSpaceOffsets = () => [{i: 7}];
    return true;
  };
  await receive(msg);
  assert.match(messages.at(-1).content, /range of 30/);
  enemy.token.getOccupiedGridSpaceOffsets = () => [{i: 2}];
  source.actor.testUserPermission = () => false;
  await receive(msg);
  assert.match(messages.at(-1).content, /own/);
  source.actor.testUserPermission = () => true;
  combat.round++;
  await receive(msg);
  assert.match(messages.at(-1).content, /Warrior's turn/);
  assert.equal(saves.length, 0);
  assert.equal(warnings.length, 0);
});

test("wrong selections and unavailable GM stop submission", async () => {
  const {api, player, messages, warnings} = setup();
  player.targets.clear();
  await api.taunt();
  assert.match(warnings.at(-1), /exactly one enemy/);
  game.users.activeGM = null;
  await api.taunt();
  assert.match(warnings.at(-1), /active GM/);
  assert.equal(messages.length, 0);
});

test("hotbar installation reuses the owner's chat macro and preserves occupied slots", async () => {
  const {api, player, warnings} = setup();
  player.assignHotbarMacro = async macro => { player.hotbar[2] = macro.id; };
  const [macro] = await Promise.all([api.installTauntMacro(), api.installTauntMacro()]);
  await api.installTauntMacro();
  assert.equal(game.macros.length, 1);
  assert.equal(macro.type, "chat");
  assert.equal(macro.command, "/mk-taunt");
  assert.deepEqual(player.hotbar, {1: "keep", 2: "taunt"});
  player.hotbar = Object.fromEntries(Array.from({length: 50}, (_, i) => [i + 1, "keep"]));
  await api.installTauntMacro();
  assert.match(warnings.at(-1), /full/);
  player.hotbar = {};
  game.macros = [];
  foundry.documents.Macro.implementation.create = async () => { throw Error("Permission denied"); };
  await api.installTauntMacro();
  assert.match(warnings.at(-1), /Use \/mk-taunt/);
});
