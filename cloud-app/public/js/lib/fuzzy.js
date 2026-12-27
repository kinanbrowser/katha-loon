// Fuzzy ranking for the Ctrl+K palette. Own implementation of the scoring idea behind `command-score` (used by cmdk; MIT):
// every query character must appear in order; a match right after the previous one scores most, a match at a word start
// scores well, a jump into the middle of a word scores little, skipped characters cost a small penalty, and an incomplete
// match (string longer than what matched) is slightly penalised. Returns the score (0 = no match) and the matched indices
// in the ORIGINAL string, so the caller can highlight them even though matching runs on Arabic-normalised text.

const DIAC = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/; // tashkeel, Quranic marks, tatweel
/** One character → its normalised form ('' = dropped). Same rules as src/shared/arabic.js (unit-tested for parity). */
export function normChar(c) {
  if (DIAC.test(c)) return '';
  if ('أإآٱ'.includes(c)) return 'ا';
  if (c === 'ة') return 'ه';
  if (c === 'ى') return 'ي';
  const d = c.charCodeAt(0);
  if (d >= 0x0660 && d <= 0x0669) return String(d - 0x0660);
  if (d >= 0x06F0 && d <= 0x06F9) return String(d - 0x06F0);
  return c.toLowerCase();
}
/** Normalised string + map from each normalised index to the original index. */
export function normMap(s) {
  let out = ''; const map = [];
  for (let i = 0; i < s.length; i++) { const n = normChar(s[i]); for (const ch of n) { out += ch; map.push(i); } }
  return { s: out, map };
}
export const normalize = s => normMap(String(s || '')).s;

const CONTINUE = 1, SPACE_JUMP = 0.9, WORD_JUMP = 0.8, CHAR_JUMP = 0.17, TRANSPOSE = 0.1;
const SKIPPED = 0.999, INCOMPLETE = 0.99;
const SPACE = /[\s\-_/·—]/, GAP = /[\s\-_/·—.,:()]/;

/** score(text, query) → { score, idx: original indices of matched chars } */
export function score(text, query) {
  const T = normMap(String(text || '')), q = normalize(query).replace(/\s+/g, ' ').trim();
  if (!q) return { score: 1, idx: [] };
  const s = T.s, memo = new Map();
  // best score of matching q[qi..] inside s[si..]; returns [score, positions]
  const go = (si, qi) => {
    if (qi === q.length) return [si === s.length ? CONTINUE : INCOMPLETE, []];
    const k = si * 1000 + qi; if (memo.has(k)) return memo.get(k);
    let best = [0, []]; const qc = q[qi];
    if (qc === ' ') { const r = go(si, qi + 1); memo.set(k, r); return r; } // spaces in the query are free separators
    for (let i = s.indexOf(qc, si); i !== -1; i = s.indexOf(qc, i + 1)) {
      const [rest, pos] = go(i + 1, qi + 1); if (!rest) continue;
      let sc;
      if (i === si) sc = CONTINUE * rest;
      else if (SPACE.test(s[i - 1])) sc = SPACE_JUMP * rest * Math.pow(SKIPPED, i - si);
      else if (GAP.test(s[i - 1])) sc = WORD_JUMP * rest * Math.pow(SKIPPED, i - si);
      else sc = CHAR_JUMP * rest * Math.pow(SKIPPED, i - si);
      if (sc > best[0]) best = [sc, [i, ...pos]];
    }
    // transposition: "ab" typed as "ba"
    if (qi + 1 < q.length && s[si] === q[qi + 1] && s[si + 1] === qc) { const [rest, pos] = go(si + 2, qi + 2); const sc = TRANSPOSE * rest; if (sc > best[0]) best = [sc, [si, si + 1, ...pos]]; }
    memo.set(k, best); return best;
  };
  if (s.length * q.length > 40000) { const i = s.indexOf(q.replace(/ /g, '')); return i < 0 ? { score: 0, idx: [] } : { score: 0.5, idx: [...q.replace(/ /g, '')].map((_, j) => T.map[i + j]) }; }
  const [sc, pos] = go(0, 0);
  return { score: sc, idx: [...new Set(pos.map(p => T.map[p]))] };
}

/** HTML-escaped text with matched characters wrapped in <mark>. */
export function highlight(text, idx) {
  const e = c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c); const set = new Set(idx); let out = '', open = false;
  for (let i = 0; i < text.length; i++) { const m = set.has(i); if (m && !open) { out += '<mark>'; open = true; } else if (!m && open) { out += '</mark>'; open = false; } out += e(text[i]); }
  return out + (open ? '</mark>' : '');
}
