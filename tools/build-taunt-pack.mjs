// node tools/build-taunt-pack.mjs [classic-level module path] [empty output directory]
// Foundry v14 ships classic-level under resources/app/node_modules.
import { readdir, readFile, mkdir, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { ClassicLevel } = require(process.argv[2] ?? "classic-level");
const source = new URL("../pack-sources/taunt-abilities/", import.meta.url);
const destination = process.argv[3] ? resolve(process.argv[3])
  : fileURLToPath(new URL("../packs/taunt-abilities/", import.meta.url));

await mkdir(destination, {recursive: true});
if ((await readdir(destination)).length) throw new Error("Choose an empty output directory for the new compendium.");
const files = (await readdir(source)).filter(name => name.endsWith(".json"));
if (files.length !== 1 || files[0] !== "taunt.json") throw new Error("Expected only the universal Taunt source.");
const item = JSON.parse(await readFile(new URL("taunt.json", source), "utf8"));
if (item._id !== "mkTauntItem00001" || item.flags?.["mk-wow-tools"]?.tauntMode !== "class") {
  throw new Error("Invalid universal Taunt document or mode.");
}
const db = new ClassicLevel(destination, {keyEncoding: "utf8", valueEncoding: "json"});
try {
  const key = "!items!" + item._id;
  await db.put(key, item);
  await db.compactRange("!items!", "!items!~");
  const stored = await db.get(key);
  if (JSON.stringify(stored) !== JSON.stringify(item)) throw new Error("Universal Taunt readback failed.");
} finally {
  await db.close();
}
// Closed, compacted packs need their tables, manifest and CURRENT. Keep any
// nonempty journal, but omit transient lock files and diagnostic logs.
for (const name of await readdir(destination)) {
  const path = resolve(destination, name);
  if (name === "LOCK" || name === "LOG" || (/^\d+\.log$/.test(name) && !(await readFile(path)).length)) {
    await unlink(path);
  }
}
