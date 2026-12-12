// Downtown Dallas: a Google Earth photogrammetry scan ("Dallas-City Skyline" by SamiArt3D on CGTrader,
// free, Royalty Free License). tools/prepare-dallas.mjs flattens the scan so every street sits on y = 0
// (the world's ground plane carries the car), scales it to metres and ships it unlit + meshopt-compressed.
// assets/dallas/drive.bin is a 2 m grid of where a car can be (streets, lots, plazas); walls, trees and
// freeway decks are blocked and the car gets bounced back off them.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GROUND, CHASSIS } from './vehicle.js';

export const OFF = new THREE.Vector3(4000, 0, 0);
export const SUN_DIR = new THREE.Vector3(8, 24, 12).normalize();
const DATA = 'assets/dallas/';
const VER = 'd1';
const GRID = { x0: -2778.756, z0: -1085.465, cell: 2, nx: 1928, nz: 1466 };
const GLB_BYTES = 15403200;

// Main St runs from Dealey Plaza (t = 0) east through the core. Game axes: north = -x, east = -z.
const MAIN = { x: 139.51, z: 504.0, dx: -0.25038, dz: -0.96815 };
const ELM = { x: 56.2, z: 525.5 };
const onMain = (t, base = MAIN) => ({ x: base.x + MAIN.dx * t, z: base.z + MAIN.dz * t });
const yawOf = (dx, dz) => Math.atan2(dx, dz);
const EAST = yawOf(MAIN.dx, MAIN.dz);
const WEST = yawOf(-MAIN.dx, -MAIN.dz);
const REUNION = { x: 510.2, z: 595.5 };

function mkPlaces() {
  const m = onMain(400), dp = onMain(25), e = onMain(300, ELM), em = onMain(690);
  return [
    { id: 'main', label: 'MAIN ST DOWNTOWN', short: 'MAIN ST', x: m.x, z: m.z, yaw: EAST },
    { id: 'dealey', label: 'DEALEY PLAZA', short: 'DEALEY PLAZA', x: dp.x, z: dp.z, yaw: EAST },
    { id: 'reunion', label: 'REUNION TOWER', short: 'REUNION TOWER', x: 698, z: 407, yaw: yawOf(REUNION.x - 698, REUNION.z - 407) },
    { id: 'elm', label: 'ELM ST', short: 'ELM ST', x: e.x, z: e.z, yaw: WEST },
    { id: 'eastmain', label: 'EAST MAIN', short: 'EAST MAIN', x: em.x, z: em.z, yaw: WEST },
    { id: 'conv', label: 'CONVENTION CENTER', short: 'CONVENTION CTR', x: 496, z: -52, yaw: yawOf(-0.985, 0.174) },
  ];
}

export async function fetchWithProgress(url, total, onProgress, stallMs = 30000) {
  const ctl = new AbortController();
  let timer = setTimeout(() => ctl.abort(), stallMs);
  const poke = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), stallMs); };
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    const len = Number(res.headers.get('content-length')) || total;
    if (!res.body || !res.body.getReader) { const b = await res.arrayBuffer(); onProgress(1); return b; }
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      poke();
      chunks.push(value);
      got += value.length;
      onProgress(Math.min(1, got / len));
    }
    const out = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out.buffer;
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('Map download stalled: ' + url);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function buildDallas(ctx) {
  const { scene, physics, groundMat } = ctx;
  const onProgress = ctx.onProgress || (() => {});
  const [glbBuf, gridBuf] = await Promise.all([
    fetchWithProgress(DATA + 'dallas.glb?v=' + VER, GLB_BYTES, (f) => onProgress(f * 0.9)),
    fetchWithProgress(DATA + 'drive.bin?v=' + VER, 353306, () => {}),
  ]);
  const grid = new Uint8Array(gridBuf);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((resolve, reject) => loader.parse(glbBuf, '', resolve, reject));
  onProgress(0.95);

  const root = new THREE.Group();
  root.position.copy(OFF);
  root.visible = false;
  scene.add(root);
  const mats = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const old = o.material;
    const m = new THREE.MeshBasicMaterial({ map: old.map, color: 0xffffff, fog: true });
    m.toneMapped = false;
    if (m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 4; }
    old.dispose();
    o.material = m;
    o.castShadow = false;
    o.receiveShadow = false;
    o.matrixAutoUpdate = false;
    o.updateMatrix();
    mats.push(m);
  });
  root.add(gltf.scene);
  const sky3d = new THREE.Group();
  sky3d.visible = false;
  scene.add(sky3d);

  // ---------- drivable grid ----------
  const free = (lx, lz) => {
    const i = Math.floor((lz - GRID.z0) / GRID.cell), j = Math.floor((lx - GRID.x0) / GRID.cell);
    if (i < 0 || j < 0 || i >= GRID.nz || j >= GRID.nx) return false;
    const k = i * GRID.nx + j;
    return (grid[k >> 3] >> (k & 7)) & 1;
  };
  const solids = [];
  function solid(x, y, z, hx, hy, hz, yaw = 0) {
    const b = new CANNON.Body({ mass: 0, material: groundMat, collisionFilterGroup: GROUND, collisionFilterMask: CHASSIS });
    b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
    b.position.set(x + OFF.x, y, z + OFF.z);
    b.quaternion.setFromEuler(0, yaw, 0);
    physics.addBody(b);
    solids.push(b);
    return b;
  }

  const places = mkPlaces();
  const spawn = { x: places[0].x + OFF.x, z: places[0].z + OFF.z, yaw: places[0].yaw };
  const safe = { x: spawn.x, z: spawn.z, ok: false };
  const fwd = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const PTS = [[0, 0], [0, 2.45], [0, -2.45], [0.9, 2.2], [-0.9, 2.2], [0.9, -2.2], [-0.9, -2.2]];
  function bodyFree(wx, wz, fx, fz) {
    const rx = fz, rz = -fx;
    for (const [s, f] of PTS) if (!free(wx - OFF.x + fx * f + rx * s, wz - OFF.z + fz * f + rz * s)) return false;
    return true;
  }

  onProgress(1);
  return {
    id: 'dallas', name: 'Downtown Dallas', off: OFF, parkOffset: 5.1, parked: [[300, 1, '#0b4a32'], [560, -1, '#42145f']],
    root, sky3d, neons: [], spawn, solid, places, landmarks: places,
    free: (wx, wz) => !!free(wx - OFF.x, wz - OFF.z),
    async preload() {},
    farPlane: () => 3200,
    // Point s metres along Main St (parked cars, debug teleport).
    at(s) { const p = onMain(s); return { x: p.x, z: p.z, tx: MAIN.dx, tz: MAIN.dz }; },
    // Keep the car on the streets: if any part of it pokes into a wall cell, put it back where it was
    // last clear and bounce it off. Returns true when it bumped.
    collide(car) {
      const b = car.chassis;
      q.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      fwd.set(0, 0, 1).applyQuaternion(q);
      fwd.y = 0;
      const l = Math.hypot(fwd.x, fwd.z) || 1;
      const fx = fwd.x / l, fz = fwd.z / l;
      if (bodyFree(b.position.x, b.position.z, fx, fz)) {
        safe.x = b.position.x; safe.z = b.position.z; safe.ok = true;
        return false;
      }
      if (!safe.ok || Math.hypot(b.position.x - safe.x, b.position.z - safe.z) > 20) return false;
      b.position.x = safe.x;
      b.position.z = safe.z;
      b.velocity.x *= -0.25;
      b.velocity.z *= -0.25;
      b.angularVelocity.y *= 0.3;
      return true;
    },
    checkBounds(wx, wz) {
      const lx = wx - OFF.x, lz = wz - OFF.z;
      if (lx < GRID.x0 || lz < GRID.z0 || lx > GRID.x0 + GRID.nx * GRID.cell || lz > GRID.z0 + GRID.nz * GRID.cell) {
        safe.ok = false;
        return spawn;
      }
      return null;
    },
    resetSafe(wx, wz) { safe.x = wx; safe.z = wz; safe.ok = true; },
    setNight(night) { for (const m of mats) m.color.set(night ? '#4a5578' : '#ffffff'); },
    setQuality() {},
    update() {},
  };
}
