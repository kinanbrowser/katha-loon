// Sateen: when a skeleton is replaced by real content, the content develops in the wake of a light sweep
// (a mask that runs across in reading direction). Works for any container whose .sk placeholders get swapped out.
const hasSk = n => n.nodeType === 1 && (n.classList.contains('sk') || n.querySelector('.sk'));
const isReal = n => n.nodeType === 1 && !hasSk(n);

export function wireSateen(root) {
  if (!root || root._sateen) return; root._sateen = true;
  new MutationObserver(muts => {
    const done = new Set();
    for (const m of muts) {
      if (m.type !== 'childList' || done.has(m.target)) continue;
      if ([...m.removedNodes].some(hasSk) && [...m.addedNodes].some(isReal)) {
        const t = m.target; done.add(t);
        t.classList.remove('sateen-in'); void t.offsetWidth; t.classList.add('sateen-in');
        t.addEventListener('animationend', function end(e) { if (e.target === t) { t.classList.remove('sateen-in'); t.removeEventListener('animationend', end); } });
      }
    }
  }).observe(root, { childList: true, subtree: true });
}
