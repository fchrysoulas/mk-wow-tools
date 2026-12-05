import assert from "node:assert/strict";
import test from "node:test";
import { registerApplicationHooks } from "../application.mjs";

function getProperty(object, path) {
  return path.split(".").reduce((value, key) => value?.[key], object);
}

function setProperty(object, path, value) {
  const keys = path.split(".");
  const end = keys.pop();
  for (const key of keys) object = object[key] ??= {};
  object[end] = value;
}

// Model the flat updates produced by Actor5e.applyDamage and the expanded
// changes passed to Foundry's document hooks on the applying client.
function expandChanges(update) {
  const result = {};
  for (const [path, value] of Object.entries(update)) setProperty(result, path, structuredClone(value));
  return result;
}

function fixture() {
  const hooks = new Map();
  const events = [];
  const gm = { id: "gm", isGM: true };
  const player = { id: "player", isGM: false };
  const origin = {
    id: "use1", uuid: "ChatMessage.use1", documentName: "ChatMessage",
    speaker: { scene: "scene1", token: "source", actor: "caster" }
  };
  const actor = {
    documentName: "Actor", uuid: "Scene.scene1.Token.victim.Actor.creature",
    isToken: true, token: { uuid: "Scene.scene1.Token.victim" },
    system: { attributes: { hp: { value: 18, temp: 4 } } }
  };
  let nextId = 0;
  globalThis.Hooks = { on: (name, handler) => hooks.set(name, handler) };
  globalThis.game = { user: gm, users: { activeGM: gm }, messages: new Map([[origin.id, origin]]) };
  globalThis.foundry = { utils: { getProperty, setProperty, randomID: () => String(++nextId) } };
  registerApplicationHooks(event => events.push(event));

  function prepare(value, temp, amount, options) {
    const updates = { "system.attributes.hp.value": value, "system.attributes.hp.temp": temp };
    hooks.get("dnd5e.preApplyDamage")(actor, amount, updates, options);
    const changed = expandChanges(updates);
    const operation = { dnd5e: { hp: { ...actor.system.attributes.hp } } };
    hooks.get("preUpdateActor")(actor, changed, operation, game.user.id);
    assert.equal(getProperty(changed, "flags.mk-wow-tools.nativeApplication"), undefined);
    return () => {
      actor.system.attributes.hp = { value, temp };
      hooks.get("updateActor")(actor, changed, operation, player.id);
    };
  }
  return { actor, events, gm, player, origin, prepare };
}

test("native applied damage credits its speaker and carries one replay identity", () => {
  const { actor, events, gm, player, origin, prepare } = fixture();
  game.user = player;
  const commit = prepare(13, 0, 9, { origin });
  assert.equal(events.length, 0);
  game.user = gm;
  commit();
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "damage");
  assert.equal(events[0].amount, 9);
  assert.equal(events[0].sourceTokenUuid, "Scene.scene1.Token.source");
  assert.equal(events[0].targetTokenUuid, actor.token.uuid);
  assert.ok(events[0].eventId);
  commit();
  assert.ok(events.slice(1).every(event => event.eventId === events[0].eventId));
});

test("an applied native heal credits only actual HP restored", () => {
  const { events, origin, prepare } = fixture();
  prepare(20, 4, -15, { originatingMessage: origin })();
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "healing");
  assert.equal(events[0].amount, 2);
  assert.ok(events[0].pulseId);
});

test("separately applied recipients from one chat card share a pulse and have distinct event IDs", () => {
  const { actor, events, origin, prepare } = fixture();
  prepare(19, 4, -5, { origin })();
  actor.uuid = "Actor.ally";
  actor.isToken = false;
  actor.system.attributes.hp = { value: 7, temp: 0 };
  prepare(10, 0, -3, { origin })();
  assert.deepEqual(events.map(event => event.amount), [1, 3]);
  assert.equal(events[0].pulseId, events[1].pulseId);
  assert.notEqual(events[0].eventId, events[1].eventId);
  assert.equal(events[1].targetTokenUuid, null);
  assert.equal(events[1].targetActorUuid, "Actor.ally");
});

test("only the active GM processes a committed update", () => {
  const { events, origin, player, gm, prepare } = fixture();
  const commit = prepare(15, 0, 7, { origin });
  game.user = player;
  commit();
  game.user = { id: "second-gm", isGM: true };
  commit();
  assert.equal(events.length, 0);
  game.user = gm;
  commit();
  assert.equal(events.length, 1);
});

test("ordinary edits, unapplied effects, temporary HP grants and overheals earn zero", () => {
  const { events, origin, prepare } = fixture();
  prepare(13, 4, 5, {})();
  prepare(8, 4, 5, { origin });
  prepare(13, 8, 0, { origin })();
  prepare(13, 8, -10, { origin })();
  assert.deepEqual(events, []);
});
