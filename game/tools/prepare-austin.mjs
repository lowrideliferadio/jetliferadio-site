// Turns raw OpenStreetMap (Overpass) extracts into assets/austin.json for the Austin teaser.
// Data (c) OpenStreetMap contributors, ODbL. Re-fetch with the .overpass queries beside the raw files.
// Local frame: +X east, -Z north, metres, origin at S 1st St near Kelly's Irish Pub.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const strip = JSON.parse(fs.readFileSync(path.join(here, 'osm/strip.json'), 'utf8'));
const down = JSON.parse(fs.readFileSync(path.join(here, 'osm/downtown.json'), 'utf8'));

const LAT0 = 30.2412, LON0 = -97.7592;
const KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KZ = 110574;
const P = (la, lo) => [(lo - LON0) * KX, -(la - LAT0) * KZ];
const r1 = (v) => Math.round(v * 10) / 10;

const WIDTH = { secondary: 15, tertiary: 9.5, residential: 7.2, service: 4.6 };
const roads = [];
const walks = [];
for (const e of strip.elements) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.highway || !e.geometry) continue;
  const pts = e.geometry.map((g) => P(g.lat, g.lon).map(r1));
  if (WIDTH[t.highway]) {
    let w = WIDTH[t.highway];
    if (t.highway === 'secondary' && t.lanes) w = Math.max(11, Math.min(17, +t.lanes * 3.2 + 1.4));
    roads.push({ k: t.highway, name: t.name || '', w: r1(w), p: pts });
  }
}

function area(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length]; a += x1 * z2 - x2 * z1; }
  return a / 2;
}
const buildings = [];
for (const e of strip.elements) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.building || !e.geometry || e.geometry.length < 4) continue;
  let poly = e.geometry.map((g) => P(g.lat, g.lon));
  poly.pop(); // closed ring repeats the first point
  if (Math.abs(area(poly)) < 14) continue;
  if (area(poly) < 0) poly.reverse(); // counter-clockwise in x/z
  let h = parseFloat(t.height);
  if (!h) h = t['building:levels'] ? +t['building:levels'] * 3.4 + 1 : t.building === 'house' ? 5.5 : 4.5;
  h = Math.max(3, Math.min(h, 40));
  buildings.push({ h: r1(h), p: poly.map((q) => q.map(r1)), n: t.name || '' });
}

const pois = [];
for (const e of strip.elements) {
  const t = e.tags || {};
  if (e.type !== 'node') continue;
  const [x, z] = P(e.lat, e.lon).map(r1);
  if (t.natural === 'tree') pois.push({ type: 'tree', x, z });
  else if (t.name && (t.amenity || t.shop)) pois.push({ type: t.amenity || t.shop, name: t.name, x, z });
}

// Downtown towers: keep the tall ones, as true bearing + distance + height + rough footprint.
const towers = [];
for (const e of down.elements) {
  const t = e.tags || {};
  let h = parseFloat(String(t.height || '').replace(/[^0-9.]/g, ''));
  if (!h && t['building:levels']) h = +t['building:levels'] * 3.6;
  if (!h || h < 52 || !e.center) continue;
  const [x, z] = P(e.center.lat, e.center.lon);
  towers.push({ x: r1(x), z: r1(z), h: r1(h), n: t.name || '' });
}
towers.sort((a, b) => b.h - a.h);
// Texas State Capitol: dome ~92 m. (Landmark added by hand, not tagged with a height in this extract.)
const [cx, cz] = P(30.27472, -97.74035);
const capitol = { x: r1(cx), z: r1(cz), h: 92 };

// Spine: S 1st St chained into one centreline, trimmed to the stretch we let you drive.
const segs = strip.elements
  .filter((e) => e.type === 'way' && e.tags && e.tags.highway === 'secondary' && e.tags.name === 'South 1st Street' && e.geometry)
  .map((e) => e.geometry.map((g) => P(g.lat, g.lon)));
let chain = segs.shift();
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3;
let grew = true;
while (grew && segs.length) {
  grew = false;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const c0 = chain[0], c1 = chain[chain.length - 1];
    if (near(s[0], c1)) chain = chain.concat(s.slice(1));
    else if (near(s[s.length - 1], c1)) chain = chain.concat(s.slice(0, -1).reverse());
    else if (near(s[s.length - 1], c0)) chain = s.slice(0, -1).concat(chain);
    else if (near(s[0], c0)) chain = s.slice(1).reverse().concat(chain);
    else continue;
    segs.splice(i, 1); grew = true; break;
  }
}
if (chain[0][1] < chain[chain.length - 1][1]) chain.reverse(); // south end first (larger z)
const Z_SOUTH = 150, Z_NORTH = -700;
const spine = [];
for (let i = 0; i < chain.length - 1; i++) {
  const a = chain[i], b = chain[i + 1];
  const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]);
  if (hi < Z_NORTH || lo > Z_SOUTH) continue;
  const at = (z) => { const t = (z - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, z]; };
  const pa = a[1] > Z_SOUTH ? at(Z_SOUTH) : a;
  const pb = b[1] < Z_NORTH ? at(Z_NORTH) : b;
  if (!spine.length) spine.push(pa);
  spine.push(pb);
}
// Dense resample (every ~6 m) so the game can measure distance along it cheaply.
const dense = [spine[0]];
for (let i = 1; i < spine.length; i++) {
  const a = spine[i - 1], b = spine[i];
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
  for (let k = 1; k <= n; k++) dense.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
}
function distToSpine(x, z) {
  let m = 1e9;
  for (const q of dense) m = Math.min(m, Math.hypot(q[0] - x, q[1] - z));
  return m;
}
const roadsKeep = roads.filter((r) => r.p.some((q) => distToSpine(q[0], q[1]) < 240));
const bKeep = buildings.filter((b) => {
  const cx = b.p.reduce((s, q) => s + q[0], 0) / b.p.length, cz = b.p.reduce((s, q) => s + q[1], 0) / b.p.length;
  return distToSpine(cx, cz) < 150;
});
const poisKeep = pois.filter((p) => distToSpine(p.x, p.z) < 150);

const out = { origin: [LAT0, LON0], spine: dense.map((q) => q.map(r1)), roads: roadsKeep, buildings: bKeep, pois: poisKeep, towers: towers.slice(0, 90), capitol,
  credit: 'Map data (c) OpenStreetMap contributors (ODbL)' };
fs.mkdirSync(path.join(here, '../assets'), { recursive: true });
fs.writeFileSync(path.join(here, '../assets/austin.json'), JSON.stringify(out));
console.log('spine', dense.length, 'roads', roadsKeep.length, 'bldgs', bKeep.length, 'pois', poisKeep.length, 'towers', out.towers.length);
