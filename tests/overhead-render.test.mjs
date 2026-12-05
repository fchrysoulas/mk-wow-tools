import assert from "node:assert/strict";
import test from "node:test";
import { registerOverhead } from "../overhead.mjs";

test("captions follow drawn tokens and release on visibility loss, destruction and scene teardown", () => {
  const hooks = new Map();
  const frames = new Map();
  let frameId = 0;
  const point = () => ({ set(x, y = x) { this.x = x; this.y = y; } });
  class Caption {
    static getTextStyle(options) { return options; }
    constructor(text) {
      Object.assign(this, { text, anchor: point(), scale: point(), position: point() });
    }
    destroy() {
      this.parent.child = null;
      this.destroyed = true;
    }
  }
  globalThis.Hooks = { on: (hook, callback) => hooks.set(hook, callback) };
  globalThis.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  globalThis.foundry = { canvas: { containers: { PreciseText: Caption } } };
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
  const labels = new Map([[token.document.uuid, "80%"]]);
  try {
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
    assert.equal(caption.text, "80%");
    assert.deepEqual([caption.position.x, caption.position.y], [50, -17]);
    assert.deepEqual([caption.anchor.x, caption.anchor.y], [0.5, 1]);
    width = 200;
    canvas.dimensions.uiScale = 1.5;
    hooks.get("refreshToken")(token, { refreshSize: true });
    assert.deepEqual([caption.position.x, caption.position.y, caption.scale.x], [100, -19, 1.5]);
    labels.set(token.document.uuid, "100%");
    hooks.get("updateCombat")();
    flush();
    assert.equal(token.child, caption);
    assert.equal(caption.text, "100%");
    labels.clear();
    hooks.get("sightRefresh")();
    flush();
    assert.equal(caption.destroyed, true);
    labels.set(token.document.uuid, "50%");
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
    assert.equal(token.child.text, "50%");
    hooks.get("canvasTearDown")();
    assert.equal(token.child, null);
  } finally {
    for (const key of ["Hooks", "requestAnimationFrame", "cancelAnimationFrame", "foundry", "canvas"]) {
      delete globalThis[key];
    }
  }
});
