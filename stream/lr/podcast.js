/* JET LIFE RADIO — PODCAST MODE tab (under ON AIR STUDIO on the stream page).
   Real mics → per-host channel strips (gain · high-pass · noise gate · compressor · EQ/de-esser · limiter)
   → podcast mix → the On Air Studio AIR bus (so the studio's GO LIVE sends it: MediaRecorder → /ws/live-source),
   a local session recorder (LCD waveform + timer), AUTO-DETECT for plugged-in mics/headphones, and an AUTO-FIX watchdog. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dB = v => Math.pow(10, v / 20), toDb = v => v > 1e-6 ? 20 * Math.log10(v) : -90;
  const pad = n => String(Math.floor(n)).padStart(2, '0');
  const hms = s => `${pad(s / 3600)}:${pad((s % 3600) / 60)}:${pad(s % 60)}`;
  const LS = k => { try { return JSON.parse(localStorage.getItem('jlr.pod.' + k)); } catch (e) { return null; } };
  const SS = (k, v) => { try { localStorage.setItem('jlr.pod.' + k, JSON.stringify(v)); } catch (e) {} };
  const toast = t => (window.toastCR ? window.toastCR(t) : console.log('[podcast]', t));
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const CAN_SINK = !!(window.AudioContext && AudioContext.prototype.setSinkId) || !!(window.webkitAudioContext && webkitAudioContext.prototype.setSinkId);

  /* ---------- mic presets: STANDARD → PRO ---------- */
  // dsp: browser echo cancel / noise suppression / auto gain. gain = digital make-up in dB.
  const PRESETS = [
    {id: 'builtin', tier: 'STANDARD', n: 'Built-in mic', sub: 'Laptop · iPhone · iPad', dsp: true, gain: 0, hp: 100, gate: -50, comp: [-18, 2.5], eq: {low: -2, pres: 1.5, de: -2}, lim: -1,
      proc: [['High-pass', '100 Hz'], ['Noise gate', '-50 dB'], ['Compressor', '2.5:1'], ['EQ', 'low -2 · presence +1.5'], ['Limiter', '-1 dB']],
      note: 'Browser echo cancel, noise cut and auto gain stay <b>ON</b> so room echo and fan noise are handled.'},
    {id: 'usb', tier: 'STANDARD+', n: 'USB mic', sub: 'Blue Yeti · AT2020USB · Shure MV7', dsp: false, gain: 3, hp: 80, gate: -55, comp: [-20, 3], eq: {low: 0, pres: 2, de: -3}, lim: -1,
      proc: [['High-pass', '80 Hz'], ['Noise gate', '-55 dB'], ['Compressor', '3:1'], ['De-esser', '-3 dB @ 6.5 kHz'], ['Limiter', '-1 dB']],
      note: 'Set the mic to <b>cardioid</b> and speak 2–4 in away. Browser processing is <b>OFF</b> so the USB mic sounds like itself. MV7: keep its own gain around halfway.'},
    {id: 'dynamic', tier: 'ADVANCED', n: 'Dynamic XLR', sub: 'SM58 · SM7B · RE20 · PodMic', dsp: false, gain: 12, hp: 80, gate: -50, comp: [-22, 4], eq: {low: 1, pres: 3, de: -2}, lim: -1,
      proc: [['Make-up gain', '+12 dB'], ['High-pass', '80 Hz'], ['Noise gate', '-50 dB'], ['Compressor', '4:1'], ['Presence', '+3 dB @ 3 kHz'], ['Limiter', '-1 dB']],
      note: '<b>SM7B / RE20</b> are gain-hungry: add a Cloudlifter CL-1 / FetHead (+25 dB) or turn the interface gain up to ~55–60 dB. <b>SM58 / PodMic</b> usually work without one.'},
    {id: 'condenser', tier: 'ADVANCED', n: 'Condenser', sub: 'AT2020 · Rode NT1 · large-diaphragm', dsp: false, gain: 0, hp: 90, gate: -58, comp: [-20, 2.5], eq: {low: -1, pres: 1, de: -4}, lim: -1.5,
      proc: [['High-pass', '90 Hz'], ['Noise gate', '-58 dB'], ['Compressor', '2.5:1'], ['De-esser', '-4 dB @ 6.5 kHz'], ['Limiter', '-1.5 dB']],
      note: 'Turn on <b>48V phantom power</b> on the interface. Condensers hear the whole room, so treat the room or sit close with a pop filter.'},
    {id: 'interface', tier: 'PRO', n: 'Multi-mic interface', sub: 'Rodecaster · Focusrite 2i2/4i4 · GoXLR', dsp: false, gain: 0, hp: 75, gate: -60, comp: [-18, 2], eq: {low: 0, pres: 1, de: -2}, lim: -1, multi: true,
      proc: [['High-pass', '75 Hz'], ['Noise gate', '-60 dB'], ['Compressor', '2:1'], ['De-esser', '-2 dB @ 6.5 kHz'], ['Limiter', '-1 dB']],
      note: 'Light processing: the interface/Rodecaster/GoXLR already does the heavy lifting. Pick <b>IN 1–4</b> per host if the interface shows up as a multi-channel input (Safari usually gives stereo only).'},
  ];
  const PRE = id => PRESETS.find(p => p.id === id) || PRESETS[0];

  /* ---------- state ---------- */
  const mkCh = i => ({on: false, deviceId: '', input: 0, label: 'HOST ' + (i + 1), preset: 'builtin', trim: 0, mute: false, solo: false});
  const S = Object.assign({tab: 'studio', preset: 'builtin', hosts: 2, deviceId: '', sinkId: '', monitor: false, toAir: true, autofix: true, autodetect: true, session: '', ch: []}, LS('state') || {});
  S.ch = [0, 1, 2, 3].map(i => Object.assign(mkCh(i), (S.ch || [])[i] || {}));
  if (S.autodetect !== false) S.autodetect = true;
  const save = () => { const {tab, ...k} = S; SS('state', k); };

  let A = null;                       // shared studio audio graph (window.OA.A) once armed
  const P = {bus: null, dest: null, podAn: null, mon: null, splits: new Map(), streams: new Map(), ch: [null, null, null, null],
    wl: null, wlOk: false, devices: [], outputs: [], labels: {}, knownIn: new Set(), knownOut: new Set(), scannedOnce: false, permAsked: false, permPrompted: false, fixes: 0, log: []};

  /* ---------- worklet: noise gate + scrolling-waveform peaks (+ WAV capture) ---------- */
  const WORKLET = `class PodChan extends AudioWorkletProcessor{
  static get parameterDescriptors(){return[{name:'thr',defaultValue:-55,minValue:-90,maxValue:0},{name:'bypass',defaultValue:0}]}
  constructor(){super();this.env=0;this.g=1;this.hold=0;this.pk=0;this.cnt=0;this.hop=Math.round(sampleRate/50);this.cap=false;this.buf=[];this.n=0;
    this.port.onmessage=e=>{if(e.data==='cap-start'){this.cap=true}else if(e.data==='cap-stop'){this.cap=false;this.flush()}}}
  flush(){if(!this.n)return;const o=new Int16Array(this.n*2);let k=0;for(const b of this.buf){for(let i=0;i<b[0].length;i++){for(let c=0;c<2;c++){let s=b[c][i];s=s>1?1:s<-1?-1:s;o[k++]=s<0?s*32768:s*32767}}}
    this.port.postMessage({pcm:o.buffer},[o.buffer]);this.buf=[];this.n=0}
  process(I,O,P){const i=I[0],o=O[0];if(!o||!o.length)return true;const n=o[0].length;
    if(!i||!i.length){for(const c of o)c.fill(0);return true}
    const L=i[0],R=i.length>1?i[1]:i[0];const thr=Math.pow(10,P.thr[0]/20),by=P.bypass[0]>.5;
    const aA=Math.exp(-1/(0.003*sampleRate)),aR=Math.exp(-1/(0.06*sampleRate)),gO=Math.exp(-1/(0.004*sampleRate)),gC=Math.exp(-1/(0.12*sampleRate)),floor=0.03;
    for(let k=0;k<n;k++){const l=L[k],r=R[k],x=Math.max(Math.abs(l),Math.abs(r));
      this.env=x>this.env?aA*this.env+(1-aA)*x:aR*this.env+(1-aR)*x;
      if(this.env>thr)this.hold=Math.round(0.15*sampleRate);else if(this.hold>0)this.hold--;
      const tgt=by?1:(this.hold>0?1:floor);this.g=tgt>this.g?gO*this.g+(1-gO)*tgt:gC*this.g+(1-gC)*tgt;
      for(let c=0;c<o.length;c++){const s=(i.length>1?i[c]:L)[k]*this.g;o[c][k]=s;const a=Math.abs(s);if(a>this.pk)this.pk=a}
      if(++this.cnt>=this.hop){this.port.postMessage({pk:this.pk,gate:this.g});this.pk=0;this.cnt=0}}
    if(this.cap){const c0=new Float32Array(o[0]),c1=new Float32Array(o.length>1?o[1]:o[0]);this.buf.push([c0,c1]);this.n+=n;if(this.n>=sampleRate)this.flush()}
    return true}}
registerProcessor('pod-chan',PodChan);`;

  /* ---------- audio: hook into the studio graph ---------- */
  async function audio() {
    const OA = window.OA; if (!OA) throw new Error('On Air Studio audio not loaded');
    await OA.build(); A = OA.A;
    if (A.ctx.state !== 'running') { try { await Promise.race([A.ctx.resume(), new Promise(r => setTimeout(r, 2000))]); } catch (e) {} }
    if (!P.bus) {
      const ctx = A.ctx;
      P.bus = ctx.createGain();                       // podcast mix (post channel strips)
      P.lim = ctx.createDynamicsCompressor(); P.lim.threshold.value = -1; P.lim.knee.value = 0; P.lim.ratio.value = 20; P.lim.attack.value = .002; P.lim.release.value = .1;
      P.bus.connect(P.lim);
      P.air = ctx.createGain(); P.air.gain.value = S.toAir ? 1 : 0; P.lim.connect(P.air).connect(A.air);   // → studio AIR bus → GO LIVE
      P.dest = ctx.createMediaStreamDestination(); P.dest.channelCount = 2; P.lim.connect(P.dest);          // → local recorder
      try { const ko = ctx.createOscillator(); ko.frequency.value = 30; const kg = ctx.createGain(); kg.gain.value = 0.0003; ko.connect(kg).connect(P.dest); ko.start(); } catch (e) {}
      P.mon = ctx.createGain(); P.mon.gain.value = 0; P.lim.connect(P.mon).connect(A.mon);       // → headphones (studio monitor out)
      P.soloBus = ctx.createGain(); P.soloBus.gain.value = 0; P.soloBus.connect(A.mon);          // solo: only soloed hosts in the headphones
      P.podAn = ctx.createAnalyser(); P.podAn.fftSize = 1024; P.lim.connect(P.podAn);
      try { await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], {type: 'application/javascript'}))); P.wlOk = true; }
      catch (e) { P.wlOk = false; }
      if (CAN_SINK && S.sinkId && ctx.setSinkId) ctx.setSinkId(S.sinkId).catch(() => {});
      ctx.addEventListener('statechange', () => { if (S.autofix && ctx.state !== 'running' && ctx.state !== 'closed' && anyOn()) fixResume('Audio engine went ' + ctx.state); });
    }
    return A;
  }
  const anyOn = () => S.ch.slice(0, S.hosts).some(c => c.on);

  /* ---------- devices ---------- */
  const REAL = d => d && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications';
  const niceName = (d, fallback) => {
    const raw = (typeof d === 'string' ? d : (d && d.label) || '') || '';
    return raw.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').replace(/\s*\([^)]{0,8}\)\s*$/, '').trim() || fallback || 'Microphone';
  };
  function isBuiltinInput(d) {
    const L = ((d && d.label) || '').toLowerCase();
    if (!L) return false;
    if (/yeti|mv7|at2020|usb|focusrite|scarlett|rodecaster|goxlr|volt|audient|motu|interface/.test(L)) return false;
    return /default|communications|built-?in|internal mic|macbook|iphone microphone|ipad microphone|cmos mic|realtek/.test(L);
  }
  function isHeadphoneOut(d) {
    const L = ((d && d.label) || '').toLowerCase();
    if (/headphone|headset|airpods|air pods|earphone|earbuds?|\bbuds\b|beats|sony wh|bose |dac\b|usb audio|scarlett|focusrite|rodecaster|goxlr|volt\b|audient|\bmotu\b/.test(L)) return true;
    if (/macbook|built-?in|internal|speaker|hdmi|displayport|\btv\b|nvidia|realtek|monitor speaker/.test(L) && !/headphone/.test(L)) return false;
    return !!L;
  }
  function guessPreset(label, chCount) {
    const L = (label || '').toLowerCase();
    if (/airpods|air pods|headset|earbuds?|headphone|\bbuds\b|beats( |$)|galaxy buds/.test(L)) return 'builtin';
    if (/focusrite|scarlett|rodecaster|rode.?caster|goxlr|go-?xlr|volt\b|audient|\bmotu\b|presonus|steinberg|ur-?22|ur-?44|clarett|apollo|behringer umc|zoom p|\b4i4\b|\b2i2\b|interface/.test(L) || (chCount && chCount > 2)) return 'interface';
    if (/\b(sm58|sm7b|sm7d|re20|podmic|sm57)\b/.test(L) && !/usb/.test(L)) return 'dynamic';
    if (/\b(nt1|c414|u87|condenser)\b/.test(L) && !/usb/.test(L)) return 'condenser';
    if (/yeti|at2020|mv7|quadcast|snowball|nt-?usb|usb mic|blue yeti/.test(L)) return 'usb';
    if (isBuiltinInput({label: label})) return 'builtin';
    return 'usb'; // unknown physical input → USB
  }
  function hostIsBuiltin(c) {
    if (!c || !c.deviceId) return true;
    const d = P.devices.find(x => x.deviceId === c.deviceId);
    if (!d) return true;
    return isBuiltinInput(d) || guessPreset(d.label) === 'builtin';
  }
  async function listDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return P.devices;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      P.devices = all.filter(d => d.kind === 'audioinput');
      P.outputs = all.filter(d => d.kind === 'audiooutput');
      P.devices.concat(P.outputs).forEach(d => { if (d.deviceId && d.label) P.labels[d.deviceId] = d.label; });
    } catch (e) {}
    return P.devices;
  }
  async function ensureNamedDevices() {
    if (P.devices.some(d => d.label) || P.outputs.some(d => d.label)) return true;
    let state = '';
    try { const perm = await navigator.permissions.query({name: 'microphone'}); state = perm.state; } catch (e) {}
    if (state === 'granted' || P.permAsked) {
      try { const s = await navigator.mediaDevices.getUserMedia({audio: true}); s.getTracks().forEach(t => t.stop()); P.permAsked = true; await listDevices(); return P.devices.some(d => d.label); } catch (e) {}
    }
    if (!P.permPrompted) {
      P.permPrompted = true;
      log('Allow mic access so I can name what is plugged in', 'warn');
      toast('Allow mic access — then I can auto-detect your mics');
      const b = $('#podPermit'); if (b) b.classList.add('pod-permit-need');
      const n = $('#podPerm'); if (n) n.hidden = false;
    }
    return false;
  }
  function pickHostForInput() {
    if (hostIsBuiltin(S.ch[0])) return 0;
    for (let i = 0; i < S.hosts; i++) { if (hostIsBuiltin(S.ch[i]) || !S.ch[i].deviceId) return i; }
    if (S.hosts < 4) { S.hosts += 1; return S.hosts - 1; }
    return -1;
  }
  async function onNewInput(d, opt) {
    opt = opt || {};
    const name = niceName(d);
    const i = pickHostForInput();
    if (i < 0) { const m = 'Detected: ' + name + ' — all 4 host channels are in use'; log(m, 'warn'); if (!opt.quiet) toast(m); return; }
    const c = S.ch[i], preset = guessPreset(d.label);
    c.deviceId = d.deviceId; c.preset = preset; c.input = 0;
    if (i === 0) S.preset = preset;
    save();
    let chN = 1;
    const verb = opt.quiet ? 'Found' : 'Detected';
    let msg = verb + ': ' + name + ' → HOST ' + (i + 1) + ' · ' + PRE(preset).n;
    try {
      if (preset === 'interface' || /focusrite|scarlett|rodecaster|goxlr|volt|audient|motu/.test((d.label || '').toLowerCase())) {
        if (c.on) { await connectInput(i); chN = (P.ch[i] && P.ch[i].ent && P.ch[i].ent.channels) || 1; }
        else {
          try {
            const st = await navigator.mediaDevices.getUserMedia({audio: {deviceId: {exact: d.deviceId}, channelCount: {ideal: 4}, echoCancellation: false, noiseSuppression: false, autoGainControl: false}});
            chN = st.getAudioTracks()[0]?.getSettings?.().channelCount || 1;
            st.getTracks().forEach(t => t.stop());
          } catch (e) { chN = 1; }
        }
        if (chN > 1) {
          const n = Math.min(chN, 4);
          if (S.hosts < n) S.hosts = n;
          for (let k = 0; k < n; k++) {
            const h = S.ch[k];
            if (k === i || hostIsBuiltin(h) || !h.deviceId || h.deviceId === d.deviceId) {
              h.deviceId = d.deviceId; h.preset = 'interface'; h.input = k;
            }
          }
          save();
          msg = verb + ': ' + name + ' (' + chN + ' ch) → HOST 1–' + n + ' on IN 1–' + n + ' · ' + PRE('interface').n;
        }
      } else if (c.on) { await connectInput(i); }
    } catch (e) { log('Could not open ' + name + ': ' + (e.name || e.message), 'warn'); }
    applyPreset(i); routeStrip();
    log(msg, 'ok'); toast(msg);
    renderAll();
  }
  async function onGoneInput(id) {
    const name = niceName(P.labels[id], 'mic');
    log('Unplugged: ' + name, 'warn'); toast('Unplugged: ' + name);
    let used = false;
    for (let i = 0; i < 4; i++) {
      const c = S.ch[i]; if (c.deviceId !== id) continue;
      c.deviceId = ''; c.preset = 'builtin'; c.input = 0; used = used || c.on;
    }
    if (S.deviceId === id) S.deviceId = '';
    save(); renderAll();
    if (used && (S.autofix || S.autodetect)) await fixDevice('Unplugged: ' + name);
  }
  async function setMonitorSink(id, label, opt) {
    opt = opt || {};
    S.sinkId = id || ''; save();
    const name = niceName(label, 'Default speakers');
    if (!CAN_SINK) {
      if (!opt.quiet && label) log('Headphones detected (' + name + ') — this browser cannot pick an output (no setSinkId). Use the system sound output.', 'warn');
      return false;
    }
    try { await audio(); } catch (e) { return false; }
    if (!A || !A.ctx.setSinkId) return false;
    try {
      await A.ctx.setSinkId(id || '');
      const msg = 'Monitor → ' + name;
      log(msg, 'ok'); if (!opt.quiet) toast(msg);
      if (id && !S.monitor) { S.monitor = true; routeStrip(); }
      renderSwitches(); renderDevices();
      return true;
    } catch (e) { log('Could not switch monitor to ' + name + ': ' + (e.message || e.name), 'warn'); return false; }
  }
  async function onNewOutput(d, opt) {
    opt = opt || {};
    if (!isHeadphoneOut(d)) { log('New output: ' + niceName(d) + ' (left as system default)', ''); return; }
    await setMonitorSink(d.deviceId, d.label, opt);
  }
  async function scanDevices(reason) {
    if (P.scanning) { P.scanAgain = reason || 'scan'; return; }
    P.scanning = true;
    try {
      await listDevices();
      if (!P.devices.some(d => d.label) && !P.outputs.some(d => d.label)) await ensureNamedDevices();
      renderDevices();
      const ins = P.devices.filter(REAL), outs = P.outputs.filter(REAL);
      const first = !P.scannedOnce;
      const quiet = first && (reason === 'load' || reason === 'tab');
      for (const d of ins) {
        if (P.knownIn.has(d.deviceId)) continue;
        P.knownIn.add(d.deviceId);
        if (!d.label || isBuiltinInput(d)) continue;
        if (S.autodetect) await onNewInput(d, {quiet: quiet});
      }
      for (const id of [...P.knownIn]) {
        if (ins.some(d => d.deviceId === id)) continue;
        P.knownIn.delete(id);
        await onGoneInput(id);
      }
      for (const d of outs) {
        if (P.knownOut.has(d.deviceId)) continue;
        P.knownOut.add(d.deviceId);
        if (!d.label) continue;
        if (S.autodetect && !first) await onNewOutput(d, {quiet: false});
        else if (S.autodetect && first && isHeadphoneOut(d) && /headphone|headset|airpods/.test((d.label || '').toLowerCase()) && !S.sinkId)
          await setMonitorSink(d.deviceId, d.label, {quiet: true});
      }
      if (S.sinkId && !P.outputs.some(d => d.deviceId === S.sinkId)) {
        const name = niceName(P.labels[S.sinkId], 'headphones');
        log('Headphones unplugged: ' + name + ' → default output', 'warn');
        await setMonitorSink('', 'Default speakers', {quiet: false});
      }
      if (reason === 'enable' && S.autodetect) {
        for (const d of ins) {
          if (!d.label || isBuiltinInput(d)) continue;
          if (!S.ch.some(c => c.deviceId === d.deviceId)) await onNewInput(d, {quiet: false});
        }
      }
      P.scannedOnce = true;
    } finally {
      P.scanning = false;
      if (P.scanAgain) { const r = P.scanAgain; P.scanAgain = null; scheduleScan(r); }
    }
  }
  let scanT = 0;
  function scheduleScan(reason) { clearTimeout(scanT); scanT = setTimeout(() => scanDevices(reason || 'scan'), 200); }

  function devConstraints(c) {
    const p = PRE(c.preset); const a = {echoCancellation: p.dsp, noiseSuppression: p.dsp, autoGainControl: p.dsp};
    if (!p.dsp && p.multi) a.channelCount = {ideal: 4};
    const id = c.deviceId || S.deviceId; if (id) a.deviceId = {exact: id};
    return {audio: a};
  }
  async function openStream(c) {
    const cons = devConstraints(c), key = JSON.stringify(cons);
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia(cons); }
    catch (e) {
      if (cons.audio.deviceId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) { delete cons.audio.deviceId; stream = await navigator.mediaDevices.getUserMedia(cons); }
      else throw e;
    }
    const tid = stream.getAudioTracks()[0]?.getSettings?.().deviceId || key;
    for (const e of P.streams.values()) {   // same physical input already open → share it
      if (e.devKey === tid && e.stream.getAudioTracks().some(t => t.readyState === 'live')) { stream.getTracks().forEach(t => t.stop()); e.refs++; return e; } }
    const ent = {key, devKey: tid, stream, refs: 1, node: null, split: null};
    ent.node = A.ctx.createMediaStreamSource(stream);
    const n = stream.getAudioTracks()[0]?.getSettings?.().channelCount || 1; ent.channels = n;
    if (n > 1) { ent.split = A.ctx.createChannelSplitter(Math.min(n, 4)); ent.node.connect(ent.split); }
    stream.getAudioTracks().forEach(t => { t.onended = () => { if (S.autofix) fixDevice('Input unplugged / ended: ' + (t.label || 'mic')); }; t.onmute = () => { ent.muted = true; }; t.onunmute = () => { ent.muted = false; }; });
    P.streams.set(ent, ent);
    P.permAsked = true; await listDevices(); renderDevices();
    return ent;
  }
  function releaseStream(ent) { if (!ent) return; ent.refs--; if (ent.refs > 0) return;
    try { ent.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); ent.node.disconnect(); ent.split && ent.split.disconnect(); } catch (e) {}
    P.streams.delete(ent); }

  /* ---------- channel strips ---------- */
  function buildStrip(i) {
    const ctx = A.ctx, c = S.ch[i], p = PRE(c.preset);
    const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const bq = (type, f, q, gain) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q != null) n.Q.value = q; if (gain != null) n.gain.value = gain; return n; };
    const s = {in: g(1), trim: g(dB(p.gain + c.trim)), hp: bq('highpass', p.hp, .707),
      comp: ctx.createDynamicsCompressor(), low: bq('lowshelf', 180, null, p.eq.low), pres: bq('peaking', 3000, .9, p.eq.pres), de: bq('peaking', 6500, 1.6, p.eq.de),
      lim: ctx.createDynamicsCompressor(), fader: g(1), mon: g(1), pre: ctx.createAnalyser(), post: ctx.createAnalyser(), peaks: []};
    s.comp.knee.value = 6; s.comp.attack.value = .006; s.comp.release.value = .15;
    s.lim.threshold.value = p.lim; s.lim.knee.value = 0; s.lim.ratio.value = 20; s.lim.attack.value = .001; s.lim.release.value = .08;
    s.pre.fftSize = s.post.fftSize = 1024;
    if (P.wlOk) { try { s.gate = new AudioWorkletNode(ctx, 'pod-chan', {numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2]});
      s.gate.port.onmessage = e => { if (e.data.pk != null) { s.peaks.push(e.data.pk); if (s.peaks.length > 400) s.peaks.shift(); s.gateG = e.data.gate; }
        }; } catch (e) { s.gate = g(1); } }
    else s.gate = g(1);
    s.in.connect(s.pre); s.in.connect(s.trim).connect(s.hp).connect(s.gate).connect(s.comp).connect(s.low).connect(s.pres).connect(s.de).connect(s.lim).connect(s.post);
    s.lim.connect(s.fader).connect(P.bus);
    s.lim.connect(s.mon).connect(P.soloBus);
    return s;
  }
  function applyPreset(i) {
    const s = P.ch[i]; const c = S.ch[i], p = PRE(c.preset); if (!s) return; const t = A.ctx.currentTime;
    s.trim.gain.setTargetAtTime(dB(p.gain + c.trim), t, .03);
    s.hp.frequency.setTargetAtTime(p.hp, t, .03);
    s.comp.threshold.value = p.comp[0]; s.comp.ratio.value = p.comp[1];
    s.low.gain.setTargetAtTime(p.eq.low, t, .03); s.pres.gain.setTargetAtTime(p.eq.pres, t, .03); s.de.gain.setTargetAtTime(p.eq.de, t, .03);
    s.lim.threshold.value = p.lim;
    if (s.gate.parameters) s.gate.parameters.get('thr').setTargetAtTime(p.gate, t, .03);
  }
  function routeStrip() {   // mute (to air + recording) / solo (headphones only)
    if (!P.bus) return; const t = A.ctx.currentTime;
    const anySolo = S.ch.slice(0, S.hosts).some(x => x.solo && x.on);
    for (let i = 0; i < 4; i++) { const s = P.ch[i], c = S.ch[i]; if (!s) continue;
      s.fader.gain.setTargetAtTime(c.mute ? 0 : 1, t, .01);
      s.mon.gain.setTargetAtTime(c.solo && !c.mute ? 1 : 0, t, .01); }
    P.mon.gain.setTargetAtTime(S.monitor && !anySolo ? 1 : 0, t, .02);
    P.soloBus.gain.setTargetAtTime(S.monitor && anySolo ? 1 : 0, t, .02);
  }
  async function connectInput(i) {
    const s = P.ch[i], c = S.ch[i];
    const ent = await openStream(c);          // open first so a shared input is never stopped mid-switch
    if (s.src) { try { s.src.disconnect(s.in); } catch (e) {} }
    if (s.ent) releaseStream(s.ent);
    s.ent = ent;
    const src = ent.split ? ent.split : ent.node; s.src = src; s.srcIdx = ent.split ? Math.min(c.input, ent.channels - 1) : 0;
    if (ent.split) src.connect(s.in, s.srcIdx); else src.connect(s.in);
    s.track = ent.stream.getAudioTracks()[0];
  }
  async function chOn(i, on) {
    const c = S.ch[i];
    if (on) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('This browser cannot open a microphone'); return; }
      try { await audio(); if (!P.ch[i]) P.ch[i] = buildStrip(i); await connectInput(i); c.on = true; applyPreset(i); routeStrip();
        log(`HOST ${i + 1} mic on · ${PRE(c.preset).n}`); }
      catch (e) { c.on = false; const why = e && e.name === 'NotAllowedError' ? 'Microphone blocked — allow mic access for this site' : 'Could not open the mic: ' + (e.message || e.name); toast(why); log(why, 'warn'); }
    } else {
      c.on = false; const s = P.ch[i];
      if (s) { try { s.src && s.src.disconnect(s.in); } catch (e) {} releaseStream(s.ent); s.ent = null; s.src = null; }
      log(`HOST ${i + 1} mic off`);
    }
    save(); renderChannels();
  }

  /* ---------- status log (LCD) ---------- */
  function log(msg, kind) {
    const t = new Date(); const ts = `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
    P.log.push({ts, msg, kind: kind || ''}); if (P.log.length > 40) P.log.shift(); renderLog();
  }
  function renderLog() {
    const el = $('#podLog'); if (!el) return;
    el.innerHTML = P.log.length ? P.log.slice(-8).map(l => `<div class="pod-log-l ${l.kind}"><span>${l.ts}</span>${esc(l.msg)}</div>`).join('') : '<div class="pod-log-l dim"><span>--:--:--</span>AUTO-FIX standing by</div>';
    el.scrollTop = el.scrollHeight;
  }

  /* ---------- tabs (STUDIO | PODCAST MODE) ---------- */
  function setTab(t, push) {
    S.tab = t === 'podcast' ? 'podcast' : 'studio';
    const sec = $('#p-onair'); sec.classList.toggle('pod-on', S.tab === 'podcast');
    $$('#oaTabs [data-oatab]').forEach(b => { const on = b.dataset.oatab === S.tab; b.classList.toggle('lit', on); b.setAttribute('aria-selected', on); });
    $$('nav a[data-podgo]').forEach(a => { const on = S.tab === 'podcast' && $('#p-onair').classList.contains('on'); a.classList.toggle('on', on); a.querySelector('.led').classList.toggle('on', on); });
    if (S.tab === 'podcast') { renderAll(); scheduleScan('tab'); }
  }
  $$('#oaTabs [data-oatab]').forEach(b => b.onclick = () => setTab(b.dataset.oatab));
  $$('nav a[data-podgo]').forEach(a => a.addEventListener('click', () => setTimeout(() => { if (!$('#p-onair').classList.contains('on')) location.hash = 'onair'; setTab('podcast'); }, 0)));
  $$('nav a:not([data-podgo])').forEach(a => a.addEventListener('click', () => setTimeout(() => setTab(a.dataset.p === 'onair' ? 'studio' : S.tab), 0)));
  addEventListener('hashchange', () => setTimeout(() => setTab(S.tab), 0));

  /* ---------- RECORD (local session) ---------- */
  const R = {rec: null, chunks: [], on: false, t0: 0, paused: 0, mime: '', wav: null, url: '', blob: null, name: ''};
  const MIME_PREF = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];
  const extOf = m => /ogg/.test(m) ? 'ogg' : /mp4/.test(m) ? 'm4a' : 'webm';
  function sessName() { const v = ($('#podSess').value || '').trim(); const d = new Date(); return (v || 'Jet Life Podcast') + ' ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + pad(d.getMinutes()); }
  async function recStart() {
    try { await audio(); } catch (e) { return toast(e.message); }
    if (!window.MediaRecorder) { toast('This browser cannot record (MediaRecorder missing)'); return; }
    R.mime = MIME_PREF.find(t => MediaRecorder.isTypeSupported(t)) || '';
    try { R.rec = new MediaRecorder(P.dest.stream, R.mime ? {mimeType: R.mime, audioBitsPerSecond: 192000} : undefined); } catch (e) { return toast('Recorder failed: ' + e.message); }
    R.chunks = []; R.mime = R.rec.mimeType || R.mime; R.name = sessName();
    R.rec.ondataavailable = e => { if (e.data && e.data.size) R.chunks.push(e.data); };
    R.rec.onstop = () => recDone();
    R.rec.start(1000); R.on = true; R.t0 = Date.now(); R.paused = 0;
    log('● REC started · ' + R.name);
    renderRec();
  }
  function recStop() { if (!R.on) return; R.on = false; R.paused += Date.now() - R.t0; try { R.rec.stop(); } catch (e) { recDone(); } renderRec(); }
  function recDone() {
    R.blob = new Blob(R.chunks, {type: R.mime || 'audio/webm'}); if (R.url) URL.revokeObjectURL(R.url); R.url = URL.createObjectURL(R.blob);
    const secs = R.paused / 1000; const mb = R.blob.size / 1048576; log(`■ REC saved · ${hms(secs)} · ${mb < 1 ? (R.blob.size / 1024).toFixed(0) + ' KB' : mb.toFixed(1) + ' MB'} ${extOf(R.mime)}`);
    renderRec();
  }
  function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
  async function wavDownload() {
    if (!R.blob) return; const btn = $('#podWav'); btn.disabled = true; btn.textContent = 'Building WAV…';
    try { await audio(); const ab = await R.blob.arrayBuffer(); const buf = await A.ctx.decodeAudioData(ab.slice(0));
      download(encodeWav(buf), R.name + '.wav'); log('WAV downloaded'); }
    catch (e) { toast('WAV conversion is not supported here — use the ' + extOf(R.mime).toUpperCase() + ' download'); }
    btn.disabled = false; btn.textContent = '⤓ WAV';
  }
  function encodeWav(buf) {
    const ch = Math.min(2, buf.numberOfChannels), n = buf.length, sr = buf.sampleRate, bps = 2, bytes = n * ch * bps;
    const ab = new ArrayBuffer(44 + bytes), v = new DataView(ab); let o = 0;
    const ws = s => { for (let i = 0; i < s.length; i++) v.setUint8(o++, s.charCodeAt(i)); };
    ws('RIFF'); v.setUint32(o, 36 + bytes, true); o += 4; ws('WAVE'); ws('fmt '); v.setUint32(o, 16, true); o += 4; v.setUint16(o, 1, true); o += 2; v.setUint16(o, ch, true); o += 2;
    v.setUint32(o, sr, true); o += 4; v.setUint32(o, sr * ch * bps, true); o += 4; v.setUint16(o, ch * bps, true); o += 2; v.setUint16(o, 16, true); o += 2; ws('data'); v.setUint32(o, bytes, true); o += 4;
    const d = []; for (let c = 0; c < ch; c++) d.push(buf.getChannelData(c));
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { let s = d[c][i]; s = s > 1 ? 1 : s < -1 ? -1 : s; v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true); o += 2; }
    return new Blob([ab], {type: 'audio/wav'});
  }

  /* ---------- AUTO-FIX watchdog ---------- */
  const W = {silenceSince: 0, clipSince: 0, lastCtxT: 0, lastWall: 0, liveWas: false, liveLostAt: 0, busy: false, lastFix: 0};
  const peak = an => { if (!an) return 0; const b = W.buf || (W.buf = new Float32Array(1024)); an.getFloatTimeDomainData(b); let p = 0; for (let i = 0; i < b.length; i++) { const x = Math.abs(b[i]); if (x > p) p = x; } return p; };
  async function fixResume(why) {
    if (!A) return; try { await Promise.race([A.ctx.resume(), new Promise(r => setTimeout(r, 2000))]); } catch (e) {}
    P.fixes++; log(`${why} → ${A.ctx.state === 'running' ? 'resumed ✓' : 'still ' + A.ctx.state + ' (tap the screen)'}`, A.ctx.state === 'running' ? 'ok' : 'warn');
  }
  async function fixDevice(why) {
    if (W.busy) return; W.busy = true;
    try { await listDevices();
      for (let i = 0; i < S.hosts; i++) { const c = S.ch[i], s = P.ch[i]; if (!c.on || !s) continue;
        const live = s.track && s.track.readyState === 'live';
        if (live) continue;
        const id = c.deviceId || S.deviceId; if (id && !P.devices.some(d => d.deviceId === id)) { c.deviceId = ''; log(`Saved input for HOST ${i + 1} is gone → using default input`, 'warn'); }
        if (s.ent) { const dead = s.ent; dead.refs = 1; releaseStream(dead); s.ent = null; }
        try { await connectInput(i); applyPreset(i); routeStrip(); P.fixes++; log(`${why} → HOST ${i + 1} reconnected ✓`, 'ok'); }
        catch (e) { log(`${why} → HOST ${i + 1} could not reconnect (${e.name || e.message})`, 'warn'); }
      }
      renderDevices(); renderChannels();
    } finally { W.busy = false; }
  }
  function fixClip(i, db) {
    const c = S.ch[i]; if (c.trim <= -18) return; c.trim = Math.max(-18, c.trim - 3); applyPreset(i); save(); renderChannels();
    P.fixes++; log(`Clipping on HOST ${i + 1} (${db.toFixed(1)} dB) → gain backed off 3 dB (trim ${c.trim} dB)`, 'warn');
  }
  function watch() {
    const on = S.autofix, now = Date.now();
    const vis = $('#podPane') && !$('#podPane').hidden;
    if (A) {
      // 1) audio engine asleep
      if (on && A.ctx.state !== 'running' && A.ctx.state !== 'closed' && (anyOn() || R.on) && now - W.lastFix > 3000) { W.lastFix = now; fixResume('Audio engine ' + A.ctx.state); }
      // 2) stalled audio clock (dropouts / lag)
      if (W.lastWall) { const dtA = A.ctx.currentTime - W.lastCtxT, dtW = (now - W.lastWall) / 1000;
        if (on && dtW > 0.8 && dtW < 10 && dtA < dtW * 0.3 && (anyOn() || R.on) && now - W.lastFix > 5000) { W.lastFix = now; P.fixes++; log(`Audio clock stalled (${dtA.toFixed(2)} s in ${dtW.toFixed(1)} s) → resuming engine`, 'warn'); A.ctx.resume().catch(() => {}); } }
      W.lastCtxT = A.ctx.currentTime; W.lastWall = now;
      // 3) per-channel: device ended, silence, clipping
      let anyLive = false;
      for (let i = 0; i < S.hosts; i++) { const c = S.ch[i], s = P.ch[i]; if (!c.on || !s) continue;
        if (s.track && s.track.readyState !== 'live') { if (on && now - W.lastFix > 4000) { W.lastFix = now; fixDevice('Mic input stopped'); } continue; }
        anyLive = true;
        const pre = toDb(peak(s.pre)), post = toDb(peak(s.post));
        if (on && post > -0.3) { s.clipN = (s.clipN || 0) + 1; if (s.clipN >= 4 && now - (s.clipFix || 0) > 4000) { s.clipFix = now; s.clipN = 0; fixClip(i, post); } } else s.clipN = 0;
        if (!c.mute && pre < -85) { s.sil = s.sil || now; if (on && now - s.sil > 10000 && now - (s.silFix || 0) > 30000) { s.silFix = now;
            if (s.track.muted) { fixDevice(`HOST ${i + 1} input muted by the system`); } else log(`HOST ${i + 1} silent for 10 s — check the mic gain / mute / cable`, 'warn'); } }
        else s.sil = 0;
      }
    }
    // 4) stream (GO LIVE) connection dropped / lagging
    const OA = window.OA; if (OA) { const m = OA.S.mode, L = OA.L || {};
      if (m === 'live') { W.liveWas = true; W.liveLostAt = 0;
        if (on && L.lastData && now - L.lastData > 4000 && now - (W.lagLog || 0) > 10000) { W.lagLog = now; P.fixes++; log(`Stream audio lagging (${((now - L.lastData) / 1000).toFixed(1)} s since last packet) → resumed audio engine`, 'warn'); A && A.ctx.resume().catch(() => {}); } }
      else if (W.liveWas && m !== 'connecting') { W.liveWas = false; W.liveLostAt = now; if (on) log('Stream connection dropped — press GO LIVE to go back on air', 'warn'); }
    }
    setTimeout(watch, 500);
  }

  /* ---------- LCD scrolling waveform ---------- */
  const wave = {cols: [], last: 0};
  function drawWave() {
    const cv = $('#podWave'); if (!cv || !cv.offsetParent) return requestAnimationFrame(drawWave);
    const dpr = Math.min(2, devicePixelRatio || 1), Wd = cv.clientWidth, Hd = cv.clientHeight;
    if (cv.width !== Math.round(Wd * dpr)) { cv.width = Math.round(Wd * dpr); cv.height = Math.round(Hd * dpr); }
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    // new column every 40 ms
    const now = performance.now();
    if (now - wave.last >= 40) { wave.last = now; let p = 0;
      P.ch.forEach(s => { if (s) s.peaks.length = 0; });
      if (P.podAn) p = peak(P.podAn);
      wave.cols.push(p); }
    const colW = 3, max = Math.ceil(Wd / colW); if (wave.cols.length > max) wave.cols.splice(0, wave.cols.length - max);
    x.clearRect(0, 0, Wd, Hd);
    // LCD grid
    x.fillStyle = 'rgba(92,219,255,.05)'; for (let gx = 0; gx < Wd; gx += 24) x.fillRect(gx, 0, 1, Hd); for (let gy = 0; gy < Hd; gy += 16) x.fillRect(0, gy, Wd, 1);
    const mid = Hd / 2; x.fillStyle = 'rgba(92,219,255,.25)'; x.fillRect(0, mid, Wd, 1);
    for (let i = 0; i < wave.cols.length; i++) { const v = wave.cols[i], db = toDb(v); const h = Math.max(1, Math.min(1, (db + 60) / 60) * (mid - 4));
      const px = Wd - (wave.cols.length - i) * colW; const hot = db > -3, warm = db > -12;
      x.fillStyle = hot ? '#ff4a3a' : warm ? '#ffb028' : '#5CDBFF'; x.shadowColor = x.fillStyle; x.shadowBlur = 4;
      x.fillRect(px, mid - h, colW - 1, h * 2); }
    x.shadowBlur = 0;
    if (R.on) { x.fillStyle = '#ff3b30'; x.beginPath(); x.arc(14, 14, 5, 0, Math.PI * 2); x.fill(); x.font = '700 11px Rajdhani, sans-serif'; x.fillText('REC', 24, 18); }
    requestAnimationFrame(drawWave);
  }

  /* ---------- meters ---------- */
  const mh = {};
  function drawMeters() {
    for (let i = 0; i < 4; i++) { const cv = $('#podM' + i); if (!cv || !cv.offsetParent) continue;
      const dpr = Math.min(2, devicePixelRatio || 1); const Wd = cv.clientWidth, Hd = cv.clientHeight;
      if (cv.width !== Math.round(Wd * dpr)) { cv.width = Math.round(Wd * dpr); cv.height = Math.round(Hd * dpr); }
      const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, Wd, Hd);
      const s = P.ch[i], c = S.ch[i]; const v = s && c.on ? toDb(peak(s.post)) : -90;
      const segs = 24, now = performance.now(); const h = mh[i] || (mh[i] = {v: -60, t: 0}); if (v >= h.v || now - h.t > 1200) { h.v = v; h.t = now; }
      for (let k = 0; k < segs; k++) { const db = -60 + (k + 1) * (60 / segs), y = Hd - (k + 1) * (Hd / segs), lit = v >= db - 60 / segs;
        x.fillStyle = db > -3 ? (lit ? '#ff3b30' : '#3a0d0b') : db > -12 ? (lit ? '#ffb028' : '#3a2a08') : (lit ? '#3cff6e' : '#0b2a12'); x.fillRect(2, y + 1, Wd - 4, Hd / segs - 2); }
      const hy = Hd - ((Math.max(-60, h.v) + 60) / 60) * Hd; if (h.v > -59) { x.fillStyle = '#fff'; x.fillRect(2, hy, Wd - 4, 2); }
      const t = $('#podMv' + i); if (t) t.textContent = v < -59 ? '-∞' : v.toFixed(0);
      const gr = $('#podGr' + i); if (gr && s) gr.textContent = s.comp.reduction ? s.comp.reduction.toFixed(0) : '0';
    }
    const pm = $('#podMixV'); if (pm) { const v = P.podAn ? toDb(peak(P.podAn)) : -90; pm.textContent = v < -59 ? '-∞' : v.toFixed(1) + ' dB'; }
    requestAnimationFrame(drawMeters);
  }

  /* ---------- render ---------- */
  function optDevices(sel) {
    const opts = ['<option value="">Default input</option>'].concat(P.devices.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === sel ? 'selected' : ''}>${esc(d.label || 'Microphone ' + (i + 1))}</option>`));
    return opts.join('');
  }
  function renderDevices() {
    const m = $('#podDev'); if (m) { m.innerHTML = optDevices(S.deviceId); }
    for (let i = 0; i < 4; i++) { const s = $('#podChDev' + i); if (s) s.innerHTML = '<option value="">Main input</option>' + P.devices.map((d, k) => `<option value="${esc(d.deviceId)}" ${d.deviceId === S.ch[i].deviceId ? 'selected' : ''}>${esc((d.label || 'Mic ' + (k + 1)).slice(0, 28))}</option>`).join(''); }
    const perm = $('#podPerm'); if (perm) perm.hidden = P.devices.some(d => d.label);
    const wrap = $('#podSinkWrap'), sel = $('#podSink');
    if (wrap && sel) {
      wrap.hidden = !CAN_SINK;
      if (CAN_SINK) {
        const cur = S.sinkId || '';
        sel.innerHTML = '<option value="">Default output</option>' + P.outputs.filter(REAL).map(d => `<option value="${esc(d.deviceId)}" ${d.deviceId === cur ? 'selected' : ''}>${esc(niceName(d).slice(0, 36))}</option>`).join('');
        if (cur && !P.outputs.some(d => d.deviceId === cur)) sel.value = '';
      }
    }
  }
  function infoLines() {
    const ctx = A && A.ctx; const sr = ctx ? ctx.sampleRate : 0;
    const base = ctx && ctx.baseLatency != null ? Math.round(ctx.baseLatency * 1000) : null, out = ctx && ctx.outputLatency != null ? Math.round(ctx.outputLatency * 1000) : null;
    let inSr = '—', inCh = '—';
    for (const e of P.streams.values()) { const st = e.stream.getAudioTracks()[0]?.getSettings?.() || {}; if (st.sampleRate) inSr = st.sampleRate + ' Hz'; inCh = e.channels || st.channelCount || 1; }
    return {sr: sr ? sr + ' Hz' : '— (arm audio)', lat: (base != null ? base + ' ms' : '—') + (out != null ? ' + ' + out + ' ms out' : ''), inSr, inCh};
  }
  function renderInfo() {
    const I = infoLines(); const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
    set('#podSr', I.sr); set('#podLat', I.lat); set('#podInSr', I.inSr); set('#podInCh', I.inCh);
    const OA = window.OA; const live = OA && OA.S.mode === 'live';
    const st = $('#podAir'); if (st) { st.textContent = !S.toAir ? 'OFF (record only)' : live ? 'ON AIR · LIVE' : 'READY · via GO LIVE'; st.className = 'digits ' + (live && S.toAir ? 'glow-r' : 'glow-g'); }
    const fx = $('#podFixN'); if (fx) fx.textContent = P.fixes;
    const fl = $('#podFixLed'); if (fl) fl.className = 'led' + (S.autofix ? ' on' : '');
    const ios = $('#podIos'); if (ios) ios.hidden = !IOS;
  }
  function renderChannels() {
    for (let i = 0; i < 4; i++) { const el = $('#podCh' + i); if (!el) continue; const c = S.ch[i];
      el.hidden = i >= S.hosts; el.classList.toggle('on', c.on); el.classList.toggle('muted', c.mute);
      $('[data-chon]', el).classList.toggle('lit', c.on); $('[data-chon]', el).textContent = c.on ? 'Mic on' : 'Mic off';
      $('[data-mute]', el).classList.toggle('lit', c.mute); $('[data-solo]', el).classList.toggle('lit', c.solo);
      const ps = $('[data-preset]', el); if (ps.value !== c.preset) ps.value = c.preset;
      const tr = $('[data-trim]', el); if (+tr.value !== c.trim) tr.value = c.trim;
      $('[data-trimv]', el).textContent = (c.trim > 0 ? '+' : '') + c.trim + ' dB';
      const inp = $('[data-input]', el); if (+inp.value !== c.input) inp.value = c.input;
    }
    $$('#podHosts [data-hosts]').forEach(b => { const on = +b.dataset.hosts === S.hosts; b.classList.toggle('lit', on); b.classList.toggle('amber', on); });
  }
  function renderPresets() {
    const box = $('#podPresets'); if (!box) return;
    const cur = S.preset || S.ch[0].preset;
    box.innerHTML = PRESETS.map(p => `<button type="button" class="pod-pre ${p.id === cur ? 'lit' : ''}" data-pre="${p.id}"><span class="pod-tier">${p.tier}</span><b>${esc(p.n)}</b><span class="pod-sub">${esc(p.sub)}</span></button>`).join('');
    const p = PRE(cur);
    $('#podChain').innerHTML = p.proc.map(([k, v]) => `<span class="pod-chip"><i>${esc(k)}</i>${esc(v)}</span>`).join('')
      + `<span class="pod-chip ${p.dsp ? 'on' : 'off'}"><i>Browser DSP</i>${p.dsp ? 'ON' : 'OFF'}</span>`;
    $('#podNote').innerHTML = p.note;
  }
  function renderRec() {
    const b = $('#podRec'); if (!b) return; b.classList.toggle('rec', R.on); b.querySelector('.t').textContent = R.on ? '■ STOP' : '● RECORD';
    $('#podRecState').textContent = R.on ? 'RECORDING' : R.blob ? 'SAVED' : 'STANDBY';
    $('#podRecState').className = 'digits ' + (R.on ? 'glow-r' : 'glow-g');
    const dl = $('#podDl'), wv = $('#podWav'), au = $('#podPlay');
    dl.hidden = wv.hidden = au.hidden = !(R.blob && !R.on);
    if (R.blob && !R.on) { dl.textContent = '⤓ ' + extOf(R.mime).toUpperCase(); au.src = R.url; }
    const f = $('#podRecFmt'); if (f) f.textContent = R.mime ? R.mime.replace(/;codecs=/, ' · ') : (window.MediaRecorder ? 'auto' : 'not supported');
    const led = $('#podRecLed'); if (led) led.className = 'led red' + (R.on ? ' on' : '');
  }
  function renderSwitches() {
    const af = $('#podAuto'); af.classList.toggle('on', S.autofix); af.setAttribute('aria-checked', S.autofix);
    const ad = $('#podDetect'); if (ad) { ad.classList.toggle('on', S.autodetect); ad.setAttribute('aria-checked', S.autodetect); }
    $('#podMon').classList.toggle('lit', S.monitor); $('#podMon').setAttribute('aria-pressed', S.monitor);
    $('#podToAir').classList.toggle('lit', S.toAir); $('#podToAir').setAttribute('aria-pressed', S.toAir);
  }
  function renderAll() { renderDevices(); renderChannels(); renderPresets(); renderRec(); renderSwitches(); renderInfo(); renderLog(); }
  function tickTimers() {
    const t = $('#podRecT'); if (t) { const s = R.on ? (R.paused + Date.now() - R.t0) / 1000 : R.paused / 1000; t.textContent = hms(s); }
    renderInfo(); setTimeout(tickTimers, 500);
  }

  /* ---------- wiring ---------- */
  function wire() {
    $('#podPermit').onclick = async () => { try { const s = await navigator.mediaDevices.getUserMedia({audio: true}); s.getTracks().forEach(t => t.stop()); P.permAsked = true; $('#podPermit').classList.remove('pod-permit-need'); await scanDevices('permission'); log('Mic permission granted · ' + P.devices.filter(d => d.label).length + ' input(s) found', 'ok'); }
      catch (e) { toast('Microphone blocked — allow mic access for this site'); log('Mic permission denied', 'warn'); } };
    $('#podDev').onchange = async e => { S.deviceId = e.target.value; save(); for (let i = 0; i < 4; i++) if (S.ch[i].on && !S.ch[i].deviceId) { await connectInput(i).catch(er => log('Input change failed: ' + er.name, 'warn')); } renderInfo(); };
    $('#podRefresh').onclick = async () => { await scanDevices('refresh'); };
    $$('#podHosts [data-hosts]').forEach(b => b.onclick = async () => { const n = +b.dataset.hosts; for (let i = n; i < 4; i++) if (S.ch[i].on) await chOn(i, false); S.hosts = n; save(); renderChannels(); });
    $$('#podPresets').forEach(box => box.addEventListener('click', e => { const b = e.target.closest('[data-pre]'); if (!b) return;
      // master preset: sets every host (a host can still pick its own MIC TYPE on its strip)
      S.preset = b.dataset.pre; S.ch.forEach(c => { c.preset = b.dataset.pre; }); save();
      P.ch.forEach((s, i) => applyPreset(i)); renderPresets(); renderChannels(); log('Preset: ' + PRE(b.dataset.pre).n + ' (' + PRE(b.dataset.pre).tier + ')'); }));
    for (let i = 0; i < 4; i++) { const el = $('#podCh' + i); const c = S.ch[i];
      $('[data-chon]', el).onclick = () => chOn(i, !c.on);
      $('[data-mute]', el).onclick = () => { c.mute = !c.mute; save(); routeStrip(); renderChannels(); };
      $('[data-solo]', el).onclick = () => { c.solo = !c.solo; if (c.solo && !S.monitor) { S.monitor = true; } save(); routeStrip(); renderChannels(); renderSwitches(); };
      $('[data-preset]', el).onchange = async e => { const dspOld = PRE(c.preset).dsp; c.preset = e.target.value; save(); applyPreset(i); if (c.on && PRE(c.preset).dsp !== dspOld) await connectInput(i).catch(() => {}); renderPresets(); renderChannels(); };
      $('[data-trim]', el).oninput = e => { c.trim = +e.target.value; save(); applyPreset(i); $('[data-trimv]', el).textContent = (c.trim > 0 ? '+' : '') + c.trim + ' dB'; };
      $('[data-input]', el).onchange = async e => { c.input = +e.target.value; save(); if (c.on) await connectInput(i).catch(() => {}); };
      $('#podChDev' + i).onchange = async e => { c.deviceId = e.target.value; save(); if (c.on) await connectInput(i).catch(er => log('Input change failed: ' + er.name, 'warn')); };
    }
    $('#podMon').onclick = async () => { S.monitor = !S.monitor; save(); if (S.monitor) { try { await audio(); } catch (e) {} } routeStrip(); renderSwitches(); if (S.monitor) toast('Monitor on — use headphones to avoid feedback'); };
    $('#podToAir').onclick = async () => { S.toAir = !S.toAir; save(); try { await audio(); } catch (e) {} if (P.air) P.air.gain.setTargetAtTime(S.toAir ? 1 : 0, A.ctx.currentTime, .03); renderSwitches(); renderInfo(); };
    $('#podRec').onclick = () => R.on ? recStop() : recStart();
    $('#podDl').onclick = () => R.blob && download(R.blob, R.name + '.' + extOf(R.mime));
    $('#podWav').onclick = wavDownload;
    $('#podSess').oninput = e => { S.session = e.target.value; save(); };
    $('#podSess').value = S.session || '';
    $('#podAuto').onclick = () => { S.autofix = !S.autofix; save(); renderSwitches(); log('AUTO-FIX ' + (S.autofix ? 'ON' : 'OFF'), S.autofix ? 'ok' : ''); };
    $('#podDetect').onclick = () => { S.autodetect = !S.autodetect; save(); renderSwitches(); log('AUTO-DETECT ' + (S.autodetect ? 'ON' : 'OFF'), S.autodetect ? 'ok' : ''); if (S.autodetect) scheduleScan('enable'); };
    if ($('#podSink')) $('#podSink').onchange = e => setMonitorSink(e.target.value, (P.outputs.find(d => d.deviceId === e.target.value) || {}).label, {quiet: false});
    $('#podGoLive').onclick = () => { const b = $('#oaGo'); if (b) b.click(); };
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => scheduleScan('devicechange'));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (S.autofix && A && A.ctx.state !== 'running' && (anyOn() || R.on)) fixResume('Back on screen, audio ' + A.ctx.state);
      scheduleScan('visible');
    });
  }

  wire(); renderAll(); setTab(S.tab); scheduleScan('load');
  requestAnimationFrame(drawWave); requestAnimationFrame(drawMeters); tickTimers(); watch();
  window.PODCAST = {S, P, R, setTab, chOn, log};
})();
