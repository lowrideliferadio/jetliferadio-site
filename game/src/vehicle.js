import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Undercarriage } from './undercarriage.js';

const MASS = 1480;
const STIFF = 36000;
const DAMP = 4200;
const REST = 0.36;
const SAG = (MASS * 9.81) / (4 * STIFF);
const EXT_MIN = -0.18;
const EXT_MAX = 0.48;
export const PAINTS = {
  blue: { color: '#0a2fa8', sheen: '#6ab8ff' }, // deep candy blue, the default
  red: { color: '#a3000c', sheen: '#ff4040' }, // Ernie's '62 SS comes bright red
  purple: { color: '#42145f', sheen: '#e090ff' },
  green: { color: '#0b4a32', sheen: '#5dffc0' },
};
const KEYS = ['FL', 'FR', 'RL', 'RR'];

const GROUND = 1;
const CHASSIS = 2;

function flakeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d', { willReadFrequently: true });
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const n = Math.random();
      const flake = n > 0.82;
      const jx = flake ? (Math.random() - 0.5) * 170 : (Math.random() - 0.5) * 18;
      const jy = flake ? (Math.random() - 0.5) * 170 : (Math.random() - 0.5) * 18;
      img.data[i] = 128 + jx;
      img.data[i + 1] = 128 + jy;
      img.data[i + 2] = flake ? 210 : 250;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(22, 22);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function paintMaterial(src, spec, flake) {
  const color = new THREE.Color(spec.color);
  const m = new THREE.MeshPhysicalMaterial({
    name: 'UpCar_M1',
    normalMap: src && src.normalMap,
    normalScale: src && src.normalScale ? src.normalScale.clone() : new THREE.Vector2(0.65, 0.65),
    color,
    metalness: 0.86,
    roughness: 0.18,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    sheen: 0.62,
    sheenRoughness: 0.22,
    sheenColor: new THREE.Color(spec.sheen),
    iridescence: 0.22,
    iridescenceIOR: 1.45,
    envMapIntensity: 2.15,
    clearcoatNormalMap: flake,
    clearcoatNormalScale: new THREE.Vector2(0.72, 0.72),
  });
  m.userData.paint = true;
  return m;
}

function chromeMaterial(src) {
  return new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map,
    normalMap: src.normalMap,
    roughnessMap: src.roughnessMap,
    metalnessMap: src.metalnessMap,
    color: '#f5f7f8',
    metalness: 1,
    roughness: 0.07,
    envMapIntensity: 2.6,
    clearcoat: 0.4,
    clearcoatRoughness: 0.04,
  });
}

function goldMaterial(src) {
  return new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: '#ffd27a',
    metalness: 1,
    roughness: 0.1,
    envMapIntensity: 2.4,
  });
}

function tuneMaterial(mat) {
  const name = mat.name || '';
  if (name === 'Glass') {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.roughness = 0.02;
    mat.metalness = 0.2;
    mat.envMapIntensity = 2.3;
    mat.opacity = 0.42;
    mat.color.set('#0a1218');
  } else if (name === 'Rubber') {
    mat.envMapIntensity = 0.6;
  } else if (name === 'Whitewall') {
    mat.envMapIntensity = 0.7;
  } else if (name === 'Interior' || name === 'Carpet') {
    mat.envMapIntensity = 0.55;
  } else if (name === 'RedLens') {
    mat.emissive = new THREE.Color('#ff1a1a');
    mat.emissiveIntensity = 0.12;
    mat.envMapIntensity = 1.6;
  } else if (name === 'HeadLamp') {
    mat.transparent = false;
    mat.emissive = new THREE.Color('#fff1c4');
    mat.emissiveIntensity = 0.35;
  } else if (name.includes('Window')) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.roughness = 0.02;
    mat.metalness = 0.35;
    mat.envMapIntensity = 2.3;
    mat.opacity = 0.72;
    mat.color.set('#071018');
  } else if (name.includes('wheel')) {
    mat.envMapIntensity = 1.35;
    mat.metalness = Math.max(mat.metalness ?? 0.4, 0.75);
    mat.roughness = Math.min(mat.roughness ?? 0.5, 0.32);
  } else if (name.includes('Indoor')) {
    mat.envMapIntensity = 0.55;
  }
  return mat;
}

function dressWheel(wheel, radius) {
  const chrome = new THREE.MeshPhysicalMaterial({
    color: '#f2f4f6', metalness: 1, roughness: 0.12, envMapIntensity: 2.4,
  });
  const wall = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.74, 0.034, 8, 32),
    new THREE.MeshStandardMaterial({ color: '#f6f3ec', roughness: 0.5, metalness: 0 })
  );
  wall.rotation.y = Math.PI / 2;
  wall.position.x = radius * 0.16;
  wall.castShadow = false;
  wheel.add(wall);
  const spokeGeo = new THREE.CylinderGeometry(0.007, 0.007, radius * 0.7, 5);
  const up = new THREE.Vector3(0, 1, 0);
  const parts = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const dir = new THREE.Vector3(0, Math.sin(a), Math.cos(a));
    const g = spokeGeo.clone();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    const p = dir.clone().multiplyScalar(radius * 0.36);
    g.translate(radius * 0.14, p.y, p.z);
    parts.push(g);
  }
  const spokes = new THREE.Mesh(mergeGeometries(parts), chrome);
  spokes.castShadow = false;
  wheel.add(spokes);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.12, 12, 10), chrome);
  cap.scale.x = 0.45;
  cap.position.x = radius * 0.2;
  wheel.add(cap);
}

export class Lowrider {
  constructor(gltf, meta, physics) {
    this.meta = meta;
    this.physics = physics;
    this.radius = meta.wheelRadius;
    this.flake = flakeTexture();
    this.corners = {};
    for (const k of KEYS) {
      this.corners[k] = { ext: -0.14, vel: 0, target: -0.14, prev: REST, spin: 0 };
    }
    this.steer = 0;
    this.throttle = 0;
    this.charge = 0;
    this.sinceHop = 10;
    this.threeT = 0;
    this.speed = 0;
    this.groundedCount = 0;
    this.throttleOut = 0;
    this.hopInches = 0;
    this.liveInches = 0;
    this.restNose = null;
    this.wheelLift = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this._lastSide = '';
    this._sideAt = 0;

    this.root = new THREE.Group();
    this.root.name = 'car';
    const srcBody = gltf.scene.getObjectByName('Body');
    this.bodyMesh = srcBody;
    this.wheels = {};
    this.root.add(srcBody);
    let paintSrc = null;
    srcBody.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const name = o.material && o.material.name || '';
      if (name.includes('UpCar') || name === 'Paint') paintSrc = o.material;
      else if (name.includes('Chrome') || name.includes('FrontChromes')) o.material = chromeMaterial(o.material);
      else if (name === 'Gold') o.material = goldMaterial(o.material);
      else tuneMaterial(o.material);
      if (name === 'Glass' || name === 'Interior' || name === 'Carpet') o.castShadow = false;
    });
    this.paintSrc = paintSrc;
    this.paintId = 'blue';
    if (paintSrc) {
      const hero = paintMaterial(paintSrc, PAINTS.blue, this.flake);
      srcBody.traverse((o) => {
        if (o.isMesh && o.material && ((o.material.name || '').includes('UpCar') || o.material.name === 'Paint')) o.material = hero;
      });
      this.heroPaint = hero;
    }

    for (const k of KEYS) {
      const w = gltf.scene.getObjectByName('wheel_' + k) || gltf.scene.getObjectByName('Wheel' + k);
      const p = meta.wheels[k].position;
      w.position.set(p[0], p[1], p[2]);
      w.rotation.order = 'YXZ';
      w.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material && o.material.name === 'Gold') o.material = goldMaterial(o.material);
        else if (o.material && o.material.name === 'Chrome') o.material = chromeMaterial(o.material);
        else tuneMaterial(o.material);
      });
      // The '62 SS ships its own gold wire wheels and whitewalls; only the old car needed stand-ins.
      if (!meta.realWheels) dressWheel(w, this.radius);
      this.wheels[k] = w;
      this.root.add(w);
    }

    this.under = new Undercarriage(this.root, meta, this.wheels, PAINTS.blue.color);
    this._buildBody();
    this._buildLamps();
    this._v = {
      up: new CANNON.Vec3(),
      forward: new CANNON.Vec3(),
      right: new CANNON.Vec3(),
      attach: new CANNON.Vec3(),
      from: new CANNON.Vec3(),
      to: new CANNON.Vec3(),
      hit: new CANNON.Vec3(),
      force: new CANNON.Vec3(),
      vel: new CANNON.Vec3(),
      tmp: new CANNON.Vec3(),
      rel: new CANNON.Vec3(),
      ray: new CANNON.RaycastResult(),
      nose: new THREE.Vector3(),
      axle: new THREE.Vector3(),
      local: new THREE.Vector3(),
    };
    this.contacts = {};
  }

  _buildBody() {
    const b = this.meta.bounds;
    const hx = (b.max[0] - b.min[0]) * 0.46;
    const hy = (b.max[1] - b.min[1]) * 0.28;
    const hz = (b.max[2] - b.min[2]) * 0.46;
    const cx = (b.max[0] + b.min[0]) / 2;
    const cz = (b.max[2] + b.min[2]) / 2;
    const bottom = b.min[1] + 0.02;
    const cy = bottom + hy;
    this.chassis = new CANNON.Body({
      mass: MASS,
      linearDamping: 0.045,
      angularDamping: 0.18,
      allowSleep: false,
      collisionFilterGroup: CHASSIS,
      collisionFilterMask: GROUND,
    });
    this.chassis.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)), new CANNON.Vec3(cx, cy, cz));
    this.chassis.position.set(-8, 0.08, 17);
    this.chassis.quaternion.setFromEuler(0, Math.PI / 2, 0);
    this.physics.addBody(this.chassis);
  }

  _buildLamps() {
    const b = this.meta.bounds;
    const head = this.meta.lamps && this.meta.lamps.head;
    const real = !!head;
    const z = real ? head[2] : b.max[2] - 0.12;
    const y = real ? head[1] : 0.64;
    const x = real ? head[0] : 0.70;
    // Real lamp glass on the model: glow its own lens materials instead of adding bulbs.
    this.lensMats = { head: [], tail: [] };
    if (real) {
      const box = new THREE.Box3();
      this.bodyMesh.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        if (o.material.name === 'HeadLamp') {
          if (!this.lensMats.head.includes(o.material)) this.lensMats.head.push(o.material);
        } else if (o.material.name === 'RedLens') {
          // Only the rear lenses glow at night; the hood/brand reds stay paint-like.
          o.geometry.computeBoundingBox();
          o.updateWorldMatrix(true, false);
          box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
          if (box.getCenter(new THREE.Vector3()).z < b.min[2] + 0.9) {
            o.material = o.material.clone();
            this.lensMats.tail.push(o.material);
          }
        }
      });
    }
    this.lamps = [];
    this.spots = [];
    for (const s of [-1, 1]) {
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 16, 12),
        new THREE.MeshPhysicalMaterial({
          color: '#fff4d2',
          emissive: '#fff1c4',
          emissiveIntensity: 0.4,
          roughness: 0.15,
          transmission: 0.2,
          thickness: 0.05,
        })
      );
      bulb.position.set(s * x, y, z);
      bulb.castShadow = false;
      bulb.visible = !real;
      this.bodyMesh.add(bulb);
      const spot = new THREE.SpotLight('#fff4dd', 0, 30, 0.55, 0.45, 1.1);
      spot.position.set(s * x, y, z + 0.1);
      spot.target.position.set(s * x * 0.3, 0.2, z + 8);
      this.bodyMesh.add(spot);
      this.bodyMesh.add(spot.target);
      this.lamps.push(bulb);
      this.spots.push(spot);
    }
    const tailMat = new THREE.MeshStandardMaterial({ color: '#3a0000', emissive: '#ff1a1a', emissiveIntensity: 0.35 });
    for (const s of (real ? [] : [-1, 1])) {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.04), tailMat);
      tail.position.set(s * 0.72, 0.7, b.min[2] + 0.04);
      this.bodyMesh.add(tail);
    }
  }

  setPaint(id) {
    const spec = PAINTS[id];
    if (!spec || !this.heroPaint) return;
    this.paintId = id;
    this.heroPaint.color.set(spec.color);
    this.heroPaint.sheenColor.set(spec.sheen);
    if (this.under) this.under.setAccent(spec.color);
  }

  setHeadlights(night) {
    for (const s of this.spots) {
      s.visible = night;
      s.intensity = night ? 16 : 0;
    }
    for (const b of this.lamps) b.material.emissiveIntensity = night ? 2.4 : 0.35;
    for (const m of this.lensMats.head) m.emissiveIntensity = night ? 2.2 : 0.35;
    for (const m of this.lensMats.tail) m.emissiveIntensity = night ? 1.6 : 0.12;
  }

  /** Solid candy clones for the curb. Geometry is shared; paint is not. */
  makeParked(tint) {
    const g = new THREE.Group();
    const body = this.bodyMesh.clone(true);
    const drop = [];
    body.traverse((o) => {
      if (o.isLight) drop.push(o);
      if (!o.isMesh) return;
      // Parked cars are scenery: skip the cabin, carpet and engine bay to save the phone.
      const mn = (o.material && o.material.name) || '';
      if (/^(Interior|Carpet|EngineMetal|Accent)/.test(mn)) { o.visible = false; return; }
      o.castShadow = true;
      o.receiveShadow = true;
        if (o.material && o.material.userData && o.material.userData.paint && this.paintSrc) {
          const spec = typeof tint === 'string' ? { color: tint, sheen: '#ffe4ea' } : tint;
          o.material = paintMaterial(this.paintSrc, spec, this.flake);
        }
    });
    for (const light of drop) {
      if (light.target && light.target.parent) light.target.parent.remove(light.target);
      if (light.parent) light.parent.remove(light);
    }
    body.position.y = -0.16;
    g.add(body);
    for (const k of KEYS) {
      const w = this.wheels[k].clone(true);
      const p = this.meta.wheels[k].position;
      w.position.set(p[0], p[1], p[2]);
      w.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.add(w);
    }
    return g;
  }

  reset(x, z, yaw) {
    this.chassis.position.set(x, 0.25, z);
    this.chassis.velocity.set(0, 0, 0);
    this.chassis.angularVelocity.set(0, 0, 0);
    this.chassis.quaternion.setFromEuler(0, yaw, 0);
    for (const k of KEYS) {
      const c = this.corners[k];
      c.ext = -0.14; c.vel = 0; c.target = -0.14;
    }
    this.charge = 0;
    this.hopInches = 0;
    this.restNose = null;
  }

  prePhysics(dt, input, mode) {
    const title = mode === 'title';
    if (title) this._parade(performance.now() * 0.001);
    else this._controls(dt, input);
    this._rams(dt);
    if (!title) this._drive(dt, input);
    else this._drive(dt, { throttle: 0, brake: 0.2, steer: 0, reverse: false });
  }

  _parade(t) {
    const s = Math.sin(t * 0.55);
    const lift = (v) => -0.12 + Math.max(0, v) * 0.06;
    this.corners.FL.target = lift(s);
    this.corners.RL.target = lift(s);
    this.corners.FR.target = lift(-s);
    this.corners.RR.target = lift(-s);
  }

  _controls(dt, input) {
    const now = performance.now() * 0.001;
    let side = '';
    if (input.pump.FL || input.pump.RL || input.pump.L) side = 'L';
    if (input.pump.FR || input.pump.RR || input.pump.R) side = side === 'L' ? '' : 'R';
    const rock = side && side !== this._lastSide && (now - this._sideAt) < 0.6;
    if (side && side !== this._lastSide) { this._lastSide = side; this._sideAt = now; }

    const pump = { FL: false, FR: false, RL: false, RR: false };
    const dump = { FL: false, FR: false, RL: false, RR: false };
    if (input.pump.F) { pump.FL = pump.FR = true; }
    if (input.pump.B) { pump.RL = pump.RR = true; }
    if (input.pump.L) { pump.FL = pump.RL = true; }
    if (input.pump.R) { pump.FR = pump.RR = true; }
    for (const k of KEYS) if (input.pump[k]) pump[k] = true;
    if (input.dumpAll) for (const k of KEYS) dump[k] = true;
    for (const k of KEYS) if (input.dump[k]) dump[k] = true;

    if (input.three) {
      this.threeT = 3.2;
      this.charge = Math.min(1.35, this.charge + 0.25);
      input.three = false;
    }
    if (this.threeT > 0) {
      this.threeT -= dt;
      pump.FR = pump.RL = pump.RR = true;
      dump.FL = true;
      if (this.threeT > 2.85) {
        this.corners.FR.vel += 2.4;
        this.corners.RR.vel += 2.2;
        this.corners.RL.vel += 1.2;
      }
    }

    for (const k of KEYS) {
      const c = this.corners[k];
      if (pump[k]) c.target = EXT_MAX;
      else if (dump[k]) c.target = EXT_MIN;
      if (rock && ((side === 'L' && (k === 'FL' || k === 'RL')) || (side === 'R' && (k === 'FR' || k === 'RR')))) {
        c.vel += 2.8;
      }
    }

    if (input.hop) {
      input.hop = false;
      this.sinceHop = 0;
      this.charge = Math.min(1.35, this.charge + 0.48);
      const power = 1 + this.charge * 0.65;
      for (const k of KEYS) {
        const front = k[0] === 'F';
        this.corners[k].vel += (front ? 3.4 : 1.8) * power;
        this.corners[k].target = Math.min(EXT_MAX, this.corners[k].target + (front ? 0.06 : 0.02));
      }
      this.pendingHop = power;
    } else this.sinceHop += dt;

    if (this.sinceHop > 0.22) this.charge *= Math.exp(-dt * 0.7);
  }

  _rams(dt) {
    for (const k of KEYS) {
      const c = this.corners[k];
      const err = c.target - c.ext;
      c.vel += err * 28 * dt - c.vel * 6.5 * dt;
      c.ext += c.vel * dt;
      const cap = EXT_MAX + this.charge * 0.05;
      if (c.ext > cap) {
        c.ext = cap;
        c.vel *= 0.25;
      } else if (c.ext < EXT_MIN) {
        c.ext = EXT_MIN;
        c.vel *= -0.25;
      }
    }
  }

  _basis() {
    const q = this.chassis.quaternion;
    const v = this._v;
    v.up.set(0, 1, 0);
    q.vmult(v.up, v.up);
    v.forward.set(0, 0, 1);
    q.vmult(v.forward, v.forward);
    v.right.set(1, 0, 0);
    q.vmult(v.right, v.right);
  }

  _drive(dt, input) {
    const body = this.chassis;
    this._basis();
    const v = this._v;
    const speed = body.velocity.dot(v.forward);
    this.speed = speed;
    const maxA = 0.50 / (1 + Math.abs(speed) * 0.04);
    const steerTarget = (input.steer || 0) * maxA;
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 7);
    let throttle = input.throttle || 0;
    let brake = input.brake || 0;
    if (input.reverse) {
      if (speed > 1.1) brake = Math.max(brake, 1);
      else { throttle = -0.72; brake = 0; }
    }
    // Heavy '62 on 13s: the pedal builds slowly, lifts a bit faster.
    this.throttle += (throttle - this.throttle) * Math.min(1, dt * (Math.abs(throttle) > Math.abs(this.throttle) ? 1.7 : 3.5));
    this.throttleOut = this.throttle;

    // Mild yaw damping so a hop doesn't become a spin.
    body.angularVelocity.y += -body.angularVelocity.y * 1.4 * dt;

    const grounded = [];
    for (const k of KEYS) {
      const mount = this.meta.wheels[k].position;
      const c = this.corners[k];
      const restLen = REST + SAG + c.ext;
      v.attach.set(mount[0], mount[1] + REST, mount[2]);
      body.pointToWorldFrame(v.attach, v.from);
      v.to.copy(v.from);
      v.tmp.copy(v.up);
      v.tmp.scale(-1.35, v.tmp);
      v.to.vadd(v.tmp, v.to);
      v.ray.reset();
      const hit = this.physics.raycastClosest(v.from, v.to, { collisionFilterMask: GROUND, skipBackfaces: true }, v.ray);
      let current = 1.2;
      let onGround = false;
      if (hit && v.ray.hasHit) {
        const dist = v.ray.distance;
        current = dist - this.radius;
        if (current < 0.95) onGround = true;
        v.hit.copy(v.ray.hitPointWorld);
      }
      const lenVel = (current - c.prev) / dt;
      c.prev = current;
      let force = 0;
      if (onGround) {
        const compression = restLen - current;
        const dampF = Math.max(-7000, Math.min(7000, -lenVel * DAMP));
        force = compression * STIFF + dampF;
        force = Math.max(-3500, Math.min(11000, force));
        v.force.copy(v.up);
        v.force.scale(force, v.force);
        v.rel.copy(v.hit);
        v.rel.vsub(body.position, v.rel);
        body.applyForce(v.force, v.rel);
      }
      grounded.push({ k, onGround, force: Math.max(0, force), current, hit: onGround ? v.hit.clone() : null });
    }

    if (this.pendingHop) {
      const power = this.pendingHop;
      this.pendingHop = 0;
      // Lift just ahead of the mass center so the nose rises without a backflip.
      v.attach.set(0, 0.2, 0.55);
      body.vectorToWorldFrame(v.attach, v.rel);
      v.force.set(0, 3400 * power, 0);
      body.applyImpulse(v.force, v.rel);
      if (body.velocity.y > 4.2) body.velocity.y = 4.2;
    }
    const av = body.angularVelocity;
    av.x = Math.max(-1.15, Math.min(1.15, av.x));
    av.z = Math.max(-1.15, Math.min(1.15, av.z));
    av.y = Math.max(-1.4, Math.min(1.4, av.y));

    // Tire forces. Done after the rays so normal load is known.
    const slip = Math.min(1, Math.abs(this.steer) * Math.abs(speed) / 14);
    const mu = 1.28 - slip * 0.5;
    for (const gnd of grounded) {
      if (!gnd.onGround) {
        this.contacts[gnd.k] = null;
        continue;
      }
      const front = gnd.k[0] === 'F';
      const steer = front ? this.steer : 0;
      const s = Math.sin(steer);
      const c = Math.cos(steer);
      // Rotate chassis forward by steer around chassis up.
      const fx = v.forward.x * c + v.right.x * s;
      const fy = v.forward.y * c + v.right.y * s;
      const fz = v.forward.z * c + v.right.z * s;
      const rx = v.right.x * c - v.forward.x * s;
      const ry = v.right.y * c - v.forward.y * s;
      const rz = v.right.z * c - v.forward.z * s;

      body.velocity.vsub(body.velocity, v.vel); // zero copy? no, we need point velocity
      const mount = this.meta.wheels[gnd.k].position;
      v.attach.set(mount[0], 0, mount[2]);
      body.pointToWorldFrame(v.attach, v.tmp);
      v.tmp.vsub(body.position, v.tmp);
      body.angularVelocity.cross(v.tmp, v.vel);
      v.vel.vadd(body.velocity, v.vel);
      const vLong = v.vel.x * fx + v.vel.y * fy + v.vel.z * fz;
      const vLat = v.vel.x * rx + v.vel.y * ry + v.vel.z * rz;
      const maxF = mu * (gnd.force + 400);
      let fLat = Math.max(-maxF, Math.min(maxF, -vLat * 4500));
      const driven = !front;
      let fLong = 0;
      if (driven) fLong += this._driveForce(speed) * 0.5;
      if (Math.abs(vLong) > 0.4) fLong += -Math.sign(vLong) * brake * 9000;
      fLong += -vLong * 26;
      const mag = Math.hypot(fLat, fLong);
      if (mag > maxF && mag > 1) { const sc = maxF / mag; fLat *= sc; fLong *= sc; }
      v.force.set(fx * fLong + rx * fLat, fy * fLong + ry * fLat, fz * fLong + rz * fLat);
      v.rel.copy(gnd.hit);
      v.rel.vsub(body.position, v.rel);
      body.applyForce(v.force, v.rel);
      this.corners[gnd.k].spin += (vLong / this.radius) * dt;
      this.contacts[gnd.k] = { point: gnd.hit, steer };
    }
    for (const gnd of grounded) if (!gnd.onGround) this.contacts[gnd.k] = null;
    this.groundedCount = grounded.filter((g) => g.onGround).length;
    this.debugFwd = { x: v.forward.x, y: v.forward.y, z: v.forward.z };
    // Keep a flipped car from staying on its roof.
    if (v.up.y < 0.15) this._upset = (this._upset || 0) + dt;
    else this._upset = 0;
    if (this._upset > 1.4) {
      this.reset(body.position.x, body.position.z, Math.atan2(v.forward.x, v.forward.z));
      this._upset = 0;
    }
  }

  // Engine pull in newtons, shaped like a big-block cruiser: strong off the line, fading toward ~50 mph.
  _driveForce(speed) {
    const t = this.throttle;
    if (t >= 0) return t * 5400 * Math.max(0, 1 - (speed / 25) ** 2);
    return t * 3600 * Math.max(0, 1 - (Math.max(0, -speed) / 7) ** 2);
  }

  postPhysics() {
    const b = this.chassis;
    this.root.position.set(b.position.x, b.position.y, b.position.z);
    this.root.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    this.root.updateMatrixWorld(true);
    const v = this._v;
    this._basis();
    let bestLift = 0;
    for (const k of KEYS) {
      const mount = this.meta.wheels[k].position;
      const c = this.corners[k];
      const contact = this.contacts[k];
      const front = k[0] === 'F';
      if (contact && contact.point) {
        v.axle.set(contact.point.x, contact.point.y + this.radius, contact.point.z);
        // Nudge along chassis up so the tire meets the hit.
        v.axle.x += (v.up.x) * 0;
      } else {
        const hang = REST + 0.34;
        const wx = b.position.x + this._localOff(mount[0], mount[1] + REST - hang, mount[2], 0);
        const wy = b.position.y + this._localOff(mount[0], mount[1] + REST - hang, mount[2], 1);
        const wz = b.position.z + this._localOff(mount[0], mount[1] + REST - hang, mount[2], 2);
        v.axle.set(wx, wy, wz);
      }
      v.local.copy(v.axle);
      this.root.worldToLocal(v.local);
      const w = this.wheels[k];
      w.position.copy(v.local);
      w.rotation.order = 'ZYX';
      w.rotation.y = front ? -this.steer : 0;
      w.rotation.x = c.spin;
      const lift = contact && contact.point ? 0 : Math.max(0, v.axle.y - this.radius);
      // Planted wheels can still be up on a curb. Clearance is axle height minus radius.
      const clearance = v.axle.y - this.radius;
      this.wheelLift[k] = clearance;
      bestLift = Math.max(bestLift, clearance);
    }
    this.under.camber();
    this.under.update();
    v.nose.set(0, 0.55, this.meta.bounds.max[2]);
    this.root.localToWorld(v.nose);
    if (this.restNose == null && Math.abs(b.position.y) < 0.35 && v.up.y > 0.9) this.restNose = v.nose.y;
    const rise = this.restNose == null ? 0 : v.nose.y - this.restNose;
    const inches = v.up.y > 0.45 ? Math.max(0, rise, bestLift) / 0.0254 : 0;
    this.liveInches = inches;
    if (inches > this.hopInches) this.hopInches = inches;
  }

  _localOff(x, y, z, axis) {
    const q = this.chassis.quaternion;
    const v = this._v.tmp;
    v.set(x, y, z);
    const out = q.vmult(v);
    return axis === 0 ? out.x : axis === 1 ? out.y : out.z;
  }
}

export { GROUND, CHASSIS, KEYS };
