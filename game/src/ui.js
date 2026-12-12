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
        const t = Math.max(0, Math.min(1, (state.rams[k] + 0.2) / 0.62));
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

  // A control held by one finger. Fires on pointerdown (no tap delay), keeps the finger captured so a
  // slide off the button doesn't drop it, shows a pressed state at once, and holds the press for at least
  // MIN_HOLD ms so a quick tap still lands on a physics step even at a low frame rate. Other fingers
  // (steering, gas) keep working: each control tracks its own pointer.
  const MIN_HOLD = 110;
  function bindHold(el, onDown, onUp) {
    let id = null;
    let at = 0;
    let timer = 0;
    const release = () => {
      timer = 0;
      if (id === null) return;
      id = null;
      el.classList.remove('pressed');
      onUp();
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (timer) { clearTimeout(timer); timer = 0; if (id !== null) { id = null; onUp(); } }
      if (id !== null) return;
      id = e.pointerId;
      at = performance.now();
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointers */ }
      el.classList.add('pressed');
      onDown();
    });
    const up = (e) => {
      e.preventDefault();
      if (e.pointerId !== id) return;
      const left = MIN_HOLD - (performance.now() - at);
      if (left > 0) { if (!timer) timer = setTimeout(release, left); } else release();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }
  // One-shot buttons (HOP, 3 WHEEL, STYLE): fire on pointerdown, flash a pressed state.
  function bindTap(el, fn) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      el.classList.add('pressed');
      setTimeout(() => el.classList.remove('pressed'), 140);
      fn();
    });
  }

  document.querySelectorAll('[data-pump]').forEach((el) => {
    const k = el.dataset.pump;
    bindHold(el, () => { touch.pump[k] = true; }, () => { touch.pump[k] = false; });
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
    const on = () => { touch.pump[k] = true; el.classList.add('on'); };
    const off = () => { touch.pump[k] = false; el.classList.remove('on'); };
    bindHold(el, on, off);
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
    if (act === 'dump') bindHold(el, () => { touch.dumpAll = true; }, () => { touch.dumpAll = false; });
    else if (act === 'stand') bindHold(el, () => { touch.stand = true; el.classList.add('on'); }, () => { touch.stand = false; el.classList.remove('on'); });
    else if (act === 'dance') bindHold(el, () => { touch.dance = true; el.classList.add('on'); }, () => { touch.dance = false; el.classList.remove('on'); });
    else bindTap(el, () => {
      if (act === 'hop') { input.hop = true; startRadio(); }
      else if (act === 'three') input.three = true;
      else if (act === 'style') setStyle(STYLES[(STYLES.indexOf(style) + 1) % STYLES.length]);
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
  $('sw-toggle').addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    swHidden = !swHidden;
    try { localStorage.setItem('lowride-sw-hidden', swHidden ? '1' : '0'); } catch (err) { /* ignore */ }
    applySw();
    if (swHidden) for (const k of Object.keys(touch.pump)) touch.pump[k] = false;
  });
  bindHold($('gas'), () => { touch.gas = true; }, () => { touch.gas = false; });
  bindHold($('sl'), () => { touch.btn = -1; $('sl').classList.add('on'); }, () => { if (touch.btn < 0) touch.btn = 0; $('sl').classList.remove('on'); });
  bindHold($('sr'), () => { touch.btn = 1; $('sr').classList.add('on'); }, () => { if (touch.btn > 0) touch.btn = 0; $('sr').classList.remove('on'); });
  // iOS: no text selection, loupe or callout while a control is held
  const noSelect = ['#touch button', '#steer', '#switchbox', '#switchbox *', '#hud button', '.pill button', '.pedals button', '#steerbtns button'];
  for (const el of document.querySelectorAll(noSelect.join(','))) {
    el.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    el.addEventListener('selectstart', (e) => e.preventDefault());
  }
  document.addEventListener('selectstart', (e) => { if (!(e.target && e.target.tagName === 'INPUT')) e.preventDefault(); });
  document.addEventListener('contextmenu', (e) => { if (e.target && e.target.closest && e.target.closest('#touch, #hud')) e.preventDefault(); });
  bindHold($('brake'), () => { touch.brake = true; }, () => { touch.brake = false; });
  bindHold($('dump'), () => { touch.dumpAll = true; }, () => { touch.dumpAll = false; });
  bindTap($('hop'), () => { input.hop = true; startRadio(); });
  bindTap($('three'), () => { input.three = true; });

  const steer = $('steer');
  let steerId = null;
  let steerX = 0;
  steer.addEventListener('pointerdown', (e) => {
    steer.setPointerCapture(e.pointerId);
    steerId = e.pointerId;
    steerX = e.clientX;
  });
  steer.addEventListener('pointermove', (e) => {
    if (e.pointerId !== steerId) return;
    touch.steer = Math.max(-1, Math.min(1, (e.clientX - steerX) / 70));
  });
  const steerEnd = () => { steerId = null; touch.steer = 0; };
  steer.addEventListener('pointerup', steerEnd);
  steer.addEventListener('pointercancel', steerEnd);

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
