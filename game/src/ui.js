const STREAM = 'https://stream.lowrideliferadio.com/stream';
const STATUS = 'https://stream.lowrideliferadio.com/status-json.xsl';
const BEST_KEY = 'lowridelife-hop-best';

export function createUI() {
  const $ = (id) => document.getElementById(id);
  const audio = $('radio');
  const input = {
    throttle: 0, brake: 0, steer: 0, reverse: false,
    pump: { F: false, B: false, L: false, R: false, FL: false, FR: false, RL: false, RR: false },
    dump: {},
    dumpAll: false,
    hop: false,
    three: false,
    stand: false,
    dance: false,
  };
  const keys = new Set();
  const touch = { btn: 0, gas: false, brake: false, steer: 0, pump: {}, dumpAll: false, stand: false, dance: false };
  let best = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
  let roundBest = 0;
  let mode = 'boot';
  let volume = 0.7;

  function remember(inches) {
    const n = Math.round(inches);
    if (n > best) {
      best = n;
      try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* private mode */ }
    }
    if (inches > roundBest) roundBest = inches;
  }

  function paint(state) {
    const contest = state.mode === 'contest';
    $('speed').textContent = String(Math.max(0, Math.round(Math.abs(state.speed) * 2.237)));
    const rev = state.speed < -0.4 || ((touch.brake || keys.has('s') || keys.has('arrowdown')) && state.speed < 1.1 && (state.mode === 'cruise' || state.mode === 'contest'));
    $('speed-label').textContent = rev ? 'R · REVERSE' : 'MPH';
    $('speed-label').classList.toggle('rev', rev);
    $('inches').textContent = contest ? String(Math.round(roundBest)) : String(Math.round(state.liveInches));
    $('inches-label').textContent = contest ? 'BEST THIS RUN' : 'HOP';
    $('timer').textContent = contest ? format(state.timer) : '';
    $('timer').hidden = !contest;
    $('best').textContent = best ? `RECORD ${best} IN` : 'NO RECORD YET';
    $('np').textContent = state.np || 'Lowride Life Radio';
    $('q-label').textContent = (state.quality || 'high').toUpperCase();
    $('btn-night').textContent = state.night ? 'DAY' : 'NIGHT';
    $('btn-night').setAttribute('aria-pressed', state.night ? 'true' : 'false');
    $('btn-play').setAttribute('aria-pressed', audio.paused ? 'false' : 'true');
    $('btn-play').textContent = audio.paused ? 'PLAY' : 'PAUSE';
    const bars = $('bars');
    if (state.rams) {
      bars.innerHTML = ['FL', 'FR', 'RL', 'RR'].map((k) => {
        const t = Math.max(0, Math.min(1, (state.rams[k] + 0.18) / 0.36));
        return `<i data-k="${k}"><b style="height:${Math.round(t * 100)}%"></b></i>`;
      }).join('');
    }
    const playing = state.mode === 'cruise' || state.mode === 'contest';
    const touchUi = /iPhone|iPad|Android/i.test(navigator.userAgent) || window.matchMedia('(pointer: coarse)').matches;
    $('title').hidden = playing;
    $('hud').hidden = state.mode === 'boot' || state.mode === 'title' || state.mode === 'credits';
    $('touch').hidden = !(playing && touchUi);
    document.body.classList.toggle('touchui', playing && touchUi);
    document.body.classList.toggle('playing', state.mode === 'cruise' || state.mode === 'contest');
    if (state.mode === 'contest' && state.timer <= 0 && !state.resultShown) {
      state.resultShown = true;
      $('result').hidden = false;
      $('result-num').textContent = `${Math.round(roundBest)} IN`;
    }
    if (state.mode !== 'contest') $('result').hidden = true;
  }

  function format(s) {
    const n = Math.max(0, Math.ceil(s));
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  }

  function sample() {
    const left = keys.has('a') || keys.has('arrowleft');
    const right = keys.has('d') || keys.has('arrowright');
    input.throttle = (keys.has('w') || keys.has('arrowup') || touch.gas) ? 1 : 0;
    input.brake = (keys.has('shift') || touch.brake) ? 1 : 0;
    input.reverse = keys.has('s') || keys.has('arrowdown') || touch.brake;
    const keySteer = (right ? 1 : 0) - (left ? 1 : 0);
    input.steer = Math.max(-1, Math.min(1, keySteer + touch.steer + touch.btn));
    input.dumpAll = keys.has('b') || touch.dumpAll;
    input.stand = keys.has('v') || touch.stand;
    input.dance = keys.has('f') || touch.dance;
    const pump = input.pump;
    for (const k of Object.keys(pump)) pump[k] = false;
    if (keys.has('i')) pump.F = true;
    if (keys.has('k')) pump.B = true;
    if (keys.has('j')) pump.L = true;
    if (keys.has('l')) pump.R = true;
    if (keys.has('q')) pump.FL = true;
    if (keys.has('e')) pump.FR = true;
    if (keys.has('z')) pump.RL = true;
    if (keys.has('x')) pump.RR = true;
    for (const [k, v] of Object.entries(touch.pump)) if (v) pump[k] = true;
    return input;
  }

  // iOS only unlocks audio when play() runs inside the gesture, with no await before it.
  function startRadio() {
    // Set the mount and call play() in this same turn. WebKit crashes if the
    // live Icecast URL is on the element before a gesture, and iOS ignores
    // play() that waits on a promise.
    if (!audio.getAttribute('src')) audio.src = STREAM;
    audio.volume = volume;
    const pending = audio.play();
    if (pending && pending.catch) pending.catch(() => {});
  }
  function toggleRadio() {
    if (audio.paused) startRadio();
    else audio.pause();
  }

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT') return;
    keys.add(e.key.toLowerCase());
    if (e.code === 'Space') { input.hop = true; e.preventDefault(); }
    if (e.key.toLowerCase() === 'g' && !e.repeat) input.three = true;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  // ---- touch controls ----
  // Every on-screen control (switches, GAS, BRAKE, steering) goes through one router that reads raw touch
  // events on iOS (each finger is tracked by its identifier, so GAS can be held while switches are tapped)
  // and pointer events for a mouse or pen. A control is released by its finger's touchend/touchcancel, and
  // also whenever a touch event's live finger list no longer has that finger, or the page loses focus,
  // is hidden or rotates. So a lost touchend can never leave a control stuck "held" and dead.
  const MIN_HOLD = 110; // a quick tap still holds long enough to land on a physics step
  const hasTouch = 'ontouchstart' in window;
  const owner = new Map(); // touch/pointer id -> control
  const allCtl = [];
  function control(el, kind, onDown, onUp) {
    if (!el) return null;
    const c = { el, kind, onDown, onUp: onUp || (() => {}), ids: new Set(), at: 0, timer: 0, held: false };
    el.__ctl = c;
    allCtl.push(c);
    return c;
  }
  function press(c, id, x) {
    owner.set(id, c);
    if (c.kind === 'tap') {
      c.el.classList.add('pressed');
      setTimeout(() => c.el.classList.remove('pressed'), 140);
      c.onDown(x);
      return;
    }
    c.ids.add(id);
    if (c.timer) { clearTimeout(c.timer); c.timer = 0; }
    if (!c.held) {
      c.held = true;
      c.at = performance.now();
      c.el.classList.add('pressed');
      c.onDown(x);
    } else if (c.move) c.move(x, true);
  }
  function finish(c) {
    c.timer = 0;
    if (!c.held || c.ids.size) return;
    c.held = false;
    c.el.classList.remove('pressed');
    c.onUp();
  }
  function release(id, now) {
    const c = owner.get(id);
    if (!c) return;
    owner.delete(id);
    if (c.kind === 'tap') return;
    c.ids.delete(id);
    if (c.ids.size || !c.held) return;
    const left = now ? 0 : MIN_HOLD - (performance.now() - c.at);
    if (left > 0) { if (!c.timer) c.timer = setTimeout(() => finish(c), left); } else finish(c);
  }
  function releaseAll() {
    for (const id of [...owner.keys()]) release(id, true);
    for (const c of allCtl) { c.ids.clear(); if (c.timer) { clearTimeout(c.timer); } finish(c); }
  }
  const ctlAt = (node, x, y) => {
    for (let n = node; n && n !== document; n = n.parentNode) if (n.__ctl) return n.__ctl;
    const hit = document.elementFromPoint(x, y);
    for (let n = hit; n && n !== document; n = n.parentNode) if (n.__ctl) return n.__ctl;
    return null;
  };
  const live = (c) => !c.el.closest('[hidden]') && c.el.offsetParent !== null;
  function reconcile(e) {
    const alive = new Set();
    for (const t of e.touches) alive.add('t' + t.identifier);
    for (const id of [...owner.keys()]) if (id[0] === 't' && !alive.has(id)) release(id, true);
  }
  document.addEventListener('touchstart', (e) => {
    reconcile(e);
    let used = false;
    for (const t of e.changedTouches) {
      const c = ctlAt(t.target, t.clientX, t.clientY);
      if (!c || !live(c)) continue;
      used = true;
      press(c, 't' + t.identifier, t.clientX);
    }
    if (used && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  document.addEventListener('touchmove', (e) => {
    let used = false;
    for (const t of e.changedTouches) {
      const c = owner.get('t' + t.identifier);
      if (c) { used = true; if (c.move) c.move(t.clientX); }
    }
    if (used && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  const touchEnd = (e) => {
    for (const t of e.changedTouches) release('t' + t.identifier);
    reconcile(e);
  };
  document.addEventListener('touchend', touchEnd, { capture: true, passive: true });
  document.addEventListener('touchcancel', touchEnd, { capture: true, passive: true });
  // mouse / pen (and touch pointers only on a browser without touch events)
  const usePtr = (e) => e.pointerType !== 'touch' || !hasTouch;
  document.addEventListener('pointerdown', (e) => {
    const c = e.target && ctlAt(e.target, e.clientX, e.clientY);
    if (!c) return;
    e.preventDefault();
    if (!usePtr(e) || !live(c)) return;
    press(c, 'p' + e.pointerId, e.clientX);
  }, { capture: true });
  window.addEventListener('pointermove', (e) => { if (!usePtr(e)) return; const c = owner.get('p' + e.pointerId); if (c && c.move) c.move(e.clientX); });
  window.addEventListener('pointerup', (e) => { if (usePtr(e)) release('p' + e.pointerId); });
  window.addEventListener('pointercancel', (e) => { if (usePtr(e)) release('p' + e.pointerId); });
  window.addEventListener('blur', releaseAll);
  window.addEventListener('pagehide', releaseAll);
  window.addEventListener('orientationchange', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  window.__releaseAll = releaseAll;
  window.__ctlState = () => ({ owners: owner.size, held: allCtl.filter((c) => c.held).map((c) => c.el.id || c.el.dataset.pump || c.el.dataset.pump2 || c.el.dataset.act) });

  const hold = (el, on, off) => control(el, 'hold', on, off);
  const tap = (el, fn) => control(el, 'tap', fn);

  document.querySelectorAll('[data-pump]').forEach((el) => {
    const k = el.dataset.pump;
    hold(el, () => { touch.pump[k] = true; }, () => { touch.pump[k] = false; });
  });
  // Switch boxes: classic buttons, blue billet, ball-tip. One saved choice, same hydraulic inputs.
  const STYLES = ['classic', 'billet', 'ball'];
  let style = 'classic';
  try { style = localStorage.getItem('lowride-switch') || 'classic'; } catch (err) { /* private mode */ }
  if (!STYLES.includes(style)) style = 'classic';
  const setStyle = (name) => {
    style = name;
    document.body.dataset.sw = name;
    try { localStorage.setItem('lowride-switch', name); } catch (err) { /* ignore */ }
  };
  setStyle(style);
  const togs = {};
  document.querySelectorAll('[data-pump2]').forEach((el) => {
    const k = el.dataset.pump2;
    togs[k] = el;
    hold(el, () => { touch.pump[k] = true; el.classList.add('on'); }, () => { touch.pump[k] = false; el.classList.remove('on'); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  const TOGKEYS = { F: 'i', B: 'k', L: 'j', R: 'l', FL: 'q', FR: 'e', RL: 'z', RR: 'x' };
  window.setInterval(() => {
    for (const [k, key] of Object.entries(TOGKEYS)) {
      const el = togs[k];
      if (el) el.classList.toggle('on', keys.has(key) || !!touch.pump[k]);
    }
  }, 50);
  document.querySelectorAll('[data-act]').forEach((el) => {
    const act = el.dataset.act;
    if (act === 'dump') hold(el, () => { touch.dumpAll = true; }, () => { touch.dumpAll = false; });
    else if (act === 'stand') hold(el, () => { touch.stand = true; el.classList.add('on'); }, () => { touch.stand = false; el.classList.remove('on'); });
    else if (act === 'dance') hold(el, () => { touch.dance = true; el.classList.add('on'); }, () => { touch.dance = false; el.classList.remove('on'); });
    else tap(el, () => {
      if (act === 'hop') { input.hop = true; startRadio(); }
      else if (act === 'three') input.three = true;
      else if (act === 'style') { releaseAll(); setStyle(STYLES[(STYLES.indexOf(style) + 1) % STYLES.length]); }
    });
  });
  window.__setSwitchStyle = setStyle;
  let swHidden = false;
  try { swHidden = localStorage.getItem('lowride-sw-hidden') === '1'; } catch (err) { /* private mode */ }
  const applySw = () => {
    document.body.classList.toggle('sw-hidden', swHidden);
    const b = $('sw-toggle');
    if (b) { b.setAttribute('aria-pressed', swHidden ? 'false' : 'true'); b.classList.toggle('off', swHidden); }
  };
  applySw();
  tap($('sw-toggle'), () => {
    swHidden = !swHidden;
    try { localStorage.setItem('lowride-sw-hidden', swHidden ? '1' : '0'); } catch (err) { /* ignore */ }
    applySw();
    if (swHidden) for (const c of allCtl) if (c.el.closest('#switch, #switchbox')) { for (const id of [...c.ids]) release(id, true); }
  });
  hold($('gas'), () => { touch.gas = true; }, () => { touch.gas = false; });
  hold($('sl'), () => { touch.btn = -1; $('sl').classList.add('on'); }, () => { if (touch.btn < 0) touch.btn = 0; $('sl').classList.remove('on'); });
  hold($('sr'), () => { touch.btn = 1; $('sr').classList.add('on'); }, () => { if (touch.btn > 0) touch.btn = 0; $('sr').classList.remove('on'); });
  // iOS: no text selection, loupe or callout while a control is held
  document.addEventListener('selectstart', (e) => { if (!(e.target && e.target.tagName === 'INPUT')) e.preventDefault(); });
  document.addEventListener('contextmenu', (e) => { if (e.target && e.target.closest && e.target.closest('#touch, #hud')) e.preventDefault(); });
  hold($('brake'), () => { touch.brake = true; }, () => { touch.brake = false; });
  hold($('dump'), () => { touch.dumpAll = true; }, () => { touch.dumpAll = false; });
  tap($('hop'), () => { input.hop = true; startRadio(); });
  tap($('three'), () => { input.three = true; });

  // steering ring: drag left/right from where the finger landed
  let steerX = 0;
  const steerCtl = hold($('steer'), (x) => { steerX = x; touch.steer = 0; }, () => { touch.steer = 0; });
  steerCtl.move = (x, restart) => { if (restart) steerX = x; touch.steer = Math.max(-1, Math.min(1, (x - steerX) / 70)); };

  $('vol').addEventListener('input', (e) => {
    volume = Number(e.target.value);
    audio.volume = volume;
  });
  $('btn-play').addEventListener('pointerdown', (e) => { e.preventDefault(); toggleRadio(); });

  async function pollNowPlaying() {
    try {
      const res = await fetch(STATUS, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const sources = [].concat(data.icestats?.source || []);
      const live = sources.find((s) => (s.server_name || '').includes('Lowride') && s.title) || sources.find((s) => s.title);
      if (live && live.title) $('np').dataset.title = live.title;
    } catch (e) { /* station status is optional */ }
  }
  pollNowPlaying();
  setInterval(pollNowPlaying, 20000);

  function goFullscreen() {
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      const p = req.call(el);
      if (p && p.catch) p.catch(() => {});
    }
    try {
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
    } catch (e) { /* iOS ignores orientation.lock outside a home-screen app */ }
  }
  $('fs').addEventListener('pointerdown', (e) => { e.preventDefault(); goFullscreen(); });

  return {
    input, audio, sample, startRadio, paint, remember,
    get best() { return best; },
    resetRound() { roundBest = 0; },
    npTitle() { return $('np').dataset.title || ''; },
  };
}
