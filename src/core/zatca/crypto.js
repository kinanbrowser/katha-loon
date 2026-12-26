'use strict';
// ZATCA cryptographic stamp primitives: secp256k1 keys, PKCS#10 CSR with the ZATCA extensions (pure DER, no openssl),
// ECDSA-SHA256 signature over the invoice hash, certificate parsing (issuer / serial / public key / certificate signature).
const crypto = require('crypto');

// ---------- tiny DER encoder ----------
function len(n) { if (n < 0x80) return Buffer.from([n]); const b = []; while (n) { b.unshift(n & 0xff); n >>= 8; } return Buffer.from([0x80 | b.length, ...b]); }
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...items) => tlv(0x30, Buffer.concat(items));
const set = (...items) => tlv(0x31, Buffer.concat(items));
const int0 = () => tlv(0x02, Buffer.from([0]));
const utf8 = s => tlv(0x0c, Buffer.from(String(s), 'utf8'));
const printable = s => tlv(0x13, Buffer.from(String(s), 'ascii'));
const octet = b => tlv(0x04, b);
const bitString = b => tlv(0x03, Buffer.concat([Buffer.from([0]), b]));
function oid(str) {
  const p = str.split('.').map(Number); const out = [40 * p[0] + p[1]];
  for (const n of p.slice(2)) { const s = []; let v = n; s.unshift(v & 0x7f); v = Math.floor(v / 128); while (v) { s.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128); } out.push(...s); }
  return tlv(0x06, Buffer.from(out));
}
const OID = { C: '2.5.4.6', OU: '2.5.4.11', O: '2.5.4.10', CN: '2.5.4.3', SN: '2.5.4.4', UID: '0.9.2342.19200300.100.1.1', title: '2.5.4.12', registeredAddress: '2.5.4.26', businessCategory: '2.5.4.15',
  extReq: '1.2.840.113549.1.9.14', template: '1.3.6.1.4.1.311.20.2', san: '2.5.29.17', ecdsaSha256: '1.2.840.10045.4.3.2' };
const rdn = (k, v, str = utf8) => set(seq(oid(OID[k]), str(v)));

const TEMPLATE = { developer: 'TSTZATCA-Code-Signing', simulation: 'PREZATCA-Code-Signing', production: 'ZATCA-Code-Signing' };

function generateKeyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  return { privateKeyPem: privateKey.export({ type: 'sec1', format: 'pem' }), publicKeyDer: publicKey.export({ type: 'spki', format: 'der' }) };
}
/**
 * PKCS#10 CSR exactly as the ZATCA SDK builds it.
 * cfg: { env, commonName, serialNumber ("1-Solution|2-Model|3-Serial"), vatNumber, orgUnit, orgName, country, invoiceType ("1100"), location, industry }
 */
function buildCsr(cfg, privateKeyPem) {
  const key = crypto.createPrivateKey(privateKeyPem);
  const spki = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' });
  const subject = seq(rdn('C', cfg.country || 'SA', printable), rdn('OU', cfg.orgUnit), rdn('O', cfg.orgName), rdn('CN', cfg.commonName));
  const dirName = seq(rdn('SN', cfg.serialNumber), rdn('UID', cfg.vatNumber), rdn('title', cfg.invoiceType || '1100'), rdn('registeredAddress', cfg.location), rdn('businessCategory', cfg.industry));
  const san = seq(tlv(0xa4, dirName)); // GeneralNames { [4] directoryName }
  const exts = seq(seq(oid(OID.template), octet(utf8(TEMPLATE[cfg.env] || TEMPLATE.developer))), seq(oid(OID.san), octet(san)));
  const attrs = tlv(0xa0, seq(oid(OID.extReq), set(exts)));
  const info = seq(int0(), subject, spki, attrs);
  const sig = crypto.sign('sha256', info, key); // DER ECDSA signature
  const der = seq(info, seq(oid(OID.ecdsaSha256)), bitString(sig));
  const pem = '-----BEGIN CERTIFICATE REQUEST-----\n' + der.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END CERTIFICATE REQUEST-----\n';
  return { der, pem, base64: Buffer.from(pem).toString('base64') };
}

/** ECDSA (secp256k1, SHA-256) over the raw invoice-hash bytes, as ZATCA verifies it. Returns base64 DER signature. */
function signHash(hashB64, privateKeyPem) {
  return crypto.sign('sha256', Buffer.from(hashB64, 'base64'), crypto.createPrivateKey(privateKeyPem)).toString('base64');
}
function verifyHash(hashB64, sigB64, certOrKey) {
  const key = typeof certOrKey === 'string' && certOrKey.includes('BEGIN') ? certOrKey : crypto.createPublicKey({ key: certPem(certOrKey) });
  return crypto.verify('sha256', Buffer.from(hashB64, 'base64'), key, Buffer.from(sigB64, 'base64'));
}
const certPem = b64 => `-----BEGIN CERTIFICATE-----\n${String(b64).replace(/-----[^-]+-----|\s/g, '').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
/** binarySecurityToken (base64 of the base64 certificate body) -> certificate base64 body */
const tokenToCert = token => Buffer.from(token, 'base64').toString('utf8').replace(/-----[^-]+-----|\s/g, '');

// ---------- DER reader (enough for an X.509 certificate) ----------
function readTLV(buf, off) {
  const tag = buf[off]; let l = buf[off + 1]; let hl = 2;
  if (l & 0x80) { const n = l & 0x7f; l = 0; for (let i = 0; i < n; i++) l = l * 256 + buf[off + 2 + i]; hl += n; }
  return { tag, start: off, hl, len: l, body: buf.subarray(off + hl, off + hl + l), end: off + hl + l };
}
function children(t) { const out = []; let o = 0; while (o < t.body.length) { const c = readTLV(t.body, o); out.push(c); o = c.end; } return out; }
/** { issuer, serial (decimal), publicKeyDer (SPKI), signature (raw DER ECDSA sig), hash (ZATCA cert digest), notAfter } */
function certInfo(certB64) {
  const body = String(certB64).replace(/-----[^-]+-----|\s/g, '');
  const der = Buffer.from(body, 'base64');
  const x = new crypto.X509Certificate(der);
  const top = children(readTLV(der, 0)); // tbs, sigAlg, sigValue
  const sigBits = top[2].body.subarray(1);
  return {
    issuer: x.issuer.split('\n').reverse().join(', '),
    serial: BigInt('0x' + x.serialNumber).toString(10),
    publicKeyDer: x.publicKey.export({ type: 'spki', format: 'der' }),
    signature: Buffer.from(sigBits),
    hash: Buffer.from(crypto.createHash('sha256').update(body, 'utf8').digest('hex')).toString('base64'),
    notAfter: x.validTo, subject: x.subject, body,
  };
}

module.exports = { TEMPLATE, generateKeyPair, buildCsr, signHash, verifyHash, certInfo, certPem, tokenToCert };
