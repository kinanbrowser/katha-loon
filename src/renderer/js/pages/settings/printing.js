// Print designer: settings form with a live PDF preview.
import { html, raw, $ } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';
import { t, getLang } from '../../lib/i18n.js';
import { call, errMsg } from '../../lib/api.js';
import { btn, field, input, seg, readForm, wireForm, emptyState } from '../../lib/ui.js';
import { toggle } from '../../lib/kit.js';
import { hd, foot } from './ui.js';

export async function printing({ body, s, saveSettings }) {
  const P = { ...(s.print || {}) }; const m = P.margins || {};
  const sample = await call('docs.list', { type: 'invoice', filters: { status: 'posted' } }).catch(() => []);
  const sampleId = sample.find(x => x.inv_type === 'standard')?.id || sample[0]?.id;
  const tg = k => toggle(k, P[k] !== false, t('pd.' + k));
  body.innerHTML = String(html`<form class="card" novalidate data-form>${hd(t('pd.title'), 'printer')}
    <div class="pd">
      <div class="pd-f">
        <div class="sec-t">${raw(ic('file', 'sm'))}${t('pd.paper')}</div>
        <div class="grid2">${field(t('set.paper'), seg('paper', ['A4', 'A5'].map(v => ({ value: v, label: v })), P.paper || 'A4'))}${field(t('set.voucher_paper'), seg('voucher_paper', ['A4', 'A5'].map(v => ({ value: v, label: v })), P.voucher_paper || 'A5'))}
        ${field(t('pd.thermal'), seg('thermal_width', ['80', '58'].map(v => ({ value: v, label: v + ' mm' })), String(P.thermal_width || 80)))}${field(t('pd.accent'), html`<div class="ibox pd-color"><input type="color" name="accent" value="${P.accent || '#11100D'}"><input class="mono" data-hex value="${P.accent || '#11100D'}" dir="ltr" readonly></div>`)}</div>
        <div class="grid3">${field(t('set.m_top'), input('m_top', m.top ?? 20, { type: 'number', attrs: 'data-type="int" min="5" max="40" dir="ltr"' }))}${field(t('set.m_bottom'), input('m_bottom', m.bottom ?? 18, { type: 'number', attrs: 'data-type="int" min="5" max="40" dir="ltr"' }))}${field(t('set.m_side'), input('m_side', m.right ?? 14, { type: 'number', attrs: 'data-type="int" min="5" max="40" dir="ltr"' }))}</div>
        <div class="sec-t">${raw(ic('image', 'sm'))}${t('pd.layout')}</div>
        <div class="grid2">${field(t('pd.logo_position'), seg('logo_position', [['start', 'pd.pos_start'], ['center', 'pd.pos_center'], ['end', 'pd.pos_end']].map(([value, l]) => ({ value, label: t(l) })), P.logo_position || 'start'))}${field(t('pd.qr_position'), seg('qr_position', [['top', 'pd.qr_top'], ['bottom', 'pd.qr_bottom']].map(([value, l]) => ({ value, label: t(l) })), P.qr_position || 'top'))}</div>
        <div class="sec-t">${raw(ic('eye', 'sm'))}${t('pd.show')}</div>
        <div class="pd-tg">${['show_logo', 'bilingual', 'show_hijri', 'show_seller_address', 'show_buyer_address', 'show_bank', 'show_terms', 'show_signatures', 'show_stamp'].map(tg)}</div>
        <div class="sec-t">${raw(ic('pen', 'sm'))}${t('pd.texts')}</div>
        ${field(t('set.header_text'), input('header_text', P.header_text))}${field(t('set.footer_text'), input('footer_text', P.footer_text))}
        <div class="grid2">${field(t('set.signatures') + ' (AR)', input('signatures_ar', P.signatures_ar))}${field(t('set.signatures') + ' (EN)', input('signatures_en', P.signatures_en, { attrs: 'dir="ltr"' }))}</div>
        <div class="sec-t">${raw(ic('vault', 'sm'))}${t('pd.bank')}</div>
        <div class="grid2">${field(t('pd.bank_name'), input('bank_name', P.bank_name))}${field(t('pd.bank_account_name'), input('bank_account_name', P.bank_account_name))}${field('IBAN', input('bank_iban', P.bank_iban, { attrs: 'dir="ltr"' }), { span: true })}</div>
      </div>
      <div class="pd-p"><div class="pd-pbar"><span class="sec-t">${raw(ic('eye', 'sm'))}${t('pd.live')}</span><span class="grow"></span>${seg('pv_kind', [['invoice', 'doctypes.invoice'], ['receipt', 'doctypes.receipt'], ['report', 'pd.k_report']].map(([value, l]) => ({ value, label: t(l) })), 'invoice')}</div>
        <div class="pd-stage" data-stage><div class="pv-load"><span class="spin"></span>${t('pv2.rendering')}</div></div></div>
    </div>
    ${foot(html`<span class="faint xs grow">${t('pd.note')}</span>${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save', type: 'submit' })}`)}</form>`);
  const form = $('[data-form]', body);
  const patch = () => { const v = readForm(form); const o = { paper: v.paper, voucher_paper: v.voucher_paper, thermal_width: +v.thermal_width, accent: $('[name=accent]', form).value, margins: { top: +v.m_top || 20, bottom: +v.m_bottom || 18, left: +v.m_side || 14, right: +v.m_side || 14 }, logo_position: v.logo_position, qr_position: v.qr_position, header_text: v.header_text, footer_text: v.footer_text, signatures_ar: v.signatures_ar, signatures_en: v.signatures_en, bank_name: v.bank_name, bank_account_name: v.bank_account_name, bank_iban: v.bank_iban };
    for (const k of ['show_logo', 'bilingual', 'show_hijri', 'show_seller_address', 'show_buyer_address', 'show_bank', 'show_terms', 'show_signatures', 'show_stamp']) o[k] = !!v[k]; return o; };
  let seq = 0, timer = null, pdfjs = null, receiptId = null;
  const render = async () => {
    const my = ++seq; const stage = $('[data-stage]', body); const kind = readForm(form).pv_kind || 'invoice';
    try {
      if (kind === 'receipt' && !receiptId) receiptId = (await call('docs.list', { type: 'receipt', filters: { status: 'posted' } }))[0]?.id;
      const args = kind === 'invoice' ? { kind: 'invoice', id: sampleId } : kind === 'receipt' ? { kind: 'receipt', id: receiptId } : { kind: 'report', name: 'vat_return', params: {} };
      if (!args.id && kind !== 'report') { stage.innerHTML = String(emptyState('file', t('pd.no_sample'))); return; }
      const r = await call('print.preview', { ...args, lang: getLang(), print_override: patch() }); if (my !== seq) return;
      if (!pdfjs) { pdfjs = await import('../../../vendor/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; }
      const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(r.pdf), c => c.charCodeAt(0)), isEvalSupported: false }).promise; const page = await doc.getPage(1);
      const v1 = page.getViewport({ scale: 1 }); const sc = Math.min(1.6, (stage.clientWidth - 32) / v1.width); const dpr = window.devicePixelRatio || 1; const vp = page.getViewport({ scale: sc * dpr });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = vp.width / dpr + 'px'; c.className = 'pd-page';
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; if (my !== seq) return;
      stage.replaceChildren(c);
    } catch (e) { if (my === seq) stage.innerHTML = String(emptyState('alert', errMsg(e))); }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(render, 450); };
  wireForm(form, later); form.addEventListener('input', e => { if (e.target.name === 'accent') $('[data-hex]', form).value = e.target.value; later(); }); form.addEventListener('change', later);
  form.onsubmit = e => { e.preventDefault(); saveSettings({ print: patch() }, form); };
  render();
}
