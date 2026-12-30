// hdc.mjs — similarity by hyperdimensional computing. No training, no fitted weights.
// One vector per message: random basis vectors for tokens and char n-grams, bound to
// position by circular shift, bundled by superposition. Similarity = cosine.
// A cleanup memory (the corpus vocabulary) snaps noisy tokens like «مكسرررر» to «مكسور».

export const DIM = 4096;

// ---- deterministic random basis (a fixed seed per feature, nothing fitted) ----
function xorshift(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x;
  };
}

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const basisCache = new Map();
export function basis(feature) {
  let v = basisCache.get(feature);
  if (v) return v;
  const rnd = xorshift(hash32(feature));
  v = new Float64Array(DIM);
  for (let i = 0; i < DIM; i++) v[i] = rnd() & 1 ? 1 : -1;
  basisCache.set(feature, v);
  return v;
}

// circular shift = position binding
function bindShift(vec, by) {
  const out = new Float64Array(DIM);
  const s = ((by % DIM) + DIM) % DIM;
  for (let i = 0; i < DIM; i++) out[(i + s) % DIM] = vec[i];
  return out;
}

export function normalize(text) {
  let s = String(text || "");
  s = s.replace(/[\u064B-\u0652\u0670\u0640]/g, "");
  s = s.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
  s = s.replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  s = s.toLowerCase();
  s = s.replace(/[^\p{L}\p{N}]+/gu, " ");
  return s.replace(/\s+/g, " ").trim();
}

// repeated letters collapse for the *basis* only («مكسرررر» and «مكسر» share a vector)
function squash(token) {
  return token.replace(/(.)\1{2,}/g, "$1");
}

export function tokenVector(token) {
  const v = new Float64Array(DIM);
  const t = squash(token);
  const w = basis("w:" + t);
  for (let i = 0; i < DIM; i++) v[i] += w[i];
  // Arabic weak letters are the usual source of spelling noise, so the consonant
  // skeleton gets its own bound role vector. No parameter is fitted here.
  const skel = t.replace(/[اوويى]/g, "");
  if (skel.length >= 2) {
    const b = basis("s:" + skel);
    for (let d = 0; d < DIM; d++) v[d] += b[d] * 0.9;
  }
  const padded = "^" + t + "$";
  for (let n = 3; n <= 4; n++) {
    for (let i = 0; i + n <= padded.length; i++) {
      const b = basis("c" + n + ":" + padded.slice(i, i + n));
      for (let d = 0; d < DIM; d++) v[d] += b[d] * 0.6;
    }
  }
  return v;
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

// ---- cleanup memory: the vocabulary of the stored cases ----
export function buildVocabulary(cases) {
  const set = new Set();
  for (const c of cases) for (const t of normalize(c.message).split(" ")) if (t.length >= 4) set.add(t);
  const vecs = new Map();
  for (const t of set) vecs.set(t, tokenVector(t));
  return { words: [...set], vecs };
}

// Cleanup memory: snap an unknown token to the nearest stored one only when the
// winner is clear (absolute floor plus a margin over the runner-up). Both numbers
// were set by looking at the scores, not fitted.
const skeleton = (t) => squash(t).replace(/[اوويى]/g, "");

export function cleanupToken(token, vocab, floor = 0.3, margin = 1.35) {
  if (vocab.vecs.has(token)) return { token, snapped: false };
  if (/\d/.test(token)) return { token, snapped: false };   // numbers are never cleaned up
  const q = tokenVector(token);
  const skel = skeleton(token);
  let best = null, bestScore = -1, second = -1;
  for (const w of vocab.words) {
    if (Math.abs(w.length - token.length) > 3) continue;
    if (skeleton(w) !== skel) continue;   // a snap may not change the word's consonant skeleton
    const s = cosine(q, vocab.vecs.get(w));
    if (s > bestScore) { second = bestScore; bestScore = s; best = w; }
    else if (s > second) second = s;
  }
  if (best && bestScore >= floor && bestScore >= second * margin) {
    return { token: best, snapped: true, score: Number(bestScore.toFixed(3)), runnerUp: Number(second.toFixed(3)) };
  }
  return { token, snapped: false, score: Number(bestScore.toFixed(3)), runnerUp: Number(second.toFixed(3)) };
}

export function encode(text, vocab) {
  const tokens = normalize(text).split(" ").filter(Boolean);
  const v = new Float64Array(DIM);
  const cleanups = [];
  tokens.forEach((tok, i) => {
    let t = tok;
    if (vocab && tok.length >= 4) {
      const c = cleanupToken(tok, vocab);
      if (c.snapped) { t = c.token; cleanups.push({ from: tok, to: c.token, score: c.score }); }
    }
    const tv = bindShift(tokenVector(t), i);
    for (let d = 0; d < DIM; d++) v[d] += tv[d];
  });
  const cleanedTokens = tokens.map((t, i) => {
    const c = cleanups.find((x) => x.from === t);
    return c ? c.to : t;
  });
  return { vector: v, tokens, cleanups, cleaned: cleanedTokens.join(" ") };
}

export function similarity(a, b) {
  return cosine(a, b);
}

export function indexCases(cases, vocab) {
  return cases.map((c) => ({ case: c, vec: encode(c.message, vocab).vector }));
}

export function retrieve(query, index, vocab, k = 6) {
  const enc = encode(query, vocab);
  const scored = index.map((e) => ({ case: e.case, score: cosine(enc.vector, e.vec) }));
  scored.sort((x, y) => y.score - x.score);
  scored.cleanups = enc.cleanups;
  scored.tokens = enc.tokens;
  return scored.slice(0, k);
}
