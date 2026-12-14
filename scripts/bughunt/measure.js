// Layout checks shared by the bug-hunt sweeps (2026-10-24): returns what looks broken on the current page.
() => {
  const problems = [];
  const vw = document.documentElement.clientWidth;
  for (const se of [document.scrollingElement, document.querySelector('main.main')].filter(Boolean))
    if (se.scrollWidth > se.clientWidth + 1) problems.push({ kind: 'page scrolls sideways', detail: `${se.tagName} ${se.scrollWidth} > ${se.clientWidth}` });
  const describe = (el) => {
    const t = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    const id = el.getAttribute('data-testid');
    return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').filter(Boolean).slice(0, 2).join('.') : ''} "${t}"`;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  };
  for (const el of document.querySelectorAll('button, .badge, .chip, h1, h2, h3, label, td, th, .btn, input, select, .frag, .slot-card, .card')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    // Sticking out of the window on the right (horizontal scroll containers excluded).
    let scroller = el.parentElement;
    let inScroller = false;
    while (scroller && scroller !== document.body && !scroller.matches('main.main, .app')) {
      const ox = getComputedStyle(scroller).overflowX;
      if (ox === 'auto' || ox === 'scroll') { inScroller = true; break; }
      scroller = scroller.parentElement;
    }
    if (!inScroller && r.right > vw + 2) problems.push({ kind: 'off the window', detail: describe(el) + ` right=${Math.round(r.right)} vw=${vw}` });
    // Sticking out of its card.
    const card = el.parentElement?.closest('.card, .modal, .drawer, .frag');
    if (card && !inScroller) {
      const c = card.getBoundingClientRect();
      if (r.right > c.right + 3 || r.left < c.left - 3) problems.push({ kind: 'outside its card', detail: describe(el) + ` (${Math.round(r.left)}-${Math.round(r.right)} vs card ${Math.round(c.left)}-${Math.round(c.right)})` });
    }
    // Text cut off with no ellipsis and no scrollbar.
    const cs = getComputedStyle(el);
    if ((cs.overflow === 'hidden' || cs.overflowX === 'hidden') && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 3 && el.children.length === 0)
      problems.push({ kind: 'text cut off', detail: describe(el) + ` ${el.scrollWidth} > ${el.clientWidth}` });
  }
  for (const m of document.querySelectorAll('.modal, .drawer')) {
    const r = m.getBoundingClientRect();
    if (r.bottom > window.innerHeight + 2 || r.top < -2) problems.push({ kind: 'dialog taller than the window', detail: describe(m) });
  }
  return problems;
}
