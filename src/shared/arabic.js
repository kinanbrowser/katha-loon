'use strict';
// Arabic search normalisation (core side). Same rules as renderer/js/lib/fuzzy.js normChar() — parity is unit-tested:
// drop tashkeel / Quranic marks / tatweel, أ إ آ ٱ → ا, ة → ه, ى → ي, Arabic-Indic digits → 0-9, lower-case.
const DIAC = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
function normAr(s) {
  return String(s == null ? '' : s).replace(DIAC, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0)).toLowerCase();
}
/** LIKE pattern matching the query's characters in order (subsequence), on normalised text; % and _ escaped with \\. */
function fuzzyLike(q) {
  const chars = [...normAr(q).replace(/\s+/g, '')].map(c => (c === '%' || c === '_' || c === '\\' ? '\\' + c : c));
  return '%' + chars.join('%') + '%';
}
module.exports = { normAr, fuzzyLike };
