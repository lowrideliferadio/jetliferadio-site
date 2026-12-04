// Visible lowrider suspension: front double A-arms with coil-over cylinders, a rear solid axle on a
// four-link with coil-overs, and a dark X-frame. Everything lives in the car's local space and is
// re-aimed each frame from the four wheel centres, so it flexes with hops, lifts and side lifts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

// Stretch a unit-length (along Y) mesh between two points.
function link(mesh, a, b) {
  _d.subVectors(b, a);
  const len = Math.max(1e-4, _d.length());
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.scale.set(1, len, 1);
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

// A static cylinder between two points, baked into a geometry (for the frame).
function bar(a, b, r, seg = 6) {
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

function box(cx, cy, cz, sx, sy, sz) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(cx, cy, cz);
  return g;
}

export class Undercarriage {
  constructor(root, meta, wheels, accent = '#0a2fa8') {
    this.wheels = wheels;
    this.rest = {};
    for (const k of ['FL', 'FR', 'RL', 'RR']) this.rest[k] = meta.wheels[k].position.slice();
    this.group = new THREE.Group();
    this.group.name = 'undercarriage';
    root.add(this.group);

    const chrome = new THREE.MeshStandardMaterial({ color: '#f3f5fa', metalness: 1, roughness: 0.07, envMapIntensity: 2.4 });
    const steel = new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.22, envMapIntensity: 1.8 });
    const black = new THREE.MeshStandardMaterial({ color: '#0d0d10', metalness: 0.5, roughness: 0.55, envMapIntensity: 0.8 });
    const rubber = new THREE.MeshStandardMaterial({ color: '#08080a', metalness: 0, roughness: 0.9 });
    this.candy = new THREE.MeshPhysicalMaterial({ color: accent, metalness: 0.55, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 2 });
    this.mats = { chrome, steel, black, rubber };

    // --- static frame: rails, X-member, cross members, spring towers and bracket plates ---
    const P = (x, y, z) => new THREE.Vector3(x, y, z);
    const fz = meta.wheels.FL.position[2];
    const rz = meta.wheels.RL.position[2];
    this.fz = fz;
    this.rz = rz;
    const fr = [];
    for (const s of [-1, 1]) {
      fr.push(bar(P(s * 0.44, 0.3, rz - 0.75), P(s * 0.44, 0.3, fz + 0.5), 0.05, 8));
      fr.push(bar(P(s * 0.44, 0.3, 0.7), P(0, 0.3, -0.05), 0.04, 6)); // X-member front legs
      fr.push(bar(P(s * 0.44, 0.3, -0.8), P(0, 0.3, -0.05), 0.04, 6)); // X-member rear legs
      fr.push(box(s * 0.52, 0.31, fz, 0.2, 0.05, 0.4)); // front spring tower plate
      fr.push(box(s * 0.58, 0.34, rz, 0.3, 0.05, 0.3)); // rear spring seat
    }
    fr.push(bar(P(-0.44, 0.3, fz + 0.45), P(0.44, 0.3, fz + 0.45), 0.045, 6));
    fr.push(bar(P(-0.44, 0.3, fz - 0.45), P(0.44, 0.3, fz - 0.45), 0.045, 6));
    fr.push(bar(P(-0.44, 0.3, rz + 0.62), P(0.44, 0.3, rz + 0.62), 0.045, 6));
    fr.push(bar(P(-0.44, 0.3, rz - 0.6), P(0.44, 0.3, rz - 0.6), 0.04, 6));
    const frame = new THREE.Mesh(mergeGeometries(fr.map((g) => (g.index ? g.toNonIndexed() : g))), black);
    frame.name = 'frame';
    this.group.add(frame);

    // --- dynamic parts ---
    const cyl = (r, seg, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, seg, 1), mat);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    const coilGeo = helix(0.085, 7, 0.016);
    const coil = () => {
      const m = new THREE.Mesh(coilGeo, chrome);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    this.side = {};
    for (const s of [-1, 1]) {
      const f = s < 0 ? 'FL' : 'FR';
      const r = s < 0 ? 'RL' : 'RR';
      this.side[f] = {
        s,
        upF: cyl(0.036, 6, this.candy), upR: cyl(0.036, 6, this.candy),
        loF: cyl(0.045, 6, this.candy), loR: cyl(0.045, 6, this.candy),
        knuckle: cyl(0.04, 6, steel), stub: cyl(0.03, 6, steel),
        rotor: cyl(0.17, 20, black), cal: cyl(0.045, 6, steel),
        coil: coil(), body: cyl(0.055, 12, chrome), rod: cyl(0.03, 8, steel),
      };
      this.side[r] = {
        s,
        lower: cyl(0.042, 6, this.candy), upper: cyl(0.036, 6, this.candy),
        stub: cyl(0.03, 6, steel), rotor: cyl(0.16, 20, black),
        coil: coil(), body: cyl(0.055, 12, chrome), rod: cyl(0.03, 8, steel),
      };
    }
    this.axle = cyl(0.06, 10, this.candy);
    this.pumpkin = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), chrome);
    this.pumpkin.scale.set(1, 0.92, 0.78);
    this.pumpkin.frustumCulled = false;
    this.group.add(this.pumpkin);
    this.panhard = cyl(0.02, 6, black);

    // pivot bushings (rubber ball + chrome through-bolt), one instanced draw each
    this.NP = 40;
    this.bush = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), rubber, this.NP);
    this.bolt = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1), chrome, this.NP);
    for (const im of [this.bush, this.bolt]) { im.frustumCulled = false; im.count = 0; this.group.add(im); }
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    this._n = 0;
  }

  setAccent(color) {
    this.candy.color.set(color);
  }

  // Wheel camber about the car's forward axis: tucked top-in when the body is low, leaning
  // out as it rises, and tied to the axle's tilt at the back.
  camber() {
    const W = this.wheels;
    for (const k of ['FL', 'FR']) {
      const w = W[k];
      const s = k === 'FL' ? -1 : 1;
      const d = this.rest[k][1] - w.position.y; // + = wheel hangs below its design height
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

  _pivot(p, axis = 0) {
    const i = this._n++;
    if (i >= this.NP) return;
    _q.identity();
    if (axis === 2) _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    _s.setScalar(0.065);
    _m.compose(p, _q.identity(), _s);
    this.bush.setMatrixAt(i, _m);
    // bolt runs along X (arm pivot axis seen from the side), slightly proud of the bushing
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
      // point on the wheel axle, inboard of the wheel centre, following steer + camber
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
      const up = off(w, -s * 0.14, 0.2); // upper ball joint
      const lo = off(w, -s * 0.1, -0.2); // lower ball joint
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
      // brake rotor just inside the wheel, follows steer
      const rc = hub(w, s, 0.1);
      o.rotor.position.copy(rc);
      _e.set(0, w.rotation.y, w.rotation.z + Math.PI / 2, 'ZYX');
      o.rotor.quaternion.setFromEuler(_e);
      o.rotor.scale.set(1, 0.035, 1);
      o.cal.position.copy(rc).y += 0.12;
      o.cal.quaternion.copy(o.rotor.quaternion);
      o.cal.scale.set(1, 0.09, 1);
      // coil-over: lower arm perch -> frame tower
      _a.addVectors(lF, lR).multiplyScalar(0.5);
      const perch = _a.clone().lerp(lo, 0.62);
      perch.y += 0.025;
      const top = P(s * 0.52, 0.58, wz);
      this._coilOver(o, perch, top);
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
    this.pumpkin.position.copy(mid).z += 0.07;
    this.pumpkin.rotation.z = Math.atan2(wr.y - wl.y, wr.x - wl.x);
    const along = (x) => {
      const t = (x - hl.x) / (hr.x - hl.x);
      return hl.clone().lerp(hr, THREE.MathUtils.clamp(t, 0, 1));
    };
    const rz = this.rz;
    for (const k of ['RL', 'RR']) {
      const o = this.side[k];
      const s = o.s;
      const w = W[k];
      const fLo = P(s * 0.5, 0.25, rz + 0.95);
      const fUp = P(s * 0.3, 0.48, rz + 0.7);
      const bLo = along(s * 0.52); bLo.y -= 0.06;
      const bUp = along(s * 0.3); bUp.y += 0.1;
      link(o.lower, fLo, bLo);
      link(o.upper, fUp, bUp);
      this._pivot(fLo); this._pivot(fUp); this._pivot(bLo); this._pivot(bUp);
      const rc = hub(w, s, 0.1);
      o.rotor.position.copy(rc);
      _e.set(0, 0, w.rotation.z + Math.PI / 2, 'ZYX');
      o.rotor.quaternion.setFromEuler(_e);
      o.rotor.scale.set(1, 0.04, 1);
      link(o.stub, hub(w, s, 0.15), w.position);
      const perch = along(s * 0.6); perch.y += 0.04;
      const top = P(s * 0.6, 0.6, rz + 0.02);
      this._coilOver(o, perch, top);
      this._pivot(top);
    }
    // panhard bar: left frame to right axle bracket
    const phA = P(-0.45, 0.33, rz + 0.42);
    const phB = along(0.5); phB.z += 0.42; phB.y += 0.02;
    link(this.panhard, phA, phB);
    this._pivot(phA); this._pivot(phB);

    this.bush.count = this.bolt.count = Math.min(this._n, this.NP);
    this.bush.instanceMatrix.needsUpdate = true;
    this.bolt.instanceMatrix.needsUpdate = true;
  }

  // Chrome coil spring wrapped around a cylinder; the cylinder body stays on the lower perch
  // and the polished rod slides from the frame.
  _coilOver(o, perch, top) {
    link(o.coil, perch, top);
    _b.lerpVectors(perch, top, 0.5);
    link(o.body, perch, _b);
    link(o.rod, top, perch);
  }
}
