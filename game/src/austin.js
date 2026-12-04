// Austin teaser: S 1st St from just south of Oltorf up toward Elizabeth, built from OpenStreetMap
// (street layout, building footprints and heights, shop names) plus the downtown skyline to the
// north at its true bearing. Map data (c) OpenStreetMap contributors, ODbL.
// Local frame: +X east, -Z north, metres. The whole section sits at OFF so it never overlaps the block.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND, CHASSIS } from './vehicle.js';
import { canvasTex, frondMap } from './world.js';

export const OFF = new THREE.Vector3(4000, 0, 0);
export const SUN_DIR = new THREE.Vector3(8, 24, 12).normalize();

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
  const T = [], N = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    T.push([tx, tz]); N.push([-tz, tx]);
  }
  const L = [], R = [];
  for (let i = 0; i < n; i++) {
    const k = N[i];
    L.push([pts[i][0] + k[0] * (off + w / 2), pts[i][1] + k[1] * (off + w / 2)]);
    R.push([pts[i][0] + k[0] * (off - w / 2), pts[i][1] + k[1] * (off - w / 2)]);
  }
  const V = (q) => [q[0], y, q[1]];
  const U = (q) => [q[0] * uvk, q[1] * uvk];
  for (let i = 0; i < n - 1; i++) {
    m.tri(V(L[i]), V(L[i + 1]), V(R[i]), U(L[i]), U(L[i + 1]), U(R[i]), col);
    m.tri(V(R[i]), V(L[i + 1]), V(R[i + 1]), U(R[i]), U(L[i + 1]), U(R[i + 1]), col);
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
function inPoly(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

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
      g.font = `700 ${size}px "Bebas Neue", Impact, "Arial Narrow", sans-serif`;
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
  fuel: { bg: '#e8e6df', fg: '#c1121f', edge: '#c1121f' },
  default: { bg: '#16233a', fg: '#f6efe0', edge: '#e0b35c' },
};

export async function buildAustin(ctx) {
  const { scene, physics, mats, groundMat } = ctx;
  const data = await fetch('assets/austin.json').then((r) => r.json());
  const R = rng(1962);
  const root = new THREE.Group();
  root.position.copy(OFF);
  root.visible = false;
  scene.add(root);
  const neons = [];
  const glowGlass = [];

  const spine = data.spine;
  const spineCum = polyLen(spine);
  const spineLen = spineCum[spineCum.length - 1];
  const nearSpine = (x, z) => {
    let best = { d: 1e9 };
    for (let i = 1; i < spine.length; i++) {
      const r = segDist(x, z, spine[i - 1], spine[i]);
      if (r.d < best.d) best = { ...r, i, s: spineCum[i - 1] + (spineCum[i] - spineCum[i - 1]) * r.t };
    }
    return best;
  };

  function solid(x, y, z, hx, hy, hz, yaw = 0) {
    const b = new CANNON.Body({ mass: 0, material: groundMat, collisionFilterGroup: GROUND, collisionFilterMask: CHASSIS });
    b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
    b.position.set(x + OFF.x, y, z + OFF.z);
    b.quaternion.setFromEuler(0, yaw, 0);
    physics.addBody(b);
    return b;
  }

  // ---------- ground ----------
  const groundMatA = mats.ground.clone();
  groundMatA.color = new THREE.Color('#c9b983');
  groundMatA.map = mats.ground.map.clone();
  groundMatA.map.repeat.set(520, 520);
  groundMatA.normalMap = mats.ground.normalMap.clone();
  groundMatA.normalMap.repeat.set(520, 520);
  groundMatA.roughnessMap = mats.ground.roughnessMap.clone();
  groundMatA.roughnessMap.repeat.set(520, 520);
  for (const t of [groundMatA.map, groundMatA.normalMap, groundMatA.roughnessMap]) t.needsUpdate = true;
  const mid = spine[Math.floor(spine.length / 2)];
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600, 84, 84), groundMatA);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(mid[0], -0.06, mid[1]);
  ground.receiveShadow = true;
  root.add(ground);

  // ---------- roads, walks, paint ----------
  const roadM = new Mesher(), walkM = new Mesher(), paintW = new Mesher(), paintY = new Mesher();
  const YR = { service: 0.015, residential: 0.02, tertiary: 0.025, secondary: 0.03 };
  const sideRoads = [];
  for (const r of data.roads) {
    ribbon(roadM, r.p, 0, r.w, YR[r.k] || 0.02, 0.09);
    if (r.k !== 'service') sideRoads.push(r);
    if (r.k === 'secondary' || r.k === 'tertiary') {
      for (const s of [-1, 1]) ribbon(walkM, r.p, s * (r.w / 2 + 1.25), 2.5, 0.07, 0.16);
    }
  }
  const nearSide = (x, z, skipSpine) => {
    for (const r of sideRoads) {
      if (skipSpine && r.name === 'South 1st Street') continue;
      for (let i = 1; i < r.p.length; i++) if (segDist(x, z, r.p[i - 1], r.p[i]).d < r.w / 2 + 3) return true;
    }
    return false;
  };
  function dashes(m, pts, off, w, on, gap, y, skipSide) {
    const cum = polyLen(pts);
    const total = cum[cum.length - 1];
    for (let s = 0; s + on < total; s += on + gap) {
      const a = pointAt(pts, cum, s), b = pointAt(pts, cum, s + on);
      if (skipSide && (nearSide(a.x, a.z, true) || nearSide(b.x, b.z, true))) continue;
      const seg = [[a.x, a.z], [b.x, b.z]];
      ribbon(m, seg, off, w, y, 1);
    }
  }
  const spineW = 14.2;
  dashes(paintY, spine, -0.2, 0.12, 400, 0, 0.04, true);
  dashes(paintY, spine, 0.2, 0.12, 400, 0, 0.04, true);
  dashes(paintW, spine, spineW / 4, 0.12, 3, 5, 0.04, true);
  dashes(paintW, spine, -spineW / 4, 0.12, 3, 5, 0.04, true);
  for (const r of data.roads) {
    if (r.k !== 'secondary' || r.name === 'South 1st Street' || r.p.length < 3) continue;
    dashes(paintY, r.p, -0.2, 0.12, 400, 0, 0.04, true);
    dashes(paintY, r.p, 0.2, 0.12, 400, 0, 0.04, true);
  }
  // Parking-lot pavement along the frontage, so the lots read as lots and not bare dirt.
  const lotM = new Mesher();
  for (const side of [-1, 1]) ribbon(lotM, spine, side * (spineW / 2 + 2.5 + 7.5), 15, 0.01, 0.09, colOf('#b4b0a6'));
  const asphalt = mats.asphalt.clone();
  asphalt.vertexColors = true;
  const walkMat = mats.sidewalk.clone();
  walkMat.vertexColors = true;
  const addMesh = (geo, mat, cast, recv) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !!cast;
    mesh.receiveShadow = recv !== false;
    root.add(mesh);
    return mesh;
  };
  addMesh(roadM.geo(), asphalt);
  addMesh(lotM.geo(), asphalt.clone());
  addMesh(walkM.geo(), walkMat);
  const pw = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#f2efe6', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const py = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#e2b43a', roughness: 0.65, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  addMesh(paintW.geo(), pw);
  addMesh(paintY.geo(), py);

  // ---------- buildings ----------
  const styleMats = {
    stucco: mats.stucco.clone(), brick: mats.brick.clone(), wood: mats.wood.clone(),
  };
  for (const m of Object.values(styleMats)) { m.vertexColors = true; m.envMapIntensity = 0.7; }
  const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', roughness: 0.9 });
  const PAL = {
    house: ['#f4d9b5', '#e8b58a', '#cfe6cf', '#f7e08a', '#a9d3dc', '#f3b8a4', '#ffffff', '#e6a1a1'],
    shop: ['#f6e7c1', '#f0b429', '#e0603f', '#4fb8a8', '#f4ede0', '#ee7f9f', '#4f9be0', '#e8d29a', '#c8553d', '#7bc96f'],
  };
  const wallM = { stucco: new Mesher(), brick: new Mesher(), wood: new Mesher() };
  const roofM = new Mesher();
  const glassM = new Mesher(), awnM = new Mesher();
  const walls = []; // front-facing candidates for signs and murals
  const bodies = [];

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

  // Fill the long parking-lot stretches with plausible low storefronts facing S 1st.
  const realCount = data.buildings.length;
  {
    const FR = rng(77);
    const nearReal = (x, z, r) => {
      for (const b of data.buildings) {
        if (b.fill) continue;
        for (const q of b.p) if (Math.hypot(q[0] - x, q[1] - z) < r) return true;
        if (inPoly(x, z, b.p)) return true;
      }
      return false;
    };
    for (let s0 = 22; s0 < spineLen - 18; s0 += 15 + FR() * 10) {
      const pt = pointAt(spine, spineCum, s0);
      for (const side of [-1, 1]) {
        if (FR() < 0.3) continue;
        const nx = -pt.tz * side, nz = pt.tx * side; // points away from the road
        const w = 9 + FR() * 6, d = 7 + FR() * 3, off = spineW / 2 + 5.2 + d / 2;
        const cx = pt.x + nx * off, cz = pt.z + nz * off;
        if (nearReal(cx, cz, 13) || nearSide(cx, cz, false)) continue;
        if (data.buildings.some((b) => b.fill && Math.hypot(b.cx - cx, b.cz - cz) < w + 2)) continue;
        // rectangle with its front (short normal side) toward the road
        const tx = pt.tx, tz = pt.tz;
        const corner = (a, b) => [cx + tx * a * w / 2 + nx * b * d / 2, cz + tz * a * w / 2 + nz * b * d / 2];
        let poly = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
        let ar = 0;
        for (let i = 0; i < 4; i++) { const a = poly[i], c = poly[(i + 1) % 4]; ar += a[0] * c[1] - c[0] * a[1]; }
        if (ar < 0) poly.reverse();
        data.buildings.push({ h: 4.1 + FR() * 1.0, p: poly, n: '', fill: true, cx, cz });
      }
    }
  }
  data.buildings.forEach((b, bi) => {
    const poly = b.p;
    const cx = poly.reduce((s, q) => s + q[0], 0) / poly.length, cz = poly.reduce((s, q) => s + q[1], 0) / poly.length;
    const near = nearSpine(cx, cz);
    const shop = near.d < 45 || b.h > 7 || b.fill;
    const pal = shop ? PAL.shop : PAL.house;
    const BRICKS = ['#ffffff', '#f6dcc8', '#ecc9a6', '#f2e2d2'];
    const style0 = shop ? (R() < 0.4 ? 'brick' : 'stucco') : R() < 0.45 ? 'wood' : 'stucco';
    const col = colOf(style0 === 'brick' ? BRICKS[Math.floor(R() * BRICKS.length)] : pal[Math.floor(R() * pal.length)]);
    const tone = (style0 === 'brick' ? 1.25 : 1.12) + R() * 0.12;
    const c3 = [col[0] * tone, col[1] * tone, col[2] * tone];
    const style = style0;
    const mat = styleMats[style];
    const rep = mat.map.repeat;
    const m = wallM[style];
    const H = b.h;
    let u0 = 0;
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      if (len < 0.2) continue;
      const k = 1 / 4;
      const ua = u0 * k / rep.x, ub = (u0 + len) * k / rep.x, vt = H * k / rep.y;
      const A = [p1[0], 0, p1[1]], B = [p2[0], 0, p2[1]], At = [p1[0], H, p1[1]], Bt = [p2[0], H, p2[1]];
      const ao = [c3[0] * 0.62, c3[1] * 0.62, c3[2] * 0.66];
      const hb = Math.min(1.1, H * 0.3), vb = hb * k / rep.y;
      const Bm = [p2[0], hb, p2[1]], Am = [p1[0], hb, p1[1]];
      m.tri(A, Bm, B, [ua, 0], [ub, vb], [ub, 0], ao);
      m.tri(A, Am, Bm, [ua, 0], [ua, vb], [ub, vb], ao);
      m.tri(Am, Bt, Bm, [ua, vb], [ub, vt], [ub, vb], c3);
      m.tri(Am, At, Bt, [ua, vb], [ua, vt], [ub, vt], c3);
      u0 += len;
      // outward normal for a counter-clockwise ring
      const nx = (p2[1] - p1[1]) / len, nz = -(p2[0] - p1[0]) / len;
      const mx = (p1[0] + p2[0]) / 2, mz = (p1[1] + p2[1]) / 2;
      const ns = near.d < 80 ? nearSpine(mx, mz) : null;
      if (ns && ns.d < 38 && len >= 4.5) {
        const tx = ns.x - mx, tz = ns.z - mz, tl = Math.hypot(tx, tz) || 1;
        const face = (nx * tx + nz * tz) / tl;
        if (face > 0.55) {
          const dx = (p2[0] - p1[0]) / len, dz = (p2[1] - p1[1]) / len;
          walls.push({ p1, p2, len, nx, nz, dx, dz, H, bi, d: ns.d, mx, mz });
          if (H >= 3.6) {
            const gl = Math.min(len * 0.78, 22);
            const q = (t, y, o) => [mx + dx * t + nx * o, y, mz + dz * t + nz * o];
            const g0 = -gl / 2, g1 = gl / 2;
            const gc = [1, 1, 1];
            glassM.tri(q(g0, 0.55, 0.05), q(g1, 2.6, 0.05), q(g0, 2.6, 0.05), [0, 0], [1, 1], [0, 1], gc);
            glassM.tri(q(g0, 0.55, 0.05), q(g1, 0.55, 0.05), q(g1, 2.6, 0.05), [0, 0], [1, 0], [1, 1], gc);
            if (R() < 0.7 && len > 6) {
              const ac = colOf(['#c4552e', '#1f8a8a', '#d8a31d', '#a3222b', '#2a5d9f', '#f2efe6'][Math.floor(R() * 6)]);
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
    // flat roof with a low parapet look: just a cap
    const tris = THREE.ShapeUtils.triangulateShape(poly.map((q) => new THREE.Vector2(q[0], q[1])), []);
    const rc = colOf(['#8d8780', '#a39b90', '#76706a', '#b5a893'][bi % 4]);
    for (const [ia, ib, ic] of tris) {
      let a = poly[ia], bb = poly[ib], c = poly[ic];
      const cy = (bb[1] - a[1]) * (c[0] - a[0]) - (bb[0] - a[0]) * (c[1] - a[1]);
      if (cy < 0) { const t = bb; bb = c; c = t; }
      roofM.tri([a[0], H + 0.02, a[1]], [bb[0], H + 0.02, bb[1]], [c[0], H + 0.02, c[1]], [a[0] * 0.2, a[1] * 0.2], [bb[0] * 0.2, bb[1] * 0.2], [c[0] * 0.2, c[1] * 0.2], rc);
    }
    // physics near the road
    if (near.d < 42) {
      const fit = rectFit(poly);
      let parea = 0;
      for (let i = 0; i < poly.length; i++) { const a = poly[i], c = poly[(i + 1) % poly.length]; parea += a[0] * c[1] - c[0] * a[1]; }
      parea = Math.abs(parea) / 2;
      if (fit.area < parea * 1.45) {
        bodies.push(solid(fit.cx, H / 2, fit.cz, fit.hw, H / 2, fit.hd, fit.yaw));
      } else {
        for (let i = 0; i < poly.length; i++) {
          const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
          const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
          if (len < 1.5) continue;
          bodies.push(solid((p1[0] + p2[0]) / 2, H / 2, (p1[1] + p2[1]) / 2, len / 2, H / 2, 0.2, -Math.atan2(p2[1] - p1[1], p2[0] - p1[0])));
        }
      }
    }
  });
  for (const [k, m] of Object.entries(wallM)) if (!m.empty) addMesh(m.geo(), styleMats[k], true, true);
  addMesh(roofM.geo(), roofMat, true, true);

  const glassMat = new THREE.MeshStandardMaterial({
    color: '#27465b', roughness: 0.1, metalness: 0.55, envMapIntensity: 1.5,
    emissive: new THREE.Color('#ffb870'), emissiveIntensity: 0,
  });
  glowGlass.push(glassMat);
  if (!glassM.empty) addMesh(glassM.geo(), glassMat, false, false);
  if (!awnM.empty) {
    const am = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', roughness: 0.7, side: THREE.DoubleSide });
    addMesh(awnM.geo(), am, true, true);
  }

  // ---------- signs on the real shops ----------
  const signGeo = new THREE.BoxGeometry(1, 1, 0.14);
  function wallSign(wall, t, y, w, h, tex, emissive = 0.4) {
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: emissive });
    neons.push(m);
    const mesh = new THREE.Mesh(signGeo, m);
    mesh.scale.set(w, h, 1);
    mesh.position.set(wall.mx + wall.dx * t + wall.nx * 0.1, y, wall.mz + wall.dz * t + wall.nz * 0.1);
    mesh.rotation.y = Math.atan2(wall.nx, wall.nz);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  }
  const used = new Set();
  const named = data.pois.filter((p) => p.name && p.type !== 'tree');
  const taken = [];
  for (const poi of named) {
    let best = null;
    for (const w of walls) {
      if (used.has(w)) continue;
      const r = segDist(poi.x, poi.z, w.p1, w.p2);
      if (r.d < 22 && (!best || r.d < best.r.d)) best = { w, r };
    }
    if (!best) continue;
    const { w, r } = best;
    used.add(w);
    const t = (r.t - 0.5) * w.len;
    const theme = THEMES[poi.type] || THEMES.default;
    const tex = signTex(poi.name.toUpperCase().replace(/[’]/g, "'"), theme);
    const sw = Math.min(6, Math.max(3.6, w.len * 0.7));
    wallSign(w, Math.max(-w.len / 2 + sw / 2, Math.min(w.len / 2 - sw / 2, t)), Math.min(3.95, w.H - 0.7), sw, sw / 4, tex);
    taken.push({ w, poi, t });
    // patio umbrellas and tables at eateries
    if (['restaurant', 'cafe', 'pub', 'fast_food', 'bakery'].includes(poi.type)) {
      const cols = ['#c4342c', '#f4efe6', '#e2a71d', '#1f7a7a'];
      for (let k = 0; k < 2; k++) {
        const o = 2.4 + k * 0.1, tt = t + (k ? 2.6 : -2.6);
        const ux = w.mx + w.dx * tt + w.nx * o, uz = w.mz + w.dz * tt + w.nz * o;
        if (nearSpine(ux, uz).d < spineW / 2 + 1.5) continue;
        const um = new THREE.MeshStandardMaterial({ color: cols[(taken.length + k) % 4], roughness: 0.7, side: THREE.DoubleSide });
        const umb = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.5, 10, 1, true), um);
        umb.position.set(ux, 2.35, uz);
        umb.castShadow = true;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), mats.iron);
        pole.position.set(ux, 1.2, uz);
        const tab = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 14), mats.wood);
        tab.position.set(ux, 0.78, uz);
        tab.castShadow = true;
        root.add(umb, pole, tab);
      }
    }
  }

  const FILL = ['TACOS', 'BARBER', 'LLANTAS', 'TAMALES', 'LICORES', 'VINTAGE', 'BOOTS', 'LAUNDRY', 'PAWN', 'NAILS', 'SNOW CONES', 'RECORDS', 'CELL REPAIR', 'PANADERIA'];
  const FTHEME = [THEMES.restaurant, THEMES.cafe, THEMES.default, THEMES.pub, THEMES.bakery, THEMES.fast_food];
  let fi = 0;
  const fillSeen = new Set();
  for (const w of walls) {
    if (w.bi < realCount || fillSeen.has(w.bi) || w.len < 6) continue;
    fillSeen.add(w.bi);
    used.add(w);
    const tex = signTex(FILL[fi % FILL.length], FTHEME[fi % FTHEME.length]);
    fi++;
    const sw = Math.min(5.2, w.len * 0.75);
    wallSign(w, 0, Math.min(3.95, w.H - 0.6), sw, sw / 4, tex);
  }

  // ---------- murals ----------
  function muralTex(kind) {
    return canvasTex((g, w, h) => {
      if (kind === 'greet') {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#2b7fd4'); sky.addColorStop(1, '#bfe3f5');
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        const letters = 'GREETINGS FROM AUSTIN'.split(' ');
        const rows = [letters[0], letters[1] + ' ' + letters[2]];
        const fills = [['#ffcf3d', '#ff7a2f'], ['#37c6a4', '#1b7f9e'], ['#ff6b6b', '#c1121f'], ['#8ed16f', '#2f8f4e']];
        rows.forEach((row, ri) => {
          const size = ri === 0 ? h * 0.46 : h * 0.4;
          g.font = `900 ${size}px Impact, "Bebas Neue", sans-serif`;
          g.textAlign = 'center'; g.textBaseline = 'middle';
          let x = w / 2 - g.measureText(row).width / 2;
          for (const ch of row) {
            const cw = g.measureText(ch).width;
            const gr = g.createLinearGradient(0, h * (ri ? 0.55 : 0.1), 0, h * (ri ? 0.95 : 0.55));
            const f = fills[Math.floor(R() * fills.length)];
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
          const x = R() * w, y = h * (0.8 + R() * 0.16);
          g.strokeStyle = '#3d8a3c'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y + 26); g.lineTo(x, y); g.stroke();
          g.fillStyle = ['#3b4fd6', '#5a6cf0', '#7c8bff'][i % 3]; g.beginPath(); g.arc(x, y - 4, 6, 0, 7); g.fill();
        }
        g.font = `900 ${h * 0.2}px Impact, "Bebas Neue", sans-serif`;
        g.textAlign = 'center'; g.fillStyle = '#fff8e6'; g.strokeStyle = '#7a1d3a'; g.lineWidth = 6;
        g.strokeText('LOWRIDE LIFE', w / 2, h * 0.3); g.fillText('LOWRIDE LIFE', w / 2, h * 0.3);
        g.font = `700 ${h * 0.09}px "Bebas Neue", Impact, sans-serif`;
        g.fillText('SOUTH 1ST  ·  SOUTH SIDE', w / 2, h * 0.46);
      }
    }, 1024, 512);
  }
  const muralWalls = walls.filter((w) => w.len >= 11 && w.H >= 4.6 && !used.has(w)).sort((a, b) => a.d - b.d);
  const spots = [];
  const landmarks = [];
  for (const w of muralWalls) {
    if (spots.length >= 2) break;
    if (spots.every((s) => Math.hypot(s.mx - w.mx, s.mz - w.mz) > 120)) spots.push(w);
  }
  spots.forEach((w, i) => {
    const mw = Math.min(w.len * 0.86, 12), mh = Math.min(w.H - 0.7, mw / 2);
    const m = new THREE.MeshStandardMaterial({ map: muralTex(i ? 'sun' : 'greet'), roughness: 0.85 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), m);
    mesh.position.set(w.mx + w.nx * 0.07, 0.4 + mh / 2, w.mz + w.nz * 0.07);
    mesh.rotation.y = Math.atan2(w.nx, w.nz);
    mesh.receiveShadow = true;
    root.add(mesh);
    used.add(w);
    landmarks.push({ name: i ? 'mural-sun' : 'mural-greetings', s: nearSpine(w.mx, w.mz).s, side: Math.sign((w.mx - nearSpine(w.mx, w.mz).x) * 1 + 0) });
  });

  // ---------- rim and tire shop (ours, on the strip) ----------
  const shopWall = walls.filter((w) => !used.has(w) && w.len >= 8 && w.H >= 4 && w.d < 20 && w.mz < -250 && w.mz > -380)
    .sort((a, b) => b.len - a.len)[0] || walls.filter((w) => !used.has(w) && w.len >= 7 && w.H >= 3.6).sort((a, b) => Math.abs(a.mz + 300) - Math.abs(b.mz + 300))[0];
  if (shopWall) {
    const w = shopWall;
    used.add(w);
    landmarks.push({ name: 'rim-shop', s: nearSpine(w.mx, w.mz).s });
    wallSign(w, 0, Math.min(4.1, w.H - 0.6), Math.min(8, w.len * 0.9), 1.9, signTex('SOUTH SIDE RIMS & TIRES', { bg: '#0d0d0f', fg: '#ffd23a', edge: '#e11d2e', glow: '#ff3b3b' }, 1024, 240), 0.5);
    const door = canvasTex((g, cw, ch) => {
      g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, cw, ch);
      g.strokeStyle = '#8c9096'; g.lineWidth = 3;
      for (let y = 0; y < ch; y += ch / 9) { g.beginPath(); g.moveTo(0, y); g.lineTo(cw, y); g.stroke(); }
    }, 256, 256);
    const dm = new THREE.MeshStandardMaterial({ map: door, roughness: 0.5, metalness: 0.5 });
    const bay = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.7), dm);
    bay.position.set(w.mx + w.dx * -2.2 + w.nx * 0.06, 1.35, w.mz + w.dz * -2.2 + w.nz * 0.06);
    bay.rotation.y = Math.atan2(w.nx, w.nz);
    root.add(bay);
    // wire-wheel display, chrome on poles by the door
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
    const wm = new THREE.MeshStandardMaterial({ map: wheelTex, roughness: 0.3, metalness: 0.6, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
    for (let k = 0; k < 3; k++) {
      const t = 1.4 + k * 1.5;
      const disc = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), wm);
      disc.position.set(w.mx + w.dx * t + w.nx * 0.12, 1.6 + (k % 2) * 0.5, w.mz + w.dz * t + w.nz * 0.12);
      disc.rotation.y = Math.atan2(w.nx, w.nz);
      root.add(disc);
    }
    const tireM = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.95 });
    for (let k = 0; k < 6; k++) {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.17, 8, 16), tireM);
      tire.rotation.x = Math.PI / 2;
      tire.position.set(w.mx + w.dx * 5 + w.nx * 1.4, 0.17 + k * 0.34, w.mz + w.dz * 5 + w.nz * 1.4);
      tire.castShadow = true;
      root.add(tire);
    }
  }

  // ---------- live oaks (instanced) and palms ----------
  const treeSpots = [];
  const blocked = (x, z) => {
    for (const b of data.buildings) {
      if (Math.abs(b.p[0][0] - x) > 40 || Math.abs(b.p[0][1] - z) > 40) continue;
      if (inPoly(x, z, b.p)) return true;
    }
    return false;
  };
  const spineN = (s) => { const p = pointAt(spine, spineCum, s); return { ...p, nx: -p.tz, nz: p.tx }; };
  for (let s = 12; s < spineLen - 8; s += 17 + R() * 11) {
    const p = spineN(s);
    for (const side of [-1, 1]) {
      if (R() < 0.18) continue;
      const o = spineW / 2 + 3.4 + R() * 1.4;
      const x = p.x + p.nx * o * side, z = p.z + p.nz * o * side;
      if (nearSide(x, z, true) || blocked(x, z)) continue;
      treeSpots.push([x, z, 0.85 + R() * 0.55]);
    }
  }
  for (const poi of data.pois) if (poi.type === 'tree' && nearSpine(poi.x, poi.z).d < 120) treeSpots.push([poi.x, poi.z, 1 + R() * 0.4]);
  // a few big shade trees in the lots behind the shops
  for (let i = 0; i < 40; i++) {
    const p = spineN(R() * spineLen);
    const side = R() < 0.5 ? -1 : 1;
    const o = 22 + R() * 40;
    const x = p.x + p.nx * o * side, z = p.z + p.nz * o * side;
    if (nearSide(x, z, false) || blocked(x, z)) continue;
    treeSpots.push([x, z, 1.1 + R() * 0.6]);
  }
  const canopyParts = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.4, rr = i === 0 ? 0 : 2.1;
    const ico = new THREE.IcosahedronGeometry(2.3 + (i % 3) * 0.35, 1);
    ico.translate(Math.cos(ang) * rr, 6.2 + (i % 2) * 0.9 - (i === 0 ? 0 : 0.4), Math.sin(ang) * rr);
    canopyParts.push(ico);
  }
  const canopyGeo = mergeGeometries(canopyParts);
  canopyGeo.computeVertexNormals();
  const canopyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, envMapIntensity: 0.4 });
  const canopy = new THREE.InstancedMesh(canopyGeo, canopyMat, treeSpots.length);
  const trunkGeo = new THREE.CylinderGeometry(0.34, 0.6, 4.6, 8);
  trunkGeo.translate(0, 2.3, 0);
  const barkM = mats.bark.clone();
  const trunks = new THREE.InstancedMesh(trunkGeo, barkM, treeSpots.length);
  const dummy = new THREE.Object3D();
  const gcol = new THREE.Color();
  treeSpots.forEach(([x, z, sc], i) => {
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, R() * 6.28, 0);
    dummy.scale.set(sc, sc * (0.9 + R() * 0.3), sc);
    dummy.updateMatrix();
    canopy.setMatrixAt(i, dummy.matrix);
    trunks.setMatrixAt(i, dummy.matrix);
    gcol.setHSL(0.27 + R() * 0.05, 0.42 + R() * 0.12, 0.2 + R() * 0.07);
    canopy.setColorAt(i, gcol);
  });
  canopy.castShadow = true; canopy.receiveShadow = true; trunks.castShadow = true;
  root.add(canopy, trunks);

  // Palms by the shop fronts.
  const frondTex = frondMap();
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, transparent: false });
  const trunkParts = [], frondParts = [];
  const palmSpots = [];
  for (const t of taken) {
    const w = t.w;
    for (const k of [-1, 1]) {
      const tt = t.t + k * (w.len * 0.42);
      const x = w.mx + w.dx * tt + w.nx * 3.2, z = w.mz + w.dz * tt + w.nz * 3.2;
      if (nearSpine(x, z).d < spineW / 2 + 2 || nearSide(x, z, true)) continue;
      palmSpots.push([x, z]);
    }
  }
  palmSpots.slice(0, 18).forEach(([x, z], i) => {
    const hgt = 6 + (i % 4) * 1.1, lean = (R() - 0.5) * 0.25;
    const tg = new THREE.CylinderGeometry(0.15, 0.27, hgt, 7);
    tg.translate(0, hgt / 2, 0);
    tg.rotateZ(lean);
    tg.translate(x, 0, z);
    trunkParts.push(tg);
    const top = [x - Math.sin(lean) * hgt, hgt * Math.cos(lean), z];
    for (let k = 0; k < 9; k++) {
      const fg = new THREE.PlaneGeometry(2.8, 3.6);
      fg.translate(0, 1.7, 0);
      fg.rotateX(-1.0 + (k % 3) * 0.28);
      fg.rotateY((k / 9) * Math.PI * 2 + i);
      fg.translate(top[0], top[1], top[2]);
      frondParts.push(fg);
    }
  });
  if (trunkParts.length) {
    const pm = new THREE.Mesh(mergeGeometries(trunkParts), new THREE.MeshStandardMaterial({ color: '#8d7355', roughness: 0.95 }));
    pm.castShadow = true;
    const fm = new THREE.Mesh(mergeGeometries(frondParts), frondMat);
    fm.castShadow = true;
    root.add(pm, fm);
  }

  // ---------- power poles and wires ----------
  const poleParts = [], wireParts = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 0.95 });
  const wireMat = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.6 });
  const poles = [];
  for (let s = 14; s < spineLen - 6; s += 38) {
    const p = spineN(s);
    const o = spineW / 2 + 4.6;
    const x = p.x + p.nx * o, z = p.z + p.nz * o; // east side of the strip
    if (blocked(x, z) || nearSide(x, z, true)) continue;
    poles.push({ x, z, tx: p.tx, tz: p.tz, yaw: Math.atan2(p.tx, p.tz) });
  }
  poles.forEach((p, i) => {
    const pg = new THREE.CylinderGeometry(0.14, 0.2, 10.5, 7);
    pg.translate(p.x, 5.25, p.z);
    poleParts.push(pg);
    for (const y of [9.9, 8.7]) {
      const arm = new THREE.BoxGeometry(2.4, 0.14, 0.14);
      arm.rotateY(p.yaw + Math.PI / 2);
      arm.translate(p.x, y, p.z);
      poleParts.push(arm);
    }
    const nxt = poles[i + 1];
    if (!nxt || Math.hypot(nxt.x - p.x, nxt.z - p.z) > 60) return;
    const sideV = [Math.cos(p.yaw), -Math.sin(p.yaw)];
    for (const [oy, os] of [[9.9, -1], [9.9, 1], [8.7, 0]]) {
      const a = new THREE.Vector3(p.x + sideV[0] * os * 1.0, oy, p.z + sideV[1] * os * 1.0);
      const b = new THREE.Vector3(nxt.x + sideV[0] * os * 1.0, oy, nxt.z + sideV[1] * os * 1.0);
      const m = a.clone().add(b).multiplyScalar(0.5);
      m.y -= 0.9;
      const curve = new THREE.QuadraticBezierCurve3(a, m, b);
      wireParts.push(new THREE.TubeGeometry(curve, 8, 0.025, 3, false));
    }
  });
  if (poleParts.length) {
    const pm = new THREE.Mesh(mergeGeometries(poleParts), poleMat);
    pm.castShadow = true;
    root.add(pm);
    const wm = new THREE.Mesh(mergeGeometries(wireParts), wireMat);
    root.add(wm);
  }

  // ---------- street name blades ----------
  const seen = new Set();
  for (const r of sideRoads) {
    if (!r.name || r.name === 'South 1st Street' || seen.has(r.name)) continue;
    let best = { d: 1e9 };
    for (let i = 1; i < r.p.length; i++) {
      for (const q of [r.p[i - 1], r.p[i]]) {
        const ns = nearSpine(q[0], q[1]);
        if (ns.d < best.d) best = { d: ns.d, x: q[0], z: q[1], ns };
      }
    }
    if (best.d > 14) continue;
    seen.add(r.name);
    const abbr = r.name.replace('West ', 'W ').replace('East ', 'E ').replace(' Street', ' ST').replace(' Avenue', ' AVE').replace(' Lane', ' LN').toUpperCase();
    const sx = best.ns.x + (best.x - best.ns.x) * 0.0 + 8.6 * Math.sign(best.x - best.ns.x || 1);
    const sz = best.ns.z + 5;
    if (blocked(sx, sz)) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), mats.iron);
    pole.position.set(sx, 1.6, sz);
    const tex = signTex(abbr, { bg: '#0b6b3a', fg: '#ffffff', edge: '#ffffff' }, 384, 96);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.38, 0.05), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
    blade.position.set(sx, 3.2, sz);
    blade.castShadow = true;
    root.add(pole, blade);
  }

  // ---------- barricades at both ends ----------
  const stripe = canvasTex((g, w, h) => {
    for (let i = -h; i < w; i += 40) {
      g.fillStyle = (i / 40) % 2 ? '#f4f0e6' : '#f06a12';
      g.beginPath(); g.moveTo(i, h); g.lineTo(i + 20, h); g.lineTo(i + 20 + h, 0); g.lineTo(i + h, 0); g.fill();
    }
  }, 256, 64);
  const endTex = signTex('AUSTIN CONTINUES SOON', { bg: '#10151f', fg: '#ffd23a', edge: '#f06a12', glow: '#ffd23a' }, 1024, 200);
  const ends = [];
  for (const [s, dir] of [[0, 1], [spineLen, -1]]) {
    const p = pointAt(spine, spineCum, Math.min(spineLen - 0.1, Math.max(0.1, s)));
    const yaw = Math.atan2(p.tx, p.tz);
    const g = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.BoxGeometry(24, 0.5, 0.3), new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 }));
    bar.position.y = 0.95; bar.castShadow = true;
    const lowbar = bar.clone(); lowbar.position.y = 0.5;
    g.add(bar, lowbar);
    const board = new THREE.Mesh(new THREE.BoxGeometry(7, 1.4, 0.15), new THREE.MeshStandardMaterial({ map: endTex, roughness: 0.5, emissive: '#fff', emissiveMap: endTex, emissiveIntensity: 0.3 }));
    board.position.set(0, 2.1, 0); board.castShadow = true;
    neons.push(board.material);
    g.add(board);
    for (const sx of [-3.4, 3.4]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.4, 0.2), mats.iron);
      leg.position.set(sx, 1.2, 0); g.add(leg);
    }
    g.position.set(p.x, 0, p.z);
    g.rotation.y = yaw + (dir < 0 ? Math.PI : 0);
    root.add(g);
    solid(p.x, 1.2, p.z, 12, 1.2, 0.5, yaw);
    ends.push({ x: p.x, z: p.z });
  }

  // ---------- skyline (follows the camera, true bearings) ----------
  const sky3d = new THREE.Group();
  sky3d.visible = false;
  scene.add(sky3d);
  const ref = spine[Math.floor(spine.length * 0.45)];
  const winCell = (night) => canvasTex((g, w, h) => {
    g.fillStyle = night ? '#0d1220' : '#86a6c6';
    g.fillRect(0, 0, w, h);
    if (night) {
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
  const towerMeshes = [];
  const EX = 1.7;
  function tower(x, z, wid, hgt, tex) {
    const d = Math.hypot(x - ref[0], z - ref[1]);
    const Rr = Math.min(165, 105 + d * 0.014);
    const s = Rr / d;
    const W = Math.max(1.4, wid * s * EX), H = hgt * s * EX;
    const geo = new THREE.BoxGeometry(W, H, W * 0.9);
    geo.translate(0, H / 2 - 1, 0);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, W / 1.6), uv.getY(i) * Math.max(1, H / 1.6));
    const mesh = new THREE.Mesh(geo, towerMat);
    mesh.position.set(((x - ref[0]) / d) * Rr, 0, ((z - ref[1]) / d) * Rr);
    mesh.userData = { H, geo };
    sky3d.add(mesh);
    towerMeshes.push(mesh);
    return mesh;
  }
  const tcol = (geo, H, haze) => {
    const pos = geo.attributes.position, nor = geo.attributes.normal;
    const c = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const lit = 0.55 + 0.45 * Math.max(0, nor.getX(i) * SUN_DIR.x + nor.getY(i) * 0.3 + nor.getZ(i) * SUN_DIR.z) ;
      const yy = (pos.getY(i) + 1) / H;
      const k = Math.max(0, 1 - yy / 0.45) * 0.5 + 0.04;
      c[i * 3] = (1 - k) * lit + haze.r * k;
      c[i * 3 + 1] = (1 - k) * lit + haze.g * k;
      c[i * 3 + 2] = (1 - k) * lit + haze.b * k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  };
  const skylineDefs = data.towers.map((t) => ({ ...t, wid: 22 + Math.min(26, t.h * 0.12) }));
  const mk = (night) => {
    const haze = night ? hazeNight : hazeDay;
    for (const m of towerMeshes) tcol(m.userData.geo, m.userData.H, haze);
  };
  skylineDefs.forEach((t) => {
    const m = tower(t.x, t.z, t.wid, t.h, dayTex);
    // crown on the tallest ones
    if (t.h > 140) {
      const c = tower(t.x, t.z, t.wid * 0.62, t.h * 1.1, dayTex);
      c.userData = c.userData;
    }
    void m;
  });
  // Texas State Capitol: granite body, drum, copper-green dome and the statue.
  {
    const cap = data.capitol;
    const d = Math.hypot(cap.x - ref[0], cap.z - ref[1]);
    const Rr = Math.min(165, 105 + d * 0.014), s = Rr / d;
    const g = new THREE.Group();
    const granite = new THREE.MeshBasicMaterial({ color: '#d79a86', fog: false });
    const dome = new THREE.MeshBasicMaterial({ color: '#c9d9d2', fog: false });
    const f = s * EX;
    const body = new THREE.Mesh(new THREE.BoxGeometry(135 * f, 38 * f, 40 * f), granite);
    body.position.y = 19 * f;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(15 * f, 17 * f, 22 * f, 20), granite);
    drum.position.y = (38 + 11) * f;
    const cupola = new THREE.Mesh(new THREE.SphereGeometry(14.5 * f, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), dome);
    cupola.position.y = 60 * f;
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.5 * f, 3 * f, 14 * f, 8), granite);
    lantern.position.y = (60 + 14.5 + 5) * f;
    const star = new THREE.Mesh(new THREE.ConeGeometry(2 * f, 8 * f, 6), dome);
    star.position.y = (60 + 14.5 + 14) * f;
    g.add(body, drum, cupola, lantern, star);
    g.position.set(((cap.x - ref[0]) / d) * Rr, -1, ((cap.z - ref[1]) / d) * Rr);
    g.rotation.y = Math.atan2(-(cap.x - ref[0]), -(cap.z - ref[1])) * 0 ;
    sky3d.add(g);
    g.userData.capitol = true;
    sky3d.userData.capitol = { granite, dome };
  }
  mk(false);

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

  // ---------- spawn and bounds ----------
  const p0 = pointAt(spine, spineCum, 120);
  const spawn = {
    x: p0.x - p0.tz * 3.6 + OFF.x, z: p0.z + p0.tx * 3.6 + OFF.z, // right-hand lane heading north
    yaw: Math.atan2(p0.tx, p0.tz),
  };
  void ends;

  return {
    root, sky3d, neons, spawn, spineLen, solid, landmarks,
    at: (sv) => pointAt(spine, spineCum, Math.max(0.1, Math.min(spineLen - 0.1, sv))),
    // Where to put the car back if it wanders off the strip (null when it's fine).
    checkBounds(wx, wz) {
      const x = wx - OFF.x, z = wz - OFF.z;
      const n = nearSpine(x, z);
      const atEnd = (n.s < 4 || n.s > spineLen - 4);
      if (n.d > 150 || (atEnd && n.d > 30)) {
        const s = Math.max(30, Math.min(spineLen - 30, n.s));
        const p = pointAt(spine, spineCum, s);
        return { x: p.x + OFF.x, z: p.z + OFF.z, yaw: Math.atan2(p.tx * (n.s > spineLen / 2 ? -1 : 1), p.tz * (n.s > spineLen / 2 ? -1 : 1)) };
      }
      return null;
    },
    update(dt, camera) {
      sky3d.position.set(camera.position.x, 0, camera.position.z);
      clouds.rotation.y += dt * 0.003;
    },
    setNight(night) {
      towerMat.map = night ? nightTex : dayTex;
      towerMat.needsUpdate = true;
      mk(night);
      for (const g of glowGlass) g.emissiveIntensity = night ? 1.0 : 0;
      clouds.visible = !night;
      sunSprite.visible = !night;
      const cp = sky3d.userData.capitol;
      if (cp) { cp.granite.color.set(night ? '#3a2a30' : '#d79a86'); cp.dome.color.set(night ? '#2f3a38' : '#c9d9d2'); }
    },
  };
}
