'use strict';
/**
 * Sync encryption (owner: «مع حمايه وتشفير»).
 * - Payloads/snapshots: AES-256-GCM with the pairing (sync) key. The cloud hub only
 *   ever stores ciphertext; it cannot read the database or queued writes.
 * - The sync key is generated on the MAIN device and transferred to a client once,
 *   during pairing (shown as a code on the main device, typed/scanned on the client).
 *   On each device it is stored wrapped by the OS keychain (Electron safeStorage).
 * - Each device also has an Ed25519 key pair; queue pushes/pulls are signed so the
 *   hub can reject envelopes from unpaired devices. Private keys never leave the device.
 * - Session tokens are random 256-bit, stored hashed on the main device, 30-day expiry,
 *   revoked on logout. User passwords stay scrypt-hashed in the main database.
 */
const crypto = require('crypto');

const newSyncKey = () => crypto.randomBytes(32).toString('base64');
const keyBuf = k => (Buffer.isBuffer(k) ? k : Buffer.from(k, 'base64'));
function seal(key, plain) { // plain: Buffer|string -> base64 envelope
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyBuf(key), iv);
  const ct = Buffer.concat([c.update(Buffer.isBuffer(plain) ? plain : Buffer.from(String(plain), 'utf8')), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function open(key, b64) {
  const buf = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', keyBuf(key), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}
const sealJson = (key, obj) => seal(key, JSON.stringify(obj));
const openJson = (key, b64) => JSON.parse(open(key, b64).toString('utf8'));

function newDeviceKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    pub: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    priv: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  };
}
const sign = (privB64, msg) => crypto.sign(null, Buffer.from(msg, 'utf8'),
  crypto.createPrivateKey({ key: Buffer.from(privB64, 'base64'), type: 'pkcs8', format: 'der' })).toString('base64');
function verify(pubB64, msg, sigB64) {
  try {
    return crypto.verify(null, Buffer.from(msg, 'utf8'),
      crypto.createPublicKey({ key: Buffer.from(pubB64, 'base64'), type: 'spki', format: 'der' }), Buffer.from(sigB64, 'base64'));
  } catch (_) { return false; }
}
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
module.exports = { newSyncKey, seal, open, sealJson, openJson, newDeviceKeys, sign, verify, sha256 };
