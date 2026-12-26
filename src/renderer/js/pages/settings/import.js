// Import wizard: xlsx/csv → mapping → validation → commit.
import { html, raw } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';
import { t, has } from '../../lib/i18n.js';
import { call, errMsg } from '../../lib/api.js';
import { btn, select, table, toast, busy } from '../../lib/ui.js';
import { toggle } from '../../lib/kit.js';
import { fmtMoney } from '../../lib/fmt.js';
import { hd, foot } from './ui.js';

const IM_ENT = [['customers', 'customer'], ['suppliers', 'truck'], ['products', 'product'], ['accounts', 'tree'], ['opening', 'book']];

export async function importer({ body, ctx }) {
  const st = { step: 1, entity: 'customers', file: null, rows: [], mapping: {}, prev: null, skip: true };
  const steps = ['im.s1', 'im.s2', 'im.s3', 'im.s4'];
  const fieldLabel = k => (has('im.f_' + k) ? t('im.f_' + k) : has('fields.' + k) ? t('fields.' + k) : k);
  const draw = () => {
    const headers = (st.rows[0] || []).map(String);
    const fields = st.prev ? st.prev.fields : null;
    body.innerHTML = String(html`<div class="card">${hd(t('im.title'), 'upload')}
      <div class="card-b">
        <ol class="im-steps">${steps.map((s, i) => html`<li class="${i + 1 < st.step ? 'done' : i + 1 === st.step ? 'cur' : ''}"><span class="n">${i + 1 < st.step ? raw(ic('check', 'sm')) : i + 1}</span>${t(s)}</li>`)}</ol>
        ${st.step === 1 ? html`<div class="im-ents">${IM_ENT.map(([k, i]) => html`<button type="button" class="im-ent ${st.entity === k ? 'on' : ''}" data-ent="${k}"><span class="ri">${raw(ic(i))}</span><b>${t('im.e_' + k)}</b><small>${t('im.ed_' + k)}</small></button>`)}</div>
          <div class="row" style="margin-top:var(--s4);gap:var(--s3)">${btn(t('im.pick'), { kind: 'primary', icon: 'upload', act: 'pick' })}<span class="hint">${t('im.pick_hint')}</span></div>` : ''}
        ${st.step === 2 ? html`<div class="row" style="gap:var(--s2);margin-bottom:var(--s3)"><span class="chip plain">${raw(ic('file', 'sm'))}${st.file}</span><span class="faint xs">${t('im.rows', { n: Math.max(0, st.rows.length - 1) })}</span></div>
          <div class="tbl-wrap"><table class="t"><thead><tr><th>${t('im.field')}</th><th>${t('im.column')}</th><th>${t('im.sample')}</th></tr></thead><tbody>${Object.entries(fields || {}).map(([k, [ty, req]]) => { const ci = st.mapping[k]; return html`<tr><td><b>${fieldLabel(k)}</b>${req ? html` <span class="req">*</span>` : ''}<div class="faint xs">${t('im.t_' + ty)}</div></td><td style="width:280px">${select('map_' + k, headers.map((h, i) => ({ value: i, label: h || `#${i + 1}` })), ci ?? '', { empty: t('im.skip_col') })}</td><td class="muted-cell">${ci !== undefined && ci !== '' && st.rows[1] ? String(st.rows[1][ci] ?? '') : '—'}</td></tr>`; })}</tbody></table></div>` : ''}
        ${st.step >= 3 && st.prev ? html`<div class="rv-sum" style="padding:0 0 var(--s3);border:0"><div><span>${t('im.total')}</span><b class="mono">${st.prev.total ?? st.prev.results.length}</b></div><div><span>${t('im.valid')}</span><b class="mono pos">${st.prev.ok}</b></div><div class="${st.prev.errors ? 'hl' : ''}"><span>${t('im.invalid')}</span><b class="mono">${st.prev.errors}</b></div></div>
          ${table([{ label: t('im.row'), render: r => html`<span class="mono faint">${r.row || '—'}</span>`, w: '70px' }, { label: t('common.status'), render: r => (r.ok ? html`<span class="check-ok">${raw(ic('check-circle', 'sm'))}</span>` : html`<span class="check-bad">${raw(ic('alert', 'sm'))}</span>`), w: '60px' },
            { label: t('im.data'), cls: 'wrap-cell', render: r => (r.ok ? html`<span class="small">${Object.entries(r.data || {}).filter(([, v]) => v !== null && v !== '' && v !== undefined).slice(0, 4).map(([k, v]) => `${fieldLabel(k)}: ${typeof v === 'number' && /price|cost|debit|credit|limit/.test(k) ? fmtMoney(v) : v}`).join(' · ')}</span>` : html`<span class="small neg">${errMsg(r.error)}</span>`) }],
          [...st.prev.results.filter(r => !r.ok), ...st.prev.results.filter(r => r.ok)].slice(0, 200))}
          ${st.step === 3 && st.prev.errors ? html`<div style="margin-top:var(--s3)">${toggle('skip', st.skip, t('im.skip_invalid'), { disabled: st.entity === 'opening' })}</div>` : ''}
          ${st.step === 4 ? html`<div class="notice success" style="margin-top:var(--s3)">${raw(ic('check-circle', 'sm'))}<b>${t('im.done', { n: st.prev.ok })}</b></div>` : ''}` : ''}
      </div>
      ${foot(html`${st.step > 1 && st.step < 4 ? btn(t('common.back'), { kind: 'ghost', act: 'back' }) : ''}<span class="grow"></span>${st.step === 2 ? btn(t('im.validate'), { kind: 'primary', icon: 'check-circle', act: 'validate' }) : ''}${st.step === 3 ? btn(t('im.commit'), { kind: 'primary', icon: 'save', act: 'commit', disabled: !st.prev.ok || (st.prev.errors && (!st.skip || st.entity === 'opening')) }) : ''}${st.step === 4 ? btn(t('im.again'), { act: 'again' }) : ''}`)}</div>`);
  };
  const args = () => ({ entity: st.entity, rows: st.rows, mapping: Object.fromEntries(Object.entries(st.mapping).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, +v])), skip_invalid: st.skip });
  draw();
  body.addEventListener('change', e => { const n = e.target.name || ''; if (n.startsWith('map_')) { st.mapping[n.slice(4)] = e.target.value; draw(); } if (n === 'skip') { st.skip = e.target.checked; draw(); } });
  body.addEventListener('click', async e => {
    const en = e.target.closest('[data-ent]'); if (en) { st.entity = en.dataset.ent; return draw(); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    try {
      if (a.dataset.act === 'pick') { const r = await busy(a, () => call('import.pick', { entity: st.entity })); if (!r) return; Object.assign(st, { file: r.file, rows: r.rows, mapping: Object.fromEntries(Object.entries(r.mapping || {}).map(([k, v]) => [k, String(v)])) }); st.prev = await call('import.preview', args()); st.step = 2; }
      else if (a.dataset.act === 'validate') { st.prev = await busy(a, () => call('import.preview', args())); st.step = 3; }
      else if (a.dataset.act === 'commit') { const r = await busy(a, () => call('import.commit', args())); st.prev = r; st.step = r.committed ? 4 : 3; toast(r.committed ? 'success' : 'error', r.committed ? t('im.done', { n: r.ok }) : t('im.not_committed')); }
      else if (a.dataset.act === 'back') st.step = Math.max(1, st.step - 1);
      else if (a.dataset.act === 'again') Object.assign(st, { step: 1, file: null, rows: [], mapping: {}, prev: null });
      draw();
    } catch (err) { toast('error', errMsg(err)); }
  });
}
