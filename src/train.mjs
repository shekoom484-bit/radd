// train.mjs — the only learned component.
// Learns a diagonal metric over hashed n-gram features by pairwise logistic
// regression: pairs from the same intent are positive, different intents negative.
// Weights are projected to >= 0 so the score stays a real inner product.
// Output: data/weights.json — frozen after this run.

import { readFileSync, writeFileSync } from "node:fs";
import { featurize, hash32, FEATURE_DIM, normalize } from "../src/engine.mjs";

const cases = JSON.parse(readFileSync(new URL("../data/cases.json", import.meta.url), "utf8"));
const vecs = cases.map((c) => featurize(c.message));

// feature index -> readable name, for reporting only
const nameOf = new Array(FEATURE_DIM).fill("");
const featureStrings = [];
for (const c of cases) {
  const norm = normalize(c.message);
  const counts = new Map();
  for (const tok of norm.split(" ")) {
    counts.set("w:" + tok, 1);
    const p = "^" + tok + "$";
    for (let n = 3; n <= 4; n++)
      for (let i = 0; i + n <= p.length; i++) counts.set("c" + n + ":" + p.slice(i, i + n), 1);
  }
  for (const f of counts.keys()) featureStrings.push(f);
}
for (const f of featureStrings) {
  const idx = hash32(f) % FEATURE_DIM;
  const cur = nameOf[idx];
  if (!cur || (f.startsWith("w:") && !cur.startsWith("w:")) || f.length < cur.length) nameOf[idx] = f;
}

// ---- pairs ----
const pairs = [];
for (let i = 0; i < cases.length; i++) {
  for (let j = i + 1; j < cases.length; j++) {
    pairs.push({ i, j, y: cases[i].intent === cases[j].intent ? 1 : 0 });
  }
}

let seed = 7;
const rand = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

// ---- train ----
const D = FEATURE_DIM;
const w = new Float64Array(D).fill(1);
const LR = 0.05, L2 = 1e-4, EPOCHS = 30;
const idxPairs = pairs.map((p) => p);

for (let epoch = 0; epoch < EPOCHS; epoch++) {
  for (let k = idxPairs.length - 1; k > 0; k--) {
    const r = Math.floor(rand() * (k + 1));
    [idxPairs[k], idxPairs[r]] = [idxPairs[r], idxPairs[k]];
  }
  let loss = 0;
  for (const { i, j, y } of idxPairs) {
    const a = vecs[i], b = vecs[j];
    let s = 0;
    for (let d = 0; d < D; d++) if (a[d] !== 0 && b[d] !== 0) s += w[d] * a[d] * b[d];
    const p = 1 / (1 + Math.exp(-s));
    const g = p - y;
    loss += -(y ? Math.log(Math.max(p, 1e-9)) : Math.log(Math.max(1 - p, 1e-9)));
    const step = LR * g;
    for (let d = 0; d < D; d++) {
      const prod = a[d] * b[d];
      if (prod === 0) continue;
      w[d] = Math.max(0.02, w[d] - step * prod - LR * L2 * (w[d] - 1));
    }
  }
  if (epoch % 10 === 0 || epoch === EPOCHS - 1)
    console.log(`epoch ${epoch} loss ${(loss / pairs.length).toFixed(4)}`);
}

// ---- pair accuracy, measured with the same normalized similarity used at inference ----
let correct = 0;
for (const { i, j, y } of pairs) {
  const a = vecs[i], b = vecs[j];
  let dot = 0, na = 0, nb = 0;
  for (let d = 0; d < D; d++) {
    if (a[d] !== 0 && b[d] !== 0) dot += w[d] * a[d] * b[d];
    if (a[d] !== 0) na += w[d] * a[d] * a[d];
    if (b[d] !== 0) nb += w[d] * b[d] * b[d];
  }
  const s = dot / Math.sqrt(na * nb);
  if ((s > 0.08 ? 1 : 0) === y) correct++;
}

// ---- corpus leave-one-out retrieval accuracy (sanity check only) ----
let loo = 0;
for (let i = 0; i < cases.length; i++) {
  let best = -1, bestScore = -Infinity;
  for (let j = 0; j < cases.length; j++) {
    if (i === j) continue;
    const a = vecs[i], b = vecs[j];
    let dot = 0, na = 0, nb = 0;
    for (let d = 0; d < D; d++) {
      if (a[d] !== 0 && b[d] !== 0) dot += w[d] * a[d] * b[d];
      if (a[d] !== 0) na += w[d] * a[d] * a[d];
      if (b[d] !== 0) nb += w[d] * b[d] * b[d];
    }
    const sc = dot / Math.sqrt(na * nb);
    if (sc > bestScore) { bestScore = sc; best = j; }
  }
  if (cases[best].intent === cases[i].intent) loo++;
}

const top = [...w.keys()]
  .filter((d) => nameOf[d] && w[d] > 1.05 && !/\d/.test(nameOf[d]))
  .sort((a, b) => w[b] - w[a])
  .slice(0, 18)
  .map((d) => ({ feature: nameOf[d], weight: Number(w[d].toFixed(3)) }));

const changed = [...w].filter((x) => Math.abs(x - 1) > 0.02).length;

const out = {
  dim: D,
  hash: "fnv1a-32 over normalized word unigrams + char 3/4-grams, signed bucket index",
  learned: {
    trained_at: new Date().toISOString(),
    cases: cases.length,
    pairs: pairs.length,
    positive_pairs: pairs.filter((p) => p.y === 1).length,
    epochs: EPOCHS,
    learning_rate: LR,
    l2: L2,
    seed: 7
  },
  quality: {
    pair_accuracy: Number((correct / pairs.length).toFixed(3)),
    corpus_leave_one_out_intent_accuracy: Number((loo / cases.length).toFixed(3))
  },
  stats: { features_moved_from_1: changed, features_at_floor: [...w].filter((x) => x <= 0.0201).length },
  top_features: top,
  weights: [...w].map((x) => Number(x.toFixed(4)))
};

writeFileSync(new URL("../data/weights.json", import.meta.url), JSON.stringify(out), "utf8");
console.log(JSON.stringify({ ...out, weights: `[${D} floats]` }, null, 1));
