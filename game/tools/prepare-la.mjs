/**
 * Builds assets/la/la.glb from the Sketchfab "Map - LA GANGWAR SIMULATOR 3D" glTF (Villanueva-Jonatan-32621,
 * CC BY 4.0). The raw glTF / textures are NOT in git. Pre-step (python, see tools/la/README.md): flatten curbs to
 * y = 0, scale x1.15, recentre, and dump per-material pos/uv buffers m0..m4. This script welds, simplifies
 * (position + UV aware), converts the atlases to JPG and writes one unlit, quantized, meshopt-compressed GLB.
 *   node tools/prepare-la.mjs <workdir> <unzipped-gltf-dir>
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { NodeIO, Document } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { meshopt, quantize, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const here = path.dirname(fileURLToPath(import.meta.url));
const work = process.argv[2] || '/workspace/la-map/work';
const srcDir = process.argv[3] || '/workspace/la-map/src';
const outDir = path.join(here, '..', 'assets', 'la');
fs.mkdirSync(outDir, { recursive: true });
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;

// source material index -> [name, texture file, keep ratio, alpha?]
const MATS = [
  ['special', 'Atlas_SpecialBuildings_baseColor.png', 0.5, false],
  ['building', 'Atlas_Building_baseColor.png', Number(process.env.KEEP || 0.42), false],
  ['alpha', 'Atlas_Alpha_baseColor.png', 0.6, true],
  ['roads', 'Atlas_Roads_baseColor.png', 1, false],
  // m4 (the flat grass lot layer) is left out: it is coplanar with the streets, and the ground tint under the map covers it
];
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('la');
const unlit = doc.createExtension(KHRMaterialsUnlit);
let total = 0;
for (let m = 0; m < MATS.length; m++) {
  const [name, texFile, keep, alpha] = MATS[m];
  const rd = (ext) => { const b = fs.readFileSync(path.join(work, 'm' + m + '.' + ext)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
  const pos = rd('pos'), uv = rd('uv');
  const n = pos.length / 3;
  // weld on (position, uv)
  const map = new Map(); const P = [], T = []; const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = [Math.round(pos[i * 3] * 200), Math.round(pos[i * 3 + 1] * 200), Math.round(pos[i * 3 + 2] * 200), Math.round(uv[i * 2] * 20000), Math.round(uv[i * 2 + 1] * 20000)].join(',');
    let v = map.get(k);
    if (v === undefined) { v = P.length / 3; map.set(k, v); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); T.push(uv[i * 2], uv[i * 2 + 1]); }
    idx[i] = v;
  }
  const positions = new Float32Array(P), uvs = new Float32Array(T);
  let indices = idx;
  const before = indices.length / 3;
  if (keep < 1) {
    const scale = MeshoptSimplifier.getScale(positions, 3);
    const res = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, uvs, 2, [0.6, 0.6], null, Math.floor(indices.length * keep / 3) * 3, Number(process.env.ERR || 0.0004));
    indices = res[0];
    console.log(name, 'simplified', before, '->', indices.length / 3, 'err', res[1] * scale);
  }
  const remap = new Int32Array(positions.length / 3).fill(-1); let c = 0;
  const outI = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) { const v = indices[i]; if (remap[v] < 0) remap[v] = c++; outI[i] = remap[v]; }
  const oP = new Float32Array(c * 3), oT = new Float32Array(c * 2);
  for (let v = 0; v < remap.length; v++) { const r = remap[v]; if (r < 0) continue; oP.set(positions.subarray(v * 3, v * 3 + 3), r * 3); oT.set(uvs.subarray(v * 2, v * 2 + 2), r * 2); }
  for (let i = 0; i < oT.length; i++) oT[i] = Math.min(1, Math.max(0, oT[i]));
  total += outI.length / 3;
  const img = alpha
    ? await sharp(path.join(srcDir, 'textures', texFile)).png({ compressionLevel: 9 }).toBuffer()
    : await sharp(path.join(srcDir, 'textures', texFile)).jpeg({ quality: 86 }).toBuffer();
  const tex = doc.createTexture('la_' + name).setImage(img).setMimeType(alpha ? 'image/png' : 'image/jpeg');
  const mat = doc.createMaterial('la_' + name).setBaseColorTexture(tex).setRoughnessFactor(1).setMetallicFactor(0).setDoubleSided(true)
    .setExtension('KHR_materials_unlit', unlit.createUnlit());
  if (alpha) mat.setAlphaMode('MASK').setAlphaCutoff(0.5);
  const prim = doc.createPrimitive()
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(outI).setBuffer(buf))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(oP).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(oT).setBuffer(buf))
    .setMaterial(mat);
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  console.log(name, 'tris', outI.length / 3, 'verts', c);
}
await doc.transform(prune(), quantize({ quantizePosition: 16, quantizeTexcoord: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
await io.write(path.join(outDir, 'la.glb'), doc);
console.log('total tris', total, 'wrote bytes', fs.statSync(path.join(outDir, 'la.glb')).size);
