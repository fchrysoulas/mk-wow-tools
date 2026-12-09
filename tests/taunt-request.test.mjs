import assert from "node:assert/strict";
import test from "node:test";
import { registerTauntRequests } from "../taunt-request.mjs";

function setup() {
  const hooks = new Map(), messages = [], warnings = [], attempts = [];
  const player = {id: "p", name: "Player"};
  const gm = {id: "gm", name: "GM", isGM: true};
  const users = new Map([[player.id, player], [gm.id, gm]]);
  users.activeGM = gm;
  const scene = {id: "scene"};
  const source = {id: "s", name: "Champion", token: {id: "s", uuid: "Scene.scene.Token.s", parent: scene,
    object: {}}, actor: {
    id: "hero", uuid: "Actor.hero", items: new Map(), testUserPermission: user => user.id === player.id
  }};
  const enemy = {id: "e", name: "Guard", token: {id: "e", uuid: "Scene.scene.Token.e", parent: scene,
    disposition: -1, object: {isVisible: true}}, actor: {id: "guard"}};
  const members = [source, enemy];
  const taunts = {seen: {}};
  const combat = {id: "c", round: 1, turn: 0, combatant: source, started: true, getFlag: (_id, key) => key === "enabled" || taunts,
    combatants: {contents: members, get: id => members.find(c => c.id === id)}};
  const item = {id: "item", uuid: "Actor.hero.Item.item", name: "Shield & Challenge", actor: source.actor,
    type: "feat", isEmbedded: true, getFlag: () => "class", system: {activities: new Map()}};
  const activityId = "mkTauntClass0001";
  const activity = {id: activityId, uuid: item.uuid + ".Activity." + activityId, item, type: "utility",
    activation: {type: "bonus", value: null}};
  item.system.activities.set(activity.id, activity);
  source.actor.items.set(item.id, item);
  globalThis.canvas = {scene, ready: true};
  globalThis.CONST = {TOKEN_DISPOSITIONS: {HOSTILE: -1}};
  globalThis.game = {users, user: player, combats: {active: combat}};
  globalThis.Hooks = {on: (name, cb) => hooks.set(name, cb)};
  globalThis.ui = {notifications: {warn(text) { warnings.push(text); }}};
  let sequence = 0;
  globalThis.foundry = {utils: {escapeHTML: text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
    randomID: () => String(++sequence).padStart(16, "0")}, applications: {api: {DialogV2: {confirm: async () => true}}},
    documents: {ChatMessage: {implementation: {async create(data) { messages.push(data); return data; }}}}};
  const api = registerTauntRequests({async attempt(input) {
    attempts.push(input);
    const result = await input.resolveUse();
    if (result) taunts.seen[input.requestId] = true;
    return result;
  }});
  const config = () => ({create: true, data: {system: {targets: [{token: enemy.token.uuid}]}}});
  const prepare = (msg = config()) => hooks.get("dnd5e.preUseActivity")(activity, {}, {}, msg);
  function card(msg) {
    return {id: "message" + sequence, type: "usage", author: player, speaker: msg.data.speaker,
      getFlag: (id, name) => msg.data.flags?.[id]?.[name],
      system: {targets: msg.data.system.targets, item: {id: item.id, uuid: item.uuid},
        activity: {id: activity.id, uuid: activity.uuid, type: activity.type}}};
  }
  const receive = (msg, userId = player.id) => hooks.get("createChatMessage")(msg, {}, userId);
  return {api, player, gm, messages, attempts, warnings, hooks, combat, source, enemy, item, activity, config, prepare, card, receive};
}

test("the universal feature uses its authored item, one captured target and one GM confirmation", async () => {
  const f = setup();
  assert.equal(f.api, undefined);
  assert.deepEqual([...f.hooks.keys()].sort(), ["createChatMessage", "dnd5e.preUseActivity"]);
  const use = f.config();
  assert.equal(f.prepare(use), undefined);
  assert.equal(use.data.speaker.token, "s");
  assert.equal(f.attempts.length, 0, "a canceled native use creates no card and no attempt");
  const msg = f.card(use);
  await f.receive(msg);
  assert.equal(f.attempts.length, 0, "players do not adjudicate usage cards");
  game.user = f.gm;
  await f.receive(msg, f.gm.id);
  assert.equal(f.attempts.length, 0, "server creation user must match the author");
  await Promise.all([f.receive(msg), f.receive({...msg, id: "copied"})]);
  assert.equal(f.attempts.length, 1);
  assert.equal(Object.hasOwn(f.attempts[0], "mode"), false);
  assert.match(f.messages[0].content, /Shield &amp; Challenge/);
  assert.deepEqual(f.messages[0].whisper, ["p", "gm"]);
});

test("the obsolete item and activity cannot invoke the universal redirect", async () => {
  const f = setup();
  const use = f.config();
  f.prepare(use);
  const changed = {...f.activity, id: "mkTauntWarrior01", uuid: f.item.uuid + ".Activity.mkTauntWarrior01"};
  f.item.system.activities.set(changed.id, changed);
  const oldCard = f.card(use);
  oldCard.system.activity = {id: changed.id, type: changed.type, uuid: changed.uuid};
  const unmarkedUse = f.config();
  f.hooks.get("dnd5e.preUseActivity")(changed, {}, {}, unmarkedUse);
  assert.equal(unmarkedUse.data.flags, undefined);
  game.user = f.gm;
  await f.receive(oldCard);
  f.item.getFlag = () => "warrior";
  await f.receive(f.card(use));
  assert.equal(f.attempts.length, 0);
});

test("requires its owner's turn, one visible enemy, and an unambiguous linked token", () => {
  const f = setup();
  f.combat.combatant = f.enemy;
  assert.equal(f.prepare(), false);
  assert.match(f.warnings.at(-1), /acting character's turn/);
  f.combat.combatant = f.source;
  const empty = f.config();
  empty.data.system.targets = [];
  assert.equal(f.prepare(empty), false);
  f.enemy.token.object.isVisible = false;
  assert.equal(f.prepare(), false);
  f.enemy.token.object.isVisible = true;
  const twin = {...f.source, id: "twin", token: {...f.source.token, id: "twin", uuid: "Scene.scene.Token.twin", object: {}}};
  f.combat.combatants.contents.push(twin);
  assert.equal(f.prepare(), false);
  assert.match(f.warnings.at(-1), /identify one combatant/);
  f.source.token.object.controlled = true;
  assert.equal(f.prepare(), undefined);
  const explicit = f.config();
  explicit.data.speaker = {scene: "scene", token: "twin", actor: f.source.actor.id};
  assert.equal(f.prepare(explicit), false, "an explicitly supplied speaker takes precedence over current control");
});

test("unrelated cards, unrelated activities, and standalone items cannot apply Taunt", async () => {
  const f = setup();
  const use = f.config();
  f.item.isEmbedded = false;
  assert.equal(f.prepare(use), undefined);
  assert.equal(use.data.flags, undefined);
  f.item.isEmbedded = true;
  const activityId = f.activity.id;
  f.activity.id = "unrelated";
  assert.equal(f.prepare(use), undefined);
  assert.equal(use.data.flags, undefined);
  f.activity.id = activityId;
  f.activity.activation.type = "action";
  assert.equal(f.prepare(use), false);
  f.activity.activation.type = "bonus";
  f.prepare(use);
  game.user = f.gm;
  const msg = f.card(use);
  await f.receive({...msg, type: "item"});
  await f.receive({...msg, getFlag: () => undefined});
  assert.equal(f.messages.length, 0);
  f.source.actor.items.delete(f.item.id);
  await f.receive(msg);
  assert.equal(f.attempts.length, 0);
});

test("GM rejects changed ownership, switched targets, altered cards, stale turns and a refused use", async () => {
  const f = setup();
  const use = f.config();
  f.prepare(use);
  const msg = f.card(use);
  game.user = f.gm;
  const ownerTest = f.source.actor.testUserPermission;
  f.source.actor.testUserPermission = () => false;
  await f.receive(msg);
  assert.match(f.messages.at(-1).content, /must own/);
  f.source.actor.testUserPermission = ownerTest;
  await f.receive({...msg, system: {...msg.system, targets: [{token: f.source.token.uuid}]}});
  await f.receive({...msg, system: {...msg.system, item: {...msg.system.item, uuid: "Compendium.other"}}});
  await f.receive({...msg, speaker: {...msg.speaker, scene: "elsewhere"}});
  f.combat.round++;
  await f.receive(msg);
  assert.equal(f.attempts.length, 0);
  f.combat.round--;
  foundry.applications.api.DialogV2.confirm = async () => false;
  await f.receive(msg);
  assert.match(f.messages.at(-1).content, /canceled/);
  assert.equal(f.attempts.length, 1);
  await f.receive({...msg, id: "copyOfCanceledCard"});
  assert.equal(f.attempts.length, 1);
});
