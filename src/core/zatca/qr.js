'use strict';
// ZATCA QR payload: TLV (tag 1..9, 1-byte length; lengths >255 use a 2-byte length prefixed by 0xFF is NOT allowed — values stay < 256 bytes), base64.
function encode(values) {
  const parts = values.map((v, i) => {
    const b = Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8');
    if (b.length > 255) throw new Error(`QR tag ${i + 1} too long (${b.length})`);
    return Buffer.concat([Buffer.from([i + 1, b.length]), b]);
  });
  return Buffer.concat(parts).toString('base64');
}
/** Decode to {1:'seller', ...}; binary tags (8, 9) are returned as Buffers. */
function decode(b64) {
  const b = Buffer.from(b64, 'base64'); const out = {}; let i = 0;
  while (i < b.length) { const t = b[i], l = b[i + 1]; const v = b.subarray(i + 2, i + 2 + l); out[t] = t >= 8 ? Buffer.from(v) : v.toString('utf8'); i += 2 + l; }
  if (i !== b.length) throw new Error('QR_TRUNCATED');
  return out;
}
module.exports = { encode, decode };
