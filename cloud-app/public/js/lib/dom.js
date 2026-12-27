// Tiny safe templating: html`...${value}` escapes interpolations unless wrapped with raw().
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
export class Raw { constructor(s) { this.s = String(s); } toString() { return this.s; } }
export const raw = s => (s instanceof Raw ? s : new Raw(s ?? ''));
const val = v => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : v === false || v == null ? '' : esc(v));
export function html(strings, ...vals) { let out = strings[0]; for (let i = 0; i < vals.length; i++) out += val(vals[i]) + strings[i + 1]; return new Raw(out); }
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function mount(el, tpl) { el.innerHTML = tpl instanceof Raw ? tpl.s : String(tpl); return el; }
export function el(tpl) { const t = document.createElement('template'); t.innerHTML = (tpl instanceof Raw ? tpl.s : String(tpl)).trim(); return t.content.firstElementChild; }
export function on(root, type, sel, fn) { root.addEventListener(type, e => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); }); }
export const debounce = (fn, ms = 200) => { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };
export const initials = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');
