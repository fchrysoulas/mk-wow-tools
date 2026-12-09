import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

test("module entry point routes native impacts into the enabled combat and exposes player standings", async t => {
  const callbacks = new Map();
  function on(name, fn) {
    if (!callbacks.has(name)) callbacks.set(name, []);
    callbacks.get(name).push(fn);
  }
  async function fire(name, ...args) {
    await Promise.all((callbacks.get(name) ?? []).map(fn => fn(...args)));
  }
  globalThis.Hooks = { on, once: on };
  globalThis.foundry = {utils: {randomID: randomUUID}, applications: {api: {ApplicationV2: class {}}}};
  globalThis.CONST = {TOKEN_DISPOSITIONS: {HOSTILE: -1}};
  globalThis.ui = {combat: {render() {}}};

  function token(id, disposition, actorId = id) {
    const uuid = "Scene.scene.Token." + id;
    return {id, name: id, token: {uuid, disposition, object: {isVisible: true}},
      actor: {uuid: "Actor." + actorId, type: disposition < 0 ? "npc" : "character", isOwner: id === "priest"}};
  }
  const warrior = token("warrior", 1);
  const priest = token("priest", 1);
  const boss = token("boss", -1, "undead");
  const add = token("add", -1, "undead");
  const contents = [warrior, priest, boss, add];
  const flags = new Map();
  const combat = {id: "encounter", active: true, started: true,
    combatants: {contents, get: id => contents.find(c => id === c.id)},
    getFlag: (_namespace, key) => flags.get(key),
    async setFlag(_namespace, key, value) {
      await new Promise(resolve => setImmediate(resolve));
      flags.set(key, structuredClone(value));
    }};
  class Combats extends Map {
    get active() { return combat; }
    [Symbol.iterator]() { return this.values(); }
  }
  const gm = {id: "gm", isGM: true};
  const player = {id: "player", isGM: false};
  const module = {};
  globalThis.game = {user: gm, system: {id: "dnd5e"}, users: {activeGM: gm}, messages: new Map(),
    combats: new Combats([[combat.id, combat]]), modules: new Map([["mk-wow-tools", module]])};
  const {overheadLabels} = await import("../main.mjs");
  await fire("ready");
  const api = module.api;
  assert.equal(typeof api.open, "function");
  assert.equal(api.view().enabled, false);
  await api.enable(true);
  await api.tank(warrior.id, true);

  async function applied(source, recipient, signed, id, card) {
    const speaker = {scene: "scene", token: source.id, actor: source.id};
    const message = {id: card, uuid: "ChatMessage." + card, documentName: "ChatMessage", speaker};
    game.messages.set(card, message);
    const actor = {...recipient.actor, isToken: true, token: recipient.token,
      system: {attributes: {hp: {value: 20, temp: 0}}}};
    const changes = {system: {attributes: {hp: {value: 20 - signed}}}};
    const operation = {};
    await fire("dnd5e.preApplyDamage", actor, signed, changes, {originatingMessage: message});
    await fire("preUpdateActor", actor, changes, operation, gm.id);
    await fire("updateActor", actor, changes, operation, gm.id);
    if (id === "retry") await fire("updateActor", actor, changes, operation, gm.id);
  }
  const score = (enemy, source) => api.view().enemies.find(c => c.id === enemy.id)
    .entries.find(c => c.id === source.id).score;
  await Promise.all([
    applied(warrior, boss, 7, "retry", "swing1"),
    applied(warrior, boss, 3, "new", "swing2"),
    applied(priest, priest, -3, "new", "heal1"),
    applied(priest, warrior, -3, "new", "heal1")
  ]);
  assert.equal(score(boss, warrior), 20);
  assert.equal(score(add, warrior), 0);
  assert.equal(score(boss, priest), 3);
  assert.equal(score(add, priest), 3);
  const label = c => overheadLabels().get(c.token.uuid);
  assert.equal(label(boss), "Target: warrior");
  assert.equal(label(add), "Target: priest");
  await api.record({kind: "adjust", sourceId: priest.id, enemyIds: [boss.id], amount: 17});
  assert.equal(label(boss), "Target: warrior", "incumbent retains the tie");
  await api.overrideTarget(boss.id, priest.id);
  assert.equal(label(boss), "Target: priest");
  await api.overrideTarget(boss.id, "");
  await api.witness(add.id, false);
  await applied(priest, warrior, -4, "new", "heal2");
  assert.equal(score(boss, priest), 22);
  assert.equal(score(add, priest), 3);
  await api.record({kind: "adjust", sourceId: priest.id, enemyIds: [add.id], amount: -7});
  assert.equal(score(add, priest), 0);
  add.hidden = true;
  game.user = player;
  assert.equal(label(add), undefined, "a hidden enemy gets no caption");
  priest.hidden = true;
  assert.equal(label(boss), "Target unknown", "hidden leader does not expose a name or promote runner-up");
  priest.hidden = false;
  priest.defeated = true;
  assert.equal(label(boss), "Target: warrior", "an unavailable leader drops out of consideration");
  priest.defeated = false;
  assert.deepEqual(api.view().enemies.map(c => c.id), [boss.id]);
  assert.equal(api.view().enemies[0].entries.find(c => c.id === priest.id).isMine, true);
  await assert.rejects(api.enable(false), /active GM/);

  await t.test("turn starts select the caption target for the active GM, including overrides and unresolved turns", async () => {
    const scene = {};
    for (const c of contents) Object.assign(c.token, {parent: scene, id: "token-" + c.id});
    const selections = [];
    globalThis.canvas = {scene, ready: true, tokens: {setTargets: (ids, {mode}) => {
      assert.equal(mode, "replace");
      selections.push(ids);
    }}};
    async function turn(round, c, previous = {}) {
      Object.assign(combat, {round, combatant: c});
      await fire("combatTurnChange", combat, previous, {round, combatantId: c.id});
    }

    await turn(1, boss); // Player client.
    assert.deepEqual(selections, []);
    game.user = gm;
    await turn(1, boss, {round: 0, combatantId: boss.id});
    assert.deepEqual(selections, [[priest.token.id]]);
    await api.overrideTarget(add.id, warrior.id);
    assert.equal(selections.length, 1, "changing a caption does not interrupt a turn");
    await turn(1, add);
    assert.deepEqual(selections.at(-1), [warrior.token.id]);
    await api.overrideTarget(add.id, "");
    await turn(2, add, {round: 1, combatantId: add.id});
    assert.deepEqual(selections.at(-1), [], "unresolved turn clears stale targets even at a round boundary");
    await turn(2, priest);
    await turn(2, boss, {round: 2, combatantId: boss.id});
    await api.enable(false);
    await turn(3, boss);
    assert.equal(selections.length, 3, "PC turns, same-turn refreshes and disabled tracking leave targets alone");
    await api.enable(true);
    combat.turns = contents;
    flags.set("taunts", {pending: {[boss.id]: {id: "challenge", sourceId: warrior.id, round: 3}}});
    assert.equal(label(boss), "Target: warrior");
    await api.spendTaunt(boss.id, "old-challenge");
    assert.equal(label(boss), "Target: warrior", "a late roll cannot consume a newer Taunt");
    await api.spendTaunt(boss.id, "challenge");
    assert.equal(label(boss), "Target: priest");
    assert.deepEqual(selections.at(-1), [priest.token.id]);
    assert.equal(score(boss, priest), 22);
    // A class ability resolved off-turn before its owner's initiative can
    // redirect one attack without extending into the owner's upcoming turn.
    const replies = [];
    foundry.utils.escapeHTML = String;
    foundry.documents = {ChatMessage: {implementation: {create: data => replies.push(data)}}};
    foundry.applications.api.DialogV2 = {confirm: async () => true};
    game.users.get = id => id === player.id ? player : gm;
    warrior.actor.testUserPermission = user => user === player;
    combat.turns = [boss, warrior, priest, add];
    Object.assign(combat, {round: 4, turn: 0, combatant: boss});
    const proposal = {combatId: combat.id, round: 4, turn: 0, sourceId: warrior.id,
      enemyId: boss.id, mode: "class", ability: "Challenge"};
    flags.set("taunts", {readyRound: {[warrior.id]: 5}});
    await fire("createChatMessage", {author: player, id: "classTaunt", whisper: [gm.id],
      getFlag: (_namespace, key) => key === "tauntRequest" ? proposal : undefined}, {}, player.id);
    assert.match(replies.at(-1).content, /Challenge/);
    assert.equal(label(boss), "Target: warrior");
    assert.equal(flags.get("taunts").readyRound[warrior.id], 5);
    combat.turn = 1;
    await turn(4, warrior, {round: 4, combatantId: boss.id});
    assert.equal(label(boss), "Target: priest");
    assert.equal(flags.get("taunts").pending[boss.id], null);
    assert.equal(score(boss, priest), 22);
    delete globalThis.canvas;
  });
});
