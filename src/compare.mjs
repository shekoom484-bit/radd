// compare.mjs — the same inputs through v1 (stored-reply selection) and v2 (delivery layer).
import { readFileSync, writeFileSync } from "node:fs";
import { replyTo as v1 } from "./engine-v1.mjs";
import { replyTo as v2 } from "./engine.mjs";

const cases = JSON.parse(readFileSync(new URL("../data/cases.json", import.meta.url), "utf8"));
const weights = JSON.parse(readFileSync(new URL("../data/weights.json", import.meta.url), "utf8")).weights;

const single = [
  { id: "s1", label: "تأخير شحن", message: "طلبي اتأخر ٤ ايام عن الميعاد، رقم الطلب 51230" },
  { id: "s2", label: "منتج تالف", message: "السماعة وصلت مكسورة من النص، الطلب 88741" },
  { id: "s3", label: "مشكلتين: تأخير + كسر", message: "الطلب وصل متأخر وكمان الشاشة مكسورة، الطلب 31245" },
  { id: "s4", label: "مشكلتين: كسر + مقاس غلط", message: "المنتج وصل مكسور ومقاسه غلط كمان، الطلب 70255" },
  { id: "s5", label: "إرجاع", message: "عايزة ارجع الفستان عشان مش عاجبني، الطلب 20114" },
  { id: "s6", label: "إدخال مبهم", message: "؟؟" }
];

const out = { single: [], conversation: [] };

for (const item of single) {
  const a = v1(item.message, cases, weights);
  const b = v2(item.message, [{ role: "customer", text: item.message }], cases, weights);
  out.single.push({
    ...item,
    v1: { reply: a.reply, frame: a.frame, intent: a.intent, sentences: a.reply.split(/[.!؟]+/).filter((s) => s.trim()).length },
    v2: { reply: b.reply, intent: b.intent, problems: b.problems, ops: b.ops, state: b.state, style: b.style, sources: b.sources }
  });
  console.log(`\n===== [${item.id}] ${item.label}\nIN: ${item.message}`);
  console.log(`V1 (${a.frame}, ${a.intent}):\n  ${a.reply}`);
  console.log(`V2 (${b.problems.map((p) => p.intent).join(" + ")}, tone=${b.state.tone}, turn=${b.state.turn}):\n  ${b.reply}`);
  console.log(`   ops: ${b.ops.join(" | ")}`);
}

// one conversation, three turns, the customer getting angrier
const convo = [
  "طلبي بقاله ٩ ايام ومفيش اي اخبار، الطلب 48213",
  "كلمتكم امبارح وقلتوا هتتابعوا ولسه مفيش حاجة، الطلب 48213",
  "حرام عليكم، بقالي اسبوعين والطلب مجاش ومحدش رد عليا، الطلب 48213"
];
const history = [];
for (const text of convo) {
  history.push({ role: "customer", text });
  const a = v1(text, cases, weights);
  const b = v2(text, history, cases, weights);
  history.push({ role: "agent", text: b.reply, intent: b.intent });
  out.conversation.push({
    customer: text,
    v1: a.reply,
    v2: b.reply,
    state: b.state,
    ops: b.ops,
    style: b.style
  });
  console.log(`\n--- customer: ${text}`);
  console.log(`V1: ${a.reply}`);
  console.log(`V2: ${b.reply}`);
  console.log(`   state: turn=${b.state.tone === "calm" ? b.state.turn : b.state.turn} tone=${b.state.tone} promised=${b.state.promised.join(",") || "-"}`);
  console.log(`   ops: ${b.ops.join(" | ")}`);
  console.log(`   style: ${JSON.stringify(b.style)}`);
}

writeFileSync(new URL("../data/compare.json", import.meta.url), JSON.stringify(out, null, 1), "utf8");
