// Data grid for list pages and the report viewer, on TanStack Table (table-core, headless) + TanStack Virtual.
// ui.table() still renders the plain <table class="t"> HTML (same cells, row actions, totals rows, styles); this module
// hydrates it in place: click-to-sort headers with visible sort arrows, drag-to-resize,
// sticky header, and starter-style pagination (rows-per-page + page nav; totals rows always cover the full set). The original <td>/<tr> nodes are moved, never re-rendered,
// so page listeners, row actions (delegated on table[data-tid]) and cell markup stay exactly as before.
// State (sorting, sizes) is saved per user per list in localStorage: adshop.grid.<userId>.<route>#<n>.
// Printing is untouched (prints are rendered from core/print.js, not from this DOM).
import { createTable, getCoreRowModel, getSortedRowModel } from '../../vendor/tanstack/table-core.mjs';
import { ic } from './icons.js';
import { t, getLang } from './i18n.js';
import { S } from './state.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rtl = () => document.documentElement.dir === 'rtl';

/** Lists and reports only: '/invoices', '/reports/vat_return' — not detail pages, settings, dashboard. */
function listId(tbl) {
  if (tbl.closest('.modal, .drawer, .wdg, .box-card, .entry, .pm, [data-no-grid]')) return null;
  const path = (location.hash.slice(1) || '').split('?')[0]; const seg = path.split('/').filter(Boolean);
  const ok = (seg.length === 1 && !['dashboard', 'settings', 'profile'].includes(seg[0])) || (seg.length === 2 && seg[0] === 'reports');
  if (!ok) return null;
  const all = [...document.querySelectorAll('.page table.t[data-tid]')].filter(x => !x.closest('.modal, .drawer, .wdg, .box-card, .entry, .pm, [data-no-grid]'));
  return path + '#' + Math.max(0, all.indexOf(tbl));
}
const key = id => `adshop.grid.${(S.user && S.user.id) || 0}.${id}`;
const load = id => { try { return JSON.parse(localStorage.getItem(key(id)) || '{}'); } catch (_) { return {}; } };
const save = (id, st) => { try { localStorage.setItem(key(id), JSON.stringify({ sorting: st.sorting, columnSizing: st.columnSizing, pageSize: st.pageSize })); } catch (_) { /* quota */ } };

const numOf = s => { const m = String(s).replace(/[\u2212−]/g, '-').replace(/[,\s\u00a0]/g, '').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) * (/^\(.*\)$/.test(String(s).trim()) ? -1 : 1) : null; };

function hydrate(tbl) {
  if (tbl._grid) return; const id = listId(tbl); if (!id) return; tbl._grid = true;
  const wrap = tbl.closest('.tbl-wrap'); const thead = tbl.tHead, tbody = tbl.tBodies[0]; if (!wrap || !thead || !tbody) return;
  const ths = [...thead.rows[0].cells]; const n = ths.length;
  const trs = [...tbody.rows];
  // grouped / subtotal reports keep their structure: sticky header only
  if (trs.some(r => r.cells.length !== n || r.classList.contains('sub') || r.classList.contains('grp'))) { wrap.classList.add('grid-sticky'); fit(wrap); return; }
  const cols = ths.map((th, i) => ({ id: th.dataset.col || 'c' + i, th, label: th.textContent.trim(), num: th.classList.contains('n'), tool: th.classList.contains('ract-c') || !th.textContent.trim() }));
  const coll = new Intl.Collator(getLang() === 'ar' ? 'ar' : 'en', { numeric: true, sensitivity: 'base' });
  const data = trs.map((tr, i) => ({ i, tr, tds: [...tr.cells], v: [...tr.cells].map((td, c) => { const s = td.textContent.trim(); return cols[c].num ? numOf(s) : s; }) }));
  const foot = tbl.tFoot; const footRows = foot ? [...foot.rows].map(r => ({ tr: r, cells: [...r.cells].map(c => ({ td: c, span: c.colSpan || 1 })) })) : [];
  const defOrder = cols.map(c => c.id);

  const saved = load(id);
  let state = {
    sorting: (saved.sorting || []).filter(s => cols.some(c => c.id === s.id && !c.tool)),
    columnVisibility: {}, columnOrder: defOrder, columnSizing: saved.columnSizing || {}, pageSize: [10, 20, 50, 100].includes(saved.pageSize) ? saved.pageSize : 10,
    columnSizingInfo: {}, columnPinning: { left: [], right: [] },
  };
  const table = createTable({
    data, renderFallbackValue: null, state, enableSortingRemoval: true, columnResizeMode: 'onChange',
    columns: cols.map((c, ci) => ({ id: c.id, accessorFn: r => r.v[ci], enableSorting: !c.tool, enableHiding: false, enableResizing: !c.tool, minSize: 48,
      sortingFn: (a, b) => { const x = a.original.v[ci], y = b.original.v[ci]; if (x === y) return 0; if (x === null || x === '') return 1; if (y === null || y === '') return -1; return typeof x === 'number' && typeof y === 'number' ? x - y : coll.compare(String(x), String(y)); },
      sortUndefined: 'last' })),
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
    onStateChange: u => { state = typeof u === 'function' ? u(state) : u; table.setOptions(p => ({ ...p, state })); save(id, state); paint(); },
  });
  state = { ...table.initialState, ...state }; // TanStack's full default state (pagination, expanded, …) + ours
  table.setOptions(p => ({ ...p, state }));

  wrap.classList.add('grid'); tbl.classList.add('is-grid');
  let page = 0;
  const pager = document.createElement('div'); pager.className = 'grid-pager';
  pager.innerHTML = '<label class="gp-size"><span>' + esc(t('grid.rows_per_page')) + '</span><select class="input select gp-sel" aria-label="' + esc(t('grid.rows_per_page')) + '">'
    + [10, 20, 50, 100].map(n => '<option value="' + n + '">' + n + '</option>').join('') + '</select></label>'
    + '<span class="gp-page mono"></span><span class="gp-nav">'
    + [['first', 'chev-left', true], ['prev', 'chev-left', false], ['next', 'chev-right', false], ['last', 'chev-right', true]]
      .map(([k, icn, dbl]) => '<button type="button" class="btn btn-icon btn-sm gp-btn" data-pg="' + k + '" aria-label="' + esc(t('grid.' + k)) + '" data-tip="' + esc(t('grid.' + k)) + '">' + (dbl ? ic(icn, 'sm') + ic(icn, 'sm') : ic(icn, 'sm')) + '</button>').join('') + '</span>';
  wrap.after(pager);
  pager.querySelector('.gp-sel').addEventListener('change', e => { state.pageSize = +e.target.value; page = 0; save(id, state); paint(); });
  pager.addEventListener('click', e => { const b = e.target.closest('[data-pg]'); if (!b || b.disabled) return; const pages = Math.max(1, Math.ceil(data.length / state.pageSize));
    page = { first: 0, prev: page - 1, next: page + 1, last: pages - 1 }[b.dataset.pg]; page = Math.min(Math.max(0, page), pages - 1); paint(); });

  // header cells: label becomes a sort button; resize handle at the inline-end edge
  for (const c of cols) {
    if (c.tool) continue;
    const lbl = c.th.innerHTML; c.th.innerHTML = `<button type="button" class="th-sort">${lbl}<span class="th-ar" aria-hidden="true"></span></button><span class="col-rs" aria-hidden="true"></span>`;
    c.th.querySelector('.th-sort').addEventListener('click', e => table.getColumn(c.id).toggleSorting(undefined, e.shiftKey));
    c.th.querySelector('.col-rs').addEventListener('pointerdown', e => startResize(e, c));
  }
  function startResize(e, c) {
    e.preventDefault(); e.stopPropagation(); const h = e.currentTarget; h.setPointerCapture(e.pointerId);
    const w0 = c.th.getBoundingClientRect().width, x0 = e.clientX; wrap.classList.add('resizing');
    const mv = ev => { const dx = (ev.clientX - x0) * (rtl() ? -1 : 1); table.setColumnSizing(s => ({ ...s, [c.id]: Math.max(48, Math.round(w0 + dx)) })); };
    const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); wrap.classList.remove('resizing'); };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
  }

  const visibleCols = () => table.getVisibleLeafColumns().map(col => cols.findIndex(c => c.id === col.id));
  function paint() {
    const vis = visibleCols(); const sorting = table.getState().sorting;
    // header
    const hr = thead.rows[0]; hr.replaceChildren(...vis.map(ci => cols[ci].th));
    for (const ci of vis) {
      const c = cols[ci]; if (c.tool) continue; const s = sorting.find(x => x.id === c.id);
      c.th.setAttribute('aria-sort', s ? (s.desc ? 'descending' : 'ascending') : 'none'); c.th.classList.toggle('sorted', !!s);
      c.th.querySelector('.th-ar').innerHTML = ic(s && s.desc ? 'arrow-down' : 'arrow-up', 'sm'); c.th.querySelector('.th-ar').classList.toggle('idle', !s);
      const w = state.columnSizing[c.id]; c.th.style.width = w ? w + 'px' : ''; c.th.style.minWidth = w ? w + 'px' : '';
    }
    tbl.classList.toggle('has-sizes', Object.keys(state.columnSizing).length > 0);
    // body rows (cells moved into the visible order)
    const rows = table.getRowModel().rows.map(r => r.original);
    for (const r of rows) r.tr.replaceChildren(...vis.map(ci => r.tds[ci]));
    body(rows);
    // totals rows: 1:1 rows follow the column order; spanning rows shrink their colspan for hidden columns
    for (const f of footRows) {
      const oneToOne = f.cells.every(x => x.span === 1) && f.cells.length === n;
      if (oneToOne) { f.tr.replaceChildren(...vis.map(ci => f.cells[ci].td)); continue; }
      let at = 0; const out = [];
      for (const x of f.cells) { const cover = Array.from({ length: x.span }, (_, k) => at + k); at += x.span; const shown = cover.filter(ci => vis.includes(ci)).length; if (shown) { x.td.colSpan = shown; out.push(x.td); } }
      f.tr.replaceChildren(...out);
    }
  }
  function body(rows) {
    const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
    page = Math.min(Math.max(0, page), pages - 1);
    tbody.replaceChildren(...rows.slice(page * state.pageSize, (page + 1) * state.pageSize).map(r => r.tr));
    tbl.setAttribute('aria-rowcount', rows.length + 1);
    pager.querySelector('.gp-sel').value = String(state.pageSize);
    pager.querySelector('.gp-page').textContent = t('grid.page_of', { x: page + 1, y: pages });
    pager.querySelectorAll('[data-pg]').forEach(b => { b.disabled = ['first', 'prev'].includes(b.dataset.pg) ? page === 0 : page >= pages - 1; });
    pager.style.display = rows.length > 10 ? '' : 'none';
  }

  paint(); fit(wrap);
}

/** Header that sticks while scrolling. Tables that fit the width and are not virtual stick to the PAGE scroller (no nested
 *  scroll box, so the wheel never gets caught inside a table — owner: scroll jank on the VAT return and long pages).
 *  Virtual (> 200 rows) or wider-than-the-card tables keep a bounded scroller that hands the wheel back to the page at its ends. */
function fit(wrap) {
  const mode = () => { const tbl = wrap.querySelector('table'); wrap.classList.toggle('page-sticky', !!tbl && tbl.offsetWidth <= wrap.clientWidth + 1); };
  const set = () => { if (!wrap.isConnected) return removeEventListener('resize', set); mode(); const top = wrap.getBoundingClientRect().top + (wrap.closest('.content, main')?.scrollTop || 0); wrap.style.setProperty('--grid-max-h', Math.max(360, Math.round(innerHeight - Math.min(top, 420) - 24)) + 'px'); };
  set(); addEventListener('resize', set);
}

export function hydrateGrids(root = document) { root.querySelectorAll?.('table.t[data-tid]').forEach(hydrate); if (root.matches?.('table.t[data-tid]')) hydrate(root); }
new MutationObserver(muts => { for (const m of muts) for (const nd of m.addedNodes) if (nd.nodeType === 1) hydrateGrids(nd); })
  .observe(document.documentElement, { childList: true, subtree: true });
