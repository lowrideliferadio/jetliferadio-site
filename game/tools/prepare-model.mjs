/**
 * Bake the CC-BY Chevrolet Impala 1967 (Eques_inferno) into a phone-sized GLB:
 * world transforms applied, wheels split into four spinning meshes, uniform
 * metric scale, WebP textures, EXT_meshopt_compression.
 *
 * Source is not committed. Point IMPALA_SRC at the unpacked glTF folder.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import {
  dedup, flatten, prune, weld, compressTexture, meshopt, getBounds,
  clearNodeTransform, join,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const srcDir = process.env.IMPALA_SRC || '/tmp/baby-impala/assets-src/sketchfab';
const outGlb = path.join(root, 'assets', 'impala.glb');
const outMeta = path.join(root, 'assets', 'impala.meta.json');

const WHEEL_RE = /^(Wheel_LP|CWheel_LP|Bolt_LP)/;
const TARGET_LENGTH = 5.35; // metres, 1967 Impala hardtop

await MeshoptEncoder.ready;

const io = new NodeIO()
  .registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

const doc = await io.read(path.join(srcDir, 'scene.gltf'));
// flatten() only concatenates node matrices; vertices stay in mesh-local space.
await doc.transform(dedup(), flatten(), prune());

const scene = doc.getRoot().listScenes()[0];

// flatten() stores the world matrix on the node and leaves vertices mesh-local.
// clearNodeTransform bakes that matrix into the mesh exactly once.
for (const node of scene.listChildren()) {
  if (node.getMesh()) clearNodeTransform(node);
}

function isWheelNode(node) {
  const mesh = node.getMesh();
  const name = `${node.getName() || ''} ${mesh ? mesh.getName() : ''}`;
  return WHEEL_RE.test(name);
}

/** Split an indexed (or flat) primitive into quadrant primitives. +X right, +Z front. */
function splitPrimitive(prim, originZ) {
  const semantics = prim.listSemantics();
  const sources = semantics.map((sem) => {
    const acc = prim.getAttribute(sem);
    return { sem, acc, arr: acc.getArray(), comps: acc.getElementSize() };
  });
  const pos = sources.find((s) => s.sem === 'POSITION');
  const idx = prim.getIndices()?.getArray() || null;
  const triCount = idx ? idx.length / 3 : pos.arr.length / (pos.comps * 3);
  const keys = ['FL', 'FR', 'RL', 'RR'];
  const tris = { FL: [], FR: [], RL: [], RR: [] };

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx[t * 3] : t * 3;
    const i1 = idx ? idx[t * 3 + 1] : t * 3 + 1;
    const i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
    const cx = (pos.arr[i0 * 3] + pos.arr[i1 * 3] + pos.arr[i2 * 3]) / 3;
    const cz = (pos.arr[i0 * 3 + 2] + pos.arr[i1 * 3 + 2] + pos.arr[i2 * 3 + 2]) / 3;
    const right = cx >= 0;
    const front = cz >= originZ;
    const key = (front ? 'F' : 'R') + (right ? 'R' : 'L');
    tris[key].push(t);
  }

  const out = {};
  for (const key of keys) {
    if (!tris[key].length) continue;
    const remap = new Map();
    const lists = sources.map(() => []);
    const indices = [];
    const pushVert = (oi) => {
      let ni = remap.get(oi);
      if (ni == null) {
        ni = remap.size;
        remap.set(oi, ni);
        sources.forEach((s, k) => {
          for (let c = 0; c < s.comps; c++) lists[k].push(s.arr[oi * s.comps + c]);
        });
      }
      indices.push(ni);
    };
    for (const t of tris[key]) {
      const i0 = idx ? idx[t * 3] : t * 3;
      const i1 = idx ? idx[t * 3 + 1] : t * 3 + 1;
      const i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
      pushVert(i0); pushVert(i1); pushVert(i2);
    }
    const np = doc.createPrimitive();
    sources.forEach((s, k) => {
      const Arr = s.arr.constructor;
      const acc = doc.createAccessor()
        .setType(s.acc.getType())
        .setArray(new Arr(lists[k]));
      np.setAttribute(s.sem, acc);
    });
    np.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)));
    np.setMaterial(prim.getMaterial());
    out[key] = np;
  }
  return out;
}

const wheelNodes = scene.listChildren().filter(isWheelNode);
for (const node of wheelNodes) {
  const { min, max } = getBounds(node);
  const n = node.getMesh().listPrimitives().reduce((s, p) => s + p.getAttribute('POSITION').getCount(), 0);
  console.log('wheel mesh', node.getName(), node.getMesh().getName(), 'verts', n, 'min', min.map(round), 'max', max.map(round));
}
const bodyNodes = scene.listChildren().filter((n) => !isWheelNode(n) && n.getMesh());

// Body center Z, used only as a quadrant split (the car is already near the origin).
let zmin = Infinity, zmax = -Infinity;
for (const node of bodyNodes) {
  const { min, max } = getBounds(node);
  zmin = Math.min(zmin, min[2]);
  zmax = Math.max(zmax, max[2]);
}
const originZ = (zmin + zmax) / 2;

const cornerPrims = { FL: [], FR: [], RL: [], RR: [] };
for (const node of wheelNodes) {
  const mesh = node.getMesh();
  for (const prim of mesh.listPrimitives()) {
    const parts = splitPrimitive(prim, originZ);
    for (const key of Object.keys(parts)) cornerPrims[key].push(parts[key]);
  }
  node.dispose();
}

function centroid(prim) {
  const arr = prim.getAttribute('POSITION').getArray();
  let x = 0, y = 0, z = 0, n = arr.length / 3;
  for (let i = 0; i < arr.length; i += 3) { x += arr[i]; y += arr[i + 1]; z += arr[i + 2]; }
  return [x / n, y / n, z / n];
}

const wheelCenters = {};
for (const key of Object.keys(cornerPrims)) {
  const tire = cornerPrims[key][0];
  if (!tire) throw new Error('missing wheel ' + key);
  // Prefer the largest primitive (the tire) as the axle center.
  let best = tire, bestN = 0;
  for (const p of cornerPrims[key]) {
    const n = p.getAttribute('POSITION').getCount();
    if (n > bestN) { best = p; bestN = n; }
  }
  wheelCenters[key] = centroid(best);
  const [cx, cy, cz] = wheelCenters[key];
  for (const p of cornerPrims[key]) {
    const acc = p.getAttribute('POSITION');
    const arr = acc.getArray();
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] -= cx; arr[i + 1] -= cy; arr[i + 2] -= cz;
    }
    acc.setArray(arr);
  }
  const mesh = doc.createMesh('Wheel' + key);
  for (const p of cornerPrims[key]) mesh.addPrimitive(p);
  const wnode = doc.createNode('Wheel' + key).setMesh(mesh).setTranslation([cx, cy, cz]);
  scene.addChild(wnode);
}

const body = doc.createNode('Body');
scene.addChild(body);
for (const node of bodyNodes) {
  body.addChild(node);
}

// Metric scale from the body length (Z).
const bb = getBounds(body);
const length = bb.max[2] - bb.min[2];
const scale = TARGET_LENGTH / length;
console.log('pre-scale body', bb.min.map(round), bb.max.map(round), 'length', length, 'scale', scale);
console.log('pre-scale wheel centers', wheelCenters);

function scaleAccessorPositions(acc, s) {
  const arr = acc.getArray();
  for (let i = 0; i < arr.length; i++) arr[i] *= s;
  acc.setArray(arr);
}
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    if (pos) scaleAccessorPositions(pos, scale);
  }
}
for (const node of doc.getRoot().listNodes()) {
  const t = node.getTranslation();
  node.setTranslation([t[0] * scale, t[1] * scale, t[2] * scale]);
}

// Park the tire contact patch on y = 0 and center the axles on the origin.
const wheelInfo = {};
let axleY = 0, minBottom = Infinity;
const centers = {};
for (const key of Object.keys(wheelCenters)) {
  const node = scene.listChildren().find((n) => n.getName() === 'Wheel' + key);
  const t = node.getTranslation();
  centers[key] = t;
  // Largest primitive is the tire. Its longest side is the diameter.
  const prim = [...node.getMesh().listPrimitives()].sort((a, b) => b.getAttribute('POSITION').getCount() - a.getAttribute('POSITION').getCount())[0];
  const arr = prim.getAttribute('POSITION').getArray();
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < arr.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], arr[i + k]);
      max[k] = Math.max(max[k], arr[i + k]);
    }
  }
  const ext = [0, 1, 2].map((k) => max[k] - min[k]);
  const spinAxis = ext.indexOf(Math.min(...ext)); // thin axle direction
  const rad = Math.max(...ext) / 2;
  wheelInfo[key] = { radius: rad, spinAxis };
  axleY += t[1];
  minBottom = Math.min(minBottom, t[1] - rad);
}
axleY /= 4;
const shiftX = (centers.FL[0] + centers.FR[0] + centers.RL[0] + centers.RR[0]) / 4;
const shiftZ = (centers.FL[2] + centers.FR[2] + centers.RL[2] + centers.RR[2]) / 4;
const shiftY = minBottom; // move this world y to 0

function shiftPositions(acc, sx, sy, sz) {
  const arr = acc.getArray();
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] -= sx; arr[i + 1] -= sy; arr[i + 2] -= sz;
  }
  acc.setArray(arr);
}
for (const mesh of doc.getRoot().listMeshes()) {
  // Wheel meshes are already in axle-local space. Only shift body geometry.
  const name = mesh.getName() || '';
  if (name.startsWith('Wheel')) continue;
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    if (pos) shiftPositions(pos, shiftX, shiftY, shiftZ);
  }
}
for (const node of scene.listChildren()) {
  if (!node.getName()?.startsWith('Wheel')) continue;
  const t = node.getTranslation();
  node.setTranslation([t[0] - shiftX, t[1] - shiftY, t[2] - shiftZ]);
}

for (const key of Object.keys(wheelInfo)) {
  const node = scene.listChildren().find((n) => n.getName() === 'Wheel' + key);
  const t = node.getTranslation();
  wheelInfo[key].position = [round(t[0]), round(t[1]), round(t[2])];
  wheelInfo[key].radius = round(wheelInfo[key].radius);
}

const bodyBounds = getBounds(body);
const meta = {
  targetLength: TARGET_LENGTH,
  wheelRadius: round(Object.values(wheelInfo).reduce((s, w) => s + w.radius, 0) / 4),
  wheels: wheelInfo,
  bounds: {
    min: bodyBounds.min.map(round),
    max: bodyBounds.max.map(round),
  },
};

if (meta.wheelRadius < 0.22 || meta.wheelRadius > 0.55) {
  throw new Error('wheel radius looks wrong: ' + meta.wheelRadius);
}
for (const w of Object.values(wheelInfo)) {
  if (Math.abs(w.position[0]) > 1.6 || Math.abs(w.position[2]) > 2.2) {
    throw new Error('wheel mount looks wrong: ' + JSON.stringify(w.position));
  }
}
console.log(JSON.stringify(meta, null, 2));

// One draw call per material for the body. Wheels stay separate so they can spin.
await doc.transform(join({
  filter: (node) => node.getParentNode()?.getName() === 'Body',
}));

// Textures: keep the paint, chrome and tire maps crisp; shrink the cabin.
for (const tex of doc.getRoot().listTextures()) {
  const name = `${tex.getName() || ''} ${tex.getURI() || ''}`.toLowerCase();
  const interior = name.includes('indoor') || name.includes('window');
  const data = name.includes('normal') || name.includes('metallic') || name.includes('rough');
  const size = interior ? 512 : (data ? 768 : 1024);
  const quality = name.includes('normal') ? 88 : 76;
  await compressTexture(tex, {
    encoder: sharp,
    targetFormat: 'webp',
    resize: [size, size],
    quality,
  });
}

await doc.transform(
  weld({ tolerance: 0.00005 }),
  prune(),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);

fs.mkdirSync(path.dirname(outGlb), { recursive: true });
await io.write(outGlb, doc);
fs.writeFileSync(outMeta, JSON.stringify(meta, null, 2));
const bytes = fs.statSync(outGlb).size;
console.log(`wrote ${outGlb} ${(bytes / 1e6).toFixed(2)} MB`);

function round(n) { return Math.round(n * 1000) / 1000; }
