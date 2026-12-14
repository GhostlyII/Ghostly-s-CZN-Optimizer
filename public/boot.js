// Start-up screen. Runs before the app's code (plain script, no modules) and drives the screen in
// index.html, which stays on top of the app until it is ready:
//   window.__boot.to(p, label)  real loading step reached: the bar heads for p% and its terminal lines type out
//   window.__boot.done()        app ready: the remaining lines type out, the bar fills to 100%, the screen fades
// Between steps the bar keeps creeping towards the next one, so it always moves. The screen stays at
// least MIN_MS once visible, long enough to read; the terminal uses the player's accent colour when
// one is set (saved by the app as czno.bootAccent), otherwise terminal green.
(function () {
  var MIN_MS = 1100;
  var motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var shown = 0; // % drawn
  var reached = 0; // last real step
  var next = 30; // where the creep may go before the next step
  var finishing = false;
  var steps = [
    [10, 30],
    [30, 55],
    [55, 80],
    [80, 95],
  ];
  var LINES = {
    10: ['boot sequence ......... start', 'opening the app window', 'preparing local tools'],
    45: ['app code loaded', 'preparing game data'],
    70: ['reading your saved data', 'checking shared settings'],
    100: ['saved data loaded', 'ready'],
  };
  // After "Restart as administrator" the new copy waits for the old one to save and close first.
  // The "saved" line comes with the data step: the app reads data only once the old copy has exited.
  if (/[?&]restart=1/.test(location.search)) {
    LINES[10] = ['restart as administrator', 'previous copy ......... closing'].concat(LINES[10].slice(1));
    LINES[70] = ['waiting for saved data'].concat(LINES[70]);
  }
  var queue = []; // lines still to type
  var TOTAL = LINES[10].length + LINES[45].length + LINES[70].length + LINES[100].length; // lines in LINES
  var typed = 0; // lines fully typed
  var typing = null; // { el, text, at }
  var visibleSince = null;
  var last = null;

  function el(id) {
    return document.getElementById(id);
  }

  // Accent colour for the terminal and logo.
  var accent = '#39ff88';
  try {
    var saved = localStorage.getItem('czno.bootAccent');
    if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) accent = saved;
  } catch (e) {
    /* no storage: terminal green */
  }
  var boot = el('boot');
  if (boot) boot.style.setProperty('--boot-accent', accent);

  // Logo: six segments, one per Memory Fragment slot (as in the app's sidebar).
  var segs = el('boot-segs');
  if (segs) {
    var ns = 'http://www.w3.org/2000/svg';
    for (var s = 0; s < 6; s++) {
      var a0 = ((s * 60 - 90) * Math.PI) / 180 + 0.06;
      var a1 = (((s + 1) * 60 - 90) * Math.PI) / 180 - 0.06;
      var pt = function (a, r) {
        return (16 + r * Math.cos(a)).toFixed(2) + ',' + (16 + r * Math.sin(a)).toFixed(2);
      };
      var poly = document.createElementNS(ns, 'polygon');
      poly.setAttribute('points', pt(a0, 6.5) + ' ' + pt(a0, 14) + ' ' + pt(a1, 14) + ' ' + pt(a1, 6.5));
      poly.setAttribute('fill', s % 2 ? accent : '#e7eaf1');
      poly.setAttribute('opacity', String(0.55 + s * 0.07));
      segs.appendChild(poly);
    }
  }

  function addLines(key) {
    var list = LINES[key];
    if (list) for (var i = 0; i < list.length; i++) queue.push(list[i]);
  }

  function typeStep(dt) {
    var term = el('boot-term');
    if (!term) return;
    if (!typing && queue.length) {
      var line = document.createElement('div');
      var text = document.createElement('span');
      var cursor = document.createElement('span');
      cursor.className = 'boot-cursor';
      line.appendChild(text);
      line.appendChild(cursor);
      var old = term.querySelectorAll('.boot-cursor');
      for (var k = 0; k < old.length; k++) old[k].remove();
      term.appendChild(line);
      while (term.children.length > 7) term.removeChild(term.firstChild);
      typing = { el: text, text: '> ' + queue.shift(), at: 0 };
    }
    if (typing) {
      typing.at = motion && motion.matches ? typing.text.length : Math.min(typing.text.length, typing.at + Math.max(1, Math.round(dt / 5)));
      typing.el.textContent = typing.text.slice(0, typing.at);
      if (typing.at >= typing.text.length) {
        typing = null;
        typed++;
      }
    }
  }

  function frame(now) {
    if (visibleSince === null) visibleSince = now;
    var dt = last === null ? 16 : Math.min(100, now - last);
    last = now;
    if (!boot || !boot.parentNode) return;
    typeStep(dt);
    var linesLeft = typing !== null || queue.length > 0;
    // The bar follows the terminal (each typed line moves it on) and never passes the real loading
    // step reached, so a slow start holds it back and a fast one still reads naturally.
    var byLines = 4 + (typed / TOTAL) * 96;
    var cap = finishing ? 100 : next - 0.5;
    var target = Math.min(cap, byLines);
    shown = motion && motion.matches ? target : shown + (target - shown) * Math.min(1, 0.14 * (dt / 16));
    var bar = el('boot-fill');
    if (bar) bar.style.width = shown.toFixed(1) + '%';
    var pct = el('boot-pct');
    if (pct) pct.textContent = Math.round(shown) + '%';
    if (finishing && !linesLeft && shown > 99.5 && now - visibleSince >= MIN_MS) {
      if (bar) bar.style.width = '100%';
      if (pct) pct.textContent = '100%';
      boot.classList.add('boot-out');
      setTimeout(function () {
        if (boot.parentNode) boot.parentNode.removeChild(boot);
      }, motion && motion.matches ? 0 : 260);
      return;
    }
    requestAnimationFrame(frame);
  }

  window.__boot = {
    to: function (p, text) {
      if (p <= reached) return;
      reached = p;
      next = 99;
      for (var i = 0; i < steps.length; i++)
        if (p < steps[i][1]) {
          next = steps[i][1];
          break;
        }
      addLines(p);
      var label = el('boot-label');
      if (text && label) label.textContent = text;
    },
    done: function (message) {
      if (finishing) return;
      finishing = true;
      if (message) LINES[100] = ['startup needs attention', message];
      addLines(100);
    },
  };
  window.__boot.to(10, 'Starting…');
  requestAnimationFrame(frame);
})();
