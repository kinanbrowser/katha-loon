// Relay: one soft button for "save a copy now". The label rolls away into a groove that fills (stalling near the end
// like a real job), then the bar rolls out into a check with "Done". Today it runs a backup; the same control will drive
// cloud sync later. Shows when the last copy was made.
import { call } from './api.js';
import { t, getLang } from './i18n.js';
import { ic } from './icons.js';
import { toast } from './ui.js';
import { errMsg } from './api.js';

const ago = iso => {
  if (!iso) return t('relay.never');
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  const rtf = new Intl.RelativeTimeFormat(getLang() === 'en' ? 'en' : 'ar', { numeric: 'auto' });
  if (m < 60) return t('relay.last', { t: rtf.format(-m, 'minute') });
  const h = Math.round(m / 60); if (h < 48) return t('relay.last', { t: rtf.format(-h, 'hour') });
  return t('relay.last', { t: rtf.format(-Math.round(h / 24), 'day') });
};

export function relayHtml() {
  return `<button type="button" class="relay" data-relay aria-live="polite"><span class="rl-ic">${ic('refresh', 'sm')}</span><span class="rl-lbl">${t('relay.backup')}</span><span class="rl-groove" aria-hidden="true"><i></i></span><span class="rl-done">${ic('check', 'sm')}<b>${t('relay.done')}</b></span></button>`;
}

export function wireRelay(btn) {
  if (!btn || btn._relay) return; btn._relay = true;
  const stamp = async () => { try { const l = await call('backup.list'); btn.setAttribute('data-tip', ago(l && l[0] && l[0].mtime)); } catch (_) { /* no permission or offline */ } };
  stamp();
  btn.addEventListener('mouseenter', stamp);
  btn.addEventListener('click', async () => {
    if (btn.dataset.state === 'busy') return;
    btn.dataset.state = 'busy'; btn.setAttribute('aria-label', t('relay.working'));
    const started = Date.now();
    try {
      await call('backup.now');
      const wait = Math.max(0, 900 - (Date.now() - started)); // let the groove read as progress even when the copy is instant
      await new Promise(r => setTimeout(r, wait));
      btn.dataset.state = 'done'; btn.setAttribute('aria-label', t('relay.done')); stamp();
      setTimeout(() => { if (btn.dataset.state === 'done') { btn.dataset.state = ''; btn.removeAttribute('aria-label'); } }, 2200);
    } catch (e) { btn.dataset.state = ''; toast('error', errMsg(e)); }
  });
}
