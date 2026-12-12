/**
 * Build the second playable car from Ernie's 1980s Cadillac FBX:
 *   CADDY_SRC  the FBX converted to a y-up GLB (tools/cadillac-fbx-to-glb.py, Blender headless)
 * Neither the FBX nor the converted GLB is committed. Output: assets/cadillac.glb + assets/cadillac.meta.json.
 *
 * The Cadillac keeps its own body, glass, interior, lamps and chrome exactly as modelled. Dropped: its four stock wheels
 * and tires (the game's shared lowrider gold wire wheel + whitewall from assets/impala.glb goes on instead),
 * and the curve helpers / camera / lamp. The file has no separate frame: its flat floor pan is body, so it stays; the game
 * hangs the Sketchfab hydraulic chassis under it (see CREDITS.md). Paint is renamed "Paint" so the engine's candy
 * clearcoat (default: light blue) replaces it. The scene is converted from the file's half-metre units to metres.
 * Steps: bake nodes, drop stock wheels, map materials onto a small palette, weld + meshopt-simplify, drop the car so its
 * stock axle height sits on the new wheel radius, reuse the Impala file's wheel mesh, meshopt-compress.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SRC = process.env.CADDY_SRC;
const IMPALA = process.env.IMPALA_GLB || path.join(root, 'assets', 'impala.glb');
const OUT = process.env.CADDY_OUT || path.join(root, 'assets', 'cadillac.glb');
const OUT_META = OUT.replace(/\.glb$/, '.meta.json');
const SCALE = +(process.env.CADDY_SCALE || 0.5);       // the file is in half-metres: 11.5 units = a 5.75 m car
const ERR = +(process.env.BODY_ERR || 0.0022);         // metres
const ERR_INT = +(process.env.INT_ERR || 0.009);       // cabin: seen through glass only
if (!SRC) throw new Error('set CADDY_SRC to the converted Cadillac glb');

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

// ---------- palette (colours are the source file's own where it has them) ----------
const PALETTE = {
  Paint:     { color: [0.32, 0.62, 0.96], metal: 0.6, rough: 0.2 }, // replaced by the candy light blue in the engine
  Chrome:    { color: [0.97, 0.97, 0.98], metal: 1, rough: 0.06 },
  Glass:     { color: [0.05, 0.07, 0.08], metal: 0, rough: 0.02, alpha: 0.35 },
  RedLens:   { color: [0.6, 0.02, 0.02], metal: 0, rough: 0.15 },
  HeadLamp:  { color: [0.95, 0.95, 0.92], metal: 0, rough: 0.1, emissive: [0.25, 0.25, 0.23] },
  LampLens:  { color: [0.64, 0.55, 0.38], metal: 0, rough: 0.2 },
  Amber:     { color: [0.75, 0.3, 0.0], metal: 0, rough: 0.2 },
  Interior:  { color: [0.08, 0.0, 0.0], metal: 0, rough: 0.6 },
  Wood:      { color: [0.2, 0.09, 0.04], metal: 0, rough: 0.45 },
  Trim:      { color: [0.05, 0.05, 0.055], metal: 0.3, rough: 0.5 },
  Black:     { color: [0.015, 0.015, 0.015], metal: 0, rough: 0.7 },
  Plate:     { color: [0.64, 0.64, 0.64], metal: 0, rough: 0.5 },
  PlateInk:  { color: [0.03, 0.0, 0.64], metal: 0, rough: 0.5 },
  Gauge:     { color: [0.64, 0.64, 0.64], metal: 0, rough: 0.5 },
  GaugeHand: { color: [0.64, 0.08, 0.0], metal: 0, rough: 0.5 },
  GaugeBlue: { color: [0.0, 0.37, 0.8], metal: 0, rough: 0.5 },
  Crest:     { color: [0.64, 0.44, 0.0], metal: 0.5, rough: 0.3 },
  CrestRed:  { color: [0.8, 0.0, 0.0], metal: 0, rough: 0.4 },
  CrestBlue: { color: [0.03, 0.0, 0.64], metal: 0, rough: 0.4 },
  CrestWhite:{ color: [0.64, 0.64, 0.64], metal: 0, rough: 0.4 },
};
const MAP = {
  Paint: 'Paint', Chrome: 'Chrome', 'Chrome.001': 'Chrome', Window: 'Glass', Brake: 'RedLens',
  Headlight: 'HeadLamp', Headlight_light: 'HeadLamp', Light: 'LampLens', Backlight_light: 'LampLens',
  Blink: 'Amber', OrangeCover: 'Amber', Interior: 'Interior', Wood: 'Wood', Pedal: 'Trim',
  Front: 'Trim', TireBand: 'Trim', 'Material.001': 'Black', Black: 'Black', Plate: 'PlateInk', 'Plate.001': 'Plate',
  SpeedometerTicks: 'Gauge', SpeedometerKMH: 'GaugeBlue', SpeedometerHand: 'GaugeHand',
  EmblemYellow: 'Crest', EmblemRed: 'CrestRed', EmblemBlue: 'CrestBlue', EmblemWhite: 'CrestWhite', EmblemBlack: 'Black',
  Tire: 'Black',
};
const INTERIOR = new Set(['Interior', 'Wood', 'Trim', 'Black', 'Gauge', 'GaugeBlue', 'GaugeHand', 'Crest', 'CrestRed', 'CrestBlue', 'CrestWhite']);
function paletteFor(name, nodeName) {
  const k = MAP[name];
  if (!k) { console.warn('unmapped material', name, 'on', nodeName, '-> Trim'); return 'Trim'; }
  return k;
}

// ---------- geometry helpers ----------
function bakeNode(node, M, makeNormals = false) {
  const mesh = node.getMesh();
  const out = [];
  if (!mesh) return out;
  const nm = new THREE.Matrix3().getNormalMatrix(M);
  const flip = M.determinant() < 0;
  const v = new THREE.Vector3();
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial();
    const P = prim.getAttribute('POSITION');
    const N = prim.getAttribute('NORMAL');
    if (!mat || !P || (!N && !makeNormals)) continue; // C4D null boxes: no material, no normals
    const count = P.getCount();
    const pos = new Float32Array(count * 3);
    const nrm = new Float32Array(count * 3);
    const pa = P.getArray();
    let na = N && N.getArray();
    if (!na) { // the wheel file ships without normals
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(pa), 3));
      if (prim.getIndices()) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(prim.getIndices().getArray()), 1));
      g.computeVertexNormals();
      na = g.getAttribute('normal').array;
    }
    for (let i = 0; i < count; i++) {
      v.set(pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2]).applyMatrix4(M);
      pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
      v.set(na[i * 3], na[i * 3 + 1], na[i * 3 + 2]).applyMatrix3(nm).normalize();
      nrm[i * 3] = v.x; nrm[i * 3 + 1] = v.y; nrm[i * 3 + 2] = v.z;
    }
    let idx = prim.getIndices() ? Uint32Array.from(prim.getIndices().getArray()) : Uint32Array.from({ length: count }, (_, i) => i);
    if (flip) for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; }
    out.push({ mat: paletteFor(mat.getName(), node.getName()), src: mat.getName(), pos, nrm, idx });
  }
  return out;
}
function concat(soups) {
  let nv = 0, ni = 0;
  for (const s of soups) { nv += s.pos.length / 3; ni += s.idx.length; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const s of soups) {
    pos.set(s.pos, ov * 3); nrm.set(s.nrm, ov * 3);
    for (let i = 0; i < s.idx.length; i++) idx[oi + i] = s.idx[i] + ov;
    ov += s.pos.length / 3; oi += s.idx.length;
  }
  return { pos, nrm, idx };
}
function transform(s, fn) { // fn(Vector3 pos, Vector3 nrm) mutates in place
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < s.pos.length; i += 3) {
    p.fromArray(s.pos, i); n.fromArray(s.nrm, i);
    fn(p, n); p.toArray(s.pos, i); n.toArray(s.nrm, i);
  }
}
function weld(s) {
  const map = new Map();
  const remap = new Uint32Array(s.pos.length / 3);
  const pos = [], nrm = [];
  for (let i = 0; i < remap.length; i++) {
    const k = `${Math.round(s.pos[i * 3] * 1e5)},${Math.round(s.pos[i * 3 + 1] * 1e5)},${Math.round(s.pos[i * 3 + 2] * 1e5)},` +
      `${Math.round(s.nrm[i * 3] * 50)},${Math.round(s.nrm[i * 3 + 1] * 50)},${Math.round(s.nrm[i * 3 + 2] * 50)}`;
    let j = map.get(k);
    if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]); nrm.push(s.nrm[i * 3], s.nrm[i * 3 + 1], s.nrm[i * 3 + 2]); }
    remap[i] = j;
  }
  const idx = new Uint32Array(s.idx.length);
  let o = 0;
  for (let t = 0; t < s.idx.length; t += 3) {
    const a = remap[s.idx[t]], b = remap[s.idx[t + 1]], c = remap[s.idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    idx[o++] = a; idx[o++] = b; idx[o++] = c;
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: idx.slice(0, o) };
}
function simplify(s, err) {
  if (s.idx.length < 300) return s;
  const [idx] = MeshoptSimplifier.simplify(s.idx, s.pos, 3, 0, err, ['ErrorAbsolute']);
  // compact
  const remap = new Int32Array(s.pos.length / 3).fill(-1);
  const pos = [], nrm = [];
  const out = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) {
    let j = remap[idx[i]];
    if (j < 0) { j = remap[idx[i]] = pos.length / 3; const k = idx[i] * 3; pos.push(s.pos[k], s.pos[k + 1], s.pos[k + 2]); nrm.push(s.nrm[k], s.nrm[k + 1], s.nrm[k + 2]); }
    out[i] = j;
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: out };
}
function bounds(list) {
  const b = new THREE.Box3();
  for (const s of list) for (let i = 0; i < s.pos.length; i += 3) b.expandByPoint(new THREE.Vector3().fromArray(s.pos, i));
  return b;
}
/** Thin axis of a tire (smallest-variance direction) via power iteration on the inverse-ish covariance. */
function tireAxis(s, center) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const n = s.pos.length / 3;
  for (let i = 0; i < n; i++) {
    const d = [s.pos[i * 3] - center.x, s.pos[i * 3 + 1] - center.y, s.pos[i * 3 + 2] - center.z];
    for (let a = 0; a < 3; a++) for (b = 0; b < 3; b++) C[a][b] += d[a] * d[b] / n;
  }
  var b;
  // Largest eigenvector of (tr*I - C) is the smallest of C.
  const tr = C[0][0] + C[1][1] + C[2][2];
  const A = C.map((r, i) => r.map((x, j) => (i === j ? tr : 0) - x));
  let v = new THREE.Vector3(1, 0.3, 0.2).normalize();
  for (let it = 0; it < 200; it++) {
    const w = new THREE.Vector3(
      A[0][0] * v.x + A[0][1] * v.y + A[0][2] * v.z,
      A[1][0] * v.x + A[1][1] * v.y + A[1][2] * v.z,
      A[2][0] * v.x + A[2][1] * v.y + A[2][2] * v.z);
    v = w.normalize();
  }
  return v;
}
function centroid(s) {
  const c = new THREE.Vector3(); const n = s.pos.length / 3;
  for (let i = 0; i < s.pos.length; i += 3) { c.x += s.pos[i]; c.y += s.pos[i + 1]; c.z += s.pos[i + 2]; }
  return c.multiplyScalar(1 / n);
}
const worldOf = (node) => new THREE.Matrix4().fromArray(node.getWorldMatrix());
const tris = (s) => s.idx.length / 3;


// ---------- body ----------
const srcDoc = await io.read(SRC);
const DROP = /^(TireSegment|Wheel|BezierCircle|BezierCurve|Camera|Lamp)/; // stock wheels + tires, curve helpers
const mounts0 = {};
const parts = [];
let srcTris = 0;
const I = new THREE.Matrix4();
for (const node of srcDoc.getRoot().listNodes()) {
  if (!node.getMesh()) continue;
  const name = node.getName();
  const M = worldOf(node);
  if (/^Wheel/.test(name)) { // wheel centres from the stock chrome wheels
    const soups = bakeNode(node, M);
    const b = bounds(soups); mounts0[name] = b.getCenter(new THREE.Vector3());
    continue;
  }
  if (DROP.test(name)) continue;
  const soups = bakeNode(node, M);
  srcTris += soups.reduce((a, s) => a + tris(s), 0);
  parts.push(...soups);
}
const wc = Object.values(mounts0);
if (wc.length !== 4) throw new Error('expected 4 stock wheels, got ' + wc.length);
const front = wc.filter((c) => c.z > 1), rear = wc.filter((c) => c.z <= 1);
const cx = wc.reduce((a, c) => a + c.x, 0) / 4, cyW = wc.reduce((a, c) => a + c.y, 0) / 4;
const fzU = (front[0].z + front[1].z) / 2, rzU = (rear[0].z + rear[1].z) / 2, midZ = (fzU + rzU) / 2;
const halfFront = (Math.abs(front[0].x - front[1].x) / 2) * SCALE, halfRear = (Math.abs(rear[0].x - rear[1].x) / 2) * SCALE;
console.log('source: wheel centre y', cyW.toFixed(3), 'wheelbase', ((fzU - rzU) * SCALE).toFixed(3), 'm; half tracks', halfFront.toFixed(3), halfRear.toFixed(3), 'body tris', srcTris);

// the shared wheel (and whitewall) of the Impala file
const doc = await io.read(IMPALA);
const scene = doc.getRoot().listScenes()[0];
const impalaBody = scene.listChildren().find((n) => n.getName() === 'Body');
const WR = (() => { // wheel radius from the Impala meta
  const m = JSON.parse(fs.readFileSync(IMPALA.replace(/\.glb$/, '.meta.json'), 'utf8'));
  return m.wheelRadius;
})();
// move the whole car: centre line to x=0, wheelbase centre to z=0, stock axle height onto the lowrider wheel radius
const shift = new THREE.Vector3(-cx, -cyW, -midZ);
for (const s of parts) transform(s, (p) => { p.add(shift).multiplyScalar(SCALE); p.y += WR; });
const stockR = (() => { let lo = 1e9; for (const s of parts) for (let i = 1; i < s.pos.length; i += 3) lo = Math.min(lo, s.pos[i]); return lo; })();
console.log('lowest body point', stockR.toFixed(3), 'm above the road at rest');

function build(list) {
  const byMat = {};
  for (const s of list) (byMat[s.mat] ||= []).push(s);
  const out = {};
  for (const [m, l] of Object.entries(byMat)) out[m] = simplify(weld(concat(l)), INTERIOR.has(m) ? ERR_INT : (m === 'Paint' ? ERR * 0.8 : ERR));
  return out;
}
const built = build(parts);
const bodyTris = Object.values(built).reduce((a, s) => a + tris(s), 0);
console.log('body tris by material', Object.fromEntries(Object.entries(built).map(([m, s]) => [m, tris(s)])), 'total', bodyTris);

function addUV(s) { // planar flake UVs on the paint
  const uv = new Float32Array((s.pos.length / 3) * 2);
  for (let i = 0; i < s.pos.length / 3; i++) {
    const ax = Math.abs(s.nrm[i * 3]), ay = Math.abs(s.nrm[i * 3 + 1]), az = Math.abs(s.nrm[i * 3 + 2]);
    const x = s.pos[i * 3], y = s.pos[i * 3 + 1], z = s.pos[i * 3 + 2];
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u * 0.25; uv[i * 2 + 1] = v * 0.25;
  }
  s.uv = uv;
}

// ---------- write: Impala doc with its body swapped for the Cadillac ----------
const buf = doc.getRoot().listBuffers()[0];
const kill = []; impalaBody.traverse((n) => kill.push(n)); kill.forEach((n) => n.dispose());
doc.getRoot().listMaterials().filter((m) => !['Gold', 'Rubber', 'Whitewall'].includes(m.getName())).forEach((m) => m.dispose());
scene.setName('Cadillac');
const mats = {};
const matFor = (k) => {
  if (mats[k]) return mats[k];
  const p = PALETTE[k];
  const m = doc.createMaterial(k).setBaseColorFactor([...p.color, p.alpha ?? 1]).setMetallicFactor(p.metal).setRoughnessFactor(p.rough).setDoubleSided(true);
  if (p.alpha != null) m.setAlphaMode('BLEND');
  if (p.emissive) m.setEmissiveFactor(p.emissive);
  return (mats[k] = m);
};
const mesh = doc.createMesh('cadillac');
for (const [m, s] of Object.entries(built)) {
  if (!s.idx.length) continue;
  if (m === 'Paint') addUV(s);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(s.pos).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(s.nrm).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(s.idx).setBuffer(buf))
    .setMaterial(matFor(m));
  if (s.uv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(s.uv).setBuffer(buf));
  mesh.addPrimitive(prim);
}
const bodyNode = doc.createNode('Body');
bodyNode.addChild(doc.createNode('body_shell').setMesh(mesh));
scene.addChild(bodyNode);

const fzM = (fzU - midZ) * SCALE, rzM = (rzU - midZ) * SCALE;
const mounts = { FL: [-halfFront, WR, fzM], FR: [halfFront, WR, fzM], RL: [-halfRear, WR, rzM], RR: [halfRear, WR, rzM] };
for (const [k, p] of Object.entries(mounts)) scene.listChildren().find((n) => n.getName() === 'wheel_' + k).setTranslation(p);

const bb = bounds(Object.values(built));
const r = (n) => Math.round(n * 1000) / 1000;
// head lamp anchor: the front lamp lens (x>0), then the camera spots for the cabin
const lamp = built.HeadLamp || built.LampLens;
const head = (() => { const c = new THREE.Vector3(); let n = 0; for (const s of [built.HeadLamp, built.LampLens].filter(Boolean)) for (let i = 0; i < s.pos.length; i += 3) if (s.pos[i] > 0 && s.pos[i + 2] > bb.max.z - 0.3 && s.pos[i + 1] > 0.4) { c.x += s.pos[i]; c.y += s.pos[i + 1]; c.z += s.pos[i + 2]; n++; } return n ? c.multiplyScalar(1 / n) : null; })();
// the driver sits on the car's left (+x here: the file is a left-hand-drive car, and the corner keys follow x like the Impala's)
const sw = (() => { const s = built.Interior; return null; })();
const T = (p) => p.map(r);
const WB = fzM - rzM;
const IMP_WB = 3.072;
const k = WB / IMP_WB;
const meta = {
  model: "1980s Cadillac (Ernie's FBX), lowrider gold wire wheels, whitewalls, candy light blue",
  targetLength: r(bb.max.z - bb.min.z),
  wheelRadius: WR,
  realWheels: true,
  wheels: Object.fromEntries(Object.entries(mounts).map(([kk, p]) => [kk, { radius: WR, spinAxis: 0, position: T(p) }])),
  bounds: { min: bb.min.toArray().map(r), max: bb.max.toArray().map(r) },
  lamps: { head: head ? T(head.toArray()) : null },
  defaultPaint: 'lightblue',
  goldBumpers: false,
  trunkLid: false,
  frontArms: true,
  chassisFit: { scaleX: r(((halfRear + halfFront) / 2) / 0.786), scaleZ: r(k), axleDz: r(rzM - -1.536) },
  frontAnchor: { z: r(fzM - 0.076) },
  cam: {
    inside: [0.36, 1.17, r(0.05)], insideLook: [0.2, 1.0, 8],
    hood: [0, 1.2, r(fzM - 0.6)], bumper: [0, 0.5, r(bb.max.z - 0.08)],
  },
  trunk: { floor: 0.5, z: r(bb.min.z + 0.6), hinge: [0, 0.86, r(bb.min.z + 1.24)] },
  triangles: { body: bodyTris },
};
console.log(JSON.stringify(meta, null, 2));
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(OUT, doc);
fs.writeFileSync(OUT_META, JSON.stringify(meta, null, 2) + '\n');
console.log('wrote', OUT, (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB');
