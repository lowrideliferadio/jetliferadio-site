/* Prelaunch test source for the car-deck radio.
   Plays official Curren$y tracks from the Jet Life Recordings YouTube channel through the
   already-visible in-dash video screen (youtube-nocookie). A hidden or 0-opacity iframe is
   muted by iOS Safari, so we never use one. No audio files are stored in the repo.
   Disabled automatically when prelaunch is off. */
(function () {
  const C = window.ETB_SITE || {};
  if (!C.prelaunch) return;
  const DEFAULTS = [
    { id: 'oyYh6NWMdKk', title: 'Kamikaze Drive', artist: 'Curren$y & Harry Fraud' },
    { id: 'lTr9Hvmro0k', title: 'Colorblast', artist: 'Curren$y & Harry Fraud' }
  ];
  let tracks = Array.isArray(C.testTracks) && C.testTracks.length ? C.testTracks.slice() : DEFAULTS.slice();
  const S = { i: 0, playing: false, wanted: false, vol: 100, muted: false };
  const listeners = { playing: [], stopped: [] };

  function cur() { return tracks[S.i] || tracks[0]; }
  function emit(name) { (listeners[name] || []).forEach(fn => { try { fn(cur(), S); } catch (_) {} }); }

  function startVisible(id, title, artist) {
    if (!window.ETB_VIDEO || typeof ETB_VIDEO.startAudio !== 'function') return false;
    // Must stay synchronous in the Play tap: iOS only allows unmuted autoplay in that gesture.
    ETB_VIDEO.startAudio(id, { muted: S.muted, volume: S.muted ? 0 : S.vol, title: title, artist: artist });
    return true;
  }

  function play() {
    const t = cur();
    S.wanted = true;
    startVisible(t.id, t.title, t.artist);
    window.dispatchEvent(new CustomEvent('etb:test-track', { detail: { track: t, index: S.i } }));
    return t;
  }
  function pause() {
    S.wanted = false;
    S.playing = false;
    if (window.ETB_VIDEO) ETB_VIDEO.pause();
    emit('stopped');
  }
  function next() { S.i = (S.i + 1) % tracks.length; return play(); }
  function prev() { S.i = (S.i - 1 + tracks.length) % tracks.length; return play(); }

  function onVideoState(ev) {
    if (!ev) return;
    if (ev.playerState === 1 && ev.radioHold) {
      S.playing = true;
      S.muted = !!ev.muted;
      if (ev.volume != null) S.vol = ev.volume;
      emit('playing');
    } else if ((ev.playerState === 2 || ev.playerState === 5) && ev.radioHold) {
      S.playing = false;
      if (!S.wanted) emit('stopped');
    }
  }

  function attach() {
    if (window.ETB_VIDEO && ETB_VIDEO.onState) ETB_VIDEO.onState(onVideoState);
    else setTimeout(attach, 30);
  }
  attach();
  window.addEventListener('etb:test-ended', () => { if (S.wanted) next(); });

  fetch('assets/video/latest.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(data => {
    if (!data || !Array.isArray(data.videos)) return;
    const extra = data.videos.filter(v => {
      const t = v.title || '';
      return /curren\s*\$?\s*y/i.test(t) && !/#shorts/i.test(t) && /official/i.test(t) && v.id;
    }).map(v => {
      const known = tracks.find(x => x.id === v.id);
      if (known) return known;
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
    usesVideoDeck: true,
    radioHold() { return !!(window.ETB_VIDEO && ETB_VIDEO.evidence && ETB_VIDEO.evidence().radioHold); },
    play, pause, next, prev,
    setVolume(v) { S.vol = Math.round(Math.max(0, Math.min(1, v)) * 100); if (window.ETB_VIDEO) ETB_VIDEO.setVolume(S.vol, S.muted); },
    setMuted(m) { S.muted = !!m; if (window.ETB_VIDEO) ETB_VIDEO.setVolume(S.vol, S.muted); },
    isPlaying() { return S.playing; },
    current() { return cur(); },
    evidence() {
      const ev = (window.ETB_VIDEO && ETB_VIDEO.evidence && ETB_VIDEO.evidence()) || {};
      return Object.assign({ wanted: S.wanted, track: cur() }, ev, { playing: S.playing });
    },
    on(name, fn) { if (listeners[name]) listeners[name].push(fn); }
  };
})();
