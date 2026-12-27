// Party (customer) picker, one pattern program-wide: searchable combobox over existing
// customers (name/code/phone/VAT), picking fills linked fields, typing a new name stays
// a walk-in, and «إنشاء عميل» creates + links the customer without leaving the form.
import { comboField, setCombo, comboValue } from './kit.js';
import { t } from './i18n.js';
import { call, errMsg } from './api.js';
import { can } from './state.js';
import { toast } from './ui.js';

export const customerOptions = customers => customers.map(c => ({
  value: c.id, label: c.name,
  sub: [c.code, c.phone, c.vat_no].filter(Boolean).join(' · '), c,
}));

/** Free-text customer combo: value=customer_id, label=typed/stored name. */
export function customerCombo(customers, id, name, { disabled, placeholder } = {}) {
  return comboField('customer_id', id || '', {
    options: customerOptions(customers), label: id ? '' : (name || ''),
    placeholder: placeholder || t('common.customer_search_ph'), disabled, free: true,
  });
}

/** Wire create-customer + fill phone/vat on pick. fill: {customer_phone:'phone', customer_vat:'vat_no'} */
export function wireCustomerCombo(root, customers, { fill = {}, onChange } = {}) {
  const apply = c => {
    for (const [fieldName, key] of Object.entries(fill)) {
      const i = root.querySelector(`[name="${fieldName}"]`);
      if (i && c[key]) i.value = c[key];
    }
    onChange && onChange(c);
  };
  setCombo(root, 'customer_id', {
    options: customerOptions(customers),
    onPick: o => { const c = customers.find(x => String(x.id) === String(o.value)); if (c) apply(c); },
    ...(can('customers', 'create') ? {
      create: {
        label: t('common.create_customer'),
        run: async name => {
          const nm = String(name || '').trim();
          if (!nm) return;
          try {
            const phone = root.querySelector('[name="customer_phone"]')?.value || '';
            const id = await call('customers.save', { name: nm, phone });
            const c = { id, name: nm, phone, code: '', vat_no: '' };
            customers.push(c);
            setCombo(root, 'customer_id', { options: customerOptions(customers) });
            comboValue(root, 'customer_id', id, nm);
            root.querySelector('[name="customer_id"]')?.dispatchEvent(new Event('change', { bubbles: true }));
            toast('success', t('common.customer_created'));
            onChange && onChange(c);
          } catch (e) { toast('error', errMsg(e)); }
        },
      },
    } : {}),
  });
}

/** Typed name from the combo text box (walk-in when no customer_id). */
export function customerNameOf(root) {
  return root.querySelector('[data-cb="customer_id"] .cb-in')?.value.trim() || '';
}
