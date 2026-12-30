// eval2.mjs — version 2 on the same held-out complaints, single turn, nothing tuned.
import { readFileSync, writeFileSync } from "node:fs";
import { replyTo } from "./engine.mjs";
import { replyTo as v1 } from "./engine-v1.mjs";
import { measureStyle } from "./style.mjs";

const cases = JSON.parse(readFileSync(new URL("../data/cases.json", import.meta.url), "utf8"));
const weights = JSON.parse(readFileSync(new URL("../data/weights.json", import.meta.url), "utf8")).weights;
const holdout = JSON.parse(readFileSync(new URL("../data/holdout.json", import.meta.url), "utf8"));

const results = [];
const agg = { v1: { apology: 0, offer: 0, sentences: 0, promises: 0, words: 0 }, v2: { apology: 0, offer: 0, sentences: 0, promises: 0, words: 0 } };

for (const item of holdout) {
  const a = v1(item.message, cases, weights);
  const b = replyTo(item.message, [{ role: "customer", text: item.message }], cases, weights);
  const ma = measureStyle(a.reply), mb = measureStyle(b.reply);
  agg.v1.apology += ma.apology === "opening" ? 1 : 0;
  agg.v2.apology += mb.apology === "opening" ? 1 : 0;
  agg.v1.offer += ma.closes_with_offer ? 1 : 0;
  agg.v2.offer += mb.closes_with_offer ? 1 : 0;
  agg.v1.sentences += ma.sentences; agg.v2.sentences += mb.sentences;
  agg.v1.promises += ma.promises; agg.v2.promises += mb.promises;
  agg.v1.words += ma.words; agg.v2.words += mb.words;

  results.push({
    id: item.id, kind: item.kind, expect: item.expect, message: item.message,
    v1: { reply: a.reply, intent: a.intent },
    v2: { reply: b.reply, intent: b.intent, problems: b.problems, ops: b.ops, state: b.state, style: mb }
  });
}

const n = holdout.length;
const summary = {
  replies: n,
  apology_opening: { v1: agg.v1.apology, v2: agg.v2.apology },
  ends_with_offer: { v1: agg.v1.offer, v2: agg.v2.offer },
  sentences_mean: { v1: Number((agg.v1.sentences / n).toFixed(2)), v2: Number((agg.v2.sentences / n).toFixed(2)) },
  promises_mean: { v1: Number((agg.v1.promises / n).toFixed(2)), v2: Number((agg.v2.promises / n).toFixed(2)) },
  words_mean: { v1: Number((agg.v1.words / n).toFixed(1)), v2: Number((agg.v2.words / n).toFixed(1)) }
};

writeFileSync(new URL("../data/eval2-results.json", import.meta.url), JSON.stringify({ summary, results }, null, 1), "utf8");

for (const r of results) {
  const mark = r.expect ? (r.v2.intent === r.expect ? "ok  " : "MISS") : "----";
  console.log(`\n[${r.id}] ${mark} ${r.kind}`);
  console.log(`IN : ${r.message}`);
  console.log(`V2 : ${r.v2.reply}`);
  console.log(`ops: ${r.v2.ops.join(" | ")}`);
}
console.log("\n=== style over the same " + n + " complaints ===");
console.log(JSON.stringify(summary, null, 1));
