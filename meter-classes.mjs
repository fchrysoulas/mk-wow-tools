const NEUTRAL = "#9CA3AF";

// Keep class colors independent of token disposition, targeting and tank mode.
const classes = [
  ["death knight", "#C41E3A", ["blood", "frost", "unholy"]],
  ["demon hunter", "#A330C9", ["devourer", "havoc", "vengeance"]],
  ["druid", "#FF7C0A", ["balance", "feral", "feral combat", "guardian", "restoration"]],
  ["evoker", "#33937F", ["augmentation", "devastation", "preservation"]],
  ["hunter", "#AAD372", ["beast mastery", "marksmanship", "survival"]],
  ["mage", "#3FC7EB", ["arcane", "fire", "frost"]],
  ["monk", "#00FF98", ["brewmaster", "mistweaver", "windwalker"]],
  ["paladin", "#F48CBA", ["holy", "protection", "retribution"]],
  ["priest", "#FFFFFF", ["discipline", "holy", "shadow"]],
  ["rogue", "#FFF468", ["assassination", "combat", "outlaw", "subtlety"]],
  ["shaman", "#0070DD", ["elemental", "enhancement", "restoration"]],
  ["warlock", "#8788EE", ["affliction", "demonology", "destruction"]],
  ["warrior", "#C69B6D", ["arms", "fury", "protection"]]
];

const colors = new Map();
for (const [name, color, specializations] of classes) {
  colors.set(name, color);
  colors.set(name.replaceAll(" ", ""), color);
  for (const specialization of specializations) {
    colors.set(specialization + " " + name, color);
    colors.set(name + " " + specialization, color);
  }
}

const chassis = new Map([["fighter", "warrior"], ["cleric", "priest"], ["ranger", "hunter"], ["wizard", "mage"]]);
const sharedNames = new Set(["monk", "paladin", "rogue", "warlock", "druid"]);

function normalized(value) {
  return String(value ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/^(?:world of warcraft|warcraft|wow) /, "");
}

function itemColor(item) {
  const name = normalized(item.name);
  const ids = [item.system?.identifier, item.system?.slug, item.identifier].map(normalized).filter(Boolean);
  // An explicit Warcraft identity wins over a retained D&D chassis name.
  // Both "Death Knight" with identifier "paladin" and the reverse occur on
  // imported or renamed sheets.
  if (colors.has(name) && !sharedNames.has(name)) return colors.get(name);
  for (const id of ids) if (colors.has(id) && !sharedNames.has(id)) return colors.get(id);
  if (colors.has(name)) return colors.get(name);
  for (const id of ids) if (colors.has(id)) return colors.get(id);
  for (const key of [name, ...ids]) if (chassis.has(key)) return colors.get(chassis.get(key));
  return NEUTRAL;
}

export function meterClass(actor) {
  if (actor?.type !== "character") return {color: NEUTRAL, classOptions: [], displayClass: ""};
  const items = actor.itemTypes?.class ?? actor.items?.contents ?? actor.items ?? [];
  const options = Array.from(items).filter(item => item.type === "class" && item.id).map(item => ({
    id: item.id, label: item.name || item.system?.identifier || "Class",
    color: itemColor(item), levels: Number(item.system?.levels) || 0
  }));
  // Sheet sorting and renaming leave embedded IDs intact. Recognized classes
  // take precedence for the automatic color, with stable ties between levels.
  options.sort((a, b) => Number(a.color === NEUTRAL) - Number(b.color === NEUTRAL)
    || b.levels - a.levels || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const preference = actor.getFlag?.("mk-wow-tools", "displayClass");
  const chosen = options.find(option => option.id === preference);
  return {color: (chosen ?? options[0])?.color ?? NEUTRAL,
    classOptions: options.map(({id, label}) => ({id, label})), displayClass: chosen?.id ?? ""};
}
