/* Jet Life Radio — car-deck player, deck switcher, now playing, sections. No framework. */
(function () {
  const C = window.ETB_SITE, DECKS = window.ETB_DECKS, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  function paintMiniText(title, artist) {
    const tEl = $('#miniTitle'), aEl = $('#miniArtist');
    if (tEl) tEl.textContent = title || '';
    const dup = document.querySelector('.mini-title-dup');
    if (dup) dup.textContent = title || '';
    if (aEl) aEl.textContent = artist || '';
    const mq = tEl && tEl.closest('.mini-marquee');
    if (mq) {
      mq.classList.remove('scroll');
      void mq.offsetWidth;
      mq.classList.toggle('scroll', tEl.scrollWidth > mq.clientWidth + 2);
    }
  }

  const Q = new URLSearchParams(location.search), DEMO = Q.has('demo');
  // PRE-LAUNCH: the site can go live before the stream server exists (config.js prelaunch:true or no api).
  // No fake numbers: the player says the stream is launching soon and nothing tries to connect.
  const PRE = !DEMO && (!!window.ETB_SITE.prelaunch || !window.ETB_SITE.api);
  if (PRE) document.documentElement.classList.add('prelaunch');
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const st = {np: {}, npAt: 0, show: '', vfd: null, t: 0, spec: new Float32Array(64), peaks: new Float32Array(64), levelL: 0, levelR: 0, playing: false, live: false, loud: false,
    title: 'JET LIFE RADIO · LIVE 24/7', listeners: 0, mode: 0, vol: 1, muted: false, section: 0, boot: 1, eqPreset: localStorage.getItem('etb.eq') || 'FLAT', illum: localStorage.getItem('etb.illum') || 'amber'};
  /* Volume: 0–1 is 0–100% and is LINEAR. 100% = unity. Past 1.0 is extra makeup gain up to 5×
     via a dry GainNode only (no EQ, compressor, or waveshaper in the audible path). New visitors
     start at 100%. Remembered as etb.vol. */
  const VOL = {
    STEP: 0.05, UNITY: 1, MAX: 1.5, BOOST: 5, ACCENT: '#7EC8E3',
    gain(v) { v = +v; if (!(v > 0)) return 0; if (v <= this.UNITY) return v; return 1 + (v - this.UNITY) / (this.MAX - this.UNITY) * (this.BOOST - 1); },
    volForGain(g) { g = +g; if (!(g > 0)) return 0; if (g <= 1) return g; return this.UNITY + (g - 1) / (this.BOOST - 1) * (this.MAX - this.UNITY); },
    boosting(s) { return !s.muted && s.vol > this.UNITY + 1e-9; },
    caption(s) { return this.boosting(s) ? 'BST' : 'VOL'; },
    seg(s) { if (s.muted) return 'MU'; return this.boosting(s) ? this.gain(s.vol).toFixed(1) : String(Math.round(s.vol * 40)).padStart(2, '0'); },
    line(s) { if (s.muted) return 'MUTE'; return this.boosting(s) ? 'BOOST ' + this.gain(s.vol).toFixed(1) + '\u00d7' : 'VOL ' + Math.round(s.vol * 100) + '%'; },
    deckLine(s) { if (s.muted) return 'VOL --'; return this.boosting(s) ? 'BOOST ' + this.gain(s.vol).toFixed(1) + 'X' : 'VOL ' + Math.round(s.vol * 40); }
  };
  window.ETB_VOL = VOL;
  try { const saved = parseFloat(localStorage.getItem('etb.vol')); if (Number.isFinite(saved)) st.vol = Math.max(0, Math.min(VOL.MAX, saved)); } catch (_) {}
  if (DEMO) document.documentElement.classList.add('demo');
  st.viz = -1; if (window.ETB_VIZ) ETB_VIZ.init(st);   // Spectrum Analyzer pattern (-1 = normal display)

  /* ---------------- audio: the <audio> element is the source of truth.
     createMediaElementSource mutes native element output, so the audible path is the dry
     tap: mediaSrc → gain → analysers → destination. Zero EQ, compressor, or waveshaper.
     At 100% and below, gain is just volume. Boost past 100% is the same gain node, up to 5×.

     iOS Safari: au.play() MUST be called synchronously in the user tap (deck, mini-player,
     or lock-screen MediaSession). Do not await AudioContext.resume() (or anything else)
     before play() — that drops the gesture and play() is rejected, so nothing is audible.
     resume() still runs in the same tick, but is not awaited. createMediaElementSource is
     created once only, and only after the context is running; if it is not running within
     ~1s, leave the element un-routed so speakers still work and use the fallback meter.
     Never swap the element while playing. crossOrigin is set once, before any src. */
  /* Playback-only audio session. This page never opens a microphone, so tell iOS it is plain music playback.
     'playback' keeps the car on normal stereo Bluetooth (A2DP) instead of the muffled hands-free call profile (HFP).
     Set before every play() and reconnect, because Safari can drop it when the session is interrupted.
     It is synchronous and does not touch the user-gesture rule for au.play(). */
  function lockPlaybackSession() { try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (_) {} }
  const IOSUA = /iPhone|iPad|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  lockPlaybackSession();
  const au = new Audio();
  au.crossOrigin = 'anonymous';
  au.preload = 'none';
  au.playsInline = true;
  au.setAttribute('playsinline', '');
  au.setAttribute('webkit-playsinline', '');
  au.setAttribute('crossorigin', 'anonymous');
  window.ETB_AUDIO = au;
  if (!au.isConnected) {
    au.setAttribute('aria-hidden', 'true');
    au.controls = false;
    au.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0;overflow:hidden;';
    (document.body || document.documentElement).appendChild(au);
  }
  let ac = null, mediaSrc = null, an = null, anv = null, gain = null, meter = null, freq = null, wave = null, vfreq = null, vwave = null;
  let routed = false, nativeOnly = false, hookTimer = 0;
  const PATH_GRAPH = 'mediaSrc→gain→anv→an→meter→destination';
  const PATH_ELEM = 'element';
  let AUDIBLE_PATH = PATH_ELEM;
  function makeAC() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    return new Ctx();   // bare context, like the original player. No sampleRate option and no latency hint, so iOS can keep the phone's Bluetooth route.
  }
  function resumeAC() {
    if (!ac) return;
    if (ac.state !== 'running') ac.resume().catch(() => {});
  }
  function hookGraph() {
    if (routed || mediaSrc || nativeOnly) return;
    if (!ac || ac.state !== 'running') return;
    // iOS Safari outputs SILENCE for an HLS element routed through Web Audio, so HLS always stays on the plain element.
    if (window.ETB_STREAMS && ETB_STREAMS.kind === 'hls') { nativeOnly = true; AUDIBLE_PATH = PATH_ELEM; return; }
    try {
      mediaSrc = ac.createMediaElementSource(au);
      routed = true;
      if (window.ETB_STREAMS) ETB_STREAMS.st.noHls = true;   // a routed element can never play HLS later
    } catch (_) {
      mediaSrc = null;
      return;
    }
    try {
      gain = ac.createGain();
      an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.32;
      anv = ac.createAnalyser(); anv.fftSize = 4096; anv.smoothingTimeConstant = 0.16; anv.minDecibels = -85; anv.maxDecibels = -18;
      meter = ac.createAnalyser(); meter.fftSize = 2048; meter.smoothingTimeConstant = 0;
      mediaSrc.connect(gain); gain.connect(anv); anv.connect(an); an.connect(meter); meter.connect(ac.destination);
      freq = new Uint8Array(an.frequencyBinCount); wave = new Uint8Array(an.fftSize); vfreq = new Uint8Array(anv.frequencyBinCount); vwave = new Uint8Array(anv.fftSize);
      AUDIBLE_PATH = PATH_GRAPH;
      st.sr = ac.sampleRate; applyVol();
    } catch (_) {
      an = anv = meter = gain = null; freq = wave = vfreq = vwave = null;
      try { mediaSrc.connect(ac.destination); } catch (e2) {}
      AUDIBLE_PATH = PATH_GRAPH;
      try { applyVol(); } catch (e2) {}
    }
  }
  function armHook() {
    if (routed || nativeOnly) return;
    if (!ac) ac = makeAC();
    resumeAC();
    hookGraph();
    if (routed || hookTimer) return;
    const t0 = performance.now();
    const tick = () => {
      hookTimer = 0;
      if (routed || nativeOnly) return;
      if (ac && ac.state === 'running') { hookGraph(); return; }
      if (performance.now() - t0 >= 1000) { nativeOnly = true; AUDIBLE_PATH = PATH_ELEM; return; }
      resumeAC();
      hookTimer = setTimeout(tick, 50);
    };
    hookTimer = setTimeout(tick, 50);
  }
  function tryHookFromGesture() {
    if (!P.want) return;
    if (!ac && !nativeOnly) ac = makeAC();
    resumeAC();
    if (ac && ac.state === 'running') { nativeOnly = false; hookGraph(); }
  }
  function applyEQ() { /* Stack EQ is display-only. It never enters the audible path. */ }
  function paintVol() {
    const r = document.getElementById('volReadout');
    if (r) { r.textContent = VOL.line(st); r.classList.toggle('boost', VOL.boosting(st)); r.classList.toggle('muted', !!st.muted); }
  }
  function applyVol() {
    document.documentElement.classList.toggle('stream-muted', !!st.muted); window.ETB_MUTED = !!st.muted;
    const g = st.muted ? 0 : VOL.gain(st.vol);
    if (gain) { au.volume = 1; gain.gain.value = g; }
    else au.volume = Math.min(1, g);
    if (PRE && window.ETB_TEST) { ETB_TEST.setMuted(!!st.muted); ETB_TEST.setVolume(st.muted ? 0 : Math.min(1, st.vol)); }   // prelaunch test track (YouTube) has no Web Audio path; 100% = full
    paintVol();
  }
  VOL.set = function (v, mute) {
    if (v != null && Number.isFinite(+v)) st.vol = Math.max(0, Math.min(VOL.MAX, +(+v).toFixed(2)));
    if (mute != null) st.muted = !!mute;
    applyVol();
    try { localStorage.setItem('etb.vol', String(st.vol)); } catch (_) {}
    return {vol: st.vol, muted: st.muted, gain: st.muted ? 0 : VOL.gain(st.vol), boost: VOL.boosting(st)};
  };
  window.ETB_METER = {
    snapshot() {
      const out = {vol: st.vol, muted: !!st.muted, gain: st.muted ? 0 : VOL.gain(st.vol), boost: VOL.boosting(st), peak: 0, rms: 0, hasGraph: !!ac, sampleRate: ac ? ac.sampleRate : 0, eqPreset: st.eqPreset || 'FLAT', eqInPath: false, limInPath: false, clipInPath: false, path: AUDIBLE_PATH, acState: ac ? ac.state : 'none', inDom: !!(au && au.isConnected), crossOrigin: au ? au.crossOrigin : '', silentFor: st.silentFor || 0, hooked: !!mediaSrc, routed: !!routed, nativeOnly: !!nativeOnly};
      const node = meter || an; if (!node) return out;
      let buf;
      if (node.getFloatTimeDomainData) { buf = new Float32Array(node.fftSize); node.getFloatTimeDomainData(buf); }
      else { const u = new Uint8Array(node.fftSize); node.getByteTimeDomainData(u); buf = Float32Array.from(u, x => (x - 128) / 128); }
      let p = 0, s = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > p) p = a; s += buf[i] * buf[i]; }
      out.peak = p; out.rms = Math.sqrt(s / buf.length); out.rawMax = st.rawMax || 0; out.real = !!st.real; return out;
    },
    bands() {
      if (!an || !ac || !an.getFloatFrequencyData) return null;
      const data = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(data);
      const hz = ac.sampleRate / (2 * data.length);
      const band = (lo, hi) => { let s = 0, c = 0; for (let i = 0; i < data.length; i++) { const f = i * hz; if (f >= lo && f < hi && isFinite(data[i])) { s += Math.pow(10, data[i] / 10); c++; } } return c ? s / c : 0; };
      return {sr: ac.sampleRate, bass: band(60, 200), mid: band(500, 2000), high: band(8000, 16000), air: band(12000, 18000)};
    },
    diag() {
      return {ac: ac ? ac.state : 'none', hooked: !!mediaSrc, routed: !!routed, nativeOnly: !!nativeOnly, inDom: !!(au && au.isConnected), crossOrigin: au && au.crossOrigin, src: (au && (au.currentSrc || au.src) || '').slice(0, 160), paused: !!(au && au.paused), currentTime: au ? au.currentTime : 0, playing: !!st.playing, muted: !!st.muted, real: !!st.real, rawMax: st.rawMax || 0, silentFor: +(st.silentFor || 0).toFixed(2), beat: +(st.beat || 0).toFixed(3), path: AUDIBLE_PATH, tapOn: !!tap.on, tapMax: tap.max || 0, tapScheduled: +(tap.nextT || 0).toFixed(2), acTime: ac ? +ac.currentTime.toFixed(2) : 0};
    }
  };
  /* One persistent <audio> element. Never replace it, and never replace src while a session is alive.
     Reconnect only on a real au.error, or if we want to play and the element is paused after play() failed.
     Do not flip MP3/AAC. Do not treat a frozen currentTime as a stall (iOS live Icecast often does not advance it). */
  const SOURCES = [(C.streams || {}).mp3, (C.streams || {}).aac].concat(au.canPlayType('application/vnd.apple.mpegurl') && C.streams && C.streams.hls ? [C.streams.hls] : []).filter(Boolean);
  const P = {want: false, src: 0, tries: 0, lastT: 0, lastProg: 0, lastBuf: 0, timer: 0, reconnects: 0, starting: false, inflight: null};
  function bufEnd() { try { const n = au.buffered.length; return n ? au.buffered.end(n - 1) : 0; } catch (_) { return 0; } }
  function markProgress() { P.lastProg = performance.now(); const b = bufEnd(); if (b >= P.lastBuf) P.lastBuf = b; }
  function hasOpenSession() { return !!(au.src && !au.error); }
  function isHolding() {
    if (!P.want || au.error) return false;
    if (P.starting) return true;
    if (hasOpenSession() && (st.playing || !au.paused || au.readyState >= 2)) return true;
    return false;
  }
  function srcUrl(i) { if (window.ETB_STREAMS) return ETB_STREAMS.pick().url; const u = SOURCES[i] || SOURCES[0]; return u + (u.includes('?') ? '&' : '?') + 't=' + Date.now(); }   // HLS (iPhone, only when live) / low / MP3 picker: js/streams.js
  function startSrc(force) {
    if (!P.want) return Promise.resolve();
    lockPlaybackSession();
    if (P.starting && P.inflight) return P.inflight;                 // play() already in flight — do not touch src
    if (!force && hasOpenSession()) {                                // session still alive — just play(), never a new ?t=
      return Promise.resolve(au.play()).catch(e => { if (e && e.name === 'AbortError') return; throw e; });
    }
    P.starting = true; markProgress();
    au.src = srcUrl(0);                                              // always MP3; never flip to AAC. crossOrigin was set before any src.
    P.src = 0;
    const done = () => { P.starting = false; P.inflight = null; };
    P.inflight = Promise.resolve(au.play()).then(r => { markProgress(); done(); return r; }, e => { done(); throw e; });
    return P.inflight;
  }
  function applyTestNP() {   // prelaunch only: official Curren$y uploads via youtube-nocookie in the visible video deck
    const tr = window.ETB_TEST && ETB_TEST.current();
    if (!tr) return;
    const n = {title: tr.title, artist: tr.artist};
    st.title = [n.artist, n.title].filter(Boolean).join(' - ');
    st.np = n; st.npAt = Date.now() / 1000; st.show = 'Test · prelaunch';
    TRACK_ART = tr.id ? ('https://i.ytimg.com/vi/' + encodeURIComponent(tr.id) + '/hqdefault.jpg') : '';
    window._npArtAlt = [n.title, n.artist].filter(Boolean).join(' — ') || (C.station + ' — now playing');
    applyPlayerArt();
    $('#npTitle').textContent = n.title; $('#npArtist').textContent = n.artist;
    paintMiniText(n.title, n.artist);
    $('#npShow').textContent = 'TEST · PRELAUNCH'; $('#npLis').textContent = '—';
    const pl = $('.onair-pill>span'); if (pl) pl.textContent = 'SOON';
    setStatus('Test track — the live stream launches soon');
    if (window.ETB_TICKER) ETB_TICKER.refresh();
  }
  function play() {
    if (PRE) {
      if (!window.ETB_TEST) { toast('The 24/7 stream launches soon — check back!'); setStatus('Stream launching soon'); return; }
      // The test track plays through the visible video deck. Do not mark playing until YouTube reports PLAYING.
      P.want = true; st.playing = false; applyTestNP(); setStatus('Starting test track…'); sync();
      ETB_TEST.play();   // synchronous: assigns the visible iframe src in this tap
      applyVol();        // unMute + volume, still in the same gesture
      return;
    }
    P.want = true; lockPlaybackSession();
    if (!ac && !nativeOnly) ac = makeAC();
    resumeAC();                                                      // same tick as play(); do not await
    window.dispatchEvent(new Event('etb:radio-play'));
    if (P.starting) { armHook(); sync(); return; }
    const starting = startSrc(hasOpenSession() && !au.error ? false : true);  // au.play() in this tap, no awaits before it
    armHook();
    Promise.resolve(starting).catch(e => {
      if (e && e.name === 'AbortError') return;
      if (au.paused) scheduleReconnect('start failed');
    });
    sync();
  }
  function stop() { P.want = false; P.starting = false; P.inflight = null; clearTimeout(P.timer); clearTimeout(hookTimer); hookTimer = 0; if (PRE && window.ETB_TEST) ETB_TEST.pause(); au.pause(); au.removeAttribute('src'); au.load(); st.playing = false; stopTap(); setStatus(''); sync(); }
  function scheduleReconnect(why) {
    if (!P.want || P.starting) return;
    if (why !== 'error' && why !== 'ended' && (isHolding() || (hasOpenSession() && !au.paused))) return;
    if (why !== 'error' && why !== 'ended' && !au.error && !au.paused) return;
    clearTimeout(P.timer); P.tries++; P.reconnects++;
    const wait = Math.min(8000, 1000 * Math.pow(2, Math.min(3, P.tries - 1))) * (0.8 + Math.random() * 0.4);
    setStatus(`Reconnecting… (${why})`);
    P.timer = setTimeout(() => {
      if (!P.want) return;
      if (isHolding() || (hasOpenSession() && !au.error && !au.paused)) { setStatus(''); return; }
      const force = !!(au.error || !hasOpenSession());
      startSrc(force).catch(e => { if (!(e && e.name === 'AbortError') && au.paused) scheduleReconnect('retry failed'); });
    }, wait);
  }
  function reconnectNow() {                                          // manual Reconnect key only
    if (PRE && window.ETB_TEST) { if (st.playing) ETB_TEST.next(); else play(); return; }
    if (P.starting) return;
    P.tries = 0; P.src = 0; P.want = true; clearTimeout(P.timer);
    if (!ac && !nativeOnly) ac = makeAC();
    resumeAC();
    setStatus('Reconnecting…');
    startSrc(true).catch(e => { if (!(e && e.name === 'AbortError') && au.paused) scheduleReconnect('retry failed'); });
    armHook();
    sync();
  }
  au.addEventListener('playing', () => { st.playing = true; P.tries = 0; markProgress(); setStatus(''); sync(); window.dispatchEvent(new Event('etb:radio-play')); });
  au.addEventListener('timeupdate', () => { if (au.currentTime !== P.lastT) { P.lastT = au.currentTime; markProgress(); } });
  au.addEventListener('progress', () => { if (bufEnd() > P.lastBuf + 0.01 || au.readyState >= 2) markProgress(); });
  au.addEventListener('loadeddata', markProgress);
  au.addEventListener('canplay', markProgress);
  au.addEventListener('error', () => { if (window.ETB_STREAMS) ETB_STREAMS.onError(); if (P.want && !P.starting) scheduleReconnect('error'); });
  /* Real stall (not a frozen currentTime): 'waiting' for 8 s with nothing buffered ahead -> next source down (hls/mp3 -> mobile-low). */
  let stallT = 0;
  const clearStall = () => { clearTimeout(stallT); stallT = 0; };
  au.addEventListener('waiting', () => {
    if (!P.want || stallT || !window.ETB_STREAMS) return;
    stallT = setTimeout(() => {
      stallT = 0;
      if (!P.want || P.starting || au.paused || au.readyState >= 3 || document.visibilityState !== 'visible') return;
      if (!ETB_STREAMS.onStall()) return;
      stopTap(); setStatus('Weak signal — switching stream');
      P.starting = true; au.src = srcUrl(0);
      Promise.resolve(au.play()).catch(() => {}).finally(() => { P.starting = false; });
    }, 8000);
  });
  ['playing', 'canplaythrough', 'pause'].forEach(ev => au.addEventListener(ev, () => { if (ev === 'pause' || au.readyState >= 3) clearStall(); }));
  au.addEventListener('ended', () => { if (P.want && !P.starting) scheduleReconnect('ended'); });
  addEventListener('etb:video-play', () => { if (PRE && window.ETB_TEST && ETB_TEST.radioHold && ETB_TEST.radioHold()) return; if (P.want || st.playing) stop(); });   // one audio source at a time
  // If we still want playback and the element paused without an error (iOS interrupt), resume play() on the SAME src.
  setInterval(() => {
    if (PRE || !P.want || P.starting || document.visibilityState !== 'visible') return;
    if (au.error) { scheduleReconnect('error'); return; }
    if (au.paused && hasOpenSession()) au.play().catch(() => {});
    if (ac && ac.state !== 'running') resumeAC();
  }, 2000);
  addEventListener('online', () => { if (P.want && au.error) scheduleReconnect('error'); });
  function onForeground() {
    resumeAC();
    if (P.want && au.paused && hasOpenSession() && document.visibilityState === 'visible') au.play().catch(() => {});
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) onForeground(); });
  addEventListener('pageshow', ev => { onForeground(); if (ev.persisted && P.want) play(); });
  addEventListener('focus', onForeground);
  window.ETB_PLAYER = { get src() { return au.currentSrc || au.src || ''; }, get reconnects() { return P.reconnects; }, get tries() { return P.tries; }, get index() { return P.src; }, get starting() { return !!P.starting; }, get path() { return AUDIBLE_PATH; }, ver: 'play6' };

  function setStatus(t) { const e = $('#npStatus'); if (e) { e.textContent = t; e.hidden = !t; } }
  if ('mediaSession' in navigator) {   // lock screen / car head unit / headset buttons
    navigator.mediaSession.setActionHandler('play', () => play());
    navigator.mediaSession.setActionHandler('pause', () => stop());
    navigator.mediaSession.setActionHandler('stop', () => stop());
    if (PRE) {
      navigator.mediaSession.setActionHandler('nexttrack', () => { if (window.ETB_TEST) { ETB_TEST.next(); applyTestNP(); } });
      navigator.mediaSession.setActionHandler('previoustrack', () => { if (window.ETB_TEST) { ETB_TEST.prev(); applyTestNP(); } });
    }
  }
  if (PRE && window.ETB_TEST) {
    ETB_TEST.on('playing', () => { st.playing = true; P.want = true; applyTestNP(); sync(); });
    ETB_TEST.on('stopped', () => { if (!P.want) { st.playing = false; setStatus(''); sync(); } });
  }
  ['touchend', 'click'].forEach(ev => document.addEventListener(ev, () => { tryHookFromGesture(); }, {passive: true}));   // iOS can suspend/interrupt the context
  function sync() { if ('mediaSession' in navigator) { try { navigator.mediaSession.playbackState = st.playing ? 'playing' : 'paused'; } catch (_) {} } document.documentElement.classList.toggle('playing', st.playing); document.documentElement.classList.toggle('test-track', !!(PRE && st.playing)); $$('[data-act=play]').forEach(b => b.setAttribute('aria-pressed', st.playing)); }

  /* viz3: Lowride Life Radio's muted decode tap, ported as-is (js/app.js there). iPhone Safari does not feed
     AnalyserNode from a live Icecast stream through createMediaElementSource, and the tick2 hook can leave the
     element un-routed (nativeOnly) so no analyser exists at all. A second copy of the same MP3 is fetched and
     decoded into a muted analyser (gain 0) that only drives the visualizers. The audible <audio> is untouched. */
  const BR_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const BR_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const tap = {on: false, ab: null, an: null, mute: null, freq: null, wave: null, nextT: 0, pending: 0, stopT: 0, failAt: 0};
  function mp3FrameLen(b, i) {
    if (i + 4 > b.length) return 0;
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return 0;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
    const br = (b[i + 2] >> 4) & 15, sr = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return 0;
    const v1 = ver === 3;
    const srs = v1 ? [44100, 48000, 32000] : (ver === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000]);
    return ((v1 ? 144 : 72) * (v1 ? BR_V1 : BR_V2)[br] * 1000 / srs[sr] | 0) + pad;
  }
  function stopTap() {
    if (tap.ab) { try { tap.ab.abort(); } catch (_) {} }
    tap.on = false; tap.ab = null; tap.pending = 0; tap.nextT = 0; tap.stopT = 0;
  }
  function stopTapSoon() {
    if (tap.on && st.vfreq !== tap.freq && !tap.stopT) tap.stopT = setTimeout(() => { tap.stopT = 0; if (tap.on && st.vfreq !== tap.freq) stopTap(); }, 1500);
  }
  function startTap() {
    if (tap.on || !P.want || !ac || !SOURCES[0]) return;
    if (window.ETB_STREAMS && ETB_STREAMS.kind !== 'mp3') return;   // HLS / mobile-low: no second MP3 download (saves bandwidth on weak signal)
    if (tap.failAt && performance.now() - tap.failAt < 4000) return;
    tap.on = true; tap.ab = new AbortController();
    if (!tap.an) {
      tap.an = ac.createAnalyser(); tap.an.fftSize = 2048; tap.an.smoothingTimeConstant = 0.25; tap.an._etbTap = 1;
      tap.mute = ac.createGain(); tap.mute.gain.value = 0;
      tap.an.connect(tap.mute); tap.mute.connect(ac.destination);
    }
    if (ac.state !== 'running') ac.resume().catch(() => {});   // a context first made outside the tap may be suspended (iOS)
    const signal = tap.ab.signal;
    (async () => {
      const res = await fetch(SOURCES[0], {mode: 'cors', cache: 'no-store', credentials: 'omit', signal});
      if (!res.ok || !res.body) throw new Error('tap');
      const metaint = parseInt(res.headers.get('icy-metaint') || '0', 10) || 0;
      const reader = res.body.getReader();
      let buf = new Uint8Array(0), ice = metaint, rest = new Uint8Array(0);
      const cat = (a, c) => { const n = new Uint8Array(a.length + c.length); n.set(a); n.set(c, a.length); return n; };
      function takeIcy(chunk) {
        if (!metaint) return chunk;
        let out = new Uint8Array(0), i = 0;
        chunk = cat(rest, chunk); rest = new Uint8Array(0);
        while (i < chunk.length) {
          if (ice > 0) { const n = Math.min(ice, chunk.length - i); out = cat(out, chunk.subarray(i, i + n)); i += n; ice -= n; continue; }
          if (i >= chunk.length) break;
          const m = chunk[i]; i += 1;
          const L = m * 16;
          if (i + L > chunk.length) { rest = chunk.subarray(i - 1); break; }
          i += L; ice = metaint;
        }
        return out;
      }
      let frames = [];
      const pump = () => new Promise(r => { if (tap.pending < 3) r(); else { const t = setInterval(() => { if (tap.pending < 3 || !tap.on) { clearInterval(t); r(); } }, 40); } });
      for (;;) {
        if (!P.want || !tap.on) return;
        await pump();
        const {done, value} = await reader.read();
        if (done || !value) break;
        buf = cat(buf, takeIcy(value));
        let p = 0;
        while (p + 4 < buf.length) {
          const L = mp3FrameLen(buf, p);
          if (L >= 24) {
            if (p + L + 4 > buf.length) break;
            if (mp3FrameLen(buf, p + L) >= 24) { frames.push(buf.subarray(p, p + L)); p += L; continue; }
          }
          p += 1;
        }
        buf = buf.subarray(p);
        if (buf.length > 65536) buf = buf.subarray(buf.length - 8192);
        while (frames.length >= 32 && tap.pending < 3) {
          let n = 0; for (let i = 0; i < 32; i++) n += frames[i].length;
          const mp3 = new Uint8Array(n); let o = 0;
          for (let i = 0; i < 32; i++) { mp3.set(frames[i], o); o += frames[i].length; }
          frames.splice(0, 32);
          tap.pending++;
          ac.decodeAudioData(mp3.buffer.slice(0)).then(decoded => {
            tap.pending--;
            if (!P.want || !tap.on || !tap.an) return;
            const src = ac.createBufferSource(); src.buffer = decoded; src.connect(tap.an);
            let t0 = Math.max(ac.currentTime + 0.04, tap.nextT || 0);
            if (tap.nextT && tap.nextT < ac.currentTime - 0.15) t0 = ac.currentTime + 0.04;
            src.start(t0); tap.nextT = t0 + decoded.duration;
          }, () => { tap.pending--; });
        }
      }
    })().catch(() => { tap.failAt = performance.now(); }).finally(() => { if (tap.ab && tap.ab.signal === signal) { tap.on = false; tap.ab = null; } });
  }


  // log-spaced 64-band spectrum from the AnalyserNode on the live stream.
  // Idle/fallback motion only when there is no analyser signal. YouTube iframe audio cannot be tapped (cross-origin).
  const bins = Array.from({length: 65}, (_, i) => Math.round(2 * Math.pow(900 / 2, i / 64)));
  function analyse(dt) {
    const s = st.spec;
    st.vfreq = vfreq; st.vwave = vwave; st.rawMax = 0;
    st.beat = Math.max(0, (st.beat || 0) - dt * 5.5);   // short beat release so the kick pulse does not smear
    // viz3: the decode tap is the viz source whenever the element analysers are missing (nativeOnly) or silent.
    if (st.playing && !PRE && !ac) ac = makeAC();
    let mx = 0;
    if (st.playing && anv && vfreq) { anv.getByteFrequencyData(vfreq); anv.getByteTimeDomainData(vwave); for (let i = 0; i < vfreq.length; i++) if (vfreq[i] > mx) mx = vfreq[i]; }
    if (st.playing && !PRE && !mx && tap.an) {
      if (!tap.freq) { tap.freq = new Uint8Array(tap.an.frequencyBinCount); tap.wave = new Uint8Array(tap.an.fftSize); }
      tap.an.getByteFrequencyData(tap.freq); tap.an.getByteTimeDomainData(tap.wave);
      let tmx = 0; for (let i = 0; i < tap.freq.length; i++) if (tap.freq[i] > tmx) tmx = tap.freq[i];
      tap.max = tmx;
      if (tmx > 0) { st.vfreq = tap.freq; st.vwave = tap.wave; mx = tmx; }
    }
    if (st.playing) { st.rawMax = mx;
      const now = performance.now(); if (mx > 0) { st.sigAt = now; st.silentFor = 0; } else { st.silentFor = (st.silentFor || 0) + dt; if (!PRE && st.silentFor > 0.4) startTap(); }
      if (ac && ac.state !== 'running' && !st._resumeTry) { st._resumeTry = 1; ac.resume().catch(() => {}).finally(() => { st._resumeTry = 0; }); } }
    st.real = !!(st.playing && (anv || tap.an) && st.sigAt && performance.now() - st.sigAt < 600);
    const useTapSpec = st.vfreq === tap.freq && !!tap.freq;
    const sf = useTapSpec ? tap.freq : freq, sw = useTapSpec ? tap.wave : wave;
    if (st.playing && sf && sw) {
      if (!useTapSpec) { an.getByteFrequencyData(freq); an.getByteTimeDomainData(wave); }
      for (let i = 0; i < 64; i++) { let m = 0; for (let k = bins[i]; k <= Math.max(bins[i], bins[i + 1] - 1); k++) m = Math.max(m, sf[k]); s[i] = Math.pow(m / 255, 1.25); }
      let l = 0; for (let i = 0; i < sw.length; i++) { const v = (sw[i] - 128) / 128; l += v * v; } l = Math.sqrt(l / sw.length) * 3.2;
      const tgtL = Math.min(1, l), tgtR = Math.min(1, l * (0.92 + 0.08 * Math.sin(st.t * 5)));
      st.levelL += (tgtL - st.levelL) * (tgtL > st.levelL ? 0.82 : 0.28);
      st.levelR += (tgtR - st.levelR) * (tgtR > st.levelR ? 0.82 : 0.28);
      // Onset / beat from the faster analyser (anv) so the kick is not lagged by the display smoother.
      let bass = 0, nBass = 0;
      const bf = st.vfreq || vfreq;
      if (bf && ac) {
        const ny = ac.sampleRate / 2, hi = Math.min(bf.length - 1, Math.max(2, Math.floor(160 / ny * bf.length)));
        for (let i = 1; i <= hi; i++) { bass += bf[i]; nBass++; }
        bass = Math.pow((bass / nBass) / 255, 1.05);
      } else { for (let i = 0; i < 5; i++) bass += s[i]; bass /= 5; }
      st.bass = bass;
      st._bassAvg = st._bassAvg == null ? bass : (st._bassAvg * 0.80 + bass * 0.20);
      if (bass > st._bassAvg * 1.22 && bass > 0.08 && (st.t - (st._lastBeat || 0) > 0.16)) {
        st._lastBeat = st.t; st.beat = 1;
        st.levelL = Math.min(1, st.levelL + 0.32); st.levelR = Math.min(1, st.levelR + 0.26);
      }
    } else if (PRE && st.playing) {
      // Prelaunch test (YouTube audio can't feed Web Audio): livelier stand-in meters on the normal display only. Spectrum Analyzer viz stays on real data.
      const t = st.t; for (let i = 0; i < 64; i++) { const f = i / 64;
        s[i] = Math.max(0, Math.min(1, 0.88 * Math.exp(-f * 1.15) * (0.5 + 0.5 * Math.sin(t * 11 + i * 0.34)) + 0.42 * Math.abs(Math.sin(t * 5.6 + f * 9)) * (1 - f * 0.45))); }
      const b = 0.64 + 0.36 * Math.abs(Math.sin(t * 8.1)); st.levelL += (Math.min(1, b) - st.levelL) * 0.45; st.levelR += (Math.min(1, b * (0.88 + 0.12 * Math.sin(t * 6))) - st.levelR) * 0.45;
    } else {
      // Fallback idle animation only when there is no analyser signal (stopped, or graph setup failed).
      const t = st.t; for (let i = 0; i < 64; i++) { const f = i / 64;
        s[i] = Math.max(0, 0.28 * Math.exp(-f * 1.8) * (0.7 + 0.3 * Math.sin(t * 1.6 + i * 0.35)) + 0.08 * Math.abs(Math.sin(t * 0.9 + f * 7)) * (1 - f * 0.6)); }
      const b = 0.18 + 0.1 * Math.abs(Math.sin(t * 0.85)); st.levelL += (b - st.levelL) * 0.12; st.levelR += (b * 0.9 - st.levelR) * 0.12;
    }
    const pulse = (st.beat || 0) * 0.42;
    for (let i = 0; i < 64; i++) st.peaks[i] = Math.max(s[i] + pulse, st.peaks[i] - dt * 1.7);   // short peak hold, hop on kicks
    st.loud = st.eqPreset !== 'FLAT' || (st.beat || 0) > 0.55;
  }

  /* ---------------- scroll pin: brief deck-switch window only; cancel on any user scroll ----------------
     Clicking a CSS-scaled faceplate key can make Chrome scroll that key into view (often onto the video deck).
     Pin only long enough to absorb that jump. Wheel, touch, or keyboard scroll cancels immediately so PLAY
     and everyday scrolling are never fought. Do not re-arm on play, video load, or fit()/resize. */
  const DECK_UI = '#deck, .switcher.hu, .bar, .pgrid, .mini, #vdeck, .vdin, #videos, .vdeck-bar';
  let pinGen = 0, pinTimer = 0, pinOnScroll = null, pinXY = null, clickLock = null, userScrollAt = 0;
  function releasePin() {
    pinGen++;
    if (pinOnScroll) { removeEventListener('scroll', pinOnScroll); pinOnScroll = null; }
    if (pinTimer) { clearTimeout(pinTimer); pinTimer = 0; }
    pinXY = null; clickLock = null;
  }
  function markUserScroll() { userScrollAt = performance.now(); releasePin(); }
  addEventListener('wheel', markUserScroll, {passive: true, capture: true});
  addEventListener('touchmove', markUserScroll, {passive: true, capture: true});
  addEventListener('keydown', e => { if (e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Home' || e.key === 'End') markUserScroll(); }, {capture: true});
  function holdPin() {
    const x = scrollX, y = scrollY, gen = ++pinGen;
    if (pinOnScroll) { removeEventListener('scroll', pinOnScroll); pinOnScroll = null; }
    if (pinTimer) { clearTimeout(pinTimer); pinTimer = 0; }
    pinXY = [x, y];
    const apply = () => { if (pinGen !== gen || !pinXY) return; if (scrollX !== pinXY[0] || scrollY !== pinXY[1]) scrollTo(pinXY[0], pinXY[1]); };
    pinOnScroll = apply;
    addEventListener('scroll', pinOnScroll, {passive: true});
    let n = 0;
    const tick = () => { if (pinGen !== gen || !pinXY) return; apply(); if (++n < 16) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    pinTimer = setTimeout(() => { if (pinGen === gen) { apply(); releasePin(); } }, 280);
  }

  /* ---------------- decks: mount, switch (arrows, dots, swipe, keyboard), remember ---------------- */
  let cur = DECKS.findIndex(d => d.id === (Q.get('deck') || localStorage.getItem('etb.deck')));
  if (cur < 0) cur = Math.max(0, DECKS.findIndex(d => d.id === 'deh990'));
  const stage = $('#deck'), V = {};
  function mount(i, animate = true) {
    /* scroll pin is the shared holdPin() below; called after fit() */
    cur = (i + DECKS.length) % DECKS.length; const d = DECKS[cur]; localStorage.setItem('etb.deck', d.id);
    stage.className = 'deck ' + d.cls; stage.style.setProperty('--dw', d.w); stage.style.setProperty('--dh', d.h);
    stage.innerHTML = `<div class="face" style="width:${d.w}px;height:${d.h}px">${d.html()}</div>`;
    stage.querySelectorAll('.plate').forEach(pl => { const h = pl.offsetHeight || d.h;   // seams + corner screws on every faceplate
      pl.insertAdjacentHTML('afterbegin', '<i class="seam"></i>'); [[14, 14], [974, 14], [14, h - 26], [974, h - 26]].forEach(([x, y]) => pl.insertAdjacentHTML('beforeend', `<i class="screw" style="left:${x}px;top:${y}px"></i>`)); });
    if (window.ETB_tex) ETB_tex(stage, d.id);
    for (const k in V) delete V[k];
    const layer = document.createElement('div'); layer.className = 'vfd-layer'; stage.querySelector('.face').after(layer);
    stage.querySelectorAll('.win').forEach(win => {   // design rect = win position + its plate offset
      const pl = win.closest('.plate'), r = {x: win.offsetLeft + pl.offsetLeft, y: win.offsetTop + pl.offsetTop, w: win.offsetWidth, h: win.offsetHeight};
      const hold = document.createElement('div'); hold.className = 'vwin'; hold._r = r; const c = win.querySelector('canvas');
      hold.append(c, win.querySelector('.glass')); layer.appendChild(hold); V[c.dataset.vfd] = new VFD(c, +c.dataset.w, +c.dataset.h); });
    stage.querySelectorAll('canvas[data-vfd]').forEach(c => { if (!V[c.dataset.vfd]) V[c.dataset.vfd] = new VFD(c, +c.dataset.w, +c.dataset.h); });
    if (window.ETB_VIDEO) ETB_VIDEO.mount($('#vdeck'), d.id);
    fit(); sync();
    $('#deckName').textContent = `${d.name} · ${d.model}`;
    $$('.dots button').forEach((b, k) => b.setAttribute('aria-current', k === cur));
    st.boot = animate && !RM ? 0 : 1; st.mode = 0; st.deckId = d.id;
    document.documentElement.style.setProperty('--deck-ar', d.w / d.h);
    stage.classList.toggle('illum-amber', st.illum === 'amber');
    stage.classList.toggle('illum-blue', st.illum !== 'amber');
    holdPin();
  }
  function fit() {
    const d = DECKS[cur], w = Math.floor(stage.clientWidth), k = w / d.w; if (window.ETB_VIDEO) ETB_VIDEO.fit(); stage.style.height = (d.h * k) + 'px';
    const host = stage.parentElement;
    if (host && w) {
      const cs = getComputedStyle(host);
      const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
        + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
      const maxH = Math.max(...DECKS.filter(x => ENABLED.includes(x.id)).map(x => x.h * (w / x.w)));
      host.style.minHeight = Math.ceil(maxH + pad) + 'px';
    }
    stage.querySelector('.face').style.transform = `scale(${k})`;
    stage.querySelectorAll('.vwin').forEach(h => { const r = h._r, x = Math.round(r.x * k), y = Math.round(r.y * k);
      Object.assign(h.style, {left: x + 'px', top: y + 'px', width: Math.round((r.x + r.w) * k) - x + 'px', height: Math.round((r.y + r.h) * k) - y + 'px', borderRadius: Math.max(3, 8 * k) + 'px'}); });
    Object.values(V).forEach(v => v.resize());
  }
  addEventListener('resize', fit);
  $('.dots').innerHTML = DECKS.map((d, i) => `<button aria-label="${d.name} deck"></button>`).join('');
  $$('.dots button').forEach((b, i) => b.onclick = () => mount(i));
  let ENABLED = DECKS.map(d => d.id);
  // Published site config still lists only the original four. Auto-enable any skin
  // registered later (ETB_REGISTER_DECK) until the owner explicitly curates those ids.
  function enableDecks(fromCfg) {
    const ids = DECKS.map(d => d.id), stock = ['nightrider', 'multicd', 'stack', 'touch'];
    if (!fromCfg || !fromCfg.length) return ids;
    const extra = ids.filter(id => !stock.includes(id));
    if (extra.some(id => fromCfg.includes(id))) return fromCfg.filter(id => ids.includes(id));
    return fromCfg.concat(extra.filter(id => !fromCfg.includes(id)));
  }
  function nextEnabled(dir) { for (let k = 1; k <= DECKS.length; k++) { const j = (cur + dir * k + DECKS.length * 4) % DECKS.length; if (ENABLED.includes(DECKS[j].id)) return j; } return cur; }
  $('#prevDeck').onclick = () => mount(nextEnabled(-1)); $('#nextDeck').onclick = () => mount(nextEnabled(1));
  let sx = null, sy = null;   // swipe to switch decks (mobile)
  stage.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, {passive: true});
  stage.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) mount(nextEnabled(dx < 0 ? 1 : -1)); sx = null; }, {passive: true});

  /* ---------------- buttons ---------------- */
  const SECTIONS = { get length() { return 6; } };
  function act(a) {
    if (a === 'play') return st.playing ? stop() : play();
    if (a === 'volup' || a === 'voldn') {
      resumeAC();
      const next = Math.round((st.vol + (a === 'volup' ? VOL.STEP : -VOL.STEP)) / VOL.STEP) * VOL.STEP;
      st.vol = Math.max(0, Math.min(VOL.MAX, +next.toFixed(2))); st.muted = false; applyVol();
      try { localStorage.setItem('etb.vol', String(st.vol)); } catch (_) {}
      return;
    }
    if (a === 'mute') { resumeAC(); st.muted = !st.muted; applyVol(); return; }
    if (a.startsWith('viz') && window.ETB_VIZ) { ETB_VIZ.select(+a.slice(3) - 1, st); return; }
    if (a === 'disp') { if (st.viz >= 0) { st.viz = -1; try { localStorage.setItem('etb.viz', '-1'); } catch (_) {} return; } st.mode++; return; } if (a === 'dispprev') { st.mode += 2; return; }
    if (a === 'mode') return mount(nextEnabled(1));
    if (a === 'reconnect') return reconnectNow();
    if (a.startsWith('eq:')) { st.eqPreset = a.slice(3); localStorage.setItem('etb.eq', st.eqPreset); applyEQ(); return; }
    if (a === 'illum') {
      st.illum = st.illum === 'amber' ? 'blue' : 'amber';
      try { localStorage.setItem('etb.illum', st.illum); } catch (_) {}
      stage.classList.toggle('illum-amber', st.illum === 'amber');
      stage.classList.toggle('illum-blue', st.illum !== 'amber');
      return;
    }
    if (a.startsWith('preset')) { const i = +a.slice(6) - 1; st.section = i;
      if (window.ETB_PRESETS[i] && window.ETB_PRESETS[i][1] === 'live' && !st.playing) play();
      return; }   // never scroll — only the selector's SHOP/SCHED keys jump to sections
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); act(b.dataset.act); });
  // Keep the page still on a faceplate/selector click. Cancel immediately if the user scrolls.
  // Buttons live inside a CSS-scaled faceplate; Chrome will otherwise scroll a focused key into view (often onto the video deck).
  document.addEventListener('pointerdown', e => {
    if (e.target.closest('.hu-jump')) { clickLock = null; return; }
    if (e.target.closest(DECK_UI)) {
      clickLock = [scrollX, scrollY];
      const f = e.target.closest('button, a, [tabindex], .k');
      if (f && typeof f.focus === 'function') { try { f.focus({preventScroll: true}); } catch (_) {} }
    }
  }, true);
  const relock = () => { if (clickLock) scrollTo(clickLock[0], clickLock[1]); };
  document.addEventListener('focusin', e => {
    if (performance.now() - userScrollAt < 500) return;
    if (e.target.closest('.hu-jump')) return;
    if (e.target.closest(DECK_UI)) {
      const f = e.target;
      if (f && typeof f.focus === 'function') { try { f.focus({preventScroll: true}); } catch (_) {} }
      relock();
    }
  }, true);
  document.addEventListener('click', e => {
    if (e.target.closest('.hu-jump')) { clickLock = null; return; }
    if (!clickLock && e.target.closest(DECK_UI)) clickLock = [scrollX, scrollY];
    if (!clickLock) return;
    relock();
    requestAnimationFrame(() => { relock(); requestAnimationFrame(relock); });
    setTimeout(() => { if (clickLock) { relock(); clickLock = null; } }, 250);
  }, true);
  document.addEventListener('click', e => {
    const a = e.target.closest('#deck a[href^="#"], .switcher.hu a[href^="#"]');
    if (a) e.preventDefault();
  }, true);
  addEventListener('keydown', e => { if (e.target.matches('input,textarea,select')) return;
    const m = {' ': 'play', ArrowUp: 'volup', ArrowDown: 'voldn', m: 'mute', d: 'disp', ArrowRight: 'mode'}[e.key];
    if (m) { e.preventDefault(); act(m); } else if (/^[1-6]$/.test(e.key)) act('preset' + e.key); });

  /* ---------------- render loop (30 fps; pauses when the tab is hidden) ---------------- */
  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop); const dt = (now - last) / 1000; if (dt < 1 / 31) return; last = now; st.t += Math.min(dt, 0.1);
    if (st.boot < 1) st.boot = Math.min(1, st.boot + dt / 1.6);
    analyse(Math.min(dt, 0.1)); const d = DECKS[cur]; try { d.draw(V, st, stage); } catch (e) { console.error(e); }
  }
  requestAnimationFrame(loop);

  /* ---------------- data: now playing, listeners, schedule, history, map ---------------- */
  const PRE_DATA = p => p.startsWith('/api/nowplaying') ? {on_air: false, live: false, listeners: 0, show: '', now: {title: 'Stream launching soon', artist: C.station}}
    : p.startsWith('/api/schedule') ? {current: null, tz: 'America/Chicago', shows: [
        {id: 1, name: 'Jet Life Top 5 Countdown', days: 'mon,tue,wed,thu,fri', start_min: 480, end_min: 540, color: '#C9A24A', host: 'Mimi', description: 'Five library tracks counted down from 5 to 1, hosted by Mimi. Light imaging only — a drop between numbers, no ads mid-countdown.'},
        {id: 2, name: 'Lunch Hour Mix', days: 'mon,tue,wed,thu,fri', start_min: 720, end_min: 780, color: '#8A6A2F', host: 'Mimi', description: 'A one-hour midday mix from the Jet Life library, hosted by Mimi, with light imaging.'},
        {id: 3, name: 'Night Mix Top 10', days: 'mon,tue,wed,thu,fri', start_min: 1320, end_min: 1380, color: '#3A2A1A', host: 'Mimi', description: 'Ten library tracks counted down from 10 to 1, hosted by Mimi. Drops between numbers, no ads mid-countdown.'}]}
    : p.startsWith('/api/history') ? []
    : p.startsWith('/api/public/map') ? {points: [], listeners: 0, countries: 0, regions: []}
    : p.startsWith('/api/public/site') ? {station: C.station, tagline: C.tagline, hero_text: '',
        banner: {enabled: true, text: 'The 24/7 stream launches once the Jet Life Recordings catalog is loaded.'},
        theme: {scheme: 'jet-black', accent: '#c9a24a', accent2: '#d4c4a0', bg: '#050505'},
        decks: {enabled: ['nightrider', 'multicd', 'stack', 'touch'], default: 'touch'},
        background: {type: 'preset', preset: 'night-sky'},
        video: {enabled: true, loop: true, shuffle: false}}
    : p.startsWith('/api/public/videos') ? [] : null;
  const get = p => PRE ? (PRE_DATA(p) ? Promise.resolve(PRE_DATA(p)) : Promise.reject('prelaunch')) : DEMO ? Promise.resolve(window.ETB_DEMO(p)) : fetch(C.api + p).then(r => r.ok ? r.json() : Promise.reject(r.status));
  const PLAYER_DEF_512 = 'assets/icon-512.png?v=20261129', PLAYER_DEF_192 = 'assets/icon-192.png?v=20261129';
  const STATION_ART = 'assets/now-logo-428.png?v=20261129-jl1';
  let PLAYER_ART = '';   // studio Player Logo (_player); fallback when a track has no art
  let TRACK_ART = '';    // live /api/art/{id} of the song on air (or official YouTube thumb in prelaunch)
  function artBust(u) { if (!u) return u; if (/[?&]v=/.test(u)) return u; return u + (u.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent((u.split('/').pop() || 'art').split('?')[0]); }
  function artType(u) { return /\.png(\?|$)/i.test(u) ? 'image/png' : /\.webp(\?|$)/i.test(u) ? 'image/webp' : 'image/jpeg'; }
  function absArt(u) { if (!u) return u; return /^https?:/i.test(u) ? u : (C.api + u); }
  function trackArtUrl(n) {
    if (n && n.art) {
      const b = absArt(n.art);
      return b + (b.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent([n.title || '', n.artist || '', String(n.duration || '')].join('|'));
    }
    return PLAYER_ART ? artBust(PLAYER_ART) : STATION_ART;
  }
  function fadeBoxArt(box, url) {
    if (!box || !url) return;
    const cur = box.querySelector('img.art-show') || box.querySelector('img');
    if (cur && (cur.dataset.art === url || cur.getAttribute('src') === url)) return;
    const gen = (box._artGen = (box._artGen || 0) + 1);
    const next = document.createElement('img');
    next.alt = (window._npArtAlt || 'Now playing on Jet Life Radio'); next.className = 'art-show'; next.dataset.art = url; next.style.opacity = '0';
    const go = () => {
      if (box._artGen !== gen) return;
      next.style.opacity = '1';
      setTimeout(() => {
        if (box._artGen !== gen) return;
        [...box.querySelectorAll('img')].forEach(i => { if (i !== next) i.remove(); });
        if (!box.contains(next)) box.appendChild(next);
      }, 450);
    };
    next.onload = go;
    next.onerror = () => { if (box._artGen === gen && next.dataset.art !== STATION_ART) { next.dataset.art = STATION_ART; next.src = STATION_ART; } };
    box.appendChild(next);
    next.src = url;
    if (next.complete && next.naturalWidth) go();
  }
  function playerArtwork() {
    const u = TRACK_ART || (PLAYER_ART ? artBust(PLAYER_ART) : '');
    return u
      ? [{src: u, sizes: '512x512', type: artType(u)}, {src: u, sizes: '192x192', type: artType(u)}]
      : [{src: PLAYER_DEF_512, sizes: '512x512', type: 'image/png'}, {src: PLAYER_DEF_192, sizes: '192x192', type: 'image/png'}];
  }
  function applyMediaArt() {
    if (!('mediaSession' in navigator && window.MediaMetadata)) return;
    const n = st.np || {};
    navigator.mediaSession.metadata = new MediaMetadata({title: n.title || C.station, artist: n.artist || C.tagline, album: n.album || C.station, artwork: playerArtwork()});
  }
  function applyPlayerArt() {
    fadeBoxArt($('#npArt'), TRACK_ART || STATION_ART);
    fadeBoxArt($('#miniArt') || document.querySelector('#mini .mini-art'), TRACK_ART || (PLAYER_ART ? artBust(PLAYER_ART) : STATION_ART));
    applyMediaArt();
  }
  function applyMiniArt() { applyPlayerArt(); }
  function setNP(d) {
    st.live = !!d.live; st.listeners = d.listeners || 0;
    const n = d.now || {}; st.title = [n.artist, n.title].filter(Boolean).join(' - ') || C.station; st.np = n; st.npAt = Date.now() / 1000; st.show = d.show || '';
    TRACK_ART = (n && n.art) ? trackArtUrl(n) : '';
    window._npArtAlt = [n.title, n.artist].filter(Boolean).join(' — ') || (C.station + ' — now playing');
    applyPlayerArt();
    $('#npTitle').textContent = n.title || C.station; $('#npArtist').textContent = n.artist || C.tagline;
    paintMiniText(n.title || C.station, n.artist || C.tagline);
    $('#npShow').textContent = d.live ? 'LIVE ON AIR' : (d.show ? 'NOW · ' + d.show : 'AUTO DJ'); $('#npLis').textContent = (d.listeners || 0).toLocaleString('en-US');
    document.documentElement.classList.toggle('onair', d.on_air !== false);
    if (window.ETB_TICKER) ETB_TICKER.refresh();
    if (PRE && window.ETB_TEST && (ETB_TEST.isPlaying() || P.want)) { applyTestNP(); return; }
    if (PRE) { $('#npShow').textContent = 'COMING SOON'; $('#npLis').textContent = '—'; const pl = $('.onair-pill>span'); if (pl) pl.textContent = 'SOON'; }
  }
  const refreshNP = () => get('/api/nowplaying').then(setNP).catch(() => {});
  refreshNP(); setInterval(refreshNP, 15000);
  if (!DEMO && !PRE && 'WebSocket' in window) { try { const ws = new WebSocket(C.api.replace(/^http/, 'ws') + '/ws');
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.type === 'nowplaying') refreshNP(); if (m.type === 'site') applySite(m.data); if (m.type === 'videos') loadVideos(); if (m.type === 'listeners') { st.listeners = m.data.current; $('#npLis').textContent = m.data.current.toLocaleString('en-US'); } }; } catch (_) {} }

  const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.unobserve(e.target); ({schedule: loadSchedule, recent: loadRecent, map: () => { loadMap(); setInterval(() => { if (!document.hidden) loadMap(); }, 60000); }}[e.target.id] || (() => {}))(); }), {rootMargin: '300px'});
  $$('main section[id]').forEach(s => io.observe(s));
  const songTime = ts => new Date(ts * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago'});
  function isSong(r) {
    const typ = String(r.type || '').toLowerCase();
    const kind = String(r.kind || '').toLowerCase();
    const title = String(r.title || '');
    const artist = String(r.artist || '');
    const tl = title.toLowerCase();
    const al = artist.toLowerCase();
    if (typ === 'interview' || typ === 'promo' || typ === 'bumper' || typ === 'skit') return false;
    const music = typ === 'music' || typ === 'track' || kind === 'track' || typ === '';
    if (!music) return false;
    if (/\bbumper\b/.test(tl) || /\bstation id\b/.test(tl)) return false;
    if (tl.includes('on the mic') || al.includes('on the mic')) return false;
    if (/24\s*\/\s*7/.test(title)) return false;
    if (/^jet\s*life\s*(radio|mix)\b/.test(tl) || /^jet\s*life\s*radio$/.test(al)) return false;
    return true;
  }
  function lastSongs(h, n) { return (h || []).filter(isSong).slice(0, n); }
  function renderSongs(el, h) {
    const songs = lastSongs(h, 5);
    el.innerHTML = songs.map(r => `<li><time>${songTime(r.ts)}</time><b>${esc(r.title)}</b><span>${esc(r.artist || '')}</span></li>`).join('');
  }
  const hhmm = m => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${(h % 12) || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const SCHED_DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  function centralClock() {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    const map = { Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat' };
    const day = map[p.weekday] || String(p.weekday || '').slice(0, 3).toLowerCase();
    return { day, min: (+p.hour) * 60 + (+p.minute), tz: 'America/Chicago' };
  }
  function showIsOn(s, clock) {
    const days = String(s.days || '').split(',').map(x => x.trim());
    if (!days.includes(clock.day)) return false;
    const a = +s.start_min, b = +s.end_min;
    return b > a ? (clock.min >= a && clock.min < b) : (clock.min >= a || clock.min < b);
  }
  function pickShow(d) {
    const list = (d && d.shows) || [], clock = centralClock();
    const current = list.find(s => d.current && s.id === d.current.id && showIsOn(s, clock)) || list.find(s => showIsOn(s, clock)) || null;
    let next = null, best = 1e9;
    if (!current) {
      const di = SCHED_DAYS.indexOf(clock.day);
      list.forEach(s => String(s.days || '').split(',').forEach(raw => {
        const j = SCHED_DAYS.indexOf(raw.trim()); if (j < 0) return;
        let wait = ((j - di + 7) % 7) * 1440 + (+s.start_min) - clock.min;
        if (wait <= 0) wait += 7 * 1440;
        if (wait < best) { best = wait; next = s; }
      }));
    }
    return { list, current, next, clock };
  }
  let schedSel = 0, schedTouched = false, schedData = null;
  function bindSchedLcd() {
    const root = $('#schedLcd');
    if (!root || root.dataset.bound) return;
    root.dataset.bound = '1';
    root.tabIndex = 0;
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-sched]');
      if (!b || !schedData) return;
      const {list} = pickShow(schedData);
      if (!list.length) return;
      const a = b.dataset.sched;
      if (a === 'prev') schedSel = (schedSel + list.length - 1) % list.length;
      else if (a === 'next') schedSel = (schedSel + 1) % list.length;
      else { const i = +a; if (i < 0 || i >= list.length) return; schedSel = i; }
      schedTouched = true;
      renderSchedule(schedData);
    });
    root.addEventListener('keydown', e => {
      if (!schedData) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const {list} = pickShow(schedData);
      if (!list.length) return;
      e.preventDefault();
      schedSel = (schedSel + list.length + ((e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 1)) % list.length;
      schedTouched = true;
      renderSchedule(schedData);
    });
  }
  function dayBits(s) {
    const days = {mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun'};
    const raw = String(s.days || '').split(',').map(x => x.trim()).filter(Boolean);
    return raw.length === 7 ? 'Daily' : raw.map(x => days[x] || x).join(' · ');
  }
  function renderSchedule(d) {
    schedData = d;
    bindSchedLcd();
    const {list, current, next} = pickShow(d), el = $('#shows');
    if (!el) return;
    el.className = 'sched-lcd-screen';
    const oldTz = document.getElementById('schedTz');
    if (oldTz) oldTz.remove();
    if (!list.length) {
      el.innerHTML = '<p class="sched-lcd-empty">SCHEDULE COMING SOON</p><p class="sched-lcd-foot">TIMES IN CENTRAL TIME</p>';
      return;
    }
    let i = schedTouched ? Math.max(0, Math.min(schedSel, list.length - 1)) : list.findIndex(s => current && current.id === s.id);
    if (i < 0) i = list.findIndex(s => next && next.id === s.id);
    if (i < 0) i = 0;
    schedSel = i;
    const s = list[i];
    const on = current && current.id === s.id, up = !on && next && next.id === s.id;
    const status = on ? 'ON AIR' : (up ? 'UP NEXT' : 'SCHEDULED');
    const n = String(i + 1).padStart(3, '0');
    const desc = s.description ? esc(s.description) : '—';
    el.innerHTML = `<div class="sched-lcd-hd"><button type="button" data-sched="prev" aria-label="Previous show">◀</button><div class="sched-lcd-title"><b>${n}: ${esc(s.name)}</b><em>${status}</em></div><button type="button" data-sched="next" aria-label="Next show">▶</button></div><div class="sched-lcd-body"><ul class="sched-lcd-list">${list.map((x, k) => `<li><button type="button" data-sched="${k}" class="${k === i ? 'on' : ''}" aria-current="${k === i ? 'true' : 'false'}"><i class="chk" aria-hidden="true"></i><span class="nm">${esc(x.name)}</span></button></li>`).join('')}</ul><dl class="sched-lcd-fields"><div class="sched-lcd-field"><dt>DAYS</dt><dd>${esc(dayBits(s))}</dd></div><div class="sched-lcd-field"><dt>TIME CT</dt><dd>${hhmm(s.start_min)}–${hhmm(s.end_min)}</dd></div><div class="sched-lcd-field"><dt>HOST</dt><dd>${esc(s.host || 'Auto DJ')}</dd></div><div class="sched-lcd-field"><dt>STATUS</dt><dd>${status}</dd></div><div class="sched-lcd-field sched-lcd-desc"><dt>DESCRIPTION</dt><dd>${desc}</dd></div></dl></div><p class="sched-lcd-foot">TIMES IN CENTRAL TIME, MONDAY THROUGH FRIDAY.</p>`;
  }
  function scheduleFallback() { return fetch('assets/schedule/latest.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : Promise.reject('no fallback')); }
  function loadShows() {   // station API schedule (names from the control room), committed JSON as the fallback
    const fail = () => { renderSchedule({shows: []}); };
    if (PRE) return scheduleFallback().then(renderSchedule).catch(() => get('/api/schedule').then(renderSchedule).catch(fail));
    get('/api/schedule').then(renderSchedule).catch(() => scheduleFallback().then(renderSchedule).catch(fail));
  }
  function loadSchedule() {   // Always the real show schedule. Recently played lives in #recent, never replaces this list.
    loadShows();
  }
  function loadRecent() { get('/api/history?limit=40').then(h => renderSongs($('#recentList'), h)).catch(() => {}); }
  /* Listener atlas: Winkel Tripel main map + Lambert azimuthal polar insets. Constants match tools/render_world_atlas.py output. */
  const WT_P1 = Math.acos(2 / Math.PI), WT_SX = 18.67126, WT_SY = 29.8025, POLE = {r: 2 * Math.sin(20 * Math.PI / 180), rx: 7.25, ry: 11.57, cy: 13.487};
  function wintri(lon, lat) { const l = lon * Math.PI / 180, p = lat * Math.PI / 180, a = Math.acos(Math.cos(p) * Math.cos(l / 2)), s = a ? Math.sin(a) / a : 1;
    return [50 + .5 * (l * Math.cos(WT_P1) + 2 * Math.cos(p) * Math.sin(l / 2) / s) * WT_SX, 50 - .5 * (p + Math.sin(p) / s) * WT_SY]; }
  function polar(lon, lat) { const n = lat >= 50, sth = lat <= -50; if (!n && !sth) return null;
    const r = 2 * Math.sin((90 - Math.abs(lat)) * Math.PI / 360) / POLE.r, t = (lon - (n ? -100 : 0)) * Math.PI / 180;
    return [(n ? 8.45 : 91.55) + r * Math.sin(t) * POLE.rx, POLE.cy + (n ? 1 : -1) * r * Math.cos(t) * POLE.ry]; }
  function loadMap() { get('/api/public/map').then(m => { const box = $('#mapDots'), pts = (m.points || []).filter(p => isFinite(p.lat) && isFinite(p.lon));
    const dot = (xy, p, cls) => { const n = p.listeners || 0, px = Math.min(30, Math.round(7 + Math.sqrt(n) * 1.9));
      return `<i class="${cls}" style="left:${xy[0].toFixed(2)}%;top:${xy[1].toFixed(2)}%;--s:${px}px;--sc:${(px / 10.5).toFixed(2)}cqw" title="${p.label ? esc(p.label) + ' · ' : ''}${n} listening">${n >= 25 ? `<b>${n}</b>` : ''}</i>`; };
    window.ETB_GLOBE?.setPoints(pts);
    box.innerHTML = pts.map(p => dot(wintri(p.lon, p.lat), p, 'd')).join('') + pts.map(p => { const xy = polar(p.lon, p.lat); return xy ? dot(xy, p, 'd pd') : ''; }).join('');
    const n = m.listeners || 0, c = m.countries || 0, nf = n.toLocaleString('en-US');
    if ($('#mapNow')) $('#mapNow').textContent = nf;
    if ($('#mapCountries')) $('#mapCountries').textContent = c ? `${c} ${c === 1 ? 'country' : 'countries'}` : '';
    $('#mapInfo').textContent = pts.length ? `${nf} listening in ${c} ${c === 1 ? 'country' : 'countries'}`
      : n ? `${nf} listening right now · no city-level locations to plot yet` : 'Nobody plotted yet. Tune in and put your city on the map.'; }).catch(() => {}); }
  function renderSocials(list) { $('#socialLinks').innerHTML = list.filter(s => !String(s.label || '').startsWith('_')).map(s => s.url ? `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>` : `<span class="soon">${esc(s.label)}</span>`).join(''); }
  renderSocials(C.socials);

  /* ---------------- owner settings (colours, text, decks, presets …) applied live ---------------- */
  const HERO_DEF = 'media/jlr-deck-pic.mp4?v=20261204-ios';
  const HERO_POSTER = 'media/jlr-deck-pic.jpg';
  const HERO_MUTE_KEY = '_heroMute';
  function heroIsVideo(url, mime) {
    if (mime && /^video\//i.test(mime)) return true;
    if (mime && /^image\//i.test(mime)) return false;
    return /\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(url || '');
  }
  function heroSrcKey(url) { return String(url || '').split('?')[0].split('#')[0]; }
  function heroMuteOn(socials) {
    const e = ((socials || []).find(s => s && s.label === HERO_MUTE_KEY) || {});
    return !/#(audio|off|0)(\b|$)/i.test(String(e.url || ''));
  }
  let HERO_MUTE = true;   // default ON: deck video must not play over the radio
  function silenceHero(v) {
    if (!v) return;
    v.muted = true; v.defaultMuted = true; v.volume = 0; v.setAttribute('muted', ''); try { v.disableRemotePlayback = true; } catch (_) {}
    try { const tr = v.audioTracks; if (tr) for (let i = 0; i < tr.length; i++) tr[i].enabled = false; } catch (_) {}
  }
  function armHeroVideo(v, poster) {
    if (!v) return;
    const apply = () => { if (HERO_MUTE || IOSUA) silenceHero(v); };   // iPhone: a deck video must never be unmuted, it would take the audio session
    v.loop = true; v.autoplay = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('autoplay', ''); v.setAttribute('loop', '');
    v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.setAttribute('preload', 'auto');
    if (poster) v.setAttribute('poster', poster);
    apply();
    const kick = () => { apply(); const p = v.play(); if (p && p.catch) p.catch(() => {}); };
    kick();
    if (v.dataset.armed !== '1') {
      v.dataset.armed = '1';
      v.addEventListener('canplay', kick);
      v.addEventListener('loadeddata', kick);
      v.addEventListener('loadedmetadata', apply);
      v.addEventListener('play', apply);
      v.addEventListener('playing', () => { apply(); if (!HERO_MUTE) window.dispatchEvent(new Event('etb:video-play')); });
      document.addEventListener('touchstart', kick, {once: true, passive: true});
      document.addEventListener('click', kick, {once: true});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
    }
  }
  armHeroVideo(document.querySelector('.jlr-hero video'), HERO_POSTER);
  function applyHero(url, mime) {
    const box = $('.jlr-hero'); if (!box) return;
    const requested = url || HERO_DEF, alt = C.station || 'Jet Life Radio';
    // A still (_hero jpg/png) must not replace the homepage MP4 — that is why the deck pic
    // stopped on iPhone after /api/public/site loaded. Stills are used as the poster only.
    const videoUrl = heroIsVideo(requested, mime) ? requested : HERO_DEF;
    const posterUrl = heroIsVideo(requested, mime) ? HERO_POSTER : (requested || HERO_POSTER);
    let v = box.querySelector('video');
    if (!v) {
      v = document.createElement('video');
      v.setAttribute('width', '736'); v.setAttribute('height', '384');
      box.replaceChildren(v);
    }
    v.setAttribute('aria-label', alt);
    const same = heroSrcKey(v.dataset.hero || v.getAttribute('src')) === heroSrcKey(videoUrl);
    if (!same) v.src = videoUrl;
    v.dataset.hero = videoUrl;
    armHeroVideo(v, posterUrl);
  }
  let SITE = null, VCFG = {loop: true, shuffle: false, enabled: true};
  const FONT_HREF = {
    Inter: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap',
    Oswald: 'https://fonts.googleapis.com/css2?family=Oswald:wght@400;600;700&display=swap',
    Montserrat: 'https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700;800&display=swap',
    Rubik: 'https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;700;800&display=swap',
    Nunito: 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap',
    Barlow: 'https://fonts.googleapis.com/css2?family=Barlow:wght@400;600;700;800&display=swap',
    Teko: 'https://fonts.googleapis.com/css2?family=Teko:wght@400;600;700&display=swap',
    'Russo One': 'https://fonts.googleapis.com/css2?family=Russo+One&display=swap',
    'Bebas Neue': 'https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap',
    Anton: 'https://fonts.googleapis.com/css2?family=Anton&display=swap',
    Audiowide: 'https://fonts.googleapis.com/css2?family=Audiowide&display=swap',
    Michroma: 'https://fonts.googleapis.com/css2?family=Michroma&display=swap',
    'Black Ops One': 'https://fonts.googleapis.com/css2?family=Black+Ops+One&display=swap',
    'Chakra Petch': 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;600;700&display=swap',
    'Exo 2': 'https://fonts.googleapis.com/css2?family=Exo+2:wght@400;600;700;800&display=swap',
    'Archivo Black': 'https://fonts.googleapis.com/css2?family=Archivo+Black&display=swap'
  };
  const LOCAL_FONTS = {Rajdhani: 1, Orbitron: 1};
  const FONT_SLOT = {body: ['--font-body', '--fs-body', '--fw-body'], headings: ['--font-head', '--fs-head', '--fw-head'], nav: ['--font-nav', '--fs-nav', '--fw-nav'], buttons: ['--font-btn', '--fs-btn', '--fw-btn'], nowplaying: ['--font-np', '--fs-np', '--fw-np'], schedule: ['--font-sched', '--fs-sched', '--fw-sched'], recent: ['--font-recent', '--fs-recent', '--fw-recent'], map: ['--font-map', '--fs-map', '--fw-map'], socials: ['--font-social', '--fs-social', '--fw-social'], footer: ['--font-foot', '--fs-foot', '--fw-foot']};
  function loadWebFont(name) {
    if (!name || LOCAL_FONTS[name] || !FONT_HREF[name]) return;
    const id = 'etb-font-' + name.replace(/\s+/g, '-');
    if (document.getElementById(id)) return;
    const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; l.href = FONT_HREF[name]; document.head.appendChild(l);
  }
  function fontStack(name) { return (/ /.test(name) ? "'" + name + "'" : name) + ', system-ui, sans-serif'; }
  function hexOp(hex, op) {
    const h = String(hex || '').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '';
    const n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (Math.max(0, Math.min(100, +op || 0)) / 100).toFixed(3) + ')';
  }
  function applyFonts(fonts) {
    if (!fonts) return;
    const r = document.documentElement.style;
    Object.keys(FONT_SLOT).forEach(slot => {
      const f = fonts[slot]; if (!f) return;
      const v = FONT_SLOT[slot];
      if (f.family) { r.setProperty(v[0], fontStack(f.family)); loadWebFont(f.family); }
      if (f.size) r.setProperty(v[1], (+f.size) + 'px');
      if (f.weight) r.setProperty(v[2], String(f.weight));
    });
    if (document.fonts) document.fonts.ready.then(fit);
  }
  function applyLabels(c) {
    const L = c.labels || {};
    $$('[data-copy]').forEach(el => {
      if (!el.dataset.copyDef) el.dataset.copyDef = el.textContent;
      const v = L[el.dataset.copy];
      el.textContent = (v != null && String(v).length) ? v : el.dataset.copyDef;
    });
    let note = $('#schedNote');
    if (!note && $('#schedule')) { note = document.createElement('p'); note.id = 'schedNote'; note.className = 'muted'; $('#schedule h2') && $('#schedule h2').after(note); }
    if (note) { note.textContent = c.schedule_note || ''; note.hidden = !c.schedule_note; }
  }
  function applyBorders(b, t) {
    if (!b && !(t && t.line)) return;
    const r = document.documentElement.style;
    if (t && t.line) {
      const line = hexOp(t.line, t.line_op != null ? t.line_op : 8);
      if (line) { r.setProperty('--line', line); r.setProperty('--btn-line', line); r.setProperty('--pill-line', line); }
    }
    if (t && t.ink) r.setProperty('--ink', t.ink);
    if (t && t.mute) r.setProperty('--mute', t.mute);
    if (t && t.link) r.setProperty('--link', t.link);
    if (t && t.foot) r.setProperty('--foot', t.foot);
    if (!b) return;
    if (b.width != null) r.setProperty('--line-w', (+b.width) + 'px');
    if (b.radius_card != null) r.setProperty('--radius-card', (+b.radius_card) + 'px');
    if (b.radius_button != null) r.setProperty('--radius-btn', (+b.radius_button) + 'px');
    if (b.radius_pill != null) r.setProperty('--radius-pill', (+b.radius_pill) + 'px');
  }
  function applySite(c) {
    if (!c) return; SITE = c; const r = document.documentElement.style, t = c.theme || {};
    if (t.accent) { r.setProperty('--blue', t.accent); r.setProperty('--accent', t.accent); }
    if (t.accent2) r.setProperty('--pink', t.accent2); if (t.bg) r.setProperty('--bg', t.bg);
    if (t.onair) r.setProperty('--onair', t.onair);
    applyFonts(c.fonts); applyLabels(c); applyBorders(c.borders, t);
    st.vfd = t.vfd || null;
    if (c.seo) { document.title = c.seo.title; document.querySelector('meta[name=description]')?.setAttribute('content', c.seo.description); }
    $$('.jlr-word, .jlr-hero img').forEach(i => i.alt = c.station || C.station); C.station = c.station || C.station; C.tagline = c.tagline || C.tagline;
    if (c.logo) $$('.logo img, .foot img').forEach(i => i.src = c.logo);
    HERO_MUTE = heroMuteOn(c.socials);
    { const hu = ((c.socials || []).find(s => s && s.label === '_hero' && s.url) || {}).url || HERO_DEF;
      applyHero(hu); }
    { const pu = ((c.socials || []).find(s => s && s.label === '_player' && s.url) || {}).url || '';   // studio → Player Logo: lock-screen MediaSession + sticky #mini
      if (pu !== PLAYER_ART) { PLAYER_ART = pu; applyMiniArt(); applyMediaArt(); } }
    const ban = $('#banner'); ban.hidden = !(c.banner && c.banner.enabled && c.banner.text);
    if (!ban.hidden) ban.innerHTML = c.banner.link ? `<a href="${esc(c.banner.link)}">${esc(c.banner.text)}</a>` : esc(c.banner.text);
    const ht = $('#heroText'); ht.textContent = c.hero_text || ''; ht.hidden = !c.hero_text;
    if (window.ETB_TICKER) ETB_TICKER.apply(c.ticker);
    LASTBG = c.background; ETB_BG.apply($('#bgl'), c.background, PV_DEVICE);
    if (c.presets) { const next = c.presets.filter(p => p && p.target !== 'requests' && p.target !== 'djs').map(p => [p.label, p.target === 'live' ? 'live' : p.target]); window.ETB_PRESETS.splice(0, window.ETB_PRESETS.length, ...next); }
    if (c.socials) renderSocials(c.socials); renderPgrid();
    ENABLED = enableDecks(c.decks && c.decks.enabled);
    $$('.dots button').forEach((b, k) => b.hidden = !ENABLED.includes(DECKS[k].id));
    VCFG = c.video || VCFG;   // Jet Life: the YouTube catalog lives in the in-dash video unit under the radio; keep it visible
    const want = Q.get('deck') || localStorage.getItem('etb.deck');
    // DEH-990 is the homepage default. A saved choice or ?deck= still wins. Ignore stale API defaults of nightrider or touch.
    const cfgDef = c.decks && c.decks.default;
    const defId = want || (cfgDef && cfgDef !== 'nightrider' && cfgDef !== 'touch' ? cfgDef : 'deh990');
    const def = DECKS.findIndex(d => d.id === defId);
    if (want && ENABLED.includes(DECKS[cur].id)) mount(cur, false);
    else mount(def >= 0 && ENABLED.includes(DECKS[def].id) ? def : (ENABLED.includes(DECKS[0].id) ? 0 : nextEnabled(1)), false);
    loadVideos();
  }
  function loadVideos() {
    // Jet Life uses the official YouTube catalog in the in-dash unit (js/videos.js). Do not overwrite it with the clip API.
    if (!window.ETB_VIDEO || window.ETB_VIDEO.mode === 'youtube') return;
    get('/api/public/videos').then(l => { if (Array.isArray(l) && l.length) ETB_VIDEO.setList(l.map(v => ({...v, src: v.src, poster: v.poster})), VCFG); }).catch(() => {});
  }
  var LASTBG = null, PV_DEVICE = null; ETB_BG.apply($('#bgl'), null);   // background: re-pick when the page crosses the phone/desktop breakpoint
  addEventListener('resize', () => { clearTimeout(window._bgT); window._bgT = setTimeout(() => ETB_BG.apply($('#bgl'), LASTBG, PV_DEVICE), 200); });
  if (Q.has('preview')) {   // owner studio live preview (draft settings via postMessage from the studio origin only)
    const ok = [C.studioOrigin, C.api].filter(Boolean).concat(/^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? [location.origin, 'http://127.0.0.1:8080', 'http://localhost:8080'] : []);
    addEventListener('message', e => { if (ok.includes(e.origin) && e.data && e.data.type === 'etb-preview') { PV_DEVICE = e.data.device || null; applySite(e.data.site); } });
  }
  get('/api/public/site').then(applySite).catch(() => loadVideos());
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 3200); }

  function renderPgrid() { $('.pgrid').innerHTML = window.ETB_PRESETS.map((p, i) => `<button data-act="preset${i + 1}"><b>${i + 1}</b>${esc(p[0])}</button>`).join(''); }
  renderPgrid();
  // sticky mini-player once the deck scrolls away (phones)
  if (matchMedia('(pointer:coarse)').matches) $('#mini').hidden = false;   // phones: one compact sticky mini-player, always there
  else new IntersectionObserver(([e]) => { $('#mini').hidden = e.isIntersecting; }, {threshold: 0}).observe($('.np'));
  mount(cur, true);
  paintVol();
  // pre-render the logo into a dot grid for the dot-matrix window
  const li = new Image(); li.src = 'assets/logo-96.webp'; li.onload = () => { st.logoGrid = VFD.imageGrid(li, 48, 26); };
  if (document.fonts) document.fonts.ready.then(fit);
})();
