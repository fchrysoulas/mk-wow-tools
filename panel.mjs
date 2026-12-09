function element(tag, value) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  return node;
}

function label(caption, control) {
  const node = element("label");
  node.append(element("span", caption), control);
  return node;
}

function actionButton(caption, action) {
  const button = element("button", caption);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function enemyControls(enemy, api, change) {
  const block = element("section");
  block.className = "mk-threat-enemy";
  block.append(element("h3", enemy.name));
  const witness = element("input");
  witness.type = "checkbox";
  witness.checked = enemy.witness !== false;
  witness.addEventListener("change", () => change(() => api.witness(enemy.id, witness.checked)));
  const control = label("Witnesses heals", witness);
  control.title = "Count this enemy when healing is recorded automatically.";
  block.append(control);
  const target = element("select");
  target.append(new Option("Automatic (threat)", ""));
  for (const entry of enemy.entries) target.append(new Option(entry.name, entry.id));
  target.value = enemy.override ?? "";
  target.addEventListener("change", () => change(() => api.overrideTarget(enemy.id, target.value)));
  const override = label("Overhead target", target);
  override.title = "Use for reach or an encounter tactic. Select Automatic to resume threat prediction.";
  block.append(override);
  if (enemy.pendingTaunt) block.append(actionButton("Spend Taunt after manual roll",
    () => change(() => api.spendTaunt(enemy.id, enemy.pendingTaunt))));
  return block;
}

function nextAttack(enemy) {
  const line = element("span");
  line.className = "mk-threat-target";
  line.append(element("span", "Next attack → "), element("strong", enemy.targetLabel));
  if (enemy.targetReason && enemy.targetLabel !== "Target unknown") {
    line.append(element("small", " · " + enemy.targetReason));
  }
  return line;
}

function standings(enemy) {
  const block = element("div");
  block.className = "mk-threat-standings";
  const rows = [...enemy.entries].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const top = rows[0]?.score ?? 0;
  if (!top && enemy.targetLabel !== "No threat yet") block.append(element("p", "No visible threat yet"));
  if (!rows.length) return block;
  const scale = element("div");
  scale.className = "mk-threat-scale";
  scale.append(element("span", "Threat"), element("span", "Points · % of visible leader"));
  const list = element("ol");
  list.className = "mk-threat-bars";
  list.setAttribute("aria-label", "Threat standings for " + enemy.name);
  let rank = 0;
  for (const [index, entry] of rows.entries()) {
    if (!index || entry.score !== rows[index - 1].score) rank = index + 1;
    const percent = top > 0 ? entry.score * 100 / top : 0;
    const row = element("li");
    row.className = entry.isMine ? "mk-threat-row mk-threat-own" : "mk-threat-row";
    row.dataset.sourceId = entry.id;
    const fill = element("span");
    fill.className = "mk-threat-fill";
    fill.setAttribute("aria-hidden", "true");
    fill.style.width = percent + "%";
    if (/^#[0-9a-f]{6}$/i.test(entry.color)) fill.style.setProperty("--mk-class-color", entry.color);
    const placement = element("span", entry.score ? rank : "—");
    placement.className = "mk-threat-rank";
    const name = element("span", entry.name);
    name.className = "mk-threat-name";
    name.title = entry.name;
    if (entry.isMine) name.append(" ", element("small", "You"));
    const score = element("span", entry.score.toLocaleString());
    score.className = "mk-threat-score";
    let percentageLabel = Math.round(percent) + "%";
    if (percent > 0 && percent < 0.5) percentageLabel = "<1%";
    if (percent >= 99.5 && percent < 100) percentageLabel = ">99%";
    const relative = element("span", percentageLabel);
    relative.className = "mk-threat-percent";
    row.append(fill, placement, name, score, relative);
    list.append(row);
  }
  block.append(scale, list);
  return block;
}

function classicMeter({enemies, targetedEnemyId}, draft) {
  const block = element("section");
  block.className = "mk-threat-classic";
  const picker = element("select");
  picker.name = "enemyFocus";
  for (const enemy of enemies) picker.append(new Option(enemy.name, enemy.id));
  // A dropdown choice survives ledger updates until the player's target changes.
  if (targetedEnemyId && targetedEnemyId !== draft.followedEnemy) draft.focus = targetedEnemyId;
  draft.followedEnemy = targetedEnemyId;
  const focused = enemies.find(enemy => enemy.id === draft.focus) ?? enemies[0];
  picker.value = focused.id;
  const header = label("Enemy", picker);
  picker.title = "Target an enemy on the canvas, click its initiative row, or choose it here.";
  const readings = element("div");
  function show(enemy) {
    draft.focus = enemy.id;
    readings.replaceChildren(nextAttack(enemy), standings(enemy));
  }
  show(focused);
  picker.addEventListener("change", () => show(enemies.find(enemy => enemy.id === picker.value)));
  block.append(header, readings);
  return block;
}

function disclosure(summary, open, onToggle) {
  const details = element("details");
  details.append(summary);
  details.open = open;
  details.addEventListener("toggle", () => {
    if (details.isConnected) onToggle(details.open);
  });
  return details;
}

function encounterOverview(enemies, draft) {
  const block = element("section");
  block.className = "mk-threat-overview";
  block.append(element("h3", "Encounter overview"));
  for (const enemy of enemies) {
    const summary = element("summary");
    if (enemy.id === draft.focus) summary.setAttribute("aria-current", "true");
    summary.append(element("strong", enemy.name), nextAttack(enemy));
    const details = disclosure(summary, draft.expanded.has(enemy.id), open => {
      if (open) draft.expanded.add(enemy.id);
      else draft.expanded.delete(enemy.id);
    });
    details.dataset.enemyId = enemy.id;
    details.append(standings(enemy));
    block.append(details);
  }
  return block;
}

function recordControls(api, view, draft, change) {
  const form = element("form");
  form.className = "mk-threat-form";
  const source = element("select");
  source.name = "source";
  for (const actor of view.sources) source.append(new Option(actor.name, actor.id));
  if (view.sources.some(actor => actor.id === draft.source)) source.value = draft.source;
  const kind = element("select");
  kind.append(new Option("Damage dealt", "damage"), new Option("HP restored", "healing"),
    new Option("Adjust threat (+ or −)", "adjust"));
  kind.value = draft.kind;
  const amount = element("input");
  Object.assign(amount, {type: "number", min: "1", step: "1", required: true, value: draft.amount});
  amount.addEventListener("input", () => { draft.amount = amount.value; });
  const targets = element("fieldset");
  const toggle = element("input");
  toggle.type = "checkbox";
  const classPicker = element("select");
  classPicker.name = "displayClass";
  const displayClass = label("Meter class color", classPicker);
  classPicker.addEventListener("change", () => change(() => api.setDisplayClass(source.value, classPicker.value)));
  const submit = element("button", "Record threat");
  submit.type = "submit";
  function showSource() {
    draft.source = source.value;
    const actor = view.sources.find(actor => actor.id === source.value);
    toggle.checked = Boolean(actor?.tank);
    toggle.disabled = !source.value;
    const options = actor?.classOptions ?? [];
    displayClass.hidden = options.length < 2;
    classPicker.replaceChildren(new Option("Automatic", ""));
    for (const option of options) classPicker.append(new Option(option.label, option.id));
    classPicker.value = actor?.displayClass ?? "";
  }
  function showTargets() {
    const single = kind.value === "damage";
    const legends = {damage: "Enemy damaged", healing: "Enemies that witnessed the heal", adjust: "Enemy lists to adjust"};
    targets.replaceChildren(element("legend", legends[kind.value]));
    if (kind.value === "adjust") amount.removeAttribute("min");
    else amount.min = "1";
    for (const enemy of view.enemies) {
      const input = element("input");
      Object.assign(input, {name: "enemy", type: single ? "radio" : "checkbox", value: enemy.id});
      input.checked = draft.targets.has(enemy.id);
      input.addEventListener("change", () => {
        if (single) draft.targets.clear();
        if (input.checked) draft.targets.add(enemy.id);
        else draft.targets.delete(enemy.id);
      });
      targets.append(label(enemy.name, input));
    }
  }
  showSource();
  showTargets();
  source.addEventListener("change", showSource);
  kind.addEventListener("change", () => {
    draft.kind = kind.value;
    draft.targets.clear();
    showTargets();
  });
  toggle.addEventListener("change", () => change(() => api.tank(source.value, toggle.checked)));
  form.addEventListener("submit", event => {
    event.preventDefault();
    const enemyIds = [...form.querySelectorAll('input[name="enemy"]:checked')].map(input => input.value);
    const actualAmount = amount.valueAsNumber;
    if (!enemyIds.length) return ui.notifications.warn("Select an enemy first.");
    if (!Number.isSafeInteger(actualAmount) || actualAmount === 0 || (kind.value !== "adjust" && actualAmount < 0)) {
      return ui.notifications.warn(kind.value === "adjust" ? "Enter a nonzero whole-number adjustment." : "Enter a positive whole number.");
    }
    change(async () => {
      await api.record({kind: kind.value, sourceId: source.value, enemyIds, amount: actualAmount});
      draft.amount = "";
    });
  });
  submit.disabled = !source.value || !view.enemies.length;
  form.append(element("h3", "Manual entry"), label("Combatant", source), displayClass, label("Tank mode", toggle), label("Event", kind),
    label("Amount", amount), targets, submit);
  return form;
}

export function registerPanel(api) {
  const encounterKey = () => [canvas.scene?.id, game.combats.active?.id].join("/");
  let displayedState;

  class ThreatPanel extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "mk-wow-threat-panel",
      classes: ["mk-wow-threat"],
      window: {title: "Threat tracker", resizable: true},
      position: {width: 360, height: "auto"}
    };

    pending = false;
    combatKey = null;
    draft = null;

    async change(mutate) {
      if (this.pending) return;
      this.pending = true;
      const panel = this.element?.querySelector(".mk-threat-body");
      if (panel) panel.inert = true;
      try {
        await mutate();
      } catch (error) {
        ui.notifications.error(error.message || String(error));
      } finally {
        this.pending = false;
        if (this.rendered) await this.render();
      }
    }

    async _renderHTML(_context, options) {
      const body = element("div");
      body.className = "mk-threat-body";
      body.inert = this.pending;
      const view = api.view();
      const key = encounterKey();
      displayedState = JSON.stringify([key, view]);
      if (this.combatKey !== key) {
        this.combatKey = key;
        this.draft = {source: "", kind: "damage", amount: "", targets: new Set(), focus: "",
          expanded: new Set(), management: false};
      }
      if (!view.active) {
        body.append(element("p", "An active encounter is required on this scene."));
        return body;
      }
      if (!view.enabled) {
        body.append(element("p", view.autoEnableOnStart
          ? "Threat tracking will turn on when combat starts."
          : "Threat tracking is off for this encounter."));
        if (view.isGM) {
          body.append(actionButton("Enable encounter threat", () => this.change(() => api.enable(true))));
          if (view.autoEnableOnStart) body.append(actionButton("Keep tracking off for this encounter",
            () => this.change(() => api.enable(false))));
        }
        return body;
      }
      const enemyId = options.inspectEnemy;
      if (options.encounter === key && view.enemies.some(enemy => enemy.id === enemyId)) {
        this.draft.focus = enemyId;
        this.draft.followedEnemy = view.targetedEnemyId;
        this.draft.expanded.add(enemyId);
      }
      if (!view.enemies.length) body.append(element("p", "No visible enemies in this encounter."));
      else if (view.gmViewer || view.isGM) body.append(encounterOverview(view.enemies, this.draft));
      else body.append(classicMeter(view, this.draft));
      if (view.isGM) {
        const change = mutate => this.change(mutate);
        const manage = disclosure(element("summary", "Manage encounter"), this.draft.management,
          open => { this.draft.management = open; });
        manage.className = "mk-threat-management";
        const controls = element("div");
        controls.className = "mk-threat-controls";
        controls.append(recordControls(api, view, this.draft, change));
        for (const enemy of view.enemies) controls.append(enemyControls(enemy, api, change));
        controls.append(actionButton("Disable encounter threat", () => change(() => api.enable(false))));
        manage.append(controls);
        body.append(manage);
      }
      return body;
    }

    _replaceHTML(result, content) {
      const previous = content.scrollTop;
      content.replaceChildren(result);
      content.scrollTop = previous;
    }

    async _onRender(context, options) {
      await super._onRender(context, options);
      if (options.inspectEnemy && options.encounter === this.combatKey) {
        this.element.querySelector('.mk-threat-overview summary[aria-current="true"]')?.scrollIntoView({block: "nearest"});
      }
    }
  }

  const panel = new ThreatPanel({position: {width: game.user.isGM ? 460 : 360}});
  const open = () => {
    if (!panel.rendered && panel.draft) panel.draft.followedEnemy = null;
    return panel.render({force: true});
  };
  const boundTrackers = new WeakSet();
  Hooks.on("renderCombatTracker", (tracker, html) => {
    if (!boundTrackers.has(html)) {
      boundTrackers.add(html);
      html.addEventListener("click", event => {
        if (event.target.closest("button, input, select, textarea, a, [contenteditable=true]")) return;
        const row = event.target.closest("[data-action]");
        if (row?.dataset.action !== "activateCombatant" || tracker.viewed !== game.combats.active) return;
        const view = api.view();
        const enemyId = row.dataset.combatantId;
        if (view.enabled && view.enemies.some(enemy => enemy.id === enemyId)) {
          panel.render({force: true, encounter: encounterKey(), inspectEnemy: enemyId});
        }
      }, {capture: true});
    }
    if (html.querySelector(".mk-wow-threat-open")) return;
    const button = actionButton("Active encounter threat", open);
    button.className = "mk-wow-threat-open";
    const footer = html.querySelector('[data-application-part="footer"], footer');
    if (footer) footer.before(button);
    else html.append(button);
  });
  let queued = false;
  function refresh() {
    if (queued || !panel.rendered) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!panel.rendered) return;
      if (JSON.stringify([encounterKey(), api.view()]) !== displayedState) panel.render();
    });
  }
  Hooks.on("targetToken", user => {
    if (!game.user.isGM && user.id === game.user.id) refresh();
  });
  // React to committed encounter changes on each client. Remember the transition
  // even when the user dismisses the window, so a turn or score update won't reopen it.
  let startedCombat = null;
  let tracked = false;
  let windowUpdate = Promise.resolve();
  async function syncCombatWindow() {
    const combat = game.combats.active;
    const id = combat?.started ? combat.id : null;
    const enabled = !!(id && combat.getFlag("mk-wow-tools", "enabled"));
    if (id === startedCombat && enabled === tracked) return;
    if (enabled) await open();
    else if (startedCombat !== null && panel.rendered) await panel.close();
    startedCombat = id;
    tracked = enabled;
  }
  function onEncounterChange() {
    windowUpdate = windowUpdate.then(syncCombatWindow).then(refresh).catch(error => {
      console.error("MK WoW Tools | Could not update the threat window", error);
    });
    return windowUpdate;
  }
  for (const event of ["createCombat", "updateCombat", "deleteCombat", "canvasReady"]) Hooks.on(event, onEncounterChange);
  onEncounterChange();
  for (const event of ["createCombatant",
    "updateCombatant", "deleteCombatant", "createToken", "updateToken", "deleteToken",
    "updateActor", "createItem", "updateItem", "deleteItem", "createActiveEffect", "updateActiveEffect",
    "deleteActiveEffect", "updateUser", "userConnected", "visibilityRefresh", "sightRefresh"]) Hooks.on(event, refresh);
  return {open, refresh};
}
