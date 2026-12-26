// Inlet: the active sidebar item is a bay of the page background cut into the sidebar, fused to its content-facing edge
// with concave corners. Moving to another item, the leading edge runs first and the trailing edge follows, like liquid.
// One element (.nav-ink) per nav; works expanded and collapsed (rail). Honors reduced motion.

const DUR = 420;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || ['off', 'reduced'].includes(document.documentElement.dataset.motion);

/** The element the ink should sit under: the active link if visible, else the active group's rail button. */
function targetOf(nav) {
  const a = nav.querySelector('a.on');
  if (a && a.offsetParent !== null && a.getClientRects().length && a.offsetHeight > 0) {
    const gi = a.closest('.gitems'); if (!gi || gi.getBoundingClientRect().height > a.offsetHeight / 2) return a;
  }
  const g = nav.querySelector('.grail.on');
  return g && g.offsetHeight > 0 ? g : null;
}
function boxOf(nav, el) {
  const n = nav.getBoundingClientRect(); const r = el.getBoundingClientRect();
  return { top: Math.round(r.top - n.top + nav.scrollTop), h: Math.round(r.height), start: r };
}

export function placeInk(nav, { animate = true } = {}) {
  if (!nav) return;
  let ink = nav.querySelector(':scope > .nav-ink');
  if (!ink) { ink = document.createElement('i'); ink.className = 'nav-ink'; ink.setAttribute('aria-hidden', 'true'); nav.prepend(ink); }
  const sb = nav.closest('.sidebar');
  const el = targetOf(nav);
  if (!el) { ink.classList.remove('on'); if (sb) sb.style.removeProperty('--ink-a'); return; }
  const { top, h } = boxOf(nav, el);
  // horizontal: from the item's start side to the sidebar edge facing the content
  const n = nav.getBoundingClientRect(); const r = el.getBoundingClientRect();
  const rtl = getComputedStyle(nav).direction === 'rtl';
  const startInset = rtl ? Math.round(n.right - r.right) : Math.round(r.left - n.left);
  ink.style.setProperty('--ink-start', startInset + 'px');
  const prev = ink._pos; ink._pos = { top, h };
  const was = ink.classList.contains('on');
  ink.classList.add('on');
  ink.style.top = top + 'px'; ink.style.height = h + 'px';
  if (sb) { const nb = nav.offsetTop; sb.style.setProperty('--ink-a', (nb + top - nav.scrollTop) + 'px'); sb.style.setProperty('--ink-b', (nb + top - nav.scrollTop + h) + 'px'); }
  if (!animate || !was || !prev || reduced() || (prev.top === top && prev.h === h)) return;
  const down = top > prev.top;
  const mid = down ? { top: prev.top, height: top + h - prev.top } : { top, height: prev.top + prev.h - top };
  ink.getAnimations().forEach(x => x.cancel());
  ink.animate([
    { top: prev.top + 'px', height: prev.h + 'px' },
    { top: mid.top + 'px', height: mid.height + 'px', offset: 0.5 },
    { top: top + 'px', height: h + 'px' },
  ], { duration: DUR, easing: 'cubic-bezier(.65,0,.35,1)' });
}

/** Wire one sidebar: re-place on route changes (class "on"), group toggles, collapse, resize and nav scroll. */
export function wireInlet(sidebar) {
  const nav = sidebar && sidebar.querySelector('.nav'); if (!nav || nav._inlet) return; nav._inlet = true;
  const again = (animate = false) => requestAnimationFrame(() => placeInk(nav, { animate }));
  new MutationObserver(all => {
    const muts = all.filter(m => !m.target.classList.contains('nav-ink'));
    if (!muts.length) return;
    if (muts.some(m => m.attributeName === 'class' && (m.target.matches('a,.grail') && m.target.closest('.nav') === nav))) again(true);
    else if (muts.some(m => m.attributeName === 'class')) again(false);
  }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['class'] });
  nav.addEventListener('transitionend', e => { if (e.target !== nav.querySelector('.nav-ink')) again(false); });
  nav.addEventListener('scroll', () => { const sb = nav.closest('.sidebar'); const ink = nav.querySelector('.nav-ink'); if (sb && ink && ink._pos) { sb.style.setProperty('--ink-a', (nav.offsetTop + ink._pos.top - nav.scrollTop) + 'px'); sb.style.setProperty('--ink-b', (nav.offsetTop + ink._pos.top - nav.scrollTop + ink._pos.h) + 'px'); } }, { passive: true });
  const app = sidebar.closest('.app');
  if (app) { new MutationObserver(() => again(false)).observe(app, { attributes: true, attributeFilter: ['class'] }); app.addEventListener('transitionend', e => { if (e.target === app) again(false); }); }
  window.addEventListener('resize', () => again(false));
  again(false);
}
