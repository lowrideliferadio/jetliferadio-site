// Turns raw OpenStreetMap (Overpass) extracts into the South Austin tile set under assets/sa/.
// Data (c) OpenStreetMap contributors, ODbL. Re-fetch with tools/osm/make_queries.sh + run_fetch.sh.
// Local frame (same as the old S 1st strip): +X east, -Z north, metres, origin near S 1st & Live Oak.
//   node tools/prepare-southaustin.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '../assets/sa');
const LAT0 = 30.2412, LON0 = -97.7592;
const KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KZ = 110574;
const P = (la, lo) => [(lo - LON0) * KX, -(la - LAT0) * KZ];
const r1 = (v) => Math.round(v * 10) / 10;

// World box (the Overpass queries cover this) and tiling.
const B = { x0: -3520, x1: 1860, z0: -990, z1: 5900 };
const TILE = 250;
const NX = Math.ceil((B.x1 - B.x0) / TILE), NZ = Math.ceil((B.z1 - B.z0) / TILE);
const tkey = (x, z) => Math.floor((x - B.x0) / TILE) + '_' + Math.floor((z - B.z0) / TILE);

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
const R = rng(1962);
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

// ---------- read raw extracts ----------
const files = fs.readdirSync(path.join(here, 'osm')).filter((f) => /^(roads|bld)_\d+\.json$/.test(f));
const ways = new Map(), nodes = [];
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(here, 'osm', f), 'utf8'));
  for (const e of j.elements || []) {
    if (e.type === 'way') ways.set(e.id, e);
    else if (e.type === 'node') nodes.push(e);
  }
}
console.log('ways', ways.size, 'nodes', nodes.length);

// ---------- roads ----------
const KINDS = ['service', 'residential', 'tertiary', 'secondary', 'primary', 'motorway'];
const SPEC = {
  motorway: [5, 14], motorway_link: [5, 7], trunk: [5, 13], trunk_link: [4, 7], primary: [4, 14], primary_link: [4, 7],
  secondary: [3, 12], secondary_link: [3, 7], tertiary: [2, 9], tertiary_link: [2, 7], unclassified: [1, 7.2],
  residential: [1, 7.2], living_street: [1, 6], service: [0, 4.6],
};
const MAIN1 = new Set(['South 1st Street', 'South Congress Avenue']);
const MAIN2 = new Set(['West Oltorf Street', 'East Oltorf Street', 'West Ben White Boulevard', 'East Ben White Boulevard', 'West William Cannon Drive', 'East William Cannon Drive', 'Woodward Street', 'East Stassney Lane', 'South Lamar Boulevard', 'East Riverside Drive', 'South Pleasant Valley Road']);

function clipSeg(a, b) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - B.x0], [dx, B.x1 - a[0]], [-dz, a[1] - B.z0], [dz, B.z1 - a[1]]]) {
    if (p === 0) { if (q < 0) return null; } else {
      const t = q / p;
      if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
  }
  return [[a[0] + dx * t0, a[1] + dz * t0], [a[0] + dx * t1, a[1] + dz * t1]];
}

const roads = []; // {rank, k, w, name, main, p:[[x,z]...]}
for (const e of ways.values()) {
  const t = e.tags || {};
  const sp = SPEC[t.highway];
  if (!sp || !e.geometry) continue;
  if (t.tunnel === 'yes' || t.tunnel === 'building_passage') continue;
  const pts = e.geometry.map((g) => P(g.lat, g.lon));
  let w = sp[1];
  const lanes = +t.lanes;
  if (lanes && sp[0] >= 3) w = Math.max(9, Math.min(20, lanes * 3.3 + 1.2));
  else if (lanes && sp[0] === 2 && lanes >= 4) w = 12;
  const name = t.name || '';
  const main = MAIN1.has(name) ? 1 : MAIN2.has(name) ? 2 : 0;
  // clip to the world box, splitting into runs
  let run = null;
  const runs = [];
  for (let i = 1; i < pts.length; i++) {
    const c = clipSeg(pts[i - 1], pts[i]);
    if (!c) { run = null; continue; }
    if (!run) { run = [c[0]]; runs.push(run); }
    else if (Math.hypot(run[run.length - 1][0] - c[0][0], run[run.length - 1][1] - c[0][1]) > 0.5) { run = [c[0]]; runs.push(run); }
    run.push(c[1]);
    if (Math.hypot(c[1][0] - pts[i][0], c[1][1] - pts[i][1]) > 0.5) run = null;
  }
  const kname = sp[0] >= 5 ? 'motorway' : t.highway.replace(/_link$/, '');
  const ki = Math.max(0, KINDS.indexOf(kname === 'trunk' ? 'motorway' : kname === 'unclassified' || kname === 'living_street' ? 'residential' : kname));
  for (const r of runs) if (r.length > 1) roads.push({ rank: sp[0], k: ki, w: r1(w), name, main, link: /_link$/.test(t.highway), p: r });
}
console.log('road runs', roads.length);

// segment hash for fast "how close is the nearest road" queries
const HC = 25;
const hash = new Map();
const hk = (i, j) => i * 100003 + j;
const segs = [];
for (const [ri, r] of roads.entries()) {
  for (let i = 1; i < r.p.length; i++) {
    const s = { a: r.p[i - 1], b: r.p[i], ri };
    segs.push(s);
    const x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0]), z0 = Math.min(s.a[1], s.b[1]), z1 = Math.max(s.a[1], s.b[1]);
    for (let ci = Math.floor(x0 / HC) - 1; ci <= Math.floor(x1 / HC) + 1; ci++) for (let cj = Math.floor(z0 / HC) - 1; cj <= Math.floor(z1 / HC) + 1; cj++) {
      const k = hk(ci, cj);
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push(s);
    }
  }
}
function segd(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}
// edge-clearance = distance to road centre minus half its width; skip a road index with 'skip'
function clearance(x, z, skipRi = -1) {
  let m = 1e9;
  const l = hash.get(hk(Math.floor(x / HC), Math.floor(z / HC)));
  if (!l) return m;
  for (const s of l) {
    if (s.ri === skipRi) continue;
    const d = segd(x, z, s.a, s.b) - roads[s.ri].w / 2;
    if (d < m) m = d;
  }
  return m;
}

// ---------- distance field (to nearest road centre line), 20 m cells, capped at 255 ----------
const FC = 20;
const FNX = Math.ceil((B.x1 - B.x0) / FC), FNZ = Math.ceil((B.z1 - B.z0) / FC);
const field = new Float32Array(FNX * FNZ).fill(255);
for (const s of segs) {
  const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  const n = Math.max(1, Math.ceil(len / 12));
  for (let k = 0; k <= n; k++) {
    const x = s.a[0] + (s.b[0] - s.a[0]) * k / n, z = s.a[1] + (s.b[1] - s.a[1]) * k / n;
    const ci = Math.floor((x - B.x0) / FC), cj = Math.floor((z - B.z0) / FC);
    const R2 = 14;
    for (let i = Math.max(0, ci - R2); i <= Math.min(FNX - 1, ci + R2); i++) for (let j = Math.max(0, cj - R2); j <= Math.min(FNZ - 1, cj + R2); j++) {
      const d = Math.hypot(B.x0 + (i + 0.5) * FC - x, B.z0 + (j + 0.5) * FC - z);
      if (d < field[j * FNX + i]) field[j * FNX + i] = d;
    }
  }
}
const fieldU8 = Uint8Array.from(field, (v) => Math.min(255, Math.round(v)));
const fieldAt = (x, z) => {
  const i = Math.floor((x - B.x0) / FC), j = Math.floor((z - B.z0) / FC);
  if (i < 0 || j < 0 || i >= FNX || j >= FNZ) return 255;
  return field[j * FNX + i];
};

// ---------- buildings ----------
function area(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length]; a += x1 * z2 - x2 * z1; }
  return a / 2;
}
function simplify(poly) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = out[out.length - 1] || poly[poly.length - 1], b = poly[i];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.8) continue;
    out.push(b);
  }
  return out.length >= 3 ? out : poly;
}
const buildings = [];
const bhash = new Map();
for (const e of ways.values()) {
  const t = e.tags || {};
  if (!t.building || !e.geometry || e.geometry.length < 4) continue;
  let poly = e.geometry.map((g) => P(g.lat, g.lon));
  poly.pop();
  const cx = poly.reduce((s, q) => s + q[0], 0) / poly.length, cz = poly.reduce((s, q) => s + q[1], 0) / poly.length;
  if (cx < B.x0 || cx > B.x1 || cz < B.z0 || cz > B.z1) continue;
  if (Math.abs(area(poly)) < 14) continue;
  if (fieldAt(cx, cz) > 70) continue;
  if (area(poly) < 0) poly.reverse();
  poly = simplify(poly);
  let h = parseFloat(t.height);
  if (!h) h = t['building:levels'] ? +t['building:levels'] * 3.4 + 1 : t.building === 'house' || t.building === 'residential' ? 5.5 : t.building === 'garage' || t.building === 'shed' ? 3.2 : 4.5;
  h = Math.max(3, Math.min(h, 40));
  const b = { h: r1(h), p: poly.map((q) => [r1(q[0]), r1(q[1])]), n: t.name || '', cx, cz, fill: 0 };
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const q of b.p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
  b.bb = [x0, z0, x1, z1];
  buildings.push(b);
  for (let i = Math.floor(x0 / 30); i <= Math.floor(x1 / 30); i++) for (let j = Math.floor(z0 / 30); j <= Math.floor(z1 / 30); j++) {
    const k = hk(i, j);
    if (!bhash.has(k)) bhash.set(k, []);
    bhash.get(k).push(b);
  }
}
console.log('buildings', buildings.length);
function pointInPoly(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
// true when a circle at (x,z) with radius r touches a building footprint
function hitsBuilding(x, z, r) {
  for (let i = Math.floor((x - r) / 30); i <= Math.floor((x + r) / 30); i++) for (let j = Math.floor((z - r) / 30); j <= Math.floor((z + r) / 30); j++) {
    const l = bhash.get(hk(i, j));
    if (!l) continue;
    for (const b of l) {
      if (x + r < b.bb[0] || x - r > b.bb[2] || z + r < b.bb[1] || z - r > b.bb[3]) continue;
      if (pointInPoly(x, z, b.p)) return true;
      for (let k = 0; k < b.p.length; k++) if (segd(x, z, b.p[k], b.p[(k + 1) % b.p.length]) < r) return true;
    }
  }
  return false;
}

// ---------- shops / eateries / trees from OSM nodes ----------
const pois = [], osmTrees = [];
for (const e of nodes) {
  const t = e.tags || {};
  const [x, z] = P(e.lat, e.lon);
  if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) continue;
  if (t.natural === 'tree') osmTrees.push([r1(x), r1(z)]);
  else if (t.name && (t.amenity || t.shop)) pois.push({ type: t.amenity || t.shop, name: t.name.slice(0, 30), x: r1(x), z: r1(z) });
}
console.log('pois', pois.length, 'osm trees', osmTrees.length);

// ---------- storefront fill along S 1st / S Congress and the big cross streets ----------
const fillLots = [], palms = [], poles = [];
const fillBoxes = [];
for (const [ri, r] of roads.entries()) {
  if (!r.main || r.rank < 3 || r.link) continue;
  const prob = r.main === 1 ? 0.78 : 0.4;
  const cum = [0];
  for (let i = 1; i < r.p.length; i++) cum.push(cum[i - 1] + Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]));
  const total = cum[cum.length - 1];
  const at = (s) => {
    let i = 1;
    while (i < r.p.length - 1 && cum[i] < s) i++;
    const a = r.p[i - 1], b = r.p[i], l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
  };
  for (let s = 8; s < total - 8; s += 15 + R() * 10) {
    const pt = at(s);
    for (const side of [-1, 1]) {
      if (R() > prob) continue;
      const nx = -pt.tz * side, nz = pt.tx * side;
      const w = 9 + R() * 6, d = 7 + R() * 3, off = r.w / 2 + 5.2 + d / 2;
      const cx = pt.x + nx * off, cz = pt.z + nz * off;
      if (cx < B.x0 + 20 || cx > B.x1 - 20 || cz < B.z0 + 20 || cz > B.z1 - 20) continue;
      if (hitsBuilding(cx, cz, Math.max(w, d) * 0.62 + 2.5)) continue;
      if (clearance(cx, cz, ri) < Math.max(w, d) * 0.55 + 1.5) continue;
      if (fillBoxes.some((f) => Math.hypot(f.cx - cx, f.cz - cz) < w + 2.5)) continue;
      const tx = pt.tx, tz = pt.tz;
      const corner = (a, b) => [cx + tx * a * w / 2 + nx * b * d / 2, cz + tz * a * w / 2 + nz * b * d / 2];
      let poly = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      if (area(poly) < 0) poly.reverse();
      const b = { h: r1(4.1 + R() * 1.0), p: poly.map((q) => [r1(q[0]), r1(q[1])]), n: '', cx, cz, fill: 1 };
      buildings.push(b);
      fillBoxes.push({ cx, cz });
      // lot pavement in front, from the sidewalk to the shop
      const f0 = r.w / 2 + 2.6, f1 = off - d / 2 + 0.2;
      const lc = (a, o) => [r1(pt.x + tx * a * (w / 2 + 2) + nx * o), r1(pt.z + tz * a * (w / 2 + 2) + nz * o)];
      fillLots.push({ cx, cz, q: [lc(-1, f0), lc(1, f0), lc(1, f1), lc(-1, f1)] });
      if (R() < 0.55) {
        const k = R() < 0.5 ? -1 : 1;
        const px = pt.x + tx * k * (w / 2 + 1.6) + nx * (r.w / 2 + 3.6), pz = pt.z + tz * k * (w / 2 + 1.6) + nz * (r.w / 2 + 3.6);
        if (clearance(px, pz, ri) > 1.5 && !hitsBuilding(px, pz, 1.2)) palms.push([r1(px), r1(pz)]);
      }
    }
  }
  if (r.main === 1) {
    let side = 1;
    for (let s = 14; s < total - 6; s += 38) {
      const pt = at(s);
      const o = r.w / 2 + 4.6;
      const x = pt.x + -pt.tz * o * side, z = pt.z + pt.tx * o * side;
      if (hitsBuilding(x, z, 1.5) || clearance(x, z, ri) < 1.5) continue;
      poles.push({ x: r1(x), z: r1(z), yaw: Math.round(Math.atan2(pt.tx, pt.tz) * 100) / 100, run: ri });
    }
  }
}
console.log('fill', fillBoxes.length, 'palms', palms.length, 'poles', poles.length);

// ---------- street trees and yard trees ----------
const trees = osmTrees.slice();
for (let gz = B.z0; gz < B.z1; gz += 13) for (let gx = B.x0; gx < B.x1; gx += 13) {
  const x = gx + R() * 13, z = gz + R() * 13;
  const f = fieldAt(x, z);
  if (f > 85) continue;
  const n = vnoise(x / 110, z / 110), n2 = vnoise(x / 26 + 40, z / 26);
  const p = 0.10 + 0.55 * Math.max(0, n - 0.35) + 0.12 * n2;
  if (R() > p) continue;
  const c = clearance(x, z);
  if (c < 3.2) continue;
  if (hitsBuilding(x, z, 2.6)) continue;
  trees.push([r1(x), r1(z)]);
}
console.log('trees', trees.length);

// ---------- street-name blades ----------
const blades = [];
{
  const seen = new Set();
  for (const [ri, r] of roads.entries()) {
    if (!r.name || r.main || r.rank < 2 || r.link) continue;
    for (const q of [r.p[0], r.p[r.p.length - 1]]) {
      for (const [mi, m] of roads.entries()) {
        if (!m.main || m.rank < 3) continue;
        // near the main road?
        let best = null;
        for (let i = 1; i < m.p.length; i++) {
          const a = m.p[i - 1], b = m.p[i];
          const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / l2));
          const d = Math.hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dz * t);
          if (!best || d < best.d) best = { d, x: a[0] + dx * t, z: a[1] + dz * t, tx: dx / Math.sqrt(l2), tz: dz / Math.sqrt(l2) };
        }
        if (!best || best.d > 12 || seen.has(r.name + m.name)) continue;
        seen.add(r.name + m.name);
        const side = ((q[0] - best.x) * -best.tz + (q[1] - best.z) * best.tx) >= 0 ? 1 : -1;
        const o = m.w / 2 + 3.4;
        blades.push({ x: r1(best.x - best.tz * o * side + best.tx * 6), z: r1(best.z + best.tx * o * side + best.tz * 6), name: r.name });
      }
    }
  }
}
console.log('blades', blades.length);

// ---------- tiles ----------
const tiles = new Map();
const T = (x, z) => {
  const k = tkey(x, z);
  if (!tiles.has(k)) tiles.set(k, { r: [], b: [], l: [], p: [], t: [], pa: [], pl: [], sg: [] });
  return tiles.get(k);
};
const flat = (pts) => pts.flatMap((q) => [r1(q[0]), r1(q[1])]);
for (const r of roads) {
  // split a run so each piece lives in the tile of its midpoint (keeps joins by sharing end points)
  let cur = [r.p[0]], ck = tkey((r.p[0][0] + r.p[1][0]) / 2, (r.p[0][1] + r.p[1][1]) / 2);
  const flush = () => { if (cur.length > 1) T(cur[0][0] * 0.5 + cur[1][0] * 0.5, cur[0][1] * 0.5 + cur[1][1] * 0.5).r.push([r.k, r.w, r.name, r.main, r.link ? 1 : 0, flat(cur)]); };
  for (let i = 1; i < r.p.length; i++) {
    const mk = tkey((r.p[i - 1][0] + r.p[i][0]) / 2, (r.p[i - 1][1] + r.p[i][1]) / 2);
    if (mk !== ck) { flush(); cur = [r.p[i - 1]]; ck = mk; }
    cur.push(r.p[i]);
  }
  flush();
}
for (const b of buildings) T(b.cx, b.cz).b.push([b.h, b.fill, b.n, flat(b.p)]);
for (const l of fillLots) T(l.cx, l.cz).l.push(flat(l.q));
for (const p of pois) T(p.x, p.z).p.push([p.type, p.name, p.x, p.z]);
// shuffle trees so any prefix is an even thinning
for (let i = trees.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [trees[i], trees[j]] = [trees[j], trees[i]]; }
for (const t of trees) T(t[0], t[1]).t.push(t[0], t[1]);
for (const p of palms) T(p[0], p[1]).pa.push(p[0], p[1]);
for (const p of poles) T(p.x, p.z).pl.push(p.x, p.z, p.yaw, p.run);
for (const s of blades) T(s.x, s.z).sg.push([s.x, s.z, s.name]);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let bytes = 0;
for (const [k, v] of tiles) {
  const s = JSON.stringify(v);
  bytes += s.length;
  fs.writeFileSync(path.join(OUT, 't_' + k + '.json'), s);
}
fs.writeFileSync(path.join(OUT, 'field.bin'), fieldU8);

// ---------- destinations: real intersections ----------
function findCross(nameA, nameB) {
  let best = null;
  for (const a of roads) {
    if (a.name !== nameA) continue;
    for (const b of roads) {
      if (b.name !== nameB) continue;
      for (const p of a.p) for (const q of b.p) {
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (!best || d < best.d) best = { d, x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, a, p };
      }
    }
  }
  return best;
}
function tangentAt(road, x, z, southward) {
  let bi = 1, bd = 1e9;
  for (let i = 1; i < road.p.length; i++) { const d = segd(x, z, road.p[i - 1], road.p[i]); if (d < bd) { bd = d; bi = i; } }
  let tx = road.p[bi][0] - road.p[bi - 1][0], tz = road.p[bi][1] - road.p[bi - 1][1];
  const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
  if ((tz > 0) !== southward) { tx = -tx; tz = -tz; }
  return Math.atan2(tx, tz);
}
const places = [];
const addPlace = (id, label, nameA, nameB, southward, shiftS) => {
  const c = findCross(nameA, nameB);
  if (!c) { console.log('no crossing', nameA, nameB); return; }
  // stand a little before the crossing, in the right-hand lane
  const yaw = tangentAt(c.a, c.x, c.z, southward);
  const bx = Math.sin(yaw), bz = Math.cos(yaw);
  const x = c.x - bx * (shiftS || 45) + bz * 3.6, z = c.z - bz * (shiftS || 45) - bx * 3.6;
  places.push({ id, label, x: r1(x), z: r1(z), yaw: Math.round(yaw * 1000) / 1000, d: r1(c.d) });
};
addPlace('soco', 'S CONGRESS · SOCO', 'South Congress Avenue', 'West Mary Street', false, 30);
addPlace('benwhite', 'S 1ST & BEN WHITE', 'South 1st Street', 'West Ben White Boulevard', true);
addPlace('wmcannon', 'S 1ST & WILLIAM CANNON', 'South 1st Street', 'West William Cannon Drive', true);
addPlace('cong-bw', 'S CONGRESS & BEN WHITE', 'South Congress Avenue', 'East Ben White Boulevard', true);
{
  // west end of William Cannon inside the box: the Hill Country edge
  let best = null;
  for (const a of roads) if (a.name === 'West William Cannon Drive') for (const p of a.p) if (!best || p[0] < best.p[0]) best = { p, a };
  if (best) {
    const yaw = tangentAt(best.a, best.p[0] + 200, best.p[1], false);
    const yawW = Math.atan2(-1, 0);
    places.push({ id: 'hills', label: 'HILL COUNTRY', x: r1(best.p[0] + 260), z: r1(best.p[1] + 3.6), yaw: Math.round(yawW * 1000) / 1000, d: 0, _y: yaw });
  }
}

// ---------- index ----------
const old = JSON.parse(fs.readFileSync(path.join(here, 'osm/skyline_spine.json'), 'utf8'));
const index = {
  origin: [LAT0, LON0], bounds: B, tile: TILE, nx: NX, nz: NZ,
  field: { cell: FC, nx: FNX, nz: FNZ },
  tiles: [...tiles.keys()],
  places, spine: old.spine, towers: old.towers, capitol: old.capitol,
  credit: 'Map data (c) OpenStreetMap contributors (ODbL)',
};
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
console.log('tiles', tiles.size, 'bytes', bytes, 'places', places.map((p) => p.id + ':' + p.d));
