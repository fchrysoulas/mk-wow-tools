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

function standings(enemy, setWitness, setTarget, spendTaunt) {
  const block = element("section");
  block.className = "mk-threat-enemy";
  block.append(element("h3", enemy.name));
  if (setWitness) {
    const witness = element("input");
    witness.type = "checkbox";
    witness.checked = enemy.witness !== false;
    witness.addEventListener("change", () => setWitness(enemy.id, witness.checked));
    const control = label("Witnesses heals", witness);
    control.title = "Count this enemy when healing is recorded automatically.";
    block.append(control);
    const target = element("select");
    target.append(new Option("Automatic (threat)", ""));
    for (const entry of enemy.entries) target.append(new Option(entry.name, entry.id));
    target.value = enemy.override ?? "";
    target.addEventListener("change", () => setTarget(enemy.id, target.value));
    const override = label("Overhead target", target);
    override.title = "Use for reach, Taunt or an encounter tactic. Select Automatic to resume threat prediction.";
    block.append(override);
    if (enemy.pendingTaunt) block.append(actionButton("Spend Taunt after manual roll",
      () => spendTaunt(enemy.id, enemy.pendingTaunt)));
  }
  const rows = [...enemy.entries].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  if (!rows.length) {
    block.append(element("p", "No threat recorded."));
    return block;
  }
  const table = element("table");
  const head = table.createTHead().insertRow();
  for (const column of ["Rank", "Combatant", "Threat", "% of top"]) {
    const header = element("th", column);
    header.scope = "col";
    head.append(header);
  }
  const body = table.createTBody();
  const top = rows[0].score;
  let rank = 0;
  for (const [index, entry] of rows.entries()) {
    if (!index || entry.score !== rows[index - 1].score) rank = index + 1;
    const row = body.insertRow();
    const percent = top > 0 ? Math.round(entry.score * 100 / top) : 0;
    for (const cell of [entry.score ? rank : "—", entry.name, entry.score, percent + "%"]) {
      row.insertCell().textContent = cell;
    }
    if (entry.isMine) {
      row.classList.add("mk-threat-own");
      row.cells[1].append(element("small", "Your character"));
    }
  }
  block.append(table);
  return block;
}

function recordControls(api, view, draft, change) {
  const form = element("form");
  form.className = "mk-threat-form";
  const source = element("select");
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
  const submit = element("button", "Record threat");
  submit.type = "submit";
  function showSource() {
    draft.source = source.value;
    toggle.checked = Boolean(view.sources.find(actor => actor.id === source.value)?.tank);
    toggle.disabled = !source.value;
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
  form.append(element("h3", "Manual entry"), label("Combatant", source), label("Tank mode", toggle), label("Event", kind),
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
      position: {width: 440, height: 560}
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

    async _renderHTML() {
      const body = element("div");
      body.className = "mk-threat-body";
      body.inert = this.pending;
      const view = api.view();
      const key = encounterKey();
      displayedState = JSON.stringify([key, view]);
      body.append(actionButton("Add Taunt to hotbar", () => this.change(() => api.installTauntMacro())));
      if (this.combatKey !== key) {
        this.combatKey = key;
        this.draft = {source: "", kind: "damage", amount: "", targets: new Set()};
      }
      if (!view.active) {
        body.append(element("p", "An active encounter is required on this scene."));
        return body;
      }
      if (view.isGM) {
        body.append(actionButton(view.enabled ? "Disable encounter threat" : "Enable encounter threat",
          () => this.change(() => api.enable(!view.enabled))));
      }
      if (!view.enabled) {
        body.append(element("p", "Threat tracking is off for this encounter."));
        return body;
      }
      if (view.isGM) {
        body.append(recordControls(api, view, this.draft, mutate => this.change(mutate)));
      }
      if (!view.enemies.length) body.append(element("p", "No visible enemies in this encounter."));
      const setWitness = view.isGM ? (enemyId, value) => this.change(() => api.witness(enemyId, value)) : null;
      const setTarget = (enemyId, targetId) => this.change(() => api.overrideTarget(enemyId, targetId));
      const spendTaunt = (enemyId, id) => this.change(() => api.spendTaunt(enemyId, id));
      for (const enemy of view.enemies) body.append(standings(enemy, setWitness, setTarget, spendTaunt));
      return body;
    }

    _replaceHTML(result, content) {
      const previous = content.scrollTop;
      content.replaceChildren(result);
      content.scrollTop = previous;
    }
  }

  const panel = new ThreatPanel();
  const open = () => panel.render({force: true});
  Hooks.on("renderCombatTracker", (_app, html) => {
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
  for (const event of ["createCombat", "updateCombat", "deleteCombat", "createCombatant",
    "updateCombatant", "deleteCombatant", "createToken", "updateToken", "deleteToken",
    "updateActor", "updateUser", "canvasReady", "sightRefresh"]) Hooks.on(event, refresh);
  return {open, refresh};
}
