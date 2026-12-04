/**
 * Build the player car from Ernie's 1962 Impala SS export (Cinema 4D glTF):
 *   IMPALA_BODY   C4D glTF of the '62 SS (body, doors, hood, trunk, interior, engine, frame)
 *   (wheels, paint and parts all come from this one file; nothing is mixed in)
 * Neither source is committed. Output: assets/impala.glb + assets/impala.meta.json.
 *
 * Steps: bake every node into the car's own frame (the source scene is posed in a
 * three-wheel tilt), drop scene helpers, map ~40 C4D materials onto a small palette,
 * weld + meshopt-simplify (error in metres), split doors / hood / trunk into their
 * own pivoted nodes, build one wheel mesh from the car's own gold wire wheel (axle on X, face out +X) shared by four
 * wheel nodes, scale to metres, park the tire contact patch on y = 0, meshopt-compress.
 *
 * Corner keys follow the existing hydraulics code: FL / RL sit at x < 0.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO, Document } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const BODY_SRC = process.env.IMPALA_BODY;
const OUT = process.env.IMPALA_OUT || path.join(root, 'assets', 'impala.glb');
const OUT_META = OUT.replace(/\.glb$/, '.meta.json');
const BODY_ERR = +(process.env.BODY_ERR || 0.0012);   // metres
const WHEEL_ERR = +(process.env.WHEEL_ERR || 0.0008); // metres
if (!BODY_SRC) throw new Error('set IMPALA_BODY to the 1962 Impala SS glb');

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

// ---------- palette ----------
const PALETTE = {
  Paint:     { color: [0.75, 0.005, 0.01], metal: 0.6, rough: 0.2 }, // the source's "P bright red"
  Chrome:    { color: [0.97, 0.97, 0.98], metal: 1, rough: 0.06 },
  Gold:      { color: [1.0, 0.80, 0.36], metal: 1, rough: 0.12 },
  Rubber:    { color: [0.035, 0.035, 0.035], metal: 0, rough: 0.82 },
  Whitewall: { color: [0.92, 0.91, 0.88], metal: 0, rough: 0.55 },
  DarkMetal: { color: [0.06, 0.06, 0.065], metal: 0.5, rough: 0.5 },
  Glass:     { color: [0.05, 0.07, 0.08], metal: 0, rough: 0.02, alpha: 0.35 },
  Interior:  { color: [0.93, 0.88, 0.78], metal: 0, rough: 0.55 },
  Carpet:    { color: [0.5, 0.47, 0.43], metal: 0, rough: 0.95 },
  RedLens:   { color: [0.6, 0.02, 0.02], metal: 0, rough: 0.15 },
  HeadLamp:  { color: [0.95, 0.95, 0.92], metal: 0, rough: 0.1, emissive: [0.25, 0.25, 0.23] },
  EngineMetal: { color: [0.45, 0.45, 0.46], metal: 1, rough: 0.35 },
  AccentYellow: { color: [0.72, 0.52, 0.04], metal: 0, rough: 0.5 },
  AccentBlue: { color: [0.27, 0.5, 0.7], metal: 0, rough: 0.5 },
  AccentOrange: { color: [0.65, 0.27, 0.0], metal: 0.6, rough: 0.2 },
  AccentGreen: { color: [0.67, 1.0, 0.34], metal: 1, rough: 0.05 },
};
function paletteFor(name, nodeName) {
  const n = name || '';
  if (/whitewall/i.test(nodeName)) return 'Whitewall';
  if (n === 'P bright red') return 'Paint';
  if (/Silver - Flakes|CROME|METAL\.CHROME|METAL\.2|WHITE\.1$|^P white|^chrome/.test(n)) return 'Chrome';
  if (n === 'P Gold') return 'Gold';
  if (/Tire Rubber|GOMME/.test(n)) return 'Rubber';
  if (/BLACK\.1$|B\.DARK|DARCKGREY|METALMETAL|Black Solid/.test(n)) return 'DarkMetal';
  if (/^Glass|B\.GLASS/.test(n)) return 'Glass';
  if (n === 'P cream') return 'Interior';
  if (n === 'B.CARPET') return 'Carpet';
  if (/RED\.2|RED\.1_1/.test(n)) return 'RedLens';
  if (n === 'B.WHITE.LIGHT') return 'HeadLamp';
  if (n === 'B.METAL' || n === 'B.GREY.2') return 'EngineMetal';
  if (n === 'B.YELLOW') return 'AccentYellow';
  if (n === 'B.BLUE.2_1') return 'AccentBlue';
  if (n === 'B.BLACK.1_2') return 'AccentOrange';
  if (n === 'P barracuda 2') return 'AccentGreen';
  if (n === 'F white') return 'Whitewall';
  console.warn('unmapped material', n, 'on', nodeName, '-> DarkMetal');
  return 'DarkMetal';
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
const bodyDoc = await io.read(BODY_SRC);
const carRoot = bodyDoc.getRoot().listNodes().find((n) => /^1962 CHEVROLET IMPALA/.test(n.getName()));
const carInv = worldOf(carRoot).invert();
const PART_OF = { 'LF DOOR': 'door_LF', 'RT DOOR': 'door_RF', 'HOOD': 'hood', 'TRUNK': 'trunk' };
const parts = { body: [], door_LF: [], door_RF: [], hood: [], trunk: [] };
const aWheels = [];
const dropped = new Map();
let srcTris = 0;
for (const node of bodyDoc.getRoot().listNodes()) {
  if (!node.getMesh()) continue;
  const M = new THREE.Matrix4().multiplyMatrices(carInv, worldOf(node));
  const soups = bakeNode(node, M, /^Whitewall/.test(node.getName())); // whitewalls ship without normals
  const t = soups.reduce((a, s) => a + tris(s), 0); srcTris += t;
  const name = node.getName();
  if (/^(Tire_|Rim_|Cap_|Whitewall)/.test(name)) { aWheels.push({ name, soups }); continue; }
  // Find the top-level group under the car root.
  let top = node, inCar = false;
  for (let p = node; p; p = p.getParentNode()) { if (p.getParentNode() === carRoot) top = p; if (p === carRoot) inCar = true; }
  if (!inCar) { dropped.set(name, (dropped.get(name) || 0) + t); continue; } // loose rear-axle helpers posed with the tilt
  const part = PART_OF[top.getName()] || 'body';
  parts[part].push(...soups);
}
console.log('body source tris', srcTris, 'dropped helpers', Object.fromEntries(dropped));

// Wheel mounts from the body file's own tires (they sit in the right wheel wells).
const aTires = aWheels.filter((w) => /^Tire_/.test(w.name)).map((w) => {
  const s = concat(w.soups); const b = bounds([s]);
  const c = b.getCenter(new THREE.Vector3());
  const sz = b.getSize(new THREE.Vector3());
  return { c, diameter: Math.max(sz.y, sz.z) };
});
if (aTires.length !== 4) throw new Error('expected 4 tires, got ' + aTires.length);
const axleY = aTires.reduce((a, t) => a + t.c.y, 0) / 4;
const tireDia = aTires.reduce((a, t) => a + t.diameter, 0) / 4;
const front = aTires.filter((t) => t.c.z > 0), rear = aTires.filter((t) => t.c.z < 0);
const fz = (front[0].c.z + front[1].c.z) / 2, rz = (rear[0].c.z + rear[1].c.z) / 2;
const ftrack = (Math.abs(front[0].c.x) + Math.abs(front[1].c.x)) / 2;
const rtrack = ftrack * 0.985; // rear axle is posed tilted in the source; '62 rear track is ~1 in narrower
const midX = 0; // the body is modelled symmetric about x = 0; the tires are posed
const midZ = (fz + rz) / 2;
console.log('source units: axleY', axleY, 'tireDia', tireDia, 'wheelbase', fz - rz, 'tracks', ftrack * 2, rtrack * 2);

const S = 0.01; // C4D centimetres -> metres
const R = (tireDia / 2) * S;
const shift = new THREE.Vector3(-midX, -(axleY - tireDia / 2), -midZ);
for (const k of Object.keys(parts)) for (const s of parts[k]) transform(s, (p) => { p.add(shift).multiplyScalar(S); });

// ---------- wheels (the body file's own gold wire wheels + whitewalls) ----------
// The four source wheels are the same wheel posed four ways. Take the front one on
// the +X side, square it up (axle on X, knock-off facing +X) and share it.
const tireNames = aWheels.filter((w) => /^Tire_/.test(w.name));
const tireCenters = tireNames.map((w) => ({ w, c: bounds([concat(w.soups)]).getCenter(new THREE.Vector3()) }));
const hero = tireCenters.filter((t) => t.c.z > 0).sort((p, q) => q.c.x - p.c.x)[0];
const tc = hero.c.clone();
const groupA = aWheels.filter((w) => {
  const c = bounds([concat(w.soups)]).getCenter(new THREE.Vector3());
  return tireCenters.every((t) => t === hero || c.distanceTo(tc) <= c.distanceTo(t.c));
});
console.log('wheel parts', groupA.map((w) => w.name.replace(/[^\x20-\x7e]/g, '?')));
if (groupA.length !== 4) throw new Error('expected tire, rim, cap, whitewall');
let wheelSoups = groupA.flatMap((w) => w.soups);
const axis = tireAxis(concat(hero.w.soups), tc);
const capW = groupA.find((w) => /^Cap_/.test(w.name));
if (centroid(concat(capW.soups)).sub(tc).dot(axis) < 0) axis.negate();
const rot = new THREE.Quaternion().setFromUnitVectors(axis, new THREE.Vector3(1, 0, 0));
for (const s of wheelSoups) transform(s, (p, n) => { p.sub(tc).applyQuaternion(rot).multiplyScalar(S); n.applyQuaternion(rot); });

// ---------- merge per material, weld, simplify ----------
function build(list, err) {
  const byMat = {};
  for (const s of list) (byMat[s.mat] ||= []).push(s);
  const out = {};
  for (const [m, l] of Object.entries(byMat)) out[m] = m === 'Whitewall' ? weld(concat(l)) : simplify(weld(concat(l)), typeof err === 'number' ? err : (err[m] ?? err.default)); // the whitewall ring is already light
  return out;
}
const built = {};
for (const k of Object.keys(parts)) built[k] = build(parts[k], BODY_ERR);
// Keep the wire spokes and knock-off crisp; the tread can go coarser.
const wheelBuilt = build(wheelSoups, { Gold: WHEEL_ERR, Rubber: WHEEL_ERR * 3, default: WHEEL_ERR });
console.log('wheel tris by material', Object.fromEntries(Object.entries(wheelBuilt).map(([m, s]) => [m, tris(s)])));

// Planar flake UVs on the paint (no textures in the source).
function addUV(s) {
  const uv = new Float32Array((s.pos.length / 3) * 2);
  for (let i = 0; i < s.pos.length / 3; i++) {
    const ax = Math.abs(s.nrm[i * 3]), ay = Math.abs(s.nrm[i * 3 + 1]), az = Math.abs(s.nrm[i * 3 + 2]);
    const x = s.pos[i * 3], y = s.pos[i * 3 + 1], z = s.pos[i * 3 + 2];
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u * 0.25; uv[i * 2 + 1] = v * 0.25;
  }
  s.uv = uv;
}

// ---------- pivots ----------
function pivotFor(part, soups) {
  const b = bounds(Object.values(soups));
  if (part === 'door_LF') return new THREE.Vector3(b.max.x, (b.min.y + b.max.y) / 2, b.max.z);
  if (part === 'door_RF') return new THREE.Vector3(b.min.x, (b.min.y + b.max.y) / 2, b.max.z);
  if (part === 'hood') return new THREE.Vector3(0, b.max.y, b.min.z);
  if (part === 'trunk') return new THREE.Vector3(0, b.max.y, b.max.z);
  return new THREE.Vector3();
}

// ---------- write ----------
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('Impala62');
const mats = {};
const matFor = (k) => {
  if (mats[k]) return mats[k];
  const p = PALETTE[k];
  const m = doc.createMaterial(k).setBaseColorFactor([...p.color, p.alpha ?? 1]).setMetallicFactor(p.metal).setRoughnessFactor(p.rough).setDoubleSided(true);
  if (p.alpha != null) m.setAlphaMode('BLEND');
  if (p.emissive) m.setEmissiveFactor(p.emissive);
  return (mats[k] = m);
};
function makeMesh(name, soups) {
  const mesh = doc.createMesh(name);
  for (const [m, s] of Object.entries(soups)) {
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
  return mesh;
}
const bodyNode = doc.createNode('Body');
scene.addChild(bodyNode);
const counts = {};
for (const [part, soups] of Object.entries(built)) {
  const pv = pivotFor(part, soups);
  for (const s of Object.values(soups)) for (let i = 0; i < s.pos.length; i += 3) { s.pos[i] -= pv.x; s.pos[i + 1] -= pv.y; s.pos[i + 2] -= pv.z; }
  const n = doc.createNode(part === 'body' ? 'body_shell' : part).setMesh(makeMesh(part, soups)).setTranslation([pv.x, pv.y, pv.z]);
  bodyNode.addChild(n);
  counts[part] = Object.values(soups).reduce((a, s) => a + tris(s), 0);
}
const wheelMesh = makeMesh('wheel_gold_wire', wheelBuilt);
counts.wheel_each = Object.values(wheelBuilt).reduce((a, s) => a + tris(s), 0);
const mounts = {
  FL: [-ftrack * S, R, (fz - midZ) * S], FR: [ftrack * S, R, (fz - midZ) * S],
  RL: [-rtrack * S, R, (rz - midZ) * S], RR: [rtrack * S, R, (rz - midZ) * S],
};
for (const [k, p] of Object.entries(mounts)) {
  const w = doc.createNode('wheel_' + k).setTranslation(p);
  const inner = doc.createNode('wheel_' + k + '_mesh').setMesh(wheelMesh);
  if (p[0] < 0) inner.setRotation([0, 1, 0, 0]); // face out on the -X side
  w.addChild(inner);
  scene.addChild(w);
}

// Lamp anchors (for the game's spot lights), in metres, body frame.
function sideCentroid(soups, test) {
  const c = new THREE.Vector3(); let n = 0;
  for (const s of soups) for (let i = 0; i < s.pos.length; i += 3) if (s.pos[i] > 0 && test(s.pos[i + 2])) { c.x += s.pos[i]; c.y += s.pos[i + 1]; c.z += s.pos[i + 2]; n++; }
  return n ? c.multiplyScalar(1 / n) : null;
}
const bodyBox = new THREE.Box3();
for (const [part, soups] of Object.entries(built)) {
  const node = bodyNode.listChildren().find((n) => n.getName() === (part === 'body' ? 'body_shell' : part));
  const t = node.getTranslation();
  for (const s of Object.values(soups)) for (let i = 0; i < s.pos.length; i += 3) bodyBox.expandByPoint(new THREE.Vector3(s.pos[i] + t[0], s.pos[i + 1] + t[1], s.pos[i + 2] + t[2]));
}
const head = sideCentroid([built.body.HeadLamp].filter(Boolean), (z) => z > 0);
const r = (n) => Math.round(n * 1000) / 1000;
const meta = {
  model: "1962 Chevrolet Impala SS (Ernie's file), gold wire wheels, whitewalls",
  targetLength: r(bodyBox.max.z - bodyBox.min.z),
  wheelRadius: r(R),
  realWheels: true,
  wheels: Object.fromEntries(Object.entries(mounts).map(([k, p]) => [k, { radius: r(R), spinAxis: 0, position: p.map(r) }])),
  bounds: { min: bodyBox.min.toArray().map(r), max: bodyBox.max.toArray().map(r) },
  lamps: { head: head ? [r(head.x), r(head.y), r(head.z)] : null },
  triangles: counts,
};
console.log(JSON.stringify(meta, null, 2));

await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(OUT, doc);
fs.writeFileSync(OUT_META, JSON.stringify(meta, null, 2) + '\n');
const total = counts.body + counts.door_LF + counts.door_RF + counts.hood + counts.trunk + counts.wheel_each * 4;
console.log(`wrote ${OUT} ${(fs.statSync(OUT).size / 1e6).toFixed(2)} MB, ${total} triangles rendered`);
