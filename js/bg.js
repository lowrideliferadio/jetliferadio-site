/* Homepage background: aviation / luxury black presets, colour, gradient, own image or video, with dim / blur / tint,
   separate desktop and phone picks. Config lives in site settings (background.*) and is applied live. */
window.ETB_BG = (function () {
  const A = new URL('assets/bg/', document.baseURI).href;
  const cover = (name) => ({base: {d: `url(${A}${name}-d.webp) 50% 50%/cover no-repeat, #050505`, m: `url(${A}${name}-m.webp) 50% 40%/cover no-repeat, #050505`}});
  const P = {
    'blackout': {label: 'Blackout', base: '#000'},
    'night-sky': {label: 'Night sky', ...cover('night-sky')},
    'contrails': {label: 'Contrails', ...cover('contrails')},
    'runway': {label: 'Runway', ...cover('runway')},
    'cabin': {label: 'Cabin lights', ...cover('cabin')},
    'altitude': {label: 'City from altitude', ...cover('altitude')},
    'cloud-deck': {label: 'Cloud deck', ...cover('cloud-deck')},
    'piano-black': {label: 'Piano black', ...cover('piano-black')},
    'aluminum': {label: 'Brushed aluminum', base: `linear-gradient(100deg, transparent 25%, #ffffff1f 42%, transparent 58%), radial-gradient(120% 90% at 50% 30%, transparent 40%, #000a), url(${A}aluminum-tile.webp) 0 0/1024px 256px repeat, #2a2c30`},
    'gold-glow': {label: 'Gold glow (animated)', base: '#050505', cls: 'goldglow'},
  };
  const DEF = {type: 'preset', preset: 'night-sky', color: '#000000', color2: '#1a150c', angle: 160, url: '', dim: 0, blur: 0, overlay: '#000000', overlay_op: 0};
  const isMobile = () => matchMedia('(max-width: 760px)').matches || (matchMedia('(pointer: coarse)').matches && matchMedia('(max-width: 1024px)').matches);
  function normalize(b) {
    if (!b) return {same: true, desktop: {...DEF}, mobile: {...DEF}};
    if (!b.desktop) {   // old format {type, url}
      const d = b.url ? {...DEF, type: b.type === 'video' ? 'video' : 'image', url: b.url} : {...DEF}; return {same: true, desktop: d, mobile: {...d}};
    }
    return {same: b.same !== false, desktop: {...DEF, ...b.desktop}, mobile: {...DEF, ...(b.mobile || b.desktop)}};
  }
  const hexA = (h, a) => h + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');
  let lastVideo = '';
  function apply(root, cfg, device) {
    const b = normalize(cfg), dev = device || (isMobile() ? 'mobile' : 'desktop'), s = dev === 'mobile' && !b.same ? b.mobile : b.desktop;
    const media = root.querySelector('.bgl-media'), fx = root.querySelector('.bgl-fx'), dim = root.querySelector('.bgl-dim');
    root.className = 'bgl'; fx.style.cssText = ''; media.style.cssText = '';
    if (s.type !== 'video') { const v = media.querySelector('video'); if (v) v.remove(); lastVideo = ''; }
    if (s.type === 'preset') { const p = P[s.preset] || P['night-sky']; const base = typeof p.base === 'object' ? p.base[dev === 'mobile' ? 'm' : 'd'] : p.base;
      media.style.background = base; if (p.fx) fx.style.cssText = `background:${p.fx.img} 0 0/${p.fx.size} repeat;opacity:${p.fx.op}`; if (p.cls) root.classList.add(p.cls); }
    else if (s.type === 'color') media.style.background = s.color;
    else if (s.type === 'gradient') media.style.background = `linear-gradient(${+s.angle || 0}deg, ${s.color}, ${s.color2})`;
    else if (s.type === 'image' && s.url) media.style.background = `url("${encodeURI(s.url)}") 50% 50%/cover no-repeat, #000`;
    else if (s.type === 'video' && s.url) { media.style.background = '#000';
      if (lastVideo !== s.url) { let v = media.querySelector('video'); if (!v) { v = document.createElement('video'); media.appendChild(v); }
        Object.assign(v, {muted: true, defaultMuted: true, volume: 0, disableRemotePlayback: true, loop: true, autoplay: true, playsInline: true, src: s.url}); v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) v.autoplay = false; else v.play().catch(() => {}); lastVideo = s.url; } }
    else media.style.background = '#000';
    const blur = Math.max(0, Math.min(24, +s.blur || 0));
    media.style.filter = blur ? `blur(${blur}px)` : ''; media.style.transform = blur ? `scale(${1 + blur / 120})` : '';
    dim.style.background = `linear-gradient(${hexA('#000000', (+s.dim || 0) / 100)}, ${hexA('#000000', (+s.dim || 0) / 100)}), ${hexA(s.overlay || '#000000', (+s.overlay_op || 0) / 100)}`;
    root.dataset.bg = s.type === 'preset' ? s.preset : s.type;
  }
  return {P, DEF, normalize, apply, isMobile};
})();
