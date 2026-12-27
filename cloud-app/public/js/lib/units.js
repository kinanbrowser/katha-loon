// Units master (2.1.1): one cached list for every picker and label (built-ins + the shop's own units).
import { call } from './api.js';
import { t, getLang } from './i18n.js';
let list = [];
export async function loadUnits() { try { list = await call('units.list', { all: true }); } catch (_) { list = []; } return list; }
/** Display name of a unit code (custom units from the master; built-ins fall back to the translation). */
export function unitLabel(code) {
  const u = list.find(x => x.code === code);
  if (u) return getLang() === 'en' ? u.name_en || u.name_ar : u.name_ar;
  return t('units.' + code);
}
/** Options for a unit picker: active units, plus `keep` (the current value) even when it was deactivated. */
export const unitOptions = (keep, only) => list.filter(u => (u.active || u.code === keep) && (!only || only.includes(u.code) || !u.system)).map(u => ({ value: u.code, label: unitLabel(u.code) }));
