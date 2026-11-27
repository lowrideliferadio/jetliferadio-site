/* Prelaunch test source for the car-deck radio: official Curren$y tracks from the
   Jet Life Recordings YouTube channel, audio-first via a hidden youtube-nocookie embed.
   No audio files are stored in the repo. Disabled automatically when prelaunch is off. */
(function () {
  const C = window.ETB_SITE || {};
  if (!C.prelaunch) return;
  const YT_ORIGIN = 'https://www.youtube-nocookie.com';
  const DEFAULTS = [
    { id: 'oyYh6NWMdKk', title: 'Kamikaze Drive', artist: 'Curren$y & Harry Fraud' },
    { id: 'lTr9Hvmro0k', title: 'Colorblast', artist: 'Curren$y & Harry Fraud' }
  ];
  let tracks = Array.isArray(C.testTracks) && C.testTracks.length ? C.testTracks.slice() : DEFAULTS.slice();
  const host = document.getElementById('ytRadioTest') || (function () {
    const d = document.createElement('div');
    d.id = 'ytRadioTest'; d.className = 'yt-radio-test'; d.setAttribute('aria-hidden', 'true');
    document.body.appendChild(d); return d;
  })();

  const frame = document.createElement('iframe');
  frame.id = 'ytRadioFrame';
  frame.title = 'Prelaunch test track';
  frame.allow = 'autoplay; encrypted-media';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  host.appendChild(frame);

  const S = { i: 0, playing: false, wanted: false, listening: false, lastSrc: '', vol: 80, muted: false };
  const listeners = { playing: [], stopped: [] };

  function origin() { return location.origin || ''; }
  function cur() { return tracks[S.i] || tracks[0]; }
  function embedSrc(id, autoplay) {
    const q = new URLSearchParams({
      rel: '0', modestbranding: '1', playsinline: '1', enablejsapi: '1',
      origin: origin(), controls: '0', disablekb: '1'
    });
    if (autoplay) q.set('autoplay', '1');
    return `${YT_ORIGIN}/embed/${encodeURIComponent(id)}?${q}`;
  }
  function cmd(func, args) {
    if (!frame.contentWindow) return;
    try { frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), YT_ORIGIN); } catch (_) {}
  }
  function onLoad() {
    try {
      frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN);
      S.listening = true;
    } catch (_) {}
  }
  frame.addEventListener('load', onLoad);

  function setSrc(id, autoplay) {
    const src = embedSrc(id, autoplay);
    S.listening = false;
    S.lastSrc = src;
    frame.src = src;
  }

  function emit(name) { (listeners[name] || []).forEach(fn => { try { fn(cur(), S); } catch (_) {} }); }

  function load(i, autoplay) {
    if (!tracks.length) return;
    S.i = (i + tracks.length) % tracks.length;
    const t = cur();
    if (autoplay && S.listening && S.lastSrc && S.lastSrc.indexOf(t.id) >= 0) {
      cmd('playVideo');
    } else if (autoplay && S.listening && S.lastSrc && S.lastSrc.indexOf('/embed/') >= 0) {
      cmd('loadVideoById', [t.id]);
    } else {
      setSrc(t.id, !!autoplay);
    }
    S.wanted = !!autoplay;
    applyVol();
    window.dispatchEvent(new CustomEvent('etb:test-track', { detail: { track: t, index: S.i } }));
  }

  function applyVol() {
    const v = S.muted ? 0 : S.vol;
    cmd('setVolume', [v]);
    cmd(S.muted || v === 0 ? 'mute' : 'unMute');
  }

  let playWait = null;
  function play() {
    return new Promise((resolve) => {
      playWait = { resolve: function (tr) { const w = playWait; playWait = null; if (w) w._done = true; resolve(tr); }, _done: false };
      load(S.i, true);
      cmd('playVideo');
      // Resolve on the user gesture so the deck can go into playing immediately.
      // YouTube state 1 will confirm via the 'playing' listener.
      resolve(cur());
    });
  }
  function pause() {
    S.wanted = false;
    S.playing = false;
    cmd('pauseVideo');
    emit('stopped');
  }
  function next() { load(S.i + 1, true); }
  function prev() { load(S.i - 1, true); }

  window.addEventListener('message', e => {
    if (e.source !== frame.contentWindow) return;
    if (e.origin !== YT_ORIGIN && e.origin !== 'https://www.youtube.com') return;
    let data = e.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
    if (!data || typeof data !== 'object') return;
    const info = data.info;
    const state = (info && typeof info === 'object' && 'playerState' in info)
      ? info.playerState
      : (data.event === 'onStateChange' ? (typeof info === 'number' ? info : info && info.playerState) : undefined);
    if (state === 1) {
      S.playing = true;
      S.wanted = true;
      if (playWait) { const w = playWait; playWait = null; w.resolve(cur()); }
      emit('playing');
    } else if (state === 2) {
      S.playing = false;
      if (!S.wanted) emit('stopped');
    } else if (state === 0) {
      S.playing = false;
      if (S.wanted) next();
      else emit('stopped');
    }
  });

  // Optionally pick more official (non-Shorts) Curren$y uploads from the same committed catalog.
  fetch('assets/video/latest.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(data => {
    if (!data || !Array.isArray(data.videos)) return;
    const extra = data.videos.filter(v => {
      const t = v.title || '';
      return /curren\s*\$?\s*y/i.test(t) && !/#shorts/i.test(t) && /official/i.test(t) && v.id;
    }).map(v => {
      const known = tracks.find(x => x.id === v.id);
      if (known) return known;
      // "Curren$y & Harry Fraud - Colorblast (Official Video)" → title/artist
      let title = v.title.replace(/\s*\(Official Video\)\s*/i, '').trim();
      let artist = 'Curren$y';
      const m = title.match(/^(.*?)\s+[-–]\s+(.*)$/);
      if (m) { artist = m[1].trim(); title = m[2].trim(); }
      return { id: v.id, title, artist };
    });
    if (extra.length) {
      const seen = new Set();
      tracks = extra.concat(tracks).filter(t => seen.has(t.id) ? false : seen.add(t.id));
    }
  }).catch(() => {});

  window.ETB_TEST = {
    enabled: true,
    play, pause, next, prev,
    setVolume(v) { S.vol = Math.round(Math.max(0, Math.min(1, v)) * 100); applyVol(); },
    setMuted(m) { S.muted = !!m; applyVol(); },
    isPlaying() { return S.playing; },
    current() { return cur(); },
    on(name, fn) { if (listeners[name]) listeners[name].push(fn); }
  };
})();
