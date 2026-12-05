// The caption is a child of the Token, like its nameplate. Token movement,
// canvas zoom and the token's own visibility then apply to both together.
function placeCaption(token, caption) {
  const scale = canvas.dimensions.uiScale;
  const {width} = token.document.getSize();
  const gap = 4 * scale;
  let bottom = 0;
  if (token.tooltip?.visible && token.tooltip.text) {
    bottom = Math.min(bottom, token.tooltip.y - token.tooltip.height);
  }
  if (token.levelIndicator?.visible) {
    bottom = Math.min(bottom, token.levelIndicator.y - token.levelIndicator.height);
  }
  caption.scale.set(scale);
  caption.position.set(width / 2, bottom - gap);
}

export function registerOverhead(getLabels) {
  const captions = new Map();
  let frame = null;
  let tearingDown = false;

  function remove(token) {
    const caption = captions.get(token);
    if (caption && !caption.destroyed) caption.destroy();
    captions.delete(token);
  }

  function sync() {
    frame = null;
    if (tearingDown || !globalThis.canvas?.ready || !canvas.tokens) return;
    const labels = getLabels();
    const retained = new Set();
    for (const token of canvas.tokens.placeables) {
      const text = labels.get(token.document.uuid);
      if (!text || token.destroyed || token.isPreview || !token.nameplate) continue;
      retained.add(token);
      let caption = captions.get(token);
      if (!caption || caption.destroyed || caption.parent !== token) {
        remove(token);
        const PreciseText = foundry.canvas.containers.PreciseText;
        const style = PreciseText.getTextStyle({fontSize: 20, align: "center", wordWrap: false});
        caption = new PreciseText(text, style);
        caption.anchor.set(0.5, 1);
        caption.eventMode = "none";
        caption.zIndex = 1;
        token.addChild(caption);
        captions.set(token, caption);
      } else if (caption.text !== text) {
        caption.text = text;
      }
      placeCaption(token, caption);
    }
    for (const token of captions.keys()) {
      if (!retained.has(token)) remove(token);
    }
  }

  function refresh() {
    if (tearingDown || !globalThis.canvas?.ready || frame !== null) return;
    frame = requestAnimationFrame(sync);
  }

  Hooks.on("canvasTearDown", () => {
    tearingDown = true;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    for (const token of captions.keys()) remove(token);
  });
  Hooks.on("canvasReady", () => {
    tearingDown = false;
    refresh();
  });
  Hooks.on("destroyToken", remove);
  Hooks.on("refreshToken", (token, flags) => {
    const caption = captions.get(token);
    if (caption && !caption.destroyed && (flags.refreshSize || flags.refreshTooltip || flags.refreshState)) {
      placeCaption(token, caption);
    }
    if (flags.refreshVisibility) refresh();
  });
  for (const hook of ["drawToken", "updateToken", "sightRefresh", "visibilityRefresh",
    "createCombat", "updateCombat", "deleteCombat", "createCombatant", "updateCombatant",
    "deleteCombatant", "updateActor", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect",
    "updateUser", "userConnected"]) Hooks.on(hook, refresh);
  refresh();
  return {refresh};
}
