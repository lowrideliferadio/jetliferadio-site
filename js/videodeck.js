/* Video deck: a separate in-dash video unit under the radio deck. Same finish as the selected radio skin.
   Plays the official Jet Life Recordings YouTube catalog in the screen (youtube-nocookie). No API key. */
(function () {
  const SKIN = {nightrider: ['night', 'key dark vk-night', 'NIGHT RIDER VIDEO · ET-7000V'], multicd: ['gun', 'gunkey', 'MULTI-CD VIDEO · ET-9000V'],
    stack: ['silver', 'silv', 'IN-DASH MONITOR · ET-5500V'], touch: ['gloss', 'cap', 'ET-X1 VIDEO']};
  const ic = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>', next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
    repeat: '<svg viewBox="0 0 24 24"><path d="M5 9a4 4 0 0 1 4-4h9l-2.5-2.5M19 15a4 4 0 0 1-4 4H6l2.5 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24"><path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mic: '<svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    spk: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8a5 5 0 0 1 0 8M18.5 5.5a8.5 8.5 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    muted: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };
  const W = 1000, H = 560;
  const YT_ORIGIN = 'https://www.youtube-nocookie.com';
  const UPLOADS = 'UUpwOvOFobbf-qg-gMhrdymQ';
  const frame = document.createElement('iframe');
  frame.id = 'ytFrame';
  frame.title = 'Jet Life Recordings video player';
  frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
  frame.setAttribute('allowfullscreen', '');
  frame.setAttribute('playsinline', '1');
  frame.setAttribute('webkit-playsinline', '1');
  frame.tabIndex = -1;
  frame.setAttribute('tabindex', '-1');
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  const PRELAUNCH_TEST = () => !!(window.ETB_SITE && ETB_SITE.prelaunch);   // prelaunch test radio plays through this iframe: leave it alone
  const PIN = (window.ETB_SITE && ETB_SITE.videoFirst) || { id: 'aA3C8HzuXzA', title: 'Raps and Low-riders S4 EP4' };
  const S = {list: [{ id: PIN.id, title: PIN.title || PIN.id, thumb: 'https://i.ytimg.com/vi/' + PIN.id + '/hqdefault.jpg' }], i: 0, loop: true, shuffle: false, overlay: true, wanted: false, enabled: true, playing: false, muted: false, vol: 100, t: 0, dur: 0, playerState: -1, radioHold: false};
  const stateCbs = [];
  let stage = null, root = null, listening = false, lastSrc = '';

  function origin() { return location.origin || ''; }
  function embedSrc(videoId, autoplay) {
    // mute=0 is required: YouTube autoplay otherwise starts silent, and iOS will not unmute a hidden player later.
    // Ernie: the first video on the homepage autoplays MUTED ('bg'). mute=1 lets browsers allow autoplay; the viewer's
    // own video Play / unmute turns sound on. User-started playback keeps mute=0 as before.
    const q = new URLSearchParams({ rel: '0', modestbranding: '1', playsinline: '1', enablejsapi: '1', origin: origin(), mute: autoplay === 'bg' ? '1' : '0' });
    if (autoplay) q.set('autoplay', '1');
    return `${YT_ORIGIN}/embed/${encodeURIComponent(videoId)}?${q}`;
  }
  function playlistSrc() {
    const q = new URLSearchParams({ rel: '0', modestbranding: '1', playsinline: '1', enablejsapi: '1', origin: origin(), listType: 'playlist', list: UPLOADS });
    return `${YT_ORIGIN}/embed/videoseries?${q}`;
  }
  function cmd(func, args) {
    if (!frame.contentWindow) return;
    try { frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), YT_ORIGIN); } catch (_) {}
  }
  function bindFrame() {
    listening = false;
    frame.addEventListener('load', onFrameLoad);
  }
  function onFrameLoad() {
    try {
      frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN);
      listening = true;
    } catch (_) {}
    if (S.wanted) {
      cmd('unMute');
      cmd('setVolume', [S.muted ? 0 : (S.vol || 100)]);
      cmd('playVideo');
    }
  }
  function setFrame(src, force) {
    if (!force && lastSrc === src && frame.parentNode) return false;
    lastSrc = src;
    listening = false;
    frame.removeEventListener('load', onFrameLoad);
    frame.src = src;
    bindFrame();
    return true;
  }

  function key(act, x, y, w, h, cls, inner, label) {
    return `<button class="k ${cls}" data-vact="${act}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px" aria-label="${label}">${inner}</button>`;
  }
  function html(id) {
    const [plate, kc, model] = SKIN[id] || SKIN.nightrider;
    const col = [['vol+', '<em>+</em>', 'Video volume up'], ['vol-', '<em>−</em>', 'Video volume down'], ['mute', `<span class="i snd">${ic.muted}${ic.spk}</span>`, 'Unmute / mute video'],
      ['play', `<span class="i pp">${ic.play}${ic.pause}</span>`, 'Play / pause video', 'home'], ['disp', '<em>▭</em><small>DISP</small>', 'Show / hide info'], ['next', `<span class="i">${ic.next}</span>`, 'Next clip'], ['prev', `<span class="i">${ic.prev}</span>`, 'Previous clip']];
    let y = 44; const keys = col.map(c => { const h = c[3] ? 76 : 50, k = key(c[0], 22, y, 64, h, kc + (c[3] ? ' ' + c[3] : ''), c[1], c[2]); y += h + 10; return k; }).join('');
    const bar = [['play', `<span class="i pp">${ic.play}${ic.pause}</span>`, 'Play / pause'], ['prev', ic.prev, 'Previous clip'], ['next', ic.next, 'Next clip'],
      ['loop', ic.repeat, 'Loop playlist'], ['shuffle', ic.shuffle, 'Shuffle'], ['chan', ic.mic, 'Open Jet Life Recordings on YouTube']]
      .map((b, i) => `<button class="k vb${i === 5 ? ' last' : ''}" data-vact="${b[0]}" aria-label="${b[2]}">${b[1]}</button>`).join('');
    return `<div class="face" style="width:${W}px;height:${H}px"><div class="plate ${plate}" style="height:${H}px">
      <i class="lip top"></i><div class="slot thin" style="left:150px;top:16px;width:600px"></div><div class="silk tiny" style="left:790px;top:14px">${model}</div>
      ${keys}
      <div class="vscreen" style="left:104px;top:36px;width:840px;height:416px"><div class="vhold"></div>
        <div class="vover"><small>JET LIFE RECORDINGS</small><b data-v="title">—</b><span data-v="sub"></span></div>
        <div class="vclock" data-v="time">00:00 / 00:00</div><div class="vbadge" data-v="badge">TAP PLAY TO WATCH</div>
        <i class="glass big"></i></div>
      <div class="vbar" style="left:104px;top:462px;width:840px;height:58px">${bar}</div>
      <div class="vbrand"><img src="assets/logo-96.webp" alt="" width="22" height="22"><b>JET LIFE RECORDINGS</b></div>
    </div></div>`;
  }
  function fit() {
    if (!stage) return; const k = Math.floor(stage.clientWidth) / W; stage.style.height = (H * k) + 'px';
    const f = stage.querySelector('.face'); if (f) f.style.transform = `scale(${k})`;
  }
  function q(k) { return root && root.querySelector(`[data-v="${k}"]`); }
  const fmt = x => isFinite(x) && x > 0 ? `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(Math.floor(x % 60)).padStart(2, '0')}` : '00:00';
  function sync() {
    if (!root) return; const c = S.list[S.i] || {};
    const t = q('title'); if (t) t.textContent = c.title || (S.list.length ? 'Jet Life Recordings' : 'Latest uploads');
    const s = q('sub'); if (s) s.textContent = S.list.length
      ? `Clip ${S.i + 1} of ${S.list.length}${S.shuffle ? ' · SHUFFLE' : ''}${S.loop ? ' · LOOP' : ''}`
      : 'Official channel · uploads';
    const tm = q('time'); if (tm) tm.textContent = `${fmt(S.t)} / ${fmt(S.dur)}`;
    const badge = q('badge'); if (badge) badge.textContent = S.muted ? 'MUTED' : (S.playing ? 'PLAYING' : 'TAP PLAY TO WATCH');
    root.classList.toggle('vplaying', S.playing); root.classList.toggle('vmuted', S.muted); root.classList.toggle('vover-off', !S.overlay || S.playing);
    root.querySelectorAll('[data-vact=loop]').forEach(b => b.classList.toggle('lit', S.loop));
    root.querySelectorAll('[data-vact=shuffle]').forEach(b => b.classList.toggle('lit', S.shuffle));
    window.dispatchEvent(new CustomEvent('etb:yt-sync', { detail: { index: S.i, playing: S.playing, id: c.id } }));
  }

  function load(i, autoplay) {
    if (!S.list.length) {
      setFrame(playlistSrc());
      S.playing = false;
      sync();
      return;
    }
    S.i = (i + S.list.length) % S.list.length;
    const c = S.list[S.i];
    S.t = 0; S.dur = 0;
    if (listening && frame.parentNode && lastSrc && lastSrc.indexOf('/embed/videoseries') < 0 && autoplay) {
      cmd('unMute'); cmd('setVolume', [S.muted ? 0 : S.vol]); cmd('loadVideoById', [c.id]); cmd('playVideo');
      S.wanted = true;
    } else {
      setFrame(embedSrc(c.id, !!autoplay), !!autoplay);
      S.wanted = !!autoplay;
    }
    sync();
  }
  function next(d, auto) {
    if (!S.list.length) return;
    if (S.shuffle && S.list.length > 1) { let j; do { j = Math.floor(Math.random() * S.list.length); } while (j === S.i); return load(j, true); }
    if (auto && !S.loop && S.i === S.list.length - 1 && d > 0) { S.wanted = false; S.playing = false; cmd('pauseVideo'); sync(); return; }
    load(S.i + d, true);
  }
  function act(a) {
    if (a === 'play') {
      S.radioHold = false;
      if (S.bgAuto) {   // viewer takes over the muted autoplay: sound on; if it was already running, keep it running
        S.bgAuto = false; S.muted = false; cmd('unMute'); cmd('setVolume', [S.vol || 100]);
        S.wanted = true;
        if (S.playing) { window.dispatchEvent(new Event('etb:video-play')); sync(); return; }
      }
      if (S.playing) { S.wanted = false; cmd('pauseVideo'); S.playing = false; }
      else { S.wanted = true; if (!lastSrc || lastSrc.indexOf('/embed/') < 0) load(S.i, true); else cmd('playVideo'); S.playing = true; window.dispatchEvent(new Event('etb:video-play')); }
    } else if (a === 'mute') { S.bgAuto = false; S.muted = !S.muted; cmd(S.muted ? 'mute' : 'unMute'); }
    else if (a === 'vol+') { S.muted = false; S.vol = Math.min(100, S.vol + 10); cmd('unMute'); cmd('setVolume', [S.vol]); }
    else if (a === 'vol-') { S.vol = Math.max(0, S.vol - 10); cmd('setVolume', [S.vol]); if (S.vol === 0) { S.muted = true; cmd('mute'); } }
    else if (a === 'next') next(1); else if (a === 'prev') next(-1);
    else if (a === 'loop') S.loop = !S.loop; else if (a === 'shuffle') S.shuffle = !S.shuffle;
    else if (a === 'disp') S.overlay = !S.overlay;
    else if (a === 'chan') window.open((window.ETB_SITE && ETB_SITE.youtube) || 'https://www.youtube.com/@jetliferecordings', '_blank', 'noopener,noreferrer');
    sync();
  }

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
    if (info && typeof info === 'object') {
      if (typeof info.currentTime === 'number') S.t = info.currentTime;
      if (typeof info.duration === 'number') S.dur = info.duration;
      if (typeof info.muted === 'boolean') S.muted = info.muted;
      if (typeof info.volume === 'number') S.vol = info.volume;
    }
    if (state !== undefined) S.playerState = state;
    if (state === 1) {
      S.playing = true;
      if (S.bgAuto) { S.muted = true; }   // muted homepage autoplay: keep it silent and do not stop the radio
      else {
        S.wanted = true;
        if (S.muted) { S.muted = false; cmd('unMute'); cmd('setVolume', [S.vol || 100]); }
        if (!S.radioHold) window.dispatchEvent(new Event('etb:video-play'));
      }
    } else if (state === 2) {
      S.playing = false;
    } else if (state === 0) {
      S.playing = false;
      if (S.radioHold) window.dispatchEvent(new Event('etb:test-ended'));
      else if (S.wanted) next(1, true);
    }
    if (state !== undefined) {
      const ev = evidence();
      stateCbs.forEach(fn => { try { fn(ev); } catch (_) {} });
    }
    if (state !== undefined || (info && (info.currentTime != null || info.duration != null))) sync();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && S.playing) { cmd('pauseVideo'); }
    else if (!document.hidden && S.wanted && S.list.length) cmd('playVideo');
  });
  window.addEventListener('etb:radio-play', () => {
    if (S.radioHold) return; // radio audio is this same visible iframe
    if (S.bgAuto) return;   // muted homepage autoplay has no sound: let it keep playing next to the radio
    if (S.playing || S.wanted) { S.wanted = false; S.playing = false; cmd('pauseVideo'); sync(); }
  });

  function evidence() {
    const c = S.list[S.i] || {};
    return { playerState: S.playerState, muted: !!S.muted, volume: S.vol, currentTime: S.t, duration: S.dur, playing: !!S.playing, id: c.id || '', radioHold: !!S.radioHold };
  }

  window.ETB_VIDEO = {
    mode: 'youtube',
    el: frame,
    mount(el, deckId) {          // called on every deck switch: restyle, keep the same iframe
      stage = el; stage.innerHTML = html(deckId); root = stage; const hold = stage.querySelector('.vhold'); if (hold) hold.appendChild(frame); if (window.ETB_tex) ETB_tex(stage, 'v' + (SKIN[deckId] ? deckId : 'nightrider'));
      stage.onclick = e => { const b = e.target.closest('[data-vact]'); if (b) { b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); act(b.dataset.vact); } };
      if (!lastSrc) { if (S.list.length) { S.bgAuto = !PRELAUNCH_TEST(); setFrame(embedSrc(S.list[S.i].id, S.bgAuto ? 'bg' : false)); } else setFrame(playlistSrc()); }
      fit(); sync();
    },
    fit,
    setList(list, cfg) {
      const cur = S.list[S.i] && S.list[S.i].id;
      S.list = (list || []).filter(c => c && c.id);
      if (cfg) Object.assign(S, {loop: cfg.loop !== false, shuffle: !!cfg.shuffle});
      const keep = cur ? S.list.findIndex(c => c.id === cur) : -1;
      if (keep >= 0) { S.i = keep; if (!lastSrc) load(S.i, false); else sync(); }
      else load(0, false);
    },
    playAt(i, autoplay) { S.radioHold = false; load(i, autoplay !== false); },
    startAudio(id, opts) {
      // Play this id in the already-visible in-dash screen. Must run inside a user tap on iOS:
      // assign src (autoplay=1, mute=0, playsinline=1) in this turn; then unMute + setVolume + playVideo.
      opts = opts || {};
      if (!id) return;
      S.muted = !!opts.muted;
      S.vol = opts.volume != null ? opts.volume : 100;
      S.wanted = true;
      S.radioHold = true;
      S.t = 0;
      let i = S.list.findIndex(c => c.id === id);
      if (i < 0) {
        S.list = [{ id, title: opts.title || id, artist: opts.artist || '', thumb: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg' }].concat(S.list);
        i = 0;
      }
      S.i = i;
      setFrame(embedSrc(id, true), true);
      cmd('unMute');
      cmd('setVolume', [S.muted ? 0 : S.vol]);
      cmd('playVideo');
      sync();
    },
    pause() { S.wanted = false; S.playing = false; S.radioHold = false; cmd('pauseVideo'); sync(); },
    setVolume(v, muted) { if (v != null) S.vol = v; if (muted != null) S.muted = !!muted; cmd(S.muted || !S.vol ? 'mute' : 'unMute'); cmd('setVolume', [S.muted ? 0 : S.vol]); },
    onState(fn) { if (typeof fn === 'function') stateCbs.push(fn); },
    evidence() { return evidence(); },
    hide(h) { const wrap = stage && stage.closest('.vdin'); if (wrap) wrap.hidden = h; if (h) { S.wanted = false; cmd('pauseVideo'); S.playing = false; S.radioHold = false; } }
  };
  window.ETB_YT = { pause: () => window.ETB_VIDEO.pause(), playAt: (i, a) => window.ETB_VIDEO.playAt(i, a) };
  addEventListener('resize', fit);
  document.addEventListener('click', e => { const b = e.target.closest('.vdeck-bar [data-vact]'); if (b) act(b.dataset.vact); });
})();
