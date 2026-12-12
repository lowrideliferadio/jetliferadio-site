// Visible lowrider undercarriage, all chrome: front double A-arms with tall hydraulic rams and coils,
// a rear solid axle with a differential pumpkin on chrome upper/lower trailing arms, rams + coils on the
// axle, driveshaft with U-joints, chrome X-frame, exhaust, trans and oil pan. Everything lives in the
// car's local space and is re-aimed each frame from the four wheel centres, so the arms swing and the
// rams stretch with every hop, lift and lean.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

// Stretch a unit-length (along Y) mesh between two points.
function link(mesh, a, b) {
  _d.subVectors(b, a);
  const len = Math.max(1e-4, _d.length());
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.scale.set(mesh.userData.r || 1, len, mesh.userData.r || 1);
  mesh.quaternion.setFromUnitVectors(Y, _d.multiplyScalar(1 / len));
}

function helix(radius, turns, tube) {
  const pts = [];
  const n = turns * 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, t - 0.5, Math.sin(a) * radius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, tube, 6, false);
}

function bar(a, b, r, seg = 8) {
  const g = new THREE.CylinderGeometry(r, r, 1, seg, 1);
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5),
    new THREE.Quaternion().setFromUnitVectors(Y, d.clone().multiplyScalar(1 / len)),
    new THREE.Vector3(1, len, 1),
  );
  g.applyMatrix4(m);
  return g;
}
function ball(p, r) {
  const g = new THREE.SphereGeometry(r, 10, 8);
  g.translate(p.x, p.y, p.z);
  return g;
}
function box(cx, cy, cz, sx, sy, sz) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(cx, cy, cz);
  return g;
}
const ni = (g) => (g.index ? g.toNonIndexed() : g);
const keepPN = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };
const merge = (list) => mergeGeometries(list.map((g) => keepPN(ni(g))));

export class Undercarriage {
  constructor(root, meta, wheels, accent = '#0a2fa8') {
    this.wheels = wheels;
    this.rest = {};
    for (const k of ['FL', 'FR', 'RL', 'RR']) this.rest[k] = meta.wheels[k].position.slice();
    this.group = new THREE.Group();
    this.group.name = 'undercarriage';
    root.add(this.group);

    const chrome = new THREE.MeshStandardMaterial({ color: '#f6f8fc', metalness: 1, roughness: 0.045, envMapIntensity: 3.0 });
    const steel = new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.2, envMapIntensity: 2.0 });
    const black = new THREE.MeshStandardMaterial({ color: '#0d0d10', metalness: 0.5, roughness: 0.5, envMapIntensity: 0.9 });
    const rubber = new THREE.MeshStandardMaterial({ color: '#08080a', metalness: 0, roughness: 0.9 });
    this.candy = new THREE.MeshPhysicalMaterial({ color: accent, metalness: 0.55, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 2.2 });
    this.mats = { chrome, steel, black, rubber };

    const P = (x, y, z) => new THREE.Vector3(x, y, z);
    const fz = meta.wheels.FL.position[2];
    const rz = meta.wheels.RL.position[2];
    this.fz = fz;
    this.rz = rz;

    // --- static chrome: rails, X-member, cross members, exhaust, trans, oil pan ---
    const bars = [];
    const dark = [];
    for (const s of [-1, 1]) {
      bars.push(bar(P(s * 0.44, 0.3, rz - 0.75), P(s * 0.44, 0.3, fz + 0.5), 0.05, 10));
      bars.push(bar(P(s * 0.44, 0.3, 0.7), P(0, 0.3, -0.05), 0.045, 8)); // X-member legs
      bars.push(bar(P(s * 0.44, 0.3, -0.8), P(0, 0.3, -0.05), 0.045, 8));
      dark.push(box(s * 0.52, 0.31, fz, 0.2, 0.05, 0.4)); // front spring tower plate
      dark.push(box(s * 0.58, 0.34, rz, 0.3, 0.05, 0.3)); // rear spring seat
      // dual exhaust with glasspack mufflers
      bars.push(bar(P(s * 0.2, 0.2, fz + 0.1), P(s * 0.2, 0.2, rz + 0.4), 0.04, 10));
      bars.push(bar(P(s * 0.2, 0.2, rz + 0.4), P(s * 0.3, 0.22, rz - 1.1), 0.04, 10));
      bars.push(bar(P(s * 0.2, 0.2, rz + 0.1), P(s * 0.2, 0.2, rz - 0.7), 0.066, 12)); // muffler
      // chrome hydraulic hard lines from the trunk manifold toward the rams
      bars.push(bar(P(s * 0.16, 0.5, rz - 0.95), P(s * 0.38, 0.29, rz - 0.55), 0.014, 6));
      bars.push(bar(P(s * 0.38, 0.29, rz - 0.55), P(s * 0.38, 0.29, rz + 0.1), 0.014, 6));
      bars.push(bar(P(s * 0.4, 0.27, rz + 0.1), P(s * 0.4, 0.27, fz - 0.25), 0.014, 6));
      bars.push(bar(P(s * 0.4, 0.27, rz + 0.1), P(s * 0.4, 0.27, fz - 0.25), 0.014, 6));
      bars.push(ball(P(s * 0.38, 0.29, rz - 0.55), 0.024));
      bars.push(ball(P(s * 0.4, 0.27, fz - 0.25), 0.024));
    }
    bars.push(bar(P(-0.44, 0.3, fz + 0.45), P(0.44, 0.3, fz + 0.45), 0.045, 8));
    bars.push(bar(P(-0.44, 0.3, fz - 0.45), P(0.44, 0.3, fz - 0.45), 0.045, 8));
    bars.push(bar(P(-0.44, 0.3, rz + 0.62), P(0.44, 0.3, rz + 0.62), 0.045, 8));
    bars.push(bar(P(-0.44, 0.3, rz - 0.6), P(0.44, 0.3, rz - 0.6), 0.04, 8));
    // X-member hub
    bars.push(ball(P(0, 0.3, -0.05), 0.07));
    const frame = new THREE.Mesh(merge(bars), chrome);
    frame.name = 'frame';
    this.group.add(frame);
    const plates = new THREE.Mesh(merge(dark), black);
    this.group.add(plates);
    // engine oil pan, transmission, transmission mount: chrome-dressed castings
    const drive = [];
    drive.push(box(0, 0.2, fz - 0.2, 0.46, 0.12, 0.62)); // oil pan
    drive.push(bar(P(0, 0.26, fz - 0.55), P(0, 0.26, 0.25), 0.11, 14)); // bell housing + trans
    drive.push(bar(P(0, 0.25, 0.25), P(0, 0.25, -0.35), 0.085, 14)); // tail shaft
    for (let i = 0; i < 6; i++) drive.push(bar(P(-0.2 + i * 0.08, 0.19, fz - 0.45), P(-0.2 + i * 0.08, 0.19, fz + 0.05), 0.006, 4));
    const driveMesh = new THREE.Mesh(merge(drive), steel);
    this.group.add(driveMesh);
    // candy floor pan + fuel tank under the cabin and trunk
    const pan = new THREE.Mesh(merge([box(0, 0.285, -0.55, 0.78, 0.016, 1.8), box(0, 0.27, rz - 1.0, 0.72, 0.06, 0.8)]), this.candy);
    this.group.add(pan);

    // --- dynamic parts ---
    const cyl = (r, seg, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, seg, 1), mat);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    const coilGeo = helix(0.088, 7, 0.0165);
    const coil = () => {
      const m = new THREE.Mesh(coilGeo, chrome);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    const ram = () => ({
      barrel: cyl(0.056, 14, chrome), collar: cyl(0.07, 14, steel), collar2: cyl(0.07, 14, steel),
      rod: cyl(0.032, 10, chrome), hose: cyl(0.014, 6, steel), cap: cyl(0.062, 14, steel),
    });
    this.side = {};
    for (const s of [-1, 1]) {
      const f = s < 0 ? 'FL' : 'FR';
      const r = s < 0 ? 'RL' : 'RR';
      this.side[f] = {
        s,
        upF: cyl(0.036, 8, chrome), upR: cyl(0.036, 8, chrome),
        loF: cyl(0.046, 8, chrome), loR: cyl(0.046, 8, chrome),
        knuckle: cyl(0.045, 8, chrome), stub: cyl(0.03, 8, steel),
        rotor: cyl(0.17, 24, steel), cal: cyl(0.05, 8, this.candy), tie: cyl(0.016, 6, chrome),
        coil: coil(), ...ram(),
      };
      this.side[r] = {
        s,
        lower: cyl(0.05, 8, chrome), upper: cyl(0.042, 8, chrome), upperB: cyl(0.03, 8, chrome),
        stub: cyl(0.03, 8, steel), rotor: cyl(0.16, 24, steel), tube: cyl(0.062, 12, chrome),
        coil: coil(), ...ram(),
      };
    }
    this.axle = cyl(0.062, 12, chrome);
    this.axleTrussL = cyl(0.04, 8, chrome);
    this.axleTrussR = cyl(0.04, 8, chrome);
    // differential: pumpkin on the housing, cover ring with bolts, fill plug, pinion yoke
    this.pump = new THREE.Group();
    const pk = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), chrome);
    pk.scale.set(1, 0.92, 0.78);
    const cover = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.016, 8, 28), steel);
    cover.position.z = -0.14;
    const boltGeos = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const g = new THREE.CylinderGeometry(0.014, 0.014, 0.03, 6);
      g.rotateX(Math.PI / 2);
      g.translate(Math.cos(a) * 0.15, Math.sin(a) * 0.15, -0.155);
      boltGeos.push(g);
    }
    const bolts = new THREE.Mesh(merge(boltGeos), steel);
    const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 8), black);
    plug.rotation.x = Math.PI / 2; plug.position.set(0.07, 0.02, -0.15);
    const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 12), steel);
    yoke.rotation.x = Math.PI / 2; yoke.position.z = 0.2;
    this.pump.add(pk, cover, bolts, plug, yoke);
    this.pump.traverse((o) => { o.frustumCulled = false; });
    this.group.add(this.pump);
    this.panhard = cyl(0.022, 8, chrome);
    this.shaft = cyl(0.04, 12, chrome);
    this.ujA = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), steel);
    this.ujB = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), steel);
    this.group.add(this.ujA, this.ujB);
    this.shaftBand = cyl(0.045, 12, steel);

    this.NP = 72;
    this.bush = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), rubber, this.NP);
    this.bolt = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1), chrome, this.NP);
    for (const im of [this.bush, this.bolt]) { im.frustumCulled = false; im.count = 0; this.group.add(im); }
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
    this._n = 0;
    this.hoseAnchor = {
      FL: P(-0.4, 0.27, fz - 0.25), FR: P(0.4, 0.27, fz - 0.25),
      RL: P(-0.38, 0.29, rz - 0.55), RR: P(0.38, 0.29, rz - 0.55),
    };
  }

  setAccent(color) {
    this.candy.color.set(color);
  }

  camber() {
    const W = this.wheels;
    for (const k of ['FL', 'FR']) {
      const w = W[k];
      const s = k === 'FL' ? -1 : 1;
      const d = this.rest[k][1] - w.position.y;
      const tilt = d < 0 ? Math.min(-d, 0.35) * 0.5 : -Math.min(d, 0.5) * 0.2;
      w.rotation.order = 'ZYX';
      w.rotation.z = s * tilt;
    }
    const L = W.RL.position;
    const R = W.RR.position;
    const a = Math.atan2(R.y - L.y, R.x - L.x);
    for (const k of ['RL', 'RR']) {
      W[k].rotation.order = 'ZYX';
      W[k].rotation.z = a;
    }
  }

  _pivot(p) {
    const i = this._n++;
    if (i >= this.NP) return;
    _s.setScalar(0.06);
    _m.compose(p, _q.identity(), _s);
    this.bush.setMatrixAt(i, _m);
    _q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    _s.set(0.022, 0.2, 0.022);
    _m.compose(p, _q, _s);
    this.bolt.setMatrixAt(i, _m);
  }

  update() {
    this._n = 0;
    const W = this.wheels;
    const fz = this.fz;
    const P = (x, y, z) => new THREE.Vector3(x, y, z);
    const hub = (w, s, inset) => {
      _e.set(0, w.rotation.y, w.rotation.z, 'ZYX');
      return P(-s * inset, 0, 0).applyEuler(_e).add(w.position);
    };
    const off = (w, x, y) => {
      _e.set(0, w.rotation.y, w.rotation.z, 'ZYX');
      return P(x, y, 0).applyEuler(_e).add(w.position);
    };

    // ---------- front ----------
    for (const k of ['FL', 'FR']) {
      const o = this.side[k];
      const s = o.s;
      const w = W[k];
      const up = off(w, -s * 0.14, 0.2);
      const lo = off(w, -s * 0.1, -0.2);
      const wz = this.rest[k][2];
      const uF = P(s * 0.44, 0.5, wz + 0.15);
      const uR = P(s * 0.44, 0.5, wz - 0.15);
      const lF = P(s * 0.34, 0.24, wz + 0.26);
      const lR = P(s * 0.34, 0.24, wz - 0.26);
      link(o.upF, uF, up); link(o.upR, uR, up);
      link(o.loF, lF, lo); link(o.loR, lR, lo);
      link(o.knuckle, up, lo);
      const ax = hub(w, s, 0.13);
      link(o.stub, ax, off(w, 0, 0).setY(w.position.y));
      const rc = hub(w, s, 0.1);
      o.rotor.position.copy(rc);
      _e.set(0, w.rotation.y, w.rotation.z + Math.PI / 2, 'ZYX');
      o.rotor.quaternion.setFromEuler(_e);
      o.rotor.scale.set(1, 0.035, 1);
      o.cal.position.copy(rc).y += 0.12;
      o.cal.quaternion.copy(o.rotor.quaternion);
      o.cal.scale.set(1, 0.09, 1);
      link(o.tie, P(s * 0.1, 0.27, wz - 0.35), off(w, -s * 0.1, -0.05).setZ(wz - 0.2));
      _a.addVectors(lF, lR).multiplyScalar(0.5);
      const perch = _a.clone().lerp(lo, 0.62);
      perch.y += 0.025;
      const top = P(s * 0.52, 0.58, wz);
      this._ram(o, perch, top, this.hoseAnchor[k]);
      this._pivot(uF); this._pivot(uR); this._pivot(lF); this._pivot(lR);
      this._pivot(up); this._pivot(lo);
      this._pivot(top);
    }

    // ---------- rear ----------
    const wl = W.RL.position;
    const wr = W.RR.position;
    const hl = hub(W.RL, -1, 0.1);
    const hr = hub(W.RR, 1, 0.1);
    link(this.axle, hl, hr);
    const mid = _a.addVectors(hl, hr).multiplyScalar(0.5).clone();
    const tilt = Math.atan2(wr.y - wl.y, wr.x - wl.x);
    this.pump.position.copy(mid).z += 0.07;
    this.pump.rotation.z = tilt;
    // pinion angle follows the axle: the nose of the diff points back along the driveshaft
    const yokeW = P(0, 0, 0.27).applyEuler(_e.set(0, 0, tilt)).add(this.pump.position);
    const along = (x) => {
      const t = (x - hl.x) / (hr.x - hl.x);
      return hl.clone().lerp(hr, THREE.MathUtils.clamp(t, 0, 1));
    };
    // axle truss tubes either side of the pumpkin
    link(this.axleTrussL, along(-0.35).setZ(mid.z + 0.07), along(-0.62).setZ(mid.z));
    link(this.axleTrussR, along(0.35).setZ(mid.z + 0.07), along(0.62).setZ(mid.z));
    const rz = this.rz;
    for (const k of ['RL', 'RR']) {
      const o = this.side[k];
      const s = o.s;
      const w = W[k];
      // long lower trailing arm and upper arms: they swing as the body rotates over the planted axle
      const fLo = P(s * 0.5, 0.25, rz + 0.95);
      const fUp = P(s * 0.3, 0.48, rz + 0.7);
      const bLo = along(s * 0.52); bLo.y -= 0.06;
      const bUp = along(s * 0.3); bUp.y += 0.1;
      const bUp2 = along(s * 0.5); bUp2.y += 0.1;
      link(o.lower, fLo, bLo);
      link(o.upper, fUp, bUp);
      link(o.upperB, P(s * 0.46, 0.46, rz + 0.72), bUp2);
      this._pivot(fLo); this._pivot(fUp); this._pivot(bLo); this._pivot(bUp);
      const rc = hub(w, s, 0.1);
      o.rotor.position.copy(rc);
      _e.set(0, 0, w.rotation.z + Math.PI / 2, 'ZYX');
      o.rotor.quaternion.setFromEuler(_e);
      o.rotor.scale.set(1, 0.04, 1);
      link(o.stub, hub(w, s, 0.15), w.position);
      link(o.tube, along(s * 0.28), hub(w, s, 0.1));
      const perch = along(s * 0.6); perch.y += 0.04;
      const top = P(s * 0.6, 0.62, rz + 0.02);
      this._ram(o, perch, top, this.hoseAnchor[k]);
      this._pivot(top);
    }
    const phA = P(-0.45, 0.33, rz + 0.42);
    const phB = along(0.5); phB.z += 0.42; phB.y += 0.02;
    link(this.panhard, phA, phB);
    this._pivot(phA); this._pivot(phB);

    // driveshaft: trans tail (fixed in the frame) to the pinion yoke on the diff
    const tail = P(0, 0.25, -0.38);
    link(this.shaft, tail, yokeW);
    this.ujA.position.copy(tail);
    this.ujB.position.copy(yokeW);
    link(this.shaftBand, _b.lerpVectors(tail, yokeW, 0.46), _c.lerpVectors(tail, yokeW, 0.54));

    this.bush.count = this.bolt.count = Math.min(this._n, this.NP);
    this.bush.instanceMatrix.needsUpdate = true;
    this.bolt.instanceMatrix.needsUpdate = true;
  }

  // Hydraulic cylinder with a chrome coil over it: the barrel sits on the lower perch, the polished
  // rod slides out of it toward the frame, so it visibly stretches as the corner is pumped up.
  _ram(o, perch, top, anchor) {
    link(o.coil, perch, top);
    const len = _d.subVectors(top, perch).length();
    const dir = _a.copy(top).sub(perch).normalize();
    const bl = Math.min(0.5, len * 0.62);
    const barTop = _b.copy(perch).addScaledVector(dir, bl).clone();
    link(o.barrel, perch, barTop);
    link(o.rod, barTop, top);
    link(o.cap, perch, _c.copy(perch).addScaledVector(dir, 0.05));
    const cTop = barTop.clone();
    link(o.collar, cTop, cTop.clone().addScaledVector(dir, 0.035));
    link(o.collar2, cTop.clone().addScaledVector(dir, -0.05), cTop.clone().addScaledVector(dir, -0.02));
    link(o.hose, anchor, perch.clone().addScaledVector(dir, 0.03));
  }
}
