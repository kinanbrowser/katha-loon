// Brand identity (Ktha Loon / كذا لون): bundled vector assets in img/brand, theme-aware (light board / dark board).
import { html } from './dom.js';
/** The square CMYK mark — the default logo wherever the company has not uploaded its own. */
export const brandMark = (cls = '') => html`<span class="bmark ${cls}"><img class="only-light" src="img/brand/mark.svg" alt=""><img class="only-dark" src="img/brand/mark-dark.svg" alt=""></span>`;
/** The full horizontal lockup (mark + KTHA LOON wordmark + Arabic & English name). `onDark` forces the white version. */
export const brandLockup = (onDark = false, cls = '') => onDark
  ? html`<img class="blockup ${cls}" src="img/brand/lockup-dark.svg" alt="">`
  : html`<span class="blockup ${cls}"><img class="only-light" src="img/brand/lockup.svg" alt=""><img class="only-dark" src="img/brand/lockup-dark.svg" alt=""></span>`;
