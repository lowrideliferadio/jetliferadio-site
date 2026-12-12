/**
 * Builds assets/dallas/dallas.glb from the free CGTrader "Dallas-City Skyline" scan (SamiArt3D,
 * Royalty Free License). The raw OBJ / 8K textures are NOT in git. Pre-step (python, see
 * tools/dallas/README.md): ground-flatten the scan so streets sit on y = 0, scale to metres,
 * dump per-part pos/uv buffers, and shrink the textures to 2048 JPG.
 *   node tools/prepare-dallas.mjs <workdir>
 * Every triangle in the scan owns its own UV island, so there is nothing to weld or simplify
 * without re-baking; the mesh is shipped unlit, non-indexed, quantized + meshopt-compressed.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO, Document } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { meshopt, quantize, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const here = path.dirname(fileURLToPath(import.meta.url));
const work = process.argv[2] || '/workspace/dallas-map';
const outDir = path.join(here, '..', 'assets', 'dallas');
fs.mkdirSync(outDir, { recursive: true });
await MeshoptEncoder.ready;

const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('dallas');
const unlit = doc.createExtension(KHRMaterialsUnlit);
for (let p = 1; p <= 6; p++) {
  const rd = (ext) => { const b = fs.readFileSync(path.join(work, 'part' + p + '.' + ext)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
  const pos = rd('pos'), uv = rd('uv');
  const ib = fs.readFileSync(path.join(work, 'part' + p + '.idx'));
  const idx = new Uint32Array(ib.buffer, ib.byteOffset, ib.byteLength / 4);
  // De-index: every triangle has unique vertices anyway.
  const P = new Float32Array(idx.length * 3), T = new Float32Array(idx.length * 2);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i];
    P[i * 3] = pos[v * 3]; P[i * 3 + 1] = pos[v * 3 + 1]; P[i * 3 + 2] = pos[v * 3 + 2];
    T[i * 2] = Math.min(1, Math.max(0, uv[v * 2])); T[i * 2 + 1] = Math.min(1, Math.max(0, uv[v * 2 + 1]));
  }
  const tex = doc.createTexture('dallas_' + p).setImage(fs.readFileSync(path.join(work, 'tex2k', 'dallas_' + p + '.jpg'))).setMimeType('image/jpeg');
  const mat = doc.createMaterial('dallas_' + p).setBaseColorTexture(tex).setRoughnessFactor(1).setMetallicFactor(0)
    .setExtension('KHR_materials_unlit', unlit.createUnlit());
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(T).setBuffer(buf))
    .setMaterial(mat);
  const mesh = doc.createMesh('part' + p).addPrimitive(prim);
  scene.addChild(doc.createNode('part' + p).setMesh(mesh));
  console.log('part', p, 'tris', idx.length / 3);
}
await doc.transform(prune(), quantize({ quantizePosition: 16, quantizeTexcoord: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
await io.write(path.join(outDir, 'dallas.glb'), doc);
console.log('wrote', fs.statSync(path.join(outDir, 'dallas.glb')).size);
