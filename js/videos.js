/* Official Jet Life Recordings videos: main youtube-nocookie player + thumbnail strip.
   List comes from assets/video/latest.json (GitHub Action refreshes it from the public RSS feed).
   No API key. If the list is missing, falls back to the channel uploads playlist. */
(function () {
  const FALLBACK = {
    channel: {
      id: 'UCpwOvOFobbf-qg-gMhrdymQ',
      handle: '@jetliferecordings',
      name: 'Jet Life Recordings',
      url: 'https://www.youtube.com/@jetliferecordings',
      uploadsPlaylist: 'UUpwOvOFobbf-qg-gMhrdymQ'
    },
    videos: []
  };
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const YT_ORIGIN = 'https://www.youtube-nocookie.com';
  const mount = $('#ytPlayer');
  if (!mount) return;

  let channel = FALLBACK.channel;
  let videos = [];
  let current = 0;
  let iframe = null;
  let listening = false;

  function origin() { return location.origin || ''; }

  function embedSrc(videoId, autoplay) {
    const q = new URLSearchParams({
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      enablejsapi: '1',
      origin: origin()
    });
    if (autoplay) q.set('autoplay', '1');
    return `${YT_ORIGIN}/embed/${encodeURIComponent(videoId)}?${q}`;
  }

  function playlistSrc() {
    const q = new URLSearchParams({
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      enablejsapi: '1',
      origin: origin(),
      listType: 'playlist',
      list: channel.uploadsPlaylist
    });
    return `${YT_ORIGIN}/embed/videoseries?${q}`;
  }

  function cmd(func, args) {
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), YT_ORIGIN);
  }

  function bindFrame() {
    listening = false;
    iframe.addEventListener('load', () => {
      try {
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN);
        listening = true;
      } catch (_) {}
    });
  }

  function setTitle(text) {
    const el = $('#ytNowTitle');
    if (el) el.textContent = text || channel.name;
  }

  function markCurrent() {
    $$('.yt-thumb', mount).forEach((b, i) => {
      const on = i === current;
      b.classList.toggle('is-current', on);
      b.setAttribute('aria-current', on ? 'true' : 'false');
    });
  }

  function playAt(i, autoplay) {
    if (!videos.length) return;
    current = (i + videos.length) % videos.length;
    const v = videos[current];
    setTitle(v.title);
    markCurrent();
    if (iframe && listening && autoplay) {
      cmd('loadVideoById', [v.id]);
    } else if (iframe) {
      iframe.src = embedSrc(v.id, !!autoplay);
      bindFrame();
    }
    const t = $(`.yt-thumb[data-i="${current}"]`, mount);
    if (t) t.scrollIntoView({ inline: 'center', block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function pause() { cmd('pauseVideo'); }

  window.addEventListener('message', e => {
    if (e.origin !== YT_ORIGIN && e.origin !== 'https://www.youtube.com') return;
    let data = e.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch { return; }
    }
    if (!data || typeof data !== 'object') return;
    const info = data.info;
    const state = (info && typeof info === 'object' && 'playerState' in info)
      ? info.playerState
      : (data.event === 'onStateChange' ? (typeof info === 'number' ? info : info && info.playerState) : undefined);
    if (state === 1) window.dispatchEvent(new Event('etb:video-play'));
    if (state === 0 && videos.length > 1) playAt(current + 1, true);
  });

  window.addEventListener('etb:radio-play', pause);
  window.ETB_YT = { pause, playAt };

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
  }

  function renderList() {
    const screen = $('#ytScreen', mount);
    const strip = $('#ytStrip', mount);
    if (!screen) return;
    iframe = document.createElement('iframe');
    iframe.id = 'ytFrame';
    iframe.title = 'Jet Life Recordings video player';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.setAttribute('allowfullscreen', '');
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.loading = 'lazy';
    if (videos.length) {
      iframe.src = embedSrc(videos[0].id, false);
      setTitle(videos[0].title);
    } else {
      iframe.src = playlistSrc();
      setTitle(`${channel.name} · uploads`);
    }
    screen.innerHTML = '';
    screen.appendChild(iframe);
    bindFrame();

    if (!strip) return;
    if (!videos.length) {
      strip.innerHTML = `<p class="yt-empty">Open the <a href="${esc(channel.url)}" target="_blank" rel="noopener noreferrer">Jet Life Recordings channel</a> to watch the latest uploads.</p>`;
      return;
    }
    strip.innerHTML = videos.map((v, i) => {
      const src = v.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/mqdefault.jpg`;
      return `<button type="button" class="yt-thumb${i === 0 ? ' is-current' : ''}" data-i="${i}" aria-current="${i === 0 ? 'true' : 'false'}" aria-label="Play ${esc(v.title)}">
        <span class="yt-thumb-img"><img src="${esc(src)}" alt="" width="320" height="180" loading="${i < 6 ? 'eager' : 'lazy'}" decoding="async" referrerpolicy="no-referrer"></span>
        <span class="yt-thumb-meta"><b>${esc(v.title)}</b><small>${esc(fmtDate(v.published))}</small></span>
      </button>`;
    }).join('');
    strip.addEventListener('click', e => {
      const b = e.target.closest('.yt-thumb');
      if (!b) return;
      playAt(+b.dataset.i, true);
    });
  }

  function wireNav() {
    const scroller = $('#ytStrip', mount);
    if (!scroller) return;
    mount.addEventListener('click', e => {
      const prev = e.target.closest('[data-yt-prev]');
      const next = e.target.closest('[data-yt-next]');
      if (!prev && !next) return;
      const dx = Math.round(scroller.clientWidth * 0.8) * (next ? 1 : -1);
      scroller.scrollBy({ left: dx, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }

  async function boot() {
    try {
      const r = await fetch('assets/video/latest.json', { cache: 'no-cache' });
      if (r.ok) {
        const data = await r.json();
        if (data.channel) channel = Object.assign({}, FALLBACK.channel, data.channel);
        if (Array.isArray(data.videos)) videos = data.videos.filter(v => v && v.id);
      }
    } catch (_) {}
    const link = $('#ytChannelLink');
    if (link) { link.href = channel.url; link.textContent = channel.handle || channel.name; }
    renderList();
    wireNav();
  }

  boot();
})();
