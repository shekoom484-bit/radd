// app.js — the page. Loads the frozen case memory + the frozen learned weights,
// then calls the same engine the evaluation script uses.
import { replyTo, indexCases } from "./src/engine.mjs";

const $ = (id) => document.getElementById(id);
let cases = null;
let weights = null;
let index = null;
let stats = null;

const SAMPLES = [
  "بقالي ٩ أيام مستني الطلب ومحدش بيرد، رقم الطلب 48213",
  "المنتج وصل مكسور والكرتونة مضروبة، الطلب 55010",
  "عايزة أرجّع الفستان، المقاس مش مظبوط، الطلب 20114",
  "طلبت مقاس 42 وجالي 40، الطلب 76123",
  "الطلب رقم 40021 لسه مفيش أي تحديث من أسبوع",
  "الكرتونة وصلت مبلولة والمنتج جواها باظ، الطلب 93605"
];

async function boot() {
  $("status").textContent = "بتحميل الذاكرة...";
  const [c, w] = await Promise.all([
    fetch("./data/cases.json").then((r) => r.json()),
    fetch("./data/weights.json").then((r) => r.json())
  ]);
  cases = c;
  weights = w.weights;
  stats = w;
  index = indexCases(cases, weights);
  $("status").textContent = `${cases.length} حالة محفوظة • ${w.dim} وزن متعلم مرة واحدة ومجمّد (اتحرك ${w.stats.features_moved_from_1} عن الوزن المتساوي)`;
  const h = decodeURIComponent(location.hash.replace(/^#q=/, ""));
  if (location.hash.startsWith("#q=") && h) { $("msg").value = h; run(); }
  for (const s of SAMPLES) {
    const b = document.createElement("button");
    b.textContent = s.length > 42 ? s.slice(0, 42) + "…" : s;
    b.onclick = () => { $("msg").value = s; run(); };
    $("samples").appendChild(b);
  }
}

const ACT_NAMES = {
  ack: "اطمّن / اعتذار",
  explain: "اشرح الحالة",
  ask: "اطلب بيانات ناقصة",
  action: "قدّم خطوة",
  close: "اقفل / بديل"
};

function run() {
  const msg = $("msg").value.trim();
  if (!msg) { $("status").textContent = "اكتب شكوى الأول"; return; }
  const out = replyTo(msg, cases, weights);

  $("out").classList.remove("hidden");
  $("reply").textContent = out.reply;

  const SLOT = { order: "رقم الطلب", days: "عدد الأيام", item: "المنتج" };
  const filled = out.filled.map((f) => {
    const [k, v] = f.split(":");
    return `${SLOT[k] || k}: ${v}`;
  });
  $("meta").textContent = `الحالة الأساسية ${out.frame} • أقرب تشابه ${out.retrieved[0].score.toFixed(3)} • الفتحات المعبّاة: ${filled.length ? filled.join("، ") : "مفيش"}`;

  $("acts").innerHTML = out.acts.map((a) => `<li>${ACT_NAMES[a] || a} <code>${a}</code></li>`).join("");
  const s = out.signals;
  $("signals").textContent = `رقم الطلب: ${s.order || "مش موجود"} • عدد الأيام: ${s.days || "-"} • المنتج: ${s.item || "-"} • زعلان: ${s.angry ? "أيوه" : "لأ"} • بيسأل ليه/امتى: ${s.asksWhy ? "أيوه" : "لأ"}`;

  $("retrieved").innerHTML = out.retrieved.map((r, i) => {
    const width = Math.max(2, Math.round(r.score * 100));
    return `<li><span class="hit">${i + 1}. ${r.id}</span> <span class="score">${r.score.toFixed(3)}</span>
      <div class="bar"><span style="width:${width}%"></span></div>
      <span class="muted">${r.message}</span></li>`;
  }).join("");

  $("trace").textContent = JSON.stringify({
    frame: out.frame,
    plan: out.acts,
    chunks: out.chosen,
    filled: out.filled,
    learned_weights: `${stats.dim} floats, frozen ${stats.learned.trained_at.slice(0, 10)}`
  }, null, 2);
}

$("go").onclick = run;
$("clear").onclick = () => { $("msg").value = ""; $("out").classList.add("hidden"); $("status").textContent = ""; };
$("msg").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run(); });

boot();
