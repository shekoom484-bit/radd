// engine-v1.mjs — version 1, kept frozen for side-by-side comparison.
// Frozen parts: normalizer, feature hashing, planner, realizer, slot filler.
// Learned part: the weight vector in data/weights.json (trained once by src/train.mjs).
// Nothing here updates any weight. Adding a case = appending to data/cases.json.

export const FEATURE_DIM = 2048;
export const HASH_SEED = 2166136261;

export const ACT_ORDER = ["ack", "explain", "ask", "action", "close"];

export const ITEM_GENDER = {
  "العباية": "f", "التيشيرت": "m", "الشنطة": "f", "الساعة": "f", "الكوباية": "f",
  "الطبق": "m", "الجهاز": "m", "الشاحن": "m", "البنطلون": "m", "الكاب": "m",
  "الحزام": "m", "الزيت": "m", "العبوة": "f", "القميص": "m", "الحلة": "f",
  "السماعة": "f", "الجزمة": "f", "الفستان": "m", "البلوزة": "f", "الطقم": "m",
  "المرتبة": "f", "البطانية": "f", "الحقيبة": "f", "المفرش": "m"
};

const ANGRY = ["حرام", "استهبال", "زهقت", "مش معقول", "حقك", "مقبول", "تعبان", "زعلان", "مش هقبل", "كل مرة", "شهر"];
const WHY = ["ليه", "لماذا", "امتى", "ازاي", "إزاي", "ممكن توضح", "مش فاهم"];
const REFUND = ["فلوس", "استرجاع", "ارجعولي", "أرجّعولي", "مبلغ", "استرداد"];
const REPLACE = ["بديل", "استبدال", "ابدل", "أبدل", "بدل"];

export function normalize(text) {
  let s = String(text || "");
  s = s.replace(/[\u064B-\u0652\u0670\u0640]/g, ""); // tashkeel + tatweel
  s = s.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
  s = s.replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  s = s.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  s = s.toLowerCase();
  s = s.replace(/[^\p{L}\p{N}]+/gu, " ");
  return s.replace(/\s+/g, " ").trim();
}

export function hash32(str) {
  let h = HASH_SEED >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function bump(vec, feature, amount) {
  const h = hash32(feature);
  const idx = h % FEATURE_DIM;
  const sign = (h >>> 31) & 1 ? -1 : 1;
  vec[idx] += sign * amount;
}

// Sublinear term frequency over word unigrams + character 3/4-grams.
export function featurize(text) {
  const vec = new Float64Array(FEATURE_DIM);
  const counts = new Map();
  const norm = normalize(text);
  if (!norm) return vec;
  for (const tok of norm.split(" ")) {
    counts.set("w:" + tok, (counts.get("w:" + tok) || 0) + 1);
    const padded = "^" + tok + "$";
    for (let n = 3; n <= 4; n++) {
      for (let i = 0; i + n <= padded.length; i++) {
        const g = "c" + n + ":" + padded.slice(i, i + n);
        counts.set(g, (counts.get(g) || 0) + 1);
      }
    }
  }
  for (const [f, c] of counts) bump(vec, f, 1 + Math.log(c));
  return vec;
}

// Learned diagonal metric. weights[i] >= 0, so this is a valid inner product.
export function similarity(a, b, weights) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < FEATURE_DIM; i++) {
    const w = weights[i];
    if (w === 0) continue;
    const x = a[i], y = b[i];
    if (x !== 0 && y !== 0) dot += w * x * y;
    if (x !== 0) na += w * x * x;
    if (y !== 0) nb += w * y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

export function indexCases(cases, weights) {
  return cases.map((c) => ({ case: c, vec: featurize(c.message) }));
}

export function retrieve(query, index, weights, k = 5) {
  const qv = featurize(query);
  const scored = index.map((entry) => ({
    case: entry.case,
    score: similarity(qv, entry.vec, weights)
  }));
  scored.sort((x, y) => y.score - x.score);
  return scored.slice(0, k);
}

// ---- frozen signal extraction (rules, no learning) ----
export function analyze(message) {
  const norm = normalize(message);
  const digitGroups = (String(message).match(/[0-9\u0660-\u0669]{4,}/g) || []).map((d) =>
    d.replace(/[\u0660-\u0669]/g, (x) => String(x.charCodeAt(0) - 0x0660))
  );
  const daysMatch = norm.match(/(\d+)\s*(يوم|ايام|يومين)/) || norm.match(/(\d+)\s*(يوم|ايام)/);
  let item = "";
  for (const name of Object.keys(ITEM_GENDER)) {
    const stem = normalize(name).replace(/^ال/, "");
    if (stem.length > 2 && norm.includes(stem)) { item = name; break; }
  }
  return {
    order: digitGroups[0] || "",
    orderCount: digitGroups.length,
    days: daysMatch ? daysMatch[1] : "",
    item,
    itemGender: item ? ITEM_GENDER[item] : "",
    angry: ANGRY.some((w) => norm.includes(normalize(w))),
    asksWhy: WHY.some((w) => norm.includes(normalize(w))),
    wantsRefund: REFUND.some((w) => norm.includes(normalize(w))),
    wantsReplace: REPLACE.some((w) => norm.includes(normalize(w))),
    words: norm.split(" ").filter(Boolean).length
  };
}

// ---- planner: decides what the reply must accomplish ----
export function plan(intent, signals, retrieved) {
  const acts = ["ack"];
  const hasAsk = retrieved.some((r) => r.case.chunks.ask);
  const hasExplain = retrieved.some((r) => r.case.chunks.explain);
  const hasAction = retrieved.some((r) => r.case.chunks.action);
  const hasClose = retrieved.some((r) => r.case.chunks.close);

  if (!signals.order && hasAsk) {
    acts.push("ask");
  } else {
    if (hasExplain) acts.push("explain");
    if (hasAction) acts.push("action");
  }
  if (hasClose) acts.push("close");
  return acts;
}

// ---- realizer: stored chunks + slot filling ----
const APOLOGY = ["اسف", "أسف", "اعتذر", "أعتذر", "حقك", "معلش"];

function asciiDigits(text) {
  return String(text)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

// 4+ digit runs are treated as order numbers: a reply may only state one the
// customer actually gave.
function longNumbers(text) {
  return asciiDigits(text).match(/\d{4,}/g) || [];
}

function frameRank(r, acts, signals) {
  const present = acts.filter((a) => r.case.chunks[a]).length;
  const safe = acts.every((a) =>
    longNumbers(r.case.chunks[a] || "").every(
      (d) => signals.order && (d === signals.order || d === r.case.slots.order)
    )
  );
  const carriesOrder = signals.order ? (r.case.slots.order ? 1 : 0) : 1;
  const caseItem = r.case.slots.item || "";
  const itemOk = !caseItem || !signals.item || ITEM_GENDER[caseItem] === signals.itemGender;
  return [present, safe ? 1 : 0, carriesOrder, itemOk ? 1 : 0, r.score];
}

function better(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export function realize(acts, retrieved, signals, query) {
  const topIntent = retrieved[0].case.intent;
  const pool = retrieved.filter((r) => r.case.intent === topIntent);
  const used = pool.length ? pool : retrieved;

  // one case is the frame: the retrieved case that can carry the most of the plan,
  // never one that would make the reply state an order number the customer did not give
  let frame = used[0];
  let bestRank = frameRank(frame, acts, signals);
  for (const r of used.slice(1)) {
    const rank = frameRank(r, acts, signals);
    if (better(rank, bestRank)) { frame = r; bestRank = rank; }
  }
  const ranked = [frame, ...used.filter((r) => r !== frame)];

  const chosen = [];
  const seen = new Set();
  for (const act of acts) {
    let pick = null;
    if (frame.case.chunks[act]) pick = { act, caseId: frame.case.id, chunk: frame.case.chunks[act] };
    else {
      for (const r of ranked) {
        if (r.case.chunks[act]) { pick = { act, caseId: r.case.id, chunk: r.case.chunks[act] }; break; }
      }
    }
    if (!pick) continue;
    const bad = longNumbers(pick.chunk).filter(
      (d) => !(signals.order && (d === signals.order || d === frame.case.slots.order))
    );
    if (bad.length) continue; // never state an order number the customer did not give
    if (seen.has(pick.chunk)) continue;
    seen.add(pick.chunk);
    chosen.push(pick);
  }

  const filled = [];
  const frameItem = frame.case.slots.item || "";
  const frameGender = frameItem ? ITEM_GENDER[frameItem] : "";
  let text = chosen
    .map((c) => {
      let chunk = c.chunk;
      if (frameItem && signals.item && frameGender && frameGender === signals.itemGender) {
        chunk = chunk.split(frameItem).join(signals.item);
        if (!filled.includes("item:" + signals.item)) filled.push("item:" + signals.item);
      }
      if (signals.order && frame.case.slots.order) {
        chunk = chunk.split(frame.case.slots.order).join(signals.order);
        if (!filled.includes("order:" + signals.order)) filled.push("order:" + signals.order);
      }
      if (signals.days && frame.case.slots.days) {
        chunk = chunk.split(frame.case.slots.days).join(signals.days);
        if (!filled.includes("days:" + signals.days)) filled.push("days:" + signals.days);
      }
      return chunk;
    })
    .join(" ");

  text = text.replace(/\s+/g, " ").replace(/\s([،.!؟])/g, "$1").trim();

  return {
    text,
    frame: frame.case.id,
    chosen: chosen.map(({ act, caseId, chunk }) => ({ act, caseId, chunk })),
    filled
  };
}

export function replyTo(message, cases, weights) {
  const index = indexCases(cases, weights);
  const retrieved = retrieve(message, index, weights, 6);
  const signals = analyze(message);
  const intent = retrieved[0].case.intent;
  const acts = plan(intent, signals, retrieved);
  const realization = realize(acts, retrieved, signals, message);
  return {
    reply: realization.text,
    frame: realization.frame,
    intent,
    acts,
    filled: realization.filled,
    chosen: realization.chosen,
    retrieved: retrieved.map((r) => ({ id: r.case.id, intent: r.case.intent, score: Number(r.score.toFixed(4)), message: r.case.message })),
    signals
  };
}
