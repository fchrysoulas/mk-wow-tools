import assert from "node:assert/strict";
import test from "node:test";
import { registerPanel } from "../panel.mjs";

function setup({isGM = false, started = false, enabled = false} = {}) {
  const hooks = new Map();
  const events = [];
  const combat = {id: "boss", started, enabled, getFlag() { return this.enabled; }};
  globalThis.game = {user: {isGM}, combats: {active: combat}};
  globalThis.Hooks = {on: (name, callback) => hooks.set(name, callback)};
  globalThis.requestAnimationFrame = () => {}; // These checks exercise window transitions only.
  let window;
  class ApplicationV2 {
    constructor() { window = this; }
    async render() { this.rendered = true; events.push("open"); }
    async close() { this.rendered = false; events.push("close"); }
  }
  globalThis.foundry = {applications: {api: {ApplicationV2}}};
  const api = registerPanel({});
  return {api, combat, events, window, change: (event = "updateCombat") => hooks.get(event)()};
}

test("start, dismiss, manually reopen, end and start a fresh tracked combat", async () => {
  const {api, combat, events, window, change} = setup({enabled: true});
  await change("canvasReady");
  assert.deepEqual(events, []);
  combat.started = true;
  await Promise.all([change(), change(), change("canvasReady")]);
  assert.deepEqual(events, ["open"]);
  await window.close();
  await change();
  assert.deepEqual(events, ["open", "close"]);
  await api.open();
  game.combats.active = null;
  await change("deleteCombat");
  assert.deepEqual(events, ["open", "close", "open", "close"]);
  game.combats.active = {...combat, id: "adds"};
  await change("createCombat");
  assert.equal(window.rendered, true);
});

test("late enabling, disabling and resetting a combat are handled on players", async () => {
  const {combat, events, change} = setup({started: true});
  await change();
  assert.deepEqual(events, []);
  combat.enabled = true;
  await change();
  combat.enabled = false;
  await change();
  combat.enabled = true;
  await change();
  combat.started = false;
  await change();
  assert.deepEqual(events, ["open", "close", "open", "close"]);
});

test("ending combat during the initial render closes the window once rendering finishes", async () => {
  const {combat, window, change} = setup({enabled: true});
  await change("canvasReady");
  let finish;
  const rendering = new Promise(resolve => { finish = resolve; });
  let entered;
  const enteredRender = new Promise(resolve => { entered = resolve; });
  window.render = async () => {
    entered();
    await rendering;
    window.rendered = true;
  };
  combat.started = true;
  const start = change();
  await enteredRender;
  game.combats.active = null;
  const end = change("deleteCombat");
  finish();
  await Promise.all([start, end]);
  assert.equal(window.rendered, false);
});

test("joining a tracked combat opens the window once for either role", async () => {
  const player = setup({started: true, enabled: true});
  await player.change("canvasReady");
  assert.deepEqual(player.events, ["open"]);
  const gm = setup({isGM: true, started: true, enabled: true});
  await Promise.all([gm.change(), gm.change("canvasReady")]);
  assert.deepEqual(gm.events, ["open"]);
  game.combats.active = null;
  await gm.change("deleteCombat");
  assert.deepEqual(gm.events, ["open", "close"]);
});

test("GM overview opens for tracked fights, honors dismissal and closes when tracking stops", async () => {
  const {combat, window, events, api, change} = setup({isGM: true});
  await change("canvasReady");
  combat.started = true;
  await change();
  assert.deepEqual(events, [], "a GM who opted out can keep the overview closed");
  combat.enabled = true;
  await change();
  assert.deepEqual(events, ["open"]);
  await window.close();
  await change();
  assert.deepEqual(events, ["open", "close"]);
  await api.open();
  combat.enabled = false;
  await change();
  assert.deepEqual(events, ["open", "close", "open", "close"]);
  game.combats.active = {...combat, id: "next", enabled: true};
  await change("createCombat");
  assert.equal(window.rendered, true);
});
