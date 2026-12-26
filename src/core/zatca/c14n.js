'use strict';
// Minimal XML parser + Canonical XML 1.1 serializer (no comments) sufficient for UBL invoices,
// and the ZATCA invoice-hash transform: drop ext:UBLExtensions, cac:Signature and the QR AdditionalDocumentReference, then C14N11.
const crypto = require('crypto');

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = s => s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e]));

/** Parse into {type:'el', name, attrs:[[name,value]], children:[...]} / {type:'text', value}. Comments/PIs/doctype are dropped. */
function parse(xml) {
  xml = xml.replace(/\r\n?/g, '\n');
  let i = 0; const root = { type: 'doc', children: [] }; const stack = [root];
  const top = () => stack[stack.length - 1];
  while (i < xml.length) {
    if (xml[i] === '<') {
      if (xml.startsWith('<?', i)) { i = xml.indexOf('?>', i) + 2; continue; }
      if (xml.startsWith('<!--', i)) { i = xml.indexOf('-->', i) + 3; continue; }
      if (xml.startsWith('<![CDATA[', i)) { const e = xml.indexOf(']]>', i); top().children.push({ type: 'text', value: xml.slice(i + 9, e) }); i = e + 3; continue; }
      if (xml.startsWith('<!', i)) { i = xml.indexOf('>', i) + 1; continue; }
      if (xml[i + 1] === '/') { const e = xml.indexOf('>', i); const name = xml.slice(i + 2, e).trim(); const el = stack.pop(); if (!el || el.name !== name) throw new Error('XML: mismatched </' + name + '>'); i = e + 1; continue; }
      // start tag
      let j = i + 1; while (j < xml.length && !/[\s/>]/.test(xml[j])) j++;
      const el = { type: 'el', name: xml.slice(i + 1, j), attrs: [], children: [] };
      for (;;) {
        while (/\s/.test(xml[j])) j++;
        if (xml[j] === '/' && xml[j + 1] === '>') { j += 2; top().children.push(el); break; }
        if (xml[j] === '>') { j += 1; top().children.push(el); stack.push(el); break; }
        let k = j; while (!/[\s=]/.test(xml[k])) k++;
        const an = xml.slice(j, k); while (/\s/.test(xml[k])) k++;
        if (xml[k] !== '=') throw new Error('XML: bad attribute'); k++; while (/\s/.test(xml[k])) k++;
        const q = xml[k]; const e = xml.indexOf(q, k + 1);
        el.attrs.push([an, decode(xml.slice(k + 1, e)).replace(/[\t\n]/g, ' ')]); j = e + 1;
      }
      i = j;
    } else {
      const e = xml.indexOf('<', i); const end = e < 0 ? xml.length : e;
      if (stack.length > 1) top().children.push({ type: 'text', value: decode(xml.slice(i, end)) });
      i = end;
    }
  }
  if (stack.length !== 1) throw new Error('XML: unclosed element');
  return root;
}

const escText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const escAttr = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');

/** Canonical XML 1.1 (inclusive, without comments) of the document element. */
function c14n(doc) {
  const rootEl = doc.type === 'doc' ? doc.children.find(c => c.type === 'el') : doc;
  const out = [];
  const walk = (el, inScope, rendered) => {
    const ns = new Map(inScope); const attrs = [];
    for (const [n, v] of el.attrs) { if (n === 'xmlns') ns.set('', v); else if (n.startsWith('xmlns:')) ns.set(n.slice(6), v); else attrs.push([n, v]); }
    // namespace declarations to render: those whose value differs from what the nearest rendered ancestor declared
    const decl = [];
    for (const [p, v] of ns) { if (rendered.get(p) !== v && !(p === '' && v === '' && !rendered.has(''))) decl.push([p, v]); }
    decl.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const nsOf = qn => { const c = qn.indexOf(':'); return c < 0 ? '' : (ns.get(qn.slice(0, c)) || ''); };
    const local = qn => { const c = qn.indexOf(':'); return c < 0 ? qn : qn.slice(c + 1); };
    attrs.sort((a, b) => { const ua = nsOf(a[0]), ub = nsOf(b[0]); if (ua !== ub) return ua < ub ? -1 : 1; const la = local(a[0]), lb = local(b[0]); return la < lb ? -1 : la > lb ? 1 : 0; });
    out.push('<' + el.name);
    for (const [p, v] of decl) out.push(` ${p ? 'xmlns:' + p : 'xmlns'}="${escAttr(v)}"`);
    for (const [n, v] of attrs) out.push(` ${n}="${escAttr(v)}"`);
    out.push('>');
    const r2 = new Map(rendered); for (const [p, v] of decl) r2.set(p, v);
    for (const c of el.children) { if (c.type === 'text') out.push(escText(c.value)); else walk(c, ns, r2); }
    out.push('</' + el.name + '>');
  };
  walk(rootEl, new Map(), new Map());
  return out.join('');
}

const textOf = el => el.children.map(c => (c.type === 'text' ? c.value : textOf(c))).join('');
const child = (el, name) => el.children.find(c => c.type === 'el' && c.name === name);
/** Remove the signature-related nodes (direct children of the root) as the ZATCA transforms do. */
function stripForHash(doc) {
  const root = doc.children.find(c => c.type === 'el');
  root.children = root.children.filter(c => {
    if (c.type !== 'el') return true;
    if (c.name === 'ext:UBLExtensions' || c.name === 'cac:Signature') return false;
    if (c.name === 'cac:AdditionalDocumentReference') { const id = child(c, 'cbc:ID'); if (id && textOf(id) === 'QR') return false; }
    return true;
  });
  return doc;
}
/** ZATCA invoice hash (base64 of SHA-256 over the canonical, stripped invoice). */
function invoiceHash(xml) {
  const canon = c14n(stripForHash(parse(xml)));
  return crypto.createHash('sha256').update(canon, 'utf8').digest('base64');
}
/** Find the first element by path of qualified names (e.g. ['cac:LegalMonetaryTotal','cbc:PayableAmount']). */
function find(doc, path) { let el = doc.type === 'doc' ? doc.children.find(c => c.type === 'el') : doc; for (const n of path) { el = el && child(el, n); } return el || null; }

module.exports = { parse, c14n, stripForHash, invoiceHash, find, textOf };
