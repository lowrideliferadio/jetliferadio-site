// Street life: NPC traffic, a lowrider cruise line hitting switches, parked cars, people on the sidewalks and
// at the GO spots, birds, street props and night glow. Everything is drawn with GPU instancing (a handful of
// draw calls for all of it), culled by distance and capped, so it stays smooth on a phone.
// NPC cars use assets/npc/*_lod.glb: heavily simplified copies of Ernie's own Impala and Cadillac
// (tools/prepare-npc-car.mjs). People, birds and props are procedural meshes written for this game.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { frondMap, canvasTex, label } from './world.js';

const TAU = Math.PI * 2;
const V = '?v=cruise1';
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const rnd = (() => { let s = 1234567; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
const pick = (a) => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (v, t, k, dt) => v + (t - v) * (1 - Math.exp(-k * dt));

// ---------------------------------------------------------------- paths
class Path {
  constructor(pts, closed) {
    this.pts = pts; this.closed = closed;
    this.cum = [0];
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; this.cum.push(this.cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    this.len = this.cum[this.cum.length - 1];
  }
  at(s, o) {
    if (this.closed) s = ((s % this.len) + this.len) % this.len; else s = clamp(s, 0, this.len);
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.cum[mid] <= s) lo = mid; else hi = mid; }
    const a = this.pts[lo], b = this.pts[(lo + 1) % this.pts.length];
    const L = this.cum[lo + 1] - this.cum[lo] || 1, t = (s - this.cum[lo]) / L;
    o.x = a[0] + (b[0] - a[0]) * t; o.z = a[1] + (b[1] - a[1]) * t; o.tx = (b[0] - a[0]) / L; o.tz = (b[1] - a[1]) / L;
    return o;
  }
}
// Rounded rectangle, driven clockwise seen from above with +x on the north (+z) edge: the block's cruise direction.
function ringPath(hx, hz, r, seg = 7) {
  const C = [[hx - r, hz - r], [hx - r, -hz + r], [-hx + r, -hz + r], [-hx + r, hz - r]];
  const pts = []; const arcStart = [];
  C.forEach(([cx, cz], k) => {
    arcStart.push(pts.length);
    for (let i = 0; i <= seg; i++) { const th = Math.PI / 2 - k * Math.PI / 2 - (i / seg) * Math.PI / 2; pts.push([cx + Math.cos(th) * r, cz + Math.sin(th) * r]); }
  });
  const p = new Path(pts, true);
  p.corners = arcStart.map((i) => p.cum[i]);
  return p;
}
const ptOn = (path, s) => path.at(s, { x: 0, z: 0, tx: 1, tz: 0 });

// ---------------------------------------------------------------- shared look
function toFloat(g) {
  for (const k of Object.keys(g.attributes)) {
    const a = g.attributes[k];
    if (a.array instanceof Float32Array && !a.normalized && !a.isInterleavedBufferAttribute) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) arr[i * a.itemSize + j] = a.getComponent ? a.getComponent(i, j) : [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)][j];
    g.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return g;
}
function modelParts(gltf) {
  const parts = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh) { const g = toFloat(o.geometry.clone()); g.applyMatrix4(o.matrixWorld); g.computeBoundingSphere(); parts[o.name.replace(/_\d+$/, '')] = g; } });
  return parts;
}
function blobTexture() {
  return canvasTex((g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(0,0,0,0.62)'); r.addColorStop(0.6, 'rgba(0,0,0,0.3)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  }, 64, 64);
}
function glowTexture() {
  return canvasTex((g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,220,160,0.95)'); r.addColorStop(0.45, 'rgba(255,175,90,0.35)'); r.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  }, 128, 128);
}
function inst(geo, mat, cap, color) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (color) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
  m.frustumCulled = false;
  m.count = 0;
  return m;
}

const CANDY = ['#0a2fa8', '#42145f', '#0b4a32', '#5a0f1e', '#a87a10', '#0e6b6b', '#101012', '#e8e2d4', '#b8501a', '#4a2410', '#86c9b0', '#6fa3dc', '#8f2a6e', '#2a5fd0'];
const STOCK = ['#d8d4ca', '#9aa0a8', '#2b2d31', '#7d1f22', '#3b4f6b', '#c9b48a', '#5d6b4a', '#efe9dd', '#6b6f75'];
const SKIN = ['#8d5a3b', '#a8724e', '#c68e64', '#6b4128', '#e0b08b', '#9a6440', '#55331f', '#b98060'];
const SHIRT = ['#f4f2ec', '#f4f2ec', '#f4f2ec', '#17181b', '#17181b', '#2d4f8a', '#7a7f86', '#3a5a3a', '#b8792a', '#5c2d6e', '#1d3c6e', '#c9c2b2'];
const PANTS = ['#b9a988', '#b9a988', '#2a3346', '#17181b', '#3d3f45', '#1e2a44', '#8a7a5c'];
const CAPS = ['#17181b', '#17181b', '#1d3c6e', '#f4f2ec', '#2a2a2a', '#5a3a22', '#0b4a32'];

// ---------------------------------------------------------------- NPC cars
const CAR_CIRCLES = [-1.85, -0.3, 1.35];
class Fleet {
  constructor(models, cap, mats, shadows) {
    this.group = new THREE.Group();
    this.cap = cap;
    this.kinds = models.map((parts) => {
      const meshes = [];
      for (const [name, geo] of Object.entries(parts)) {
        if (!name.startsWith('body_')) continue;
        const key = name.slice(5);
        const m = inst(geo, mats[key] || mats.Dark, cap, key === 'Paint');
        m.castShadow = shadows && (key === 'Paint' || key === 'Chrome');
        meshes.push(m); this.group.add(m);
      }
      return { meshes, paint: meshes.find((m) => m.instanceColor), n: 0 };
    });
    const w = models[0];
    this.wheels = ['wheel_Gold', 'wheel_Whitewall', 'wheel_Rubber'].filter((k) => w[k]).map((k) => {
      const m = inst(w[k], mats[k.slice(6)], cap * 4, false); this.group.add(m); return m;
    });
    this.nw = 0;
  }
  begin() { for (const k of this.kinds) k.n = 0; this.nw = 0; }
  // c: {kind, x, z, yaw, lift, nose, roll, spin, color(THREE.Color), wl:[4 wheel lifts]}
  add(c, meta) {
    const k = this.kinds[c.kind];
    if (k.n >= this.cap || this.nw + 4 > this.cap * 4) return;
    const base = _m.makeRotationY(c.yaw).setPosition(c.x, c.y || 0, c.z);
    _e.set(-c.nose, 0, c.roll, 'XYZ'); _q.setFromEuler(_e);
    _p.set(0, meta.ride + c.lift, 0);
    _m2.compose(_p, _q, _s);
    const body = _m2.premultiply(base);
    for (const m of k.meshes) m.setMatrixAt(k.n, body);
    k.paint.setColorAt(k.n, c.color);
    k.n++;
    const W = meta.wheels;
    for (let i = 0; i < 4; i++) {
      const wx = W[i][0], wy = W[i][1], wz = W[i][2];
      const left = wx < 0;
      _q.setFromAxisAngle(_up, left ? Math.PI : 0);
      _q2.setFromAxisAngle(_axisX, left ? -c.spin : c.spin);
      _q.multiply(_q2);
      _p.set(wx, wy + (c.wl ? c.wl[i] : 0), wz);
      _m2.compose(_p, _q, _s).premultiply(base);
      for (const m of this.wheels) m.setMatrixAt(this.nw, _m2);
      this.nw++;
    }
  }
  end() {
    for (const k of this.kinds) for (const m of k.meshes) { m.count = k.n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    for (const m of this.wheels) { m.count = this.nw; m.instanceMatrix.needsUpdate = true; }
  }
}
const _axisX = new THREE.Vector3(1, 0, 0);
const _q2 = new THREE.Quaternion();

// Per-car pose with hydraulics: nose (rad, + = front up), roll (rad, + = right side up), lift (m), hop ballistics.
function makeCar(kind, color, meta) {
  return { kind, color: new THREE.Color(color), x: 0, z: 0, yaw: 0, lift: 0, nose: 0, roll: 0, spin: 0, vy: 0, wl: [0, 0, 0, 0],
    tLift: 0, tNose: 0, tRoll: 0, pump: 4, meta };
}
// Wheels hang at most TRAVEL below their wells; past that the body lifts them off the ground (three-wheel, hops).
const TRAVEL = 0.2;
function poseWheels(c, meta) {
  const W = meta.wheels; const sn = Math.sin(c.nose), sr = Math.sin(c.roll);
  for (let i = 0; i < 4; i++) {
    const dy = c.lift + W[i][2] * sn + W[i][0] * sr;
    c.wl[i] = Math.max(0, dy - TRAVEL);
  }
}

// ---------------------------------------------------------------- people
function pedGeos() {
  const leg = new THREE.BoxGeometry(0.135, 0.86, 0.155); leg.translate(0, -0.43, 0);
  const shoe = new THREE.BoxGeometry(0.14, 0.08, 0.26); shoe.translate(0, -0.84, 0.05);
  const legG = mergeGeometries([leg.toNonIndexed(), shoe.toNonIndexed()]);
  const torso = new THREE.CylinderGeometry(0.205, 0.165, 0.6, 8); torso.scale(1, 1, 0.62); torso.translate(0, 0.3, 0);
  const neck = new THREE.CylinderGeometry(0.05, 0.055, 0.08, 6); neck.translate(0, 0.63, 0);
  const torsoG = mergeGeometries([torso.toNonIndexed(), neck.toNonIndexed()]);
  const arm = new THREE.BoxGeometry(0.095, 0.6, 0.105); arm.translate(0, -0.3, 0);
  const head = new THREE.SphereGeometry(0.112, 10, 8); head.scale(0.92, 1.1, 1);
  const dome = new THREE.SphereGeometry(0.12, 10, 5, 0, TAU, 0, Math.PI / 2); dome.translate(0, 0.02, -0.005);
  const brim = new THREE.BoxGeometry(0.19, 0.016, 0.13); brim.translate(0, 0.025, 0.12);
  const cap = mergeGeometries([dome.toNonIndexed(), brim.toNonIndexed()]);
  return { leg: legG, torso: torsoG, arm, head, cap };
}
class Crowd {
  constructor(cap, mat, shadows) {
    const G = pedGeos();
    this.group = new THREE.Group();
    this.cap = cap;
    this.legs = inst(G.leg, mat, cap * 2, true);
    this.torso = inst(G.torso, mat, cap, true);
    this.arms = inst(G.arm, mat, cap * 2, true);
    this.head = inst(G.head, mat, cap, true);
    this.caps = inst(G.cap, mat, cap, true);
    for (const m of [this.legs, this.torso, this.arms, this.head, this.caps]) { m.castShadow = shadows; this.group.add(m); }
    this.n = 0;
  }
  begin() { this.n = 0; }
  part(mesh, idx, base, px, py, pz, rx, rz, color) {
    _e.set(rx, 0, rz, 'XYZ'); _q.setFromEuler(_e); _p.set(px, py, pz);
    _m2.compose(_p, _q, _s).premultiply(base);
    mesh.setMatrixAt(idx, _m2);
    mesh.setColorAt(idx, color);
  }
  // p: { x, y, z, yaw, sc, walk (phase), swing (0..1), sit, cheer, jump, skin, shirt, pants, capC, arms (Color) }
  add(p) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    const sit = p.sit ? 1 : 0;
    const bob = p.swing > 0 ? Math.abs(Math.sin(p.walk)) * 0.035 * p.swing : 0;
    _p.set(p.x, p.y + (p.jump || 0) + bob - sit * 0.4, p.z); _q.setFromAxisAngle(_up, p.yaw); _s.set(p.sc, p.sc, p.sc);
    const base = _m.compose(_p, _q, _s);
    _s.set(1, 1, 1);
    const sw = Math.sin(p.walk) * 0.55 * p.swing;
    const hip = 0.9;
    this.part(this.legs, i * 2, base, -0.095, hip, 0, sit ? -1.45 : sw, 0, p.pants);
    this.part(this.legs, i * 2 + 1, base, 0.095, hip, 0, sit ? -1.4 : -sw, 0, p.pants);
    const sway = p.cheer ? Math.sin(p.walk * 2) * 0.08 : Math.sin(p.walk * 0.5) * 0.02;
    this.part(this.torso, i, base, 0, hip, 0, p.swing * 0.06, sway, p.shirt);
    const up = p.cheer ? 2.7 + Math.sin(p.walk * 3) * 0.25 : 0;
    const gest = p.talk ? Math.max(0, Math.sin(p.walk * 1.3)) * 0.7 : 0;
    this.part(this.arms, i * 2, base, -0.235, hip + 0.56, 0, -sw * 0.9 - gest - (sit ? 0.5 : 0), -0.08 - up, p.arms);
    this.part(this.arms, i * 2 + 1, base, 0.235, hip + 0.56, 0, sw * 0.9 - (sit ? 0.5 : 0), 0.08 + up, p.arms);
    this.part(this.head, i, base, 0, hip + 0.8, 0, 0, sway * 0.5, p.skin);
    this.part(this.caps, i, base, 0, hip + 0.84, 0, 0, sway * 0.5, p.capC);
    if (p.back) { /* backwards cap: turn the cap instance around */
      _e.set(0, Math.PI, sway * 0.5); _q.setFromEuler(_e); _p.set(0, hip + 0.84, 0); _m2.compose(_p, _q, _s).premultiply(base); this.caps.setMatrixAt(i, _m2);
    }
  }
  end() {
    for (const m of [this.legs, this.arms]) { m.count = this.n * 2; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    for (const m of [this.torso, this.head, this.caps]) { m.count = this.n; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  }
}
const _up = new THREE.Vector3(0, 1, 0);
function makePed(x, z, yaw, y = 0) {
  const skin = new THREE.Color(pick(SKIN));
  const shirt = new THREE.Color(pick(SHIRT));
  const tee = rnd() < 0.6;
  return { x, z, y, yaw, sc: 0.93 + rnd() * 0.12, walk: rnd() * TAU, swing: 0, sit: false, cheer: false, talk: rnd() < 0.4, jump: 0,
    skin, shirt, pants: new THREE.Color(pick(PANTS)), capC: new THREE.Color(rnd() < 0.55 ? pick(CAPS) : '#141210'), arms: tee ? skin : shirt, back: rnd() < 0.35,
    ox: 0, oz: 0, dvx: 0, dvz: 0, dodge: 0 };
}

// ---------------------------------------------------------------- birds
class Birds {
  constructor(cap, mat) {
    const body = new THREE.CylinderGeometry(0.025, 0.06, 0.3, 5); body.rotateX(Math.PI / 2);
    const head = new THREE.SphereGeometry(0.045, 6, 4); head.translate(0, 0.03, 0.15);
    this.body = inst(mergeGeometries([body.toNonIndexed(), head.toNonIndexed()]), mat, cap, false);
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.07, 0.34, 0, -0.02, 0, 0, -0.08, 0.34, 0, -0.02, 0.22, 0, 0.06, 0, 0, 0.07], 3));
    wing.computeVertexNormals();
    this.wing = inst(wing, mat, cap * 2, false);
    this.group = new THREE.Group(); this.group.add(this.body, this.wing);
    this.cap = cap; this.n = 0;
  }
  begin() { this.n = 0; }
  add(x, y, z, yaw, flap, pitch = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    _e.set(pitch, yaw, 0, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z);
    const base = _m.compose(_p, _q, _s);
    this.body.setMatrixAt(i, base);
    for (const sgn of [1, -1]) {
      _e.set(0, 0, sgn * flap); _q.setFromEuler(_e); _p.set(sgn * 0.02, 0.01, 0); _s.set(sgn, 1, 1);
      _m2.compose(_p, _q, _s).premultiply(base); _s.set(1, 1, 1);
      this.wing.setMatrixAt(i * 2 + (sgn > 0 ? 0 : 1), _m2);
    }
  }
  end() { this.body.count = this.n; this.wing.count = this.n * 2; this.body.instanceMatrix.needsUpdate = true; this.wing.instanceMatrix.needsUpdate = true; }
}

// ---------------------------------------------------------------- static props (one merged mesh, vertex colours)
function colored(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const c = new THREE.Color(hex); const n = g.attributes.position.count; const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
class PropKit {
  constructor() { this.solid = []; this.glow = []; }
  put(g, hex, x, y, z, yaw = 0, rx = 0) {
    const c = colored(g, hex);
    _e.set(rx, yaw, 0, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z);
    c.applyMatrix4(_m.compose(_p, _q, _s));
    this.solid.push(c);
  }
  bright(g, hex, x, y, z, yaw = 0) { const c = colored(g, hex); _e.set(0, yaw, 0); _q.setFromEuler(_e); _p.set(x, y, z); c.applyMatrix4(_m.compose(_p, _q, _s)); this.glow.push(c); }
  // group-local placement helper: f(put) with an origin and a yaw
  at(x, z, yaw, f) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (g, hex, lx, ly, lz, lyaw = 0, rx = 0) => this.put(g, hex, x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs, yaw + lyaw, rx);
    const B = (g, hex, lx, ly, lz) => this.bright(g, hex, x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs, yaw);
    f(P, B);
  }
  build(mat, glowMat) {
    const out = new THREE.Group();
    if (this.solid.length) { const m = new THREE.Mesh(mergeGeometries(this.solid), mat); m.castShadow = true; m.receiveShadow = true; out.add(m); }
    if (this.glow.length) { const m = new THREE.Mesh(mergeGeometries(this.glow), glowMat); out.add(m); }
    return out;
  }
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1, r2, h, s = 10) => new THREE.CylinderGeometry(r1, r2, h, s);

function trashCan(P, x, z) { P(cyl(0.3, 0.27, 0.95, 12), '#2f5a3a', x, 0.55, z); P(cyl(0.33, 0.33, 0.06, 12), '#1d2a22', x, 1.05, z); }
function hydrant(P, x, z) { P(cyl(0.12, 0.14, 0.62, 10), '#d8b21e', x, 0.38, z); P(new THREE.SphereGeometry(0.13, 10, 6, 0, TAU, 0, Math.PI / 2), '#d8b21e', x, 0.69, z); P(cyl(0.05, 0.05, 0.36, 6).rotateZ(Math.PI / 2), '#b8941a', x, 0.5, z); }
function bench(P, x, z, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const L = (lx, ly, lz, g, c) => P(g, c, x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs, yaw);
  L(0, 0.47, 0, box(1.9, 0.07, 0.48), '#7a5532');
  L(0, 0.82, -0.22, box(1.9, 0.32, 0.06), '#7a5532');
  for (const s of [-0.8, 0.8]) { L(s, 0.23, 0, box(0.07, 0.46, 0.44), '#2a2c30'); L(s, 0.66, -0.22, box(0.07, 0.42, 0.07), '#2a2c30'); }
}
function newsBox(P, x, z, yaw, c) { P(box(0.5, 0.9, 0.45), c, x, 0.55, z, yaw); P(box(0.42, 0.25, 0.02), '#dfe6ea', x + Math.sin(yaw) * 0.23, 0.82, z + Math.cos(yaw) * 0.23, yaw); }
function lampPost(P, B, x, z, yaw) {
  P(cyl(0.07, 0.1, 5.2, 8), '#3b4046', x, 2.6 + 0.07, z);
  const hx = x + Math.sin(yaw) * 0.8, hz = z + Math.cos(yaw) * 0.8;
  P(box(0.1, 0.1, 0.9), '#3b4046', x + Math.sin(yaw) * 0.42, 5.2, z + Math.cos(yaw) * 0.42, yaw);
  P(box(0.42, 0.14, 0.62), '#2a2e33', hx, 5.15, hz, yaw);
  B(box(0.34, 0.04, 0.5), '#ffe2b0', hx, 5.07, hz);
}
function stopPole(P, x, z) { P(cyl(0.045, 0.05, 2.6, 6), '#9aa1a8', x, 1.3, z); }
function palmTrunk(P, x, z, h) { P(cyl(0.17, 0.28, h, 9), '#7a5c3c', x, h / 2, z); P(cyl(0.3, 0.2, 0.5, 9), '#5d4a2c', x, h - 0.1, z); }
function tacoTruck(P, B, x, z, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const L = (g, c, lx, ly, lz, ry = 0) => P(g, c, x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs, yaw + ry);
  const G = (g, c, lx, ly, lz) => B(g, c, x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs, yaw);
  // length along local z, serving window on local -x
  L(box(2.3, 2.3, 4.6), '#f1ede2', 0, 1.75, -0.7);
  L(box(2.2, 1.3, 1.7), '#f1ede2', 0, 1.25, 2.4);
  L(box(2.0, 0.6, 0.06), '#1b2530', 0, 1.65, 3.26);
  L(box(2.32, 0.28, 6.4), '#1f7a5a', 0, 0.98, 0.2);
  L(box(2.34, 0.12, 4.62), '#e0a526', 0, 2.75, -0.7);
  L(box(0.06, 1.0, 2.6), '#14171b', -1.16, 1.9, -0.7);
  L(box(0.9, 0.06, 2.8), '#e0a526', -1.6, 2.5, -0.7, 0);
  L(box(0.5, 0.08, 2.4), '#c9c2b2', -1.35, 1.35, -0.7);
  for (const [wz, wx] of [[1.9, -1.05], [1.9, 1.05], [-2.0, -1.05], [-2.0, 1.05]]) L(cyl(0.42, 0.42, 0.28, 14).rotateZ(Math.PI / 2), '#121214', wx, 0.42, wz);
  L(box(2.0, 0.2, 0.12), '#bfc3c8', 0, 0.6, 3.3);
  G(box(0.04, 0.12, 2.5), '#fff2cc', -1.19, 2.42, -0.7);
}

// ---------------------------------------------------------------- the system
export async function createLife({ scene, gltfLoader, quality }) {
  const low = quality === 'low';
  const [ga, gb] = await Promise.all([
    gltfLoader.loadAsync('assets/npc/impala_lod.glb' + V),
    gltfLoader.loadAsync('assets/npc/cadillac_lod.glb' + V),
  ]);
  const models = [modelParts(ga), modelParts(gb)];
  // Wheel parts live in the Impala file; both bodies share them.
  for (const k of ['wheel_Gold', 'wheel_Whitewall', 'wheel_Rubber']) models[1][k] = models[0][k];
  const META = [
    { ride: -0.12, len: 5.2, wheels: [[-0.792, 0.279, 1.536], [0.792, 0.279, 1.536], [-0.78, 0.279, -1.536], [0.78, 0.279, -1.536]] },
    { ride: -0.1, len: 5.7, wheels: [[-0.807, 0.279, 1.609], [0.807, 0.279, 1.609], [-0.818, 0.279, -1.609], [0.818, 0.279, -1.609]] },
  ];
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const carMats = {
    Paint: std({ color: '#ffffff', metalness: 0.5, roughness: 0.22, envMapIntensity: 1.7 }),
    Chrome: std({ color: '#eef0f4', metalness: 1, roughness: 0.12, envMapIntensity: 2 }),
    Glass: std({ color: '#0d1116', metalness: 0.4, roughness: 0.06, envMapIntensity: 1.6 }),
    Dark: std({ color: '#141416', metalness: 0.35, roughness: 0.6 }),
    Interior: std({ color: '#cdbf9f', roughness: 0.65 }),
    Lamp: std({ color: '#fff4dc', emissive: '#fff0c8', emissiveIntensity: 0.15, roughness: 0.2 }),
    Tail: std({ color: '#6a0a0a', emissive: '#ff2a14', emissiveIntensity: 0.12, roughness: 0.25 }),
    Gold: std({ color: '#ffcc5c', metalness: 1, roughness: 0.2, envMapIntensity: 1.6 }),
    Whitewall: std({ color: '#ebe8e0', roughness: 0.55 }),
    Rubber: std({ color: '#121212', roughness: 0.85 }),
  };
  const pedMat = std({ color: '#ffffff', roughness: 0.78, metalness: 0, envMapIntensity: 0.5 });
  const birdMat = std({ color: '#3a3836', roughness: 0.9, side: THREE.DoubleSide });
  const propMat = std({ vertexColors: true, roughness: 0.72, metalness: 0.1, envMapIntensity: 0.6 });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#6b6250', vertexColors: true });
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#5a5040' });
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const beamMat = poolMat.clone();
  const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  const areas = [];
  let night = false;
  const stats = { cars: 0, peds: 0, birds: 0, ms: 0 };

  // ---------- one area (the block, or one city map)
  function makeArea(key, opts) {
    const A = {
      key, group: new THREE.Group(), lanes: [], cars: [], parked: [], peds: [], flocks: [], perched: [], pools: [],
      fleet: new Fleet(models, opts.carCap, carMats, !low),
      crowd: new Crowd(opts.pedCap, pedMat, !low && opts.pedShadows),
      birds: new Birds(opts.birdCap, birdMat),
      blobs: inst(blobGeo, blobMat, opts.carCap + opts.pedCap, false),
      beams: inst(blobGeo, beamMat, opts.carCap, false),
      cull: opts.cull, cityRef: opts.city || null, t: 0, carCap: opts.carCap, pedCap: opts.pedCap,
    };
    A.group.add(A.fleet.group, A.crowd.group, A.birds.group, A.blobs, A.beams);
    A.group.name = 'life-' + key;
    areas.push(A);
    return A;
  }
  function lane(A, path, o) {
    const L = { path, agents: [], stops: o.stops || [], open: !path.closed, kind: o.kind, vmax: o.vmax, passSide: o.passSide || 0, show: o.show || null };
    A.lanes.push(L); return L;
  }
  function addAgent(A, L, s, kind, color, extra = {}) {
    const c = makeCar(kind, color, META[kind]);
    const ag = Object.assign(c, { lane: L, s, v: L.vmax * 0.6, vmax: L.vmax * (0.88 + rnd() * 0.2), lat: 0, latT: 0, block: 0, still: 0, served: -1, wait: 0,
      move: null, moveT: 2 + rnd() * 5, cruise: L.kind === 'cruise', lights: true }, extra);
    L.agents.push(ag); A.cars.push(ag);
    return ag;
  }
  function addParked(A, x, z, yaw, kind, color, stance) {
    const c = makeCar(kind, color, META[kind]);
    Object.assign(c, { x, z, yaw, parked: true });
    if (stance === 'three') { c.lift = 0.12; c.roll = 0.11; c.nose = 0.07; }
    else if (stance === 'nose') { c.nose = 0.1; c.lift = 0.12; }
    else if (stance === 'lay') { c.lift = -0.05; }
    poseWheels(c, META[kind]);
    A.parked.push(c);
    return c;
  }

  // ---------- agents
  const P = { x: 0, z: 0, fx: 0, fz: 1, vx: 0, vz: 0, ok: false };
  const tmp = { x: 0, z: 0, tx: 1, tz: 0 };
  function stepLane(A, L, dt, camPos) {
    const len = L.path.len;
    L.agents.sort((a, b) => a.s - b.s);
    const n = L.agents.length;
    for (let i = 0; i < n; i++) {
      const ag = L.agents[i];
      // leader gap
      let gap = 1e9;
      if (n > 1) {
        const ld = L.agents[(i + 1) % n];
        if (L.open) { if (i + 1 < n) gap = ld.s - ag.s - 5.8; }
        else gap = ((ld.s - ag.s + len) % len) - 5.8;
      }
      L.path.at(ag.s, tmp);
      const rx = tmp.tz, rz = -tmp.tx; // right-hand normal
      const cx = tmp.x - rx * ag.lat, cz = tmp.z - rz * ag.lat;
      // the player
      let blockedByPlayer = false;
      if (P.ok) {
        const dx = P.x - cx, dz = P.z - cz;
        const along = dx * tmp.tx + dz * tmp.tz, side = dx * rx + dz * rz;
        if (along > -1 && along < 17 && Math.abs(side) < 2.5) { const g = along - 5.2; if (g < gap) { gap = g; blockedByPlayer = true; } }
      }
      // stop signs and the show stop
      let vcap = ag.vmax;
      if (!ag.cruise && L.stops.length) {
        for (let k = 0; k < L.stops.length; k++) {
          let d = L.stops[k] - ag.s; if (!L.open) d = ((d % len) + len) % len;
          if (d < 22 && ag.served !== k) {
            if (d < 1.2 && ag.v < 0.35) { ag.wait += dt; if (ag.wait > 1.3) { ag.served = k; ag.wait = 0; } vcap = 0; }
            else vcap = Math.min(vcap, Math.max(0.6, (d - 0.5) * 0.85));
          }
          if (d > 30 && ag.served === k) { /* keep */ }
        }
      }
      if (ag.cruise && L.show) {
        let d = L.show.s - ag.s; if (!L.open) d = ((d % len) + len) % len;
        if (i === n - 1 || ag.leadShow) { /* only the front car stops; the line bunches up behind it */ }
        if (ag === L.front) {
          if (d < 14 && !ag.showDone) { vcap = Math.min(vcap, Math.max(0, (d - 0.3) * 0.5)); if (d < 0.8) { ag.wait += dt; if (ag.wait > L.show.hold) { ag.showDone = true; ag.wait = 0; } } }
          if (d > 30 && d < len - 30) ag.showDone = false;
        }
      }
      if (ag.end) vcap = 0;
      let vdes = Math.min(vcap, Math.max(0, gap - 1.2) * 0.9);
      if (gap < 0.4) vdes = 0;
      if (vdes > ag.v) ag.v += Math.min(2.2 * dt, vdes - ag.v); else ag.v -= Math.min(7.5 * dt, ag.v - vdes);
      // go around a parked player after a few seconds (traffic only), then merge back
      if (blockedByPlayer && ag.v < 0.3) ag.block += dt; else ag.block = Math.max(0, ag.block - dt * 0.5);
      if (L.passSide && ag.block > 3.5) ag.latT = L.passSide * 3.3;
      if (ag.latT && P.ok) { const dx = P.x - cx, dz = P.z - cz; if (dx * tmp.tx + dz * tmp.tz < -7) ag.latT = 0; }
      if (ag.latT && ag.block > 12) ag.latT = 0;
      ag.lat = damp(ag.lat, ag.latT, 1.4, dt);
      ag.s += ag.v * dt; ag.odo = (ag.odo || 0) + ag.v * dt;
      if (!L.open) ag.s = ((ag.s % len) + len) % len;
      else if (ag.s > len - 3) {
        // open street: hold at the end like a red light until nobody is looking, then go back to the start
        ag.s = len - 3; ag.end = true;
        const st = ptOn(L.path, 0);
        const far = (x, z) => Math.hypot(x - camPos.x, z - camPos.z) > 75;
        const clear = L.agents.every((o) => o === ag || o.s > 9);
        if (far(tmp.x, tmp.z) && far(st.x, st.z) && clear) { ag.s = 0; ag.end = false; ag.v = ag.vmax * 0.5; }
      }
      // stuck guard
      if (ag.v < 0.05 && !blockedByPlayer) ag.still += dt; else ag.still = 0;
      if (ag.still > 25 && Math.hypot(cx - camPos.x, cz - camPos.z) > 60 && !L.open) { ag.s = (ag.s + len / 2) % len; ag.still = 0; }
      // pose
      L.path.at(ag.s, tmp);
      const nx = tmp.tz, nz = -tmp.tx;
      const accel = (ag.v - (ag.pv || 0)) / Math.max(dt, 1e-3); ag.pv = ag.v;
      ag.x = tmp.x - nx * ag.lat; ag.z = tmp.z - nz * ag.lat;
      const yaw = Math.atan2(tmp.tx, tmp.tz);
      let dyaw = yaw - ag.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      ag.yaw += dyaw * (1 - Math.exp(-8 * dt));
      ag.spin += ag.v * dt / 0.279;
      if (!ag.cruise) { ag.tNose = clamp(-accel * 0.006, -0.03, 0.025); ag.tRoll = clamp(dyaw * ag.v * 0.04, -0.035, 0.035); ag.tLift = 0; }
    }
  }
  // Switch moves for the cruise line: front, back, side to side, three wheel, hops, dance, lay it down.
  const MOVES = ['nose', 'tail', 'side', 'three', 'hop', 'dance', 'lay', 'nose', 'hop'];
  function hydraulics(ag, dt, show) {
    ag.moveT -= dt;
    if (ag.moveT <= 0) {
      ag.move = pick(MOVES); ag.mt = 0; ag.moveT = (show ? 2.2 : 4.5) + rnd() * (show ? 2 : 6);
      if (ag.move === 'hop') { ag.vy = 2.2 + rnd() * 1.4; ag.hops = 1 + Math.floor(rnd() * 3); }
    }
    ag.mt = (ag.mt || 0) + dt;
    const t = ag.mt;
    let n = 0, r = 0, l = 0;
    switch (ag.move) {
      case 'nose': n = t < 2.4 ? 0.11 : 0; l = t < 2.4 ? 0.1 : 0; break;
      case 'tail': n = t < 2.2 ? -0.085 : 0; l = t < 2.2 ? 0.1 : 0; break;
      case 'side': r = t < 3 ? (Math.floor(t / 0.75) % 2 ? 0.08 : -0.08) : 0; l = 0.05; break;
      case 'three': r = t < 3.5 ? 0.12 : 0; n = t < 3.5 ? 0.07 : 0; l = t < 3.5 ? 0.13 : 0; break;
      case 'dance': n = t < 3 ? Math.sin(t * 7) * 0.06 : 0; r = t < 3 ? Math.cos(t * 7) * 0.06 : 0; l = 0.06; break;
      case 'lay': l = t < 4 ? -0.06 : 0; break;
      default: break;
    }
    const k = (Math.abs(n) + Math.abs(r) + Math.abs(l)) > Math.abs(ag.tNose) + Math.abs(ag.tRoll) + Math.abs(ag.tLift) ? 3.2 : 6.5; // pumps up slower than it dumps
    ag.tNose = n; ag.tRoll = r; ag.tLift = l;
    if (ag.move === 'hop' && ag.hops > 0) {
      ag.lift += ag.vy * dt; ag.vy -= 9.81 * dt;
      ag.nose = damp(ag.nose, ag.vy > 0 ? 0.16 : 0.02, 6, dt);
      if (ag.lift <= 0 && ag.vy < 0) { ag.lift = 0; ag.hops--; ag.vy = ag.hops > 0 ? 2 + rnd() * 1.6 : 0; if (!ag.hops) ag.move = null; }
      return true;
    }
    ag.pump = k;
    return false;
  }
  function settle(ag, dt) {
    const k = ag.pump || 5;
    ag.nose = damp(ag.nose, ag.tNose, k, dt); ag.roll = damp(ag.roll, ag.tRoll, k, dt); ag.lift = damp(ag.lift, ag.tLift, k, dt);
  }
  // Keep NPC cars and the player's car from driving through each other: three circles a car, push the player
  // out along the contact normal and kill the closing speed; the NPC brakes. A deep overlap (the player was
  // teleported onto it) sends the NPC away instead.
  function contact(A, car, dt) {
    if (!P.ok) return;
    const b = car.chassis;
    const check = (c, movable) => {
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      if (Math.abs(c.x - P.x) > 8 || Math.abs(c.z - P.z) > 8) return;
      let best = 9, bnx = 0, bnz = 0;
      for (const oa of CAR_CIRCLES) for (const ob of CAR_CIRCLES) {
        const ax = c.x + fx * oa, az = c.z + fz * oa, bx = P.x + P.fx * (ob + 0.3), bz = P.z + P.fz * (ob + 0.3);
        const d = Math.hypot(bx - ax, bz - az);
        if (d < best) { best = d; bnx = (bx - ax) / (d || 1); bnz = (bz - az) / (d || 1); }
      }
      const R = 1.95;
      if (best >= R) return;
      const depth = R - best;
      if (movable && depth > 1.1) { if (!c.lane.open) c.s = (c.s + c.lane.path.len / 2) % c.lane.path.len; else { c.s = 0; } c.v = 0; return; }
      const push = Math.min(depth, 0.35);
      b.position.x += bnx * push; b.position.z += bnz * push;
      const cvx = movable ? fx * c.v : 0, cvz = movable ? fz * c.v : 0;
      const vn = (b.velocity.x - cvx) * bnx + (b.velocity.z - cvz) * bnz;
      if (vn < 0) { b.velocity.x -= bnx * vn * 1.25; b.velocity.z -= bnz * vn * 1.25; }
      if (movable) { c.v *= 0.3; c.bumped = 0.6; }
    };
    for (const c of A.cars) check(c, true);
    if (A.parkedSoft) for (const c of A.parked) check(c, false);
  }
  // People: walk their path, step out of the way of a car coming at them, cheer when a car hops near them.
  function stepPeds(A, dt, car) {
    const hopping = car && car.liveInches > 8;
    for (const p of A.peds) {
      if (p.path) {
        p.s += p.dir * p.speed * dt;
        if (!p.path.closed && (p.s < 0 || p.s > p.path.len)) { p.dir *= -1; p.s = clamp(p.s, 0, p.path.len); }
        p.path.at(p.s, tmp);
        const nx = tmp.tz, nz = -tmp.tx;
        p.bx = tmp.x + nx * p.lane; p.bz = tmp.z + nz * p.lane;
        const ty = Math.atan2(tmp.tx * p.dir, tmp.tz * p.dir);
        let d = ty - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); p.yaw += d * (1 - Math.exp(-6 * dt));
        p.walk += dt * p.speed * 5.2; p.swing = 1;
      } else { p.walk += dt * (p.cheer ? 4 : 2); p.swing = 0; }
      // dodge
      if (P.ok) {
        const dx = p.bx + p.ox - P.x, dz = p.bz + p.oz - P.z;
        const d2 = dx * dx + dz * dz;
        const sp = Math.hypot(P.vx, P.vz);
        if (d2 < 30 && sp > 1.5) {
          const toward = -(dx * P.vx + dz * P.vz) / (Math.sqrt(d2) * sp + 1e-3);
          if (toward > 0.3 || d2 < 9) {
            const side = Math.sign(dx * -P.vz + dz * P.vx) || 1;
            p.dvx = -P.vz / sp * side * 3.2; p.dvz = P.vx / sp * side * 3.2; p.dodge = 0.7;
          }
        }
      }
      if (p.dodge > 0) { p.dodge -= dt; p.ox += p.dvx * dt; p.oz += p.dvz * dt; p.swing = 1; p.walk += dt * 9; }
      else { p.ox = damp(p.ox, 0, 0.8, dt); p.oz = damp(p.oz, 0, 0.8, dt); }
      const near = hopping && Math.hypot(p.bx - P.x, p.bz - P.z) < 26;
      if (p.fan || near) p.cheer = near || (p.fan && A.showOn);
      p.jump = p.cheer && !p.sit ? Math.max(0, Math.sin(p.walk * 2.6)) * 0.12 : 0;
      p.x = p.bx + p.ox; p.z = p.bz + p.oz;
    }
  }
  function stepBirds(A, dt) {
    const t = A.t;
    A.birds.begin();
    if (!night) for (const f of A.flocks) {
      for (let i = 0; i < f.n; i++) {
        const a = t * f.w + i * (TAU / f.n) * 0.37 + i * 0.11;
        const r = f.r * (1 + 0.12 * Math.sin(i * 1.7 + t * 0.3));
        const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r, y = f.y + Math.sin(t * 0.8 + i) * 1.4 + (i % 3) * 0.6;
        A.birds.add(x, y, z, Math.atan2(-Math.sin(a), Math.cos(a)) * Math.sign(f.w) + (f.w < 0 ? Math.PI : 0), Math.sin(t * 13 + i * 2.1) * 0.75 * (0.6 + 0.4 * Math.sin(t + i)), 0);
      }
    }
    for (const b of A.perched) {
      const dp = P.ok ? Math.hypot(b.x - P.x, b.z - P.z) : 99;
      if (b.mode === 'sit' && dp < 11 && Math.hypot(P.vx, P.vz) > 1) { b.mode = 'fly'; b.ft = 0; b.cx = b.x + (rnd() - 0.5) * 6; b.cz = b.z + (rnd() - 0.5) * 6; }
      if (b.mode === 'fly') {
        b.ft += dt;
        const a = b.ft * 1.3 + b.ph, r = Math.min(7, b.ft * 5);
        b.px = b.cx + Math.cos(a) * r; b.pz = b.cz + Math.sin(a) * r; b.py = b.y + Math.min(6, b.ft * 3);
        A.birds.add(b.px, b.py, b.pz, -a, Math.sin(b.ft * 14 + b.ph) * 0.8, -0.1);
        if (b.ft > 9 && dp > 14) { b.mode = 'land'; b.lt = 0; }
      } else if (b.mode === 'land') {
        b.lt += dt; const k = Math.min(1, b.lt / 2.5);
        const x = b.px + (b.x - b.px) * k, y = b.py + (b.y - b.py) * k, z = b.pz + (b.z - b.pz) * k;
        A.birds.add(x, y, z, b.yaw, Math.sin(b.lt * 14) * 0.6 * (1 - k), 0);
        if (k >= 1) b.mode = 'sit';
      } else {
        A.birds.add(b.x, b.y, b.z, b.yaw + Math.sin(t * 0.7 + b.ph) * 0.25, 0.05, 0);
      }
    }
    A.birds.end();
  }

  function renderArea(A, camPos) {
    const fleet = A.fleet, crowd = A.crowd, blobs = A.blobs, beams = A.beams;
    fleet.begin(); crowd.begin();
    let nb = 0, nbeam = 0, cars = 0, peds = 0;
    const C2 = A.cull * A.cull;
    const blobCap = A.carCap + A.pedCap;
    const putBlob = (x, y, z, sx, sz, yaw) => { if (nb >= blobCap) return; _q.setFromAxisAngle(_up, yaw); _p.set(x, y, z); _s.set(sx, 1, sz); blobs.setMatrixAt(nb++, _m.compose(_p, _q, _s)); _s.set(1, 1, 1); };
    const drawCar = (c) => {
      const dx = c.x - camPos.x, dz = c.z - camPos.z;
      if (dx * dx + dz * dz > C2) return;
      poseWheels(c, c.meta);
      fleet.add(c, c.meta); cars++;
      putBlob(c.x, 0.03, c.z, 2.3, c.meta.len + 0.3, c.yaw);
      if (night && c.lights && !c.parked && nbeam < A.carCap) {
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        _q.setFromAxisAngle(_up, c.yaw); _p.set(c.x + fx * 6, 0.04, c.z + fz * 6); _s.set(3.6, 1, 7.5);
        beams.setMatrixAt(nbeam++, _m.compose(_p, _q, _s)); _s.set(1, 1, 1);
      }
    };
    for (const c of A.cars) drawCar(c);
    for (const c of A.parked) drawCar(c);
    const P2 = Math.min(C2, 70 * 70);
    for (const p of A.peds) {
      const dx = p.x - camPos.x, dz = p.z - camPos.z;
      if (dx * dx + dz * dz > P2) continue;
      if (crowd.n >= crowd.cap) break;
      crowd.add(p); peds++;
      putBlob(p.x, p.y + 0.02, p.z, 0.75, 0.75, 0);
    }
    fleet.end(); crowd.end();
    blobs.count = nb; blobs.instanceMatrix.needsUpdate = true;
    beams.count = nbeam; beams.instanceMatrix.needsUpdate = true;
    stats.cars = cars; stats.peds = peds; stats.birds = A.birds.n;
  }

  // ================================================================ the block (the Cruise level)
  function addBlock(world) {
    const A = makeArea('block', { carCap: low ? 16 : 22, pedCap: low ? 40 : 64, birdCap: 40, cull: 140, pedShadows: true });
    A.parkedSoft = false;
    scene.add(A.group);
    // Lanes: one-way around the block, clockwise from above (east on the north side), the way the player spawns.
    const traffic = ringPath(28 + 4.3, 12 + 4.3, 4.3);
    const cruise = ringPath(28 + 7.8, 12 + 7.8, 7.8);
    const LT = lane(A, traffic, { kind: 'traffic', vmax: 7.2, stops: traffic.corners.map((s) => (s - 0.8 + traffic.len) % traffic.len), passSide: -1 });
    // cruise lane: the line pulls up in front of the car show on the south side and puts on a show
    const showX = -1;
    let showS = 0; { let best = 1e9; for (let s = 0; s < cruise.len; s += 0.5) { const p = ptOn(cruise, s); if (p.z < 0) { const d = Math.abs(p.x - showX); if (d < best) { best = d; showS = s; } } } }
    const LC = lane(A, cruise, { kind: 'cruise', vmax: 2.6, show: { s: showS, hold: 9 } });
    const tKinds = [0, 1, 1, 0, 1];
    const nT = low ? 4 : 5, nC = low ? 5 : 6;
    for (let i = 0; i < nT; i++) addAgent(A, LT, (i / nT) * traffic.len + 3, tKinds[i % tKinds.length], STOCK[i % STOCK.length]);
    const c0 = showS + 40;
    for (let i = 0; i < nC; i++) addAgent(A, LC, (c0 - i * 7.2 + cruise.len) % cruise.len, i % 3 === 1 ? 1 : 0, CANDY[(i * 3) % CANDY.length]);
    LC.front = LC.agents[0];

    // Parked: the inside parking strip (2.15 m off the inner curb), some lifted, plus the car show lot.
    const strip = [
      [-15, 14.15, Math.PI / 2, 0, 'three'], [15.5, 14.15, Math.PI / 2, 1, ''], [-24, -14.15, -Math.PI / 2, 0, 'lay'],
      [-13.5, -14.15, -Math.PI / 2, 1, ''], [8.5, -14.15, -Math.PI / 2, 0, 'nose'],
      [30.35, -4, Math.PI, 0, ''], [30.35, 5.5, Math.PI, 1, 'lay'], [-30.35, 4, 0, 0, 'three'], [-30.35, -5, 0, 1, ''],
    ];
    strip.forEach(([x, z, yaw, k, st], i) => {
      addParked(A, x, z, yaw, k, i % 2 ? CANDY[(i * 5 + 2) % CANDY.length] : STOCK[(i * 2) % STOCK.length], st);
      const along = Math.abs(Math.sin(yaw)) > 0.5;
      world.solid(x, 0.6, z, along ? 2.6 : 1.05, 0.6, along ? 1.05 : 2.6);
    });
    // car show lot: south-center of the block, facing the cruise lane
    const show = [[-5.2, -6.5, 0.35, 0, 'three', '#2a5fd0'], [-0.6, -6.2, 0, 1, 'nose', '#8f2a6e'], [3.8, -6.6, -0.35, 0, 'lay', '#a87a10']];
    show.forEach(([x, z, yaw, k, st, col]) => { addParked(A, x, z, yaw, k, col, st); world.solid(x, 0.6, z, 1.3, 0.6, 2.7); });

    // ---------- props (one merged mesh)
    const kit = new PropKit();
    const put = kit.put.bind(kit), glow = kit.bright.bind(kit);
    const inner = { hx: 26.9, hz: 10.9 };
    // inner sidewalk ring (concrete), between the inner curb and the yards
    {
      const sh = new THREE.Shape(); sh.moveTo(-28, -11.65); sh.lineTo(28, -11.65); sh.lineTo(28, 11.65); sh.lineTo(-28, 11.65); sh.closePath();
      const h = new THREE.Path(); h.moveTo(-26, -9.9); h.lineTo(26, -9.9); h.lineTo(26, 9.9); h.lineTo(-26, 9.9); h.closePath(); sh.holes.push(h);
      const g = new THREE.ShapeGeometry(sh, 2); const uv = g.attributes.uv, pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) * 0.16, pos.getY(i) * 0.16);
      g.rotateX(-Math.PI / 2);
      const walk = new THREE.Mesh(g, world.mats.sidewalk); walk.position.y = 0.07; walk.receiveShadow = true; A.group.add(walk);
    }
    // benches facing the street, trash cans, hydrants, news boxes
    const benches = [[-20, 10.6, Math.PI], [18, 10.6, Math.PI], [-6, -10.6, 0], [20, -10.6, 0], [27, 0, -Math.PI / 2]];
    benches.forEach(([x, z, yaw]) => bench(put, x, z, yaw));
    [[-23.2, 10.7], [21, 10.7], [-9, -10.7], [23, -10.7], [27.1, 3], [-27.1, -2]].forEach(([x, z]) => trashCan(put, x, z));
    [[-26.6, 10.5], [26.6, -10.5], [0, 10.6], [-14, -10.6]].forEach(([x, z]) => hydrant(put, x, z));
    newsBox(put, 10, 10.8, Math.PI, '#2f5f9e'); newsBox(put, 11, 10.8, Math.PI, '#d7d2c4'); newsBox(put, -26.9, 7, -Math.PI / 2, '#2f5f9e');
    // inner street lamps (glow at night) and their light pools
    const lamps = [[-17, 10.9, Math.PI], [3, 10.9, Math.PI], [22, 10.9, Math.PI], [-20, -10.9, 0], [12, -10.9, 0], [27.1, -6, -Math.PI / 2], [-27.1, 6, Math.PI / 2]];
    lamps.forEach(([x, z, yaw]) => lampPost(put, glow, x, z, yaw));
    for (const [x, z, yaw] of lamps) {
      const pool = new THREE.Mesh(new THREE.CircleGeometry(3.6, 20).rotateX(-Math.PI / 2), poolMat);
      pool.position.set(x + Math.sin(yaw) * 2.2, 0.05, z + Math.cos(yaw) * 2.2); A.group.add(pool);
      world.solid(x, 2.6, z, 0.12, 2.6, 0.12);
    }
    // stop signs at the four corners (the traffic stops there)
    const stopTex = canvasTex((g, w, h) => {
      g.clearRect(0, 0, w, h); g.fillStyle = '#f4f2ec'; g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i + 0.5) * TAU / 8; g.lineTo(w / 2 + Math.cos(a) * w * 0.49, h / 2 + Math.sin(a) * h * 0.49); } g.fill();
      g.fillStyle = '#b3201c'; g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i + 0.5) * TAU / 8; g.lineTo(w / 2 + Math.cos(a) * w * 0.44, h / 2 + Math.sin(a) * h * 0.44); } g.fill();
      g.fillStyle = '#f4f2ec'; g.font = '700 70px "Bebas Neue", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', w / 2, h / 2 + 4);
    }, 256, 256);
    const stopMat = new THREE.MeshStandardMaterial({ map: stopTex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5 });
    const stops = traffic.corners.map((s) => ptOn(traffic, (s - 2 + traffic.len) % traffic.len));
    const signs = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.75, 0.75), stopMat, 4);
    stops.forEach((p, i) => {
      // sign stands on the inner corner sidewalk, facing the oncoming traffic
      const sx = p.x - p.tz * -4.5, sz = p.z + p.tx * -4.5;
      const x = clamp(sx, -27.3, 27.3), z = clamp(sz, -11.3, 11.3);
      stopPole(put, x, z);
      _e.set(0, Math.atan2(-p.tx, -p.tz), 0); _q.setFromEuler(_e); _p.set(x, 2.45, z);
      signs.setMatrixAt(i, _m.compose(_p, _q, _s));
      // painted stop bar across the lane
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.012, 0.4), world.mats.concrete);
      bar.position.set(p.x, 0.024, p.z); bar.rotation.y = Math.atan2(p.tx, p.tz); A.group.add(bar);
    });
    signs.castShadow = true; A.group.add(signs);
    // NO CRUISING sign (a South Side joke) and a 25 limit
    const noCruise = label('NO CRUISING', 'TOW AWAY ZONE', '#f4f2ec', '#141414');
    const nc = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.38), new THREE.MeshStandardMaterial({ map: noCruise, roughness: 0.5, side: THREE.DoubleSide }));
    nc.position.set(-27.2, 2.4, 0); nc.rotation.y = -Math.PI / 2; A.group.add(nc); stopPole(put, -27.2, 0.3);
    // taco truck by the market, a canopy over the car show, string lights over the taqueria patio
    tacoTruck(put, glow, 22.6, -2, 0);
    world.solid(22.6, 1.4, -1.6, 1.2, 1.4, 3.4);
    const truckSign = label('TACOS LOS PRIMOS', 'AL PASTOR \u00b7 TRIPAS \u00b7 BARBACOA', '#1f7a5a', '#f6e27a');
    const tsMat = new THREE.MeshStandardMaterial({ map: truckSign, emissive: '#ffd27a', emissiveMap: truckSign, emissiveIntensity: 0.25, roughness: 0.4 });
    const ts = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), tsMat); ts.position.set(22.6 - 1.17, 2.95, -1.6); ts.rotation.y = -Math.PI / 2; A.group.add(ts);
    const ts2 = ts.clone(); ts2.position.x = 22.6 + 1.17; ts2.rotation.y = Math.PI / 2; A.group.add(ts2);
    A.neons = [tsMat];
    kit.at(-0.6, -6.4, 0, (Pp) => {
      for (const [lx, lz] of [[-5, -3.2], [5, -3.2], [-5, 3.2], [5, 3.2]]) Pp(cyl(0.04, 0.04, 2.6, 6), '#c8ccd2', lx, 1.3, lz);
      Pp(box(10.2, 0.08, 6.6), '#f4f2ec', 0, 2.62, 0);
      Pp(box(10.2, 0.32, 0.03), '#1d3c6e', 0, 2.45, -3.3); Pp(box(10.2, 0.32, 0.03), '#1d3c6e', 0, 2.45, 3.3);
      Pp(box(0.7, 0.45, 0.42), '#2d6fb0', -4.4, 0.25, 2.4); Pp(box(0.72, 0.06, 0.44), '#f4f2ec', -4.4, 0.5, 2.4);
    });
    const showBanner = label('SOUTH SIDE CAR CLUB', 'SHOW & SHINE', '#141c2c', '#e7c27a');
    const sb = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15), new THREE.MeshStandardMaterial({ map: showBanner, roughness: 0.5, side: THREE.DoubleSide }));
    sb.position.set(-0.6, 2.05, -9.72); A.group.add(sb);
    // string lights: two sagging runs across the taqueria patio
    const bulbs = [];
    const run = (ax, az, bx, bz, y) => {
      const pts = [];
      for (let i = 0; i <= 14; i++) { const t = i / 14; const p = new THREE.Vector3(ax + (bx - ax) * t, y - Math.sin(Math.PI * t) * 0.55, az + (bz - az) * t); pts.push(p); if (i % 1 === 0) bulbs.push(p); }
      const w = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.01, 3, false), new THREE.MeshStandardMaterial({ color: '#1a1a1a' }));
      A.group.add(w);
    };
    run(-19.3, 0.4, -9, 6.9, 3.6); run(-9, 0.4, -19.3, 6.9, 3.6);
    for (const [x, z] of [[-9, 6.9], [-19.3, 6.9]]) put(cyl(0.06, 0.07, 3.7, 6), '#4a3a28', x, 1.85, z);
    const bulbG = new THREE.SphereGeometry(0.06, 6, 4);
    const bulbsM = new THREE.InstancedMesh(bulbG, bulbMat, bulbs.length);
    bulbs.forEach((p, i) => { _p.set(p.x, p.y - 0.06, p.z); bulbsM.setMatrixAt(i, _m.compose(_p, _q.identity(), _s)); bulbsM.setColorAt(i, _c.set(['#ffd27a', '#7fd0ff', '#9dff9a', '#ff9ad5', '#ffe9a8'][i % 5])); });
    A.group.add(bulbsM);
    // palms inside the block (trunks merged; frond cards instanced)
    const palms = [[-24.5, 8.6, 6.8], [24.8, 8.2, 7.6], [-24, -8.3, 7.3], [8, -9, 6.5]];
    const frondMat = new THREE.MeshStandardMaterial({ map: frondMap(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8, color: '#d5e6c8' });
    const fr = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 3).translate(0, 1.15, 0), frondMat, palms.length * 12);
    let fi = 0;
    for (const [x, z, h] of palms) {
      palmTrunk(put, x, z, h);
      world.solid(x, h / 2, z, 0.3, h / 2, 0.3);
      for (let i = 0; i < 12; i++) { const layer = i < 8 ? 0 : 1; _e.set(layer ? 1.05 : 0.62 + (i % 3) * 0.08, (i / (layer ? 4 : 8)) * TAU + layer * 0.3, 0, 'YXZ'); _q.setFromEuler(_e); _p.set(x, h, z); _s.set(layer ? 0.75 : 1, layer ? 0.72 : 1, 1); fr.setMatrixAt(fi++, _m.compose(_p, _q, _s)); _s.set(1, 1, 1); }
    }
    A.group.add(fr);
    // wrought-iron fence along the show lot back
    for (let x = -6.5; x <= 5.5; x += 0.24) put(box(0.025, 1.1, 0.025), '#1b1c1f', x, 0.62, -2.6);
    put(box(12.1, 0.05, 0.05), '#1b1c1f', -0.5, 1.15, -2.6); put(box(12.1, 0.05, 0.05), '#1b1c1f', -0.5, 0.2, -2.6);
    A.group.add(kit.build(propMat, glowMat));
    A.glowMat = glowMat; A.bulbMat = bulbMat;

    // ---------- people
    const ring = ringPath(inner.hx - 0.3, inner.hz - 0.3, 1.2);
    const nWalk = low ? 8 : 12;
    for (let i = 0; i < nWalk; i++) {
      const p = makePed(0, 0, 0, 0.07);
      Object.assign(p, { path: ring, s: rnd() * ring.len, dir: i % 2 ? 1 : -1, speed: 1.05 + rnd() * 0.45, lane: (i % 2 ? 0.35 : -0.35) });
      A.peds.push(p);
    }
    const stand = (x, z, yaw, o = {}) => { const p = makePed(x, z, yaw, o.y ?? -0.02); Object.assign(p, { bx: x, bz: z }, o); A.peds.push(p); return p; };
    // car show crowd, watching the cars and the cruise line (they cheer when the line puts on a show)
    for (let i = 0; i < (low ? 7 : 11); i++) { const a = rnd() * TAU; const x = -0.6 + Math.cos(a) * (3.2 + rnd() * 3.4), z = -5.8 + Math.sin(a) * 2.6; stand(x, clamp(z, -9.4, -3), Math.atan2(-0.6 - x, -6.4 - z) + (rnd() - 0.5), { fan: true }); }
    for (let i = 0; i < 4; i++) stand(-7 + i * 3.1, -9.6, Math.PI + (rnd() - 0.5) * 0.4, { fan: true });
    // taqueria counter and stools
    for (const [x, sit] of [[-16.2, 1], [-14, 1], [-11.8, 1], [-17.6, 0], [-13, 0]]) stand(x, sit ? 1.55 : 1.0, Math.PI, { sit: !!sit, y: sit ? 0.33 : -0.02 });
    for (let i = 0; i < 3; i++) stand(-12 - i * 2.3, 4 + rnd() * 2, rnd() * TAU, { talk: true });
    // taco truck line
    for (let i = 0; i < 4; i++) stand(20.6, -1.2 + i * 0.95, 0.15 * (rnd() - 0.5) - Math.PI / 2 + Math.PI, { y: -0.02 });
    A.peds[A.peds.length - 4].yaw = Math.PI / 2;
    // market front
    for (let i = 0; i < 4; i++) stand(7 + i * 2.6, 7.2 + rnd(), rnd() * TAU, { talk: rnd() < 0.7 });
    // bench sitters
    benches.slice(0, 4).forEach(([x, z, yaw], i) => { if (i % 2 === 0 || !low) stand(x - 0.4 + i * 0.2, z + Math.cos(yaw) * 0.08, yaw, { sit: true, y: 0.07 + 0.38 }); });
    // porch hangouts on the outer houses
    for (const [x, z] of [[-30, 22.7], [8, 22.7], [32, 22.7], [-16, -22.7], [12, -22.7]]) {
      stand(x - 1.2, z, z > 0 ? Math.PI : 0, { y: 0.42, talk: true });
      if (rnd() < 0.7) stand(x + 0.9, z, (z > 0 ? Math.PI : 0) + 0.5, { y: 0.42, talk: true });
    }

    // ---------- birds: two flocks, pigeons on the power lines
    A.flocks.push({ x: 0, z: 0, y: 22, r: 26, w: 0.22, n: 9 }, { x: -20, z: 10, y: 30, r: 14, w: -0.3, n: 6 });
    const poles = [[-38, 24.5], [-16, 24.6], [8, 24.4], [30, 24.6], [-38, -24.5], [-12, -24.6], [14, -24.4], [36, -24.5]];
    for (let k = 0; k < poles.length - 1; k++) {
      const a = poles[k], b = poles[k + 1]; if (Math.abs(a[1] - b[1]) > 2) continue;
      for (let i = 0; i < 4; i++) {
        const t = 0.2 + rnd() * 0.6, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, y = 7.7 - Math.sin(Math.PI * t) * 0.7 + 0.06;
        A.perched.push({ x, y, z, yaw: (rnd() < 0.5 ? 0 : Math.PI), mode: 'sit', ph: rnd() * TAU, px: x, py: y, pz: z, cx: x, cz: z, ft: 0, lt: 0 });
      }
    }
    A.update = (dt, car, camPos) => {
      stepLane(A, LT, dt, camPos);
      stepLane(A, LC, dt, camPos);
      const front = LC.front;
      let d = showS - front.s; d = ((d % cruise.len) + cruise.len) % cruise.len;
      A.showOn = d < 2 && front.v < 0.3;
      for (const ag of LC.agents) { if (!hydraulics(ag, dt, A.showOn)) settle(ag, dt); }
      for (const ag of LT.agents) settle(ag, dt);
      stepPeds(A, dt, car);
    };
    return A;
  }

  // ================================================================ city maps: cheap life near the GO spots
  function addCity(id, c) {
    if (areas.some((a) => a.key === id) || !c.free || !c.places) return;
    const A = makeArea(id, { carCap: low ? 14 : 20, pedCap: low ? 40 : 64, birdCap: 24, cull: 170, pedShadows: false, city: c });
    scene.add(A.group);
    A.group.visible = false;
    const free = (x, z) => c.free(x, z);
    const ox = c.off.x, oz = c.off.z;
    const lineFree = (x, z, rx, rz, lat) => free(x + rx * lat, z + rz * lat) && free(x + rx * (lat + 1), z + rz * (lat + 1)) && free(x + rx * (lat - 1), z + rz * (lat - 1));
    const used = [];
    let laneCount = 0;
    const placesW = c.places.map((p) => ({ ...p, wx: p.x + ox, wz: p.z + oz }));
    placesW.forEach((pl, pi) => {
      const fx = Math.sin(pl.yaw), fz = Math.cos(pl.yaw), rx = fz, rz = -fx;
      // straight free run through the spot, both lanes (2.3 m either side of the spawn line) clear
      const scan = (sgn) => { let s = 0, miss = 0; while (s < 260) { const x = pl.wx + fx * s * sgn, z = pl.wz + fz * s * sgn; if (lineFree(x, z, rx, rz, 2.3) && lineFree(x, z, rx, rz, -2.3)) miss = 0; else if (++miss > 2) break; s++; } return Math.max(0, s - 3); };
      const f = scan(1), b = scan(-1);
      const dup = used.some((u) => Math.abs(u.fx * fx + u.fz * fz) > 0.9 && Math.abs((pl.wx - u.x) * u.rx + (pl.wz - u.z) * u.rz) < 8 && Math.abs((pl.wx - u.x) * u.fx + (pl.wz - u.z) * u.fz) < u.len);
      if (f + b >= 90 && !dup && laneCount < 6) {
        used.push({ x: pl.wx, z: pl.wz, fx, fz, rx, rz, len: Math.max(f, b) });
        const a0 = [pl.wx - fx * b, pl.wz - fz * b], a1 = [pl.wx + fx * f, pl.wz + fz * f];
        const cruiseP = new Path([[a0[0] + rx * 2.3, a0[1] + rz * 2.3], [a1[0] + rx * 2.3, a1[1] + rz * 2.3]], false);
        const trafficP = new Path([[a1[0] - rx * 2.3, a1[1] - rz * 2.3], [a0[0] - rx * 2.3, a0[1] - rz * 2.3]], false);
        const LCc = lane(A, cruiseP, { kind: 'cruise', vmax: 2.8 });
        const LTc = lane(A, trafficP, { kind: 'traffic', vmax: 8 });
        const nC = pi === 0 ? 4 : 3;
        for (let i = 0; i < nC; i++) addAgent(A, LCc, Math.min(cruiseP.len - 8, b + 12 + (nC - i) * 7.4), i % 3 === 1 ? 1 : 0, CANDY[(i * 4 + pi * 3) % CANDY.length]);
        for (let i = 0; i < 2; i++) addAgent(A, LTc, 10 + i * trafficP.len * 0.45, (i + pi) % 2, STOCK[(i * 3 + pi) % STOCK.length]);
        laneCount++;
      }
      // a crowd on the free side of the spot, facing the street, cheering the cruise line and hops
      for (const side of [1, -1]) {
        const lat = 6.2 * side;
        const cx = pl.wx + rx * lat + fx * 9, cz = pl.wz + rz * lat + fz * 9;
        if (!free(cx, cz)) continue;
        const n = low ? 5 : 8;
        for (let i = 0; i < n; i++) {
          const x = cx + fx * (i - n / 2) * 1.1 + rx * side * (rnd() * 1.6), z = cz + fz * (i - n / 2) * 1.1 + rz * side * (rnd() * 1.6);
          if (!free(x, z)) continue;
          const p = makePed(x, z, Math.atan2(-rx * side, -rz * side) + (rnd() - 0.5) * 0.6, 0);
          Object.assign(p, { bx: x, bz: z, fan: i % 2 === 0 });
          A.peds.push(p);
        }
        // a couple of walkers on that sidewalk
        const wlat = 7.8 * side;
        const w0 = [pl.wx + rx * wlat - fx * 25, pl.wz + rz * wlat - fz * 25], w1 = [pl.wx + rx * wlat + fx * 30, pl.wz + rz * wlat + fz * 30];
        let ok = true; for (let t = 0; t <= 1; t += 0.1) if (!free(w0[0] + (w1[0] - w0[0]) * t, w0[1] + (w1[1] - w0[1]) * t)) { ok = false; break; }
        if (ok) { const wp = new Path([w0, w1], false); for (let i = 0; i < 3; i++) { const p = makePed(0, 0, 0, 0); Object.assign(p, { path: wp, s: rnd() * wp.len, dir: i % 2 ? 1 : -1, speed: 1.1 + rnd() * 0.4, lane: (i - 1) * 0.5 }); A.peds.push(p); } }
        // parked lowriders at the curb beyond the crowd
        for (const k of [20, 27]) {
          const plat = 4.6 * -side;
          const x = pl.wx + rx * plat + fx * k, z = pl.wz + rz * plat + fz * k;
          let fits = true; for (const [a, l] of [[0, 0], [2.6, 0], [-2.6, 0], [0, 1], [0, -1]]) if (!free(x + fx * a + rx * l, z + fz * a + rz * l)) fits = false;
          if (!fits) continue;
          addParked(A, x, z, pl.yaw, (k + pi) % 2, (k === 20 ? CANDY : STOCK)[(pi * 2 + k) % 9], k === 20 && pi % 2 ? 'three' : '');
          if (c.solid) c.solid(x - ox, 0.6, z - oz, 1.05, 0.6, 2.6, pl.yaw);
        }
        break;
      }
      if (pi < 3) A.flocks.push({ x: pl.wx + rx * 10, z: pl.wz + rz * 10, y: 24 + pi * 4, r: 18 + pi * 4, w: pi % 2 ? -0.25 : 0.2, n: 7 });
    });
    for (const L of A.lanes) if (L.kind === 'cruise') L.front = L.agents[L.agents.length - 1];
    A.update = (dt, car, camPos) => {
      for (const L of A.lanes) {
        const mid = ptOn(L.path, L.path.len / 2);
        if (Math.hypot(mid.x - camPos.x, mid.z - camPos.z) > L.path.len / 2 + 220) continue; // far lanes sleep
        stepLane(A, L, dt, camPos);
        for (const ag of L.agents) { if (!(L.kind === 'cruise' && hydraulics(ag, dt, false))) settle(ag, dt); }
      }
      A.showOn = A.lanes.some((L) => L.kind === 'cruise' && L.agents.some((g) => g.move === 'hop'));
      stepPeds(A, dt, car);
    };
    return A;
  }

  // ================================================================ per frame
  let active = null;
  const camPos = new THREE.Vector3();
  function update(dt, { camera, car, key, playing }) {
    const t0 = performance.now();
    dt = Math.min(dt, 0.05);
    for (const A of areas) A.group.visible = A.key === key;
    active = areas.find((A) => A.key === key) || null;
    if (!active) return;
    camPos.copy(camera.position);
    if (car && playing) {
      const b = car.chassis;
      P.x = b.position.x; P.z = b.position.z; P.vx = b.velocity.x; P.vz = b.velocity.z;
      _q.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w); _p.set(0, 0, 1).applyQuaternion(_q);
      const l = Math.hypot(_p.x, _p.z) || 1; P.fx = _p.x / l; P.fz = _p.z / l; P.ok = true;
    } else P.ok = false;
    active.t += dt;
    active.update(dt, car, camPos);
    if (car && playing) contact(active, car, dt);
    stepBirds(active, dt);
    renderArea(active, camPos);
    // neon flicker on the block at night
    if (night && active.neons) { const f = (Math.sin(active.t * 23) > 0.97 && Math.sin(active.t * 3.1) > 0.4) ? 0.35 : 1; active.neons[0].emissiveIntensity = 2.2 * f; }
    stats.ms = stats.ms * 0.9 + (performance.now() - t0) * 0.1;
  }
  function setNight(n) {
    night = n;
    carMats.Lamp.emissiveIntensity = n ? 3.2 : 0.15;
    carMats.Tail.emissiveIntensity = n ? 2.6 : 0.12;
    poolMat.opacity = n ? 0.55 : 0;
    beamMat.opacity = n ? 0.32 : 0;
    glowMat.color.set(n ? '#ffffff' : '#6b6250');
    bulbMat.color.set(n ? '#ffffff' : '#5a5040');
    for (const A of areas) if (A.neons) A.neons.forEach((m) => { m.emissiveIntensity = n ? 2.2 : 0.25; });
  }
  return { addBlock, addCity, update, setNight, stats, areas };
}

// Stars for the night sky: a fixed point cloud parented to the sky dome (it follows the camera).
export function makeStars(radius = 170) {
  const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rnd(), v = 0.06 + rnd() * 0.94; const th = u * TAU, y = v; const r = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(th) * r * radius; pos[i * 3 + 1] = y * radius; pos[i * 3 + 2] = Math.sin(th) * r * radius;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: '#dfe6ff', size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false });
  const pts = new THREE.Points(g, m); pts.visible = false; pts.frustumCulled = false; pts.renderOrder = -1;
  return pts;
}
