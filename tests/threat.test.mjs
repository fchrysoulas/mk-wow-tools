import assert from "node:assert/strict";
import test from "node:test";
import { applyEvent } from "../ledger.mjs";

function score(state, enemy, source) {
  return state.scores?.[enemy]?.[source] ?? 0;
}

function damage(id, sourceId, enemy, amount, tank = false) {
  return { id, kind: "damage", sourceId, enemyIds: [enemy], amount, tank };
}

function heal(id, sourceId, enemyIds, amount, pulseId) {
  return { id, kind: "healing", sourceId, enemyIds, amount, pulseId };
}

test("damage accrues per enemy and per source using the stance at impact", () => {
  let state = applyEvent({}, damage("swing-1", "warrior", "captain", 7, true));
  state = applyEvent(state, damage("swing-2", "warrior", "captain", 3));
  state = applyEvent(state, damage("bolt", "warlock", "captain", 10));
  state = applyEvent(state, damage("bite", "imp", "captain", 4));
  state = applyEvent(state, damage("swing-3", "warrior", "recruit", 4, true));
  assert.equal(score(state, "captain", "warrior"), 17);
  assert.equal(score(state, "captain", "warlock"), 10);
  assert.equal(score(state, "captain", "imp"), 4);
  assert.equal(score(state, "recruit", "warrior"), 8);
  assert.equal(score(state, "recruit", "warlock"), 0);
});

test("an effective heal awards each witness half, with no tank bonus", () => {
  let state = applyEvent({}, damage("swing", "warrior", "captain", 3, true));
  const event = heal("heal", "warrior", ["captain", "recruit"], 13);
  state = applyEvent(state, { ...event, tank: true });
  assert.equal(score(state, "captain", "warrior"), 12);
  assert.equal(score(state, "recruit", "warrior"), 6);
  assert.equal(score(state, "unaware", "warrior"), 0);
});

test("separate combatants can represent copies of the same creature", () => {
  const first = "Combat.pull.Combatant.firstGhoul";
  const second = "Combat.pull.Combatant.secondGhoul";
  let state = applyEvent({}, damage("area-first", "mage", first, 11));
  state = applyEvent(state, damage("area-second", "mage", second, 5));
  state = applyEvent(state, damage("absorbed", "warrior", second, 0, true));
  assert.equal(score(state, first, "mage"), 11);
  assert.equal(score(state, second, "mage"), 5);
  assert.equal(score(state, second, "warrior"), 0);
});

test("replaying an event after persistence cannot credit it again", () => {
  const hit = damage("hit", "rogue", "captain", 9);
  const part = heal("heal-A", "priest", ["captain"], 3, "mass-heal");
  let state = applyEvent(applyEvent({}, hit), part);
  state = JSON.parse(JSON.stringify(state));
  state = applyEvent(state, hit);
  state = applyEvent(state, part);
  state = applyEvent(state, heal("heal-B", "priest", ["captain"], 1, "mass-heal"));
  assert.equal(score(state, "captain", "rogue"), 9);
  assert.equal(score(state, "captain", "priest"), 2);
});

test("a healing pulse rounds once per witness across actual HP restored", () => {
  let state = applyEvent({}, heal("first", "priest", ["captain", "departing"], 3, "prayer"));
  state = applyEvent(state, heal("second", "priest", ["captain", "arrival"], 1, "prayer"));
  assert.equal(score(state, "captain", "priest"), 2);
  assert.equal(score(state, "arrival", "priest"), 0);
  assert.equal(score(state, "departing", "priest"), 1);
  state = applyEvent(state, heal("third", "priest", ["arrival", "captain"], 1, "prayer"));
  assert.equal(score(state, "arrival", "priest"), 1);
  assert.equal(score(state, "captain", "priest"), 2);
});

test("separate pulses, ungrouped heals and different healers round independently", () => {
  const events = [
    heal("1", "priest", ["boss"], 1, "tick-1"),
    heal("2", "priest", ["boss"], 1, "tick-2"),
    heal("3", "shaman", ["boss"], 1, "tick-1"),
    heal("4", "priest", ["boss"], 1),
    heal("5", "priest", ["boss"], 1),
    heal("6", "priest", ["boss"], 0, "tick-1"),
  ];
  let state = events.reduce(applyEvent, {});
  assert.equal(score(state, "boss", "priest"), 0);
  assert.equal(score(state, "boss", "shaman"), 0);
  state = applyEvent(state, heal("7", "shaman", ["boss"], 1, "tick-1"));
  assert.equal(score(state, "boss", "priest"), 0);
  assert.equal(score(state, "boss", "shaman"), 1);
});

test("ledger updates preserve the input and keep branches independent", () => {
  const initial = {};
  const base = applyEvent(initial, heal("first", "priest", ["boss"], 1, "renew"));
  const before = structuredClone(base);
  const left = applyEvent(base, heal("left", "priest", ["boss"], 1, "renew"));
  const right = applyEvent(base, damage("right", "rogue", "boss", 8));
  assert.deepEqual(initial, {});
  assert.deepEqual(base, before);
  assert.equal(score(left, "boss", "priest"), 1);
  assert.equal(score(left, "boss", "rogue"), 0);
  assert.equal(score(right, "boss", "priest"), 0);
  assert.equal(score(right, "boss", "rogue"), 8);
});
