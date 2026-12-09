import assert from "node:assert/strict";
import test from "node:test";
import { registerPanel } from "../panel.mjs";

function setup({isGM = false, started = false, enabled = false, panelApi = {}} = {}) {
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
  const api = registerPanel(panelApi);
  return {api, combat, events, window, hooks, change: (event = "updateCombat") => hooks.get(event)()};
}

test("initiative row clicks inspect only visible enemies of the tracked encounter", async () => {
  const view = {enabled: true, enemies: [{id: "add-2"}]};
  const {hooks, combat, window, change} = setup({panelApi: {view: () => view}});
  await change("canvasReady");
  globalThis.canvas = {scene: {id: "raid"}};
  try {
    const renders = [];
    window.render = options => renders.push(options);
    const tracker = {viewed: combat};
    const listeners = [];
    const html = {addEventListener: (_, listener) => listeners.push(listener), querySelector: () => ({})};
    const bind = hooks.get("renderCombatTracker");
    bind(tracker, html);
    bind(tracker, html);
    assert.equal(listeners.length, 1);
    const click = (id, {action = "activateCombatant", control = false} = {}) => listeners[0]({
      target: {closest: selector => selector === "[data-action]" ? {dataset: {action, combatantId: id}} : control}
    });
    click("add-2");
    click("friendly");
    click("hidden");
    click("add-2", {action: "rollInitiative"});
    click("add-2", {control: true});
    tracker.viewed = {id: "another"};
    click("add-2");
    tracker.viewed = combat;
    view.enabled = false;
    click("add-2");
    assert.deepEqual(renders, [{force: true, encounter: "raid/boss", inspectEnemy: "add-2"}]);
  } finally {
    delete globalThis.canvas;
  }
});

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
