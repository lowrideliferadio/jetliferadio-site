/**
 * Bake the CC-BY-NC "Lowrider Hydraulic Chassis (incomplete)" (Unforgettable Name, Sketchfab) into a
 * phone-sized GLB that sits under the '62 Impala: the posed wheels, front suspension and loose front
 * parts are dropped (the car has its own), the 3-wheel pose is straightened (yaw/roll fixed from the
 * axle), and the result is mapped into the car's local space. Two nodes come out:
 *   chassis_frame  - frame rails, crossmembers, tank, driveshaft, rear ram stacks (rides with the body)
 *   chassis_axle   - rear axle housing + pumpkin (the game moves it with the rear wheels)
 * Source is not committed. Point CHASSIS_SRC at the unpacked glTF folder.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { flatten, prune, dedup, weld, simplify, join, meshopt, getBounds, transformMesh } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = process.env.CHASSIS_SRC || '/tmp/chassis-src';
const out = path.join(here, '..', 'assets', 'chassis.glb');

await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(path.join(srcDir, 'scene.gltf'));
await doc.transform(flatten(), dedup(), prune());
const scene = doc.getRoot().listScenes()[0];

// Model units (the file is posed on three wheels): wheel centres, tire diameter 29.2
const WHEELS = [[44.6, 39.4, -46], [34.5, 72, 72], [-44.2, 38.6, 67.4], [-30, 39, -56.9]];
const nodes = [];
scene.traverse((n) => { if (n.getMesh()) nodes.push(n); });
const tris = (n) => n.getMesh().listPrimitives().reduce((t, p) => t + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);
const info = nodes.map((n) => { const b = getBounds(n); const c = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2); return { n, b, c, s: [0, 1, 2].map((k) => b.max[k] - b.min[k]), t: tris(n) }; });

const axle = info.find((o) => o.t === 1350 && o.s[0] > 60);
const frame = [], axleParts = [];
for (const o of info) {
  const isWheel = WHEELS.some((w) => Math.hypot(o.c[1] - w[1], o.c[2] - w[2]) < 17 && Math.abs(o.c[0] - w[0]) < 12 && Math.max(...o.s) < 35);
  if (isWheel) continue;
  if (o.t < 5000 && o.c[2] > 30) continue; // front suspension and loose front bits: the car has its own
  const inAxle = o.b.min.every((v, k) => v >= axle.b.min[k] - 2) && o.b.max.every((v, k) => v <= axle.b.max[k] + 2);
  (inAxle ? axleParts : frame).push(o);
}
console.log('frame meshes', frame.length, 'axle meshes', axleParts.length);

// straighten the pose: yaw so the axle runs along X, a hair of roll, around the axle centre
const ac = axle.c.slice();
const YAW = 7.0 * Math.PI / 180, ROLL = -0.95 * Math.PI / 180;
const S = 0.0191, SZ = 0.0257;
const CX = Number(process.env.CX ?? 0); // x shift in model units after the yaw fix
const mat = (m, a, b) => { const r = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const Sc = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const Ry = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1];
const Rz = (a) => [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
let M = T(-ac[0], -ac[1], -ac[2]);
M = mat(0, Ry(YAW), M); M = mat(0, Rz(ROLL), M);
// to car space: axle centre -> (0, wheel-centre height, rear wheel z)
const RZ = -1.536, WY = 0.279;
const toCar = mat(0, T(CX * S, WY + (ac[1] - 39.3) * S, RZ), Sc(S, S, SZ));
M = mat(0, toCar, M);

const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const root = doc.getRoot();
const keep = new Set([...frame, ...axleParts].map((o) => o.n));
// The donor frame kicks up a long way over both axles; squash it toward its bottom so it stays under the floor pan.
const SQ = Number(process.env.SQ ?? 0.5), Y0 = Number(process.env.Y0 ?? 0.17);
const squash = mat(0, T(0, Y0, 0), mat(0, Sc(1, SQ, 1), T(0, -Y0, 0)));
function build(list, name, extra) {
  const parent = doc.createNode(name);
  const world = list.map((o) => o.n.getWorldMatrix());
  list.forEach((o, i) => {
    const mesh = o.n.getMesh().clone();
    o.n.setMesh(mesh);
    const par = o.n.getParentNode();
    if (par) par.removeChild(o.n); else scene.removeChild(o.n);
    o.n.setMatrix(ID);
    transformMesh(mesh, mat(0, extra || ID, mat(0, M, world[i])));
    if (extra) {
      // extra squash: the front kick is flattened harder so the rails stay under the footwell
      for (const prim of mesh.listPrimitives()) {
        const a = prim.getAttribute('POSITION'); const v = [0, 0, 0];
        for (let q = 0; q < a.getCount(); q++) {
          a.getElement(q, v);
          const t = Math.min(1, Math.max(0, (v[2] - 0.0) / 0.8));
          const k = 1 - t * (1 - Number(process.env.SQF ?? 0.3));
          v[1] = Y0 + (v[1] - Y0) * k;
          a.setElement(q, v);
        }
      }
    }
    parent.addChild(o.n);
  });
  return parent;
}
const pf = build(frame, 'chassis_frame', squash);
const pa = build(axleParts, 'chassis_axle');
for (const n of nodes) if (!keep.has(n)) n.dispose();
scene.addChild(pf); scene.addChild(pa);
await doc.transform(prune());
// weld + join each group into one mesh (one vertex-coloured mesh per node)
for (const [parent, nm] of [[pf, 'chassis_frame'], [pa, 'chassis_axle']]) { void parent; void nm; }
await doc.transform(dedup(), weld({ tolerance: 0.0001 }), join({ keepMeshes: false, keepNamed: false }));
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Number(process.env.RATIO ?? 0.5), error: 0.004 }));
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(out, doc);
let total = 0;
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) total += (p.getIndices() ? p.getIndices().getCount() : 0) / 3;
console.log('wrote', out, fs.statSync(out).size, 'bytes,', total, 'tris');
