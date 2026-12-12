// The '62 Impala model carries its own front suspension (lower and upper A-arms, knuckles, ball joints)
// welded into the engine-metal mesh. This splits those pieces out and moves them with the wheel: the
// knuckles ride with the hub, and each arm swings about its inner frame mount to follow it.
import * as THREE from 'three';

export class ModelArms {
  constructor(car, material) {
    this.car = car;
    this.pieces = [];
    const fa = car.meta.frontAnchor ? car.meta.frontAnchor.z : 1.46;
    this.seat = { FL: new THREE.Vector3(-0.45, 0.28, fa), FR: new THREE.Vector3(0.45, 0.28, fa) };
    const root = car.root;
    root.updateMatrixWorld(true);
    const src = car.bodyMesh.getObjectByName('body_7');
    if (!src || !src.isMesh) return;
    const g = src.geometry;
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const idx = g.index ? g.index.array : null;
    const n = idx ? idx.length : pos.count;
    const vi = (i) => (idx ? idx[i] : i);
    // weld by position, union-find the triangles into pieces
    const map = new Map();
    const rep = new Int32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const k = pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' + pos.getZ(i).toFixed(4);
      if (!map.has(k)) map.set(k, i);
      rep[i] = map.get(k);
    }
    const par = new Int32Array(pos.count);
    for (let i = 0; i < pos.count; i++) par[i] = i;
    const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < n; t += 3) {
      const a = find(rep[vi(t)]), b = find(rep[vi(t + 1)]), c = find(rep[vi(t + 2)]);
      par[b] = a; par[find(c)] = find(a);
    }
    const M = src.matrixWorld;
    const nm = new THREE.Matrix3().getNormalMatrix(M);
    const comps = new Map();
    const v = new THREE.Vector3();
    for (let t = 0; t < n; t += 3) {
      const r = find(rep[vi(t)]);
      let c = comps.get(r);
      if (!c) { c = { tris: [], min: new THREE.Vector3(1e9, 1e9, 1e9), max: new THREE.Vector3(-1e9, -1e9, -1e9) }; comps.set(r, c); }
      c.tris.push(t);
      for (let q = 0; q < 3; q++) { v.fromBufferAttribute(pos, vi(t + q)).applyMatrix4(M); c.min.min(v); c.max.max(v); }
    }
    const take = new Set();
    for (const c of comps.values()) {
      const nt = c.tris.length;
      if (nt > 110) continue;
      const ext = c.max.clone().sub(c.min);
      const cx = (c.min.x + c.max.x) / 2;
      const ax = Math.max(Math.abs(c.min.x), Math.abs(c.max.x)), ix = Math.min(Math.abs(c.min.x), Math.abs(c.max.x));
      if (c.min.z < 1.1 || c.max.z > 1.75 || c.max.y > 0.72 || c.min.y < 0.15) continue;
      if (c.min.x * c.max.x < 0) continue; // straddles the centerline: frame, not suspension
      let kind = null;
      if (ext.x > 0.24 && ext.y < 0.2 && ix < 0.3) kind = 'arm'; // lower and upper wishbone arms reaching out from the frame
      else if (ix >= 0.4 && ext.x < 0.2) kind = 'knuckle'; // spindle, ball joints, upright out at the hub
      if (!kind) continue;
      this._add(c, kind, cx < 0 ? 'FL' : 'FR', g, pos, nor, uv, idx, M, nm, material, root);
      for (const t of c.tris) take.add(t);
    }
    // cut the pieces out of the baked mesh so nothing doubles up
    const keep = [];
    for (let t = 0; t < n; t += 3) if (!take.has(t)) keep.push(vi(t), vi(t + 1), vi(t + 2));
    g.setIndex(keep);
    this.count = this.pieces.length;
    this._m = new THREE.Matrix4();
  }

  _add(c, kind, key, g, pos, nor, uv, idx, M, nm, material, root) {
    const nt = c.tris.length;
    const P = new Float32Array(nt * 9), N = new Float32Array(nt * 9), UV = new Float32Array(nt * 6);
    const v = new THREE.Vector3(), nn = new THREE.Vector3();
    c.tris.forEach((t, i) => {
      for (let q = 0; q < 3; q++) {
        const vi = idx ? idx[t + q] : t + q;
        v.fromBufferAttribute(pos, vi).applyMatrix4(M);
        P.set([v.x, v.y, v.z], i * 9 + q * 3);
        if (nor) { nn.fromBufferAttribute(nor, vi).applyMatrix3(nm).normalize(); N.set([nn.x, nn.y, nn.z], i * 9 + q * 3); }
        if (uv) UV.set([uv.getX(vi), uv.getY(vi)], i * 6 + q * 2);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    if (nor) geo.setAttribute('normal', new THREE.BufferAttribute(N, 3)); else geo.computeVertexNormals();
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    const mesh = new THREE.Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false; mesh.receiveShadow = false; mesh.frustumCulled = false;
    root.add(mesh);
    const s = key === 'FL' ? -1 : 1;
    // inner end = the end nearer the centerline; outer end = out by the wheel
    const inner = new THREE.Vector3(s * Math.min(Math.abs(c.min.x), Math.abs(c.max.x)), (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
    const outer = new THREE.Vector3(s * Math.max(Math.abs(c.min.x), Math.abs(c.max.x)), (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
    this.pieces.push({ mesh, kind, key, inner, outer, lower: (c.min.y + c.max.y) / 2 < 0.3 });
  }

  update() {
    const car = this.car;
    const d = {};
    for (const k of ['FL', 'FR']) {
      const r = car.meta.wheels[k].position;
      const w = car.wheels[k];
      d[k] = new THREE.Vector3(w.position.x - r[0], w.position.y - r[1], w.position.z - r[2]);
    }
    const m = this._m;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (const p of this.pieces) {
      const dd = d[p.key];
      if (p.kind === 'knuckle') { p.mesh.matrix.makeTranslation(dd.x, dd.y, dd.z); continue; }
      // arm: swing about the inner mount so the outer end follows the wheel
      a.subVectors(p.outer, p.inner);
      const len0 = a.length();
      b.copy(a).add(dd);
      const len1 = b.length();
      q.setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
      const sc = len1 / len0;
      // M = T(inner) * R * S_along_axis * T(-inner); stretch only along the arm so its girth is unchanged
      const ax = a.clone().normalize();
      const S = new THREE.Matrix4().set(
        1 + (sc - 1) * ax.x * ax.x, (sc - 1) * ax.x * ax.y, (sc - 1) * ax.x * ax.z, 0,
        (sc - 1) * ax.y * ax.x, 1 + (sc - 1) * ax.y * ax.y, (sc - 1) * ax.y * ax.z, 0,
        (sc - 1) * ax.z * ax.x, (sc - 1) * ax.z * ax.y, 1 + (sc - 1) * ax.z * ax.z, 0,
        0, 0, 0, 1);
      m.makeTranslation(p.inner.x, p.inner.y, p.inner.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
        .multiply(S)
        .multiply(new THREE.Matrix4().makeTranslation(-p.inner.x, -p.inner.y, -p.inner.z));
      p.mesh.matrix.copy(m);
      if (p.lower) {
        // coil seat: partway along the lower arm, just above it
        this.seat[p.key].copy(p.inner).addScaledVector(a, 0.5).applyMatrix4(m);
        this.seat[p.key].y += 0.03;
      }
    }
  }
}
