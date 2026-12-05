/* Ported from the Lowride Life Radio control room front end (owner's code) for Jet Life Radio by tools/port-lowride.py.
   API calls go through stream/lr/bridge.js: real station API when stream/config.js has API_BASE, otherwise the labeled DEMO (lr/demo-core.js + lr/mock.js). */
/* Station control studio remote — phone-first owner console. Same-origin with the API (cookies never cross sites). */
(function () {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const Q = new URLSearchParams(location.search);
  const SITE_URL = Q.get('site') || localStorage.getItem('jlr.siteUrl') || new URL(((window.DW_STATION || {}).IDENTITY || {}).PUBLIC_SITE || '../', new URL('../', location.href)).href; /* Jet Life: this station's public site */
  if (Q.get('site')) localStorage.setItem('jlr.siteUrl', Q.get('site'));
  const S = {me: null, state: null, view: 'air', site: null, draft: null, defaults: null};
  const mmss = s => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const hm = ts => new Date(ts * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
  const fmtB = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(0) + ' MB';

  async function api(path, opt = {}) {
    const o = {method: opt.method || 'GET', credentials: 'same-origin', headers: {'X-ETB': '1', ...(opt.headers || {})}};
    if (opt.json !== undefined) { o.body = JSON.stringify(opt.json); o.headers['Content-Type'] = 'application/json'; }
    else if (opt.body !== undefined) o.body = opt.body;
    const r = await fetch(path, o);
    if (r.status === 401 && !path.startsWith('/api/auth')) { showLogin(); throw new Error('signed out'); }
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
    if (!r.ok) throw new Error((j && j.detail) || r.statusText);
    return j;
  }
  function toast(t, bad) { const e = $('#toast'); e.textContent = t; e.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(e._t); e._t = setTimeout(() => e.className = 'toast', 3200); }
  function confirmSheet(title, body, okLabel = 'CONFIRM', danger = false) {
    return new Promise(res => { const sh = $('#sheet'); sh.hidden = false;
      sh.innerHTML = `<div class="sheet-in"><b>${esc(title)}</b><p>${esc(body)}</p><div class="row"><button class="key ghost" data-x="0">CANCEL</button><button class="key ${danger ? 'red' : 'blue'}" data-x="1">${esc(okLabel)}</button></div></div>`;
      sh.onclick = e => { const b = e.target.closest('[data-x]'); if (!b && e.target !== sh) return; sh.hidden = true; res(b ? b.dataset.x === '1' : false); }; });
  }

  /* ---------------- VFD header ---------------- */
  let hv = null, lv = null, t0 = performance.now();
  function seg(v, txt, x, y, h, col, n) { v.seg(txt.padEnd(n).slice(0, n), x, y, h, col, {ghost: 0.08}); }
  function scroll(txt, n, t) { if (txt.length <= n) return txt; const s = txt + '     '; const o = Math.floor(t * 4) % s.length; return (s + s).slice(o, o + n); }
  const TZ = ((window.DW_STATION || {}).TIMEZONE) || 'America/Chicago';
  function clockText() { try { return new Date().toLocaleTimeString('en-GB', {timeZone: TZ, hour12: false}); } catch (e) { return new Date().toLocaleTimeString('en-GB', {hour12: false}); } }
  /* header LCDs (same strip as the stream control room) */
  function paintHeader() {
    const st = S.state, n = st.now.now || {}, mode = st.air.mode, live = !!st.now.live;
    $('#onairTxt').textContent = mode === 'off' ? 'OFF AIR' : live ? 'LIVE' : mode === 'safe' ? 'SAFE' : 'ON AIR';
    $('#onairSrc').textContent = mode === 'off' ? 'KILLED' : live ? 'LIVE DJ' : mode === 'safe' ? 'SAFETY LOOP' : 'AUTODJ';
    $('#onair').classList.toggle('off', mode === 'off');
    $('#npShow').textContent = live ? 'LIVE' : (st.show && st.show.name ? String(st.show.name).toUpperCase() : 'AUTODJ');
    $('#npT').textContent = n.title || (window.DW_NAME || 'JET LIFE RADIO'); $('#npA').textContent = [n.artist, n.album].filter(Boolean).join(' · ');
  }
  function drawHead() {
    requestAnimationFrame(drawHead); const t = (performance.now() - t0) / 1000;
    if (lv && !$('#login').hidden) { lv.begin('#020406'); seg(lv, scroll((window.DW_NAME || 'JET LIFE RADIO').toUpperCase() + ' STUDIO · SECURE ACCESS', 20, t), 14, 26, 44, '#53f0ff', 20); lv.label((window.DW_NAME || 'JET LIFE RADIO').toUpperCase(), 16, 100, 13, '#ffb84a', 'left', 0.9); lv.label('TLS · ARGON2 · 2FA', 584, 100, 13, '#6dff8a', 'right', 0.9); lv.end(0.8); }
    if ($('#app').hidden || !S.state) return;
    const st = S.state, n = st.now.now || {};
    const el = (n.elapsed || 0) + (Date.now() / 1000 - S.stateAt), d = n.duration || 0;
    const ck = $('#clock'); if (ck) { const c = clockText(); if (ck.textContent !== c) ck.textContent = c; }
    const pb = $('#npBar'); if (pb && d) pb.style.width = Math.min(100, el / d * 100) + '%';
    const sb = $('#stdeckBar'); if (sb) sb.style.width = d ? (Math.min(100, el / d * 100) + '%') : '0';
    const tm = $('#npTime'); if (tm) tm.textContent = d ? `${mmss(el)} / ${mmss(d)} · ${mmss(Math.max(0, d - el))} left` : '';
  }

  /* ---------------- login (password → TOTP or passkey) ---------------- */
  const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; if (!lv) lv = new VFD($('#loginVfd'), 600, 120); setTimeout(() => lv.resize(), 50); }
  async function passkeyLogin() {
    try {
      const {id, options} = await api('/api/auth/passkey/options', {method: 'POST', json: {}});
      options.challenge = unb64u(options.challenge); (options.allowCredentials || []).forEach(c => c.id = unb64u(c.id));
      const cred = await navigator.credentials.get({publicKey: options});
      const r = cred.response;
      await api('/api/auth/passkey/verify', {method: 'POST', json: {id, credential: {id: cred.id, rawId: b64u(cred.rawId), type: cred.type,
        response: {clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature), userHandle: r.userHandle ? b64u(r.userHandle) : null}}}});
      start();
    } catch (e) { $('#lMsg').textContent = 'Passkey sign-in failed: ' + e.message; }
  }
  $('#pkBtn').onclick = passkeyLogin; $('#pk2Btn').onclick = passkeyLogin;
  $('#pwForm').onsubmit = async e => { e.preventDefault(); $('#lMsg').textContent = '';
    try { const r = await api('/api/auth/login', {method: 'POST', json: {username: $('#lUser').value, password: $('#lPass').value}}); $('#lPass').value = '';
      if (r.next === '2fa') { $('#pwForm').hidden = true; $('#totpForm').hidden = !r.methods.includes('totp') && false; $('#lCode').hidden = !r.methods.includes('totp');
        $('#pk2Btn').hidden = !r.methods.includes('passkey'); $('#totpForm').hidden = false; (r.methods.includes('totp') ? $('#lCode') : $('#pk2Btn')).focus(); }
      else start();
    } catch (err) { $('#lMsg').textContent = err.message === 'sign-in failed' ? 'Wrong PIN (or locked after 5 misses — wait and retry).' : err.message; } };
  $('#totpForm').onsubmit = async e => { e.preventDefault();
    try { await api('/api/auth/totp', {method: 'POST', json: {code: $('#lCode').value}}); start(); } catch (err) { $('#lMsg').textContent = 'Code not accepted — try the next one.'; $('#lCode').value = ''; } };

  /* ---------------- app shell ---------------- */
  async function start() {
    try { S.me = await api('/api/auth/me'); } catch (e) { return showLogin(); }
    $('#login').hidden = true; $('#app').hidden = false; $('#menuUser').textContent = S.me.user.toUpperCase() + (S.me.role === 'dj' ? ' · DJ' : '');
    document.body.classList.toggle('is-dj', S.me.role !== 'owner');
    await refresh(); connectWs(); go(location.hash.slice(1) || 'air');
  }
  addEventListener('resize', () => { hv && hv.resize(); lv && lv.resize(); });
  function go(v) {
    if (!$(`[data-view="${v}"]`)) v = 'air';
    const same = S.view === v;
    const dirty = !!(S.draft && $('#save') && $('#save').classList.contains('dirty'));
    S.view = v; location.hash = v;
    $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v); markNav(); closeNav();
    const mn = $('#views'); if (mn && !same) mn.scrollTop = 0;
    /* Stay on the unsaved main-site draft when flipping editor tabs in the sidebar. */
    if (same && v === 'set2') return;
    if (v === 'set2' && dirty) return;
    ({lib: loadLib, pl: loadPl, vid: loadVid, fix: loadHealth, set2: loadSettings}[v] || (() => {}))();
  }
  /* sidebar (same drawer as the stream control room) */
  function closeNav() { document.body.classList.remove('nav-open'); const b = $('#menuBtn'); if (b) b.setAttribute('aria-expanded', 'false'); }
  function markNav() {
    const tab = ($('[data-st].on') || {dataset: {}}).dataset.st || 'look';
    $$('#sideNav a[data-go]').forEach(a => a.classList.toggle('on', a.dataset.go === S.view && (a.dataset.go !== 'set2' || a.dataset.stgo === tab)));
  }
  $('#menuBtn').onclick = () => { const o = !document.body.classList.contains('nav-open'); document.body.classList.toggle('nav-open', o); $('#menuBtn').setAttribute('aria-expanded', String(o)); };
  $('#navBackdrop').onclick = closeNav; $('#navClose').onclick = closeNav;
  $$('#sideNav a[data-go]').forEach(a => a.onclick = e => { e.preventDefault(); go(a.dataset.go); if (a.dataset.stgo) { const t = $(`[data-st="${a.dataset.stgo}"]`); if (t) t.click(); } markNav(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') closeNav(); });

  let _rBusy = false, _rAgain = false;
  async function refresh() {
    if (document.hidden || $('#app').hidden) return;
    if (_rBusy) { _rAgain = true; return; }
    _rBusy = true;
    try {
      S.state = await api('/api/remote/state'); S.stateAt = Date.now() / 1000; render();
    } finally {
      _rBusy = false;
      if (_rAgain) { _rAgain = false; setTimeout(() => refresh().catch(() => {}), 1000); }
    }
  }
  let rT = 0; const soon = () => { clearTimeout(rT); rT = setTimeout(() => refresh().catch(() => {}), 250); };
  function connectWs() {
    const ws = window.DW_LR.socket('/ws/admin'); let alive = false;
    ws.onopen = () => { alive = true; $('#sWs').className = 'pill ok'; };
    ws.onmessage = e => { const m = JSON.parse(e.data);
      if (m.type === 'listeners' && S.state) { S.state.listeners = {current: m.data.current, peak_today: m.data.peak_today, peak_all_time: m.data.peak_all_time}; renderLis(); }
      else if (m.type === 'studio' && S.state) { S.state.studio = m.data; renderStudio(); }
      else if (m.type === 'ops') { log(`${m.data.action}: ${m.data.result}`); }
      else if (m.type === 'videos' && S.view === 'vid') loadVid();
      else if (['nowplaying', 'queue', 'kill', 'live'].includes(m.type)) soon(); };
    ws.onclose = () => { $('#sWs').className = 'pill bad'; setTimeout(connectWs, alive ? 1000 : 4000); };
    setInterval(() => ws.readyState === 1 && ws.send('ping'), 25000);
  }
  setInterval(() => !$('#app').hidden && !document.hidden && refresh().catch(() => {}), 20000);

  let paintStudioDeck = () => {};
  function renderLis() { const l = S.state.listeners; $('#lisNow').textContent = l.current; $('#lisPeak').textContent = l.peak_today; $('#lisAll').textContent = l.peak_all_time; $('#lis').textContent = l.current; $('#peak').textContent = l.peak_today; $('#peakAll').textContent = l.peak_all_time; }
  function render() {
    const st = S.state, n = st.now.now || {};
    $('#npTitle').textContent = n.title || '—'; $('#npArtist').textContent = n.artist || ''; $('#npSrc').textContent = st.now.live ? 'LIVE' : (st.show ? 'SHOW · ' + st.show.name : 'AUTO DJ');
    $('#npArt').style.backgroundImage = n.art ? `url(${window.DW_LR.abs(n.art)})` : ''; renderLis();
    $('#sAir').className = 'pill ' + (st.air.mode === 'off' ? 'bad' : st.air.mode === 'safe' ? 'warn' : 'ok'); $('#sAir').textContent = 'AIR · ' + st.air.mode.toUpperCase();
    $('#sLive').className = 'pill ' + (st.air.live_connected ? 'ok' : ''); $('#restoreBtn').hidden = st.air.mode === 'normal';
    const ks = $('#killState'), kd = $('#killDesc');
    if (ks) { ks.textContent = st.air.mode === 'off' ? 'OFF AIR' : st.air.mode === 'safe' ? 'SAFE' : 'NORMAL'; ks.className = 'digits ' + (st.air.mode === 'off' ? 'glow-r' : st.air.mode === 'safe' ? 'glow-a' : 'glow-g'); }
    if (kd) kd.textContent = st.air.mode === 'off' ? 'Station is off air. Restore to return to AutoDJ.' : st.air.mode === 'safe' ? 'Live + mic cut, AutoDJ on air. Restore for normal.' : 'Tap to go SAFE (cut live + mic). Hold 2 seconds for OFF AIR.';
    renderStudio(); renderSet(); renderRot(); paintStudioDeck(); paintHeader();
  }
  function renderStudio() {
    const s = S.state.studio, box = $('#studioCard'); $('#sStudio').className = 'pill ' + (s.connected ? 'ok' : '');
    if (!s.connected) { box.innerHTML = '<p class="muted">The Mac studio app is not connected. When it is open and linked, its decks and GO LIVE show up here.</p>'; return; }
    const d = (s.status && s.status.decks) || {}, live = (s.status && s.status.live) || {};
    box.innerHTML = ['A', 'B'].map(k => { const x = d[k] || {}; return `<div class="deckrow"><b>DECK ${k}</b><span>${esc(x.title || '—')}</span><i class="${x.playing ? 'on' : ''}">${x.killed ? 'KILLED' : x.playing ? 'PLAYING' : 'STOPPED'}</i>
      <div class="row"><button class="key sm" data-cmd="deck.play" data-deck="${k}">▶ PLAY</button><button class="key sm" data-cmd="deck.stop" data-deck="${k}">■ STOP</button><button class="key sm red" data-cmd="deck.kill" data-deck="${k}">KILL (spin-down)</button></div></div>`; }).join('')
      + `<div class="deckrow"><b>GO LIVE</b><span>${live.on ? (window.DW_LR.demo ? 'SIM LIVE from the demo Mac: nothing is sent' : 'ON AIR from the Mac') : 'Off'}</span><i class="${live.on ? 'on' : ''}">${live.on ? (window.DW_LR.demo ? 'SIM LIVE' : 'LIVE') : 'READY'}</i>
      <div class="row"><button class="key sm blue" data-cmd="golive.start">GO LIVE</button><button class="key sm" data-cmd="golive.stop">END LIVE</button><button class="key sm" data-cmd="mic.${(s.status && s.status.mic) ? 'off' : 'on'}">MIC ${(s.status && s.status.mic) ? 'OFF' : 'ON'}</button></div></div>`;
  }
  $('#studioCard').onclick = async e => { const b = e.target.closest('[data-cmd]'); if (!b) return;
    if (/kill|golive/.test(b.dataset.cmd) && !await confirmSheet(b.textContent.trim(), 'Send this to the Mac studio app now?', 'SEND', b.dataset.cmd.includes('kill'))) return;
    try { const r = await api('/api/studio/cmd', {method: 'POST', json: {cmd: b.dataset.cmd, deck: b.dataset.deck}}); toast(r.ok ? (window.DW_LR.demo ? 'Done (simulated Mac, demo)' : 'Done on the Mac') : 'Mac said: ' + r.detail, !r.ok); } catch (err) { toast(err.message, true); } };

  /* KILL: tap = safe, hold 2 s = off air (server-side, logged). Same switch in the header and on On Air. */
  const toastKill = () => toast('Hold the KILL switch for 2 seconds to go OFF AIR; a quick tap goes SAFE.');
  function bindKill(k) {
    if (!k) return;
    let tm = 0, held = false;
    const down = e => { e.preventDefault(); held = false; k.classList.add('arm'); tm = setTimeout(async () => { held = true; k.classList.remove('arm'); k.classList.add('fired');
      try { await api('/api/kill', {method: 'POST', json: {stage: 'off', reason: 'remote hold'}}); toast('OFF AIR'); } catch (err) { toast(err.message, true); } soon(); }, 2000); };
    const up = async () => { clearTimeout(tm); k.classList.remove('arm'); if (held) { setTimeout(() => k.classList.remove('fired'), 800); return; }
      try { await api('/api/kill', {method: 'POST', json: {stage: 'safe', reason: 'remote tap'}}); toast('SAFE: live + mic cut, AutoDJ on air'); } catch (err) { toast(err.message, true); } soon(); };
    k.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toastKill(); } });
    k.addEventListener('pointerdown', down); k.addEventListener('pointerup', up); k.addEventListener('pointerleave', () => { clearTimeout(tm); k.classList.remove('arm'); });
  }
  bindKill($('#killBtn')); bindKill($('#killBig'));
  $('#restoreBtn').onclick = async () => { if (!await confirmSheet('RESTORE', 'Return to normal operation?', 'RESTORE')) return; await api('/api/kill', {method: 'POST', json: {stage: 'restore', reason: 'remote'}}); soon(); };

  $$('[data-do]').forEach(b => b.onclick = async () => { const a = b.dataset.do;
    try { if (a === 'skip') await api('/api/skip', {method: 'POST', json: {}});
      else { const r = await api('/api/remote/jingle', {method: 'POST', json: {type: a === 'id' ? 'id' : 'jingle', now: a === 'jinglenow'}}); toast(`${r.track.title} ${a === 'jinglenow' ? 'now' : 'next'}`); }
      soon(); } catch (err) { toast(err.message, true); } });

  /* ---------------- set list ---------------- */
  function li(r, extra = '') { return `<li data-id="${r.id ?? ''}" data-tid="${r.track_id ?? r.id ?? ''}"><span class="grip" aria-hidden="true">⋮⋮</span><div class="t"><b>${esc(r.title)}</b><span>${esc(r.artist || '')}${r.type && r.type !== 'music' ? ' · ' + r.type.toUpperCase() : ''}</span></div>${extra}</li>`; }
  function renderSet() {
    const st = S.state;
    $('#queue').innerHTML = st.queue.length ? st.queue.map(r => li(r, `<small class="eta">${hm(r.eta)}</small><button class="ic" data-q="now" title="Play now">▶</button><button class="ic" data-q="del" title="Remove">✕</button>`)).join('')
      : '<li class="empty">Queue empty — AutoDJ is choosing (see “Up next”). Add songs above.</li>';
    $('#upcoming').innerHTML = st.upcoming.map(r => li(r, `<small class="eta">~${hm(r.eta)}</small><button class="ic" data-u="${r.track_id}" title="Lock into queue">＋</button>`)).join('');
    $('#history').innerHTML = st.history.map(r => `<li><div class="t"><b>${esc(r.title)}</b><span>${esc(r.artist || '')}</span></div><small class="eta">${hm(r.ts)} · ${r.listeners ?? 0} 👂</small></li>`).join('');
  }
  $$('[data-sub]').forEach(b => b.onclick = () => { $$('[data-sub]').forEach(x => x.classList.toggle('on', x === b)); $$('[data-sub-view]').forEach(v => v.hidden = v.dataset.subView !== b.dataset.sub); });
  $('#queue').onclick = async e => { const b = e.target.closest('[data-q]'); if (!b) return; const id = +b.closest('li').dataset.id;
    try { if (b.dataset.q === 'del') await api('/api/queue/' + id, {method: 'DELETE'}); else if (await confirmSheet('PLAY NOW', 'Cut the current song and play this now?', 'PLAY NOW')) await api('/api/remote/playnow', {method: 'POST', json: {qid: id}}); soon(); } catch (err) { toast(err.message, true); } };
  $('#upcoming').onclick = async e => { const b = e.target.closest('[data-u]'); if (b) { await api('/api/queue', {method: 'POST', json: {track_id: +b.dataset.u}}); toast('Locked into the queue'); soon(); } };
  let aT = 0; $('#addQ').oninput = () => { clearTimeout(aT); aT = setTimeout(async () => { const q = $('#addQ').value.trim(); if (!q) return $('#addList').innerHTML = '';
    const r = await api('/api/library?limit=12&q=' + encodeURIComponent(q)); $('#addList').innerHTML = r.map(t => `<li><div class="t"><b>${esc(t.title)}</b><span>${esc(t.artist)} · ${t.type}</span></div><button class="ic" data-a="next" data-t="${t.id}">NEXT</button><button class="ic" data-a="end" data-t="${t.id}">＋</button><button class="ic" data-a="now" data-t="${t.id}">▶</button></li>`).join(''); }, 220); };
  $('#addList').onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; const t = +b.dataset.t;
    if (b.dataset.a === 'now') { if (!await confirmSheet('PLAY NOW', 'Cut the current song and play this now?', 'PLAY NOW')) return; await api('/api/remote/playnow', {method: 'POST', json: {track_id: t}}); }
    else await api('/api/queue', {method: 'POST', json: {track_id: t, position: b.dataset.a === 'next' ? 0 : null}});
    toast('Added'); $('#addQ').value = ''; $('#addList').innerHTML = ''; soon(); };

  /* drag to reorder (touch + mouse, grip handle) */
  function dragList(ol, onDrop) {
    ol.addEventListener('pointerdown', e => { const g = e.target.closest('.grip'); if (!g) return; const item = g.closest('li'); e.preventDefault();
      item.classList.add('dragging'); g.setPointerCapture(e.pointerId); const y0 = e.clientY;
      const move = ev => { item.style.transform = `translateY(${ev.clientY - y0}px)`; const others = [...ol.children].filter(x => x !== item);
        const tgt = others.find(x => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
        others.forEach(x => x.classList.toggle('drop-before', x === tgt)); item._tgt = tgt || null; };
      const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); item.style.transform = ''; item.classList.remove('dragging');
        [...ol.children].forEach(x => x.classList.remove('drop-before')); ol.insertBefore(item, item._tgt); onDrop([...ol.children].map(x => +x.dataset.id).filter(Boolean)); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); });
  }
  dragList($('#queue'), async order => { await api('/api/queue/order', {method: 'PUT', json: {order}}); soon(); });

  /* ---------------- rotation ---------------- */
  async function renderRot() {
    const r = S.state.rotation; const [pls, pbs] = await Promise.all([api('/api/playlists'), api('/api/playblocks')]); S.pls = pls; S.pbs = pbs;
    $('#rotSel').innerHTML = pbs.map(b => `<option value="pb:${b.id}">Playblock · ${esc(b.name)}</option>`).join('') + pls.map(p => `<option value="pl:${p.id}">Playlist · ${esc(p.name)} (${p.n})</option>`).join('');
    $('#rotInfo').textContent = r && (r.playblock_id || r.playlist_id) ? `Override on: ${r.playblock_id ? 'playblock ' + (pbs.find(b => b.id === r.playblock_id) || {}).name : 'playlist ' + (pls.find(p => p.id === r.playlist_id) || {}).name}${r.until ? ' until ' + hm(r.until) : ''}`
      : `Following the schedule${S.state.show ? ' — ' + S.state.show.name : ''}.`;
  }
  $('#rotGo').onclick = async () => { const [k, id] = $('#rotSel').value.split(':'); await api('/api/rotation', {method: 'PUT', json: k === 'pb' ? {playblock_id: +id} : {playlist_id: +id}}); toast('Rotation switched'); soon(); };
  $('#rotClear').onclick = async () => { await api('/api/rotation', {method: 'PUT', json: {}}); toast('Back to the schedule'); soon(); };

  /* ---------------- library + resumable uploads ---------------- */
  async function loadLib() {
    const [rows, tree] = await Promise.all([api(`/api/library?limit=100&q=${encodeURIComponent($('#libQ').value)}${$('#libType').value ? '&type=' + $('#libType').value : ''}`), api('/api/library/tree')]);
    const s = tree.storage; $('#storage').innerHTML = meter('Music storage', s.used_bytes, s.quota_bytes, s.disk_free_bytes, `${tree.total} files`);
    $('#lib').innerHTML = rows.map(t => `<li data-tid="${t.id}"><div class="art sm" style="${t.has_art ? `background-image:url(${window.DW_LR.art(t.id)})` : ''}"></div><div class="t"><b>${esc(t.title)}</b><span>${esc(t.artist)} · ${mmss(t.duration)}${t.bpm ? ' · ' + Math.round(t.bpm) + ' BPM' : ''}${t.lufs ? ' · ' + t.lufs.toFixed(1) + ' LUFS' : ''}${t.category ? ' · ' + esc(t.category) : ''}</span></div>
      <span class="badge ${t.rights || 'royalty'}">${(t.rights || 'royalty').replace('_', '-')}</span><button class="ic" data-l="q" title="Add to queue">＋</button><button class="ic" data-l="edit" title="Edit tags">✎</button></li>`).join('') || '<li class="empty">No tracks yet — drop files above.</li>';
  }
  function meter(label, used, quota, free, extra = '') { const p = Math.min(100, used / quota * 100);
    return `<div class="meter-h"><b>${label}</b><span>${fmtB(used)} of ${fmtB(quota)} free-tier budget · ${fmtB(free)} disk free ${extra ? '· ' + extra : ''}</span></div><div class="meter"><i style="width:${p.toFixed(1)}%" class="${p > 85 ? 'hot' : ''}"></i></div>`; }
  let lT = 0; $('#libQ').oninput = () => { clearTimeout(lT); lT = setTimeout(loadLib, 250); }; $('#libType').onchange = loadLib;
  $('#lib').onclick = async e => { const b = e.target.closest('[data-l]'); if (!b) return; const id = +b.closest('li').dataset.tid;
    if (b.dataset.l === 'q') { await api('/api/queue', {method: 'POST', json: {track_id: id}}); toast('Added to the queue'); soon(); return; }
    const [t] = (await api('/api/library?limit=1000')).filter(x => x.id === id); editTrack(t); };
  function editTrack(t) {
    const sh = $('#sheet'); sh.hidden = false; const f = ['title', 'artist', 'album', 'category', 'genre', 'year', 'bpm', 'isrc', 'label', 'composer'];
    sh.innerHTML = `<form class="sheet-in edit"><b>Edit tags</b>${f.map(k => `<label>${k}<input name="${k}" value="${esc(t[k] ?? '')}"></label>`).join('')}
      <label>type<select name="type">${['music', 'jingle', 'id', 'promo', 'sfx', 'commercial', 'news', 'interview'].map(x => `<option ${x === t.type ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label>rights<select name="rights">${['royalty', 'royalty_free', 'owned'].map(x => `<option ${x === t.rights ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label>playlist<select name="pl"><option value="">—</option>${(S.pls || []).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <div class="row"><button type="button" class="key ghost" data-x="c">CANCEL</button><button type="button" class="key red" data-x="d">DELETE</button><button class="key blue">SAVE</button></div></form>`;
    const form = sh.querySelector('form');
    form.onsubmit = async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(form)); const pl = fd.pl; delete fd.pl;
      if (fd.bpm === '') delete fd.bpm; else fd.bpm = +fd.bpm; await api('/api/library/' + t.id, {method: 'PATCH', json: fd});
      if (pl) await api(`/api/playlists/${pl}/tracks/${t.id}`, {method: 'POST', json: {}}); sh.hidden = true; toast('Saved'); loadLib(); };
    form.onclick = async e => { const x = e.target.closest('[data-x]'); if (!x) return; if (x.dataset.x === 'c') sh.hidden = true;
      if (x.dataset.x === 'd') { sh.hidden = true; if (await confirmSheet('DELETE TRACK', `Delete “${t.title}” and its file permanently?`, 'DELETE', true)) { await api('/api/library/' + t.id, {method: 'DELETE'}); loadLib(); } } };
  }
  /* upload-resilience (2026-12-01, mirrored from the dashboard app.js?v=up2): 502/503/504 and dropped connections are transient. */
  const UP_TRANSIENT = new Set([502, 503, 504]);
  const upSleep = ms => new Promise(r => setTimeout(r, ms));
  async function upApi(path, opt = {}, tries = 40, onWait) {
    for (let i = 0; ; i++) {
      let r = null;
      try {
        const o = {method: opt.method || 'GET', credentials: 'same-origin', headers: {'X-ETB': '1', ...(opt.headers || {})}};
        if (opt.json !== undefined) { o.body = JSON.stringify(opt.json); o.headers['Content-Type'] = 'application/json'; }
        else if (opt.body !== undefined) o.body = opt.body;
        r = await fetch(path, o);
      } catch (e) { r = null; }
      if (r && r.ok) return r.headers.get('content-type')?.includes('json') ? r.json() : r.text();
      if (r && r.status === 401) { showLogin(); throw new Error('signed out'); }
      if (r && !UP_TRANSIENT.has(r.status)) {
        const t = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
        const err = new Error((t && t.detail) || t || ('HTTP ' + r.status)); err.status = r.status; throw err;
      }
      if (i >= tries) { const err = new Error('server not answering'); err.transient = true; throw err; }
      if (onWait) onWait(i + 1);
      await upSleep(Math.min(30000, 1000 * 2 ** Math.min(i, 5)) * (0.75 + Math.random() * 0.5));
    }
  }
  // resumable uploads: 4 MB chunks, fsync'd server side; on a drop we ask the server for its offset and continue
  const CHUNK = 4 * 1048576;
  async function uploadFile(file, kind) {
    const key = `dw.up:${file.name}:${file.size}:${file.lastModified}`, list = kind === 'video' ? $('#vuploads') : $('#uploads');
    const row = document.createElement('li'); row.innerHTML = `<div class="t"><b>${esc(file.name)}</b><span class="st">starting…</span></div><div class="meter"><i></i></div>`; list.prepend(row);
    const bar = row.querySelector('i'), stl = row.querySelector('.st');
    if (kind === 'video') {   // clips go through a single request (transcoded server-side)
      const fd = new FormData(); fd.append('file', file);
      await new Promise(res => { const x = new XMLHttpRequest(); x.open('POST', '/api/videos?title=' + encodeURIComponent(file.name.replace(/\.[^.]+$/, ''))); x.setRequestHeader('X-ETB', '1');
        x.upload.onprogress = e => { bar.style.width = (e.loaded / e.total * 100) + '%'; stl.textContent = `${fmtB(e.loaded)} / ${fmtB(e.total)}`; };
        x.onload = () => { stl.textContent = x.status < 300 ? 'uploaded · converting to H.264…' : 'failed: ' + x.responseText; res(); }; x.onerror = () => { stl.textContent = 'network error'; res(); }; x.send(fd); });
      loadVid(); return;
    }
    let m; const saved = localStorage.getItem(key);
    const wait = n => { stl.textContent = `Server busy — retrying (${n})…`; };
    try { m = saved ? await upApi('/api/uploads/' + saved, {}, 8, wait) : null; } catch (e) { if (String(e.message) === 'signed out') throw e; m = null; }
    if (!m || (m.status !== 'receiving' && m.status !== 'processing' && m.status !== 'queued')) m = await upApi('/api/uploads', {method: 'POST', json: {name: file.name, size: file.size, type: $('#upType').value, category: $('#upCat').value || null}}, 40, wait);
    localStorage.setItem(key, m.id); let tries = 0;
    while (m.status === 'receiving' && m.offset < m.size) {
      try { const end = Math.min(m.size, m.offset + CHUNK);
        m = await upApi('/api/uploads/' + m.id, {method: 'PATCH', headers: {'Upload-Offset': String(m.offset), 'Content-Type': 'application/offset+octet-stream'}, body: file.slice(m.offset, end)}, 1);
        tries = 0; bar.style.width = (m.offset / m.size * 100) + '%'; stl.textContent = `${fmtB(m.offset)} / ${fmtB(m.size)}`;
      } catch (e) { if (String(e.message) === 'signed out') throw e; tries++; stl.textContent = `Server busy or connection dropped — resuming (${tries})…`; await upSleep(Math.min(30000, 1000 * 2 ** Math.min(tries, 5)) * (0.75 + Math.random() * 0.5));
        try { m = await upApi('/api/uploads/' + m.id, {}, 3); } catch (_) { if (String(_.message) === 'signed out') throw _; } if (tries > 40) { stl.textContent = 'paused — reopen this page to resume'; return; } }
    }
    stl.textContent = 'checking audio (decode, loudness, BPM, duplicates)…';
    const t0 = Date.now(); let notFound = 0;
    while (m.status === 'processing' || m.status === 'queued' || m.status === 'receiving') {
      if (Date.now() - t0 > 3 * 3600 * 1000) { row.classList.add('ok'); stl.textContent = '⏳ queued on server — it will appear in the Library by itself'; return; }
      await upSleep(Date.now() - t0 > 5 * 60 * 1000 ? 10000 : 800);
      try { m = await upApi('/api/uploads/' + m.id, {}, 6); notFound = 0; }
      catch (e) { if (String(e.message) === 'signed out') throw e; if (e.status === 404 && ++notFound >= 5) throw new Error('upload not found on server'); }
    }
    localStorage.removeItem(key);
    if (m.status === 'rejected' && /^duplicate/i.test(m.reason || '')) { row.classList.add('ok'); stl.textContent = '✓ already in the library — ' + (m.reason || '').slice(0, 90); loadLib(); }
    else if (m.status === 'done') { row.classList.add('ok'); stl.textContent = `✓ in the library · ${m.track.lufs != null ? m.track.lufs.toFixed(1) + ' LUFS' : ''}${m.track.bpm ? ' · ' + Math.round(m.track.bpm) + ' BPM' : ''}${m.track.has_art ? ' · artwork' : ''}`; loadLib(); }
    else { row.classList.add('bad'); stl.textContent = '✕ rejected: ' + (m.reason || m.status); }
  }
  async function uploadAll(files, kind) { for (const f of files) await uploadFile(f, kind).catch(e => toast(e.message, true)); }
  function dropZone(zone, input, pick, kind) { pick.onclick = () => input.click(); input.onchange = () => uploadAll([...input.files], kind);
    zone.ondragover = e => { e.preventDefault(); zone.classList.add('over'); }; zone.ondragleave = () => zone.classList.remove('over');
    zone.ondrop = e => { e.preventDefault(); zone.classList.remove('over'); uploadAll([...e.dataTransfer.files], kind); }; }
  dropZone($('#drop'), $('#files'), $('#pickFiles'), 'audio'); dropZone($('#vdrop'), $('#vfiles'), $('#vpick'), 'video');

  /* ---------------- playlists ---------------- */
  async function loadPl() {
    const [pls, pbs] = await Promise.all([api('/api/playlists'), api('/api/playblocks')]); S.pls = pls;
    $('#pls').innerHTML = pls.map(p => `<li data-pl="${p.id}"><div class="t"><b>${esc(p.name)}</b><span>${p.n} tracks · ${mmss(p.secs)}</span></div><button class="ic" data-p="open">OPEN</button><button class="ic" data-p="air">ON AIR</button></li>`).join('') || '<li class="empty">No playlists yet.</li>';
    $('#pbs').innerHTML = pbs.map(b => `<li data-pb="${b.id}"><div class="t"><b>${esc(b.name)}</b><span>${b.slots.map(s => s.type).join(' → ')}</span></div><button class="ic" data-b="air">ON AIR</button></li>`).join('');
  }
  $('#plAdd').onclick = async () => { const n = $('#plNew').value.trim(); if (!n) return; await api('/api/playlists', {method: 'POST', json: {name: n}}); $('#plNew').value = ''; loadPl(); };
  $('#pls').onclick = async e => { const b = e.target.closest('[data-p]'); if (!b) return; const id = +b.closest('li').dataset.pl;
    if (b.dataset.p === 'air') { await api('/api/rotation', {method: 'PUT', json: {playlist_id: id}}); toast('Playlist on air'); soon(); return; }
    const p = await api('/api/playlists/' + id); $('#plOpen').hidden = false; $('#plName').textContent = p.name; $('#plTracks').dataset.pl = id;
    $('#plTracks').innerHTML = p.tracks.map(t => li({...t, id: t.id}, `<button class="ic" data-r="${t.id}">✕</button>`)).join('') || '<li class="empty">Empty — add tracks from the library (✎ → playlist).</li>'; };
  $('#pbs').onclick = async e => { const b = e.target.closest('[data-b]'); if (b) { await api('/api/rotation', {method: 'PUT', json: {playblock_id: +b.closest('li').dataset.pb}}); toast('Playblock on air'); soon(); } };
  $('#plTracks').onclick = async e => { const b = e.target.closest('[data-r]'); if (!b) return; await api(`/api/playlists/${$('#plTracks').dataset.pl}/tracks/${b.dataset.r}`, {method: 'DELETE'}); b.closest('li').remove(); };
  dragList($('#plTracks'), order => api(`/api/playlists/${$('#plTracks').dataset.pl}/order`, {method: 'PUT', json: {order}}));

  /* ---------------- video clips ---------------- */
  async function loadVid() {
    const r = await api('/api/videos'); const u = r.usage; $('#vstorage').innerHTML = meter('Video storage', u.used_bytes, u.quota_bytes, u.disk_free_bytes, `${r.videos.length} clips`);
    $('#vids').innerHTML = r.videos.map(v => `<li data-id="${v.id}"><span class="grip">⋮⋮</span><div class="art sm vid" style="${v.poster ? `background-image:url(${window.DW_LR.remote('/media/videos/' + v.poster)})` : ''}"></div>
      <div class="t"><b>${esc(v.title)}</b><span>${v.status === 'ready' ? mmss(v.duration) + ' · ' + v.width + '×' + v.height + ' · ' + fmtB(v.size) : v.status === 'failed' ? 'failed: ' + esc(v.error || '') : 'converting…'}</span></div>
      <label class="sw"><input type="checkbox" data-v="en" ${v.enabled ? 'checked' : ''}><i></i></label><button class="ic" data-v="del">✕</button></li>`).join('') || '<li class="empty">No clips yet.</li>';
    if (r.videos.some(v => v.status === 'processing')) setTimeout(() => S.view === 'vid' && loadVid(), 3000);
  }
  $('#vids').onchange = async e => { const c = e.target.closest('[data-v=en]'); if (c) await api('/api/videos/' + c.closest('li').dataset.id, {method: 'PATCH', json: {enabled: c.checked}}); };
  $('#vids').onclick = async e => { const b = e.target.closest('[data-v=del]'); if (b && await confirmSheet('DELETE CLIP', 'Delete this clip and its files?', 'DELETE', true)) { await api('/api/videos/' + b.closest('li').dataset.id, {method: 'DELETE'}); loadVid(); } };
  dragList($('#vids'), order => api('/api/videos/order', {method: 'PUT', json: {order}}));

  /* ---------------- stream fix ---------------- */
  let hT = 0;
  async function loadHealth() {
    clearTimeout(hT); if (S.view !== 'fix') return;
    try { const h = await api('/api/ops/health'); const m = h.system.mem || {}, l = h.liquidsoap || {}, k = h.encoder_kbps || {};
      const cell = (lab, val, cls = '') => `<div class="hc ${cls}"><small>${lab}</small><b>${val}</b></div>`;
      const lg = h.log || {}, ice = h.live_ice || {}, mix = h.mix || {};
      const c60 = lg.catchup_last60 != null ? lg.catchup_last60 : lg.catchup;
      const cSec = lg.catchup_latest_seconds;
      const catchupVal = c60 == null ? '—' : (cSec != null ? `${c60} · ${cSec}s` : String(c60));
      const liveIce = (ice.status || '—');
      const swap = m.swap_used_mb != null ? m.swap_used_mb + ' MB' : '—';
      const mixVal = mix.label || 'no';
      $('#health').innerHTML = cell('BUFFER', `${h.buffer.level.toUpperCase()} · ${h.buffer.burst_seconds}s`) + cell('ENCODER MP3', k.stream != null ? k.stream + ' kbps' : '—', k.stream > 100 ? 'ok' : 'bad')
        + cell('ENCODER AAC', k['stream.aac'] != null ? k['stream.aac'] + ' kbps' : '—', k['stream.aac'] > 70 ? 'ok' : 'bad') + cell('CATCHUP 60s', catchupVal)
        + cell('ICECAST ERRORS', lg.icecast_errors, lg.icecast_errors ? 'warn' : 'ok') + cell('CPU LOAD', `${h.system.load[0].toFixed(2)} / ${h.system.cpus}`)
        + cell('RAM', m.total_mb ? `${m.used_mb} / ${m.total_mb} MB` : '—') + cell('SWAP', swap) + cell('LIVE ICE', String(liveIce).toUpperCase())
        + cell('MIXED', mixVal) + cell('LISTENERS', h.listeners) + cell('AIR UPTIME', l.uptime ? `${Math.floor(l.uptime / 3600)}h ${Math.floor(l.uptime % 3600 / 60)}m` : '—', l.uptime ? 'ok' : 'bad')
        + cell('SAFETY LOOP', l.forced_safety ? 'FORCED ON' : 'standby', l.forced_safety ? 'warn' : '');
    } catch (e) { $('#health').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
    hT = setTimeout(loadHealth, 3000);
  }
  const log = t => { const p = $('#fixLog'); p.textContent = `${new Date().toLocaleTimeString()}  ${t}\n` + p.textContent; };
  const OPN = {rebuffer: 'Rebuffer', reconnect: 'Reconnect source', restart_autodj: 'Restart AutoDJ', restart_icecast: 'Restart Icecast', skip: 'Skip track', safety_on: 'Safety loop ON', safety_off: 'Safety loop OFF'};
  $$('[data-op]').forEach(b => b.onclick = async () => { const op = b.dataset.op, lvl = b.dataset.level;
    const warn = op === 'restart_icecast' ? 'Every listener disconnects for a few seconds; their players reconnect automatically.' : op === 'restart_autodj' ? 'The safety loop covers the restart (no dead air).' : 'Logged in the station history.';
    if (!await confirmSheet(OPN[op] + (lvl ? ' · ' + lvl.toUpperCase() : ''), warn, 'DO IT', op === 'restart_icecast')) return;
    b.disabled = true; try { const r = await api('/api/ops/' + op, {method: 'POST', json: {confirm: true, level: lvl}}); log(`${OPN[op]} ✓ ${r.result}`); toast(OPN[op] + ' done'); } catch (e) { log(`${OPN[op]} ✕ ${e.message}`); toast(e.message, true); } b.disabled = false; loadHealth(); });
  $('#autofix').onclick = async () => { if (!await confirmSheet('AUTO FIX', 'First it looks at lag, the empty DJ-live check, memory, and whether two things are mixed. It will stop a failing /live poll if that is causing lag. It will not reconnect or restart the player unless the stream is actually dead.', 'RUN')) return;
    $('#autofix').disabled = true; log('AUTO FIX started…');
    try {
      const r = await api('/api/ops/autofix', {method: 'POST', json: {confirm: true}});
      const summary = r.summary || r.message || '';
      if (summary) log(summary);
      (r.steps || []).forEach(s => log(`  ${s.step}: ${s.ok ? '✓' : '✕'} ${s.result || ''}${s.kbps_after != null ? ' · ' + s.kbps_after + ' kbps' : ''}`));
      const behind = r.diagnosis && ((r.diagnosis.catchup_behind) || (r.diagnosis.catchup_latest_seconds > 0.5));
      const fixed = !!r.fixed && !behind;
      if (fixed) { log('AUTO FIX done. Lag is clear and the song is still on.'); toast('Autofix done'); }
      else { log('AUTO FIX: ' + (summary || 'The station is not fully clear yet. Autofix will not restart Icecast or skip the song.')); toast('Not fully clear yet', true); }
    } catch (e) { log('AUTO FIX failed: ' + e.message); }
    $('#autofix').disabled = false; loadHealth(); };

  /* ---------------- settings: colours, homepage, security (draft → live preview → save, undo) ---------------- */
  const getK = (o, k) => k.split('.').reduce((a, p) => a == null ? a : a[p], o);
  const setK = (o, k, v) => { const ps = k.split('.'), last = ps.pop(); ps.reduce((a, p) => a[p] = a[p] || {}, o)[last] = v; };
  const SCHEMES = {'candy-purple': ['#b14dff', '#ff4fa0', '#0a0612', {nightrider: '#6dff8a', multicd: '#eaf6ff', stack: '#ffb84a', touch: '#2f8bff'}],
    'chrome-blue': ['#2f8bff', '#53f0ff', '#05080f', {nightrider: '#53f0ff', multicd: '#9fe6ff', stack: '#43d8ff', touch: '#2f8bff'}],
    'lowrider-red': ['#ff3b4f', '#ffb84a', '#0e0507', {nightrider: '#ff5a5a', multicd: '#ffd0d0', stack: '#ff7a3a', touch: '#ff3b4f'}],
    'gold': ['#d9b45a', '#fff1b8', '#0b0906', {nightrider: '#ffcf5a', multicd: '#fff1c4', stack: '#ffb347', touch: '#d9b45a'}]};
  const DECKN = {nightrider: 'Night Rider', multicd: 'Multi-CD', stack: 'Stack', touch: 'Touch'};
  const TARGETS = ['live', 'schedule', 'requests', 'recent', 'map', 'socials', 'djs', 'video'];
  const FONT_DEF = {body:{family:'Rajdhani',size:16,weight:600},headings:{family:'Orbitron',size:18,weight:800},nav:{family:'Rajdhani',size:13,weight:600},buttons:{family:'Orbitron',size:14,weight:800},nowplaying:{family:'Rajdhani',size:19,weight:600},schedule:{family:'Rajdhani',size:16,weight:600},recent:{family:'Rajdhani',size:16,weight:600},map:{family:'Rajdhani',size:16,weight:600},socials:{family:'Rajdhani',size:16,weight:600},footer:{family:'Rajdhani',size:13,weight:600}};
  const LABEL_DEF = {skip:'Skip to content',nav_schedule:'Schedule',nav_recent:'Recent',nav_map:'Map',nav_follow:'Follow',onair:'ON AIR',listening:'LISTENING',reconnect:'RECONNECT',mute:'MUTE',disp:'DISP',heading_schedule:'Schedule',heading_recent:'Recently played',heading_map:'Listening worldwide',heading_follow:'Follow',atlas_kicker:'Jet Life Radio · Live Listener Globe',atlas_title:'The Lowride World',atlas_sub:'Every dot is somebody riding with us right now',map_now:'listening now',map_key:'Listeners per city',globe_hint:'Drag to spin',footer:'© Jet Life Radio · Player by JET LIFE RADIO',back_to_top:'Back to top'};
  const BORDER_DEF = {width:1,radius_card:14,radius_button:12,radius_pill:24};
  const CHROME_DEF = {ink:'#eef1f7',mute:'#9aa3b5',link:'#8fc3ff',foot:'#6f7789',line:'#ffffff',line_op:8};
  const TICKER_DEF = (window.ETB_TICKER && ETB_TICKER.DEF) ? JSON.parse(JSON.stringify(ETB_TICKER.DEF)) : {enabled:true,items:['JET LIFE RADIO','{nowplaying}'],speed:64,direction:'left',font:'LED Dot Matrix',weight:'700',color:'#f0c987',background:'#0a0a0a',bg_op:88,height:32,separator:'•',placement:'top'};
  const TICK_STORE = 'jlr.ticker';
  function ensureTicker(d){
    const src = (d && d.ticker) || {};
    d.ticker = (window.ETB_TICKER && ETB_TICKER.merge) ? ETB_TICKER.merge(src) : Object.assign(JSON.parse(JSON.stringify(TICKER_DEF)), src);
    return d;
  }
  function readTickLocal(){
    try { const v = JSON.parse(localStorage.getItem(TICK_STORE) || 'null'); return v && typeof v === 'object' ? v : null; } catch (_) { return null; }
  }
  function writeTickLocal(cfg){
    try { localStorage.setItem(TICK_STORE, JSON.stringify(cfg)); } catch (_) {}
  }
  function renderTickItems(){
    const box = $('#tickItems'); if (!box || !S.draft) return;
    const items = (S.draft.ticker && S.draft.ticker.items) || [];
    box.innerHTML = items.map((s, i) => `<div class="pre"><input data-ti="${i}" maxlength="160" value="${esc(s)}" placeholder="JET LIFE RADIO or {nowplaying}"><button type="button" class="ic" data-tdel="${i}" aria-label="Remove line">✕</button></div>`).join('');
  }
  function renderTickPreview(){
    if (!S.draft || !window.ETB_TICKER || !ETB_TICKER.mount) return;
    const box = $('#tickPvBox'); if (box) box.dataset.place = (S.draft.ticker && S.draft.ticker.placement) || 'top';
    ETB_TICKER.mount($('#tickPv'), S.draft.ticker);
  }
  function deep(o){return JSON.parse(JSON.stringify(o))}
  function ensureEditor(d, defs){
    const fsrc = (defs && defs.fonts) || FONT_DEF, lsrc = (defs && defs.labels) || LABEL_DEF, bsrc = (defs && defs.borders) || BORDER_DEF;
    d.fonts = d.fonts || {}; Object.keys(FONT_DEF).forEach(k => { d.fonts[k] = Object.assign({}, FONT_DEF[k], (fsrc[k]||{}), (d.fonts[k]||{})); });
    d.labels = Object.assign({}, LABEL_DEF, lsrc, d.labels||{});
    d.borders = Object.assign({}, BORDER_DEF, bsrc, d.borders||{});
    d.theme = d.theme || {}; Object.keys(CHROME_DEF).forEach(k => { if (d.theme[k] == null || d.theme[k] === '') d.theme[k] = (defs && defs.theme && defs.theme[k] != null) ? defs.theme[k] : CHROME_DEF[k]; });
    if (!(d.ticker && typeof d.ticker === 'object')) {
      const loc = readTickLocal();
      d.ticker = loc || ((defs && defs.ticker) ? defs.ticker : TICKER_DEF);
    }
    ensureTicker(d);
    return d;
  }
  function seedTickerDraft() {
    const presets = [{label:'LIVE',target:'live'},{label:'SCHED',target:'schedule'},{label:'REQ',target:'requests'},{label:'RECENT',target:'recent'},{label:'MAP',target:'map'},{label:'SOCIAL',target:'socials'}];
    S.draft = ensureEditor({presets, socials: [], decks: {enabled: [], default: 'deh990'}, theme: {}, ticker: readTickLocal() || TICKER_DEF}, null);
  }
  async function loadSettings() {
    try {

    const r = await api('/api/site'); S.site = r.config; S.defaults = r.defaults; S.draft = ensureEditor(JSON.parse(JSON.stringify(r.config)), r.defaults); if (!(r.config && r.config.ticker)) { const loc = readTickLocal(); if (loc) S.draft.ticker = (window.ETB_TICKER && ETB_TICKER.merge) ? ETB_TICKER.merge(loc) : Object.assign(JSON.parse(JSON.stringify(TICKER_DEF)), loc); }
    $('#hist').innerHTML = '<option value="">History…</option>' + r.history.map(h => `<option value="${h.id}">${new Date(h.ts * 1000).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})} · ${esc(h.actor)}</option>`).join('');
    $('#schemes').innerHTML = Object.entries(SCHEMES).map(([k, v]) => `<button class="scheme" data-sc="${k}" style="--a:${v[0]};--b:${v[1]};--c:${v[2]}"><i></i><span>${k.replace('lowrider', 'ember').replace('-', ' ')}</span></button>`).join('') + `<button class="scheme" data-sc="custom" style="--a:#888;--b:#444;--c:#111"><i></i><span>custom</span></button>`;
    $('#deckChecks').innerHTML = Object.entries(DECKN).map(([k, n]) => `<label class="chip"><input type="checkbox" value="${k}">${n}</label>`).join('');
    $('#deckDefault').innerHTML = Object.entries(DECKN).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
    $('#presetEd').innerHTML = S.draft.presets.map((p, i) => `<div class="pre"><b>${i + 1}</b><input data-pi="${i}" data-pf="label" maxlength="8"><select data-pi="${i}" data-pf="target">${TARGETS.map(t => `<option>${t}</option>`).join('')}</select></div>`).join('');
    fillForm(); const pv = $('#pv'); if (!pv.src) pv.src = SITE_URL.replace(/\/$/, '') + '/?preview=1&demo=1'; pv.onload = pushPreview;
    api('/api/auth/me').then(me => { $('#secInfo').innerHTML = `<b>${esc(me.user)}</b> · ${me.role}<br>Authenticator (TOTP): <b>${me.totp ? 'ON' : 'off'}</b><br>Passkeys: <b>${me.passkeys.length}</b> ${me.passkeys.map(p => esc(p.name)).join(', ')}`; });
  
    } catch (e) {
      if (!S.draft) seedTickerDraft();
      try { fillForm(); } catch (e2) {}
      const pv = $('#pv'); if (pv && !pv.src) { pv.src = SITE_URL.replace(/\/$/, '') + '/?preview=1'; pv.onload = pushPreview; }
    }
    loadShowDescs();
  }
  function renderSocialEd() { $('#socialEd').innerHTML = (S.draft.socials || []).map((s, i) => String(s.label || '').startsWith('_') ? '' : `<div class="pre"><input data-si="${i}" data-sf="label" value="${esc(s.label)}" placeholder="Label"><input data-si="${i}" data-sf="url" value="${esc(s.url)}" placeholder="https://…"><button type="button" class="ic" data-sdel="${i}">✕</button></div>`).join(''); }
  /* ---- background picker: presets / colour / gradient / own image or video, dim-blur-tint, desktop vs phone ---- */
  const BGP = [['black-flake', 'Black flake'], ['black', 'Pure black'], ['flake-purple', 'Purple flake'], ['flake-blue', 'Blue flake'], ['flake-red', 'Red flake'],
    ['steel', 'Brushed steel'], ['tuck-roll', 'Tuck & roll'], ['sunset', 'Sunset blvd'], ['showfloor', 'Show floor'], ['neon', 'Neon glow'], ['night-city', 'Night city']];
  const BGDEF = {type: 'preset', preset: 'black-flake', color: '#000000', color2: '#2a0845', angle: 160, url: '', dim: 0, blur: 0, overlay: '#000000', overlay_op: 0};
  S.bgDev = 'desktop';
  function bgCfg() { const d = S.draft; let b = d.background || {};
    if (!b.desktop) b = d.background = {same: true, desktop: {...BGDEF, ...(b.url ? {type: b.type === 'video' ? 'video' : 'image', url: b.url} : {})}, mobile: {...BGDEF}};
    b.mobile = b.mobile || {...b.desktop}; return b; }
  const bgCur = () => { const b = bgCfg(); return S.bgDev === 'mobile' && !b.same ? b.mobile : b.desktop; };
  function bgPreviewShape() { const w = $('.settings-wrap'), ph = !!S.bgTab && S.bgDev === 'mobile'; w.classList.toggle('bg-on', !!S.bgTab); w.classList.toggle('pv-phone', ph);
    const box = $('.pv-box'), iw = ph ? 390 : 1440; box.style.setProperty('--s', S.bgTab ? (box.clientWidth || 300) / iw : 1); }
  new ResizeObserver(() => S.bgTab && bgPreviewShape()).observe(document.querySelector('.pv-box'));
  function renderBg() {
    if (!$('#bgPresets').children.length) $('#bgPresets').innerHTML = BGP.map(([k, n]) => `<button type="button" class="bgp" data-bgp="${k}"><i></i><span>${n}</span></button>`).join('');
    const b = bgCfg(), c = bgCur(), lockedPhone = S.bgDev === 'mobile' && b.same;
    $('#bgSame').checked = b.same; $$('[data-bgdev]').forEach(x => x.classList.toggle('on', x.dataset.bgdev === S.bgDev));
    $$('[data-bgtype]').forEach(x => x.classList.toggle('on', x.dataset.bgtype === c.type));
    $$('[data-bgpane]').forEach(p => p.hidden = !p.dataset.bgpane.split(' ').includes(c.type));
    $$('.bgp').forEach(x => x.classList.toggle('on', c.type === 'preset' && x.dataset.bgp === c.preset));
    $$('[data-bgk]').forEach(el => el.value = c[el.dataset.bgk]);
    $$('[data-bgo]').forEach(o => o.textContent = o.dataset.bgo === 'kind' ? (c.type === 'video' ? 'VIDEO' : 'IMAGE') : o.dataset.bgo === 'angle' ? c.angle + '°' : o.dataset.bgo === 'blur' ? c.blur + ' px' : c[o.dataset.bgo] + ' %');
    $('#bgUrl').textContent = c.url ? 'Using: ' + c.url.split('/').pop() : 'No file yet. JPG/PNG/WebP or MP4/WebM, max 25 MB. Videos play muted and loop.';
    $('[data-st-view="bg"]').classList.toggle('locked', lockedPhone); bgPreviewShape(); if ($('#bgSw')) renderQuickBg();
  }
  const bgEdit = () => { const b = bgCfg(); if (S.bgDev === 'mobile' && b.same) { b.same = false; b.mobile = JSON.parse(JSON.stringify(b.desktop)); } return bgCur(); };
  $('[data-st-view="bg"]').addEventListener('click', e => { const t = e.target;
    const dv = t.closest('[data-bgdev]'); if (dv) { S.bgDev = dv.dataset.bgdev; renderBg(); pushPreview(); return; }
    const ty = t.closest('[data-bgtype]'); if (ty) { bgEdit().type = ty.dataset.bgtype; renderBg(); changed(); return; }
    const pr = t.closest('[data-bgp]'); if (pr) { const c = bgEdit(); c.type = 'preset'; c.preset = pr.dataset.bgp; renderBg(); changed(); return; }
    if (t.closest('#bgUpload')) { $('#bgFile').accept = bgCur().type === 'video' ? 'video/mp4,video/webm' : 'image/png,image/jpeg,image/webp'; $('#bgFile').click(); } });
  $('[data-st-view="bg"]').addEventListener('input', e => { const el = e.target;
    if (el.id === 'bgSame') { const b = bgCfg(); b.same = el.checked; if (!b.same) b.mobile = JSON.parse(JSON.stringify(b.desktop)); renderBg(); changed(); return; }
    if (el.dataset.bgk) { const c = bgEdit(); c[el.dataset.bgk] = el.type === 'range' ? +el.value : el.value; renderBg(); } });
  $('#bgFile').onchange = async () => { const f = $('#bgFile').files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); toast('Uploading…');
    try { const r = await api('/api/site/asset', {method: 'POST', body: fd}); const c = bgEdit(); c.type = /mp4|webm/.test(r.kind) ? 'video' : 'image'; c.url = r.url; renderBg(); changed(); toast('Uploaded — preview updated, SAVE to publish'); }
    catch (e) { toast(e.message, true); } $('#bgFile').value = ''; };
  /* ---- quick page background colour (sets Background → Colour for desktop + phone) and the deck picture ---- */
  const SW = [['#7ec8e3', 'Light blue'], ['#0b1220', 'Midnight'], ['#000000', 'Black'], ['#0d2a4a', 'Navy'], ['#2a0845', 'Purple'], ['#0f3d3e', 'Teal'], ['#2b2f36', 'Steel'], ['#14301c', 'Green']];
  function quickBgColour(v) { v = String(v).toLowerCase(); const b = bgCfg(); b.same = true; b.desktop = {...BGDEF, ...b.desktop, type: 'color', color: v}; b.mobile = JSON.parse(JSON.stringify(b.desktop));
    S.draft.theme.bg = v; S.draft.theme.scheme = 'custom'; fillForm(); changed(); toast('Background colour set — tap SAVE & PUBLISH'); }
  function renderQuickBg() { const c = bgCfg().desktop, on = c.type === 'color' ? c.color : '';
    $('#bgSw').innerHTML = SW.map(([v, n]) => `<button type="button" class="sw${on === v ? ' on' : ''}" data-sw="${v}" style="background:${v}">${n}</button>`).join('');
    $('#bgQuick').value = on || (c.type === 'gradient' ? c.color : S.draft.theme.bg || '#0b1220');
    $('#bgQuickNote').textContent = on ? 'Now: solid colour ' + on : 'Now: ' + (c.type === 'preset' ? 'preset “' + c.preset + '”' : c.type) + ' (from the Background tab)'; }
  $('#bgSw').onclick = e => { const b = e.target.closest('[data-sw]'); if (b) quickBgColour(b.dataset.sw); };
  $('#bgQuick').addEventListener('change', e => { e.stopPropagation(); quickBgColour(e.target.value); });
  $('#bgQuick').addEventListener('input', e => e.stopPropagation());
  const HERO_KEY = '_hero', HERO_MUTE_KEY = '_heroMute';
  const HERO_MUTE_ON = 'https://jetliferadio.com/#mute', HERO_MUTE_OFF = 'https://jetliferadio.com/#audio';
  const HERO_DEF = () => new URL('assets/jlr-mark.png', new URL('../', location.href)).href;
  const heroUrl = () => ((S.draft.socials || []).find(s => s.label === HERO_KEY) || {}).url || '';
  function heroMuteOn() {
    const e = (S.draft.socials || []).find(s => s.label === HERO_MUTE_KEY);
    return !e || !e.url || !/#(audio|off|0)(\b|$)/i.test(String(e.url));
  }
  function setHeroMute(on) {
    S.draft.socials = (S.draft.socials || []).filter(s => s.label !== HERO_MUTE_KEY);
    S.draft.socials.push({label: HERO_MUTE_KEY, url: on ? HERO_MUTE_ON : HERO_MUTE_OFF});
    renderHero(); changed();
  }
  function applyHeroPreviewMute(vid) {
    if (!vid) return;
    const on = heroMuteOn();
    if (on) {
      vid.muted = true; vid.defaultMuted = true; vid.volume = 0; vid.setAttribute('muted', '');
      try { const tr = vid.audioTracks; if (tr) for (let i = 0; i < tr.length; i++) tr[i].enabled = false; } catch (_) {}
    } else {
      vid.muted = false; vid.defaultMuted = false; vid.volume = 1; vid.removeAttribute('muted');
      try { const tr = vid.audioTracks; if (tr) for (let i = 0; i < tr.length; i++) tr[i].enabled = true; } catch (_) {}
    }
  }
  function heroIsVideo(url, mime, file) {
    const typ = String((file && file.type) || mime || '').toLowerCase();
    const name = String((file && file.name) || url || '');
    if (/\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(name) || /^video\//i.test(typ) || typ === 'video/quicktime') return true;
    return false;
  }
  function setHero(u) { S.draft.socials = (S.draft.socials || []).filter(s => s.label !== HERO_KEY); if (u) S.draft.socials.push({label: HERO_KEY, url: u}); renderHero(); changed(); }
  function renderHero() {
    const u = heroUrl(), def = HERO_DEF(), src = u || def, video = !!(u && heroIsVideo(u));
    const img = $('#heroPv'), vid = $('#heroPvVid'), muteBox = $('#heroMute');
    if (muteBox) muteBox.checked = heroMuteOn();
    if (video) {
      if (img) { img.removeAttribute('src'); img.hidden = true; }
      if (vid) {
        if (vid.getAttribute('src') !== src) { vid.src = src; vid.loop = true; vid.hidden = false; applyHeroPreviewMute(vid); vid.play().catch(() => {}); }
        else { vid.hidden = false; applyHeroPreviewMute(vid); }
      }
    } else {
      if (vid) { vid.pause(); vid.removeAttribute('src'); vid.hidden = true; }
      if (img) { img.hidden = false; img.src = src; }
    }
    $('#heroNote').textContent = u ? 'Using your ' + (video ? 'video' : 'picture') + ': ' + u.split('/').pop() : 'Using the original Jet Life logo.';
    $('#heroReset').disabled = !u;
  }
  async function shrink(f, max) {   // re-encode on the phone: iPhone HEIC/huge photos become a JPEG (PNG stays PNG for see-through logos)
    max = max || 1600;
    const url = URL.createObjectURL(f);
    try { const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
      const k = Math.min(1, max / im.naturalWidth), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); const png = /png|webp/.test(f.type);
      const name = max <= 512 ? (png ? 'player.png' : 'player.jpg') : (png ? 'deck.png' : 'deck.jpg');
      const b = await new Promise(ok => c.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.9)); return b ? new File([b], name, {type: b.type}) : f;
    } catch (e) { return f; } finally { URL.revokeObjectURL(url); } }
  $('#heroPick').onclick = () => $('#heroFile').click();
  $('#heroFile').onchange = async () => { const f0 = $('#heroFile').files[0]; if (!f0) return; toast('Uploading…'); $('#heroPick').disabled = true;
    try {
      const video = heroIsVideo(f0.name, f0.type, f0);
      if (!video && !(/^image\//i.test(f0.type) || /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(f0.name || ''))) throw new Error('Pick a picture (JPG, PNG or WebP) or a video (MP4, MOV, WebM)');
      const f = video ? f0 : await shrink(f0), fd = new FormData(); fd.append('file', f); const r = await api('/api/site/asset', {method: 'POST', body: fd});
      if (video) { if (!/mp4|m4v|mov|webm|video|quicktime/.test(String(r.kind || r.url || ''))) throw new Error('Could not upload that video — try MP4, MOV or WebM'); }
      else if (!/png|jpg|webp/.test(r.kind)) throw new Error('Pick a picture (JPG, PNG or WebP) or a video (MP4, MOV, WebM)');
      setHero(r.url); toast((video ? 'Video' : 'Picture') + ' ready — tap SAVE & PUBLISH');
    }
    catch (e) { toast(e.message, true); } $('#heroPick').disabled = false; $('#heroFile').value = ''; };
  $('#heroReset').onclick = () => { setHero(''); toast('Original picture back — tap SAVE & PUBLISH'); };
  const heroMuteEl = $('#heroMute');
  if (heroMuteEl) heroMuteEl.addEventListener('change', () => {
    setHeroMute(heroMuteEl.checked);
    toast(heroMuteEl.checked ? 'Deck audio muted — tap SAVE & PUBLISH' : 'Deck audio on — tap SAVE & PUBLISH');
  });
  const PLAYER_KEY = '_player';
  const PLAYER_DEF_LOCK = () => new URL('assets/jlr-mark.png', new URL('../', location.href)).href;
  const PLAYER_DEF_MINI = () => new URL('assets/jlr-mini.png', new URL('../', location.href)).href;
  const playerUrl = () => ((S.draft.socials || []).find(s => s.label === PLAYER_KEY) || {}).url || '';
  function setPlayer(u) { S.draft.socials = (S.draft.socials || []).filter(s => s.label !== PLAYER_KEY); if (u) S.draft.socials.push({label: PLAYER_KEY, url: u}); renderPlayer(); changed(); }
  function renderPlayer() { const u = playerUrl(); const lock = u || PLAYER_DEF_LOCK(), mini = u || PLAYER_DEF_MINI();
    $('#playerPvLock').src = lock; $('#playerPvMini').src = mini;
    $('#playerNote').textContent = u ? 'Using your picture: ' + u.split('/').pop() : 'Using the original Jet Life logo on the lock screen and the mini player.';
    $('#playerReset').disabled = !u; }
  $('#playerPick').onclick = () => $('#playerFile').click();
  $('#playerFile').onchange = async () => { const f0 = $('#playerFile').files[0]; if (!f0) return; toast('Uploading…'); $('#playerPick').disabled = true;
    try { const f = await shrink(f0, 512), fd = new FormData(); fd.append('file', f); const r = await api('/api/site/asset', {method: 'POST', body: fd});
      if (!/png|jpg|webp/.test(r.kind)) throw new Error('Pick a picture (JPG, PNG or WebP)'); setPlayer(r.url); toast('Picture ready — tap SAVE & PUBLISH'); }
    catch (e) { toast(e.message, true); } $('#playerPick').disabled = false; $('#playerFile').value = ''; };
  $('#playerReset').onclick = () => { setPlayer(''); toast('Original skull back — tap SAVE & PUBLISH'); };
  function fillForm() {
    renderBg(); renderQuickBg(); renderHero(); renderPlayer();
    if (S.draft) ensureTicker(S.draft);
    const tf = $('#tickFont');
    if (tf && !tf.options.length) {
      const fonts = (window.ETB_TICKER && ETB_TICKER.fonts) || ['LED Dot Matrix','VT323','Share Tech Mono','Press Start 2P','Silkscreen','Orbitron','Rajdhani','Audiowide','Michroma','Bebas Neue','Russo One','Inter'];
      tf.innerHTML = fonts.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    }
    renderTickItems(); renderTickPreview();
    const d = S.draft; $$('[data-k]').forEach(el => { const v = getK(d, el.dataset.k); if (el.type === 'checkbox') el.checked = !!v; else if (el.dataset.k === 'theme.onair') el.value = v || '#FFD400'; else el.value = v ?? ''; });
    $$('[data-fo]').forEach(o => { const v = getK(d, o.dataset.fo); o.textContent = o.dataset.fo === 'ticker.speed' ? (v ?? '') + ' px/s' : o.dataset.fo === 'ticker.height' ? (v ?? '') + ' px' : o.dataset.fo === 'ticker.bg_op' ? (v ?? '') + ' %' : (v ?? ''); });
    $$('#deckChecks input').forEach(c => c.checked = d.decks.enabled.includes(c.value));
    $$('[data-pi]').forEach(el => el.value = d.presets[+el.dataset.pi][el.dataset.pf]); renderSocialEd();
    $$('.scheme').forEach(b => b.classList.toggle('on', b.dataset.sc === d.theme.scheme));
    const onair = String(d.theme.onair || '#FFD400').toLowerCase();
    $$('#onairSw [data-onair]').forEach(b => b.classList.toggle('on', b.dataset.onair.toLowerCase() === onair));
  }
  let pvT = 0; function pushPreview() { clearTimeout(pvT); pvT = setTimeout(() => { try { $('#pv').contentWindow.postMessage({type: 'etb-preview', site: S.draft, device: S.bgTab ? S.bgDev : null}, new URL(SITE_URL).origin); } catch (e) {} }, 120); }
  function changed() { pushPreview(); $('#save').classList.add('dirty'); }
  $('.settings').addEventListener('input', e => { const el = e.target, d = S.draft;
    if (el.dataset.k) { let val = el.type === 'checkbox' ? el.checked : el.value; if (el.dataset.k.startsWith('ticker.') && el.type === 'range') val = +el.value; setK(d, el.dataset.k, val); $$('[data-fo]').forEach(o => { if (o.dataset.fo === el.dataset.k) o.textContent = el.dataset.k === 'ticker.speed' ? el.value + ' px/s' : el.dataset.k === 'ticker.height' ? el.value + ' px' : el.dataset.k === 'ticker.bg_op' ? el.value + ' %' : el.value; }); if (el.dataset.k.startsWith('theme.')) { d.theme.scheme = 'custom'; $$('.scheme').forEach(b => b.classList.toggle('on', b.dataset.sc === 'custom')); } if (el.dataset.k.startsWith('ticker.')) renderTickPreview(); }
    else if (el.dataset.ti != null) { d.ticker = d.ticker || JSON.parse(JSON.stringify(TICKER_DEF)); d.ticker.items[+el.dataset.ti] = el.value; renderTickPreview(); }
    else if (el.dataset.pi) d.presets[+el.dataset.pi][el.dataset.pf] = el.dataset.pf === 'label' ? el.value.toUpperCase() : el.value;
    else if (el.dataset.si) d.socials[+el.dataset.si][el.dataset.sf] = el.value;
    else if (el.closest('#deckChecks')) d.decks.enabled = $$('#deckChecks input').filter(c => c.checked).map(c => c.value);
    changed(); });
  $('.settings').addEventListener('change', e => { if (e.target.closest('#deckChecks') || e.target.type === 'checkbox' || e.target.tagName === 'SELECT') $('.settings').dispatchEvent(new Event('input', {bubbles: true})) || 0; });
  $('#schemes').onclick = e => { const b = e.target.closest('[data-sc]'); if (!b || b.dataset.sc === 'custom') return; const v = SCHEMES[b.dataset.sc];
    const prev = S.draft.theme || {}; S.draft.theme = {scheme: b.dataset.sc, accent: v[0], accent2: v[1], bg: v[2], onair: prev.onair || '#FFD400', ink: prev.ink || CHROME_DEF.ink, mute: prev.mute || CHROME_DEF.mute, link: prev.link || CHROME_DEF.link, foot: prev.foot || CHROME_DEF.foot, line: prev.line || CHROME_DEF.line, line_op: prev.line_op != null ? prev.line_op : CHROME_DEF.line_op, vfd: {...v[3]}}; fillForm(); changed(); };
  $('#onairSw') && ($('#onairSw').onclick = e => { const b = e.target.closest('[data-onair]'); if (!b) return; S.draft.theme.onair = b.dataset.onair; S.draft.theme.scheme = 'custom'; fillForm(); changed(); });
  $('#socialAdd').onclick = () => { S.draft.socials.push({label: '', url: ''}); renderSocialEd(); };
  $('#socialEd').onclick = e => { const b = e.target.closest('[data-sdel]'); if (b) { S.draft.socials.splice(+b.dataset.sdel, 1); renderSocialEd(); changed(); } };
  $$('[data-st]').forEach(b => b.onclick = () => { $$('[data-st]').forEach(x => x.classList.toggle('on', x === b)); $$('[data-st-view]').forEach(v => v.hidden = v.dataset.stView !== b.dataset.st);
    S.bgTab = b.dataset.st === 'bg'; bgPreviewShape(); pushPreview(); markNav(); if (b.dataset.st === 'desc') loadShowDescs(); });
  $('#tickAdd') && ($('#tickAdd').onclick = () => { if (!S.draft) return; ensureTicker(S.draft); S.draft.ticker.items.push(''); renderTickItems(); changed(); });
  $('#tickItems') && ($('#tickItems').onclick = e => { const b = e.target.closest('[data-tdel]'); if (!b || !S.draft || !S.draft.ticker) return; S.draft.ticker.items.splice(+b.dataset.tdel, 1); if (!S.draft.ticker.items.length) S.draft.ticker.items = ['JET LIFE RADIO']; renderTickItems(); renderTickPreview(); changed(); });
  $('#tickReset') && ($('#tickReset').onclick = () => { if (!S.draft) return; S.draft.ticker = JSON.parse(JSON.stringify(TICKER_DEF)); fillForm(); changed(); toast('Ticker reset to JET LIFE RADIO + now playing — SAVE to keep it'); });
  // ---- SAVE & PUBLISH: every outcome is spelled out on screen, nothing fails silently ----
  let showDescList = [], showDescOrig = {};
  function prettyShow(s) {
    const days = {mon:'Mon',tue:'Tue',wed:'Wed',thu:'Thu',fri:'Fri',sat:'Sat',sun:'Sun'};
    const raw = String(s.days || '').split(',').map(x => x.trim()).filter(Boolean);
    const day = raw.length === 7 ? 'Daily' : raw.map(x => days[x] || x).join(' · ');
    const hm = m => { m = +m || 0; const h = Math.floor(m / 60) % 24, mm = m % 60; return ((h % 12) || 12) + ':' + String(mm).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
    return (day || 'Days TBA') + ' · ' + hm(s.start_min) + '–' + hm(s.end_min) + ' CT' + (s.host ? ' · ' + s.host : '');
  }
  function renderShowDescs() {
    const box = $('#showDescEd'); if (!box) return;
    if (!showDescList.length) { box.innerHTML = '<p class="muted small">No shows on the schedule yet.</p>'; return; }
    box.innerHTML = showDescList.map(s => `<div class="show-desc" data-sid="${s.id}"><header><b>${esc(s.name || 'Untitled')}</b><span class="sub">${esc(prettyShow(s))}</span></header>
      <label>Description<textarea data-show-id="${s.id}" maxlength="400" rows="3" placeholder="What’s the show about?">${esc(s.description || '')}</textarea></label>
      <button type="button" class="key sm ghost" data-save-show="${s.id}">SAVE THIS SHOW</button></div>`).join('');
  }
  async function loadShowDescs() {
    const note = $('#showDescNote');
    try {
      const r = await api('/api/schedule');
      showDescList = (r.shows || []).filter(x => x.description !== 'Station mix');
      showDescOrig = {};
      showDescList.forEach(s => { showDescOrig[s.id] = s.description || ''; });
      renderShowDescs();
      if (note) note.textContent = '';
    } catch (e) {
      if (note) note.textContent = 'Could not load the schedule: ' + (e.message || e);
    }
  }
  function dirtyShowDescs() {
    return showDescList.map(s => {
      const ta = document.querySelector('#showDescEd textarea[data-show-id="' + s.id + '"]');
      const description = ta ? ta.value.trim() : (s.description || '').trim();
      return {id: s.id, name: s.name, description, dirty: description !== (showDescOrig[s.id] || '').trim()};
    }).filter(s => s.dirty);
  }
  async function saveShowDescs(onlyId) {
    const list = dirtyShowDescs().filter(s => onlyId == null || s.id === onlyId);
    const errors = []; let saved = 0;
    for (const s of list) {
      try {
        await api('/api/shows/' + s.id, {method: 'PATCH', json: {description: s.description || null}});
        showDescOrig[s.id] = s.description || '';
        const sh = showDescList.find(x => x.id === s.id); if (sh) sh.description = s.description;
        saved++;
      } catch (e) { errors.push((s.name || ('#' + s.id)) + ': ' + (e.message || e)); }
    }
    return {saved, errors};
  }
  const showDescBox = $('#showDescEd');
  if (showDescBox) {
    showDescBox.addEventListener('input', e => { if (e.target.matches('textarea[data-show-id]')) changed(); });
    showDescBox.addEventListener('click', async e => {
      const b = e.target.closest('[data-save-show]'); if (!b) return;
      b.disabled = true;
      try {
        const r = await saveShowDescs(+b.dataset.saveShow);
        if (r.errors.length) { saveStat('NOT SAVED', 'bad'); say('NOT SAVED — ' + r.errors.join('; '), true, 15000); }
        else if (r.saved) { saveStat('Show description saved', 'ok'); say('Show description saved — live on the schedule LCD.'); }
        else say('No changes to save on this show.');
      } finally { b.disabled = false; }
    });
  }
  function saveStat(t, cls) { const e = $('#saveStat'); if (!e) return; e.textContent = t || ''; e.className = 'savestat' + (cls ? ' ' + cls : ''); }
  function say(t, bad, ms) { toast(t, bad); const e = $('#toast'); if (e) { clearTimeout(e._t); e._t = setTimeout(() => e.className = 'toast', ms || Math.min(15000, 3200 + t.length * 60)); } }
  async function publishedCopy() { try { const r = await fetch(API_PUBLIC('/api/public/site') + '?_=' + Date.now(), {cache: 'no-store', credentials: 'omit'}); return r.ok ? await r.json() : null; } catch (_) { return null; } }
  function API_PUBLIC(path) { return (window.DW_STATION && DW_STATION.API_BASE ? DW_STATION.API_BASE.replace(/\/api$/, '') : '') + path; }
  $('#save').onclick = async () => {
    const btn = $('#save'); if (btn.disabled) return;
    if (!S.draft) { saveStat('NOT SAVED', 'bad'); say('NOT SAVED — the settings have not loaded yet. Sign in, wait for the form to fill, then tap SAVE again.', true, 15000); return; }
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'SAVING…'; saveStat('Saving…', 'work');
    try {
      S.draft.socials = S.draft.socials.filter(s => s.label); ensureTicker(S.draft);
      if (S.draft.ticker && Array.isArray(S.draft.ticker.items)) S.draft.ticker.items = S.draft.ticker.items.map(s => String(s || '').trim()).filter(Boolean);
      const extras = {fonts: deep(S.draft.fonts), labels: deep(S.draft.labels), borders: deep(S.draft.borders), chrome: {ink: S.draft.theme.ink, mute: S.draft.theme.mute, link: S.draft.theme.link, foot: S.draft.theme.foot, line: S.draft.theme.line, line_op: S.draft.theme.line_op}, ticker: deep(S.draft.ticker)};
      const want = {tagline: S.draft.tagline, station: S.draft.station};
      let saved;
      try { saved = await api('/api/site', {method: 'PUT', json: S.draft}); }
      catch (e) {
        if (e instanceof TypeError || /load failed|failed to fetch|networkerror/i.test(e.message || '')) throw new Error('NOT SAVED — can’t reach the stream server (stream.jetliferadio.com). Check your signal and tap SAVE again. Your edits are still here.');
        if (e.message === 'signed out') throw new Error('NOT SAVED — you got signed out. Sign back in, then tap SAVE again. Your edits are still here.');
        throw new Error('NOT SAVED — ' + e.message + '. Your edits are still here.');
      }
      btn.classList.remove('dirty'); writeTickLocal(extras.ticker);
      const keepFonts = !saved.fonts, keepTicker = !saved.ticker;
      if (keepFonts) { ensureEditor(S.draft, S.defaults); S.draft.fonts = extras.fonts; S.draft.labels = extras.labels; S.draft.borders = extras.borders; Object.assign(S.draft.theme, extras.chrome); }
      if (keepTicker) S.draft.ticker = extras.ticker;
      if (keepFonts || keepTicker) { fillForm(); pushPreview(); }
      if (window.DW_LR && DW_LR.demo) { saveStat('Demo: saved in this browser only', 'warn'); say('DEMO: saved in this browser only, nothing was published'); return; }
      const pub = await publishedCopy();   // read it back from what the public website actually loads
      const live = pub && pub.tagline === want.tagline && pub.station === want.station;
      const partial = [];
      if (keepTicker) partial.push('the TICKER was NOT published (the server keeps it only on this device; it needs the ticker update on the stream server)');
      if (keepFonts) partial.push('fonts, wording and borders were NOT published (server needs the studio engine update)');
      const shows = await saveShowDescs();
      if (shows.errors.length) partial.push('show descriptions were not all saved (' + shows.errors.join('; ') + ')');
      const hhmm = new Date().toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
      if (!live) { saveStat('Saved, but not confirmed live', 'warn'); say('SAVED on the server, but I could not confirm jetliferadio.com is serving it yet. Refresh the site in a few seconds' + (partial.length ? '; also ' + partial.join('; and ') : '') + '.', true, 15000); }
      else if (keepFonts || shows.errors.length) { saveStat('Published at ' + hhmm + ' — with something left unpublished', 'warn'); say('PUBLISHED, except ' + partial.join('; and ') + '.', true, 15000); }
      else if (keepTicker) { saveStat('Published at ' + hhmm + ' — live on jetliferadio.com', 'ok'); say('Published and confirmed live on jetliferadio.com. The ticker bar is the only thing that did not publish — that needs a jlr-api restart, and I will not restart it until you say go.', false, 12000); }
      else { saveStat('Published at ' + hhmm + ' — live on jetliferadio.com', 'ok'); say('Published and confirmed live on jetliferadio.com' + (shows.saved ? ('. ' + shows.saved + ' show description' + (shows.saved === 1 ? '' : 's') + ' saved') : ''), false, 8000); }
      loadSettings();
    } catch (e) { saveStat('NOT SAVED', 'bad'); say(e.message, true, 15000); }
    finally { btn.disabled = false; btn.textContent = label; }
  };
  const resetType = () => { S.draft.fonts = deep((S.defaults && S.defaults.fonts) || FONT_DEF); fillForm(); changed(); toast('Fonts reset to today’s look — SAVE to publish'); };
  const resetWords = () => { S.draft.labels = deep((S.defaults && S.defaults.labels) || LABEL_DEF); fillForm(); changed(); toast('Wording reset to today’s look — SAVE to publish'); };
  const resetChrome = () => { Object.assign(S.draft.theme, deep(CHROME_DEF)); S.draft.borders = deep((S.defaults && S.defaults.borders) || BORDER_DEF); fillForm(); changed(); toast('Text colours and borders reset to today’s look — SAVE to publish'); };
  $('#resetType') && ($('#resetType').onclick = resetType);
  $('#resetWords') && ($('#resetWords').onclick = resetWords);
  $('#resetChrome') && ($('#resetChrome').onclick = resetChrome);

  $('#undo').onclick = async () => { if (!await confirmSheet('UNDO', 'Restore the previous published version?', 'UNDO')) return; await api('/api/site/undo', {method: 'POST', json: {}}); toast('Restored'); loadSettings(); };
  $('#hist').onchange = async () => { const id = $('#hist').value; if (!id || !await confirmSheet('RESTORE VERSION', 'Publish this earlier version (newer ones are dropped)?', 'RESTORE')) return; await api('/api/site/undo?hid=' + id, {method: 'POST', json: {}}); loadSettings(); };
  $('#assetFile').onchange = async () => { const f = $('#assetFile').files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f);
    try { const r = await api('/api/site/asset', {method: 'POST', body: fd}); await navigator.clipboard?.writeText(r.url).catch(() => {}); toast('Uploaded — URL copied: ' + r.url); } catch (e) { toast(e.message, true); } };
  $('#totpSetup').onclick = async () => { const r = await api('/api/auth/totp/setup', {method: 'POST', json: {}}); $('#totpBox').hidden = false; $('#totpSecret').textContent = r.secret; $('#totpSecret').title = r.uri; };
  $('#totpEnable').onclick = async () => { try { await api('/api/auth/totp/enable', {method: 'POST', json: {code: $('#totpCode').value}}); toast('Authenticator enabled'); loadSettings(); } catch (e) { toast(e.message, true); } };
  $('#pkAdd').onclick = async () => { try { const {id, options} = await api('/api/auth/passkey/register/options', {method: 'POST', json: {}});
      options.challenge = unb64u(options.challenge); options.user.id = unb64u(options.user.id); (options.excludeCredentials || []).forEach(c => c.id = unb64u(c.id));
      const c = await navigator.credentials.create({publicKey: options}); const r = c.response;
      await api('/api/auth/passkey/register/verify', {method: 'POST', json: {id, name: /iPhone|Android/.test(navigator.userAgent) ? 'Phone' : 'Computer',
        credential: {id: c.id, rawId: b64u(c.rawId), type: c.type, response: {clientDataJSON: b64u(r.clientDataJSON), attestationObject: b64u(r.attestationObject), transports: r.getTransports ? r.getTransports() : []}}}});
      toast('Passkey added'); loadSettings(); } catch (e) { toast('Passkey: ' + e.message, true); } };
  $('#logout').onclick = async () => { await api('/api/auth/logout', {method: 'POST', json: {}}); location.reload(); };
  $('#menuUser').onclick = () => go('set2');


  /* ---------------- studio deck media: fit/zoom/position of a loaded pic or MP4 (local only) ---------------- */
  (function () {
    const root = $('#studioDeck'), unit = $('#stdeckUnit'), vid = $('#studioDeckVid'), pic = $('#studioDeckPic'), fileIn = $('#deckMp4In');
    if (!root || !unit || !vid || !fileIn) return;
    const FIT_KEY = 'jlr.deck.fit', ZOOM_KEY = 'jlr.deck.zoom', PX_KEY = 'jlr.deck.px', PY_KEY = 'jlr.deck.py';
    const FITS = ['fit', 'fill', 'stretch'];
    const DB = 'jlr-studio-deck', STORE = 'media', DBKEY = 'mp4';
    let objUrl = '', adj = {fit: 'fit', zoom: 100, px: 50, py: 50};
    try {
      adj.fit = localStorage.getItem(FIT_KEY) || 'fit';
      adj.zoom = +localStorage.getItem(ZOOM_KEY) || 100;
      adj.px = localStorage.getItem(PX_KEY); adj.px = adj.px == null ? 50 : +adj.px;
      adj.py = localStorage.getItem(PY_KEY); adj.py = adj.py == null ? 50 : +adj.py;
    } catch (e) {}
    function posLabel(v) { return v === 50 ? 'C' : String(v); }
    function paintAdj() {
      if (!FITS.includes(adj.fit)) adj.fit = 'fit';
      adj.zoom = Math.max(50, Math.min(250, +adj.zoom || 100));
      adj.px = Math.max(0, Math.min(100, +adj.px || 0));
      adj.py = Math.max(0, Math.min(100, +adj.py || 0));
      root.dataset.fit = adj.fit;
      root.style.setProperty('--media-zoom', (adj.zoom / 100).toFixed(3));
      root.style.setProperty('--media-x', adj.px + '%');
      root.style.setProperty('--media-y', adj.py + '%');
      $$('.stdeck-fit .seg').forEach(b => b.classList.toggle('on', b.dataset.dfit === adj.fit));
      $$('[data-dadj=zoom]').forEach(el => { if (el.tagName === 'OUTPUT') el.textContent = adj.zoom + '%'; else el.value = adj.zoom; });
      $$('[data-dadj=px]').forEach(el => { if (el.tagName === 'OUTPUT') el.textContent = posLabel(adj.px); else el.value = adj.px; });
      $$('[data-dadj=py]').forEach(el => { if (el.tagName === 'OUTPUT') el.textContent = posLabel(adj.py); else el.value = adj.py; });
      try {
        localStorage.setItem(FIT_KEY, adj.fit);
        localStorage.setItem(ZOOM_KEY, String(adj.zoom));
        localStorage.setItem(PX_KEY, String(adj.px));
        localStorage.setItem(PY_KEY, String(adj.py));
      } catch (e) {}
    }
    function paintMedia(on, name, kind) {
      root.classList.toggle('has-media', on);
      root.classList.toggle('has-mp4', on && kind === 'video');
      vid.hidden = !(on && kind === 'video');
      if (pic) pic.hidden = !(on && kind === 'image');
      $$('.stdeck-clear').forEach(b => { b.hidden = !on; });
      const note = on
        ? 'Using ' + (name || (kind === 'image' ? 'your picture' : 'your MP4')) + ' on the deck. Fit, zoom and position change the image only — the deck stays this size. It is not uploaded.'
        : 'Load a picture or MP4 onto the deck. These controls zoom, stretch and move the image — the deck stays the same size. It stays on this device only.';
      $$('.stdeck-note').forEach(n => { n.textContent = note; });
    }
    function dropUrl() { if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = ''; } }
    function openDb() {
      return new Promise((res, rej) => {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    async function saveIdb(blob) {
      const db = await openDb();
      await new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(blob, DBKEY); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    }
    async function loadIdb() {
      const db = await openDb();
      return new Promise((res, rej) => { const q = db.transaction(STORE, 'readonly').objectStore(STORE).get(DBKEY); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); });
    }
    async function delIdb() {
      const db = await openDb();
      await new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(DBKEY); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    }
    function kindOf(file) {
      if (!file) return '';
      const typ = String(file.type || '').toLowerCase();
      const name = String(file.name || '');
      // Extension first: iOS often sends an empty type or video/quicktime, and an MP4 with a cover still can look like an image.
      if (/\.(mp4|m4v|mov|webm)$/i.test(name) || /^video\//i.test(typ) || typ === 'video/quicktime') return 'video';
      if (/^image\//i.test(typ) || /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(name)) return 'image';
      return '';
    }
    function useFile(file, persist) {
      if (!file) return;
      const kind = kindOf(file);
      if (!kind) { toast('Use a picture (JPG, PNG, WebP) or a video (MP4, MOV, WebM)', true); return; }
      dropUrl();
      objUrl = URL.createObjectURL(file);
      vid.pause(); vid.removeAttribute('src'); vid.load();
      if (pic) { pic.removeAttribute('src'); pic.hidden = true; }
      if (kind === 'video') {
        vid.src = objUrl;
        vid.muted = true; vid.loop = true;
        vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', '');
        const play = () => vid.play().catch(() => {});
        vid.oncanplay = play; play();
      } else if (pic) {
        pic.src = objUrl; pic.hidden = false;
      }
      paintMedia(true, file.name, kind);
      if (persist !== false) saveIdb(file).catch(() => toast('Loaded for this visit — this browser would not keep it after refresh', true));
    }
    function clearMedia() {
      vid.pause(); vid.removeAttribute('src'); vid.load();
      if (pic) { pic.removeAttribute('src'); pic.hidden = true; }
      dropUrl(); paintMedia(false);
      delIdb().catch(() => {});
    }
    paintStudioDeck = () => {
      const st = S.state, n = (st && st.now && st.now.now) || {};
      const art = $('#stdeckArt'), src = $('#stdeckSrc'), title = $('#stdeckTitle'), artist = $('#stdeckArtist');
      if (title) title.textContent = n.title || '—';
      if (artist) artist.textContent = n.artist || '';
      if (src) src.textContent = st && st.now && st.now.live ? 'LIVE' : (st && st.show ? 'SHOW · ' + st.show.name : 'AUTO DJ');
      if (art) art.style.backgroundImage = n.art ? `url(${window.DW_LR.abs(n.art)})` : '';
    };
    paintAdj();
    loadIdb().then(blob => {
      if (!blob) return;
      const type = blob.type || '';
      const video = /^video\//i.test(type) || type === 'video/quicktime' || !/^image\//i.test(type);
      const name = video ? ( /webm/i.test(type) ? 'deck.webm' : /quicktime|\/mov/i.test(type) ? 'deck.mov' : 'deck.mp4') : 'deck-pic';
      useFile(new File([blob], name, {type: type || (video ? 'video/mp4' : 'image/jpeg')}), false);
    }).catch(() => {});
    document.addEventListener('click', e => {
      const ft = e.target.closest('[data-dfit]');
      if (ft && ft.closest('.stdeck-fit')) { adj.fit = ft.dataset.dfit; paintAdj(); return; }
      if (e.target.closest('.stdeck-load')) { fileIn.click(); return; }
      if (e.target.closest('.stdeck-clear')) { clearMedia(); }
    });
    document.addEventListener('input', e => {
      const el = e.target.closest && e.target.closest('[data-dadj]');
      if (!el || el.tagName !== 'INPUT') return;
      adj[el.dataset.dadj] = +el.value;
      paintAdj();
    });
    fileIn.onchange = () => { const f = fileIn.files && fileIn.files[0]; fileIn.value = ''; if (f) useFile(f, true); };
  })();

  requestAnimationFrame(drawHead); start();
})();
