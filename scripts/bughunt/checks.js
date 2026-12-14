// Full bug pass checks (CZN - Full Bug Pass Plan, 2026-10-25): what looks broken on the current screen.
// Extends measure.js with overlapping text, header/column alignment, broken images and unlabeled buttons.
() => {
  const problems = [];
  const add = (kind, detail) => problems.push({ kind, detail });
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const describe = (el) => {
    const t = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    const id = el.getAttribute('data-testid');
    const cls = typeof el.className === 'string' ? el.className.split(' ').filter(Boolean).slice(0, 2).join('.') : '';
    return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ''}${cls ? '.' + cls : ''} "${t}"`;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };
  // Inside a container that scrolls or clips sideways (carousels, tables): its own edges count, not the window's.
  const clipper = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (['auto', 'scroll', 'hidden', 'clip'].includes(cs.overflowX)) return p;
    }
    return null;
  };

  for (const se of [document.scrollingElement, document.querySelector('main.main')].filter(Boolean))
    if (se.scrollWidth > se.clientWidth + 1) add('page scrolls sideways', `${se.tagName} ${se.scrollWidth} > ${se.clientWidth}`);

  const els = [...document.querySelectorAll('button, .badge, .chip, h1, h2, h3, h4, label, td, th, .btn, input, select, .frag, .slot-card, .card, p, span, a')].filter(visible);
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const clip = clipper(el);
    if (!clip && r.right > vw + 2) add('off the window', describe(el) + ` right=${Math.round(r.right)} vw=${vw}`);
    const card = el.parentElement?.closest('.card, .modal, .drawer, .frag');
    if (card && (!clip || card.contains(clip))) {
      const c = card.getBoundingClientRect();
      if (!clip && (r.right > c.right + 3 || r.left < c.left - 3)) add('outside its card', describe(el) + ` (${Math.round(r.left)}-${Math.round(r.right)} vs card ${Math.round(c.left)}-${Math.round(c.right)})`);
    }
    const cs = getComputedStyle(el);
    if (el.children.length === 0 && (cs.overflow === 'hidden' || cs.overflowX === 'hidden') && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 3)
      add('text cut off', describe(el) + ` ${el.scrollWidth} > ${el.clientWidth}`);
    if (el.children.length === 0 && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 3 && !el.title && !el.closest('[title]'))
      add('text shortened with … and no hover text', describe(el));
  }

  // Overlapping text: leaf elements with text whose visible boxes cross (neither inside the other). The box is
  // clipped by every scrolling or clipping parent, so content scrolled out of view does not count, and elements
  // in different layers (sticky headers, the status bar, menus and dialogs drawn over the page) are skipped.
  const layer = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.position === 'fixed' || cs.position === 'sticky' || (cs.position === 'absolute' && cs.zIndex !== 'auto')) return p;
    }
    return null;
  };
  const clipped = (el) => {
    let r = el.getBoundingClientRect();
    let [l, t, rt, b] = [r.left, r.top, r.right, r.bottom];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const c = p.getBoundingClientRect();
        [l, t, rt, b] = [Math.max(l, c.left), Math.max(t, c.top), Math.min(rt, c.right), Math.min(b, c.bottom)];
      }
    }
    return { left: l, top: t, right: rt, bottom: b, width: rt - l, height: b - t };
  };
  const leaves = els.filter((el) => el.children.length === 0 && (el.innerText || '').trim().length > 0);
  const rects = leaves.map(clipped);
  const layers = leaves.map(layer);
  const cell = 80;
  const grid = new Map();
  leaves.forEach((el, i) => {
    const r = rects[i];
    if (r.width < 2 || r.height < 2) return;
    for (let x = Math.floor(r.left / cell); x <= Math.floor(r.right / cell); x++)
      for (let y = Math.floor(r.top / cell); y <= Math.floor(r.bottom / cell); y++) {
        const k = x + ',' + y;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
  });
  const seen = new Set();
  for (const ids of grid.values())
    for (let a = 0; a < ids.length; a++)
      for (let b = a + 1; b < ids.length; b++) {
        const [i, j] = [ids[a], ids[b]];
        const key = i < j ? i + ':' + j : j + ':' + i;
        if (seen.has(key)) continue;
        seen.add(key);
        const [p, q] = [leaves[i], leaves[j]];
        if (p.contains(q) || q.contains(p) || layers[i] !== layers[j]) continue;
        const [r, s] = [rects[i], rects[j]];
        const w = Math.min(r.right, s.right) - Math.max(r.left, s.left);
        const h = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top);
        if (w < 3 || h < 3) continue;
        const small = Math.min(r.width * r.height, s.width * s.height);
        if ((w * h) / small <= 0.25) continue;
        // 5.0.129: an inline element that wraps onto two lines has a bounding box over both lines (a keyword split across a line end);
        // compare its line boxes instead, so only real overlaps count.
        const boxes = (el) => Array.from(el.getClientRects()).filter((x) => x.width >= 2 && x.height >= 2);
        const [pb, qb] = [boxes(p), boxes(q)];
        if (pb.length > 1 || qb.length > 1) {
          const real = pb.some((x) => qb.some((y) => {
            const ow = Math.min(x.right, y.right) - Math.max(x.left, y.left);
            const oh = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
            return ow >= 3 && oh >= 3 && (ow * oh) / Math.min(x.width * x.height, y.width * y.height) > 0.25;
          }));
          if (!real) continue;
        }
        add('overlapping text', `${describe(p)} × ${describe(q)}`);
      }

  // Tables: a header aligned differently from the values under it.
  for (const t of document.querySelectorAll('table')) {
    if (!visible(t)) continue;
    const head = t.tHead?.rows[t.tHead.rows.length - 1] ?? t.rows[0];
    const body = [...(t.tBodies[0]?.rows ?? [])].find((r) => r !== head && r.cells.length === head?.cells.length);
    if (!head || !body || [...head.cells].some((c) => c.colSpan > 1)) continue;
    [...head.cells].forEach((th, i) => {
      const td = body.cells[i];
      const txt = (td.innerText || '').trim();
      if (!txt || !(th.innerText || '').trim()) return;
      const side = (el) => {
        const a = getComputedStyle(el).textAlign;
        if (a === 'start' || a === 'left' || a === '-webkit-left') return 'left';
        if (a === 'end' || a === 'right' || a === '-webkit-right') return 'right';
        return a;
      };
      // A flex cell (or a cell holding one full-width flex box) aligns by justify-content instead.
      const flexSide = (el) => {
        const only = el.children.length === 1 && ![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) ? el.firstElementChild : null;
        const box = getComputedStyle(el).display.includes('flex') ? el : only && only.getBoundingClientRect().width >= el.clientWidth * 0.9 && getComputedStyle(only).display.includes('flex') ? only : null;
        if (!box) return null;
        const j = getComputedStyle(box).justifyContent;
        return { 'flex-end': 'right', end: 'right', right: 'right', center: 'center' }[j] ?? 'left';
      };
      const a = flexSide(th) ?? side(th);
      const b = flexSide(td) ?? side(td);
      if (a !== b) add('header not aligned with its column', `"${th.innerText.trim().slice(0, 30)}" is ${a}, its values ("${txt.slice(0, 20)}") ${b}`);
    });
  }

  for (const img of document.querySelectorAll('img'))
    if (visible(img) && img.complete && img.naturalWidth === 0) add('image did not load', (img.getAttribute('src') || '').slice(-80));

  for (const b of document.querySelectorAll('button, [role=button], a'))
    if (visible(b) && !(b.innerText || '').trim() && !b.getAttribute('aria-label') && !b.title && !b.closest('[title]') && !b.querySelector('[title], img[alt]:not([alt=""])'))
      add('button with no label or hover text', describe(b) + ' ' + (b.outerHTML.slice(0, 80)));

  for (const m of document.querySelectorAll('.modal, .drawer')) {
    const r = m.getBoundingClientRect();
    if (visible(m) && (r.bottom > vh + 2 || r.top < -2)) add('dialog taller than the window', describe(m));
  }
  // Dedupe: same kind and detail once.
  const out = new Map();
  for (const p of problems) out.set(p.kind + '|' + p.detail, p);
  return [...out.values()];
}
