// Animated money values (NumberFlow web component, vendored ESM). Pages render a plain placeholder with the same text
// as fmtMoney (so nothing shifts before hydration); a MutationObserver swaps in <number-flow> and animates from the value
// the same key showed last time (live document totals, refreshed KPIs) or from 0 on first show when asked (dashboard).
// Format = current money format: en-US digits, thousands commas, exactly 2 decimals. Respects prefers-reduced-motion
// (NumberFlow's own check) and the per-user "motion off" setting (html[data-motion=off]).
import '../../vendor/number-flow/number-flow.mjs';
import { fmtMoney } from './fmt.js';

const FORMAT = { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true };
const last = new Map(); // key -> halalas last shown
const motionOff = () => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Placeholder markup (raw HTML string) for an animated money value. key: stable id (e.g. 'dash.cash'); from0: count up on first show. */
export function nf(h, key, { from0 = false } = {}) {
  const v = Number.isSafeInteger(h) ? h : 0;
  return `<span class="nf" data-nf="${v}"${key ? ` data-nf-key="${String(key).replace(/"/g, '')}"` : ''}${from0 ? ' data-nf-from0' : ''}>${fmtMoney(v)}</span>`;
}

function hydrate(span) {
  if (span._nf) return; span._nf = true;
  const v = Number(span.dataset.nf) || 0; const key = span.dataset.nfKey;
  const start = key && last.has(key) ? last.get(key) : span.hasAttribute('data-nf-from0') ? 0 : v;
  if (key) last.set(key, v);
  const f = document.createElement('number-flow');
  f.setAttribute('dir', 'ltr'); f.locales = 'en-US'; f.format = FORMAT; f.animated = !motionOff();
  f.update(start / 100);
  span.replaceChildren(f);
  if (start !== v) requestAnimationFrame(() => requestAnimationFrame(() => f.update(v / 100)));
}
export function hydrateNumbers(root = document) { root.querySelectorAll?.('.nf[data-nf]').forEach(hydrate); if (root.matches?.('.nf[data-nf]')) hydrate(root); }

new MutationObserver(muts => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) hydrateNumbers(n); })
  .observe(document.documentElement, { childList: true, subtree: true });
