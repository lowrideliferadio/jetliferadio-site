// Los Angeles hood: the Sketchfab "Map - LA GANGWAR SIMULATOR 3D" low-poly game map (Villanueva-Jonatan-32621,
// CC BY 4.0, credited in CREDITS.md). tools/prepare-la.mjs flattens the curbs so every street sits on y = 0 (the
// world's ground plane carries the car), scales it x1.15 and ships it unlit + meshopt-compressed.
// assets/la/drive.bin is a 1 m grid of where a car can be (streets, sidewalks, lots); houses, walls, props and
// the elevated freeway are blocked and the car gets bounced back off them.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GROUND, CHASSIS } from './vehicle.js';
import { fetchWithProgress } from './dallas.js';

export const OFF = new THREE.Vector3(8000, 0, 0);
const DATA = 'assets/la/';
const VER = 'la1';
const GRID = { x0: -601, z0: -276.6, cell: 1, nx: 1199, nz: 545 };
const GLB_BYTES = 5360428;
const DRIVE_BYTES = 81682;
const PLACES = [ { "id": "center", "label": "HOOD CENTER", "short": "HOOD", "x": 103.5, "z": -129.1, "yaw": 1.571 }, { "id": "market", "label": "ULTRA MARKET", "short": "ULTRA MARKET", "x": 289.5, "z": 70.9, "yaw": 1.571 }, { "id": "gas", "label": "GAS STATION", "short": "GAS STATION", "x": 141.5, "z": 72.9, "yaw": 2.749 }, { "id": "pizza", "label": "PIZZA HOUSE", "short": "PIZZA HOUSE", "x": -457.5, "z": -129.1, "yaw": 1.178 }, { "id": "court", "label": "BASKETBALL COURT", "short": "HOOPS", "x": 218.5, "z": -249.1, "yaw": 0 }, { "id": "park", "label": "PLAYGROUND", "short": "PLAYGROUND", "x": -13.5, "z": 244.9, "yaw": 3.142 }, { "id": "loop", "label": "THE LOOP", "short": "THE LOOP", "x": 490.5, "z": -61.1, "yaw": 0 } ];

// Main drag runs east-west through the middle of the hood (game axes = the scan's own: +x east-ish, +z south-ish).
const MAIN = { x: 103.5, z: -129.1 };

export async function buildLA(ctx) {
  const { scene, physics, groundMat } = ctx;
  const onProgress = ctx.onProgress || (() => {});
  const [glbBuf, gridBuf] = await Promise.all([
    fetchWithProgress(DATA + 'la.glb?v=' + VER, GLB_BYTES, (f) => onProgress(f * 0.9)),
    fetchWithProgress(DATA + 'drive.bin?v=' + VER, DRIVE_BYTES, () => {}),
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
    const m = new THREE.MeshBasicMaterial({ map: old.map, color: 0xffffff, fog: true, side: THREE.DoubleSide });
    if (old.alphaTest) m.alphaTest = old.alphaTest;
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
  // Grass out past the walls so the map does not float in the sky.
  const groundTint = new THREE.MeshBasicMaterial({ color: '#6f8a4e', fog: true });
  groundTint.toneMapped = false;
  const gm = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), groundTint);
  gm.position.y = -0.06;
  gm.matrixAutoUpdate = false;
  gm.updateMatrix();
  root.add(gm);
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

  const places = PLACES.map((p) => ({ id: p.id, label: p.label, short: p.short, x: p.x, z: p.z, yaw: p.yaw }));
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
    id: 'la', name: 'Los Angeles',
    off: OFF, parkOffset: 3.4, parked: [[90, 1, '#0b4a32'], [250, -1, '#42145f']],
    root, sky3d, neons: [], spawn, solid, places, landmarks: places,
    free: (wx, wz) => !!free(wx - OFF.x, wz - OFF.z),
    async preload() {},
    farPlane: () => 2600,
    // Point s metres along the main drag (parked cars, debug teleport).
    at(s) { return { x: MAIN.x + s, z: MAIN.z, tx: 1, tz: 0 }; },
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
    setNight(night) {
      for (const m of mats) m.color.set(night ? '#4a5578' : '#ffffff');
      groundTint.color.set(night ? '#2a3326' : '#6f8a4e');
    },
    setQuality() {},
    update() {},
  };
}
