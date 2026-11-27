/* Jet Life Apparel carousel: live Shopify public JSON, fallback to assets/shop/latest.json.
   Clean product URLs only (no ad / UTM parameters). */
(function () {
  const STORE = (window.ETB_SITE && window.ETB_SITE.apparel) || 'https://jetlifeapparel.com';
  const LIVE = [
    STORE.replace(/\/$/, '') + '/products.json?limit=250&page=1',
    STORE.replace(/\/$/, '') + '/products.json?limit=250&page=2'
  ];
  const FALLBACK = new URL('assets/shop/latest.json', document.baseURI).href;
  const MAX = 24;
  const MONEY = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  const imgSrc = (url) => {
    if (!url) return '';
    const u = url.startsWith('//') ? 'https:' + url : url;
    return u.replace(/(\.[a-zA-Z]+)(\?|$)/, '_600x$1$2');
  };
  const firstImage = (p) => {
    for (const im of p.images || []) if (im && im.src) return im.src;
    return (p.image && p.image.src) || p.image || '';
  };
  const priceOf = (p) => {
    if (p.price != null && p.currency) return p.price;
    const nums = (p.variants || []).map(v => parseFloat(v && v.price)).filter(n => !isNaN(n));
    return nums.length ? Math.min.apply(null, nums).toFixed(2) : null;
  };
  const normalize = (list) => {
    const seen = new Set();
    const out = [];
    for (const p of list || []) {
      const handle = p.handle;
      const image = firstImage(p);
      const price = priceOf(p);
      if (!handle || !image || price == null || seen.has(handle)) continue;
      seen.add(handle);
      out.push({
        title: p.title || handle,
        url: (p.url && String(p.url).startsWith(STORE)) ? p.url.split('?')[0] : STORE.replace(/\/$/, '') + '/products/' + handle,
        price,
        image,
        published_at: p.published_at || p.created_at || '',
        created_at: p.created_at || ''
      });
    }
    out.sort((a, b) => (b.published_at + b.created_at).localeCompare(a.published_at + a.created_at));
    return out.slice(0, MAX);
  };

  function fetchJson(url) {
    return fetch(url, { headers: { Accept: 'application/json' } }).then(r => r.ok ? r.json() : Promise.reject(r.status));
  }

  function load() {
    return Promise.all(LIVE.map(u => fetchJson(u).catch(() => ({ products: [] }))))
      .then(pages => {
        const merged = [];
        pages.forEach(d => (d.products || []).forEach(p => merged.push(p)));
        const items = normalize(merged);
        if (items.length) return items;
        throw new Error('empty live feed');
      })
      .catch(() => fetchJson(FALLBACK).then(d => normalize(d.products || d)));
  }

  function card(p) {
    const a = document.createElement('a');
    a.className = 'shop-card';
    a.href = p.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.innerHTML = `<span class="shop-card-img"><img src="${imgSrc(p.image)}" alt="" loading="eager" referrerpolicy="no-referrer" width="320" height="320"></span>`
      + `<span class="shop-card-name">${esc(p.title)}</span>`
      + `<span class="shop-card-price">${MONEY.format(parseFloat(p.price))}</span>`;
    return a;
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function mount(items) {
    const root = document.getElementById('shopCarousel');
    if (!root || !items.length) { const sec = document.getElementById('shop'); if (sec && !items.length) sec.hidden = true; return; }
    root.replaceChildren();
    const trackItems = items.concat(items); // seamless loop when auto-scrolling
    trackItems.forEach(p => root.appendChild(card(p)));
    setupCarousel(root, items.length);
  }

  function setupCarousel(root, n) {
    const wrap = root.closest('.carousel-wrap');
    const prev = wrap && wrap.querySelector('[data-carousel-prev]');
    const next = wrap && wrap.querySelector('[data-carousel-next]');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = () => Math.min(root.clientWidth * 0.8, (root.querySelector('.shop-card') || { offsetWidth: 260 }).offsetWidth + 16);
    const jumpHomeIfNeeded = () => {
      // If we cloned the list, wrap the scroll position halfway.
      const half = root.scrollWidth / 2;
      if (root.scrollLeft >= half - 4) root.scrollLeft -= half;
    };
    if (prev) prev.addEventListener('click', () => { pause = 8; root.scrollBy({ left: -step(), behavior: reduce ? 'auto' : 'smooth' }); });
    if (next) next.addEventListener('click', () => { pause = 8; root.scrollBy({ left: step(), behavior: reduce ? 'auto' : 'smooth' }); });

    let pause = 0, hovering = false, touching = false;
    root.addEventListener('pointerenter', () => { hovering = true; });
    root.addEventListener('pointerleave', () => { hovering = false; });
    wrap && wrap.addEventListener('focusin', () => { hovering = true; });
    wrap && wrap.addEventListener('focusout', () => { hovering = false; });
    root.addEventListener('touchstart', () => { touching = true; pause = 10; }, { passive: true });
    root.addEventListener('touchend', () => { touching = false; }, { passive: true });
    root.addEventListener('wheel', () => { pause = 8; }, { passive: true });
    root.addEventListener('scroll', jumpHomeIfNeeded, { passive: true });

    if (reduce || n < 2) return;
    let last = performance.now();
    function tick(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (pause > 0) pause -= dt;
      else if (!hovering && !touching && !document.hidden) {
        root.scrollLeft += 36 * dt; // ~36px / sec
        jumpHomeIfNeeded();
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  load().then(mount).catch(() => { const sec = document.getElementById('shop'); if (sec) sec.hidden = true; });
})();
