/* Loads the official Jet Life Recordings catalog into the in-dash video deck and the thumbnail strip under it.
   List comes from assets/video/latest.json (GitHub Action refreshes it from the public RSS feed). No API key. */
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
  const strip = $('#ytStrip');
  if (!strip && !$('#vdeck')) return;

  let channel = FALLBACK.channel;
  let videos = [];
  const PIN = (window.ETB_SITE && ETB_SITE.videoFirst) || { id: 'aA3C8HzuXzA', title: 'Raps and Low-riders S4 EP4' };
  function pinFirst(list) {
    const id = PIN.id;
    const rest = (list || []).filter(v => v && v.id && v.id !== id);
    const found = (list || []).find(v => v && v.id === id);
    const head = Object.assign({
      id,
      title: PIN.title || id,
      published: '',
      url: 'https://www.youtube.com/watch?v=' + id,
      thumb: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'
    }, found || {});
    return [head].concat(rest);
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
  }

  function markCurrent(i) {
    $$('.yt-thumb', strip).forEach((b, n) => {
      const on = n === i;
      b.classList.toggle('is-current', on);
      b.setAttribute('aria-current', on ? 'true' : 'false');
    });
  }

  function renderStrip() {
    if (!strip) return;
    const link = $('#ytChannelLink');
    if (link) { link.href = channel.url; link.textContent = channel.handle || channel.name; }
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
      const i = +b.dataset.i;
      markCurrent(i);
      if (window.ETB_VIDEO) ETB_VIDEO.playAt(i, true);
    });
  }

  function wireNav() {
    const wrap = strip && strip.closest('.yt-strip-wrap');
    if (!wrap || !strip) return;
    wrap.addEventListener('click', e => {
      const prev = e.target.closest('[data-yt-prev]');
      const next = e.target.closest('[data-yt-next]');
      if (!prev && !next) return;
      const dx = Math.round(strip.clientWidth * 0.8) * (next ? 1 : -1);
      strip.scrollBy({ left: dx, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }

  // Keep the current thumb in the strip only. Never scrollIntoView on the page — YouTube
  // timeupdates fire etb:yt-sync continuously, and block:'nearest' was snapping the window back.
  let lastSync = -1;
  window.addEventListener('etb:yt-sync', e => {
    const i = e.detail && e.detail.index;
    if (typeof i !== 'number') return;
    markCurrent(i);
    if (i === lastSync) return;
    lastSync = i;
    const t = strip && strip.querySelector(`.yt-thumb[data-i="${i}"]`);
    if (!t || !strip) return;
    const sRect = strip.getBoundingClientRect(), tRect = t.getBoundingClientRect();
    const delta = (tRect.left + tRect.width / 2) - (sRect.left + sRect.width / 2);
    if (Math.abs(delta) < 4) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof strip.scrollBy === 'function') strip.scrollBy({ left: delta, behavior: reduce ? 'auto' : 'smooth' });
    else strip.scrollLeft += delta;
  });

  async function boot() {
    try {
      const r = await fetch('assets/video/latest.json', { cache: 'no-cache' });
      if (r.ok) {
        const data = await r.json();
        if (data.channel) channel = Object.assign({}, FALLBACK.channel, data.channel);
        if (Array.isArray(data.videos)) videos = data.videos.filter(v => v && v.id);
      }
    } catch (_) {}
    videos = pinFirst(videos);
    if (window.ETB_VIDEO) ETB_VIDEO.setList(videos, { loop: true, shuffle: false });
    renderStrip();
    wireNav();
  }

  boot();
})();
