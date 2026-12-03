/* Deck selector head unit: labels the preset keys (app.js builds them), mirrors the current deck
   into the LCD index + knob angle, and plays a quiet tactile click that never touches the stream graph.
   SHOP and SCHED are the only keys that scroll the page. Extra skins register via ETB_REGISTER_DECK. */
(function () {
  /* ---------- quiet UI beep (own AudioContext, never the stream) ---------- */
  let ac, unlocked = false;
  const unlock = () => {
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      unlocked = true;
    } catch (_) {}
  };
  function beep() {
    if (window.ETB_MUTED || document.documentElement.classList.contains('stream-muted')) return;
    unlock(); if (!ac) return;
    try {
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = 'square'; o.frequency.setValueAtTime(2100, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.036);
      f.type = 'lowpass'; f.frequency.value = 3400;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.028, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      o.connect(f); f.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + 0.05);
    } catch (_) {}
  }
  window.ETB_BEEP = {unlock, hit: beep};
  document.addEventListener('pointerdown', e => {
    unlock();
    if (e.target.closest('.switcher.hu button, #deck .k, #deck button, .bar button, .pgrid button, .mini-k')) beep();
  }, {passive: true});

  const root = document.querySelector('.switcher.hu'); if (!root) return;
  const dots = root.querySelector('.dots'), name = document.getElementById('deckName'), idx = document.getElementById('huIdx');
  const SHORT = {nightrider: 'NIGHT', multicd: 'MULTI-CD', stack: 'STACK', touch: 'TOUCH', pioneer: 'PIONEER', deh990: 'DEH-990', alpine: 'ALPINE', fxm88: 'FX-M88'};
  function label() {
    const D = window.ETB_DECKS || [];
    const n = D.length, count = document.getElementById('huDeckCount');
    if (count) count.textContent = n + '-DECK SELECTOR';
    root.style.setProperty('--hu-n', String(2 + n));   // SHOP + SCHED + decks
    dots.querySelectorAll('button').forEach((b, i) => {
      if (b.dataset.hu) return; b.dataset.hu = '1'; b.classList.add('hu-k', 'hu-pre');
      const d = D[i] || {}; b.innerHTML = `<i class="led"></i><b>${i + 3}</b><small class="silk">${SHORT[d.id] || (d.name || '').toUpperCase()}</small>`;
    });
  }
  function sync() {
    label();
    const all = [...dots.querySelectorAll('button')], vis = all.filter(b => !b.hidden);
    const cur = all.findIndex(b => b.getAttribute('aria-current') === 'true');
    const n = Math.max(0, vis.indexOf(all[cur]));
    if (idx) idx.textContent = `${n + 1}/${vis.length || all.length}`;
    root.style.setProperty('--hu-rot', (-120 + (vis.length > 1 ? n * 240 / (vis.length - 1) : 0)) + 'deg');
    const t = (name.textContent || '').replace(/\s*·\s*/, '  ');
    name.dataset.t = t;
    requestAnimationFrame(marq);
  }
  function marq() {
    name.style.setProperty('--hu-dur', '0s'); const over = name.scrollWidth - name.clientWidth;
    if (over > 2) { name.style.setProperty('--hu-over', over + 8 + 'px'); name.style.setProperty('--hu-dur', Math.max(4, over / 14) + 's'); }
  }
  addEventListener('resize', () => requestAnimationFrame(marq));
  new MutationObserver(sync).observe(name, {childList: true, characterData: true, subtree: true});
  new MutationObserver(sync).observe(dots, {attributes: true, subtree: true, childList: true, attributeFilter: ['aria-current', 'hidden']});
  root.querySelectorAll('.hu-jump[data-jump]').forEach(b => {
    b.addEventListener('click', () => {
      const t = document.querySelector(b.getAttribute('data-jump')); if (!t) return;
      t.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
    });
  });
  sync();
})();
