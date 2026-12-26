'use strict';
// Gap-free sequential numbering per document code and year. Must run inside the posting transaction.
function nextNumber(core, code, date) {
  const db = core.db;
  if (db.depth < 1) throw new Error('nextNumber requires a transaction');
  const year = Number(String(date).slice(0, 4));
  const row = db.get('SELECT last FROM sequences WHERE doc_type=? AND year=?', [code, year]);
  const n = (row ? row.last : 0) + 1;
  if (row) db.run('UPDATE sequences SET last=? WHERE doc_type=? AND year=?', [n, code, year]);
  else db.run('INSERT INTO sequences(doc_type,year,last) VALUES (?,?,?)', [code, year, n]);
  const s = core.settings();
  const prefix = (s.prefixes && s.prefixes[code]) || code;
  return `${prefix}-${year}-${String(n).padStart(s.number_pad || 4, '0')}`;
}
/** The number the next posted document would receive (display only, never reserved). */
function peekNumber(core, code, date) {
  const year = Number(String(date).slice(0, 4));
  const row = core.db.get('SELECT last FROM sequences WHERE doc_type=? AND year=?', [code, year]);
  const s = core.settings();
  return `${(s.prefixes && s.prefixes[code]) || code}-${year}-${String((row ? row.last : 0) + 1).padStart(s.number_pad || 4, '0')}`;
}
module.exports = { nextNumber, peekNumber };
