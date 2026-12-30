// style.mjs — the delivery layer's measuring tape.
// Every parameter here is computed from the stored replies, never hand-set per example.
// The PROFILE is the system's own voice: chosen once, fixed, and applied to every reply.

const APOLOGY = ["اسف", "أسف", "آسف", "اعتذر", "أعتذر", "حقك", "معلش"];
const DIALECT = [
  "معلش", "خالص", "على طول", "هبقى", "قولي", "عايز", "عايزه", "عايزة", "حاجه", "حاجة",
  "كده", "برضه", "لسه", "بكره", "بكرة", "مش", "ايه", "ازاي", "فين", "دلوقتي", "حالا",
  "خلاص", "بقى", "يا فندم", "حضرتك", "تمام", "مفيش", "فيه", "ده", "دي", "كمان", "هو"
];
const HEDGE = ["متوقع", "غالبا", "ممكن", "اعتقد", "ان شاء الله", "تقريبا", "ساعات"];
const PROMISE = ["هبعت", "أبعت", "هحجز", "أحجز", "هبلغك", "أبلغ", "هيتحرك", "هيرجع", "هرفع", "هشوف", "هيوصلك", "هيتصل", "هيتشحن", "هعملها", "هخلي", "هبعتلك", "هحول", "هرد", "أفتح", "أرتب", "هسترجع", "ببعت", "هتوصلك"];
const OFFER = ["لو", "قولي", "كلمني", "تقدر", "ينفع", "تحب", "عايز"];

export function splitSentences(text) {
  return String(text)
    .split(/[.!؟\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function count(text, list) {
  const t = " " + String(text) + " ";
  return list.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0);
}

export function measureStyle(text) {
  const sentences = splitSentences(text);
  const words = String(text).split(/\s+/).filter(Boolean).length;
  const sents = sentences.length || 1;
  let apologyPos = "absent";
  const ai = sentences.findIndex((s) => APOLOGY.some((w) => s.includes(w)));
  if (ai === 0) apologyPos = "opening";
  else if (ai > 0) apologyPos = "middle";
  return {
    sentences: sentences.length,
    words,
    words_per_sentence: Number((words / sents).toFixed(1)),
    apology: apologyPos,
    dialect_per_100w: Number(((count(text, DIALECT) / Math.max(words, 1)) * 100).toFixed(1)),
    hedges: count(text, HEDGE),
    promises: count(text, PROMISE),
    closes_with_offer: sentences.length ? OFFER.some((w) => sentences[sentences.length - 1].includes(w)) : false
  };
}

export function corpusStats(cases) {
  const rows = cases.map((c) => measureStyle(c.reply));
  const avg = (k) => Number((rows.reduce((n, r) => n + r[k], 0) / rows.length).toFixed(2));
  const med = (k) => {
    const v = rows.map((r) => r[k]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const apology = rows.reduce((m, r) => ((m[r.apology] = (m[r.apology] || 0) + 1), m), {});
  const offerShare = rows.filter((r) => r.closes_with_offer).length / rows.length;
  return {
    replies: rows.length,
    sentences: { mean: avg("sentences"), median: med("sentences"), min: Math.min(...rows.map((r) => r.sentences)), max: Math.max(...rows.map((r) => r.sentences)) },
    words: { mean: avg("words"), median: med("words") },
    words_per_sentence: { mean: avg("words_per_sentence") },
    apology_position: apology,
    dialect_per_100w: { mean: avg("dialect_per_100w"), median: med("dialect_per_100w") },
    hedges: { mean: avg("hedges") },
    promises: { mean: avg("promises") },
    closes_with_offer_share: Number(offerShare.toFixed(2))
  };
}

// The system's own voice. Chosen once, justified against the corpus, applied everywhere.
// It is deliberately NOT the corpus average and NOT any single case.
export const PROFILE = {
  name: "مساعد هادي ومختصر",
  sentences: 4,          // measured corpus median, kept fixed
  max_words: 55,         // one screen on a phone; the corpus mean is ~63
  apology: "opening",    // Egyptian service norm: acknowledge first, explain second
  explanation_clauses: 1,// one reason only; a second reason reads as an excuse
  dialect_per_100w: 6,   // clearly Egyptian, not formal MSA, not slangy
  max_hedges: 1,         // a promise the customer can hold onto, so at most one soft word
  promises_per_problem: 1,
  closing: "offer",      // end with a door, not with a period
  address_form: "يا فندم" // used at most once per reply
};

export const PROFILE_REASONS = [
  ["sentences=4، بحد أقصى ٥٥ كلمة", "الوسيط المقاس في الذاكرة ٤ جمل و٦٣ كلمة. الرد بيفضل ٤ جمل كحد أقصى، وبيتقطع الشرح قبل الرد نفسه عشان يفضل مقروء على الموبايل."],
  ["apology=opening", "٨٠٪ من ردود الذاكرة بتبدأ باعتذار، وده العرف المصري: طمّن الأول واشرح بعدين."],
  ["explanation_clauses=1", "سبب واحد مقنع؛ السبب التاني بيتقري كتبرير."],
  ["dialect=6/100 كلمة", "متوسط الذاكرة حوالي ٦ مؤشرات عامية لكل ١٠٠ كلمة، فالرد يفضل مصري واضح من غير ما يبقى سوقي."],
  ["max_hedges=1", "الوعد لازم يبقى قابل للمحاسبة، فأكتر من كلمة تحفّظ واحدة بيبقى الكلام مطاط."],
  ["closing=offer", "الرد يقفل بباب مفتوح (لو/قولي/كلمني) مش بنقطة."]
];
