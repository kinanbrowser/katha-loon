// About: brand lockup, product, version, company, data folder.
import { html, raw } from '../../lib/dom.js';
import { t, getLang } from '../../lib/i18n.js';
import { S } from '../../lib/state.js';
import { brandLockup } from '../../lib/brand.js';
import { hd } from './ui.js';

export async function about({ body }) {
  const I = S.info || {}; const c = (S.settings || {}).company || {};
  const row = (k, v, ltr) => html`<div class="ab-r"><span class="faint">${k}</span><b ${ltr ? raw('dir="ltr" class="mono"') : ''}>${v || '—'}</b></div>`;
  body.innerHTML = String(html`<div class="card">${hd(t('set.about'), 'info')}
    <div class="card-b about">${brandLockup(false, 'ab-lockup')}
      <div class="ab-rows">${row(t('about.app'), 'KTHA LOON')}${row(t('app.version'), I.version, true)}${row(t('about.company'), getLang() === 'en' ? c.name_en || c.name_ar : c.name_ar)}${row(t('set.vat_no'), c.vat_no, true)}${row(t('about.platform'), I.platform, true)}${row(t('set.data_folder'), I.dataDir, true)}${row(t('about.encrypted'), I.encrypted ? t('common.yes') : t('common.no'))}</div>
      <p class="hint">${t('about.note')}</p></div></div>`);
}
