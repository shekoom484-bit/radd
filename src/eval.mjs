// eval.mjs — run the frozen system on complaints it has never seen.
// Nothing here changes cases.json or weights.json; it only measures and prints.
import { readFileSync, writeFileSync } from "node:fs";
import { replyTo, indexCases } from "../src/engine.mjs";

const cases = JSON.parse(readFileSync(new URL("../data/cases.json", import.meta.url), "utf8"));
const weights = JSON.parse(readFileSync(new URL("../data/weights.json", import.meta.url), "utf8")).weights;
const holdout = JSON.parse(readFileSync(new URL("../data/holdout.json", import.meta.url), "utf8"));

const index = indexCases(cases, weights);
const results = [];
for (const item of holdout) {
  const out = replyTo(item.message, cases, weights);
  results.push({
    id: item.id,
    kind: item.kind,
    expect: item.expect,
    message: item.message,
    predicted: out.intent,
    top1: out.retrieved[0],
    retrieved: out.retrieved,
    acts: out.acts,
    filled: out.filled,
    chosen: out.chosen,
    reply: out.reply
  });
}

const scored = results.filter((r) => r.expect);
const hits = scored.filter((r) => r.predicted === r.expect).length;

writeFileSync(new URL("../data/eval-results.json", import.meta.url), JSON.stringify(results, null, 1), "utf8");

for (const r of results) {
  const mark = r.expect ? (r.predicted === r.expect ? "ok  " : "MISS") : "----";
  console.log(`\n[${r.id}] ${mark} ${r.kind}  expected=${r.expect || "-"} got=${r.predicted} (${r.top1.id} @ ${r.top1.score})`);
  console.log(`IN : ${r.message}`);
  console.log(`OUT: ${r.reply}`);
  console.log(`acts: ${r.acts.join(" > ")} | filled: ${r.filled.join(", ") || "-"}`);
}

console.log(`\n=== intent accuracy on the ${scored.length} labelled held-out messages: ${hits}/${scored.length} ===`);
console.log(`=== unlabelled / adversarial: ${results.length - scored.length} ===`);
