// Floating UI wrapper — the one positioning engine for every floating element
// (tooltips, menus/row actions, combobox lists, date picker, collapsed-sidebar flyout, popovers).
// Placements are logical: 'bottom-start' follows the document direction (Floating UI reads `direction`),
// and the side placements 'inline-end' / 'inline-start' map to right/left in LTR and left/right in RTL.
import { computePosition, autoUpdate, flip, shift, offset, size } from '../../vendor/floating-ui/floating-ui.dom.mjs';

const rtl = () => document.documentElement.dir === 'rtl';
const physical = p => p.replace(/^inline-(end|start)/, (_, s) => ((s === 'end') !== rtl() ? 'right' : 'left'));

/**
 * Position `floating` against `reference` and keep it there (scroll, resize, layout shifts) until the returned
 * cleanup is called. opts: placement, gap (px), pad (viewport padding), matchWidth (min-width = reference width),
 * fitHeight (exposes the space left as --float-avail-h; CSS caps max-height with it), crossAxis (shift along the cross axis too), live (autoUpdate; default true).
 */
export function float(reference, floating, { placement = 'bottom-start', gap = 6, pad = 8, matchWidth = false, fitHeight = false, live = true, fallbackPlacements } = {}) {
  floating.style.position = 'fixed';
  const run = () => {
    // keep floating UI clear of the fixed window title bar at the top (tooltips there flip below instead of being cut)
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--winbar-h')) || 0;
    pad = typeof pad === 'number' ? { top: pad + top, right: pad, bottom: pad, left: pad } : pad;
    const mw = [flip({ padding: pad, ...(fallbackPlacements ? { fallbackPlacements: fallbackPlacements.map(physical) } : {}) }), shift({ padding: pad, crossAxis: true })];
    if (matchWidth || fitHeight) mw.push(size({ padding: pad, apply({ rects, availableHeight, elements }) {
      if (matchWidth) elements.floating.style.minWidth = rects.reference.width + 'px';
      if (fitHeight) elements.floating.style.setProperty('--float-avail-h', Math.max(120, Math.floor(availableHeight)) + 'px');
    } }));
    return computePosition(reference, floating, { strategy: 'fixed', placement: physical(placement), middleware: [offset(gap), ...mw] })
      .then(({ x, y, placement: p }) => {
        if (!floating.isConnected) return;
        floating.style.left = Math.round(x) + 'px'; floating.style.top = Math.round(y) + 'px';
        const side = p.split('-')[0]; floating.dataset.side = side;
        floating.classList.toggle('up', side === 'top'); // legacy hook used by existing transform-origin rules
      });
  };
  if (!live) { run(); return () => {}; }
  return autoUpdate(reference, floating, run, { animationFrame: false });
}

/** One-shot placement (no auto update) — for elements that close on scroll anyway (tooltips). */
export const placeOnce = (reference, floating, opts) => float(reference, floating, { ...opts, live: false });
