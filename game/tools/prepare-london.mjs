/**
 * Builds assets/london/london.glb from the Sketchfab "London City" glTF (golukumar, CC BY 4.0).
 * The raw glTF / textures are NOT in git. Pre-step (python, see tools/london/README.md): drop the invisible
 * lightmap / collision / invisible-wall layers, flatten both river banks and the bridge deck to y = 0, recentre,
 * and dump per-group pos/uv buffers g_<group>.pos/.uv. The model is only ~29k triangles, so nothing is simplified.
 *   node tools/prepare-london.mjs <workdir> <unzipped-gltf-dir>
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { NodeIO, Document } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { meshopt, quantize, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const here = path.dirname(fileURLToPath(import.meta.url));
const work = process.argv[2] || '/workspace/london-map/work';
const srcDir = process.argv[3] || '/workspace/london-map/src';
const outDir = path.join(here, '..', 'assets', 'london');
fs.mkdirSync(outDir, { recursive: true });
await MeshoptEncoder.ready;

// output material -> [groups merged into it, texture file or null, alpha mode]
const OUT = [
  ['buildings', ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'], 'WorldCityBuildings1Mat_baseColor.jpeg', null],
  ['street', ['street'], 'WorldCityStreet1Mat_baseColor.jpeg', null],
  ['ads', ['ads'], 'WorldCityAdvertisementsMat.001_baseColor.jpeg', null],
  ['bridge', ['bridge'], 'WorldCityBridgeAndTunnelMat.001_baseColor.jpeg', null],
  ['misc', ['misc'], 'WorldCityMisc1Mat.001_baseColor.jpeg', null],
  ['sea', ['sea'], 'WorldCitySeaMat.001_baseColor.jpeg', null],
  ['glass', ['glass'], 'WorldCityTransparentMat.001_baseColor.png', 'blend'],
  ['cross', ['cross'], 'CrossesMat.001_baseColor.png', 'mask'],
  ['park', ['park'], null, null],
];
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('london');
const unlit = doc.createExtension(KHRMaterialsUnlit);
let total = 0;
for (const [name, groups, texFile, alpha] of OUT) {
  const Ps = [], Us = [];
  for (const gname of groups) {
    const rd = (ext) => { const b = fs.readFileSync(path.join(work, 'g_' + gname + '.' + ext)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
    Ps.push(rd('pos')); Us.push(rd('uv'));
  }
  const pos = new Float32Array(Ps.reduce((a, b) => a + b.length, 0)); let o = 0; for (const p of Ps) { pos.set(p, o); o += p.length; }
  const uv = new Float32Array(Us.reduce((a, b) => a + b.length, 0)); o = 0; for (const p of Us) { uv.set(p, o); o += p.length; }
  const n = pos.length / 3;
  // weld on (position, uv)
  const map = new Map(); const P = [], T = []; const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = [Math.round(pos[i * 3] * 100), Math.round(pos[i * 3 + 1] * 100), Math.round(pos[i * 3 + 2] * 100), Math.round(uv[i * 2] * 10000), Math.round(uv[i * 2 + 1] * 10000)].join(',');
    let v = map.get(k);
    if (v === undefined) { v = P.length / 3; map.set(k, v); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); T.push(uv[i * 2], uv[i * 2 + 1]); }
    idx[i] = v;
  }
  total += n / 3;
  const mat = doc.createMaterial('london_' + name).setRoughnessFactor(1).setMetallicFactor(0).setDoubleSided(true)
    .setExtension('KHR_materials_unlit', unlit.createUnlit());
  if (texFile) {
    const isPng = texFile.endsWith('.png');
    const img = isPng
      ? await sharp(path.join(srcDir, 'textures', texFile)).png({ compressionLevel: 9 }).toBuffer()
      : await sharp(path.join(srcDir, 'textures', texFile)).jpeg({ quality: 84 }).toBuffer();
    mat.setBaseColorTexture(doc.createTexture('london_' + name).setImage(img).setMimeType(isPng ? 'image/png' : 'image/jpeg'));
  } else {
    mat.setBaseColorFactor([0.55, 0.55, 0.55, 1]);
  }
  if (alpha === 'blend') mat.setAlphaMode('BLEND');
  if (alpha === 'mask') mat.setAlphaMode('MASK').setAlphaCutoff(0.4);
  const prim = doc.createPrimitive()
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P)).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(T)).setBuffer(buf))
    .setMaterial(mat);
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  console.log(name, 'tris', n / 3, 'verts', P.length / 3);
}
await doc.transform(prune(), quantize({ quantizePosition: 16, quantizeTexcoord: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
await io.write(path.join(outDir, 'london.glb'), doc);
console.log('total tris', total, 'wrote bytes', fs.statSync(path.join(outDir, 'london.glb')).size);
