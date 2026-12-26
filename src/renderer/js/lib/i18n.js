// i18n: all UI strings live in /i18n/{ar,en}.json (shared with print templates in main).
let dict = {}; let lang = 'ar';
export async function loadLang(l) {
  lang = l === 'en' ? 'en' : 'ar';
  const r = await fetch(`app://adshop/i18n/${lang}.json`); dict = await r.json();
  document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  return lang;
}
export const getLang = () => lang;
export const isRtl = () => lang === 'ar';
export function t(key, params = {}) {
  const v = key.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), dict);
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? params[k] : ''));
}
export const has = key => typeof key.split('.').reduce((o, k) => (o ? o[k] : undefined), dict) === 'string';
