// engine-v3.mjs — same content, planner, profile and modulation as v2.
// The only change: cases are compared with HDC vectors instead of learned weights.
// Nothing here is trained; the basis vectors come from fixed seeds, and the only
// "memory" involved is the corpus vocabulary used for cleanup.
import { replyTo as base } from "./engine.mjs";
import { buildVocabulary, indexCases as hdcIndex, retrieve as hdcRetrieve, encode, DIM } from "./hdc.mjs";

export { DIM };

let cached = { cases: null, vocab: null, index: null };

function setup(cases) {
  if (cached.cases !== cases) {
    const vocab = buildVocabulary(cases);
    cached = { cases, vocab, index: hdcIndex(cases, vocab) };
  }
  return cached;
}

export function replyTo(message, history, cases) {
  const { vocab, index } = setup(cases);
  const enc = encode(message, vocab);
  const out = base(message, history, cases, null, {
    analysisText: enc.cleaned,
    retriever: {
      indexCases: () => index,
      retrieve: (query, idx, _w, k) => hdcRetrieve(query, idx, vocab, k)
    }
  });
  return {
    ...out,
    hdc: {
      dim: DIM,
      learned_parameters: 0,
      cleanups: enc.cleanups,
      tokens: enc.tokens
    }
  };
}
