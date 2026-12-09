import assert from "node:assert/strict";
import test from "node:test";
import { registerOverhead, registerOverheadSettings } from "../overhead.mjs";

test("captions follow drawn tokens and release on visibility loss, destruction and scene teardown", () => {
  const hooks = new Map();
  const frames = new Map();
  let frameId = 0;
  const point = () => ({ set(x, y = x) { this.x = x; this.y = y; } });
  class Name {
    static getTextStyle(options) { return options; }
    constructor(text, style) {
      Object.assign(this, {text, style, height: 20, anchor: point(), position: point()});
    }
    get width() { return this.text.length * 10; }
  }
  class Container {
    position = point();
    scale = point();
    addChild(...children) { this.children = children; }
    destroy(options) {
      assert.equal(options.children, true);
      this.parent.child = null;
      this.destroyed = true;
    }
  }
  class Graphics {
    position = point();
    lineStyle() {}
    drawCircle() {}
    moveTo() {}
    lineTo() {}
  }
  let setting;
  let font;
  globalThis.game = {settings: {
    register(namespace, key, options) {
      assert.deepEqual([namespace, key, options.scope], ["mk-wow-tools", "overheadFont", "world"]);
      setting = options;
      font = options.default;
    },
    get: () => font
  }};
  globalThis.PIXI = {Container, Graphics};
  globalThis.CONFIG = {canvasTextStyle: {fontFamily: "Signika"}};
  globalThis.Hooks = { on: (hook, callback) => hooks.set(hook, callback), callAll: hook => hooks.get(hook)?.() };
  globalThis.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  globalThis.foundry = {canvas: {containers: {PreciseText: Name}}, applications: {settings: {menus: {
    FontConfig: {getAvailableFontChoices: () => ({Modesto: "Modesto"})}
  }}}};
  function flush() {
    const pending = Array.from(frames.values());
    frames.clear();
    for (const callback of pending) callback();
    assert.equal(frames.size, 0, "render should idle until another change");
  }
  let width = 100;
  const token = {
    document: { uuid: "Scene.test.Token.enemy", getSize: () => ({ width }) },
    tooltip: { visible: true, text: "10 ft", y: -3, height: 10 },
    addChild(child) { this.child = child; child.parent = this; }
  };
  const labels = new Map([[token.document.uuid, {name: "Thrall"}]]);
  try {
    registerOverheadSettings();
    assert.equal(setting.choices().Modesto, "Modesto");
    registerOverhead(() => labels);
    assert.equal(frames.size, 0, "ready hook may run before a canvas exists");
    globalThis.canvas = { ready: true, dimensions: { uiScale: 1 }, tokens: { placeables: [token] } };
    hooks.get("canvasReady")();
    flush();
    assert.equal(token.child, undefined, "token graphics have not been drawn");
    token.nameplate = {};
    hooks.get("drawToken")(token);
    hooks.get("updateCombat")();
    assert.equal(frames.size, 1);
    flush();
    const caption = token.child;
    const [icon, name] = caption.children;
    assert.equal(name.text, "Thrall");
    assert.equal(name.style.fontFamily, "Signika");
    assert.equal(icon.visible, true);
    assert.equal(icon.position.x - 10, -(name.position.x + name.width));
    assert.deepEqual([caption.position.x, caption.position.y], [50, -17]);
    assert.deepEqual([name.anchor.x, name.anchor.y], [0, 1]);
    font = "Modesto";
    setting.onChange();
    flush();
    assert.equal(name.style.fontFamily, "Modesto");
    width = 200;
    canvas.dimensions.uiScale = 1.5;
    hooks.get("refreshToken")(token, { refreshSize: true });
    assert.deepEqual([caption.position.x, caption.position.y, caption.scale.x], [100, -19, 1.5]);
    labels.set(token.document.uuid, {status: "Target unknown"});
    hooks.get("updateCombat")();
    flush();
    assert.equal(token.child, caption);
    assert.equal(name.text, "Target unknown");
    assert.equal(icon.visible, false);
    assert.equal(name.position.x, -name.width / 2);
    labels.set(token.document.uuid, {name: "Target unknown"});
    hooks.get("updateCombat")();
    flush();
    assert.equal(icon.visible, true);
    labels.clear();
    hooks.get("sightRefresh")();
    flush();
    assert.equal(caption.destroyed, true);
    labels.set(token.document.uuid, {name: "Thrall"});
    hooks.get("drawToken")(token);
    flush();
    hooks.get("destroyToken")(token);
    assert.equal(token.child, null);
    hooks.get("drawToken")(token);
    hooks.get("canvasTearDown")();
    flush();
    assert.equal(token.child, null);
    hooks.get("canvasReady")();
    flush();
    assert.equal(token.child.children[1].text, "Thrall");
    hooks.get("canvasTearDown")();
    assert.equal(token.child, null);
  } finally {
    for (const key of ["Hooks", "requestAnimationFrame", "cancelAnimationFrame", "foundry", "canvas", "PIXI", "game", "CONFIG"]) {
      delete globalThis[key];
    }
  }
});
