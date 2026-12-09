import assert from "node:assert/strict";
import test from "node:test";
import { meterClass } from "../meter-classes.mjs";

function cls(id, name, identifier, levels = 1) {
  return {type: "class", id, name, system: {levels, identifier}};
}
function character(items, preference = "") {
  return {type: "character", items: {contents: items}, getFlag(scope, key) {
    assert.equal(scope, "mk-wow-tools");
    assert.equal(key, "displayClass");
    return preference;
  }};
}

test("class identifiers and explicit campaign labels identify Warcraft builds", () => {
  for (const [name, id, expected] of [
    ["Blood Death Knight", "paladin", "#C41E3A"], ["Paladin", "deathKnight", "#C41E3A"],
    ["Demon Hunter", "ranger", "#A330C9"], ["Fury Warrior", "fighter", "#C69B6D"],
    ["Specialist", "wow-discipline-priest", "#FFFFFF"], ["Mage (Frost)", "wizard", "#3FC7EB"],
    ["Artillerist", "", "#9CA3AF"], ["Blood Hunter", "", "#9CA3AF"]
  ]) {
    assert.equal(meterClass(character([cls("class1", name, id)])).color, expected, name);
  }
  const shaman = cls("c", "Translated label", "");
  shaman.system.slug = "shaman";
  assert.equal(meterClass(character([shaman])).color, "#0070DD");
});

test("pets, missing actors, nonclass items and unknown identities receive neutral gray", () => {
  const neutral = {color: "#9CA3AF", classOptions: [], displayClass: ""};
  assert.deepEqual(meterClass(null), neutral);
  assert.deepEqual(meterClass({...character([cls("pet", "Warrior", "warrior")]), type: "npc"}), neutral);
  assert.deepEqual(meterClass(character([{...cls("feat", "Mage", "mage"), type: "feat"}])), neutral);
  assert.equal(meterClass(character([cls("class1", "Holy", "sorcerer")])).color, neutral.color);
});

test("automatic multiclass color is stable across sheet order and class-level ties", () => {
  const hunter = cls("b", "Hunter", "hunter", 5);
  const mage = cls("a", "Mage", "mage", 5);
  const unknown = cls("first", "Artificer", "artificer", 9);
  const a = meterClass(character([hunter, mage, unknown]));
  const b = meterClass(character([unknown, mage, hunter]));
  assert.deepEqual(a, b);
  assert.equal(a.color, "#3FC7EB");
  assert.equal(a.displayClass, "");
  hunter.system.levels++;
  assert.equal(meterClass(character([mage, unknown, hunter])).color, "#AAD372");
});

test("the stored class item ID survives renaming and deletion falls back automatically", () => {
  const warrior = cls("war", "Fighter", "fighter", 5);
  const priest = cls("custom", "Discipline Priest", "priest", 1);
  const actor = character([warrior, priest], priest.id);
  let choice = meterClass(actor);
  assert.equal(choice.displayClass, "custom");
  assert.equal(choice.color, "#FFFFFF");
  assert.deepEqual(choice.classOptions, [{id: "war", label: "Fighter"}, {id: "custom", label: "Discipline Priest"}]);
  priest.name = "My healer";
  choice = meterClass(actor);
  assert.equal(choice.displayClass, "custom");
  assert.equal(choice.color, "#FFFFFF");
  assert.equal(choice.classOptions[1].label, "My healer");
  assert.deepEqual(meterClass(character([warrior], priest.id)),
    {color: "#C69B6D", classOptions: [{id: "war", label: "Fighter"}], displayClass: ""});
});
