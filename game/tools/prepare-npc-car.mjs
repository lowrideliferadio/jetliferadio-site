/**
 * NPC car LOD for the street life (traffic, cruise line, parked fill-ins).
 * Source: assets/impala.glb (Ernie's own '62 Impala, already in the game). The body, doors, hood and trunk are
 * baked into one shell, the hidden cabin / carpet / engine bay are dropped, the rest is grouped into a few
 * materials, welded and meshopt-simplified hard, so dozens of these can be drawn as GPU instances on a phone.
 * Output: assets/npc/impala_lod.glb (CAR=cadillac: assets/npc/cadillac_lod.glb) (meshes: body_<Material>, wheel_<Material>; wheel centred on its axle).
 * Run: node tools/prepare-npc-car.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO, Document } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { meshopt, prune, dequantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const CAR = process.env.CAR || 'impala'; // impala (body + the shared wheel) or cadillac (body only)
const SRC = path.join(root, 'assets', CAR + '.glb');
const OUT = path.join(root, 'assets', 'npc', CAR + '_lod.glb');
const BODY_ERR = +(process.env.BODY_ERR || 0.015);
const WHEEL_ERR = +(process.env.WHEEL_ERR || 0.03);

await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const src = await io.read(SRC);
await src.transform(dequantize());

const CLASS = {
  Paint: 'Paint', Chrome: 'Chrome', EngineMetal: null, AccentOrange: 'Lamp', AccentYellow: 'Lamp', AccentGreen: null, AccentBlue: null,
  Glass: 'Glass', DarkMetal: 'Dark', Rubber: 'Dark', Interior: 'Interior', Carpet: null, RedLens: 'Tail', HeadLamp: 'Lamp',
  Gold: 'Gold', Whitewall: 'Whitewall',
  // Cadillac palette
  Trim: 'Chrome', LampLens: 'Lamp', Amber: 'Lamp', Black: 'Dark', Plate: 'Dark', PlateInk: null, Wood: 'Interior', Gauge: null, GaugeBlue: null, GaugeHand: null,
  Crest: null, CrestRed: null, CrestWhite: null, CrestBlue: null,
};
const PAL = {
  Paint: [0.8, 0.8, 0.8, 0.5, 0.25], Chrome: [0.95, 0.95, 0.97, 1, 0.12], Glass: [0.05, 0.07, 0.09, 0.2, 0.05],
  Dark: [0.05, 0.05, 0.055, 0.3, 0.6], Interior: [0.85, 0.8, 0.7, 0, 0.6], Tail: [0.7, 0.03, 0.03, 0, 0.2], Lamp: [1, 0.95, 0.85, 0, 0.2],
  Gold: [1, 0.8, 0.36, 1, 0.18], Whitewall: [0.92, 0.91, 0.88, 0, 0.55], Rubber: [0.035, 0.035, 0.035, 0, 0.85],
};
function soupOf(prim, M, flip) {
  const p0 = prim.getAttribute('POSITION').getArray(), n = prim.getAttribute('NORMAL').getArray();
  const p = new Float32Array(p0.length); const off = [0, 0, 0];
  for (let i = 0; i < p0.length; i += 3) { const x = p0[i], y = p0[i+1], z = p0[i+2];
    p[i] = M[0]*x + M[4]*y + M[8]*z + M[12]; p[i+1] = M[1]*x + M[5]*y + M[9]*z + M[13]; p[i+2] = M[2]*x + M[6]*y + M[10]*z + M[14]; }
  const ix = prim.getIndices() ? prim.getIndices().getArray() : Uint32Array.from({ length: p.length / 3 }, (_, i) => i);
  const pos = new Float32Array(p.length), nrm = new Float32Array(n.length);
  for (let i = 0; i < p.length; i += 3) {
    pos[i] = (flip ? -p[i] : p[i]) + off[0]; pos[i + 1] = p[i + 1] + off[1]; pos[i + 2] = (flip ? -p[i + 2] : p[i + 2]) + off[2];
    nrm[i] = flip ? -n[i] : n[i]; nrm[i + 1] = n[i + 1]; nrm[i + 2] = flip ? -n[i + 2] : n[i + 2];
  }
  return { pos, nrm, idx: Uint32Array.from(ix) };
}
function concat(list) {
  let np = 0, ni = 0; for (const s of list) { np += s.pos.length; ni += s.idx.length; }
  const pos = new Float32Array(np), nrm = new Float32Array(np), idx = new Uint32Array(ni);
  let o = 0, oi = 0;
  for (const s of list) { pos.set(s.pos, o); nrm.set(s.nrm, o); for (let i = 0; i < s.idx.length; i++) idx[oi + i] = s.idx[i] + o / 3; o += s.pos.length; oi += s.idx.length; }
  return { pos, nrm, idx };
}
function weld(s) {
  const map = new Map(); const remap = new Uint32Array(s.pos.length / 3); const pos = [], nrm = [];
  for (let i = 0; i < remap.length; i++) {
    const k = Math.round(s.pos[i*3]*1e4)+','+Math.round(s.pos[i*3+1]*1e4)+','+Math.round(s.pos[i*3+2]*1e4);
    let j = map.get(k);
    if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(s.pos[i*3], s.pos[i*3+1], s.pos[i*3+2]); nrm.push(s.nrm[i*3], s.nrm[i*3+1], s.nrm[i*3+2]); }
    remap[i] = j;
  }
  const idx = []; for (let t = 0; t < s.idx.length; t += 3) { const a = remap[s.idx[t]], b = remap[s.idx[t+1]], c = remap[s.idx[t+2]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: Uint32Array.from(idx) };
}
const CELL = [+(process.env.CELL || 0.06), +(process.env.CELL2 || 0.035)];
// Vertex clustering on a grid (a "sloppy" pass for parts the edge-collapse simplifier can't open up).
function cluster(s, idx, cell) {
  const key = new Map(); const pos = [], cnt = []; const rm = new Int32Array(s.pos.length / 3).fill(-1);
  for (const v of idx) { if (rm[v] >= 0) continue; const k = Math.floor(s.pos[v*3]/cell)+','+Math.floor(s.pos[v*3+1]/cell)+','+Math.floor(s.pos[v*3+2]/cell);
    let j = key.get(k); if (j === undefined) { j = cnt.length; key.set(k, j); pos.push(0, 0, 0); cnt.push(0); }
    pos[j*3] += s.pos[v*3]; pos[j*3+1] += s.pos[v*3+1]; pos[j*3+2] += s.pos[v*3+2]; cnt[j]++; rm[v] = j; }
  for (let j = 0; j < cnt.length; j++) { pos[j*3] /= cnt[j]; pos[j*3+1] /= cnt[j]; pos[j*3+2] /= cnt[j]; }
  const out = []; const seen = new Set();
  for (let t = 0; t < idx.length; t += 3) { const a = rm[idx[t]], b = rm[idx[t+1]], c = rm[idx[t+2]]; if (a === b || b === c || a === c) continue;
    const k = [a, b, c].sort((x, y) => x - y).join(','); if (seen.has(k)) continue; seen.add(k); out.push(a, b, c); }
  return { pos: new Float32Array(pos), nrm: new Float32Array(pos.length), idx: Uint32Array.from(out) };
}
function simplifyRest(s, err, target) {
  if (s.idx.length <= target * 3) return s;
  const [idx] = MeshoptSimplifier.simplify(s.idx, s.pos, 3, target * 3, err, ['ErrorAbsolute']);
  return { pos: s.pos, nrm: s.nrm, idx: Uint32Array.from(idx) };
}
function simplify(s, err, target) {
  let [idx] = MeshoptSimplifier.simplify(s.idx, s.pos, 3, target * 3, err, ['ErrorAbsolute']);
  if (idx.length > target * 3 * 1.3) { const c = cluster(s, idx, CELL[target > 1000 ? 0 : 1]); return simplifyRest(c, err, target); }
  const remap = new Int32Array(s.pos.length / 3).fill(-1); const pos = [], nrm = []; const out = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) { let j = remap[idx[i]]; if (j < 0) { j = remap[idx[i]] = pos.length / 3; const k = idx[i] * 3; pos.push(s.pos[k], s.pos[k+1], s.pos[k+2]); nrm.push(s.nrm[k], s.nrm[k+1], s.nrm[k+2]); } out[i] = j; }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: out };
}
const TARGET = { body_Chrome: 1400, body_Dark: 500, body_Paint: 2600, body_Interior: 300, body_Glass: 200, body_Lamp: 120, body_Tail: 120, wheel_Gold: 260, wheel_Whitewall: 120, wheel_Rubber: 160 };
// Smooth normals, but keep hard edges past ~50 degrees by splitting vertices per face-normal cluster.
function smooth(s) {
  const nv = s.pos.length / 3, fn = new Float32Array(s.idx.length);
  for (let t = 0; t < s.idx.length; t += 3) {
    const a = s.idx[t] * 3, b = s.idx[t + 1] * 3, c = s.idx[t + 2] * 3;
    const ux = s.pos[b] - s.pos[a], uy = s.pos[b + 1] - s.pos[a + 1], uz = s.pos[b + 2] - s.pos[a + 2];
    const vx = s.pos[c] - s.pos[a], vy = s.pos[c + 1] - s.pos[a + 1], vz = s.pos[c + 2] - s.pos[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z) || 1;
    fn[t] = x / l; fn[t + 1] = y / l; fn[t + 2] = z / l;
  }
  const acc = new Float32Array(nv * 3);
  for (let t = 0; t < s.idx.length; t += 3) for (let k = 0; k < 3; k++) { const v = s.idx[t + k] * 3; acc[v] += fn[t]; acc[v + 1] += fn[t + 1]; acc[v + 2] += fn[t + 2]; }
  const pos = [], nrm = [], idx = new Uint32Array(s.idx.length); const key = new Map();
  for (let t = 0; t < s.idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const v = s.idx[t + k]; let ax = acc[v*3], ay = acc[v*3+1], az = acc[v*3+2]; const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
    const hard = ax * fn[t] + ay * fn[t + 1] + az * fn[t + 2] < 0.64;
    const nx = hard ? fn[t] : ax, ny = hard ? fn[t + 1] : ay, nz = hard ? fn[t + 2] : az;
    const kk = v + (hard ? ':' + Math.round(nx * 4) + ',' + Math.round(ny * 4) + ',' + Math.round(nz * 4) : '');
    let j = key.get(kk);
    if (j === undefined) { j = pos.length / 3; key.set(kk, j); pos.push(s.pos[v*3], s.pos[v*3+1], s.pos[v*3+2]); nrm.push(nx, ny, nz); }
    idx[t + k] = j;
  }
  s.pos = new Float32Array(pos); s.nrm = new Float32Array(nrm); s.idx = idx;
}
const body = {}, wheel = {};
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const name = node.getName();
  if (/^wheel_/.test(name)) {
    if (name !== 'wheel_FR_mesh' || CAR !== 'impala') continue; // one wheel, centred on its axle, facing +X
    for (const prim of mesh.listPrimitives()) { const m = prim.getMaterial().getName(); (wheel[m] ||= []).push(soupOf(prim, node.getMatrix(), false)); }
    continue;
  }
  const off = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const c = CLASS[prim.getMaterial().getName()];
    if (!c) continue;
    (body[c] ||= []).push(soupOf(prim, off, false));
  }
}
const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene('npc');
let tris = 0;
for (const [group, parts, err] of [['body', body, BODY_ERR], ['wheel', wheel, WHEEL_ERR]]) {
  for (const [m, list] of Object.entries(parts)) {
    let s = weld(concat(list));
    const before = s.idx.length / 3;
    s = simplify(s, err, TARGET[group + '_' + m] || 300);
    smooth(s);
    tris += s.idx.length / 3;
    console.log(group, m, before, '->', s.idx.length / 3);
    const p = PAL[m];
    const mat = doc.createMaterial(m).setBaseColorFactor([p[0], p[1], p[2], 1]).setMetallicFactor(p[3]).setRoughnessFactor(p[4]).setDoubleSided(true);
    const prim = doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(s.pos).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(s.nrm).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(s.idx).setBuffer(buf));
    const mesh = doc.createMesh(group + '_' + m).addPrimitive(prim);
    scene.addChild(doc.createNode(group + '_' + m).setMesh(mesh));
  }
}
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, doc);
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB,', tris, 'triangles (body + one wheel)');
