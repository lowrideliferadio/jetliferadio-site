// Hydraulic extras: trunk hardware (batteries, pumps, chrome lines), bumper-scrape sparks, and the
// synthesized pump / solenoid sounds. All sound is made in code (oscillators), nothing is sampled.
import * as THREE from 'three';

export class HydroAudio {
  constructor() {
    this.ctx = null;
    const unlock = () => this.ensure();
    for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, unlock, { passive: true });
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { this.ctx = new AC(); } catch (e) { return null; }
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(c.destination);
      // pump motor: two detuned saws through a low-pass, a whine sine on top, gain follows the load
      this.motorGain = c.createGain(); this.motorGain.gain.value = 0;
      this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 700; this.lp.Q.value = 3;
      this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o1.frequency.value = 95;
      this.o2 = c.createOscillator(); this.o2.type = 'sawtooth'; this.o2.frequency.value = 96.5;
      this.whine = c.createOscillator(); this.whine.type = 'sine'; this.whine.frequency.value = 520;
      this.whineGain = c.createGain(); this.whineGain.gain.value = 0.35;
      this.o1.connect(this.lp); this.o2.connect(this.lp); this.lp.connect(this.motorGain);
      this.whine.connect(this.whineGain); this.whineGain.connect(this.motorGain);
      this.motorGain.connect(this.master);
      this.o1.start(); this.o2.start(); this.whine.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  // load 0..1 (how many rams are being pumped), batt 0.5..1 (sags the pitch under load)
  motor(load, batt) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    const f = 80 + 70 * load * batt + (load > 0 ? 30 : 0);
    this.o1.frequency.setTargetAtTime(f, t, 0.12);
    this.o2.frequency.setTargetAtTime(f * 1.017, t, 0.12);
    this.whine.frequency.setTargetAtTime(f * 5.2, t, 0.1);
    this.lp.frequency.setTargetAtTime(500 + 900 * load, t, 0.1);
    this.motorGain.gain.setTargetAtTime(load > 0 ? 0.045 + 0.05 * load : 0, t, load > 0 ? 0.05 : 0.18);
  }

  tone(type, f0, f1, dur, vol, delay = 0, q = 0) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type;
    const g = c.createGain();
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (q) { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f0; bp.Q.value = q; o.connect(bp); node = bp; }
    node.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  click(v = 1) {
    // solenoid: a hard tick on top of a short low thunk
    this.tone('square', 2300, 1500, 0.012, 0.16 * v);
    this.tone('triangle', 190, 70, 0.07, 0.3 * v);
  }
  dump() { this.tone('sine', 900, 220, 0.28, 0.07); }
  slam(v = 1) { this.tone('sine', 110, 38, 0.3, 0.55 * v); this.tone('triangle', 260, 90, 0.12, 0.2 * v); }
  land(v = 1) { this.slam(v); this.tone('sine', 70, 35, 0.4, 0.4 * v, 0.03); }
  scrape(v = 1) {
    this.tone('sawtooth', 2600, 1900, 0.09, 0.05 * v, 0, 6);
    this.tone('square', 3300, 2400, 0.06, 0.03 * v, 0.02, 8);
  }
}

// Orange-white sparks thrown back from the lowest bumper point.
export class Sparks {
  constructor(scene, count = 140) {
    this.n = count;
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.max = new Float32Array(count);
    this.head = 0;
    for (let i = 0; i < count; i++) this.pos[i * 3 + 1] = -50;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.PointsMaterial({
      size: 0.075, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, sizeAttenuation: true, fog: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x, y, z, dirx, dirz, power) {
    const k = Math.max(1, Math.round(2 + power * 9));
    for (let n = 0; n < k; n++) {
      const i = this.head; this.head = (this.head + 1) % this.n;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      const sp = 2.5 + Math.random() * 5.5 * (0.5 + power);
      this.vel[i * 3] = -dirx * sp * 0.5 + (Math.random() - 0.5) * 3;
      this.vel[i * 3 + 1] = 1 + Math.random() * 3.2 * (0.5 + power);
      this.vel[i * 3 + 2] = -dirz * sp * 0.5 + (Math.random() - 0.5) * 3;
      this.max[i] = this.life[i] = 0.25 + Math.random() * 0.4;
    }
  }

  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -50; this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0; continue; }
      this.life[i] -= dt;
      this.vel[i * 3 + 1] -= 9.8 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.35; }
      const t = Math.max(0, this.life[i] / this.max[i]);
      this.col[i * 3] = 1.6 * t + 0.2; this.col[i * 3 + 1] = 0.85 * t * t + 0.05; this.col[i * 3 + 2] = 0.25 * t * t * t;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

// Slim trunk set: two chrome pumps on candy motors, four batteries, a chrome manifold, lines down to the rams.
export function buildTrunkGear(car, floorY, centerZ) {
  const g = new THREE.Group();
  g.name = 'trunkgear';
  const chrome = new THREE.MeshStandardMaterial({ color: '#f6f8fc', metalness: 1, roughness: 0.05, envMapIntensity: 3 });
  const black = new THREE.MeshStandardMaterial({ color: '#101114', metalness: 0.3, roughness: 0.55 });
  const gold = new THREE.MeshStandardMaterial({ color: '#ffd27a', metalness: 1, roughness: 0.12, envMapIntensity: 2.4 });
  const candy = car.under.candy;
  const add = (geo, mat, x, y, z, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.z = rz;
    m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
    g.add(m); return m;
  };
  // batteries across the back of the trunk
  for (const x of [-0.3, -0.1, 0.1, 0.3]) {
    const z = centerZ - 0.3;
    add(new THREE.BoxGeometry(0.17, 0.2, 0.3), black, x, floorY + 0.1, z);
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 8), chrome, x - 0.04, floorY + 0.215, z + 0.09);
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 8), gold, x + 0.04, floorY + 0.215, z + 0.09);
  }
  // pumps: candy motor, chrome head, gold fill cap
  for (const x of [-0.25, 0.25]) {
    const z = centerZ + 0.12;
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 18), candy, x, floorY + 0.1, z);
    add(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 18), chrome, x, floorY + 0.205, z);
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 16), chrome, x, floorY + 0.3, z);
    add(new THREE.SphereGeometry(0.05, 14, 10), gold, x, floorY + 0.4, z);
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), chrome, x + (x > 0 ? -0.1 : 0.1), floorY + 0.28, z, Math.PI / 2);
  }
  add(new THREE.BoxGeometry(0.2, 0.07, 0.07), chrome, 0, floorY + 0.28, centerZ + 0.12);
  for (const x of [-0.07, -0.025, 0.025, 0.07]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8), chrome, x, floorY + 0.17, centerZ + 0.12);
  return g;
}

// Tire smoke (soft sprites) and black skid marks laid on the street behind the rear tires.
export class TireFX {
  constructor(scene, count = 90, marks = 220) {
    this.n = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    this.alpha = new Float32Array(count);
    this.life = new Float32Array(count);
    this.max = new Float32Array(count);
    this.head = 0;
    for (let i = 0; i < count; i++) this.pos[i * 3 + 1] = -50;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { scale: { value: 420 } },
      vertexShader: 'attribute float size; attribute float alpha; varying float vA; uniform float scale; void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; float a = smoothstep(1.0, 0.2, r) * vA; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.82), a); }',
    });
    this.smoke = new THREE.Points(g, m);
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
    this.marks = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.2, 0.62).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#050505', transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      marks);
    this.marks.frustumCulled = false;
    this.marks.count = 0;
    this.markN = marks; this.markHead = 0; this.markCount = 0;
    this.last = {};
    scene.add(this.marks);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
  }

  puff(x, y, z, amt) {
    const i = this.head; this.head = (this.head + 1) % this.n;
    this.pos[i * 3] = x + (Math.random() - 0.5) * 0.3; this.pos[i * 3 + 1] = y + 0.1; this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
    this.vel[i * 3] = (Math.random() - 0.5) * 0.8; this.vel[i * 3 + 1] = 0.6 + Math.random() * 0.8; this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
    this.max[i] = this.life[i] = 0.9 + Math.random() * 0.8;
    this.size[i] = 0.5; this.alpha[i] = 0.5 * amt;
  }

  mark(key, x, z, yaw) {
    const l = this.last[key];
    if (l && Math.hypot(x - l.x, z - l.z) < 0.4) return;
    this.last[key] = { x, z };
    this._p.set(x, 0.025, z);
    this._q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this._m.compose(this._p, this._q, this._s);
    this.marks.setMatrixAt(this.markHead, this._m);
    this.markHead = (this.markHead + 1) % this.markN;
    this.markCount = Math.min(this.markN, this.markCount + 1);
    this.marks.count = this.markCount;
    this.marks.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.pos[i * 3 + 1] = -50; continue; }
      this.life[i] -= dt;
      const t = this.life[i] / this.max[i];
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += dt * 1.6;
      this.alpha[i] = Math.max(0, t) * 0.5;
    }
    const g = this.smoke.geometry.attributes;
    g.position.needsUpdate = g.size.needsUpdate = g.alpha.needsUpdate = true;
  }
}

// Ties the car's events to sparks, sound and the trunk lid.
export class HydroFX {
  constructor(scene, car) {
    this.car = car;
    this.audio = new HydroAudio();
    this.sparks = new Sparks(scene);
    this.tires = new TireFX(scene);
    this.smokeT = 0;
    this.lid = 0;
    this.active = 0;
    this.emitT = 0;
    this.scrapeSound = 0;
    this.trunk = car.bodyMesh.getObjectByName('trunk');
    this.trunkRest = this.trunk ? this.trunk.position.clone() : null;
    this.gear = buildTrunkGear(car, car.trunkFloor, car.trunkZ);
    this.gear.visible = false;
    car.root.add(this.gear);
  }

  update(dt, playing) {
    const car = this.car;
    const ev = car.events.splice(0);
    if (playing) {
      for (const e of ev) {
        if (e.type === 'click') this.audio.click(e.v);
        else if (e.type === 'dump') this.audio.dump();
        else if (e.type === 'slam') this.audio.slam(e.v);
        else if (e.type === 'land') this.audio.land(e.v);
      }
      this.audio.motor(car.pumpLoad, car.batt);
    } else this.audio.motor(0, 1);
    // trunk lid pops open while the hydraulics are in use
    const busy = car.pumpLoad > 0 || car.hopT > 0 || car.three || car.standOn || car.dumpKick || car.corners.FL.ext > 0.1 || car.corners.RL.ext > 0.1 || car.corners.FR.ext > 0.1 || car.corners.RR.ext > 0.1;
    this.active = busy ? 6 : Math.max(0, this.active - dt);
    const want = this.active > 0 ? 1 : 0;
    this.lid += (want - this.lid) * Math.min(1, dt * 4);
    if (this.trunk) {
      const th = this.lid * 1.0;
      const H = car.trunkHinge, P = this.trunkRest;
      const dy = P.y - H.y, dz = P.z - H.z, c = Math.cos(th), s = Math.sin(th);
      this.trunk.rotation.x = th;
      this.trunk.position.set(P.x, H.y + dy * c - dz * s, H.z + dy * s + dz * c);
    }
    this.gear.visible = this.lid > 0.05 && car.meta.trunkLid !== false; // no lid to lift on the Cadillac
    // tire smoke + skid marks: launch wheelspin, burnouts (gas + brake) and sideways slides
    this.tires.update(dt);
    if (playing && car.groundedCount >= 2) {
      const burn = ((car.throttleOut > 0.5 && car.brakeIn > 0.5 && Math.abs(car.speed) < 5) || (car.throttleOut > 0.9 && car.speed > -0.5 && car.speed < 4)) ? 1 : 0;
      const slide = Math.max(0, Math.min(1, (car.latSpeed - 2.2) / 3));
      const amt = Math.max(burn, slide);
      if (amt > 0.05) {
        const v = car.chassis.velocity;
        const yaw = Math.hypot(v.x, v.z) > 0.8 ? Math.atan2(v.x, v.z) : Math.atan2(car.debugFwd.x, car.debugFwd.z);
        for (const k of ['RL', 'RR']) {
          const c = car.contacts[k];
          if (!c || !c.point) continue;
          this.tires.mark(k, c.point.x, c.point.z, yaw);
          this.smokeT -= dt;
          if (this.smokeT <= 0) { this.tires.puff(c.point.x, c.point.y, c.point.z, amt); }
        }
        if (this.smokeT <= 0) this.smokeT = 0.05;
      }
    }
    // sparks
    this.sparks.update(dt);
    if (playing && car.scrape > 0) {
      this.emitT -= dt;
      if (this.emitT <= 0) {
        this.emitT = 0.03;
        const a = car.scrapeAt, b = car.chassis.velocity;
        const sp = Math.hypot(b.x, b.z) || 1;
        this.sparks.emit(a.x, a.y, a.z, b.x / sp, b.z / sp, car.scrape);
      }
      this.scrapeSound -= dt;
      if (this.scrapeSound <= 0) { this.audio.scrape(car.scrape); this.scrapeSound = 0.12; }
    }
  }
}
