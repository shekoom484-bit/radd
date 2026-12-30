// engine.mjs — version 2.
// Content still comes from the case memory (no sentence is invented). Delivery is now
// its own layer: a fixed style profile plus a per-turn modulation from the dialogue
// state, applied by transformation — choose the stored form that fits, drop, reorder,
// merge two problems, and enforce the length budget. No weight changes at reply time.

import {
  analyze, featurize, indexCases, retrieve, normalize, ITEM_GENDER
} from "./engine-v1.mjs";
import { PROFILE, measureStyle } from "./style.mjs";

export { analyze, indexCases, retrieve, featurize, normalize, ITEM_GENDER };
export { PROFILE };

const GLUE = ["وكمان،", "وكذلك،", "وفي نفس الوقت،"]; // declared delivery glue, not content
const APOLOGY = ["أسف", "آسف", "اعتذر", "أعتذر", "حقك", "معلش"];
const EMPATHY = ["حقك", "معلش", "فاهم", "شايف"];
const ESCALATE = ["تصعيد", "شكوى", "مدير", "فرع", "مسؤول"];
const PROMISE_KINDS = {
  replace: ["بديل", "استبدال"],
  refund: ["استرجاع", "مبلغ", "فلوس", "قيمته", "بترجعلك", "ترجعلك", "نرجّع"],
  pickup: ["مندوب", "استلام"],
  shipping: ["شحنة", "تتبع"],
  complaint: ["شكوى", "تصعيد"]
};
const SITUATION = ["هديه", "هدية", "عيد", "فرح", "عرس", "سفر", "امتحان", "مقابله", "مقابلة", "عزومه", "عزومة"];
// a reply may not describe a problem the customer did not raise
const PROBLEM_WORDS = {
  late: { words: ["تأخير", "اتأخر", "متأخر"], intents: ["late_shipping"] },
  damage: { words: ["مكسور", "الكسر", "مشروخ", "تالف", "متضرر"], intents: ["damaged_item"] },
  size: { words: ["مقاس"], intents: ["wrong_item", "return_request"] },
  color: { words: ["لون"], intents: ["wrong_item"] }
};
const CUES = {
  late_shipping: ["متاخر", "متأخر", "اتاخر", "اتأخر", "مجاش", "لسه", "مستني", "مستنيه", "اسبوع", "أسبوع", "ايام", "أيام", "شحنه", "شحنة", "توصلك", "اخبار", "أخبار", "تحديث", "فين طلبي", "ميعاد"],
  return_request: ["ارجع", "أرجع", "ارجاع", "إرجاع", "استرجاع", "رجعت", "ترجيع", "مرتجع"],
  damaged_item: ["مكسور", "اتكسر", "تالف", "متضرر", "باظ", "مشروخ", "مقطوع", "مبلول", "مضروب", "خربان"],
  wrong_item: ["غلط", "مقاس", "لون", "مختلف", "مش زي", "غير اللي", "بدل", "جالي", "وصلني"]
};

const words = (t) => String(t).trim().split(/\s+/).filter(Boolean);
const asciiDigits = (t) => String(t).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
const norm = (t) => normalize(t);
const sentences = (t) => String(t).split(/(?<=[.!؟])\s+/).map((s) => s.trim()).filter(Boolean);

function promiseKinds(text) {
  const t = String(text);
  return Object.entries(PROMISE_KINDS)
    .filter(([, keys]) => keys.some((k) => t.includes(k)))
    .map(([k]) => k);
}

// ---------------------------------------------------------------- content layer

function styleFit(act, chunk, state) {
  const m = measureStyle(chunk);
  let s = 0;
  // a stored sentence may not import a situation the customer never mentioned
  const msg = state.message || "";
  const imported = SITUATION.filter((w) => chunk.includes(w) && !msg.includes(w));
  if (imported.length) s -= 0.25;
  if (act === "ack" || act === "explain") {
    for (const g of Object.values(PROBLEM_WORDS)) {
      const raised = (state.problemIntents || []).some((i) => g.intents.includes(i));
      const claimed = g.words.some((w) => chunk.includes(w));
      if (claimed && !raised) s -= 0.45;
    }
  }
  if (act === "ack") {
    if (APOLOGY.some((w) => chunk.includes(w))) s += 0.05;
    if (m.words <= 12) s += 0.02;
    const empath = EMPATHY.some((w) => chunk.includes(w));
    if (state.tone === "calm" && chunk.includes("حقك")) s -= 0.14; // "حقك عليّا" to a calm customer reads as theatre
    else if (state.tone === "calm" && empath) s -= 0.05;
    if (state.tone !== "calm" && empath) s += 0.07;
  }
  if (act === "explain") {
    if (m.words <= 18) s += 0.05;            // one reason, one clause
    if (m.words > 26) s -= 0.05;             // a paragraph reads as an excuse
    if (m.sentences > 1) s -= 0.03;
  }
  if (act === "action") {
    const kinds = promiseKinds(chunk);
    if (kinds.length === 1) s += 0.04;       // exactly one promise
    if (kinds.length > 2) s -= 0.03;
    if (state.tone === "escalated") {
      const fresh = kinds.filter((k) => !state.promised.includes(k));
      if (fresh.length) s += 0.08;
      else s -= 0.25;                        // promising the same thing again is not an answer
      if (ESCALATE.some((w) => chunk.includes(w))) s += 0.1;
    }
  }
  if (act === "close") {
    if (m.closes_with_offer) s += 0.05;
    if (m.words <= 18) s += 0.02;
    const extra = promiseKinds(chunk).filter((k) => !state.allowedPromises.includes(k));
    if (extra.length) s -= 0.2;   // delivery may not add a promise content never made
    if (state.actionText) s += 0.12 * jaccard(chunk, state.actionText); // closing must belong to this reply
  }
  return s;
}

// Relevance filters, then the profile decides the form.
// ack and close are delivery (no facts in them), so the profile picks first.
// explain and action carry facts, so relevance picks first and the profile breaks ties.
function claimsUnraised(chunk, act, state) {
  if (act !== "ack" && act !== "explain") return false;
  const raised = state.problemIntents || [];
  return Object.values(PROBLEM_WORDS).some(
    (g) => g.words.some((w) => chunk.includes(w)) && !g.intents.some((i) => raised.includes(i))
  );
}

function choose(act, pool, state, styleFirst) {
  const candidates = pool
    .filter((r) => r.case.chunks[act])
    .filter((r) => {
      // a chunk may only name an order number the customer gave or the case's own,
      // which gets substituted for it
      const nums = asciiDigits(r.case.chunks[act]).match(/\d{4,}/g) || [];
      return nums.every((d) => !d || d === r.case.slots.order);
    })
    .map((r) => ({
      act,
      case: r.case.id,
      chunk: r.case.chunks[act],
      slots: r.case.slots,
      intent: r.case.intent,
      relevance: r.score,
      fit: styleFit(act, r.case.chunks[act], state)
    }));
  if (!candidates.length) return null;
  // hard rule: never describe a problem the customer did not raise, if an alternative exists
  const clean = candidates.filter((c) => !claimsUnraised(c.chunk, act, state));
  const usable = clean.length ? clean : candidates;
  const best = Math.max(...usable.map((c) => c.relevance));
  const band = usable.filter((c) => c.relevance >= best * (styleFirst ? 0.82 : 0.96));
  const pick = band.reduce((a, b) => {
    const ka = styleFirst ? a.fit * 10 + a.relevance : a.relevance * 10 + a.fit;
    const kb = styleFirst ? b.fit * 10 + b.relevance : b.relevance * 10 + b.fit;
    return kb > ka ? b : a;
  });
  return pick;
}

// Routing: which stored cases talk about this problem? Cue words decide first,
// weighted by how rare they are in the memory (a plain inverse document frequency
// over the 64 messages, computed at load time, not a learned parameter).
function cueIdf(cases, intent, query) {
  const cues = CUES[intent] || [];
  const N = cases.length;
  const weight = (cue) => {
    const df = cases.filter((c) => norm(c.message).includes(norm(cue))).length || 1;
    return Math.log(N / df);
  };
  const q = norm(query);
  return cases
    .filter((c) => c.intent === intent)
    .map((c) => {
      const m = norm(c.message);
      let sc = 0;
      for (const cue of cues) if (q.includes(norm(cue)) && m.includes(norm(cue))) sc += weight(cue);
      return { case: c, cueScore: sc };
    });
}

// Each problem gets its own content, retrieved with the clause that named it.
function contentFor(intent, query, index, weights, state, cases, R = { retrieve }) {
  const sim = new Map(R.retrieve(query, index, weights, 64).map((r) => [r.case.id, r.score]));
  const expanded = query + " " + (CUES[intent] || []).slice(0, 14).join(" ");
  const simExpanded = new Map(R.retrieve(expanded, index, weights, 64).map((r) => [r.case.id, r.score]));
  const ranked = cueIdf(cases, intent, query)
    .map((row) => ({
      case: row.case,
      score: row.cueScore + (sim.get(row.case.id) || 0) * 0.4 + (simExpanded.get(row.case.id) || 0) * 0.6
    }))
    .sort((a, b) => b.score - a.score);
  const all = ranked.slice(0, 6);
  const pool = all.length ? all : R.retrieve(query, index, weights, 6);
  const acts = {};
  const action = choose("action", pool, state, false);
  if (action) acts.action = action;
  const scoped = {
    ...state,
    allowedPromises: action ? promiseKinds(action.chunk) : [],
    actionText: action ? action.chunk : ""
  };
  acts.ack = choose("ack", pool, scoped, true);
  acts.explain = choose("explain", pool, scoped, false);
  acts.close = choose("close", pool, scoped, true);
  // the closing should belong to the same case as the promise it closes
  if (action) {
    const same = pool.find((r) => r.case.id === action.case && r.case.chunks.close);
    if (same && acts.close) {
      const coherent = measureStyle(same.case.chunks.close).closes_with_offer;
      if (coherent) {
        acts.close = {
          act: "close", case: same.case.id, chunk: same.case.chunks.close,
          slots: same.case.slots, intent: same.case.intent, relevance: same.score, fit: 0
        };
      }
    }
  }
  for (const k of Object.keys(acts)) if (!acts[k]) delete acts[k];
  return { intent, acts, retrieved: pool.map((r) => ({ id: r.case.id, score: Number(r.score.toFixed(3)), intent: r.case.intent })) };
}

export function detectProblems(message, index, weights, R = { retrieve }) {
  const normed = norm(message);
  const segments = String(message)
    .split(/\s*[،.!؟]\s*|\s+(?:وكمان|و كمان|وبعدين|كمان)\s+/)
    .map((x) => x.trim())
    .filter((x) => words(x).length >= 1);

  const scored = [];
  for (const [intent, cues] of Object.entries(CUES)) {
    const hits = cues.filter((c) => normed.includes(norm(c)));
    if (!hits.length) continue;
    // the query for this problem is the segment that carries its own words,
    // not the whole message, so one complaint cannot drown the other
    let bestSeg = message;
    let bestHit = 0;
    for (const seg of segments) {
      const n = cues.filter((c) => norm(seg).includes(norm(c))).length;
      if (n > bestHit) { bestHit = n; bestSeg = seg; }
    }
    const top = R.retrieve(bestSeg, index, weights, 40).filter((r) => r.case.intent === intent)[0];
    if (!top) continue;
    scored.push({ intent, score: top.score + 0.02 * hits.length, cues: hits, query: bestSeg });
  }
  const full = R.retrieve(message, index, weights, 6);
  if (!scored.length) {
    return { problems: [{ intent: full[0].case.intent, score: full[0].score, cues: [], query: message }], top: full };
  }
  scored.sort((a, b) => b.score - a.score);
  // a second problem is only merged when the customer actually joined two complaints;
  // otherwise one complaint with a stray cue word would be answered twice
  const joined = /وكمان|و كمان|(^|[\s،])كمان($|[\s،.!؟])|وبعدين|و بعدين/.test(message);
  return { problems: scored.slice(0, joined ? 2 : 1), top: full };
}

// ---------------------------------------------------------------- dialogue state

export function dialogueState(history, signals, intent) {
  const customerTurns = history.filter((h) => h.role === "customer");
  const agentTurns = history.filter((h) => h.role === "agent");
  const last = customerTurns[customerTurns.length - 1] || { text: "" };
  const t = String(last.text);
  const thanks = /شكرا|شكراً|تسلم|جزاك|ماشي|تمام/.test(t);
  const repeat = agentTurns.some((h) => h.intent === intent);
  const pressing = /اكتر|أكتر|تاني|محدش|مفيش رد|كلمتكم|بصراحه|بصراحة|حرام|اسبوعين|أسبوعين|زهقت/.test(t);
  const promised = [];
  for (const h of agentTurns) {
    for (const s of sentences(h.text || "")) {
      if (/^(لو|وانت لو)/.test(s)) continue; // an offer, not a promise
      for (const k of promiseKinds(s)) if (!promised.includes(k)) promised.push(k);
    }
  }
  let tone = "calm";
  if (thanks) tone = "thanks";
  else if (customerTurns.length >= 2 && (repeat || pressing || signals.angry)) tone = "escalated";
  else if (signals.angry || pressing) tone = "angry";
  return { turn: customerTurns.length, tone, repeat, promised, previous_replies: agentTurns.length };
}

// ---------------------------------------------------------------- delivery layer

// Arabic coordination: a trailing clause that starts with "و" is an independent
// clause, so it can be dropped without breaking the sentence. A clause that starts
// with لأن / علشان / بس / فـ is subordinate, so it is never dropped.
function trimCoordination(text) {
  const parts = String(text).split(/\s*،\s*/);
  if (parts.length < 2) return { text, dropped: false };
  let end = parts.length;
  while (end > 1 && /^و/.test(parts[end - 1].trim())) end--;
  if (end === parts.length) return { text, dropped: false };
  return { text: parts.slice(0, end).join("، ") + (/[.!؟]$/.test(parts[end - 1]) ? "" : "."), dropped: true };
}

// The voice: one address form per reply, not one per sentence.
function onceAddressForm(text) {
  let seen = false;
  return String(text)
    .split(/(?<=[.!؟])\s+/)
    .map((s) => {
      if (!s.includes("يا فندم")) return s;
      if (!seen) { seen = true; return s; }
      return s.replace(/\s*،?\s*يا فندم/g, "").replace(/^\s*،\s*/, "");
    })
    .join(" ");
}

function applySlots(chunk, act, signals) {
  let out = chunk;
  const item = act.slots.item || "";
  if (item && signals.item && ITEM_GENDER[item] === signals.itemGender) out = out.split(item).join(signals.item);
  if (signals.order && act.slots.order) out = out.split(act.slots.order).join(signals.order);
  if (signals.days && act.slots.days) out = out.split(act.slots.days).join(signals.days);
  return out;
}

function jaccard(a, b) {
  const A = new Set(words(norm(a))), B = new Set(words(norm(b)));
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter || 1);
}

export function deliver(contents, state, signals, profile = PROFILE) {
  const ops = [];
  const parts = [];
  const budget = profile.max_words + (contents.length > 1 ? 25 : 0);
  const first = contents[0];

  if (state.tone === "thanks") {
    const close = first.acts.close;
    if (close) {
      parts.push(applySlots(close.chunk, close, signals));
      ops.push("شكر: سطر واحد بدون وعد جديد");
    }
    return { text: parts.join(" "), ops };
  }

  if (first.acts.ack) {
    parts.push(applySlots(first.acts.ack.chunk, first.acts.ack, signals));
    ops.push(
      state.tone === "escalated"
        ? "افتتاح قصير يعترف بالمشكلة، والاعتذار محفوظ"
        : "الاعتذار في أول الرد"
    );
  }

  let pendingGlue = "";
  const push = (text) => {
    if (pendingGlue) { parts.push(pendingGlue + " " + text); pendingGlue = ""; }
    else parts.push(text);
  };

  for (let i = 0; i < contents.length; i++) {
    const c = contents[i];
    if (i > 0) {
      pendingGlue = GLUE[(i - 1) % GLUE.length];
      ops.push("ضم المشكلة التانية برابط ثابت");
    }
    if (c.acts.explain && i > 0) ops.push("المشكلة التانية: بدون شرح، السبب مش معروف");
    else if (c.acts.explain) {
      if (state.tone === "escalated") ops.push("شرح: اتشال، العميل سمعه قبل كده");
      else if (words(parts.join(" ")).length + words(c.acts.explain.chunk).length > budget) ops.push("شرح: اتشال، الرد طال عن المسموح");
      else {
        const trimmed = trimCoordination(applySlots(c.acts.explain.chunk, c.acts.explain, signals));
        push(trimmed.text);
        ops.push(trimmed.dropped ? "شرح: شيلنا الجملة الموصولة الزيادة (سبب واحد)" : "شرح: أقصر سبب محفوظ");
      }
    }
    if (c.acts.action) { push(applySlots(c.acts.action.chunk, c.acts.action, signals)); ops.push("وعد واحد محدد"); }
  }

  if (first.acts.close) {
    const close = applySlots(first.acts.close.chunk, first.acts.close, signals);
    const overBudget = words(parts.join(" ")).length + words(close).length > budget;
    const redundant = parts.some((p) => jaccard(p, close) > 0.55);
    if (overBudget) ops.push("قفلة: اتشالت، الرد طال عن المسموح");
    else if (redundant) ops.push("قفلة: اتشالت، كانت بتكرر جملة");
    else { parts.push(close); ops.push("قفلة بعرض"); }
  }

  const text = parts
    .map((p) => p.replace(/\s+([،.!؟])/g, "$1").replace(/[.،]\s*$/, "").trim())
    .filter(Boolean)
    .join(". ") + ".";

  return { text: onceAddressForm(text), ops };
}

// ---------------------------------------------------------------- full turn

function fillSlots(text, signals, ops) {
  const kept = sentences(text).filter((s) => {
    const nums = asciiDigits(s).match(/\d{4,}/g) || [];
    return nums.every((d) => d === signals.order);
  });
  if (kept.length < sentences(text).length) ops.push("حماية: شيلنا جملة فيها رقم طلب مالوش علاقة");
  return kept.join(" ").replace(/\s+/g, " ").trim();
}

export function replyTo(message, history, cases, weights, opts = {}) {
  const R = opts.retriever || { indexCases, retrieve };
  const index = R.indexCases(cases, weights);
  const working = opts.analysisText || message;   // a retriever may hand back a cleaned copy
  const signals = analyze(working);
  const { problems, top } = detectProblems(working, index, weights, R);
  const intent = problems[0].intent;
  const state = {
    ...dialogueState(history, signals, intent),
    message: working,
    problemIntents: problems.map((p) => p.intent)
  };
  const contents = problems.map((p) => contentFor(p.intent, p.query, index, weights, state, cases, R));
  const delivered = deliver(contents, state, signals);
  const text = fillSlots(delivered.text, signals, delivered.ops);

  return {
    reply: text,
    intent,
    problems: problems.map((p) => ({ intent: p.intent, score: Number(p.score.toFixed(3)), cues: p.cues })),
    state,
    ops: delivered.ops,
    filled: [
      signals.order ? "order:" + signals.order : "",
      signals.days ? "days:" + signals.days : "",
      signals.item ? "item:" + signals.item : ""
    ].filter(Boolean),
    style: measureStyle(text),
    sources: contents.map((c) => ({
      intent: c.intent,
      acts: Object.fromEntries(Object.entries(c.acts).map(([k, v]) => [k, { case: v.case, chunk: v.chunk }]))
    })),
    retrieved: top.map((r) => ({ id: r.case.id, score: Number(r.score.toFixed(3)), intent: r.case.intent, message: r.case.message })),
    signals
  };
}
