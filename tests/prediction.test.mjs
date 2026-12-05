import assert from "node:assert/strict";
import test from "node:test";
import { predictTarget } from "../prediction.mjs";

test("the sole positive leader wins even when the incumbent is still eligible", () => {
  const scores = { tank: 12, rogue: 13, priest: 0 };
  assert.deepEqual(predictTarget(scores, ["tank", "priest", "rogue"], "tank"),
    { id: "rogue", tied: false });
});

test("a positive tie retains an eligible incumbent among the leaders", () => {
  const scores = { tank: 17, rogue: 17, priest: 6 };
  assert.deepEqual(predictTarget(scores, ["rogue", "tank", "priest"], "tank"),
    { id: "tank", tied: true });
  assert.deepEqual(predictTarget(scores, ["rogue", "tank", "priest"], "rogue"),
    { id: "rogue", tied: true });
});

test("a positive tie without an eligible leading incumbent requires a GM choice", () => {
  const scores = { tank: 17, rogue: 17, priest: 6, pet: 17 };
  for (const incumbent of [null, "priest", "pet"]) {
    assert.deepEqual(predictTarget(scores, ["tank", "rogue", "priest"], incumbent),
      { id: null, tied: true });
  }
});

test("no positive eligible score yields no prediction or tie, even with an incumbent", () => {
  assert.deepEqual(predictTarget({}, ["tank", "rogue"]), { id: null, tied: false });
  assert.deepEqual(predictTarget({ tank: 0, rogue: 0 }, ["tank", "rogue"], "tank"),
    { id: null, tied: false });
  assert.deepEqual(predictTarget({ rogue: 35 }, ["tank"], "rogue"), { id: null, tied: false });
  assert.deepEqual(predictTarget({ rogue: 35 }, [], "rogue"), { id: null, tied: false });
});

test("each enemy predicts independently from the opponents eligible for that enemy", () => {
  const party = ["tank", "rogue", "priest"];
  const boss = { tank: 18, rogue: 22, priest: 6 };
  const firstAdd = { tank: 8, priest: 6 };
  const secondAdd = { priest: 6 };
  assert.equal(predictTarget(boss, party, "tank").id, "rogue");
  assert.equal(predictTarget(firstAdd, party).id, "tank");
  assert.equal(predictTarget(secondAdd, party).id, "priest");

  // The boss loses access to the Rogue. Its scores survive for a later turn.
  assert.equal(predictTarget(boss, ["tank", "priest"], "rogue").id, "tank");
  assert.equal(predictTarget(boss, party, "tank").id, "rogue");
});
