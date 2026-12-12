// Real lowrider suspension, all rigid parts (nothing is ever stretched or scaled):
//  front - double wishbone: lower and upper A-arms swing on fixed frame pivots and meet a rigid knuckle
//          at ball joints; the wheel rides on the knuckle's spindle. The hydraulic cylinder sits where
//          the coil spring was, from a perch on the lower arm up to the frame's spring pocket, with a
//          short cut coil around it. The cylinder is a barrel and a rod that telescope inside the stroke.
//  rear  - solid axle on upper and lower trailing arms (rigid, pivoting on frame mounts), cylinders
//          from axle perches up into the trunk cups, and a driveshaft with a slip yoke and U-joints.
// Wheel travel is clamped in vehicle.js to real hydraulic numbers; this file only poses the parts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Coil } from './undercarriage.js';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// A cylinder geometry baked between two points (no node scaling).
function tube(a, b, r, seg = 10, r2 = r) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(1e-4, d.length());
  const g = new THREE.CylinderGeometry(r2, r, len, seg, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.multiplyScalar(1 / len)));
  g.translate(a.x, a.y, a.z);
  return g;
}
function ball(p, r, seg = 10) { const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 3)); g.translate(p.x, p.y, p.z); return g; }
function box(p, sx, sy, sz) { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(p.x, p.y, p.z); return g; }
const clean = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal'].includes(k)) n.deleteAttribute(k); return n; };

function meshOf(parent, geos, mat) {
  const m = new THREE.Mesh(mergeGeometries(geos.map(clean)), mat);
  m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
  parent.add(m);
  return m;
}

// Telescoping hydraulic cylinder: the barrel (gland nut, hose fitting, bottom eye) rides on the lower
// mount; the polished rod (top eye) hangs from the upper mount and slides in and out of the barrel.
class Ram {
  constructor(parent, mats, { barrelR, rodR, len }) {
    this.len = len;
    const { chrome, steel, black } = mats;
    this.barrel = new THREE.Group();
    this.rod = new THREE.Group();
    parent.add(this.barrel, this.rod);
    meshOf(this.barrel, [
      tube(V(0, 0.012, 0), V(0, len, 0), barrelR, 16),
      tube(V(0, len - 0.022, 0), V(0, len + 0.004, 0), barrelR * 1.28, 16),
      tube(V(0, 0, 0), V(0, 0.03, 0), barrelR * 1.22, 16),
      tube(V(0, 0.07, 0), V(barrelR * 1.9, 0.07, 0), barrelR * 0.3, 8),
    ], chrome);
    meshOf(this.barrel, [tube(V(-0.022, 0, 0), V(0.022, 0, 0), 0.016, 10)], steel);
    meshOf(this.barrel, [tube(V(0, len * 0.35, 0), V(0, len * 0.35 + 0.006, 0), barrelR * 1.05, 16)], black);
    meshOf(this.rod, [tube(V(0, 0, 0), V(0, -len, 0), rodR, 12), tube(V(0, 0, 0), V(0, -0.03, 0), rodR * 1.6, 12)], chrome);
    meshOf(this.rod, [tube(V(-0.02, 0, 0), V(0.02, 0, 0), 0.015, 10)], steel);
  }
  set(lo, hi) {
    _a.subVectors(hi, lo).normalize();
    _q.setFromUnitVectors(Y, _a);
    this.barrel.position.copy(lo); this.barrel.quaternion.copy(_q);
    this.rod.position.copy(hi); this.rod.quaternion.copy(_q);
    this.length = lo.distanceTo(hi);
  }
}

// Short cut coil hanging from the frame pocket: compresses when the arm comes up, floats free with a gap
// at the bottom when the cylinder pushes the arm down, like a real hydraulic front end.
class CutCoil {
  constructor(parent, mat, R, turns, wire, free) {
    this.coil = new Coil(parent, R, turns, wire, mat);
    this.free = free;
    this.tmp = new THREE.Vector3();
  }
  set(lo, hi) {
    const L = lo.distanceTo(hi);
    const len = Math.max(this.free * 0.45, Math.min(this.free, L));
    this.tmp.subVectors(lo, hi).normalize().multiplyScalar(len).add(hi);
    this.coil.set(this.tmp, hi);
  }
}

// circle-circle intersection in the x/y plane: the point r1 from c1 and r2 from c2 nearest to near
function meet(c1, r1, c2, r2, near, out) {
  const dx = c2.x - c1.x, dy = c2.y - c1.y;
  const d = Math.max(1e-6, Math.hypot(dx, dy));
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const mx = c1.x + (a * dx) / d, my = c1.y + (a * dy) / d;
  const p1x = mx - (h * dy) / d, p1y = my + (h * dx) / d;
  const p2x = mx + (h * dy) / d, p2y = my - (h * dx) / d;
  const d1 = (p1x - near.x) ** 2 + (p1y - near.y) ** 2, d2 = (p2x - near.x) ** 2 + (p2y - near.y) ** 2;
  if (d1 <= d2) out.set(p1x, p1y, out.z); else out.set(p2x, p2y, out.z);
  return out;
}

export class RealSuspension {
  constructor(car) {
    this.car = car;
    const meta = car.meta;
    const mats = car.under.mats;
    const { chrome, steel } = mats;
    const frameMat = car.under.candy;
    this.group = new THREE.Group();
    this.group.name = 'realsuspension';
    car.root.add(this.group);
    this.front = {};
    this.rear = {};
    const W = meta.wheels;
    for (const k of ['FL', 'FR']) {
      const w0 = V(...W[k].position);
      const s = Math.sign(w0.x) || (k === 'FL' ? -1 : 1);
      const ax = Math.abs(w0.x), z = w0.z;
      const LBJ0 = V(s * (ax - 0.13), w0.y - 0.115, z);
      const UBJ0 = V(s * (ax - 0.175), w0.y + 0.15, z);
      const LP = V(s * 0.3, w0.y - 0.085, z);
      const UP = V(s * 0.4, w0.y + 0.205, z);
      const f = { k, s, w0, LBJ0, UBJ0, LP, UP, Ll: Math.hypot(LBJ0.x - LP.x, LBJ0.y - LP.y), Lu: Math.hypot(UBJ0.x - UP.x, UBJ0.y - UP.y), K: LBJ0.distanceTo(UBJ0) };
      f.phi0L = Math.atan2(LBJ0.y - LP.y, s * (LBJ0.x - LP.x));
      f.phi0U = Math.atan2(UBJ0.y - UP.y, s * (UBJ0.x - UP.x));
      f.kn0 = Math.atan2(UBJ0.y - LBJ0.y, UBJ0.x - LBJ0.x);
      // lower A-arm: two legs from the pivot shaft to the ball joint, a cross brace, the cylinder perch cup
      const lower = new THREE.Group(); lower.position.copy(LP); this.group.add(lower);
      const lb = LBJ0.clone().sub(LP);
      const perchT = 0.58;
      const perch = lb.clone().multiplyScalar(perchT);
      meshOf(lower, [
        tube(V(0, 0, 0.15), lb, 0.017, 8), tube(V(0, 0, -0.13), lb, 0.017, 8),
        tube(V(0, 0, 0.15).lerp(lb, 0.45), V(0, 0, -0.13).lerp(lb, 0.45), 0.012, 8),
        tube(V(0, -0.02, 0).add(perch), V(0, 0.012, 0).add(perch), 0.072, 18),
      ], chrome);
      meshOf(lower, [
        tube(V(0, 0, 0.19), V(0, 0, 0.11), 0.03, 12), tube(V(0, 0, -0.17), V(0, 0, -0.09), 0.03, 12),
        ball(lb, 0.034, 12), tube(lb.clone().add(V(0, -0.03, 0)), lb.clone().add(V(0, 0.02, 0)), 0.04, 12),
      ], steel);
      // upper A-arm
      const upper = new THREE.Group(); upper.position.copy(UP); this.group.add(upper);
      const ub = UBJ0.clone().sub(UP);
      meshOf(upper, [tube(V(0, 0, 0.11), ub, 0.014, 8), tube(V(0, 0, -0.1), ub, 0.014, 8), tube(V(0, 0, 0.11).lerp(ub, 0.5), V(0, 0, -0.1).lerp(ub, 0.5), 0.01, 8)], chrome);
      meshOf(upper, [tube(V(0, 0, 0.14), V(0, 0, 0.07), 0.024, 10), tube(V(0, 0, -0.13), V(0, 0, -0.06), 0.024, 10), ball(ub, 0.028, 10)], steel);
      // knuckle (upright + spindle + steering arm + caliper bracket), posed about the lower ball joint
      const kn = new THREE.Group(); kn.position.copy(LBJ0); this.group.add(kn);
      const kU = UBJ0.clone().sub(LBJ0), kW = w0.clone().sub(LBJ0);
      meshOf(kn, [
        tube(V(0, 0.02, 0), kU.clone().add(V(0, -0.02, 0)), 0.024, 10, 0.02),
        tube(kW.clone().setX(kW.x * 0.25), kW.clone().setX(kW.x * 0.7), 0.03, 12),
        tube(V(0, 0.08, 0), V(-s * 0.04, 0.06, -0.16), 0.012, 8),
        box(kW.clone().setX(kW.x * 0.2), 0.05, 0.16, 0.1),
      ], steel);
      meshOf(kn, [tube(kW.clone().setX(kW.x * 0.62), kW.clone().setX(kW.x * 0.7), 0.15, 24)], steel);
      meshOf(this.group, [
        box(LP.clone().add(V(0, -0.005, 0.15)), 0.07, 0.07, 0.05), box(LP.clone().add(V(0, -0.005, -0.13)), 0.07, 0.07, 0.05),
        box(UP.clone().add(V(-s * 0.02, 0.02, 0.11)), 0.07, 0.06, 0.04), box(UP.clone().add(V(-s * 0.02, 0.02, -0.1)), 0.07, 0.06, 0.04),
      ], frameMat);
      const range = this._frontPerchRange(f, perchT);
      const Lmin = range.span + 0.12;
      f.perchT = perchT;
      f.top = V(range.restX, range.maxY + Lmin, z);
      meshOf(this.group, [tube(f.top.clone().add(V(0, -0.01, 0)), f.top.clone().add(V(0, 0.07, 0)), 0.085, 18)], frameMat);
      f.ram = new Ram(this.group, mats, { barrelR: 0.032, rodR: 0.017, len: Lmin - 0.03 });
      f.coil = new CutCoil(this.group, chrome, 0.064, 5.5, 0.0115, Lmin * 0.7);
      Object.assign(f, { lower, upper, kn, LBJ: LBJ0.clone(), UBJ: UBJ0.clone(), Wc: w0.clone(), cam: 0, perchW: V(0, 0, 0), stroke: 0 });
      this.front[k] = f;
    }
    // rear: solid axle on trailing arms
    const rl = V(...W.RL.position), rr = V(...W.RR.position);
    this.rz = (rl.z + rr.z) / 2;
    this.rw0 = { RL: rl, RR: rr };
    const rz = this.rz, wy = (rl.y + rr.y) / 2;
    this.axleRest = wy;
    for (const k of ['RL', 'RR']) {
      const s = k === 'RL' ? (Math.sign(rl.x) || -1) : (Math.sign(rr.x) || 1);
      const arm = (pivot, bracket, r, mat) => {
        const g = new THREE.Group(); g.position.copy(pivot); this.group.add(g);
        const d = bracket.clone().sub(pivot);
        meshOf(g, [tube(V(0, 0, 0), d, r, 10), tube(V(-0.03, 0, 0), V(0.03, 0, 0), r * 1.6, 10), tube(d.clone().add(V(-0.03, 0, 0)), d.clone().add(V(0.03, 0, 0)), r * 1.6, 10)], mat);
        meshOf(this.group, [box(pivot.clone().add(V(0, 0.03, 0)), 0.06, 0.09, 0.07)], frameMat);
        return { g, pivot, bracket, d0: d.clone(), L: d.length() };
      };
      const lowerA = arm(V(s * 0.5, 0.23, rz + 0.7), V(s * 0.52, wy - 0.085, rz), 0.024, chrome);
      const upperA = arm(V(s * 0.34, 0.44, rz + 0.5), V(s * 0.24, wy + 0.13, rz + 0.03), 0.019, chrome);
      // the cylinder stands on a perch cup on the lower trailing arm, ahead of the axle, and goes up into
      // a cup under the rear floor, so it stays out of sight inside the body
      const PT = 0.62;
      const perchL = lowerA.d0.clone().multiplyScalar(PT).add(V(0, 0.035, 0));
      const perch0 = perchL.clone().add(lowerA.pivot);
      const span = PT * (0.26 + 0.24);
      const Lmin = span + 0.1;
      const top = V(perch0.x, perch0.y + PT * 0.26 + Lmin, perch0.z);
      meshOf(this.group, [tube(top.clone().add(V(0, -0.01, 0)), top.clone().add(V(0, 0.06, 0)), 0.09, 18)], frameMat);
      const ram = new Ram(this.group, mats, { barrelR: 0.04, rodR: 0.022, len: Lmin - 0.03 });
      const coil = new CutCoil(this.group, chrome, 0.078, 6, 0.012, Lmin * 0.6);
      const seatG = new THREE.Group(); this.group.add(seatG);
      meshOf(seatG, [tube(V(0, -0.02, 0), V(0, 0.01, 0), 0.08, 18)], chrome);
      meshOf(lowerA.g, [tube(perchL.clone().add(V(0, -0.025, 0)), perchL.clone().add(V(0, 0.005, 0)), 0.08, 18)], chrome);
      seatG.visible = false;
      this.rear[k] = { s, lowerA, upperA, perch0, perchL, top, ram, coil, seat: seatG };
    }
    this.axleG = new THREE.Group(); this.group.add(this.axleG);
    meshOf(this.axleG, [tube(V(rl.x * 0.84, 0, 0), V(rr.x * 0.84, 0, 0), 0.055, 14), ball(V(0, 0, 0.02), 0.17, 18)], chrome);
    this.tail = V(0, 0.26, rz + 1.16);
    this.pin0 = V(0, wy + 0.02, rz + 0.25);
    const shaftLen = this.tail.distanceTo(this.pin0) - 0.12;
    this.shaft = new THREE.Group(); this.group.add(this.shaft);
    meshOf(this.shaft, [tube(V(0, 0, 0), V(0, shaftLen, 0), 0.042, 14), tube(V(0, shaftLen * 0.48, 0), V(0, shaftLen * 0.52, 0), 0.046, 14)], chrome);
    meshOf(this.shaft, [ball(V(0, 0, 0), 0.05, 10)], steel);
    this.slip = new THREE.Group(); this.group.add(this.slip);
    meshOf(this.slip, [tube(V(0, 0, 0), V(0, 0.3, 0), 0.03, 12)], steel);
    meshOf(this.slip, [ball(V(0, 0, 0), 0.05, 10)], steel);
    this.zShift = 0;
    this.trimmed = 0;
  }

  _frontPerchRange(f, t) {
    let maxY = -1e9, minY = 1e9;
    for (let d = -0.26; d <= 0.28; d += 0.02) {
      const sn = Math.max(-0.95, Math.min(0.95, (f.LBJ0.y + d - f.LP.y) / f.Ll));
      const y = f.LP.y + sn * f.Ll * t + 0.012;
      maxY = Math.max(maxY, y); minY = Math.min(minY, y);
    }
    return { maxY, minY, span: maxY - minY, restX: f.LP.x + (f.LBJ0.x - f.LP.x) * t };
  }

  // The donor chassis model has its trailing arms, driveshaft and the parts around the axle welded to
  // the frame: they would hang still while the axle moves, so cut them out; the rigid rig replaces them.
  trimChassis(frame) {
    const rz = this.rz;
    frame.updateMatrixWorld(true);
    let cut = 0;
    frame.traverse((m) => {
      if (!m.isMesh) return;
      const g = m.geometry, pos = g.attributes.position;
      const idx = g.index ? g.index.array : null;
      const n = idx ? idx.length : pos.count;
      const vi = (i) => (idx ? idx[i] : i);
      const map = new Map(), rep = new Int32Array(pos.count), par = new Int32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const key = pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' + pos.getZ(i).toFixed(4);
        if (!map.has(key)) map.set(key, i);
        rep[i] = map.get(key); par[i] = i;
      }
      const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
      for (let t = 0; t < n; t += 3) { const a = find(rep[vi(t)]), b = find(rep[vi(t + 1)]), c = find(rep[vi(t + 2)]); par[b] = a; par[find(c)] = find(a); }
      const M = m.matrix.clone();
      for (let p = m.parent; p && p !== frame.parent; p = p.parent) M.premultiply(p.matrix);
      const comps = new Map();
      for (let t = 0; t < n; t += 3) {
        const r = find(rep[vi(t)]);
        let c = comps.get(r);
        if (!c) { c = { tris: [], mn: V(1e9, 1e9, 1e9), mx: V(-1e9, -1e9, -1e9) }; comps.set(r, c); }
        c.tris.push(t);
        for (let q = 0; q < 3; q++) { _b.fromBufferAttribute(pos, vi(t + q)).applyMatrix4(M); c.mn.min(_b); c.mx.max(_b); }
      }
      const drop = new Set();
      for (const c of comps.values()) {
        const ext = c.mx.clone().sub(c.mn);
        const zc = (c.mn.z + c.mx.z) / 2;
        const fore = c.mn.z > rz - 0.12 && c.mx.z < rz + 1.35 && ext.z > 0.5 && ext.x < 0.3 && ext.y < 0.25;
        const nearAxle = Math.abs(zc - rz) < 0.25 && ext.z < 0.4 && c.mx.y < 0.56 && Math.abs(c.mn.x) < 0.5 && Math.abs(c.mx.x) < 0.5 && ext.x < 0.5;
        if (fore || nearAxle) for (const t of c.tris) drop.add(t);
      }
      if (!drop.size) return;
      const keep = [];
      for (let t = 0; t < n; t += 3) if (!drop.has(t)) keep.push(vi(t), vi(t + 1), vi(t + 2));
      g.setIndex(keep);
      cut += drop.size;
    });
    this.trimmed = cut;
    return cut;
  }

  hideAxle() { this.axleG.visible = false; }

  // Pose everything from the wheel positions (car-local). Moves the front wheels in/out and sets their
  // camber from the wishbone geometry, and slides the rear wheels along the trailing-arm arc.
  update(steer) {
    const Wh = this.car.wheels;
    for (const k of ['FL', 'FR']) {
      const f = this.front[k];
      const w = Wh[k];
      const s = f.s;
      const target = w.position.y;
      let d = target - f.w0.y;
      for (let it = 0; it < 4; it++) {
        this._solveFront(f, d);
        const err = target - f.Wc.y;
        d += err;
        if (Math.abs(err) < 0.0005) break;
      }
      const phiL = Math.atan2(f.LBJ.y - f.LP.y, s * (f.LBJ.x - f.LP.x));
      const phiU = Math.atan2(f.UBJ.y - f.UP.y, s * (f.UBJ.x - f.UP.x));
      f.lower.rotation.set(0, 0, s * (phiL - f.phi0L));
      f.upper.rotation.set(0, 0, s * (phiU - f.phi0U));
      f.kn.position.copy(f.LBJ);
      f.kn.rotation.set(0, 0, f.cam);
      w.position.x = f.Wc.x;
      w.position.z = f.w0.z;
      w.rotation.order = 'ZYX';
      w.rotation.z = f.cam;
      w.rotation.y = -steer;
      _a.set((f.LBJ0.x - f.LP.x) * f.perchT, (f.LBJ0.y - f.LP.y) * f.perchT + 0.012, 0);
      f.perchW.copy(_a).applyEuler(f.lower.rotation).add(f.LP);
      f.ram.set(f.perchW, f.top);
      f.coil.set(f.perchW, f.top);
      f.travel = f.w0.y - w.position.y;
    }
    const L = Wh.RL.position, R = Wh.RR.position;
    const axY = (x) => { const t = (x - L.x) / ((R.x - L.x) || 1); return L.y + (R.y - L.y) * THREE.MathUtils.clamp(t, -0.2, 1.2); };
    let zs = 0;
    for (const k of ['RL', 'RR']) {
      const o = this.rear[k];
      zs += this._trail(o.lowerA, axY(o.lowerA.bracket.x) - this.axleRest) / 2;
      this._trail(o.upperA, axY(o.upperA.bracket.x) - this.axleRest);
    }
    this.zShift = zs;
    for (const k of ['RL', 'RR']) {
      const o = this.rear[k];
      Wh[k].position.z = this.rw0[k].z + zs;
      _b.copy(o.perchL).applyQuaternion(o.lowerA.g.quaternion).add(o.lowerA.pivot);
      o.ram.set(_b, o.top);
      o.coil.set(_b, o.top);
      o.seat.position.copy(_b);
    }
    const tilt = Math.atan2(R.y - L.y, R.x - L.x);
    for (const k of ['RL', 'RR']) { Wh[k].rotation.order = 'ZYX'; Wh[k].rotation.z = tilt; Wh[k].rotation.y = 0; }
    this.axleG.position.set((L.x + R.x) / 2, (L.y + R.y) / 2, (L.z + R.z) / 2);
    this.axleG.rotation.set(0, 0, tilt);
    const pin = V(this.pin0.x, this.pin0.y + ((L.y + R.y) / 2 - this.axleRest), this.pin0.z + zs);
    _a.subVectors(this.tail, pin).normalize();
    this.shaft.position.copy(pin); this.shaft.quaternion.setFromUnitVectors(Y, _a);
    this.slip.position.copy(this.tail); this.slip.quaternion.setFromUnitVectors(Y, _a.negate());
    this.slipLen = this.tail.distanceTo(pin);
  }

  _solveFront(f, d) {
    const s = f.s;
    const sn = Math.max(-0.97, Math.min(0.97, (f.LBJ0.y + d - f.LP.y) / f.Ll));
    const phi = Math.asin(sn);
    f.LBJ.set(f.LP.x + s * Math.cos(phi) * f.Ll, f.LP.y + sn * f.Ll, f.LBJ0.z);
    _b.copy(f.UBJ0).sub(f.LBJ0).add(f.LBJ);
    f.UBJ.z = f.LBJ0.z;
    meet(f.UP, f.Lu, f.LBJ, f.K, _b, f.UBJ);
    const kn = Math.atan2(f.UBJ.y - f.LBJ.y, f.UBJ.x - f.LBJ.x);
    f.cam = kn - f.kn0;
    const c = Math.cos(f.cam), si = Math.sin(f.cam);
    const ox = f.w0.x - f.LBJ0.x, oy = f.w0.y - f.LBJ0.y;
    f.Wc.set(f.LBJ.x + ox * c - oy * si, f.LBJ.y + ox * si + oy * c, f.w0.z);
  }

  // Swing a rigid trailing arm about its frame pivot so its axle end rises by dy; returns the fore/aft
  // movement of the axle end along the arc.
  _trail(a, dy) {
    const d0 = a.d0;
    const Lyz = Math.hypot(d0.y, d0.z);
    const ty = Math.max(-Lyz * 0.95, Math.min(Lyz * 0.95, d0.y + dy));
    const tz = -Math.sqrt(Lyz * Lyz - ty * ty);
    _a.set(0, d0.y, d0.z).normalize();
    _b.set(0, ty, tz).normalize();
    a.g.quaternion.setFromUnitVectors(_a, _b);
    return tz - d0.z;
  }
}
