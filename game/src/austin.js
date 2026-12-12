// South Austin: real street layout from OpenStreetMap, streamed in 250 m tiles around the car.
//   S 1st St (from Elizabeth/Oltorf south past Ben White to William Cannon), S Congress, the cross streets,
//   building footprints and heights, shop names, trees; Texas Hill Country rolling out at the edges;
//   downtown skyline and the Capitol in the distance. Map data (c) OpenStreetMap contributors, ODbL.
// Local frame: +X east, -Z north, metres, origin near S 1st & Live Oak. The whole map sits at OFF so it never
// overlaps the block. Tiles are built a few milliseconds at a time and dropped again behind you; how far
// ahead it builds depends on the quality preset (phones get a shorter draw distance and fewer trees).
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND, CHASSIS } from './vehicle.js';
import { canvasTex, frondMap } from './world.js';

export const OFF = new THREE.Vector3(4000, 0, 0);
export const SUN_DIR = new THREE.Vector3(8, 24, 12).normalize();
const DATA = 'assets/sa/';
const VER = '1';

// detail = radius (m) buildings and trees are built to; terrain = radius of hills/ground; the rest thins the scenery.
const LOD = {
  low: { det: 210, ter: 380, trees: 0.28, hillTrees: 8, rocks: 4, signs: 4, blades: 2, palms: 6, hi: false, glass: false },
  medium: { det: 290, ter: 470, trees: 0.5, hillTrees: 16, rocks: 7, signs: 7, blades: 3, palms: 10, hi: false, glass: true },
  high: { det: 420, ter: 640, trees: 1, hillTrees: 46, rocks: 16, signs: 14, blades: 6, palms: 40, hi: true, glass: true },
  ultra: { det: 500, ter: 780, trees: 1, hillTrees: 60, rocks: 22, signs: 18, blades: 8, palms: 60, hi: true, glass: true },
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * s(xf) + (c - a) * s(zf) + (a - b - c + d) * s(xf) * s(zf);
}
const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// Flat-shaded triangle soup with per-vertex colour and uv.
class Mesher {
  constructor() { this.p = []; this.u = []; this.c = []; }
  tri(a, b, c, ua, ub, uc, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.u.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    for (let i = 0; i < 3; i++) this.c.push(col[0], col[1], col[2]);
  }
  get empty() { return this.p.length === 0; }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
const WHITE = [1, 1, 1];
const colOf = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

// Ribbon along a polyline. off = lateral offset of its centre, w = width, uvk = world uv scale.
function ribbon(m, pts, off, w, y, uvk, col = WHITE) {
  const n = pts.length;
  const N = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    N.push([-tz, tx]);
  }
  const L = [], Rr = [];
  for (let i = 0; i < n; i++) {
    const k = N[i];
    L.push([pts[i][0] + k[0] * (off + w / 2), pts[i][1] + k[1] * (off + w / 2)]);
    Rr.push([pts[i][0] + k[0] * (off - w / 2), pts[i][1] + k[1] * (off - w / 2)]);
  }
  const V = (q) => [q[0], y, q[1]];
  const U = (q) => [q[0] * uvk, q[1] * uvk];
  for (let i = 0; i < n - 1; i++) {
    m.tri(V(L[i]), V(L[i + 1]), V(Rr[i]), U(L[i]), U(L[i + 1]), U(Rr[i]), col);
    m.tri(V(Rr[i]), V(L[i + 1]), V(Rr[i + 1]), U(Rr[i]), U(L[i + 1]), U(Rr[i + 1]), col);
  }
}
function polyLen(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return c;
}
function pointAt(pts, cum, s) {
  let i = 1;
  while (i < pts.length - 1 && cum[i] < s) i++;
  const a = pts[i - 1], b = pts[i];
  const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
}
function segDist(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  const x = a[0] + dx * t, z = a[1] + dz * t;
  return { d: Math.hypot(px - x, pz - z), x, z, t };
}
const pairs = (flat) => { const o = []; for (let i = 0; i + 1 < flat.length; i += 2) o.push([flat[i], flat[i + 1]]); return o; };

function signTex(text, theme, w = 768, h = 192) {
  return canvasTex((g) => {
    g.fillStyle = theme.bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = theme.edge;
    g.lineWidth = 7;
    g.strokeRect(9, 9, w - 18, h - 18);
    let size = 96;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    do {
      g.font = '700 ' + size + 'px "Bebas Neue", Impact, "Arial Narrow", sans-serif';
      size -= 4;
    } while (g.measureText(text).width > w - 60 && size > 28);
    g.shadowColor = theme.glow || 'transparent';
    g.shadowBlur = theme.glow ? 14 : 0;
    g.fillStyle = theme.fg;
    g.fillText(text, w / 2, h / 2 + 4);
  }, w, h);
}
const THEMES = {
  restaurant: { bg: '#8e1d1d', fg: '#ffe9a0', edge: '#e7c27a' },
  fast_food: { bg: '#b3261e', fg: '#fff3c4', edge: '#ffd24a' },
  cafe: { bg: '#134f4c', fg: '#fff2dc', edge: '#e8b86b' },
  bakery: { bg: '#e9a8b8', fg: '#5a1d33', edge: '#fff2f4' },
  pub: { bg: '#10351f', fg: '#f4d27a', edge: '#c9a24a', glow: '#7dff9a' },
  bar: { bg: '#10351f', fg: '#f4d27a', edge: '#c9a24a', glow: '#7dff9a' },
  fuel: { bg: '#e8e6df', fg: '#c1121f', edge: '#c1121f' },
  default: { bg: '#16233a', fg: '#f6efe0', edge: '#e0b35c' },
};
const FILL = ['TACOS', 'BARBER', 'LLANTAS', 'TAMALES', 'LICORES', 'VINTAGE', 'BOOTS', 'LAUNDRY', 'PAWN', 'NAILS', 'SNOW CONES', 'RECORDS', 'CELL REPAIR', 'PANADERIA', 'TAQUERIA', 'MARISCOS'];
const FTHEME = [THEMES.restaurant, THEMES.cafe, THEMES.default, THEMES.pub, THEMES.bakery, THEMES.fast_food];
const YR = [0.012, 0.02, 0.026, 0.032, 0.038, 0.044];

export async function buildAustin(ctx) {
  const { scene, physics, mats, groundMat } = ctx;
  let lod = LOD[ctx.quality] || LOD.medium;
  const onProgress = ctx.onProgress || (() => {});
  const [index, fieldBuf] = await Promise.all([
    fetch(DATA + 'index.json?v=' + VER).then((r) => r.json()),
    fetch(DATA + 'field.bin?v=' + VER).then((r) => r.arrayBuffer()),
  ]);
  const field = new Uint8Array(fieldBuf);
  const B = index.bounds, TILE = index.tile, FC = index.field.cell, FNX = index.field.nx, FNZ = index.field.nz;
  const tileSet = new Set(index.tiles);
  const R = rng(1962);
  const root = new THREE.Group();
  root.position.copy(OFF);
  root.visible = false;
  scene.add(root);
  const neons = [];
  const glowGlass = [];
  const landmarks = [];
  let night = false;

  // ---------- the map's own spine (S 1st by the start) ----------
  const spine = index.spine;
  const spineCum = polyLen(spine);
  const spineLen = spineCum[spineCum.length - 1];
  const keyOf = (x, z) => Math.floor((x - B.x0) / TILE) + '_' + Math.floor((z - B.z0) / TILE);
  const keyAtS = (s) => { const p = pointAt(spine, spineCum, s); return keyOf(p.x, p.z); };
  const muralKeys = [keyAtS(250), keyAtS(620)];
  const rimKey = keyAtS(380);

  function solid(x, y, z, hx, hy, hz, yaw = 0) {
    const b = new CANNON.Body({ mass: 0, material: groundMat, collisionFilterGroup: GROUND, collisionFilterMask: CHASSIS });
    b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
    b.position.set(x + OFF.x, y, z + OFF.z);
    b.quaternion.setFromEuler(0, yaw, 0);
    physics.addBody(b);
    return b;
  }

  // ---------- distance to the nearest road (20 m field) and the Hill Country height map ----------
  const cellD = (i, j) => field[Math.max(0, Math.min(FNZ - 1, j)) * FNX + Math.max(0, Math.min(FNX - 1, i))];
  function roadDist(x, z) {
    const fx = (x - B.x0) / FC - 0.5, fz = (z - B.z0) / FC - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = cellD(i, j), b = cellD(i + 1, j), c = cellD(i, j + 1), d = cellD(i + 1, j + 1);
    const v = a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
    const ox = Math.max(B.x0 - x, 0, x - B.x1), oz = Math.max(B.z0 - z, 0, z - B.z1);
    return v + Math.hypot(ox, oz);
  }
  const hillAmp = (x, z) => 16 + 36 * smooth(-x, 500, 3200) + 14 * smooth(z, 3200, 5800);
  function height(x, z) {
    const env = smooth(roadDist(x, z), 80, 300);
    if (env <= 0) return 0;
    const n = 0.55 * vnoise(x / 280, z / 280) + 0.28 * vnoise(x / 115 + 7, z / 115) + 0.12 * vnoise(x / 48 + 3, z / 48) + 0.05 * vnoise(x / 20, z / 20);
    const rg = 1 - Math.abs(vnoise(x / 360 + 11, z / 360 - 4) * 2 - 1);
    const base = 0.62 * n + 0.38 * rg * rg;
    return env * (hillAmp(x, z) * (base * 1.5 - 0.3) + 4);
  }

  // textures and shared materials
  const tl = new THREE.TextureLoader();
  const ltex = (name, srgb) => tl.loadAsync('assets/tex/' + name + '.webp').then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  const [gDiff, gNor, gRough, rDiff, rNor] = await Promise.all([
    ltex('hill_grass_diff', true), ltex('hill_grass_nor', false), ltex('hill_grass_rough', false), ltex('hill_rock_diff', true), ltex('hill_rock_nor', false),
  ]);
  const terrainMat = new THREE.MeshStandardMaterial({ map: gDiff, normalMap: gNor, roughnessMap: gRough, vertexColors: true, roughness: 1, envMapIntensity: 0.55 });
  terrainMat.normalScale.set(1.1, 1.1);
  const rockMat = new THREE.MeshStandardMaterial({ map: rDiff, normalMap: rNor, color: '#d8d0c0', roughness: 0.95, envMapIntensity: 0.5, flatShading: true });
  const asphalt = mats.asphalt.clone();
  asphalt.vertexColors = true;
  const walkMat = mats.sidewalk.clone();
  walkMat.vertexColors = true;
  const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', roughness: 0.65, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const styleMats = { stucco: mats.stucco.clone(), brick: mats.brick.clone(), wood: mats.wood.clone() };
  for (const m of Object.values(styleMats)) { m.vertexColors = true; m.envMapIntensity = 0.7; }
  const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', roughness: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#27465b', roughness: 0.1, metalness: 0.55, envMapIntensity: 1.5, emissive: new THREE.Color('#ffb870'), emissiveIntensity: 0 });
  glowGlass.push(glassMat);
  const awnMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', roughness: 0.7, side: THREE.DoubleSide });
  const poleMat = new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 0.95 });
  const wireMat = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.6 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, envMapIntensity: 0.4 });
  const cedarMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, envMapIntensity: 0.35 });
  const barkM = mats.bark.clone();
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: '#8d7355', roughness: 0.95 });
  const frondMat = new THREE.MeshStandardMaterial({ map: frondMap(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, transparent: false });
  const signGeo = new THREE.BoxGeometry(1, 1, 0.14);

  // shared tree geometry (oak canopy at two detail levels, trunk, cedar, boulder)
  function canopyGeoFor(detail) {
    const parts = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.4, rr = i === 0 ? 0 : 2.1;
      const ico = new THREE.IcosahedronGeometry(2.3 + (i % 3) * 0.35, detail);
      ico.translate(Math.cos(ang) * rr, 6.2 + (i % 2) * 0.9 - (i === 0 ? 0 : 0.4), Math.sin(ang) * rr);
      parts.push(ico.index ? ico.toNonIndexed() : ico);
    }
    const g = mergeGeometries(parts);
    g.computeVertexNormals();
    return g;
  }
  const canopyHi = canopyGeoFor(1), canopyLo = canopyGeoFor(0);
  const trunkGeo = new THREE.CylinderGeometry(0.34, 0.6, 4.6, 7);
  trunkGeo.translate(0, 2.3, 0);
  const cedarGeo = (() => {
    const c = new THREE.ConeGeometry(1.9, 6.8, 7, 1);
    c.translate(0, 4.1, 0);
    const t = new THREE.CylinderGeometry(0.15, 0.25, 1.4, 5);
    t.translate(0, 0.7, 0);
    const g = mergeGeometries([c, t]);
    g.computeVertexNormals();
    return g;
  })();
  const boulderGeo = new THREE.IcosahedronGeometry(1, 1);

  // ---------- terrain patches ----------
  const TN = 25, TS = TILE / TN;
  const cTown = [1.34, 1.22, 0.9], cGreen = [0.9, 1.14, 0.62], cGold = [1.3, 1.18, 0.74], cRock = [1.55, 1.5, 1.4];
  const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  function terrainMesh(i, j) {
    const x0 = B.x0 + i * TILE, z0 = B.z0 + j * TILE;
    const V = (TN + 1) * (TN + 1);
    const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), uv = new Float32Array(V * 2), col = new Float32Array(V * 3);
    for (let b = 0; b <= TN; b++) for (let a = 0; a <= TN; a++) {
      const x = x0 + a * TS, z = z0 + b * TS, k = b * (TN + 1) + a;
      const y = height(x, z);
      const hx = height(x + 2, z) - height(x - 2, z), hz = height(x, z + 2) - height(x, z - 2);
      const nx = -hx / 4, nz = -hz / 4, l = Math.hypot(nx, 1, nz);
      pos[k * 3] = x; pos[k * 3 + 1] = y - 0.06; pos[k * 3 + 2] = z;
      nor[k * 3] = nx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = nz / l;
      uv[k * 2] = x / 9; uv[k * 2 + 1] = z / 9;
      const d = roadDist(x, z), slope = Math.hypot(hx, hz) / 4;
      const patch = vnoise(x / 70 + 3, z / 70) * 0.7 + vnoise(x / 23, z / 23 + 9) * 0.3;
      let c = mixc(cTown, mixc(cGreen, cGold, smooth(patch, 0.35, 0.75)), smooth(d, 70, 220));
      c = mixc(c, cRock, smooth(slope, 0.32, 0.8));
      col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
    }
    const idx = [];
    for (let b = 0; b < TN; b++) for (let a = 0; a < TN; a++) {
      const p = b * (TN + 1) + a;
      idx.push(p, p + TN + 1, p + 1, p + 1, p + TN + 1, p + TN + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, terrainMat);
    m.receiveShadow = true;
    return m;
  }

  // ---------- main-road segment index (for shop fronts, signs, which walls face the street) ----------
  const MH = 30;
  const mainHash = new Map();
  const registeredMain = new Set();
  function registerMain(key, data) {
    if (registeredMain.has(key)) return;
    registeredMain.add(key);
    for (const r of data.r) {
      if (!r[3] || r[0] < 3 || r[4]) continue;
      const pts = pairs(r[5]);
      for (let i = 1; i < pts.length; i++) {
        const s = { a: pts[i - 1], b: pts[i], w: r[1] };
        const x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0]), z0 = Math.min(s.a[1], s.b[1]), z1 = Math.max(s.a[1], s.b[1]);
        for (let ci = Math.floor(x0 / MH); ci <= Math.floor(x1 / MH); ci++) for (let cj = Math.floor(z0 / MH); cj <= Math.floor(z1 / MH); cj++) {
          const k = ci * 100003 + cj;
          if (!mainHash.has(k)) mainHash.set(k, []);
          mainHash.get(k).push(s);
        }
      }
    }
  }
  function nearMain(x, z) {
    let best = { d: 1e9 };
    const ci = Math.floor(x / MH), cj = Math.floor(z / MH);
    for (let i = ci - 2; i <= ci + 2; i++) for (let j = cj - 2; j <= cj + 2; j++) {
      const l = mainHash.get(i * 100003 + j);
      if (!l) continue;
      for (const s of l) {
        const r = segDist(x, z, s.a, s.b);
        if (r.d < best.d) best = { d: r.d, x: r.x, z: r.z, w: s.w };
      }
    }
    return best;
  }

  // ---------- shared sign textures (ref-counted so a dropped tile frees them) ----------
  const signCache = new Map();
  function getSign(D, text, theme, w = 768, h = 192) {
    const key = text + '|' + w;
    let e = signCache.get(key);
    if (!e) {
      const tex = signTex(text, theme, w, h);
      const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: night ? 1.9 : 0.1 });
      neons.push(m);
      e = { tex, m, refs: 0 };
      signCache.set(key, e);
    }
    e.refs++;
    D.signs.push(key);
    return e.m;
  }
  function releaseSigns(D) {
    for (const key of D.signs) {
      const e = signCache.get(key);
      if (!e) continue;
      if (--e.refs <= 0) {
        e.tex.dispose(); e.m.dispose();
        const i = neons.indexOf(e.m);
        if (i >= 0) neons.splice(i, 1);
        signCache.delete(key);
      }
    }
    D.signs.length = 0;
  }

  // ---------- murals, made once ----------
  const muralCache = {};
  function muralTex(kind) {
    if (muralCache[kind]) return muralCache[kind];
    const RR = rng(kind === 'greet' ? 11 : 12);
    muralCache[kind] = canvasTex((g, w, h) => {
      if (kind === 'greet') {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#2b7fd4'); sky.addColorStop(1, '#bfe3f5');
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        const letters = 'GREETINGS FROM AUSTIN'.split(' ');
        const rows = [letters[0], letters[1] + ' ' + letters[2]];
        const fills = [['#ffcf3d', '#ff7a2f'], ['#37c6a4', '#1b7f9e'], ['#ff6b6b', '#c1121f'], ['#8ed16f', '#2f8f4e']];
        rows.forEach((row, ri) => {
          const size = ri === 0 ? h * 0.46 : h * 0.4;
          g.font = '900 ' + size + 'px Impact, "Bebas Neue", sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          let x = w / 2 - g.measureText(row).width / 2;
          for (const ch of row) {
            const cw = g.measureText(ch).width;
            const gr = g.createLinearGradient(0, h * (ri ? 0.55 : 0.1), 0, h * (ri ? 0.95 : 0.55));
            const f = fills[Math.floor(RR() * fills.length)];
            gr.addColorStop(0, f[0]); gr.addColorStop(1, f[1]);
            g.lineWidth = size * 0.07; g.strokeStyle = '#fff8e6'; g.strokeText(ch, x + cw / 2, h * (ri ? 0.76 : 0.32));
            g.fillStyle = gr; g.fillText(ch, x + cw / 2, h * (ri ? 0.76 : 0.32));
            x += cw;
          }
        });
        g.fillStyle = '#5a9a3c'; g.fillRect(0, h * 0.94, w, h * 0.06);
      } else {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#ffcf6a'); sky.addColorStop(0.6, '#ff7a3d'); sky.addColorStop(1, '#8a2d6b');
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(255,240,190,0.5)';
        for (let i = 0; i < 14; i++) {
          g.beginPath(); g.moveTo(w / 2, h * 0.78); g.arc(w / 2, h * 0.78, w, -Math.PI + i * (Math.PI / 14), -Math.PI + (i + 0.5) * (Math.PI / 14)); g.closePath(); g.fill();
        }
        g.fillStyle = '#fff4c4'; g.beginPath(); g.arc(w / 2, h * 0.78, h * 0.22, Math.PI, 0); g.fill();
        g.fillStyle = '#1d2a52'; g.fillRect(0, h * 0.78, w, h * 0.22);
        for (let i = 0; i < 38; i++) {
          const x = RR() * w, y = h * (0.8 + RR() * 0.16);
          g.strokeStyle = '#3d8a3c'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y + 26); g.lineTo(x, y); g.stroke();
          g.fillStyle = ['#3b4fd6', '#5a6cf0', '#7c8bff'][i % 3]; g.beginPath(); g.arc(x, y - 4, 6, 0, 7); g.fill();
        }
        g.font = '900 ' + h * 0.2 + 'px Impact, "Bebas Neue", sans-serif';
        g.textAlign = 'center'; g.fillStyle = '#fff8e6'; g.strokeStyle = '#7a1d3a'; g.lineWidth = 6;
        g.strokeText('LOWRIDE LIFE', w / 2, h * 0.3); g.fillText('LOWRIDE LIFE', w / 2, h * 0.3);
        g.font = '700 ' + h * 0.09 + 'px "Bebas Neue", Impact, sans-serif';
        g.fillText('SOUTH 1ST  ·  SOUTH SIDE', w / 2, h * 0.46);
      }
    }, 1024, 512);
    return muralCache[kind];
  }
  let rimBits = null;
  function rimShared() {
    if (rimBits) return rimBits;
    const door = canvasTex((g, cw, ch) => {
      g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, cw, ch);
      g.strokeStyle = '#8c9096'; g.lineWidth = 3;
      for (let y = 0; y < ch; y += ch / 9) { g.beginPath(); g.moveTo(0, y); g.lineTo(cw, y); g.stroke(); }
    }, 256, 256);
    const wheelTex = canvasTex((g, cw) => {
      const c = cw / 2;
      g.fillStyle = '#111'; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
      g.fillStyle = '#f4f4f4'; g.beginPath(); g.arc(c, c, c * 0.84, 0, 7); g.fill();
      g.fillStyle = '#111'; g.beginPath(); g.arc(c, c, c * 0.62, 0, 7); g.fill();
      g.fillStyle = '#d6d9dd'; g.beginPath(); g.arc(c, c, c * 0.6, 0, 7); g.fill();
      g.strokeStyle = '#8b9096'; g.lineWidth = 1.6;
      for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; g.beginPath(); g.moveTo(c + Math.cos(a) * c * 0.1, c + Math.sin(a) * c * 0.1); g.lineTo(c + Math.cos(a + 0.5) * c * 0.58, c + Math.sin(a + 0.5) * c * 0.58); g.stroke(); }
      g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(c, c, c * 0.1, 0, 7); g.fill();
    }, 256, 256);
    rimBits = {
      dm: new THREE.MeshStandardMaterial({ map: door, roughness: 0.5, metalness: 0.5 }),
      wm: new THREE.MeshStandardMaterial({ map: wheelTex, roughness: 0.3, metalness: 0.6, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide }),
      tireM: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.95 }),
      bayGeo: new THREE.PlaneGeometry(3.4, 2.7), discGeo: new THREE.PlaneGeometry(1.1, 1.1), tireGeo: new THREE.TorusGeometry(0.36, 0.17, 8, 16),
    };
    return rimBits;
  }

  function rectFit(poly) {
    let best = null;
    for (let a = 0; a < 90; a += 5) {
      const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const [x, z] of poly) {
        const u = x * c + z * s, v = -x * s + z * c;
        x0 = Math.min(x0, u); x1 = Math.max(x1, u); z0 = Math.min(z0, v); z1 = Math.max(z1, v);
      }
      const area = (x1 - x0) * (z1 - z0);
      if (!best || area < best.area) best = { area, a: a * Math.PI / 180, x0, x1, z0, z1 };
    }
    const c = Math.cos(best.a), s = Math.sin(best.a);
    const mu = (best.x0 + best.x1) / 2, mv = (best.z0 + best.z1) / 2;
    return { cx: mu * c - mv * s, cz: mu * s + mv * c, hw: (best.x1 - best.x0) / 2, hd: (best.z1 - best.z0) / 2, yaw: -best.a, area: best.area };
  }

  const PAL = {
    house: ['#f4d9b5', '#e8b58a', '#cfe6cf', '#f7e08a', '#a9d3dc', '#f3b8a4', '#ffffff', '#e6a1a1'],
    shop: ['#f6e7c1', '#f0b429', '#e0603f', '#4fb8a8', '#f4ede0', '#ee7f9f', '#4f9be0', '#e8d29a', '#c8553d', '#7bc96f'],
  };
  const BRICKS = ['#ffffff', '#f6dcc8', '#ecc9a6', '#f2e2d2'];
  const LOTGREY = colOf('#b4b0a6');

  // ---------- one tile of town: roads, walls, shops, signs, trees, palms, poles ----------
  function* detailGen(T, data) {
    const D = T.detail;
    const g = new THREE.Group();
    D.group = g; D.geos = []; D.signs = []; D.solids = []; D.insts = [];
    root.add(g);
    const RT = rng((T.i * 7919 + T.j * 104729 + 17) >>> 0);
    const addMesh = (geo, mat, cast, recv) => {
      D.geos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !!cast;
      mesh.receiveShadow = recv !== false;
      g.add(mesh);
      return mesh;
    };

    // --- roads, sidewalks, paint, shop-front lots ---
    const roadM = new Mesher(), walkM = new Mesher(), paintM = new Mesher();
    const runs = data.r.map((r) => ({ k: r[0], w: r[1], name: r[2], main: r[3], link: r[4], p: pairs(r[5]) }));
    const SH = 30, sh = new Map();
    runs.forEach((r, ri) => {
      for (let i = 1; i < r.p.length; i++) {
        const s = { a: r.p[i - 1], b: r.p[i], ri };
        const x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0]), z0 = Math.min(s.a[1], s.b[1]), z1 = Math.max(s.a[1], s.b[1]);
        for (let ci = Math.floor(x0 / SH); ci <= Math.floor(x1 / SH); ci++) for (let cj = Math.floor(z0 / SH); cj <= Math.floor(z1 / SH); cj++) {
          const k = ci * 100003 + cj;
          if (!sh.has(k)) sh.set(k, []);
          sh.get(k).push(s);
        }
      }
    });
    // true when (x,z) sits on a different road that outranks (or equals) run ri
    const onOther = (x, z, ri, strict, pad) => {
      const rk = runs[ri].k;
      const l = sh.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
      if (!l) return false;
      for (const s of l) {
        if (s.ri === ri) continue;
        const o = runs[s.ri];
        if (strict ? o.k <= rk : o.k < rk) continue;
        if (segDist(x, z, s.a, s.b).d < o.w / 2 + pad) return true;
      }
      return false;
    };
    const dense = (pts, step) => {
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
        for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
      return out;
    };
    const YEL = colOf('#e2b43a'), WHT = colOf('#f2efe6');
    const dashes = (pts, off, w, on, gap, y, col, ri) => {
      const cum = polyLen(pts);
      const total = cum[cum.length - 1];
      for (let s = 0; s + on <= total + 0.01; s += on + gap) {
        const a = pointAt(pts, cum, s), b = pointAt(pts, cum, Math.min(total, s + on));
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        if (onOther(mx, mz, ri, false, 1.5)) continue;
        ribbon(paintM, [[a.x, a.z], [b.x, b.z]], off, w, y, 1, col);
      }
    };
    runs.forEach((r, ri) => {
      const y = YR[r.k] + (r.link ? -0.003 : 0);
      ribbon(roadM, r.p, 0, r.w, y, 0.09, r.k === 5 ? colOf('#d6d6d6') : WHITE);
      if (r.k >= 2 && !r.link) {
        const dp = dense(r.p, 7);
        for (const s of [-1, 1]) {
          let cur = [];
          const flush = () => { if (cur.length > 1) ribbon(walkM, cur, 0, 2.5, 0.07, 0.16); cur = []; };
          // walk the offset line, dropping the stretches that cross a bigger road
          const off = s * (r.w / 2 + 1.25);
          for (let i = 0; i < dp.length; i++) {
            const a = dp[Math.max(0, i - 1)], b = dp[Math.min(dp.length - 1, i + 1)];
            let tx = b[0] - a[0], tz = b[1] - a[1];
            const l = Math.hypot(tx, tz) || 1;
            const x = dp[i][0] + (-tz / l) * off, z = dp[i][1] + (tx / l) * off;
            if (onOther(x, z, ri, true, 1.4)) flush(); else cur.push([x, z]);
          }
          flush();
        }
      }
      if (r.link) return;
      if (r.k >= 3 && r.w >= 10.5) {
        dashes(r.p, -0.2, 0.11, 6, 0, 0.045, YEL, ri);
        dashes(r.p, 0.2, 0.11, 6, 0, 0.045, YEL, ri);
        if (r.w >= 13) { dashes(r.p, r.w / 4, 0.12, 3, 5, 0.045, WHT, ri); dashes(r.p, -r.w / 4, 0.12, 3, 5, 0.045, WHT, ri); }
      } else if (r.k === 2) dashes(r.p, 0, 0.11, 3, 6, 0.045, YEL, ri);
    });
    for (const q of data.l) {
      const p = pairs(q);
      const U = (a) => [a[0] * 0.09, a[1] * 0.09];
      const V = (a) => [a[0], 0.01, a[1]];
      roadM.tri(V(p[0]), V(p[1]), V(p[2]), U(p[0]), U(p[1]), U(p[2]), LOTGREY);
      roadM.tri(V(p[0]), V(p[2]), V(p[3]), U(p[0]), U(p[2]), U(p[3]), LOTGREY);
    }
    if (!roadM.empty) addMesh(roadM.geo(), asphalt);
    if (!walkM.empty) addMesh(walkM.geo(), walkMat);
    if (!paintM.empty) addMesh(paintM.geo(), paintMat);
    yield;

    // --- buildings ---
    const wallM = { stucco: new Mesher(), brick: new Mesher(), wood: new Mesher() };
    const roofM = new Mesher(), glassM = new Mesher(), awnM = new Mesher();
    const walls = [];
    const nb = data.b.length;
    for (let bi = 0; bi < nb; bi++) {
      if (bi && bi % 55 === 0) yield;
      const rec = data.b[bi];
      const H = rec[0], isFill = rec[1] === 1;
      const poly = pairs(rec[3]);
      if (poly.length < 3) continue;
      const cx = poly.reduce((s, q) => s + q[0], 0) / poly.length, cz = poly.reduce((s, q) => s + q[1], 0) / poly.length;
      const near = nearMain(cx, cz);
      const shop = near.d < 45 || H > 7 || isFill;
      const pal = shop ? PAL.shop : PAL.house;
      const style = shop ? (RT() < 0.4 ? 'brick' : 'stucco') : RT() < 0.45 ? 'wood' : 'stucco';
      const col = colOf(style === 'brick' ? BRICKS[Math.floor(RT() * BRICKS.length)] : pal[Math.floor(RT() * pal.length)]);
      const tone = (style === 'brick' ? 1.25 : 1.12) + RT() * 0.12;
      const c3 = [col[0] * tone, col[1] * tone, col[2] * tone];
      const rep = styleMats[style].map.repeat;
      const m = wallM[style];
      let u0 = 0;
      for (let i = 0; i < poly.length; i++) {
        const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        if (len < 0.2) continue;
        const k = 1 / 4;
        const ua = u0 * k / rep.x, ub = (u0 + len) * k / rep.x, vt = H * k / rep.y;
        const A = [p1[0], 0, p1[1]], Bq = [p2[0], 0, p2[1]], At = [p1[0], H, p1[1]], Bt = [p2[0], H, p2[1]];
        const ao = [c3[0] * 0.62, c3[1] * 0.62, c3[2] * 0.66];
        const hb = Math.min(1.1, H * 0.3), vb = hb * k / rep.y;
        const Bm = [p2[0], hb, p2[1]], Am = [p1[0], hb, p1[1]];
        m.tri(A, Bm, Bq, [ua, 0], [ub, vb], [ub, 0], ao);
        m.tri(A, Am, Bm, [ua, 0], [ua, vb], [ub, vb], ao);
        m.tri(Am, Bt, Bm, [ua, vb], [ub, vt], [ub, vb], c3);
        m.tri(Am, At, Bt, [ua, vb], [ua, vt], [ub, vt], c3);
        u0 += len;
        if (near.d < 80) {
          const nx = (p2[1] - p1[1]) / len, nz = -(p2[0] - p1[0]) / len;
          const mx = (p1[0] + p2[0]) / 2, mz = (p1[1] + p2[1]) / 2;
          const ns = nearMain(mx, mz);
          if (ns.d < 38 && len >= 4.5) {
            const tx = ns.x - mx, tz = ns.z - mz, tl2 = Math.hypot(tx, tz) || 1;
            const face = (nx * tx + nz * tz) / tl2;
            if (face > 0.55) {
              const dx = (p2[0] - p1[0]) / len, dz = (p2[1] - p1[1]) / len;
              walls.push({ p1, p2, len, nx, nz, dx, dz, H, bi, d: ns.d, mx, mz, fill: isFill });
              if (H >= 3.6 && lod.glass) {
                const gl = Math.min(len * 0.78, 22);
                const q = (t, y, o) => [mx + dx * t + nx * o, y, mz + dz * t + nz * o];
                const g0 = -gl / 2, g1 = gl / 2;
                const gc = [1, 1, 1];
                glassM.tri(q(g0, 0.55, 0.05), q(g1, 2.6, 0.05), q(g0, 2.6, 0.05), [0, 0], [1, 1], [0, 1], gc);
                glassM.tri(q(g0, 0.55, 0.05), q(g1, 0.55, 0.05), q(g1, 2.6, 0.05), [0, 0], [1, 0], [1, 1], gc);
                if (RT() < 0.7 && len > 6) {
                  const ac = colOf(['#c4552e', '#1f8a8a', '#d8a31d', '#a3222b', '#2a5d9f', '#f2efe6'][Math.floor(RT() * 6)]);
                  const o2 = 1.7;
                  awnM.tri(q(g0 - 0.4, 3.15, 0.04), q(g1 + 0.4, 3.15, 0.04), q(g0 - 0.4, 2.7, o2), [0, 0], [1, 0], [0, 1], ac);
                  awnM.tri(q(g1 + 0.4, 3.15, 0.04), q(g1 + 0.4, 2.7, o2), q(g0 - 0.4, 2.7, o2), [1, 0], [1, 1], [0, 1], ac);
                  awnM.tri(q(g0 - 0.4, 3.15, 0.04), q(g0 - 0.4, 2.7, o2), q(g1 + 0.4, 3.15, 0.04), [0, 0], [0, 1], [1, 0], ac);
                  awnM.tri(q(g1 + 0.4, 3.15, 0.04), q(g0 - 0.4, 2.7, o2), q(g1 + 0.4, 2.7, o2), [1, 0], [0, 1], [1, 1], ac);
                }
              }
            }
          }
        }
      }
      const tris = THREE.ShapeUtils.triangulateShape(poly.map((q) => new THREE.Vector2(q[0], q[1])), []);
      const rc = colOf(['#8d8780', '#a39b90', '#76706a', '#b5a893'][bi % 4]);
      for (const [ia, ib, ic] of tris) {
        let a = poly[ia], bb = poly[ib], c = poly[ic];
        const cy = (bb[1] - a[1]) * (c[0] - a[0]) - (bb[0] - a[0]) * (c[1] - a[1]);
        if (cy < 0) { const t = bb; bb = c; c = t; }
        roofM.tri([a[0], H + 0.02, a[1]], [bb[0], H + 0.02, bb[1]], [c[0], H + 0.02, c[1]], [a[0] * 0.2, a[1] * 0.2], [bb[0] * 0.2, bb[1] * 0.2], [c[0] * 0.2, c[1] * 0.2], rc);
      }
      // hit boxes, only for what a car can reach; switched on lazily when you get close
      if (roadDist(cx, cz) < 64) {
        const fit = rectFit(poly);
        let parea = 0;
        for (let i = 0; i < poly.length; i++) { const a = poly[i], c = poly[(i + 1) % poly.length]; parea += a[0] * c[1] - c[0] * a[1]; }
        parea = Math.abs(parea) / 2;
        if (fit.area < parea * 1.45) {
          D.solids.push({ x: fit.cx, y: H / 2, z: fit.cz, hx: fit.hw, hy: H / 2, hz: fit.hd, yaw: fit.yaw, body: null, on: false });
        } else {
          for (let i = 0; i < poly.length; i++) {
            const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
            const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
            if (len < 1.5) continue;
            D.solids.push({ x: (p1[0] + p2[0]) / 2, y: H / 2, z: (p1[1] + p2[1]) / 2, hx: len / 2, hy: H / 2, hz: 0.2, yaw: -Math.atan2(p2[1] - p1[1], p2[0] - p1[0]), body: null, on: false });
          }
        }
      }
    }
    for (const [k, m] of Object.entries(wallM)) if (!m.empty) addMesh(m.geo(), styleMats[k], true, true);
    if (!roofM.empty) addMesh(roofM.geo(), roofMat, true, true);
    if (!glassM.empty) addMesh(glassM.geo(), glassMat, false, false);
    if (!awnM.empty) addMesh(awnM.geo(), awnMat, true, true);
    yield;

    // --- signs on the real shops, filler shops, murals, the rim shop ---
    const used = new Set();
    let signsLeft = lod.signs;
    const wallSign = (wall, t, y, w, h, mat) => {
      const mesh = new THREE.Mesh(signGeo, mat);
      mesh.scale.set(w, h, 1);
      mesh.position.set(wall.mx + wall.dx * t + wall.nx * 0.1, y, wall.mz + wall.dz * t + wall.nz * 0.1);
      mesh.rotation.y = Math.atan2(wall.nx, wall.nz);
      mesh.castShadow = true;
      g.add(mesh);
      return mesh;
    };
    const taken = [];
    for (const poi of data.p) {
      if (signsLeft <= 0) break;
      const type = poi[0], name = poi[1], px = poi[2], pz = poi[3];
      let best = null;
      for (const w of walls) {
        if (used.has(w)) continue;
        const r = segDist(px, pz, w.p1, w.p2);
        if (r.d < 22 && (!best || r.d < best.r.d)) best = { w, r };
      }
      if (!best) continue;
      const { w, r } = best;
      used.add(w);
      signsLeft--;
      const t = (r.t - 0.5) * w.len;
      const theme = THEMES[type] || THEMES.default;
      const mat = getSign(D, name.toUpperCase().replace(/[’]/g, "'"), theme);
      const sw = Math.min(6, Math.max(3.6, w.len * 0.7));
      wallSign(w, Math.max(-w.len / 2 + sw / 2, Math.min(w.len / 2 - sw / 2, t)), Math.min(3.95, w.H - 0.7), sw, sw / 4, mat);
      taken.push({ w, t });
      if (lod.hi && ['restaurant', 'cafe', 'pub', 'bar', 'fast_food', 'bakery'].includes(type)) {
        const cols = ['#c4342c', '#f4efe6', '#e2a71d', '#1f7a7a'];
        for (let k = 0; k < 2; k++) {
          const o = 2.4 + k * 0.1, tt = t + (k ? 2.6 : -2.6);
          const ux = w.mx + w.dx * tt + w.nx * o, uz = w.mz + w.dz * tt + w.nz * o;
          if (nearMain(ux, uz).d < 9) continue;
          const um = new THREE.MeshStandardMaterial({ color: cols[(taken.length + k) % 4], roughness: 0.7, side: THREE.DoubleSide });
          const umb = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.5, 10, 1, true), um);
          umb.position.set(ux, 2.35, uz);
          umb.castShadow = true;
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), mats.iron);
          pole.position.set(ux, 1.2, uz);
          const tab = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 14), mats.wood);
          tab.position.set(ux, 0.78, uz);
          tab.castShadow = true;
          g.add(umb, pole, tab);
          D.geos.push(umb.geometry, pole.geometry, tab.geometry);
          D.extraMats = (D.extraMats || []).concat(um);
        }
      }
    }
    // generic storefront names on the filler shops
    const fillSeen = new Set();
    for (const w of walls) {
      if (signsLeft <= 0) break;
      if (!w.fill || fillSeen.has(w.bi) || w.len < 6 || used.has(w)) continue;
      fillSeen.add(w.bi);
      used.add(w);
      const fi = Math.floor(hash2(Math.round(w.mx), Math.round(w.mz)) * 1000);
      const mat = getSign(D, FILL[fi % FILL.length], FTHEME[fi % FTHEME.length]);
      signsLeft--;
      const sw = Math.min(5.2, w.len * 0.75);
      wallSign(w, 0, Math.min(3.95, w.H - 0.6), sw, sw / 4, mat);
    }
    const mi = muralKeys.indexOf(T.key);
    if (mi >= 0) {
      const cand = walls.filter((w) => w.len >= 11 && w.H >= 4.6 && !used.has(w)).sort((a, b) => a.d - b.d)[0];
      if (cand) {
        const w = cand;
        const mw = Math.min(w.len * 0.86, 12), mh = Math.min(w.H - 0.7, mw / 2);
        const mm = new THREE.MeshStandardMaterial({ map: muralTex(mi ? 'sun' : 'greet'), roughness: 0.85 });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), mm);
        mesh.position.set(w.mx + w.nx * 0.07, 0.4 + mh / 2, w.mz + w.nz * 0.07);
        mesh.rotation.y = Math.atan2(w.nx, w.nz);
        mesh.receiveShadow = true;
        g.add(mesh);
        D.geos.push(mesh.geometry);
        D.extraMats = (D.extraMats || []).concat(mm);
        used.add(w);
        landmarks.push({ name: mi ? 'mural-sun' : 'mural-greetings', x: w.mx, z: w.mz });
      }
    }
    if (T.key === rimKey) {
      const w = walls.filter((q) => !used.has(q) && q.len >= 8 && q.H >= 4).sort((a, b) => b.len - a.len)[0] || walls.filter((q) => !used.has(q) && q.len >= 7 && q.H >= 3.6)[0];
      if (w) {
        used.add(w);
        landmarks.push({ name: 'rim-shop', x: w.mx, z: w.mz });
        const mat = getSign(D, 'SOUTH SIDE RIMS & TIRES', { bg: '#0d0d0f', fg: '#ffd23a', edge: '#e11d2e', glow: '#ff3b3b' }, 1024, 240);
        wallSign(w, 0, Math.min(4.1, w.H - 0.6), Math.min(8, w.len * 0.9), 1.9, mat);
        const rb = rimShared();
        const bay = new THREE.Mesh(rb.bayGeo, rb.dm);
        bay.position.set(w.mx + w.dx * -2.2 + w.nx * 0.06, 1.35, w.mz + w.dz * -2.2 + w.nz * 0.06);
        bay.rotation.y = Math.atan2(w.nx, w.nz);
        g.add(bay);
        for (let k = 0; k < 3; k++) {
          const t = 1.4 + k * 1.5;
          const disc = new THREE.Mesh(rb.discGeo, rb.wm);
          disc.position.set(w.mx + w.dx * t + w.nx * 0.12, 1.6 + (k % 2) * 0.5, w.mz + w.dz * t + w.nz * 0.12);
          disc.rotation.y = Math.atan2(w.nx, w.nz);
          g.add(disc);
        }
        for (let k = 0; k < 6; k++) {
          const tire = new THREE.Mesh(rb.tireGeo, rb.tireM);
          tire.rotation.x = Math.PI / 2;
          tire.position.set(w.mx + w.dx * 5 + w.nx * 1.4, 0.17 + k * 0.34, w.mz + w.dz * 5 + w.nz * 1.4);
          tire.castShadow = true;
          g.add(tire);
        }
      }
    }
    yield;

    // --- trees: live oaks along the streets and yards, Hill Country oaks and cedars beyond ---
    const oakSpots = [];
    const tt = data.t;
    const keep = Math.max(1, Math.floor((tt.length / 2) * lod.trees));
    for (let i = 0; i < keep; i++) oakSpots.push([tt[i * 2], tt[i * 2 + 1], 0, 0.85 + RT() * 0.65]);
    const cedarSpots = [];
    const tx0 = B.x0 + T.i * TILE, tz0 = B.z0 + T.j * TILE;
    for (let n = 0; n < lod.hillTrees * 5 && oakSpots.length + cedarSpots.length < lod.hillTrees * 2.2 + keep; n++) {
      const x = tx0 + RT() * TILE, z = tz0 + RT() * TILE;
      const d = roadDist(x, z);
      if (d < 100) continue;
      const grove = vnoise(x / 90 + 5, z / 90);
      if (RT() > 0.25 + 0.9 * Math.max(0, grove - 0.3)) continue;
      const y = height(x, z) - 0.1;
      if (RT() < 0.45) oakSpots.push([x, z, y, 1.0 + RT() * 0.7]);
      else cedarSpots.push([x, z, y, 0.8 + RT() * 0.9]);
    }
    const dummy = new THREE.Object3D();
    const gcol = new THREE.Color();
    if (oakSpots.length) {
      const canopy = new THREE.InstancedMesh(lod.hi ? canopyHi : canopyLo, canopyMat, oakSpots.length);
      const trunks = new THREE.InstancedMesh(trunkGeo, barkM, oakSpots.length);
      oakSpots.forEach(([x, z, y, sc], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, RT() * 6.28, 0);
        dummy.scale.set(sc, sc * (0.9 + RT() * 0.3), sc);
        dummy.updateMatrix();
        canopy.setMatrixAt(i, dummy.matrix);
        trunks.setMatrixAt(i, dummy.matrix);
        gcol.setHSL(0.27 + RT() * 0.05, 0.42 + RT() * 0.12, 0.2 + RT() * 0.07);
        canopy.setColorAt(i, gcol);
      });
      canopy.castShadow = true; canopy.receiveShadow = true; trunks.castShadow = true;
      g.add(canopy, trunks);
      D.insts.push(canopy, trunks);
    }
    if (cedarSpots.length) {
      const cedars = new THREE.InstancedMesh(cedarGeo, cedarMat, cedarSpots.length);
      cedarSpots.forEach(([x, z, y, sc], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, RT() * 6.28, 0);
        dummy.scale.set(sc, sc * (0.9 + RT() * 0.5), sc);
        dummy.updateMatrix();
        cedars.setMatrixAt(i, dummy.matrix);
        gcol.setHSL(0.30 + RT() * 0.06, 0.38, 0.13 + RT() * 0.07);
        cedars.setColorAt(i, gcol);
      });
      cedars.castShadow = true;
      g.add(cedars);
      D.insts.push(cedars);
    }
    // limestone boulders on the hills
    const rocks = [];
    for (let n = 0; n < lod.rocks * 4 && rocks.length < lod.rocks; n++) {
      const x = tx0 + RT() * TILE, z = tz0 + RT() * TILE;
      if (roadDist(x, z) < 110) continue;
      const hx = height(x + 2, z) - height(x - 2, z), hz = height(x, z + 2) - height(x, z - 2);
      if (Math.hypot(hx, hz) / 4 < 0.12 && RT() > 0.25) continue;
      rocks.push([x, z, height(x, z)]);
    }
    if (rocks.length) {
      const bm = new THREE.InstancedMesh(boulderGeo, rockMat, rocks.length);
      rocks.forEach(([x, z, y], i) => {
        const s = 0.9 + RT() * 2.6;
        dummy.position.set(x, y - s * 0.25, z);
        dummy.rotation.set(RT() * 3, RT() * 6.28, RT() * 3);
        dummy.scale.set(s * (1 + RT() * 0.6), s * (0.6 + RT() * 0.4), s * (1 + RT() * 0.5));
        dummy.updateMatrix();
        bm.setMatrixAt(i, dummy.matrix);
      });
      bm.castShadow = true; bm.receiveShadow = true;
      g.add(bm);
      D.insts.push(bm);
    }
    yield;

    // --- palms by the shop fronts ---
    const palmN = Math.min(data.pa.length / 2, lod.palms);
    if (palmN > 0) {
      const trunkParts = [], frondParts = [];
      const fr = lod.hi ? 9 : 6;
      for (let i = 0; i < palmN; i++) {
        const x = data.pa[i * 2], z = data.pa[i * 2 + 1];
        const hgt = 6 + (i % 4) * 1.1, lean = (RT() - 0.5) * 0.25;
        const tg = new THREE.CylinderGeometry(0.15, 0.27, hgt, 6);
        tg.translate(0, hgt / 2, 0);
        tg.rotateZ(lean);
        tg.translate(x, 0, z);
        trunkParts.push(tg);
        const top = [x - Math.sin(lean) * hgt, hgt * Math.cos(lean), z];
        for (let k = 0; k < fr; k++) {
          const fg = new THREE.PlaneGeometry(2.8, 3.6);
          fg.translate(0, 1.7, 0);
          fg.rotateX(-1.0 + (k % 3) * 0.28);
          fg.rotateY((k / fr) * Math.PI * 2 + i);
          fg.translate(top[0], top[1], top[2]);
          frondParts.push(fg);
        }
      }
      const pm = addMesh(mergeGeometries(trunkParts), palmTrunkMat, true, true);
      const fm = addMesh(mergeGeometries(frondParts), frondMat, true, true);
      void pm; void fm;
      for (const p of trunkParts) p.dispose();
      for (const p of frondParts) p.dispose();
    }

    // --- power poles and wires along S 1st / S Congress ---
    const pl = data.pl;
    if (pl.length) {
      const poleParts = [], wireParts = [];
      const poles = [];
      for (let i = 0; i < pl.length; i += 4) poles.push({ x: pl[i], z: pl[i + 1], yaw: pl[i + 2], run: pl[i + 3] });
      poles.forEach((p, i) => {
        const pg = new THREE.CylinderGeometry(0.14, 0.2, 10.5, 6);
        pg.translate(p.x, 5.25, p.z);
        poleParts.push(pg);
        for (const y of [9.9, 8.7]) {
          const arm = new THREE.BoxGeometry(2.4, 0.14, 0.14);
          arm.rotateY(p.yaw + Math.PI / 2);
          arm.translate(p.x, y, p.z);
          poleParts.push(arm);
        }
        const nxt = poles[i + 1];
        if (!nxt || nxt.run !== p.run || Math.hypot(nxt.x - p.x, nxt.z - p.z) > 60) return;
        const sideV = [Math.cos(p.yaw), -Math.sin(p.yaw)];
        for (const [oy, os] of [[9.9, -1], [9.9, 1], [8.7, 0]]) {
          const a = new THREE.Vector3(p.x + sideV[0] * os, oy, p.z + sideV[1] * os);
          const b = new THREE.Vector3(nxt.x + sideV[0] * os, oy, nxt.z + sideV[1] * os);
          const mm = a.clone().add(b).multiplyScalar(0.5);
          mm.y -= 0.9;
          wireParts.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mm, b), 6, 0.025, 3, false));
        }
      });
      addMesh(mergeGeometries(poleParts), poleMat, true, true);
      if (wireParts.length) addMesh(mergeGeometries(wireParts), wireMat, false, false);
      for (const p of poleParts) p.dispose();
      for (const p of wireParts) p.dispose();
    }

    // --- street name blades ---
    let bl = lod.blades;
    for (const s of data.sg) {
      if (bl-- <= 0) break;
      const abbr = s[2].replace('West ', 'W ').replace('East ', 'E ').replace(' Street', ' ST').replace(' Avenue', ' AVE').replace(' Lane', ' LN').replace(' Boulevard', ' BLVD').replace(' Drive', ' DR').replace(' Road', ' RD').toUpperCase();
      const mat = getSign(D, abbr, { bg: '#0b6b3a', fg: '#ffffff', edge: '#ffffff' }, 384, 96);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), mats.iron);
      pole.position.set(s[0], 1.6, s[1]);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.38, 0.05), mat);
      blade.position.set(s[0], 3.2, s[1]);
      blade.castShadow = true;
      g.add(pole, blade);
      D.geos.push(pole.geometry, blade.geometry);
    }
  }

  // ---------- tile streaming ----------
  const tiles = new Map();
  const dataCache = new Map();
  const queue = [];
  const getTile = (i, j) => {
    const key = i + '_' + j;
    let T = tiles.get(key);
    if (!T) { T = { i, j, key, cx: B.x0 + (i + 0.5) * TILE, cz: B.z0 + (j + 0.5) * TILE, terrain: null, detail: null, dist: 0 }; tiles.set(key, T); }
    return T;
  };
  function fetchTile(key) {
    let p = dataCache.get(key);
    if (!p) {
      p = fetch(DATA + 't_' + key + '.json?v=' + VER).then((r) => { if (!r.ok) throw new Error('tile ' + key); return r.json(); });
      dataCache.set(key, p);
      p.catch(() => dataCache.delete(key));
    }
    return p;
  }
  function startDetail(T) {
    const D = T.detail = { state: 'fetch', gen: null, group: null, geos: [], signs: [], solids: [], insts: [], data: null };
    const need = [T.key];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const k = (T.i + di) + '_' + (T.j + dj);
      if (k !== T.key && tileSet.has(k)) need.push(k);
    }
    Promise.all(need.map((k) => fetchTile(k).then((d) => { registerMain(k, d); return d; }))).then((all) => {
      if (T.detail !== D) return;
      D.data = all[0];
      D.state = 'queued';
      queue.push(T);
    }).catch(() => { if (T.detail === D) D.state = 'failed'; });
  }
  function disposeDetail(T) {
    const D = T.detail;
    T.detail = null;
    if (!D) return;
    const qi = queue.indexOf(T);
    if (qi >= 0) queue.splice(qi, 1);
    if (D.group) root.remove(D.group);
    for (const geo of D.geos) geo.dispose();
    for (const m of D.insts) m.dispose();
    for (const m of D.extraMats || []) m.dispose();
    releaseSigns(D);
    for (const s of D.solids) if (s.body && s.on) physics.removeBody(s.body);
    D.solids.length = 0;
  }
  function stepBuilds(ms) {
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < ms) {
      const T = queue[0], D = T.detail;
      if (!D || D.state === 'done') { queue.shift(); continue; }
      if (!D.gen) { D.state = 'building'; D.gen = detailGen(T, D.data); }
      const r = D.gen.next();
      if (r.done) { D.state = 'done'; D.gen = null; D.data = null; queue.shift(); }
    }
  }
  function stream(x, z, force) {
    const rT = lod.ter + TILE * 0.75, rD = lod.det + TILE * 0.75;
    const ci = Math.floor((x - B.x0) / TILE), cj = Math.floor((z - B.z0) / TILE);
    const span = Math.ceil(lod.ter / TILE) + 1;
    let madeTerrain = 0;
    for (let j = cj - span; j <= cj + span; j++) for (let i = ci - span; i <= ci + span; i++) {
      if (i < -4 || j < -4 || i >= index.nx + 4 || j >= index.nz + 4) continue;
      const d = Math.hypot(B.x0 + (i + 0.5) * TILE - x, B.z0 + (j + 0.5) * TILE - z);
      if (d > rT) continue;
      const T = getTile(i, j);
      T.dist = d;
      if (!T.terrain && (force || madeTerrain < 3)) {
        T.terrain = terrainMesh(i, j);
        root.add(T.terrain);
        madeTerrain++;
      }
      if (d <= rD && !T.detail && tileSet.has(T.key)) startDetail(T);
    }
    for (const T of [...tiles.values()]) {
      const d = Math.hypot(T.cx - x, T.cz - z);
      T.dist = d;
      if (T.detail && d > lod.det + TILE * 1.35) disposeDetail(T);
      if (T.terrain && d > lod.ter + TILE * 1.35) { root.remove(T.terrain); T.terrain.geometry.dispose(); T.terrain = null; }
      if (!T.terrain && !T.detail) tiles.delete(T.key);
    }
    queue.sort((a, b) => ((a.detail && a.detail.gen) ? -1e9 : a.dist) - ((b.detail && b.detail.gen) ? -1e9 : b.dist));
  }
  const mkBody = (s) => {
    const b = new CANNON.Body({ mass: 0, material: groundMat, collisionFilterGroup: GROUND, collisionFilterMask: CHASSIS });
    b.addShape(new CANNON.Box(new CANNON.Vec3(s.hx, s.hy, s.hz)));
    b.position.set(s.x + OFF.x, s.y, s.z + OFF.z);
    b.quaternion.setFromEuler(0, s.yaw, 0);
    return b;
  };
  // Only the building boxes within ~60 m of the car are in the physics world.
  function activateNear(x, z) {
    for (const T of tiles.values()) {
      const D = T.detail;
      if (!D || !D.solids.length) continue;
      if (Math.abs(T.cx - x) > TILE * 0.5 + 140 || Math.abs(T.cz - z) > TILE * 0.5 + 140) continue;
      for (const s of D.solids) {
        const reach = Math.max(s.hx, s.hz) + 60;
        const d2 = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
        if (d2 < reach * reach) {
          if (!s.on) { if (!s.body) s.body = mkBody(s); physics.addBody(s.body); s.on = true; }
        } else if (s.on && d2 > (reach + 30) * (reach + 30)) { physics.removeBody(s.body); s.on = false; }
      }
    }
  }
  const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
  let focusRef = null;
  async function preload(x, z, cb) {
    focusRef = { x, z };
    stream(x, z, true);
    const mine = () => [...tiles.values()].filter((T) => T.detail && Math.hypot(T.cx - x, T.cz - z) <= lod.det * 0.85);
    for (let guard = 0; guard < 600; guard++) {
      const m = mine();
      const done = m.filter((T) => T.detail && (T.detail.state === 'done' || T.detail.state === 'failed')).length;
      if (cb) cb(m.length ? done / m.length : 1);
      if (done >= m.length) break;
      stepBuilds(12);
      await nextFrame();
    }
    activateNear(x, z);
  }

  // ---------- skyline (follows the camera, true bearings from wherever you are) ----------
  const sky3d = new THREE.Group();
  sky3d.visible = false;
  scene.add(sky3d);
  const skyGroup = new THREE.Group();
  sky3d.add(skyGroup);
  const winCell = (isNight) => canvasTex((g, w, h) => {
    g.fillStyle = isNight ? '#0d1220' : '#86a6c6';
    g.fillRect(0, 0, w, h);
    if (isNight) {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (R() < 0.45) { g.fillStyle = R() < 0.7 ? '#ffd68a' : '#9fd4ff'; g.fillRect(x * 32 + 6, y * 32 + 8, 20, 16); }
    } else {
      g.fillStyle = '#4d6a88';
      for (let y = 0; y <= 4; y++) g.fillRect(0, y * 32 - 1, w, 3);
      g.fillRect(0, 0, 3, h); g.fillRect(w / 2 - 1, 0, 3, h);
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(8, 6, 22, 40);
    }
  }, 128, 128);
  const dayTex = winCell(false), nightTex = winCell(true);
  dayTex.minFilter = nightTex.minFilter = THREE.LinearMipmapLinearFilter;
  const towerMat = new THREE.MeshBasicMaterial({ map: dayTex, vertexColors: true, fog: false });
  const hazeDay = new THREE.Color('#a9c4dc'), hazeNight = new THREE.Color('#1b2240');
  const EX = 1.7;
  const graniteMat = new THREE.MeshBasicMaterial({ color: '#d79a86', fog: false });
  const domeMat = new THREE.MeshBasicMaterial({ color: '#c9d9d2', fog: false });
  let skyRef = [0, 0];
  const tcol = (geo, H, haze) => {
    const pos = geo.attributes.position, nor = geo.attributes.normal;
    const c = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const lit = 0.55 + 0.45 * Math.max(0, nor.getX(i) * SUN_DIR.x + nor.getY(i) * 0.3 + nor.getZ(i) * SUN_DIR.z);
      const yy = (pos.getY(i) + 1) / H;
      const k = Math.max(0, 1 - yy / 0.45) * 0.5 + 0.04;
      c[i * 3] = (1 - k) * lit + haze.r * k;
      c[i * 3 + 1] = (1 - k) * lit + haze.g * k;
      c[i * 3 + 2] = (1 - k) * lit + haze.b * k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  };
  function rebuildSky(rx, rz) {
    skyRef = [rx, rz];
    for (const c of [...skyGroup.children]) {
      skyGroup.remove(c);
      c.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    const haze = night ? hazeNight : hazeDay;
    const place = (x, z, wid, hgt) => {
      const d = Math.max(60, Math.hypot(x - rx, z - rz));
      const Rr = Math.min(165, 105 + d * 0.014);
      const s = Rr / d;
      const W = Math.max(1.4, wid * s * EX), H = hgt * s * EX;
      const geo = new THREE.BoxGeometry(W, H, W * 0.9);
      geo.translate(0, H / 2 - 1, 0);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, W / 1.6), uv.getY(i) * Math.max(1, H / 1.6));
      tcol(geo, H, haze);
      const mesh = new THREE.Mesh(geo, towerMat);
      mesh.position.set(((x - rx) / d) * Rr, 0, ((z - rz) / d) * Rr);
      skyGroup.add(mesh);
    };
    for (const t of index.towers) {
      const wid = 22 + Math.min(26, t.h * 0.12);
      place(t.x, t.z, wid, t.h);
      if (t.h > 140) place(t.x, t.z, wid * 0.62, t.h * 1.1);
    }
    // Texas State Capitol: granite body, drum, copper-green dome and the statue.
    const cap = index.capitol;
    const d = Math.max(60, Math.hypot(cap.x - rx, cap.z - rz));
    const Rr = Math.min(165, 105 + d * 0.014), s = Rr / d, f = s * EX;
    const cg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(135 * f, 38 * f, 40 * f), graniteMat);
    body.position.y = 19 * f;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(15 * f, 17 * f, 22 * f, 20), graniteMat);
    drum.position.y = (38 + 11) * f;
    const cupola = new THREE.Mesh(new THREE.SphereGeometry(14.5 * f, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    cupola.position.y = 60 * f;
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.5 * f, 3 * f, 14 * f, 8), graniteMat);
    lantern.position.y = (60 + 14.5 + 5) * f;
    const star = new THREE.Mesh(new THREE.ConeGeometry(2 * f, 8 * f, 6), domeMat);
    star.position.y = (60 + 14.5 + 14) * f;
    cg.add(body, drum, cupola, lantern, star);
    cg.position.set(((cap.x - rx) / d) * Rr, -1, ((cap.z - rz) / d) * Rr);
    skyGroup.add(cg);
  }
  rebuildSky(spine[Math.floor(spine.length * 0.45)][0], spine[Math.floor(spine.length * 0.45)][1]);

  // clouds and sun glow
  const puffTex = canvasTex((g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      const x = w * (0.2 + R() * 0.6), y = h * (0.45 + (R() - 0.5) * 0.25), r = h * (0.18 + R() * 0.18);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  }, 256, 128);
  const clouds = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, fog: false, opacity: 0.85 }));
    const az = (i / 7) * Math.PI * 2 + R() * 0.6, el = 0.22 + R() * 0.55;
    sp.position.set(Math.cos(az) * Math.cos(el) * 150, Math.sin(el) * 150, Math.sin(az) * Math.cos(el) * 150);
    sp.scale.set(70 + R() * 50, 28 + R() * 14, 1);
    clouds.add(sp);
  }
  sky3d.add(clouds);
  const sunTex = canvasTex((g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,252,235,1)'); gr.addColorStop(0.2, 'rgba(255,244,205,0.55)'); gr.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, 256, 256);
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false, fog: false }));
  sunSprite.position.copy(SUN_DIR).multiplyScalar(160);
  sunSprite.scale.set(46, 46, 1);
  sky3d.add(sunSprite);

  // ---------- spawn, places, bounds ----------
  const p0 = pointAt(spine, spineCum, 120);
  const spawn = {
    x: p0.x - p0.tz * 3.6 + OFF.x, z: p0.z + p0.tx * 3.6 + OFF.z,
    yaw: Math.atan2(p0.tx, p0.tz),
  };
  const SHORT = { start: 'S 1ST START', soco: 'SOCO', benwhite: 'BEN WHITE', wmcannon: 'WM CANNON', 'cong-bw': 'S CONGRESS', hills: 'HILL COUNTRY' };
  const places = [{ id: 'start', label: 'S 1ST & OLTORF', x: spawn.x - OFF.x, z: spawn.z - OFF.z, yaw: spawn.yaw }].concat(index.places).map((p) => ({ ...p, short: SHORT[p.id] || p.label }));
  let lg = { x: spawn.x - OFF.x, z: spawn.z - OFF.z, yaw: spawn.yaw };
  let frame = 0, lx = 1e9, lz = 1e9;


  onProgress(0.3);
  await preload(spawn.x - OFF.x, spawn.z - OFF.z, (f) => onProgress(0.3 + 0.5 * f));
  lx = spawn.x - OFF.x; lz = spawn.z - OFF.z;

  return {
    root, sky3d, neons, spawn, spineLen, solid, landmarks, places,
    at: (sv) => pointAt(spine, spineCum, Math.max(0.1, Math.min(spineLen - 0.1, sv))),
    preload,
    farPlane: () => lod.ter + 120,
    // Where to put the car back if it wandered off the streets (null when it's fine).
    checkBounds(wx, wz) {
      const x = wx - OFF.x, z = wz - OFF.z;
      const d = roadDist(x, z);
      if (d < 40) {
        if (Math.hypot(x - lg.x, z - lg.z) > 18) { lg = { x, z, yaw: Math.atan2(x - lg.x, z - lg.z) }; }
        return null;
      }
      if (d > 72) {
        lg.yaw += Math.PI;
        return { x: lg.x + OFF.x, z: lg.z + OFF.z, yaw: lg.yaw };
      }
      return null;
    },
    update(dt, camera) {
      sky3d.position.set(camera.position.x, 0, camera.position.z);
      clouds.rotation.y += dt * 0.003;
      let x = camera.position.x - OFF.x, z = camera.position.z - OFF.z;
      if (focusRef) { if (Math.hypot(x - focusRef.x, z - focusRef.z) < 80) focusRef = null; else { x = focusRef.x; z = focusRef.z; } }
      frame++;
      if (frame % 8 === 0 || Math.hypot(x - lx, z - lz) > 20) { stream(x, z, false); lx = x; lz = z; }
      stepBuilds(5);
      if (frame % 4 === 0) activateNear(x, z);
      if (Math.hypot(x - skyRef[0], z - skyRef[1]) > 350) rebuildSky(x, z);
      const far = lod.ter + 120;
      if (camera.far !== far) { camera.far = far; camera.updateProjectionMatrix(); }
    },
    setQuality(name) {
      if (!LOD[name] || LOD[name] === lod) return;
      lod = LOD[name];
      for (const T of [...tiles.values()]) { if (T.detail) disposeDetail(T); }
      lx = 1e9;
    },
    setNight(n) {
      night = n;
      towerMat.map = n ? nightTex : dayTex;
      towerMat.needsUpdate = true;
      rebuildSky(skyRef[0], skyRef[1]);
      for (const g of glowGlass) g.emissiveIntensity = n ? 1.0 : 0;
      clouds.visible = !n;
      sunSprite.visible = !n;
      graniteMat.color.set(n ? '#3a2a30' : '#d79a86');
      domeMat.color.set(n ? '#2f3a38' : '#c9d9d2');
    },
  };
}
