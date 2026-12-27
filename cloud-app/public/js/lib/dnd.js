// Sortable lists & boards: pointer drag with ghost + animated placeholder (FLIP), auto-scroll, keyboard drag (Space/Enter to grab,
// arrows to move, Space/Enter to drop, Esc to cancel), drop between lists of the same group, screen-reader announcements.
import { el } from './dom.js';
import { isRtl } from './i18n.js';

let live; const announce = msg => { if (!live) { live = el('<div class="sr" aria-live="assertive"></div>'); document.body.append(live); } live.textContent = msg; };
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';

function flip(container, itemSel, mutate) {
  const items = [...container.querySelectorAll(itemSel)];
  const first = new Map(items.map(n => [n, n.getBoundingClientRect()]));
  mutate();
  if (reduce()) return;
  for (const n of items) {
    const a = first.get(n); const b = n.getBoundingClientRect(); const dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) continue;
    n.style.transition = 'none'; n.style.transform = `translate(${dx}px,${dy}px)`;
    requestAnimationFrame(() => { n.style.transition = 'transform var(--dur-slow) var(--ease-out)'; n.style.transform = ''; });
  }
}

/**
 * sortable(lists, { item, handle, group, canDrop(to, el)->bool|string, onDrop({el, from, to, index, order}), label(el) })
 * canDrop returning false (or a reason string) marks the lane forbidden: red placeholder, drop returns the card.
 * lists: array of container elements sharing the group; each container holds draggable items matching `item`.
 */
export function sortable(lists, opts) {
  const itemSel = opts.item; const handleSel = opts.handle || null;
  const msgs = opts.messages || { grab: n => n, moved: (n, i) => `${n} ${i}`, drop: n => n, cancel: n => n };
  let drag = null;
  const containers = () => lists.filter(l => l.isConnected);
  const indexOf = (c, node) => [...c.querySelectorAll(`:scope > ${itemSel}, :scope > .dnd-ph`)].filter(x => x !== drag?.node).indexOf(node);

  function start(e, node) {
    const r = node.getBoundingClientRect();
    const ghost = node.cloneNode(true); ghost.classList.add('dnd-ghost'); ghost.style.width = r.width + 'px'; ghost.style.height = r.height + 'px';
    ghost.style.left = r.left + 'px'; ghost.style.top = r.top + 'px'; document.body.append(ghost);
    const ph = el(`<div class="dnd-ph" style="height:${r.height}px"></div>`);
    ph.style.gridColumn = getComputedStyle(node).gridColumn;
    node.after(ph); node.classList.add('dnd-src');
    drag = { node, ghost, ph, from: node.parentElement, home: { left: r.left, top: r.top }, dx: e.clientX - r.left, dy: e.clientY - r.top, startIndex: indexOf(node.parentElement, node), pid: e.pointerId, scrollTimer: null };
    node.style.display = 'none';
    document.body.classList.add('dnd-active');
    requestAnimationFrame(() => ghost.classList.add('lift'));
  }
  function overList(x, y) {
    for (const c of containers()) { const r = (c.closest('.dnd-zone') || c).getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return c; }
    return null;
  }
  function move(e) {
    if (!drag) return;
    drag.ghost.style.left = (e.clientX - drag.dx) + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
    const c = overList(e.clientX, e.clientY); autoscroll(e); if (!c) return;
    const verdict = opts.canDrop ? opts.canDrop(c, drag.node) : true;
    drag.forbidden = verdict !== true; drag.ph.classList.toggle('forbidden', drag.forbidden);
    drag.ph.title = typeof verdict === 'string' ? verdict : '';
    containers().forEach(x => x.classList.toggle('dnd-forbidden', x === c && drag.forbidden));
    const siblings = [...c.querySelectorAll(`:scope > ${itemSel}`)].filter(n => n !== drag.node);
    let before = null;
    if (opts.grid) {
      if (!siblings.length) before = null;
      else {
        const rects = siblings.map(s => s.getBoundingClientRect());
        const last = rects[rects.length - 1];
        if (e.clientY > last.bottom + 24) before = null; // below the grid: drop at the end
        else {
          let hit = 0, best = Infinity;
          rects.forEach((r, i) => { const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const d = dx * dx + dy * dy * 2.25; if (d < best) { best = d; hit = i; } });
          const r = rects[hit];
          if (e.clientY < r.top + r.height * 0.3) before = siblings[hit];
          else if (e.clientY > r.bottom - r.height * 0.3) before = siblings[hit + 1] || null;
          else { const startHalf = isRtl() ? e.clientX > r.left + r.width / 2 : e.clientX < r.left + r.width / 2; before = startHalf ? siblings[hit] : siblings[hit + 1] || null; }
        }
      }
    } else for (const s of siblings) { const r = s.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { before = s; break; } }
    if ((before && drag.ph.nextElementSibling === before && drag.ph.parentElement === c) || (!before && drag.ph.parentElement === c && !drag.ph.nextElementSibling)) return;
    flip(c, itemSel, () => { if (before) c.insertBefore(drag.ph, before); else c.append(drag.ph); });
    containers().forEach(x => x.classList.toggle('dnd-over', x === c && !drag.forbidden));
  }
  function autoscroll(e) {
    // vertical: nearest scrollable ancestor; horizontal: board/page scroller (kanban lanes overflow-x)
    const sc = drag.ph.closest('.lane-b, .modal-b, .content') || document.scrollingElement;
    const board = drag.ph.closest('.board2, .content') || document.scrollingElement;
    const edge = 56, step = d => Math.max(4, Math.min(18, Math.round(d / 3)));
    let vx = 0, vy = 0;
    if (sc) { const r = sc.getBoundingClientRect(); vy = e.clientY < r.top + edge ? -step(r.top + edge - e.clientY) : e.clientY > r.bottom - edge ? step(e.clientY - (r.bottom - edge)) : 0; }
    if (board && board.scrollWidth > board.clientWidth) { const r = board.getBoundingClientRect(); vx = e.clientX < r.left + edge ? -step(r.left + edge - e.clientX) : e.clientX > r.right - edge ? step(e.clientX - (r.right - edge)) : 0; }
    clearInterval(drag.scrollTimer);
    if (vx || vy) drag.scrollTimer = setInterval(() => { if (sc) sc.scrollTop += vy; if (board) board.scrollLeft += vx; }, 16);
  }
  function end(cancel) {
    if (!drag) return; const d = drag; drag = null; clearInterval(d.scrollTimer);
    document.body.classList.remove('dnd-active'); containers().forEach(x => x.classList.remove('dnd-over', 'dnd-forbidden'));
    if (d.forbidden && !cancel) { cancel = true; if (d.ph.title) announce(d.ph.title); }
    const target = cancel ? d.from : d.ph.parentElement;
    const finish = () => {
      d.node.style.display = ''; d.node.classList.remove('dnd-src');
      if (cancel) { const ref = [...d.from.querySelectorAll(`:scope > ${itemSel}`)].filter(n => n !== d.node)[d.startIndex]; if (ref) d.from.insertBefore(d.node, ref); else d.from.append(d.node); }
      else d.ph.replaceWith(d.node);
      d.ph.remove(); d.ghost.remove();
      d.node.classList.add('dnd-drop'); setTimeout(() => d.node.classList.remove('dnd-drop'), 400);
      if (!cancel) {
        const order = [...target.querySelectorAll(`:scope > ${itemSel}`)];
        const index = order.indexOf(d.node);
        if (target !== d.from || index !== d.startIndex) opts.onDrop && opts.onDrop({ el: d.node, from: d.from, to: target, index, order });
      }
    };
    if (reduce()) return finish();
    const r = d.ph.getBoundingClientRect(); const rr = cancel ? d.home : r;
    d.ghost.style.transition = 'left var(--dur) var(--ease-out), top var(--dur) var(--ease-out), transform var(--dur) var(--ease-out), box-shadow var(--dur)';
    d.ghost.style.left = rr.left + 'px'; d.ghost.style.top = rr.top + 'px'; d.ghost.classList.remove('lift');
    setTimeout(finish, 170);
  }

  const onDown = e => {
    if (e.button !== 0) return;
    const node = e.target.closest(itemSel); if (!node || !containers().includes(node.parentElement)) return;
    if (handleSel && !e.target.closest(handleSel)) return;
    if (e.target.closest(opts.ignore || 'input,select,textarea,button,a,[contenteditable]') && !(handleSel && e.target.closest(handleSel))) return;
    const sx = e.clientX, sy = e.clientY; let started = false;
    if (e.pointerType === 'mouse') e.preventDefault();
    const mm = ev => { if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) { started = true; start(e, node); node.ownerDocument.getSelection()?.removeAllRanges(); } if (started) { ev.preventDefault(); move(ev); } };
    const up = () => { document.removeEventListener('pointermove', mm); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', cancelDrag); document.removeEventListener('keydown', esc, true); if (started) { end(false); node._justDragged = true; setTimeout(() => (node._justDragged = false), 50); } };
    const esc = ev => { if (ev.key === 'Escape' && started) { ev.preventDefault(); ev.stopPropagation(); document.removeEventListener('pointermove', mm); document.removeEventListener('pointerup', up); end(true); } };
    const cancelDrag = () => { document.removeEventListener('pointermove', mm); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', cancelDrag); document.removeEventListener('keydown', esc, true); if (started) end(true); };
    document.addEventListener('pointermove', mm); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', cancelDrag); document.addEventListener('keydown', esc, true);
  };
  const onDragStart = e => { if (e.target.closest && e.target.closest(itemSel)) e.preventDefault(); };
  const onClickCapture = e => { const n = e.target.closest(itemSel); if (n && n._justDragged) { e.stopPropagation(); e.preventDefault(); } };

  // keyboard drag
  let kb = null;
  const onKey = e => {
    const node = e.target.closest(itemSel); if (!node || !containers().includes(node.parentElement)) return;
    if (handleSel && !e.target.closest(handleSel) && e.target !== node) return;
    const name = opts.label ? opts.label(node) : node.textContent.trim().slice(0, 40);
    if (!kb && ((e.key === ' ' && e.target === node) || (handleSel && (e.key === ' ' || e.key === 'Enter') && e.target.closest(handleSel)))) {
      e.preventDefault(); kb = { node, from: node.parentElement, index: indexOf(node.parentElement, node) }; node.classList.add('dnd-kb'); announce(msgs.grab(name)); return;
    }
    if (!kb || kb.node !== node) return;
    const lists2 = containers(); const c = node.parentElement; const items = [...c.querySelectorAll(`:scope > ${itemSel}`)]; const i = items.indexOf(node);
    const hor = isRtl() ? -1 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const j = i + (e.key === 'ArrowUp' ? -1 : 1); if (j < 0 || j >= items.length) return; flip(c, itemSel, () => { if (j < i) c.insertBefore(node, items[j]); else items[j].after(node); }); focusBack(node); announce(msgs.moved(name, j + 1)); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const li = lists2.indexOf(c) + (e.key === 'ArrowRight' ? hor : -hor); if (li < 0 || li >= lists2.length) return; const to = lists2[li]; const verdict = opts.canDrop ? opts.canDrop(to, node) : true; if (verdict !== true) { announce(typeof verdict === 'string' ? verdict : msgs.cancel(name)); return; } flip(to, itemSel, () => to.prepend(node)); focusBack(node); announce(msgs.moved(name, 1)); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); node.classList.remove('dnd-kb'); const to = node.parentElement; const order = [...to.querySelectorAll(`:scope > ${itemSel}`)]; const index = order.indexOf(node); const from = kb.from; const changed = to !== from || index !== kb.index; kb = null; announce(msgs.drop(name)); if (changed) opts.onDrop && opts.onDrop({ el: node, from, to, index, order }); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); node.classList.remove('dnd-kb'); const ref = [...kb.from.querySelectorAll(`:scope > ${itemSel}`)].filter(n => n !== node)[kb.index]; if (ref) kb.from.insertBefore(node, ref); else kb.from.append(node); kb = null; focusBack(node); announce(msgs.cancel(name)); }
  };
  const focusBack = n => setTimeout(() => ((handleSel && n.querySelector(handleSel)) || n).focus(), 0);
  for (const l of lists) { l.addEventListener('pointerdown', onDown); l.addEventListener('keydown', onKey); l.addEventListener('click', onClickCapture, true); l.addEventListener('dragstart', onDragStart); l.classList.add('dnd-list'); }
  return { destroy() { for (const l of lists) { l.removeEventListener('pointerdown', onDown); l.removeEventListener('keydown', onKey); l.removeEventListener('click', onClickCapture, true); } } };
}
