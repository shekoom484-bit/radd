// compare3.mjs — v1 (learned similarity, template realizer), v2 (learned similarity,
// style profile), v3 (HDC similarity, style profile). Same inputs for all three.
import { readFileSync, writeFileSync } from "node:fs";
import { replyTo as v1 } from "./engine-v1.mjs";
import { replyTo as v2 } from "./engine.mjs";
import { replyTo as v3 } from "./engine-v3.mjs";
import { measureStyle } from "./style.mjs";

const cases = JSON.parse(readFileSync(new URL("../data/cases.json", import.meta.url), "utf8"));
const weights = JSON.parse(readFileSync(new URL("../data/weights.json", import.meta.url), "utf8")).weights;
const holdout = JSON.parse(readFileSync(new URL("../data/holdout.json", import.meta.url), "utf8"));

const inputs = [
  { id: "s1", label: "تأخير شحن", message: "طلبي اتأخر ٤ ايام عن الميعاد، رقم الطلب 51230" },
  { id: "s2", label: "منتج تالف", message: "السماعة وصلت مكسورة من النص، الطلب 88741" },
  { id: "s3", label: "مشكلتين: تأخير + كسر", message: "الطلب وصل متأخر وكمان الشاشة مكسورة، الطلب 31245" },
  { id: "s4", label: "مشكلتين: كسر + مقاس غلط", message: "المنتج وصل مكسور ومقاسه غلط كمان، الطلب 70255" },
  { id: "s5", label: "إرجاع", message: "عايزة ارجع الفستان عشان مش عاجبني، الطلب 20114" },
  { id: "s6", label: "إدخال مبهم", message: "؟؟" },
  { id: "s7", label: "حروف مكررة", message: "المنتج الى وصلنى مكسرررر ومش عارف اعمل ايه خالص" }
];

const out = { single: [], conversation: [], accuracy: {}, failures: [] };

for (const item of inputs) {
  const h = [{ role: "customer", text: item.message }];
  const a = v1(item.message, cases, weights);
  const b = v2(item.message, h, cases, weights);
  const c = v3(item.message, h, cases);
  out.single.push({
    ...item,
    v1: { reply: a.reply, intent: a.intent, frame: a.frame },
    v2: { reply: b.reply, intent: b.intent, problems: b.problems.map((p) => p.intent), ops: b.ops },
    v3: { reply: c.reply, intent: c.intent, problems: c.problems.map((p) => p.intent), ops: c.ops, cleanups: c.hdc.cleanups }
  });
  console.log(`\n===== [${item.id}] ${item.label}\nIN: ${item.message}`);
  console.log(`V1 (${a.intent}): ${a.reply}`);
  console.log(`V2 (${b.problems.map((p) => p.intent).join("+")}): ${b.reply}`);
  console.log(`V3 (${c.problems.map((p) => p.intent).join("+")}): ${c.reply}`);
  if (c.hdc.cleanups.length) console.log(`V3 cleanup: ${JSON.stringify(c.hdc.cleanups)}`);
}

// three-turn conversation, same for all three
const convo = [
  "طلبي بقاله ٩ ايام ومفيش اي اخبار، الطلب 48213",
  "كلمتكم امبارح وقلتوا هتتابعوا ولسه مفيش حاجة، الطلب 48213",
  "حرام عليكم، بقالي اسبوعين والطلب مجاش ومحدش رد عليا، الطلب 48213"
];
const hist = [];
for (const text of convo) {
  hist.push({ role: "customer", text });
  const a = v1(text, cases, weights);
  const b = v2(text, hist, cases, weights);
  const c = v3(text, hist, cases);
  hist.push({ role: "agent", text: c.reply, intent: c.intent });
  out.conversation.push({ customer: text, v1: a.reply, v2: b.reply, v3: c.reply, v3state: c.state, v3ops: c.ops });
  console.log(`\n--- customer: ${text}`);
  console.log(`V1: ${a.reply}`);
  console.log(`V2: ${b.reply}`);
  console.log(`V3: ${c.reply}`);
  console.log(`    v3 state: turn=${c.state.turn} tone=${c.state.tone}`);
}

// intent accuracy on the labelled held-out messages
const labelled = holdout.filter((h) => h.expect);
let ok = { v1: 0, v2: 0, v3: 0 };
for (const item of labelled) {
  const a = v1(item.message, cases, weights);
  const b = v2(item.message, [{ role: "customer", text: item.message }], cases, weights);
  const c = v3(item.message, [{ role: "customer", text: item.message }], cases);
  if (a.intent === item.expect) ok.v1++;
  if (b.intent === item.expect) ok.v2++;
  if (c.intent === item.expect) ok.v3++;
}
out.accuracy = { labelled: labelled.length, ...ok };

// style of each version over all 24 complaints
const agg = { v1: [], v2: [], v3: [] };
for (const item of holdout) {
  agg.v1.push(measureStyle(v1(item.message, cases, weights).reply));
  agg.v2.push(measureStyle(v2(item.message, [{ role: "customer", text: item.message }], cases, weights).reply));
  agg.v3.push(measureStyle(v3(item.message, [{ role: "customer", text: item.message }], cases).reply));
}
const mean = (arr, k) => Number((arr.reduce((n, x) => n + x[k], 0) / arr.length).toFixed(2));
out.style = {
  apology_opening: { v1: agg.v1.filter((x) => x.apology === "opening").length, v2: agg.v2.filter((x) => x.apology === "opening").length, v3: agg.v3.filter((x) => x.apology === "opening").length },
  ends_with_offer: { v1: agg.v1.filter((x) => x.closes_with_offer).length, v2: agg.v2.filter((x) => x.closes_with_offer).length, v3: agg.v3.filter((x) => x.closes_with_offer).length },
  sentences_mean: { v1: mean(agg.v1, "sentences"), v2: mean(agg.v2, "sentences"), v3: mean(agg.v3, "sentences") },
  words_mean: { v1: mean(agg.v1, "words"), v2: mean(agg.v2, "words"), v3: mean(agg.v3, "words") }
};

// v3 failures on the held-out set, printed unedited
for (const item of holdout) {
  const c = v3(item.message, [{ role: "customer", text: item.message }], cases);
  out.failures.push({ id: item.id, kind: item.kind, expect: item.expect, message: item.message, intent: c.intent, reply: c.reply, problems: c.problems.map((p) => p.intent), cleanups: c.hdc.cleanups });
}
console.log("\n=== intent accuracy on the " + labelled.length + " labelled held-out messages ===");
console.log(JSON.stringify(out.accuracy));
console.log("=== style over 24 complaints ===");
console.log(JSON.stringify(out.style, null, 1));

writeFileSync(new URL("../data/compare3.json", import.meta.url), JSON.stringify(out, null, 1), "utf8");
