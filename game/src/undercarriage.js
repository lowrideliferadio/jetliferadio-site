// Rear end + rams. The car model brings its own frame, engine, exhaust and front A-arms (animated in
// modelarms.js); this adds only what the model lacks: a chrome rear axle with a differential pumpkin on
// upper/lower trailing arms, a driveshaft, and tight chrome coil springs over chrome hydraulic cylinders
// at all four corners. Everything lives in the car's local space and is re-aimed from the wheel positions.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

function link(mesh, a, b) {
  _d.subVectors(b, a);
  const len = Math.max(1e-4, _d.length());
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(Y, _d.multiplyScalar(1 / len));
}

const keepPN = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; };
const merge = (list) => mergeGeometries(list.map((g) => keepPN(g.index ? g.toNonIndexed() : g)));

// A coil spring whose wire keeps its thickness: the helix is rebuilt between the two seats every frame.
export class Coil {
  constructor(parent, radius, turns, wire, mat) {
    this.R = radius; this.turns = turns; this.wire = wire;
    this.segs = Math.round(turns * 14); this.radial = 6;
    const rings = this.segs + 1;
    this.pos = new Float32Array(rings * this.radial * 3);
    this.nor = new Float32Array(rings * this.radial * 3);
    const idx = [];
    for (let i = 0; i < this.segs; i++) for (let j = 0; j < this.radial; j++) {
      const a = i * this.radial + j, b = i * this.radial + (j + 1) % this.radial;
      const c = (i + 1) * this.radial + j, d = (i + 1) * this.radial + (j + 1) % this.radial;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
    this.u = new THREE.Vector3(); this.v = new THREE.Vector3(); this.dir = new THREE.Vector3();
    this.T = new THREE.Vector3(); this.n0 = new THREE.Vector3(); this.Bi = new THREE.Vector3(); this.N = new THREE.Vector3(); this.p = new THREE.Vector3();
  }

  set(a, b) {
    const { dir, u, v, T, n0, Bi, N, p } = this;
    dir.subVectors(b, a);
    const L = Math.max(1e-3, dir.length());
    dir.multiplyScalar(1 / L);
    u.set(0, 0, 1);
    if (Math.abs(dir.dot(u)) > 0.9) u.set(1, 0, 0);
    u.cross(dir).normalize();
    v.crossVectors(dir, u);
    const R = this.R, w = this.wire;
    for (let i = 0; i <= this.segs; i++) {
      const t = i / this.segs;
      const ang = t * this.turns * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      n0.copy(u).multiplyScalar(ca).addScaledVector(v, sa);
      p.copy(a).addScaledVector(dir, t * L).addScaledVector(n0, R);
      T.copy(dir).multiplyScalar(L).addScaledVector(u, -sa * R * this.turns * Math.PI * 2).addScaledVector(v, ca * R * this.turns * Math.PI * 2).normalize();
      Bi.crossVectors(T, n0).normalize();
      N.crossVectors(Bi, T).normalize();
      for (let j = 0; j < this.radial; j++) {
        const ph = (j / this.radial) * Math.PI * 2;
        const cx = Math.cos(ph), cy = Math.sin(ph);
        const k = (i * this.radial + j) * 3;
        const nx = N.x * cx + Bi.x * cy, ny = N.y * cx + Bi.y * cy, nz = N.z * cx + Bi.z * cy;
        this.nor[k] = nx; this.nor[k + 1] = ny; this.nor[k + 2] = nz;
        this.pos[k] = p.x + nx * w; this.pos[k + 1] = p.y + ny * w; this.pos[k + 2] = p.z + nz * w;
      }
    }
    const g = this.mesh.geometry.attributes;
    g.position.needsUpdate = true; g.normal.needsUpdate = true;
  }
}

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
    this.fz = meta.wheels.FL.position[2];
    const rz = meta.wheels.RL.position[2];
    this.rz = rz;
    const P = (x, y, z) => new THREE.Vector3(x, y, z);

    const cyl = (r, seg, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, seg, 1), mat);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    const ram = (br, rr, cr, coilR) => ({
      barrel: cyl(br, 14, chrome), collar: cyl(cr, 14, steel), collar2: cyl(cr, 14, steel),
      rod: cyl(rr, 10, chrome), cap: cyl(cr * 0.95, 14, steel),
      coil: new Coil(this.group, coilR, 9, 0.0105, chrome),
    });
    this.side = {};
    for (const s of [-1, 1]) {
      const f = s < 0 ? 'FL' : 'FR';
      const r = s < 0 ? 'RL' : 'RR';
      this.side[f] = { s, ...ram(0.03, 0.018, 0.04, 0.062) };
      this.side[r] = {
        s, ...ram(0.045, 0.026, 0.056, 0.075),
        lower: cyl(0.05, 8, chrome), upper: cyl(0.042, 8, chrome), upperB: cyl(0.03, 8, chrome),
        stub: cyl(0.03, 8, steel), rotor: cyl(0.16, 24, steel), tube: cyl(0.062, 12, chrome),
        hose: cyl(0.012, 6, steel),
      };
    }
    this.axle = cyl(0.062, 12, chrome);
    this.axleTrussL = cyl(0.04, 8, chrome);
    this.axleTrussR = cyl(0.04, 8, chrome);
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
    this.group.add(this.pump);
    this.panhard = cyl(0.022, 8, chrome);
    this.shaft = cyl(0.04, 12, chrome);
    this.ujA = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), steel);
    this.ujB = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), steel);
    this.group.add(this.ujA, this.ujB);
    this.shaftBand = cyl(0.045, 12, steel);
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
    this.hoseAnchor = { RL: P(-0.38, 0.29, rz - 0.55), RR: P(0.38, 0.29, rz - 0.55) };
    const fa = meta.frontAnchor ? meta.frontAnchor.z : 1.46;
    this.fa = fa;
    this.frontTop = { FL: P(-0.4, 0.6, fa), FR: P(0.4, 0.6, fa) };
    this.frontSeat = { FL: P(-0.45, 0.28, fa), FR: P(0.45, 0.28, fa) };
    // A car whose model has no front suspension of its own (the Cadillac) gets simple chrome control arms to the hub.
    if (meta.frontArms) {
      this.frontArms = {};
      for (const k of ['FL', 'FR']) this.frontArms[k] = { lower: cyl(0.022, 8, chrome), upper: cyl(0.018, 8, chrome) };
      this.group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
    }
  }

  // The model chassis brings its own rear axle, trailing arms, pump and driveshaft: hide the code-built ones.
  useChassis() {
    const hide = [this.axle, this.axleTrussL, this.axleTrussR, this.pump, this.panhard, this.shaft, this.ujA, this.ujB, this.shaftBand];
    for (const k of ['RL', 'RR']) {
      const o = this.side[k];
      hide.push(o.lower, o.upper, o.upperB, o.tube);
    }
    for (const m of hide) m.visible = false;
  }

  setAccent(color) {
    this.candy.color.set(color);
  }

  // Front wheels hang straight down in the world on a hop, so their camber/steer is set by the car
  // (userData.air); planted wheels get the usual tuck-and-lean camber.
  camber() {
    const W = this.wheels;
    for (const k of ['FL', 'FR']) {
      const w = W[k];
      if (w.userData.air) continue;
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

  update() {
    const W = this.wheels;
    const P = (x, y, z) => new THREE.Vector3(x, y, z);
    const hub = (w, s, inset) => {
      _e.set(0, w.rotation.y, w.rotation.z, 'ZYX');
      return P(-s * inset, 0, 0).applyEuler(_e).add(w.position);
    };

    // ---------- front: coil + cylinder from the model's lower arm seat up to the spring pocket ----------
    for (const k of ['FL', 'FR']) {
      this._ram(this.side[k], this.frontSeat[k], this.frontTop[k], null);
      if (this.frontArms) {
        const s = k === 'FL' ? -1 : 1;
        const h = hub(W[k], s, 0.1);
        link(this.frontArms[k].lower, P(s * 0.3, 0.25, this.fa - 0.02), h.clone().setY(h.y - 0.1));
        link(this.frontArms[k].upper, P(s * 0.32, 0.52, this.fa - 0.02), h.clone().setY(h.y + 0.17));
      }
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
    const yokeW = P(0, 0, 0.27).applyEuler(_e.set(0, 0, tilt)).add(this.pump.position);
    const along = (x) => {
      const t = (x - hl.x) / (hr.x - hl.x);
      return hl.clone().lerp(hr, THREE.MathUtils.clamp(t, 0, 1));
    };
    link(this.axleTrussL, along(-0.35).setZ(mid.z + 0.07), along(-0.62).setZ(mid.z));
    link(this.axleTrussR, along(0.35).setZ(mid.z + 0.07), along(0.62).setZ(mid.z));
    const rz = this.rz;
    for (const k of ['RL', 'RR']) {
      const o = this.side[k];
      const s = o.s;
      const w = W[k];
      const fLo = P(s * 0.5, 0.25, rz + 0.95);
      const fUp = P(s * 0.3, 0.48, rz + 0.7);
      const bLo = along(s * 0.52); bLo.y -= 0.06;
      const bUp = along(s * 0.3); bUp.y += 0.1;
      const bUp2 = along(s * 0.5); bUp2.y += 0.1;
      link(o.lower, fLo, bLo);
      link(o.upper, fUp, bUp);
      link(o.upperB, P(s * 0.46, 0.46, rz + 0.72), bUp2);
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
    }
    const phA = P(-0.45, 0.33, rz + 0.42);
    const phB = along(0.5); phB.z += 0.42; phB.y += 0.02;
    link(this.panhard, phA, phB);

    const tail = P(0, 0.25, -0.38);
    link(this.shaft, tail, yokeW);
    this.ujA.position.copy(tail);
    this.ujB.position.copy(yokeW);
    link(this.shaftBand, new THREE.Vector3().lerpVectors(tail, yokeW, 0.46), new THREE.Vector3().lerpVectors(tail, yokeW, 0.54));
  }

  // Tight chrome coil over a chrome hydraulic cylinder: the barrel stays on the lower seat, the polished
  // rod slides out toward the frame pocket, and the coil's wire keeps its thickness as it stretches.
  _ram(o, perch, top, anchor) {
    const len = _d.subVectors(top, perch).length();
    const dir = new THREE.Vector3().subVectors(top, perch).normalize();
    o.coil.set(perch, top);
    const bl = Math.min(0.5, len * 0.55);
    const barTop = perch.clone().addScaledVector(dir, bl);
    link(o.barrel, perch, barTop);
    link(o.rod, barTop, top);
    link(o.cap, perch, perch.clone().addScaledVector(dir, 0.04));
    link(o.collar, barTop, barTop.clone().addScaledVector(dir, 0.03));
    link(o.collar2, barTop.clone().addScaledVector(dir, -0.045), barTop.clone().addScaledVector(dir, -0.015));
    if (anchor && o.hose) link(o.hose, anchor, perch.clone().addScaledVector(dir, 0.03));
  }
}
