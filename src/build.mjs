// build.mjs — merge the four hand-written intent files into data/cases.json.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { ACT_ORDER } from "../src/engine.mjs";

const dir = new URL("../data/raw/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
let all = [];
for (const f of files) {
  const rows = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
  all = all.concat(rows);
}

const problems = [];
for (const c of all) {
  for (const k of Object.keys(c.chunks)) {
    if (!ACT_ORDER.includes(k)) problems.push(`${c.id}: unknown act ${k}`);
  }
  if (!c.chunks.ack) problems.push(`${c.id}: no ack chunk`);
  c.reply = ACT_ORDER.map((a) => c.chunks[a]).filter(Boolean).join(" ");
  if (!c.reply) problems.push(`${c.id}: empty reply`);
}
if (problems.length) {
  console.error("PROBLEMS:\n" + problems.join("\n"));
  process.exit(1);
}

const ids = new Set();
for (const c of all) {
  if (ids.has(c.id)) problems.push(`duplicate id ${c.id}`);
  ids.add(c.id);
}

writeFileSync(new URL("../data/cases.json", import.meta.url), JSON.stringify(all, null, 1), "utf8");

const byIntent = {};
for (const c of all) byIntent[c.intent] = (byIntent[c.intent] || 0) + 1;
console.log(JSON.stringify({ cases: all.length, byIntent, files }, null, 1));
