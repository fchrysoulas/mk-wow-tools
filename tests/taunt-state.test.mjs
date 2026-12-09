import test from "node:test";
import assert from "node:assert/strict";
import {activeTaunt, recordTaunt, checkTauntUse} from "../taunt-state.mjs";

const cast = {sourceId: "tank", enemyId: "boss", requestId: "first", round: 3};

test("Taunt survives a round boundary only until its source's next turn", () => {
  const state = recordTaunt({}, cast);
  const combat = {started: true, turns: [{id: "boss"}, {id: "tank"}, {id: "add"}], round: 3, turn: 2};
  assert.equal(activeTaunt(combat, "boss", state).sourceId, "tank");
  assert.equal(activeTaunt(combat, "add", state), null);
  Object.assign(combat, {round: 4, turn: 0});
  assert.equal(activeTaunt(combat, "boss", state).id, "first");
  combat.turn = 1;
  assert.equal(activeTaunt(combat, "boss", state), null);
  assert.doesNotThrow(() => checkTauntUse(state, "new"));
  assert.throws(() => checkTauntUse(state, "first"), /already/);
});

test("a new confirmed user replaces only the selected enemy's redirect", () => {
  const prior = recordTaunt({}, cast);
  const withAdd = recordTaunt(prior, {...cast, requestId: "second", enemyId: "add"});
  const next = recordTaunt(withAdd, {...cast, sourceId: "healer", requestId: "third"});
  assert.equal(next.pending.boss.sourceId, "healer");
  assert.deepEqual(next.pending.add, withAdd.pending.add);
  assert.equal(prior.pending.boss.sourceId, "tank");
});

test("an upgraded combat accepts a new use and still rejects a replay", () => {
  const prior = {...recordTaunt({}, cast), readyRound: {tank: 5}};
  const use = {...cast, requestId: "item-use", round: 4, enemyId: "add"};
  const after = recordTaunt(prior, use);
  assert.deepEqual(after.pending.boss, prior.pending.boss);
  assert.equal(after.pending.add.sourceId, cast.sourceId);
  assert.throws(() => recordTaunt(after, use), /already/);
  assert.equal(after.readyRound, undefined);
});

test("a legacy redirect can still expire later in its original round", () => {
  const state = {pending: {boss: {id: cast.requestId, sourceId: cast.sourceId, round: 3, expiresRound: 3}}};
  const combat = {started: true, turns: [{id: "boss"}, {id: "tank"}], round: 3, turn: 0};
  assert.equal(activeTaunt(combat, "boss", state).id, cast.requestId);
  combat.turn = 1;
  assert.equal(activeTaunt(combat, "boss", state), null);
});
