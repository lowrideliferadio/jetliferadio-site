import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Undercarriage } from './undercarriage.js';
import { ModelArms } from './modelarms.js';
import { RealSuspension } from './suspension.js';

const MASS = 1480;
const STIFF = 36000;
const DAMP = 4200;
const REST = 0.36;
const SAG = (MASS * 9.81) / (4 * STIFF);
// Real hydraulic travel (wheel relative to body). Front: 8 in cylinders on the lower A-arm give about
// 36 cm at the wheel from laid out to locked up; rear: 10 in cylinders on the axle give about 34 cm.
// Big angles and hop heights come from the whole car launching and pitching, never from the wheels
// dropping away from the body.
const EXT_MIN = -0.17;
const EXT_MAX = 0.18;
const EXT_MAX_REAR = 0.16;
const maxExt = (k) => (k[0] === 'F' ? EXT_MAX : EXT_MAX_REAR);
const DROOP = 0.12; // ray reach past the rest length that still counts as touching the street
const HANG = 0.04;
const RIDE_EXT = -0.14; // normal cruising height // extra hang below full extension when a wheel is in the air
const RAY = REST + SAG + EXT_MAX + DROOP + 0.5;
export const PAINTS = {
  blue: { color: '#0a2fa8', sheen: '#6ab8ff' }, // deep candy blue, the default
  red: { color: '#a3000c', sheen: '#ff4040' }, // Ernie's '62 SS comes bright red
  purple: { color: '#42145f', sheen: '#e090ff' },
  green: { color: '#0b4a32', sheen: '#5dffc0' },
  lightblue: { color: '#7cc6ff', sheen: '#ffffff' }, // the Cadillac's default
};
const KEYS = ['FL', 'FR', 'RL', 'RR'];
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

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
  } else if (name === 'EngineMetal') {
    mat.color.set('#eef2f7');
    mat.metalness = 1;
    mat.roughness = 0.1;
    mat.envMapIntensity = 2.8;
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
      this.corners[k] = { ext: -0.14, vel: 0, target: -0.14, hold: -0.14, prev: REST, spin: 0, lastPump: false, lastDump: false, air: false };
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
    this.batt = 1; // battery bank charge; sustained pumping sags it, rest recharges it
    this.hopT = 0;
    this.hopTotal = 0.62;
    this.hopFront = false;
    this.three = false;
    this.standOn = false;
    this.pitchDeg = 0;
    this.rollDeg = 0;
    this.events = [];
    this.prevVy = 0;
    this.pumpLoad = 0;
    this.dumpKick = 0;
    this.sparkPts = [];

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
    this.paintId = PAINTS[meta.defaultPaint] ? meta.defaultPaint : 'blue';
    if (paintSrc) {
      const hero = paintMaterial(paintSrc, PAINTS[this.paintId], this.flake);
      srcBody.traverse((o) => {
        if (o.isMesh && o.material && ((o.material.name || '').includes('UpCar') || o.material.name === 'Paint')) o.material = hero;
      });
      this.heroPaint = hero;
    }

    if (meta.goldBumpers !== false) this._goldBumpers(srcBody); // the '62's bumpers are gold; the Cadillac keeps its chrome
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

    this.under = new Undercarriage(this.root, meta, this.wheels, PAINTS[this.paintId].color);
    this.arms = new ModelArms(this, chromeMaterial({ name: 'ArmChrome' }));
    // Rigid real suspension replaces the stretched arm/ram drawing: the model's own arm pieces (cut out of
    // the body by ModelArms) and the code-built rams are hidden.
    for (const p of this.arms.pieces) p.mesh.visible = false;
    this.under.group.visible = false;
    this.rig = new RealSuspension(this);
    const tr = meta.trunk;
    this.trunkHinge = tr ? new THREE.Vector3(...tr.hinge) : new THREE.Vector3(0, 0.86, -1.66);
    this.trunkFloor = tr ? tr.floor : 0.5;
    this.trunkZ = tr ? tr.z : -2.3;
    this.danceT = 0; this.danceBeat = 0; this.danceStand = 0; this.dancing = false;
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

  // The Sketchfab lowrider chassis (tools/prepare-chassis.mjs): the frame rides with the body; the rear axle
  // housing follows the rear wheels. The code-built rear axle, trailing arms, pump and driveshaft it replaces
  // are hidden; the rams, coils and front suspension keep their hydraulic motion.
  attachChassis(gltf) {
    const f0 = gltf.scene.getObjectByName('chassis_frame');
    const a0 = gltf.scene.getObjectByName('chassis_axle');
    if (!f0 || !a0) return;
    const frame = f0.clone(true), axle = a0.clone(true); // the same chassis file serves every car
    const fit = this.meta.chassisFit; // longer / wider car than the '62: stretch the frame between the axles, slide the axle back
    if (fit) { frame.scale.set(fit.scaleX, 1, fit.scaleZ); axle.scale.set(fit.scaleX, 1, 1); axle.position.z += fit.axleDz; }
    const tag = (root, mat) => root.traverse((o) => {
      if (!o.isMesh) return;
      o.material = mat; o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
    });
    tag(frame, this.under.candy);
    tag(axle, this.under.mats.chrome);
    this.root.add(frame);
    this.chassisAxle = new THREE.Group();
    this.chassisAxle.name = 'chassis_axle_rig';
    this.chassisAxle.add(axle);
    this.root.add(this.chassisAxle);
    this.chassisPivot = new THREE.Vector3(0, this.meta.wheels.RL.position[1], this.meta.wheels.RL.position[2]);
    this.chassisFrame = frame;
    this.under.useChassis();
    this.rig.trimChassis(frame);
    this.rig.hideAxle();
  }

  _chassisUpdate() {
    const g = this.chassisAxle;
    if (!g) return;
    const L = this.wheels.RL.position, R = this.wheels.RR.position;
    const rest = this.chassisPivot;
    const a = Math.atan2(R.y - L.y, R.x - L.x);
    const dy = (L.y + R.y) / 2 - rest.y, dz = (L.z + R.z) / 2 - rest.z;
    g.rotation.z = a;
    // rotate about the axle centre, then slide with the wheels
    g.position.set(rest.x - (rest.x * Math.cos(a) - rest.y * Math.sin(a)), dy + rest.y - (rest.x * Math.sin(a) + rest.y * Math.cos(a)), dz + rest.z - rest.z);
  }

  // Gold bumpers: split the bumper triangles out of the chrome casting and give them a gold finish.
  _goldBumpers(srcBody) {
    srcBody.updateWorldMatrix(true, true);
    const targets = [];
    srcBody.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'Chrome' && o.name === 'body') targets.push(o); });
    for (const mesh of targets) {
      const g = mesh.geometry;
      const pos = g.attributes.position;
      const idx = g.index ? g.index.array : null;
      const n = idx ? idx.length : pos.count;
      const get = (i) => (idx ? idx[i] : i);
      const keep = [];
      const gold = [];
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let t = 0; t < n; t += 3) {
        const i0 = get(t), i1 = get(t + 1), i2 = get(t + 2);
        a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
        const z = (a.z + b.z + c.z) / 3;
        const y = (a.y + b.y + c.y) / 3;
        const isBumper = y < 0.75 && (z > 2.05 || z < -2.55);
        (isBumper ? gold : keep).push(i0, i1, i2);
      }
      if (!gold.length) continue;
      g.setIndex(keep);
      const g2 = g.clone();
      g2.setIndex(gold);
      const gm = new THREE.Mesh(g2, goldMaterial({ name: 'GoldBumper' }));
      gm.name = 'bumper_gold';
      gm.position.copy(mesh.position); gm.quaternion.copy(mesh.quaternion); gm.scale.copy(mesh.scale);
      gm.castShadow = true; gm.receiveShadow = true;
      mesh.parent.add(gm);
    }
  }

  _buildBody() {
    const b = this.meta.bounds;
    const hx = (b.max[0] - b.min[0]) * 0.46;
    const hy = (b.max[1] - b.min[1]) * 0.28;
    const hz = (b.max[2] - b.min[2]) * 0.46;
    const cx = (b.max[0] + b.min[0]) / 2;
    const cz = (b.max[2] + b.min[2]) / 2;
    // The box sits a few cm above the visible sill: laid out, the frame kisses the street (sparks) but the
    // car's weight stays on the tires, so GAS still drives it. (Resting on the box, the tires had no grip.)
    const bottom = b.min[1] + 0.05;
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
      c.ext = -0.14; c.vel = 0; c.target = -0.14; c.hold = -0.14;
    }
    this.three = false; this.standOn = false; this.hopT = 0; this.batt = 1;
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
    if (input.pump.F) { pump.FL = pump.FR = true; }
    if (input.pump.B) { pump.RL = pump.RR = true; }
    if (input.pump.L) { pump.FL = pump.RL = true; }
    if (input.pump.R) { pump.FR = pump.RR = true; }
    for (const k of KEYS) if (input.pump[k]) pump[k] = true;
    // Each switch toggles like a real switch box: tap it with its corner(s) down and they pump up, tap it
    // again with them already locked up and they drop back to ride height. (Before, a corner stayed up
    // until LAY, so a second tap of the same switch did nothing at all.)
    const GROUP = { F: ['FL', 'FR'], B: ['RL', 'RR'], L: ['FL', 'RL'], R: ['FR', 'RR'], FL: ['FL'], FR: ['FR'], RL: ['RL'], RR: ['RR'] };
    this._pp = this._pp || {};
    this._drop = this._drop || {};
    const dropTo = { FL: false, FR: false, RL: false, RR: false };
    for (const key of Object.keys(GROUP)) {
      const on = !!input.pump[key];
      if (on && !this._pp[key] && GROUP[key].every((k) => this.corners[k].hold >= maxExt(k) - 0.01)) {
        this._drop[key] = true;
        this.events.push({ type: 'dump', v: 1 });
      }
      if (!on) this._drop[key] = false;
      this._pp[key] = on;
      if (this._drop[key]) for (const k of GROUP[key]) dropTo[k] = true;
    }
    for (const k of KEYS) if (dropTo[k]) pump[k] = false;
    const anySwitch = pump.FL || pump.FR || pump.RL || pump.RR;
    // LAY alone drops the whole car (pancake). LAY held with a switch dumps just that corner or side.
    const dump = { FL: false, FR: false, RL: false, RR: false };
    if (input.dumpAll) for (const k of KEYS) dump[k] = !anySwitch || pump[k];
    for (const k of KEYS) if (input.dump[k]) dump[k] = true;
    this.standOn = !!input.stand;
    let hopReq = !!input.hop;
    const standEdge = this.standOn && !this._standPrev;
    this._standPrev = this.standOn;
    let frontReq = !!(input.pump.F || (input.pump.FL && input.pump.FR));
    const backReq = !frontReq && !!(input.pump.B || (input.pump.RL && input.pump.RR));
    this.dancing = !!input.dance;
    if (standEdge) { hopReq = true; this.standKick = true; }
    if (input.dance) {
      // hold DANCE: the car keeps throwing its nose up and slamming it back down in time
      this.danceT -= dt;
      if (this.danceT <= 0) {
        this.danceT = 0.95;
        this.danceBeat++;
        hopReq = true;
        frontReq = this.danceBeat % 2 === 1;
        if (frontReq) this.danceStand = 0.5;
      }
    } else this.danceT = 0;
    if (this.danceStand > 0) this.danceStand -= dt;

    if (input.three) {
      input.three = false;
      this.three = !this.three;
      this.events.push({ type: 'click', v: 1 });
    }
    if (input.dumpAll && !anySwitch) this.three = false;

    // Three wheel: right front wheel high in the air, car leaning hard onto the left side.
    const threeHold = { FL: EXT_MIN, FR: EXT_MAX, RL: EXT_MIN, RR: EXT_MAX_REAR };
    let pumping = 0;
    for (const k of KEYS) {
      const c = this.corners[k];
      if (this.three) c.hold = threeHold[k];
      else if (dropTo[k] && !pump[k]) c.hold = RIDE_EXT;
      else if (pump[k] && !dump[k]) c.hold = maxExt(k);
      else if (dump[k]) c.hold = EXT_MIN;
      c.pumping = pump[k] && !dump[k] && c.ext < c.hold - 0.01;
      if (c.pumping) pumping++;
      // solenoid clicks on every switch edge
      if (pump[k] !== c.lastPump) { this.events.push({ type: 'click', v: pump[k] ? 1 : 0.6 }); c.lastPump = pump[k]; }
      if (dump[k] !== c.lastDump) { this.events.push({ type: 'click', v: 0.8 }); if (dump[k]) this.events.push({ type: 'dump', v: 1 }); c.lastDump = dump[k]; }
      if (rock && ((side === 'L' && (k === 'FL' || k === 'RL')) || (side === 'R' && (k === 'FR' || k === 'RR')))) c.vel += 2.8;
    }
    this.pumpLoad = pumping / 4;

    if (hopReq) {
      input.hop = false;
      this.sinceHop = 0;
      this.charge = Math.min(1.35, this.charge + 0.48);
      const power = 1 + this.charge * 0.65;
      this.hopTotal = this.hopT = 0.62;
      this.hopFront = frontReq || !!this.standKick;
      this.hopBack = !this.hopFront && backReq;
      this.standKick = false;
      if (input.dance) this.charge = 0;
      this.pendingHop = power;
      this.events.push({ type: 'click', v: 1.2 });
    } else this.sinceHop += dt;
    if (this.sinceHop > 0.22) this.charge *= Math.exp(-dt * 0.7);

    // Hop = fire the rams hard for a beat, then snatch them back so the body keeps flying.
    if (this.hopT > 0) {
      this.hopT -= dt;
      const fire = this.hopTotal - this.hopT < 0.15;
      const big = 0.5 + 0.3 * this.charge;
      for (const k of KEYS) {
        const c = this.corners[k];
        const front = k[0] === 'F';
        if (fire) {
          const lift = this.hopFront ? (front ? 1.2 : 0) : this.hopBack ? (front ? 0 : 1.2) : (front ? big + 0.1 : big * 0.8);
          c.target = Math.min(maxExt(k), Math.max(c.hold, -0.05) + lift);
        } else c.target = Math.max(EXT_MIN, c.hold - 0.3); // snatch the rams back so the body keeps flying
      }
    } else for (const k of KEYS) this.corners[k].target = this.corners[k].hold;
    this.dumpKick = KEYS.some((k) => this.corners[k].lastDump) ? 1 : 0;
    // Locked-up stances tip the whole car past the cylinder travel, like the arcade games: front up sits
    // it back on the rear bumper, back up puts the nose down, a side up rolls it 26 degrees onto two wheels.
    const up = (k) => this.corners[k].hold >= maxExt(k) - 0.01;
    const uFL = up('FL'), uFR = up('FR'), uRL = up('RL'), uRR = up('RR');
    this.tipRoll = this.three ? null : (uFL && uRL && !uFR && !uRR) ? -0.46 : (uFR && uRR && !uFL && !uRL) ? 0.46 : null;
    this.tipPitch = (uFL && uFR && !uRL && !uRR) ? 0.42 : (uRL && uRR && !uFL && !uFR) ? -0.26 : null;
  }

  // Flow-limited rams: the pump can only push so much oil per second (the battery bank sags under
  // load), the valve opens fast to dump, and hop fire opens everything wide.
  _rams(dt) {
    const fire = this.hopT > 0 && this.hopTotal - this.hopT < 0.15;
    let active = 0;
    for (const k of KEYS) if (this.corners[k].target > this.corners[k].ext + 0.02) active++;
    this.batt = Math.max(0.5, Math.min(1, this.batt + (active ? -0.085 * active * dt : 0.25 * dt)));
    const flow = 1.7 * (0.75 + 0.55 * this.batt) / (1 + 0.18 * Math.max(0, active - 1)); // snappy: a switched corner is up in about half a second
    for (const k of KEYS) {
      const c = this.corners[k];
      const err = c.target - c.ext;
      const upMax = fire ? 7 : (this.hopT > 0 ? 3 : flow * (1 + this.charge * 0.2));
      const downMax = this.hopT > 0 ? 5.5 : (c.target <= EXT_MIN + 0.01 ? 6 : 3.5);
      const want = Math.max(-downMax, Math.min(upMax, err * 9));
      c.vel += (want - c.vel) * Math.min(1, dt * (fire ? 40 : 13));
      c.ext += c.vel * dt;
      if (c.ext > maxExt(k)) { c.ext = maxExt(k); c.vel = Math.min(c.vel, 0) * 0.2; }
      else if (c.ext < EXT_MIN) {
        if (c.vel < -1.2) this.events.push({ type: 'slam', v: Math.min(1, -c.vel / 3.5) });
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

    const pitch = Math.asin(Math.max(-1, Math.min(1, v.forward.y)));
    const roll = Math.asin(Math.max(-1, Math.min(1, v.right.y)));
    this.pitchDeg = pitch * 57.2958;
    this.rollDeg = roll * 57.2958;
    // Standing on the bumper: the wheels hang off the arms, only the bumper edge touches down.
    const standing = this.standOn || this.danceStand > 0;
    const airborneMode = standing && pitch > 0.5;
    const grounded = [];
    for (const k of KEYS) {
      const mount = this.meta.wheels[k].position;
      const c = this.corners[k];
      const restLen = REST + SAG + c.ext;
      v.attach.set(mount[0], mount[1] + REST, mount[2]);
      body.pointToWorldFrame(v.attach, v.from);
      v.to.copy(v.from);
      v.tmp.copy(v.up);
      v.tmp.scale(-RAY, v.tmp);
      v.to.vadd(v.tmp, v.to);
      v.ray.reset();
      const hit = this.physics.raycastClosest(v.from, v.to, { collisionFilterMask: GROUND, skipBackfaces: true }, v.ray);
      let current = RAY;
      let onGround = false;
      if (hit && v.ray.hasHit) {
        const dist = v.ray.distance;
        current = dist - this.radius;
        if (current < restLen + DROOP) onGround = true;
        if (airborneMode || (this.three && k === 'FR')) onGround = false;
        v.hit.copy(v.ray.hitPointWorld);
      }
      const lenVel = (current - c.prev) / dt;
      c.prev = current;
      let force = 0;
      if (onGround) {
        const compression = restLen - current;
        const dampF = Math.max(-7000, Math.min(7000, -lenVel * DAMP));
        force = compression * STIFF + dampF;
        // a tipped stance lets the high side's wheels hang off the street (no spring pulling the car down)
        const tipping = this.tipPitch != null || this.tipRoll != null || this.three;
        force = Math.max(tipping ? 0 : -3500, Math.min(11000, force));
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
      if (this.hopFront) {
        // Big front hop: nose kicks up and over the rear axle, rear wheels stay planted.
        v.force.set(0, 4200 * power, 0);
        body.applyImpulse(v.force, v.rel);
        const k = 3.3 + 0.9 * power;
        body.angularVelocity.x += -v.right.x * k;
        body.angularVelocity.y += -v.right.y * k;
        body.angularVelocity.z += -v.right.z * k;
        if (body.velocity.y > 4.2) body.velocity.y = 4.2;
      } else if (this.hopBack) {
        // Back hop: the rear kicks up and the nose dives toward the street.
        v.attach.set(0, 0.2, -0.9);
        body.vectorToWorldFrame(v.attach, v.rel);
        v.force.set(0, 4200 * power, 0);
        body.applyImpulse(v.force, v.rel);
        const k = 2.4 + 0.6 * power;
        body.angularVelocity.x += v.right.x * k;
        body.angularVelocity.y += v.right.y * k;
        body.angularVelocity.z += v.right.z * k;
        if (body.velocity.y > 4.2) body.velocity.y = 4.2;
      } else {
        v.force.set(0, 6200 * power, 0);
        body.applyImpulse(v.force, v.rel);
        if (body.velocity.y > 5.2) body.velocity.y = 5.2;
      }
    }
    const av = body.angularVelocity;
    if (standing) {
      const rate = -(av.x * v.right.x + av.y * v.right.y + av.z * v.right.z);
      const tq = Math.max(-5000, Math.min(48000, 30000 * Math.cos(pitch) + 26000 * (1.2 - pitch) - 14000 * rate));
      body.torque.x += -v.right.x * tq; body.torque.y += -v.right.y * tq; body.torque.z += -v.right.z * tq;
    }
    if (this.three) {
      // Three wheel: the rear axle is articulated as far as the rams allow (left laid, right locked up),
      // and the body rolls onto its left side so the right front climbs into the air.
      const rr = av.x * v.forward.x + av.y * v.forward.y + av.z * v.forward.z;
      const tq = Math.max(-30000, Math.min(30000, 11500 * Math.cos(roll) + 30000 * (0.48 - roll) - 7000 * rr));
      body.torque.x += v.forward.x * tq; body.torque.y += v.forward.y * tq; body.torque.z += v.forward.z * tq;
    }
    if (this.tipRoll != null && !standing) {
      const rr = av.x * v.forward.x + av.y * v.forward.y + av.z * v.forward.z;
      const t = this.tipRoll;
      const tq = Math.max(-30000, Math.min(30000, Math.sign(t) * 11500 * Math.cos(roll) + 30000 * (t - roll) - 7000 * rr));
      body.torque.x += v.forward.x * tq; body.torque.y += v.forward.y * tq; body.torque.z += v.forward.z * tq;
    }
    if (this.tipPitch != null && !standing && this.hopT <= 0) {
      const rate = -(av.x * v.right.x + av.y * v.right.y + av.z * v.right.z);
      const t = this.tipPitch;
      // hold the car up against its own weight about the planted axle, plus a spring toward the angle
      const tq = Math.max(-62000, Math.min(62000, Math.sign(t) * 36000 * Math.cos(pitch) + 60000 * (t - pitch) - 14000 * rate));
      body.torque.x += -v.right.x * tq; body.torque.y += -v.right.y * tq; body.torque.z += -v.right.z * tq;
    }
    const avMax = this.standOn || this.hopFront || this.hopBack ? 4.6 : (this.tipPitch != null || this.tipRoll != null || this.three ? 2.2 : 1.15);
    // big hops top out around 60 degrees of pitch: past that the nose stops climbing (no backflips)
    if (!standing && Math.abs(pitch) > 0.95) {
      const rate = -(av.x * v.right.x + av.y * v.right.y + av.z * v.right.z);
      if (rate * pitch > 0) { const k = rate * Math.min(1, (Math.abs(pitch) - 0.95) * 6); av.x += v.right.x * k; av.y += v.right.y * k; av.z += v.right.z * k; }
    }
    av.x = Math.max(-avMax, Math.min(avMax, av.x));
    av.z = Math.max(-avMax, Math.min(avMax, av.z));
    av.y = Math.max(-1.4, Math.min(1.4, av.y));
    {
      const vy = body.velocity.y;
      if (this.prevVy < -2.0 && vy > this.prevVy + 1.5) {
        this.events.push({ type: 'land', v: Math.min(1, -this.prevVy / 6) });
        this.slamT = 0.35;
      }
      this.prevVy = vy;
    }

    this.brakeIn = brake;
    this.latSpeed = 0;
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
      // +x is the car's LEFT (it faces +z), so a positive steer (screen right) rotates toward -x
      const s = Math.sin(-steer);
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
      this.latSpeed = Math.max(this.latSpeed, Math.abs(vLat));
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
      const w = this.wheels[k];
      // The wheel lives in the car's frame and can only sit where real travel allows: no higher than the
      // bump stop when laid out, no lower than the cylinder at full stroke plus a hair of hang.
      const lo = mount[1] - (maxExt(k) + HANG), hi = mount[1] - EXT_MIN + 0.06;
      let y;
      if (contact && contact.point) {
        v.axle.set(contact.point.x, contact.point.y + this.radius, contact.point.z);
        v.local.copy(v.axle);
        this.root.worldToLocal(v.local);
        y = v.local.y;
        c.hangY = y;
      } else {
        // in the air the arm drops to full stroke quickly (no snap)
        if (c.hangY == null) c.hangY = w.position.y;
        c.hangY += (lo - c.hangY) * Math.min(1, (1 / 60) * 18);
        y = c.hangY;
      }
      y = Math.max(lo, Math.min(hi, y));
      w.position.set(mount[0], y, mount[2]);
      w.userData.air = !(contact && contact.point);
      w.rotation.order = 'ZYX';
      w.rotation.x = c.spin;
    }
    this.rig.update(this.steer);
    for (const k of KEYS) {
      v.local.copy(this.wheels[k].position);
      this.root.localToWorld(v.local);
      const clearance = v.local.y - this.radius;
      this.wheelLift[k] = clearance;
      bestLift = Math.max(bestLift, clearance);
    }
    this._chassisUpdate();
    this._scrape(b);
    v.nose.set(0, 0.55, this.meta.bounds.max[2]);
    this.root.localToWorld(v.nose);
    if (this.restNose == null && Math.abs(b.position.y) < 0.35 && v.up.y > 0.9) this.restNose = v.nose.y;
    const rise = this.restNose == null ? 0 : v.nose.y - this.restNose;
    const inches = v.up.y > 0.45 ? Math.max(0, rise, bestLift) / 0.0254 : 0;
    this.liveInches = inches;
    if (inches > this.hopInches) this.hopInches = inches;
  }

  // Lowest bumper/rocker points in world space. Sparks only when they meet the street hard or fast.
  _scrape(b) {
    const bd = this.meta.bounds;
    const pts = this._scrapePts || (this._scrapePts = [
      [-0.62, bd.min[1] + 0.03, bd.min[2] + 0.04], [0.62, bd.min[1] + 0.03, bd.min[2] + 0.04],
      [-0.62, bd.min[1] + 0.03, bd.max[2] - 0.04], [0.62, bd.min[1] + 0.03, bd.max[2] - 0.04],
      [-0.9, bd.min[1] + 0.03, 0.3], [0.9, bd.min[1] + 0.03, 0.3],
    ]);
    const v = this._v;
    this.slamT = Math.max(0, (this.slamT || 0) - 1 / 60);
    let low = 1e9, lx = 0, lz = 0;
    for (const p of pts) {
      v.local.set(p[0], p[1], p[2]);
      this.root.localToWorld(v.local);
      if (v.local.y < low) { low = v.local.y; lx = v.local.x; lz = v.local.z; }
    }
    this.lowest = low;
    const sp = Math.hypot(b.velocity.x, b.velocity.z);
    const hit = low < 0.014;
    const power = hit ? Math.min(1, sp * 0.11 + Math.max(0, -b.velocity.y) * 0.35 + (this.slamT > 0 ? 0.6 : 0)) : 0;
    this.scrape = power > 0.14 ? power : 0;
    this.scrapeAt = { x: lx, y: Math.max(0.02, low), z: lz };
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
