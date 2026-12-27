// In-app print preview: renders the exact PDF the printer produces (pdf.js) with zoom, page navigation, thumbnails strip,
// language / paper / thermal switches, Print (system dialog) and Save PDF.
import { html, raw, el, $, $$ } from './dom.js';
import { ic } from './icons.js';
import { t, getLang } from './i18n.js';
import { call, errMsg } from './api.js';
import { overlay, toast, busy, seg } from './ui.js';
import { S } from './state.js';

let pdfjs = null;
async function lib() {
  if (!pdfjs) { pdfjs = await import('../../vendor/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; }
  return pdfjs;
}

/** previewDoc({ kind, id, params, name, voucher, thermal }) */
export async function previewDoc(x) {
  const P = S.settings.print || {};
  const st = { lang: getLang(), paper: x.voucher ? P.voucher_paper || 'A5' : P.paper || 'A4', format: 'a4', width: P.thermal_width || 80, zoom: 'fit', page: 1, doc: null, pages: 0 };
  const options = [];
  options.push(html`<div class="seg sm" data-opt="lang">${['ar', 'en'].map(l => html`<button type="button" data-v="${l}" class="${st.lang === l ? 'on' : ''}">${l === 'ar' ? 'العربية' : 'English'}</button>`)}</div>`);
  if (x.voucher) options.push(html`<div class="seg sm" data-opt="paper">${['A4', 'A5'].map(p => html`<button type="button" data-v="${p}" class="${st.paper === p ? 'on' : ''}">${p}</button>`)}</div>`);
  if (x.thermal) options.push(html`<div class="seg sm" data-opt="format">${[['a4', 'A4'], ['t80', '80mm'], ['t58', '58mm']].map(([v, l]) => html`<button type="button" data-v="${v}" class="${v === 'a4' ? 'on' : ''}">${l}</button>`)}</div>`);
  const body = el(html`<div class="pv">
    <div class="pv-bar">
      <div class="pv-grp">${options}</div><span class="grow"></span>
      <div class="pv-grp"><button type="button" class="btn btn-icon btn-sm" data-pg="-1" title="${t('pv2.prev_page')}">${raw(ic('chev-up', 'sm'))}</button>
        <span class="pv-pg"><input class="input mono" data-page value="1" aria-label="${t('pv2.page')}"><span class="faint">/</span><b class="mono" data-pages>—</b></span>
        <button type="button" class="btn btn-icon btn-sm" data-pg="1" title="${t('pv2.next_page')}">${raw(ic('chev-down', 'sm'))}</button></div>
      <div class="pv-grp"><button type="button" class="btn btn-icon btn-sm" data-z="-" title="${t('pv2.zoom_out')}">${raw(ic('minus', 'sm'))}</button><span class="pv-z mono" data-zl>100%</span>
        <button type="button" class="btn btn-icon btn-sm" data-z="+" title="${t('pv2.zoom_in')}">${raw(ic('plus', 'sm'))}</button><button type="button" class="btn btn-ghost btn-sm" data-z="fit">${t('pv2.fit')}</button></div>
    </div>
    <div class="pv-body"><div class="pv-thumbs" data-thumbs></div><div class="pv-stage" data-stage tabindex="0"><div class="pv-load"><span class="spin"></span>${t('pv2.rendering')}</div></div></div></div>`);
  const foot = el(html`<div style="display:contents"><span class="faint xs grow" data-info></span><button class="btn btn-ghost" data-act="x">${t('common.close')}</button>
    <button class="btn btn-secondary" data-act="pdf">${raw(ic('download', 'sm'))}<span>${t('print.do_pdf')}</span></button><button class="btn btn-primary" data-act="print">${raw(ic('printer', 'sm'))}<span>${t('print.do_print')}</span></button></div>`);
  const o = overlay({ title: x.title || t('print.title'), icon: 'printer', body, foot, size: 'xl preview' });
  const stage = $('[data-stage]', body), thumbs = $('[data-thumbs]', body);
  const args = () => ({ kind: x.kind, id: x.id, name: x.name, params: x.params, lang: st.lang, paper: x.voucher ? st.paper : undefined, format: st.format === 'a4' ? 'a4' : 'thermal', width: st.format === 't58' ? 58 : 80 });
  let renderSeq = 0;
  async function load() {
    const my = ++renderSeq;
    stage.innerHTML = `<div class="pv-load"><span class="spin"></span>${t('pv2.rendering')}</div>`; thumbs.innerHTML = '';
    try {
      const r = await call('print.preview', args()); if (my !== renderSeq) return;
      const bytes = Uint8Array.from(atob(r.pdf), c => c.charCodeAt(0));
      const L = await lib();
      st.doc = await L.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, fontExtraProperties: true }).promise; st.pages = st.doc.numPages;
      $('[data-pages]', body).textContent = st.pages; $('[data-info]', foot).textContent = `${r.name} · ${(r.bytes / 1024).toFixed(0)} KB · ${st.pages} ${t('pv2.pages')}`;
      await draw(my);
    } catch (e) { stage.innerHTML = `<div class="empty"><b>${errMsg(e)}</b></div>`; }
  }
  async function draw(my = renderSeq) {
    if (!st.doc) return;
    stage.innerHTML = ''; thumbs.innerHTML = '';
    const first = await st.doc.getPage(1); const v1 = first.getViewport({ scale: 1 });
    const avail = stage.clientWidth - 48; const scale = st.zoom === 'fit' ? Math.min(2.2, avail / v1.width) : st.zoom;
    $('[data-zl]', body).textContent = Math.round(scale * 100) + '%';
    const dpr = window.devicePixelRatio || 1;
    for (let i = 1; i <= st.pages; i++) {
      if (my !== renderSeq) return;
      const page = i === 1 ? first : await st.doc.getPage(i); const vp = page.getViewport({ scale });
      const wrap = el(`<div class="pv-page" data-p="${i}" style="width:${vp.width}px;height:${vp.height}px"><canvas></canvas><span class="pv-no mono">${i} / ${st.pages}</span></div>`);
      const c = $('canvas', wrap); c.width = Math.floor(vp.width * dpr); c.height = Math.floor(vp.height * dpr); c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
      stage.append(wrap);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
      const tv = page.getViewport({ scale: 96 / vp.width * scale }); const tc = el(`<button type="button" class="pv-th ${i === 1 ? 'on' : ''}" data-goto="${i}" aria-label="${t('pv2.page')} ${i}"><canvas></canvas><span class="mono">${i}</span></button>`);
      const cc = $('canvas', tc); cc.width = Math.floor(tv.width); cc.height = Math.floor(tv.height); thumbs.append(tc);
      page.render({ canvasContext: cc.getContext('2d'), viewport: tv }).promise.catch(() => {});
    }
  }
  const goto = n => { n = Math.max(1, Math.min(st.pages || 1, n)); st.page = n; const p = $(`.pv-page[data-p="${n}"]`, stage); if (p) stage.scrollTo({ top: p.offsetTop - 16, behavior: 'smooth' }); $('[data-page]', body).value = n; $$('.pv-th', thumbs).forEach(x => x.classList.toggle('on', +x.dataset.goto === n)); };
  stage.addEventListener('scroll', () => { const pages = $$('.pv-page', stage); const mid = stage.scrollTop + stage.clientHeight / 3; let cur = 1; for (const p of pages) if (p.offsetTop <= mid) cur = +p.dataset.p; if (cur !== st.page) { st.page = cur; $('[data-page]', body).value = cur; $$('.pv-th', thumbs).forEach(x => x.classList.toggle('on', +x.dataset.goto === cur)); } });
  body.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pg) goto(st.page + +b.dataset.pg);
    else if (b.dataset.goto) goto(+b.dataset.goto);
    else if (b.dataset.z) { const cur = st.zoom === 'fit' ? parseFloat($('[data-zl]', body).textContent) / 100 : st.zoom; st.zoom = b.dataset.z === 'fit' ? 'fit' : Math.max(0.4, Math.min(3, Math.round((cur + (b.dataset.z === '+' ? 0.15 : -0.15)) * 100) / 100)); draw(); }
    else if (b.closest('[data-opt]')) { const g = b.closest('[data-opt]'); $$('button', g).forEach(x => x.classList.toggle('on', x === b)); st[g.dataset.opt] = b.dataset.v; load(); }
  });
  $('[data-page]', body).addEventListener('change', e => goto(+e.target.value || 1));
  stage.addEventListener('keydown', e => { if (e.key === 'PageDown') { e.preventDefault(); goto(st.page + 1); } if (e.key === 'PageUp') { e.preventDefault(); goto(st.page - 1); } if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=')) { e.preventDefault(); body.querySelector('[data-z="+"]').click(); } if ((e.ctrlKey || e.metaKey) && e.key === '-') { e.preventDefault(); body.querySelector('[data-z="-"]').click(); } });
  foot.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'x') return o.close();
    await busy(b, async () => { try { const r = await call('print.run', { ...args(), action: b.dataset.act }); if (r && r.saved) toast('success', t('print.saved_pdf')); } catch (err) { toast('error', errMsg(err)); } });
  });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => st.zoom === 'fit' && draw(), 200); });
  load();
  return o;
}
