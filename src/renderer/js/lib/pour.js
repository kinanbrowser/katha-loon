// Pour: a result-count pill in every list toolbar. When a filter is on, ink pours into the pill and the count rolls
// to the new number; pressing the filled pill drains it (clears search, selects and checkboxes in that toolbar).
// Generic: reads the list's table (aria-rowcount from the grid, else its body rows), so pages need no changes.
import { t } from './i18n.js';
import { ic } from './icons.js';

const rowsOf = tbl => {
  const rc = +tbl.getAttribute('aria-rowcount'); if (rc > 0) return rc - 1;
  return [...tbl.querySelectorAll(':scope > tbody > tr')].filter(tr => !tr.querySelector('.empty')).length;
};
const filtersOf = bar => [...bar.querySelectorAll('input[name], select[name]')].filter(i => {
  if (i.closest('[data-dp],[data-dr],.period,.pbar')) return false; // dates / period are scope, not filters
  if (i.type === 'checkbox') return i.checked;
  if (i.type === 'radio') return false;
  if (i.type === 'hidden' && !i.closest('[data-cb]')) return false; // only combobox values; seg/hidden state is not a filter
  return String(i.value || '').trim() !== '';
});
const label = n => t(n === 1 ? 'pour.one' : 'pour.many');

function roll(el, from, to) {
  if (el._raf) cancelAnimationFrame(el._raf);
  if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = to; return; }
  const t0 = performance.now(), d = 420;
  const step = now => { const k = Math.min(1, (now - t0) / d); const e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e); if (k < 1) el._raf = requestAnimationFrame(step); };
  el._raf = requestAnimationFrame(step);
}

// Toolbar combos read "All — Status"; in a one-row toolbar the field name alone is enough (empty already means all).
function tidy(bar) {
  bar.querySelectorAll(':scope > [data-cb] .cb-in[placeholder]').forEach(i => {
    if (i.dataset.ph) return; const ph = i.getAttribute('placeholder'); const k = ph.indexOf(' — ');
    if (k > 0) { i.dataset.ph = ph; i.setAttribute('placeholder', ph.slice(k + 3)); i.closest('[data-cb]').setAttribute('title', ph); }
  });
}

function sync(card) {
  const bar = card.querySelector(':scope > .toolbar'); const tbl = card.querySelector('[data-rows] table.t, [data-tree] table.t');
  if (!bar) return;
  tidy(bar);
  let pill = bar.querySelector('[data-pour]');
  if (!tbl) { if (pill) pill.hidden = true; return; }
  if (!pill) {
    pill = document.createElement('button'); pill.type = 'button'; pill.className = 'pour'; pill.dataset.pour = '';
    pill.innerHTML = `<span class="pr-fill" aria-hidden="true"></span><b class="pr-n mono">0</b><span class="pr-l"></span><span class="pr-x" aria-hidden="true">${ic('x', 'sm')}</span>`;
    const box = bar.querySelector('.ibox:has(input[name=q])');
    if (box) { pill.classList.add('in-box'); box.append(pill); } else { const grow = bar.querySelector(':scope > .grow'); bar.insertBefore(pill, grow || null); }
    pill.addEventListener('click', () => { if (!pill.classList.contains('full')) return; filtersOf(bar).forEach(i => { if (i.type === 'checkbox') i.checked = false; else { i.value = ''; const cb = i.closest('[data-cb]'); const shown = cb && cb.querySelector('.cb-in'); if (shown) shown.value = ''; } i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }); });
  }
  pill.hidden = false;
  const n = rowsOf(tbl); const nEl = pill.querySelector('.pr-n'); const prev = pill._n ?? n; pill._n = n;
  roll(nEl, prev, n); pill.querySelector('.pr-l').textContent = label(n);
  const on = filtersOf(bar).length > 0;
  pill.classList.toggle('full', on);
  pill.setAttribute('aria-label', on ? `${n} ${label(n)} · ${t('pour.clear')}` : `${n} ${label(n)}`);
  if (on) pill.setAttribute('data-tip', t('pour.clear')); else pill.removeAttribute('data-tip');
}

export function wirePour(root) {
  if (!root || root._pour) return; root._pour = true;
  let q = false;
  const run = () => { q = false; root.querySelectorAll('.card').forEach(c => { if (c.querySelector(':scope > .toolbar')) sync(c); }); };
  const kick = () => { if (!q) { q = true; requestAnimationFrame(run); } };
  new MutationObserver(muts => { if (muts.some(m => !(m.target.closest && m.target.closest('[data-pour]')))) kick(); })
    .observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-rowcount'] });
  root.addEventListener('input', kick); root.addEventListener('change', kick);
}
