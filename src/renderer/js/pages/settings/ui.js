// Small shared pieces for the settings sections.
import { html, raw } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';

export const hd = (title, icon, extra = '') => html`<div class="card-h"><h3>${raw(ic(icon, 'sm'))}${title}</h3>${extra}</div>`;
export const foot = (inner) => html`<div class="modal-f set-foot">${inner}</div>`;
