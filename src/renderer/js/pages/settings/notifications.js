import { html, $ } from '../../lib/dom.js';
import { t } from '../../lib/i18n.js';
import { prefs, S } from '../../lib/state.js';
import { toggle } from '../../lib/kit.js';
import { notifyPrefs, refreshNotifications } from '../../lib/notify.js';
import { toast } from '../../lib/ui.js';

export async function notifications({ body }) {
  const p = notifyPrefs();
  body.innerHTML = String(html`<form class="card" novalidate><div class="card-h"><h3>${t('notify.title')}</h3></div><div class="card-b stack">
    <p class="hint">${t('notify.settings_hint')}</p>
    ${toggle('wo', p.cats.wo, t('notify.cat_wo'))}
    ${toggle('inv', p.cats.inv, t('notify.cat_inv'))}
    ${toggle('stock', p.cats.stock, t('notify.cat_stock'))}
    ${toggle('task', p.cats.task !== false, t('notify.cat_task'))}
    ${toggle('pay', p.cats.pay !== false, t('notify.cat_pay'))}
  </div></form>`);
  body.addEventListener('change', async e => {
    const c = e.target.closest('input[type=checkbox]'); if (!c) return;
    const q = notifyPrefs(); q.cats[c.name] = c.checked;
    prefs.set('notify.' + (S.user?.id ?? 'anon'), q);
    await refreshNotifications(() => {}); toast('success', t('common.saved'));
  });
}
