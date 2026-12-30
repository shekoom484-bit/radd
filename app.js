// app.js — the page: one conversation, two engines, and the delivery trace.
import { replyTo as v2 } from "./src/engine.mjs";
import { replyTo as v1 } from "./src/engine-v1.mjs";
import { replyTo as v3 } from "./src/engine-v3.mjs";
import { PROFILE } from "./src/style.mjs";

const $ = (id) => document.getElementById(id);
let cases = null, weights = null, stats = null, version = "2";
const history = [];

const SAMPLES = [
  "طلبي بقاله ٩ أيام ومفيش أي أخبار، رقم الطلب 48213",
  "الطلب وصل متأخر وكمان الشاشة مكسورة، الطلب 31245",
  "المنتج وصل مكسور ومقاسه غلط كمان، الطلب 70255",
  "عايزة أرجّع الفستان عشان مش عاجبني، الطلب 20114",
  "المنتج وصل مكسور والكرتونة مضروبة، الطلب 55010"
];

const TONE = { calm: "هادي", angry: "زعلان", escalated: "بيكرر وزعلان أكتر", thanks: "شكر / بيقفل" };

async function boot() {
  const [c, w] = await Promise.all([
    fetch("./data/cases.json").then((r) => r.json()),
    fetch("./data/weights.json").then((r) => r.json())
  ]);
  cases = c; weights = w.weights; stats = w;
  $("status").textContent = `${cases.length} حالة محفوظة • ${w.dim} وزن متعلم مرة واحدة ومجمّد`;
  for (const s of SAMPLES) {
    const b = document.createElement("button");
    b.textContent = s.length > 40 ? s.slice(0, 40) + "…" : s;
    b.onclick = () => { $("msg").value = s; send(); };
    $("samples").appendChild(b);
  }
  const hash = decodeURIComponent(location.hash.replace(/^#/, ""));
  const params = new URLSearchParams(hash);
  const v = params.get("v");
  if (v && ["1", "2", "3"].includes(v)) {
    version = v;
    for (const x of $("seg").querySelectorAll("button")) x.classList.toggle("on", x.dataset.v === v);
  }
  const q = params.get("q");
  if (q) { $("msg").value = q; send(); }
}

function bubble(role, text, note) {
  const div = document.createElement("div");
  div.className = "msg " + role;
  const who = document.createElement("span");
  who.className = "who";
  who.textContent = note || (role === "customer" ? "العميل" : "النظام");
  div.appendChild(who);
  div.appendChild(document.createTextNode(text));
  $("chat").appendChild(div);
  $("chat").scrollTop = $("chat").scrollHeight;
}

function renderState(st) {
  if (!st) return;
  $("state").innerHTML = `
    <span>الدور</span><span>${st.turn}</span>
    <span>حالة العميل</span><span>${TONE[st.tone] || st.tone}</span>
    <span>وعود اتقالت قبل كده</span><span>${st.promised && st.promised.length ? st.promised.join("، ") : "مفيش"}</span>`;
}

function renderOps(ops) {
  $("ops").innerHTML = ops && ops.length
    ? ops.map((o) => `<li>${o}</li>`).join("")
    : `<li class="muted">—</li>`;
}

function renderStyle(s) {
  if (!s) { $("style").innerHTML = `<span>—</span><span>—</span>`; return; }
  $("style").innerHTML = `
    <span>عدد الجمل</span><span>${s.sentences}</span>
    <span>عدد الكلمات</span><span>${s.words}</span>
    <span>الاعتذار</span><span>${s.apology === "opening" ? "في أول الرد" : s.apology === "middle" ? "في النص" : "مفيش"}</span>
    <span>عامية لكل ١٠٠ كلمة</span><span>${s.dialect_per_100w}</span>
    <span>كلمات تحفّظ</span><span>${s.hedges}</span>
    <span>وعود</span><span>${s.promises}</span>
    <span>بيقفل بعرض</span><span>${s.closes_with_offer ? "أيوه" : "لأ"}</span>`;
}

function renderRetrieved(list) {
  $("retrieved").innerHTML = list.map((r, i) => `
    <li><strong>${i + 1}. ${r.id}</strong> <span class="score">${r.score}</span>
      <div class="bar"><span style="width:${Math.max(3, Math.round(r.score * 100))}%"></span></div>
      <span class="muted">${r.message || r.intent}</span></li>`).join("");
}

function send() {
  const text = $("msg").value.trim();
  if (!text) return;
  $("msg").value = "";
  history.push({ role: "customer", text });
  bubble("customer", text);

  if (version === "3") {
    const out = v3(text, history, cases);
    history.push({ role: "agent", text: out.reply, intent: out.intent });
    bubble("agent", out.reply, `الإصدار ٣ • HDC • ${out.problems.map((p) => p.intent).join(" + ")}`);
    renderState(out.state);
    const ops = out.hdc.cleanups.length
      ? out.hdc.cleanups.map((c) => `تنضيف HDC: «${c.from}» ← «${c.to}» (${c.score})`).concat(out.ops)
      : out.ops;
    renderOps(ops);
    renderStyle(out.style);
    renderRetrieved(out.retrieved);
    return;
  }

  if (version === "2") {
    const out = v2(text, history, cases, weights);
    history.push({ role: "agent", text: out.reply, intent: out.intent });
    bubble("agent", out.reply, `الإصدار ٢ • ${out.problems.map((p) => p.intent).join(" + ")}`);
    renderState(out.state);
    renderOps(out.ops);
    renderStyle(out.style);
    renderRetrieved(out.retrieved);
  } else {
    const out = v1(text, cases, weights);
    history.push({ role: "agent", text: out.reply, intent: out.intent });
    bubble("agent", out.reply, `الإصدار ١ • نسخ الحالة ${out.frame}`);
    renderState({ turn: history.filter((h) => h.role === "customer").length, tone: "—", promised: [] });
    renderOps([`نسخ رد الحالة ${out.frame} كما هو مع تعبئة الفتحات`]);
    renderStyle(null);
    renderRetrieved(out.retrieved.slice(0, 5));
  }
}

$("send").onclick = send;
$("msg").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
$("reset").onclick = () => { history.length = 0; $("chat").innerHTML = ""; renderState(null); renderOps([]); renderStyle(null); renderRetrieved([]); };
$("seg").onclick = (e) => {
  const b = e.target.closest("button[data-v]");
  if (!b) return;
  version = b.dataset.v;
  for (const x of $("seg").querySelectorAll("button")) x.classList.toggle("on", x === b);
  $("status").textContent =
    version === "2" ? `الإصدار ٢ • بروفايل: ${PROFILE.name} • أوزان متعلمة`
    : version === "3" ? "الإصدار ٣ • HDC ٤٠٩٦ بُعد • صفر أوزان متعلمة"
    : "الإصدار ١ • بينسخ الرد المحفوظ";
};

boot();
