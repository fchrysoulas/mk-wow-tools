const MODULE = "mk-wow-tools";
const FONT_SETTING = "overheadFont";

export function registerOverheadSettings() {
  game.settings.register(MODULE, FONT_SETTING, {
    name: "Overhead target font",
    hint: "Choose the font for enemy target captions above tokens for everyone in this world.",
    scope: "world",
    config: true,
    type: String,
    default: "default",
    choices: () => ({
      default: "Foundry canvas default",
      ...foundry.applications.settings.menus.FontConfig.getAvailableFontChoices()
    }),
    onChange: () => Hooks.callAll("mkWowOverheadFontChanged")
  });
}

function createCaption() {
  const caption = new PIXI.Container();
  caption.name = "mk-wow-threat-caption";
  caption.eventMode = "none";
  caption.zIndex = 1;
  const icon = new PIXI.Graphics();
  for (const [width, color] of [[4, 0x17130d], [2, 0xffdc87]]) {
    icon.lineStyle(width, color);
    icon.drawCircle(0, 0, 5);
    for (const [x, y] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      icon.moveTo(x * 3, y * 3);
      icon.lineTo(x * 8, y * 8);
    }
  }
  const PreciseText = foundry.canvas.containers.PreciseText;
  const style = PreciseText.getTextStyle({fontSize: 20, align: "center", wordWrap: false});
  const name = new PreciseText("", style);
  name.anchor.set(0, 1);
  caption.addChild(icon, name);
  return caption;
}

function updateCaption(caption, target, font) {
  const [icon, name] = caption.children;
  name.text = target.status ?? target.name;
  name.style.fontFamily = font;
  icon.visible = target.status === undefined;
  const prefixWidth = icon.visible ? 25 : 0;
  const left = -(name.width + prefixWidth) / 2;
  name.position.set(left + prefixWidth, 0);
  icon.position.set(left + 10, -name.height / 2);
}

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
    if (caption && !caption.destroyed) caption.destroy({children: true});
    captions.delete(token);
  }

  function sync() {
    frame = null;
    if (tearingDown || !globalThis.canvas?.ready || !canvas.tokens) return;
    const labels = getLabels();
    const selected = game.settings.get(MODULE, FONT_SETTING);
    const font = selected === "default" ? CONFIG.canvasTextStyle.fontFamily : selected;
    const retained = new Set();
    for (const token of canvas.tokens.placeables) {
      const target = labels.get(token.document.uuid);
      if (!target || token.destroyed || token.isPreview || !token.nameplate) continue;
      retained.add(token);
      let caption = captions.get(token);
      if (!caption || caption.destroyed || caption.parent !== token) {
        remove(token);
        caption = createCaption();
        token.addChild(caption);
        captions.set(token, caption);
      }
      updateCaption(caption, target, font);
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
  for (const hook of ["mkWowOverheadFontChanged", "drawToken", "updateToken", "sightRefresh", "visibilityRefresh",
    "createCombat", "updateCombat", "deleteCombat", "createCombatant", "updateCombatant",
    "deleteCombatant", "updateActor", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect",
    "updateUser", "userConnected"]) Hooks.on(hook, refresh);
  refresh();
  return {refresh};
}
