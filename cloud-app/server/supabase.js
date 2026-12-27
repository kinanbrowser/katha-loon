'use strict';
/* Supabase connection layer (prepared, NOT activated without Sami's approval).
   - Project: katha-loon. URL is public config; keys come ONLY from environment
     (SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY) and are never logged or stored in files.
   - Schema: ../supabase/schema.sql, generated from the app's own migrations.
   - Role in this stage: status/config surface + snapshot persistence adapter interface.
     The exact accounting core runs server-side on its SQLite store (single serialized writer);
     moving the core's SQL to Postgres is a separate, explicitly-approved step (see README). */
const DEFAULT_URL = 'https://edrlhoqwoxtzugglsxgp.supabase.co';

function config(env = process.env) {
  return {
    url: env.SUPABASE_URL || DEFAULT_URL,
    hasAnonKey: !!env.SUPABASE_ANON_KEY,
    hasServiceKey: !!env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: env.SUPABASE_SNAPSHOT_BUCKET || 'katha-loon-snapshots',
  };
}
function status(env = process.env) {
  const c = config(env);
  return { provider: 'supabase', project: 'katha-loon', url: c.url, configured: c.hasServiceKey || c.hasAnonKey, bucket: c.bucket, schemaFile: 'supabase/schema.sql' };
}
/** Snapshot adapter: upload/download the encrypted DB snapshot to Supabase Storage.
    Refuses to run without a service key in env — no implicit network writes. */
async function uploadSnapshot(bytes, name, env = process.env) {
  const c = config(env);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) { const e = new Error('SUPABASE_NOT_CONFIGURED'); e.code = 'SUPABASE_NOT_CONFIGURED'; throw e; }
  const r = await fetch(`${c.url}/storage/v1/object/${c.bucket}/${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, apikey: env.SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'application/octet-stream', 'x-upsert': 'true' },
    body: bytes,
  });
  if (!r.ok) { const e = new Error('SUPABASE_UPLOAD_FAILED'); e.code = 'SUPABASE_UPLOAD_FAILED'; throw e; }
  return { uploaded: name, bytes: bytes.length };
}
const SNAPSHOT_NAME = 'adshop.db.snapshot';
/** Download the DB snapshot; null when none exists yet (404). Service key from env only. */
async function downloadSnapshot(name = SNAPSHOT_NAME, env = process.env) {
  const c = config(env);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const r = await fetch(`${c.url}/storage/v1/object/${c.bucket}/${encodeURIComponent(name)}`, {
    headers: { authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) { const e = new Error('SUPABASE_DOWNLOAD_FAILED'); e.code = 'SUPABASE_DOWNLOAD_FAILED'; throw e; }
  return Buffer.from(await r.arrayBuffer());
}
module.exports = { DEFAULT_URL, SNAPSHOT_NAME, config, status, uploadSnapshot, downloadSnapshot };
