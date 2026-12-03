/* Deck selector head unit: labels the preset keys (app.js builds them), mirrors the current deck
   into the LCD index + knob angle. Uses only the existing hooks: .dots buttons, #deckName, aria-current.
   SHOP and SCHED are jump keys placed before the four deck presets. */
(function () {
  const root = document.querySelector('.switcher.hu'); if (!root) return;
  const dots = root.querySelector('.dots'), name = document.getElementById('deckName'), idx = document.getElementById('huIdx');
  const SHORT = {nightrider: 'NIGHT', multicd: 'MULTI-CD', stack: 'STACK', touch: 'TOUCH'};
  function label() {
    const D = window.ETB_DECKS || [];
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
  function marq() {   // head-unit style scroll when the deck name is wider than the LCD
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
