import test from "node:test";
import assert from "node:assert/strict";
import {activeTaunt, recordTaunt, checkTauntUse} from "../taunt-state.mjs";

const cast = {sourceId: "tank", enemyId: "boss", requestId: "first", round: 3, failed: true};

test("Warrior Taunt survives a round boundary only until the Warrior's next turn", () => {
  const state = recordTaunt({}, cast);
  const combat = {started: true, turns: [{id: "boss"}, {id: "tank"}, {id: "add"}], round: 3, turn: 2};
  assert.equal(activeTaunt(combat, "boss", state).sourceId, "tank");
  assert.equal(activeTaunt(combat, "add", state), null);
  Object.assign(combat, {round: 4, turn: 0});
  assert.equal(activeTaunt(combat, "boss", state).id, "first");
  combat.turn = 1;
  assert.equal(activeTaunt(combat, "boss", state), null);
  assert.throws(() => checkTauntUse(state, "tank", "new", 4), /cooldown/);
  assert.doesNotThrow(() => checkTauntUse(state, "tank", "new", 5));
  assert.throws(() => checkTauntUse(state, "tank", "first", 6), /already/);
});

test("a successful save spends the cooldown and preserves an existing taunt from a different tank", () => {
  const prior = recordTaunt({}, cast);
  const second = {...cast, sourceId: "backup", requestId: "second"};
  const saved = recordTaunt(prior, {...second, failed: false});
  assert.equal(saved.pending.boss.id, "first");
  assert.equal(saved.readyRound.backup, 5);
  assert.equal(recordTaunt(prior, second).pending.boss.sourceId, "backup");
});

test("class abilities share the redirect independently of the Warrior cooldown", () => {
  const prior = recordTaunt({}, cast);
  const use = {...cast, requestId: "class-use", round: 4, mode: "class", enemyId: "add"};
  const after = recordTaunt(prior, use);
  assert.deepEqual(after.readyRound, prior.readyRound);
  assert.deepEqual(after.pending.boss, prior.pending.boss);
  assert.equal(after.pending.add.sourceId, cast.sourceId);
  assert.throws(() => recordTaunt(after, use), /already/);
  assert.equal(recordTaunt({}, use).readyRound, undefined);
});

test("a class redirect used before its source's turn expires in that same round", () => {
  const state = recordTaunt({}, {...cast, mode: "class", expiresRound: 3});
  const combat = {started: true, turns: [{id: "boss"}, {id: "tank"}], round: 3, turn: 0};
  assert.equal(activeTaunt(combat, "boss", state).id, cast.requestId);
  combat.turn = 1;
  assert.equal(activeTaunt(combat, "boss", state), null);
});
