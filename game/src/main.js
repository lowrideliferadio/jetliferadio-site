import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Lowrider } from './vehicle.js';
import { buildWorld } from './world.js';
import { SUN_DIR } from './dallas.js';
import { MAPS, DEFAULT_MAP } from './maps.js';
import { createUI } from './ui.js';
import { HydroFX } from './hydro.js';
import { createLife, makeStars } from './life.js';

const PRESETS = {
  low: { dpr: 1, shadow: 512, ssao: false, bloom: false, aa: false },
  medium: { dpr: 1.15, shadow: 1024, ssao: false, bloom: true, bloomStrength: 0.34, aa: true },
  high: { dpr: 1.5, shadow: 2048, ssao: true, bloom: true, bloomStrength: 0.46, aa: true },
  ultra: { dpr: 1.75, shadow: 2048, ssao: true, bloom: true, bloomStrength: 0.52, aa: true },
};

const skyVert = `
  varying vec3 vP;
  void main() {
    vP = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const skyFrag = `
  varying vec3 vP;
  uniform vec3 top;
  uniform vec3 horizon;
  uniform vec3 bottom;
  void main() {
    float h = normalize(vP).y;
    vec3 c = h > 0.0 ? mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.55))
                     : mix(horizon, bottom, clamp(-h * 3.0, 0.0, 1.0));
    gl_FragColor = vec4(c, 1.0);
  }
`;

function autoPreset() {
  const mobile = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820);
  const mem = navigator.deviceMemory || 8;
  if (mobile && mem <= 4) return 'low';
  if (mobile) return 'medium';
  return 'high';
}

const ui = createUI();
const canvas = document.getElementById('view');
const bootEl = document.getElementById('boot');
const bootBar = document.getElementById('boot-bar');

function setBoot(t, label) {
  bootBar.style.width = `${Math.round(t * 100)}%`;
  if (label) document.getElementById('boot-label').textContent = label;
}

const state = {
  mode: 'boot',
  night: false,
  area: 'block',
  map: (MAPS.find((m) => m.id === new URLSearchParams(location.search).get('map')) || MAPS.find((m) => m.id === DEFAULT_MAP)).id,
  quality: (new URLSearchParams(location.search).get('quality')) || autoPreset(),
  timer: 45,
  speed: 0,
  liveInches: 0,
  np: '',
  rams: null,
  resultShown: false,
};

let hydro = null;
// Garage: the '62 Impala is the default; the Cadillac loads the first time it is picked on the title screen.
const CARS = { impala: { name: "'62 Impala" }, cadillac: { name: 'Cadillac' } };
const garage = {};
let carId = 'impala', carBusy = false, parkSrc = null, chassisGltf = null, gltfLoaderRef = null;
let renderer, scene, camera, composer, car, physics, sun, hemi, skyMat, world, contactBlob, gradePass;
let sunsetEnv, nightEnv, dayEnv, skyDome, city = null, cityId = null, blockObjs = [];
let life = null, stars = null;
const cities = {};
const mapDef = () => MAPS.find((m) => m.id === state.map);
// Orbit camera. yaw/pitch are offsets from the default chase spot (behind the car);
// zoom multiplies the chase distance. *T are targets, the rest is the damped value.
const orbit = {
  yaw: 0, pitch: 0, zoom: 1, yawT: 0, pitchT: 0, zoomT: 1,
  held: 0, idle: 99, // pointers down on empty screen, seconds since the last touch
};
// Test hooks, only with ?debug in the URL.
const DEBUG = /[?&]debug/.test(location.search);
// Build stamp. The page asks version.json (never cached) on every load; if a phone is still holding an
// older copy of the page or this script, it reloads once onto a URL the caches have never seen.
const BUILD = 'cruise1';
window.__build = BUILD;
(function freshCheck() {
  if (DEBUG) return;
  fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
    if (!j || !j.v || j.v === BUILD) return;
    const key = 'lowride-reload-' + j.v;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) { /* private mode */ }
    const u = new URL(location.href);
    u.searchParams.set('v', j.v);
    location.replace(u.toString());
  }).catch(() => {});
})();
if (DEBUG) {
  window.__orbit = orbit;
  window.__car = () => car;
  window.__camera = () => camera;
  window.__hydro = () => hydro;
  window.__marks = () => city && city.landmarks;
  window.__tp = (sv, night) => { const p = city.at(sv); car.reset(p.x + city.off.x - p.tz * 3.6, p.z + p.tx * 3.6, Math.atan2(p.tx, p.tz)); snapCamera(); if (night !== undefined) { state.night = night; applyNight(); } };
  window.__life = () => life;
  window.__info = () => { renderer.info.reset(); renderer.info.autoReset = false; renderer.render(scene, camera); const r = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; renderer.info.autoReset = true; return r; };
  window.__dbg = () => ({ cam: camera.position.toArray(), look: lookAt.toArray(), car: car.root.position.toArray(), q: car.chassis.quaternion.toArray(), mode: state.mode, camMode });
}
const ORBIT = { pitchMin: -0.23, pitchMax: 0.97, zoomMin: 0.42, zoomMax: 2.3 };
let camMode = 'chase';
const camPos = new THREE.Vector3(8, 3, 12);
const lookAt = new THREE.Vector3();
const desired = new THREE.Vector3();
const forward = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
let fpsDrop = 0;
let last = performance.now();
let acc = 0;
const STEP = 1 / 60;

function makeRenderer(preset) {
  const p = PRESETS[preset];
  if (renderer) renderer.dispose();
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: p.aa,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = state.night ? 0.72 : 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = preset === 'low' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  applySize();
}

function applySize() {
  const p = PRESETS[state.quality];
  const dpr = Math.min(p.dpr, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (camera) {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
  }
  if (composer) composer.setSize(window.innerWidth, window.innerHeight);
}

function makeComposer() {
  const p = PRESETS[state.quality];
  const w = window.innerWidth, h = window.innerHeight;
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w, h, {
    type: p.ssao || p.bloom ? THREE.HalfFloatType : THREE.UnsignedByteType,
  }));
  composer.addPass(new RenderPass(scene, camera));
  if (p.ssao) {
    const ssao = new SSAOPass(scene, camera, Math.max(320, w >> 1), Math.max(180, h >> 1), 12);
    ssao.kernelRadius = 0.42;
    ssao.minDistance = 0.004;
    ssao.maxDistance = 0.22;
    composer.addPass(ssao);
  }
  if (p.bloom) {
    const bloom = new UnrealBloomPass(new THREE.Vector2(w >> 1, h >> 1), p.bloomStrength, 0.62, 0.68);
    composer.addPass(bloom);
  }
  const grade = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      warmth: { value: state.night ? 0.015 : 0.045 },
      contrast: { value: state.night ? 1.08 : 1.06 },
      saturation: { value: state.night ? 0.92 : 1.14 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float warmth, contrast, saturation;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        c.rgb = (c.rgb - 0.5) * contrast + 0.5;
        float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        c.rgb = mix(vec3(l), c.rgb, saturation);
        c.r += warmth;
        c.b -= warmth * 0.65;
        gl_FragColor = vec4(max(c.rgb, 0.0), c.a);
      }
    `,
  });
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  gradePass = grade;
}

function applyNight() {
  const night = state.night;
  const atx = state.area === 'city';
  const sunny = atx && !night;
  renderer.toneMappingExposure = night ? (atx ? 1.05 : 0.78) : atx ? 1.0 : 1.12;
  scene.environment = night ? nightEnv : atx ? dayEnv : sunsetEnv;
  skyMat.uniforms.top.value.set(night ? '#07091a' : sunny ? '#1f6fe0' : '#24365f');
  skyMat.uniforms.horizon.value.set(night ? '#1a2040' : sunny ? '#bfe0fa' : '#f0a36a');
  skyMat.uniforms.bottom.value.set(night ? '#05060c' : sunny ? '#b9c7cf' : '#c46a3a');
  scene.fog.color.set(night ? (atx ? '#1b2442' : '#121628') : sunny ? '#c4def2' : '#e0b08a');
  scene.fog.density = night ? (atx ? 0.0016 : 0.018) : sunny ? 0.0008 : 0.011;
  sun.color.set(night ? '#9bb4e0' : sunny ? '#fff4e0' : '#ff9a45');
  sun.intensity = night ? (atx ? 0.8 : 0.16) : sunny ? 4.4 : 4.2;
  hemi.color.set(night ? (atx ? '#5a70b0' : '#1c2744') : sunny ? '#bcdcff' : '#ffd2a8');
  hemi.groundColor.set(night ? (atx ? '#241f2e' : '#07080c') : sunny ? '#8f8466' : '#3a2a22');
  hemi.intensity = night ? (atx ? 1.5 : 0.35) : sunny ? 1.45 : 0.55;
  const ext = atx ? 24 : 18;
  const sc = sun.shadow.camera;
  if (sc.right !== ext) {
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
    sc.updateProjectionMatrix();
  }
  const preset = PRESETS[state.quality];
  const count = preset.shadow <= 512 ? 4 : world.lamps.length;
  world.lamps.forEach((lamp, i) => {
    const on = night && !atx && i < count;
    lamp.spot.visible = on;
    lamp.spot.intensity = on ? 22 : 0;
    lamp.spot.angle = 0.85;
    lamp.spot.penumbra = 0.65;
    lamp.spot.distance = 28;
    lamp.head.material.emissiveIntensity = night ? 1.6 : 0.02;
  });
  world.glassMat.emissiveIntensity = night ? 1.15 : 0.015;
  if (world.poolMat) world.poolMat.opacity = night ? 0.7 : 0;
  if (world.neons) world.neons.forEach((m) => { m.emissiveIntensity = night ? 3.2 : 0.35; });
  if (city) {
    city.neons.forEach((m) => { m.emissiveIntensity = night ? 1.9 : 0.1; });
    city.setNight(night);
  }
  if (gradePass) {
    const u = gradePass.uniforms;
    u.warmth.value = night ? 0.012 : sunny ? 0.015 : 0.05;
    u.saturation.value = night ? 0.9 : sunny ? 1.12 : 1.16;
    u.contrast.value = night ? 1.1 : sunny ? 1.05 : 1.07;
  }
  if (car) car.setHeadlights(night);
  if (stars) stars.visible = night;
  if (life) life.setNight(night);
}

function makeDayEnv() {
  const s = new THREE.Scene();
  const m = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color('#2f78e0') },
      horizon: { value: new THREE.Color('#cfe6f7') },
      bottom: { value: new THREE.Color('#8f8a7a') },
    },
    vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false,
  });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), m));
  const sunBall = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.86).multiplyScalar(55) }));
  sunBall.position.copy(SUN_DIR).multiplyScalar(40);
  s.add(sunBall);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(s, 0.015).texture;
  pmrem.dispose();
  m.dispose();
  return env;
}

function snapCamera() {
  const p = car.chassis.position;
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(car.chassis.quaternion);
  f.y = 0;
  f.normalize();
  camPos.set(p.x - f.x * 8.5, p.y + 2.6, p.z - f.z * 8.5);
  lookAt.set(p.x + f.x * 1.4, p.y + 0.7, p.z + f.z * 1.4);
  orbit.yaw = orbit.yawT = 0; orbit.pitch = orbit.pitchT = 0;
}

function spawnPoint(area) {
  if (area === 'city' && city) return city.spawn;
  return { x: -8, z: 17, yaw: Math.PI / 2 };
}

let goIdx = 0;
// Hop to the next real spot downtown (Main St, Dealey Plaza, Reunion Tower, Elm St, East Main, convention center).
async function goNextPlace() {
  if (!city || state.area !== 'city' || !car) return;
  const goBtn = document.getElementById('btn-go');
  goIdx = (goIdx + 1) % city.places.length;
  const p = city.places[goIdx];
  if (goBtn) goBtn.textContent = 'LOADING';
  await city.preload(p.x, p.z);
  car.hopInches = 0;
  car.reset(p.x + city.off.x, p.z + city.off.z, p.yaw);
  snapCamera();
  if (goBtn) goBtn.textContent = 'GO > ' + city.places[(goIdx + 1) % city.places.length].short;
}

async function setArea(area, respawn = true) {
  if (respawn) goIdx = 0;
  if (area === 'city' && !cities[state.map]) {
    const def = mapDef();
    bootEl.hidden = false;
    setBoot(0.2, 'Rolling into ' + def.name);
    await new Promise((r) => requestAnimationFrame(r));
    let c;
    try {
      c = await def.build({ scene, physics, mats: world.mats, groundMat: world.groundMat, quality: state.quality, onProgress: (f) => setBoot(Math.min(0.85, 0.2 + f * 0.65), 'Loading ' + def.name + ' ' + Math.round(f * 100) + '%') });
    } catch (err) {
      console.error(err);
      setBoot(0.2, 'Could not load the ' + def.name + ' map. Check your signal, then close and reopen this tab.');
      await new Promise((r) => setTimeout(r, 4000));
      bootEl.hidden = true;
      return;
    }
    cities[def.id] = c;
    if (life) { try { life.addCity(def.id, c); } catch (err) { console.warn('city life skipped', err); } }
    setBoot(0.9, 'Hanging the neon');
    if (state.quality !== 'low' && c.parked) {
      for (const [s, side, tint] of c.parked) {
        const pt = c.at(s);
        const g = parkSrc.makeParked(tint);
        const o = (c.parkOffset || 5.1) * side;
        g.position.set(pt.x - pt.tz * o, 0, pt.z + pt.tx * o);
        g.rotation.y = Math.atan2(pt.tx * side, pt.tz * side);
        c.root.add(g);
        c.solid(g.position.x, 0.6, g.position.z, 1.05, 0.6, 2.5, g.rotation.y);
      }
    }
    bootEl.hidden = true;
    if (DEBUG) window.__austin = c;
  }
  if (area === 'city') {
    if (cityId !== state.map) goIdx = 0;
    city = cities[state.map];
    cityId = state.map;
  }
  state.area = area;
  const atx = area === 'city';
  blockObjs.forEach((o) => { o.visible = !atx; });
  for (const c of Object.values(cities)) c.root.visible = c.sky3d.visible = atx && c === city;
  if (camera) { camera.far = atx && city ? city.farPlane() : 280; camera.updateProjectionMatrix(); }
  const goBtn = document.getElementById('btn-go');
  if (goBtn) { goBtn.hidden = !atx; if (atx) goBtn.textContent = 'GO > ' + city.places[(goIdx + 1) % city.places.length].short; }
  applyNight();
  if (respawn) {
    const sp = spawnPoint(area);
    car.hopInches = 0;
    car.reset(sp.x, sp.z, sp.yaw);
    snapCamera();
  }
  const b = document.getElementById('btn-area');
  if (b) b.textContent = atx ? 'THE BLOCK' : mapDef().hud;
}

async function loadHDR(url) {
  const tex = await new RGBELoader().loadAsync(url);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
  return env;
}

async function boot() {
  if (!PRESETS[state.quality]) state.quality = autoPreset();
  makeRenderer(state.quality);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.25, 280);
  scene.fog = new THREE.FogExp2('#e0b08a', 0.011);

  skyMat = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color('#24365f') },
      horizon: { value: new THREE.Color('#f0a36a') },
      bottom: { value: new THREE.Color('#c46a3a') },
    },
    vertexShader: skyVert,
    fragmentShader: skyFrag,
    side: THREE.BackSide,
    depthWrite: false,
  });
  skyDome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);
  stars = makeStars(170);
  skyDome.add(stars);

  sun = new THREE.DirectionalLight('#ffb15a', 3.6);
  sun.position.set(28, 18, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(PRESETS[state.quality].shadow, PRESETS[state.quality].shadow);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 70;
  sun.shadow.camera.left = -18;
  sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 18;
  sun.shadow.camera.bottom = -18;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  hemi = new THREE.HemisphereLight('#ffd2a8', '#3a2a22', 0.55);
  scene.add(hemi);

  setBoot(0.08, 'Tuning the switches');
  physics = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  physics.broadphase = new CANNON.SAPBroadphase(physics);
  physics.allowSleep = false;
  physics.solver.iterations = 10;

  const loader = new THREE.TextureLoader();
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);

  setBoot(0.18, 'Rolling the Impala in');
  gltfLoaderRef = gltfLoader;
  const [meta, gltf, chassisG, envA, envB] = await Promise.all([
    fetch('assets/impala.meta.json').then((r) => r.json()),
    gltfLoader.loadAsync('assets/impala.glb'),
    gltfLoader.loadAsync('assets/chassis.glb').catch((e) => { console.warn('chassis model skipped', e); return null; }),
    loadHDR('assets/hdri/sunset.hdr'),
    loadHDR('assets/hdri/night.hdr'),
  ]);
  sunsetEnv = envA;
  nightEnv = envB;
  scene.environment = sunsetEnv;
  setBoot(0.62, 'Pouring the street');

  const keepKids = new Set(scene.children);
  world = await buildWorld(scene, physics, loader);
  setBoot(0.88, 'Bleeding the lines');
  chassisGltf = chassisG;
  car = new Lowrider(gltf, meta, physics);
  if (chassisGltf) car.attachChassis(chassisGltf);
  car.chassis.material = world.chassisMat;
  scene.add(car.root);
  hydro = new HydroFX(scene, car);
  parkSrc = car;
  garage.impala = { car, hydro };
  const blobCanvas = document.createElement('canvas');
  blobCanvas.width = blobCanvas.height = 128;
  const bg = blobCanvas.getContext('2d');
  const grd = bg.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  bg.fillStyle = grd;
  bg.fillRect(0, 0, 128, 128);
  const blobTex = new THREE.CanvasTexture(blobCanvas);
  contactBlob = new THREE.Mesh(
    new THREE.CircleGeometry(1.8, 20),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.55 })
  );
  contactBlob.rotation.x = -Math.PI / 2;
  contactBlob.position.y = 0.04;
  scene.add(contactBlob);

  const parked = [
    { x: -24, z: 14.15, yaw: Math.PI / 2, tint: '#42145f' },
    { x: 6, z: 14.15, yaw: Math.PI / 2, tint: '#0b4a32' },
    { x: 22, z: -14.15, yaw: -Math.PI / 2, tint: '#8d1224' },
  ];
  for (const p of parked) {
    const g = parkSrc.makeParked(p.tint);
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.yaw;
    scene.add(g);
    const along = Math.abs(Math.sin(p.yaw)) > 0.5;
    world.solid(p.x, 0.6, p.z, along ? 2.5 : 1.05, 0.6, along ? 1.05 : 2.5);
  }

  // Street life on the block: traffic, the cruise line, parked cars, people, birds, props.
  setBoot(0.93, 'Bringing the block to life');
  try {
    if (DEBUG && /[?&]nolife/.test(location.search)) throw new Error('off by ?nolife');
    life = await createLife({ scene, gltfLoader, quality: state.quality });
    life.addBlock(world);
  } catch (err) { console.warn('street life skipped', err); life = null; }

  blockObjs = scene.children.filter((o) => !keepKids.has(o) && o !== car.root && o !== contactBlob);
  dayEnv = makeDayEnv();
  makeComposer();
  applyNight();
  setBoot(1, 'South Side');
  bootEl.hidden = true;
  state.mode = 'title';
  bindMenus();
  window.addEventListener('resize', () => { applySize(); });
  requestAnimationFrame(frame);
}

function markCarUI() {
  document.querySelectorAll('[data-car]').forEach((b) => b.classList.toggle('on', b.dataset.car === carId));
  document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', car && s.dataset.paint === car.paintId));
}

// Swap the player car (title screen). Each car is built once, then reused when picked again.
async function selectCar(id) {
  if (!CARS[id] || id === carId || carBusy || state.mode !== 'title') return;
  carBusy = true;
  const btn = document.querySelector('[data-car="' + id + '"]');
  const label = btn ? btn.textContent : '';
  if (btn) { btn.textContent = 'Loading…'; btn.disabled = true; }
  try {
    if (!garage[id]) {
      const [meta, gltf] = await Promise.all([
        fetch('assets/' + id + '.meta.json').then((r) => r.json()),
        gltfLoaderRef.loadAsync('assets/' + id + '.glb'),
      ]);
      const c = new Lowrider(gltf, meta, physics);
      if (chassisGltf) c.attachChassis(chassisGltf);
      c.chassis.material = world.chassisMat;
      garage[id] = { car: c, hydro: new HydroFX(scene, c) };
    }
    const old = garage[carId];
    scene.remove(old.car.root);
    physics.removeBody(old.car.chassis);
    const g = garage[id];
    scene.add(g.car.root);
    physics.addBody(g.car.chassis);
    car = g.car; hydro = g.hydro; carId = id;
    car.setHeadlights(state.night);
    const sp = spawnPoint(state.area);
    car.hopInches = 0; car.restNose = null;
    car.reset(sp.x, sp.z, sp.yaw);
    snapCamera();
  } catch (err) {
    console.error('car load failed', err);
  }
  if (btn) { btn.textContent = label; btn.disabled = false; }
  carBusy = false;
  markCarUI();
}

// Title-screen map picker: buttons come from maps.js, so a new map is one line there.
function markMapUI() {
  const def = mapDef();
  document.querySelectorAll('[data-map]').forEach((b) => b.classList.toggle('on', b.dataset.map === state.map));
  const eb = document.getElementById('title-eyebrow');
  if (eb) eb.textContent = def.eyebrow;
  const gc = document.getElementById('go-city');
  if (gc) gc.textContent = def.button;
}
function bindMapPicker() {
  const box = document.getElementById('mappick');
  if (box) {
    for (const m of MAPS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.map = m.id;
      b.textContent = m.name;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); state.map = m.id; markMapUI(); });
      box.appendChild(b);
    }
  }
  window.__setMap = (id) => { if (MAPS.some((m) => m.id === id)) { state.map = id; markMapUI(); } };
  markMapUI();
}

function bindMenus() {
  const start = async (mode, ev, withAudio = true, area = 'block') => {
    if (ev) ev.preventDefault();
    if (withAudio) ui.startRadio();
    ui.resetRound();
    state.resultShown = false;
    state.timer = 45;
    if (area !== state.area || (area === 'city' && cityId !== state.map)) await setArea(area, false);
    state.mode = mode;
    car.hopInches = 0;
    car.restNose = null;
    const sp = spawnPoint(state.area);
    car.reset(sp.x, sp.z, sp.yaw);
    snapCamera();
    if (document.getElementById('q-select').value) {
      const q = document.getElementById('q-select').value;
      if (q !== state.quality) setQuality(q);
    }
  };
  for (const [id, mode] of [['go-cruise', 'cruise'], ['go-contest', 'contest']]) {
    const el = document.getElementById(id);
    el.addEventListener('pointerdown', (e) => start(mode, e));
  }
  document.getElementById('go-city').addEventListener('pointerdown', (e) => start('cruise', e, true, 'city'));
  const goBtnEl = document.getElementById('btn-go');
  if (goBtnEl) goBtnEl.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); goNextPlace(); });
  document.getElementById('btn-area').addEventListener('pointerdown', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    await setArea(state.area === 'city' ? 'block' : 'city', true);
  });
  document.getElementById('go-credits').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    document.getElementById('credits').hidden = false;
  });
  document.getElementById('credits-close').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    document.getElementById('credits').hidden = true;
  });
  document.getElementById('btn-night').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    state.night = !state.night;
    applyNight();
  });
  document.getElementById('btn-cam').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    camMode = camMode === 'chase' ? 'inside' : camMode === 'inside' ? 'hood' : camMode === 'hood' ? 'bumper' : 'chase';
  });
  document.getElementById('q-cycle').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const order = ['low', 'medium', 'high', 'ultra'];
    const next = order[(order.indexOf(state.quality) + 1) % order.length];
    setQuality(next);
  });
  window.__startMode = (mode, area) => start(mode, null, false, area || 'block');
  bindMapPicker();
  for (const btn of document.querySelectorAll('[data-car]')) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectCar(btn.dataset.car);
    });
  }
  const want = new URLSearchParams(location.search).get('car');
  if (want && CARS[want] && want !== 'impala') selectCar(want);
  document.querySelectorAll('[data-paint]').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('on'));
      btn.classList.add('on');
      if (car) car.setPaint(btn.dataset.paint);
    });
  });
  document.getElementById('result-ok').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    state.mode = 'cruise';
    state.resultShown = false;
  });

  document.getElementById('btn-recenter').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    orbit.yawT = 0; orbit.pitchT = 0; orbit.zoomT = 1;
    camMode = 'chase';
  });
  bindOrbit(canvas);
  window.addEventListener('keydown', (e) => {
    if (state.mode !== 'cruise' && state.mode !== 'contest') return;
    if (e.key.toLowerCase() === 'c') camMode = camMode === 'chase' ? 'inside' : camMode === 'inside' ? 'hood' : camMode === 'hood' ? 'bumper' : 'chase';
    if (e.key.toLowerCase() === 'n') { state.night = !state.night; applyNight(); }
    if (e.key.toLowerCase() === 'r') { const sp = spawnPoint(state.area); car.reset(sp.x, sp.z, sp.yaw); }
    if (e.key.toLowerCase() === 't') setArea(state.area === 'city' ? 'block' : 'city', true);
  });
}

function bindOrbit(canvas) {
  const ptrs = new Map();
  let pinch = 0, moved = 0;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const dist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    if (e.target !== canvas || state.mode === 'boot') return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    orbit.held = ptrs.size;
    orbit.idle = 0;
    if (ptrs.size === 1) moved = 0;
    if (ptrs.size === 2) pinch = dist();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    orbit.idle = 0;
    if (ptrs.size >= 2) {
      const d = dist();
      if (pinch > 0 && d > 0) orbit.zoomT = Math.max(ORBIT.zoomMin, Math.min(ORBIT.zoomMax, orbit.zoomT * (pinch / d)));
      pinch = d;
      return;
    }
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved < 4 && state.mode !== 'title') return; // ignore taps
    if (state.mode === 'title') return;
    if (camMode !== 'chase') camMode = 'chase'; // dragging always means "let me look around"
    // Drag right: the car swings right, so the camera moves left around it.
    orbit.yawT = wrap(orbit.yawT - dx * 0.009);
    orbit.pitchT = Math.max(ORBIT.pitchMin, Math.min(ORBIT.pitchMax, orbit.pitchT + dy * 0.006));
  });
  const up = (e) => {
    if (!ptrs.delete(e.pointerId)) return;
    orbit.held = ptrs.size;
    orbit.idle = 0;
    pinch = ptrs.size === 2 ? dist() : 0;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('lostpointercapture', up);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    orbit.zoomT = Math.max(ORBIT.zoomMin, Math.min(ORBIT.zoomMax, orbit.zoomT * Math.exp(e.deltaY * 0.0012)));
    orbit.idle = 0;
  }, { passive: false });
  // iOS Safari: stop pinch from zooming the page and drags from rubber-banding it.
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, (e) => e.preventDefault());
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}

function setQuality(name) {
  if (city) city.setQuality(name);
  if (!PRESETS[state.quality]) state.quality = autoPreset();
  if (!PRESETS[name]) return;
  state.quality = name;
  const p = PRESETS[name];
  renderer.shadowMap.type = name === 'low' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  sun.shadow.mapSize.set(p.shadow, p.shadow);
  sun.shadow.map = null;
  makeComposer();
  applySize();
  applyNight();
}

function updateCamera(dt) {
  const root = car.root;
  if (DEBUG && window.__camFree) { const f = window.__camFree; camera.position.set(f.p[0], f.p[1], f.p[2]); camera.lookAt(f.l[0], f.l[1], f.l[2]); return; }
  root.getWorldDirection(forward);
  // Object3D.getWorldDirection on a mesh is its +Z axis, which is our nose.
  if (state.mode === 'title') {
    const t = performance.now() * 0.001;
    const ang = t * 0.18;
    desired.set(root.position.x + Math.sin(ang) * 8.4, 1.65, root.position.z + Math.cos(ang) * 8.4);
    lookAt.lerp(new THREE.Vector3(root.position.x, 0.85, root.position.z), 1 - Math.exp(-dt * 4));
    camPos.lerp(desired, 1 - Math.exp(-dt * 2.2));
    camera.position.copy(camPos);
    camera.lookAt(lookAt);
    camera.fov = 42;
    camera.updateProjectionMatrix();
    return;
  }
  // Damped orbit. While driving it eases back behind the car after the finger lifts;
  // parked or hopping it stays exactly where it was left.
  orbit.idle += dt;
  const driving = Math.abs(car.speed) > 2;
  if (!orbit.held && driving && orbit.idle > 1.0) {
    const back = Math.exp(-dt * 2.2);
    orbit.yawT *= back; orbit.pitchT *= back;
    if (Math.abs(orbit.yawT) < 0.002) orbit.yawT = 0;
    if (Math.abs(orbit.pitchT) < 0.002) orbit.pitchT = 0;
  }
  const od = 1 - Math.exp(-dt * 12);
  orbit.yaw += Math.atan2(Math.sin(orbit.yawT - orbit.yaw), Math.cos(orbit.yawT - orbit.yaw)) * od;
  orbit.pitch += (orbit.pitchT - orbit.pitch) * od;
  orbit.zoom += (orbit.zoomT - orbit.zoom) * od;

  const wantNear = camMode === 'inside' ? 0.05 : 0.25;
  if (camera.near !== wantNear) { camera.near = wantNear; camera.updateProjectionMatrix(); }
  if (camMode === 'inside' || camMode === 'hood' || camMode === 'bumper') {
    // inside: the driver's seat (left side), looking through the windshield; it tips with the car on every hop
    const cm = car.meta.cam || {};
    const p = camMode === 'inside' ? new THREE.Vector3(...(cm.inside || [-0.36, 1.16, 0.1])) : camMode === 'hood' ? new THREE.Vector3(...(cm.hood || [0, 1.12, 0.85])) : new THREE.Vector3(...(cm.bumper || [0, 0.48, 2.25]));
    const target = camMode === 'inside' ? new THREE.Vector3(...(cm.insideLook || [-0.2, 1.0, 8])) : camMode === 'hood' ? new THREE.Vector3(0, 0.95, 8) : new THREE.Vector3(0, 0.4, 12);
    root.localToWorld(p);
    root.localToWorld(target);
    camera.position.lerp(p, 1 - Math.exp(-dt * 10));
    camera.lookAt(target);
    camera.fov = camMode === 'inside' ? 74 : camMode === 'hood' ? 68 : 72;
    camera.updateProjectionMatrix();
    return;
  }

  const speed = Math.abs(car.speed);
  const back = forward.clone().multiplyScalar(-1);
  const side = new THREE.Vector3().crossVectors(up, back).normalize();
  const el = Math.max(0.04, Math.min(1.3, 0.279 + orbit.pitch));
  const dist = (8.53 + speed * 0.08) * orbit.zoom;
  const flat = Math.cos(el) * dist;
  desired.copy(root.position)
    .addScaledVector(back, Math.cos(orbit.yaw) * flat)
    .addScaledVector(side, Math.sin(orbit.yaw) * flat);
  desired.y = Math.max(root.position.y + Math.sin(el) * dist, 0.4);
  const manual = orbit.held || Math.abs(orbit.yaw - orbit.yawT) + Math.abs(orbit.pitch - orbit.pitchT) + Math.abs(orbit.zoom - orbit.zoomT) > 0.004;
  const k = 1 - Math.exp(-dt * (manual ? 14 : 3.4));
  camPos.lerp(desired, k);
  // Look just ahead of the nose when behind the car, at the car's middle when orbiting around it.
  const ahead = 1.4 * Math.max(0, Math.cos(orbit.yaw));
  const focus = root.position.clone().addScaledVector(forward, ahead).addScaledVector(up, 0.7);
  lookAt.lerp(focus, 1 - Math.exp(-dt * (manual ? 14 : 6)));
  camera.position.copy(camPos);
  camera.lookAt(lookAt);
  if (Math.abs(camera.fov - 52) > 0.1) {
    camera.fov = 52;
    camera.updateProjectionMatrix();
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.2, (now - last) / 1000);
  last = now;
  const input = ui.sample();
  if (DEBUG && window.__pause) acc = 0;
  if (state.mode === 'title') { input.hop = false; input.three = false; }
  if (state.mode === 'cruise' || state.mode === 'contest' || state.mode === 'title') {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 10) {
      if (state.mode === 'title') {
        car.chassis.velocity.x *= 0.9;
        car.chassis.velocity.z *= 0.9;
      }
      car.prePhysics(STEP, state.mode === 'title' ? { throttle: 0, brake: 0, steer: 0, reverse: false, pump: {}, dump: {}, dumpAll: false, hop: false, three: false, stand: false, dance: false } : input, state.mode);
      physics.step(STEP);
      acc -= STEP;
      n++;
    }
    car.postPhysics();
  }
  if (hydro) hydro.update(Math.min(dt, 0.05), state.mode === 'cruise' || state.mode === 'contest');
  if (state.mode === 'contest') {
    state.timer -= dt;
    if (state.timer < 0) state.timer = 0;
  }
  if ((state.mode === 'cruise' || state.mode === 'contest') && car) ui.remember(car.hopInches);

  if (contactBlob && car) {
    contactBlob.position.x = car.root.position.x;
    contactBlob.position.z = car.root.position.z;
    contactBlob.material.opacity = state.night ? 0.35 : 0.5;
  }
  if (state.area === 'city' && city && car && state.mode !== 'title') {
    const b = city.checkBounds(car.root.position.x, car.root.position.z);
    if (b) { car.reset(b.x, b.z, b.yaw); snapCamera(); }
    else city.collide(car);
  }
  if (life && car) life.update(dt, { camera, car, key: state.area === 'city' ? cityId : 'block', playing: state.mode === 'cruise' || state.mode === 'contest' });
  updateCamera(dt);
  skyDome.position.copy(camera.position);
  if (city && state.area === 'city') city.update(dt, camera);
  const p = PRESETS[state.quality];
  const map = p.shadow;
  sun.shadow.mapSize.set(map, map);
  const follow = car ? car.root.position : new THREE.Vector3();
  if (state.area === 'city' && !state.night) sun.position.set(follow.x + SUN_DIR.x * 26, SUN_DIR.y * 26, follow.z + SUN_DIR.z * 26);
  else sun.position.set(follow.x + (state.night ? -16 : 22), state.night ? 22 : 16, follow.z + (state.night ? -10 : 8));
  sun.target.position.set(follow.x, 0.5, follow.z);
  sun.target.updateMatrixWorld();

  if (composer && (p.ssao || p.bloom)) composer.render();
  else renderer.render(scene, camera);

  state.speed = car ? car.speed : 0;
  state.liveInches = car ? car.liveInches : 0;
  state.rams = car ? {
    FL: car.corners.FL.ext, FR: car.corners.FR.ext, RL: car.corners.RL.ext, RR: car.corners.RR.ext,
  } : null;
  state.np = ui.npTitle();
  ui.paint(state);

  const fps = dt > 0 ? 1 / dt : 60;
  if ((state.mode === 'cruise' || state.mode === 'contest') && fps < 30) fpsDrop++;
  else fpsDrop = Math.max(0, fpsDrop - 1);
  const qualityLocked = new URLSearchParams(location.search).has('quality');
  if (!qualityLocked && fpsDrop > 40 && state.quality !== 'low') {
    const order = ['ultra', 'high', 'medium', 'low'];
    const next = order[Math.min(order.length - 1, order.indexOf(state.quality) + 1)];
    fpsDrop = 0;
    setQuality(next);
  }

  const audio = ui.audio;
  window.__LL = {
    ready: state.mode !== 'boot',
    mode: state.mode,
    quality: state.quality,
    night: state.night,
    area: state.area,
    pos: car ? { x: car.root.position.x, y: car.root.position.y, z: car.root.position.z } : null,
    speed: state.speed,
    vel: car ? { x: car.chassis.velocity.x, y: car.chassis.velocity.y, z: car.chassis.velocity.z } : null,
    pitch: car ? car.root.rotation.x : 0,
    roll: car ? car.root.rotation.z : 0,
    rams: state.rams,
    wheelLift: car ? { ...car.wheelLift } : null,
    cam: { yaw: +orbit.yaw.toFixed(3), pitch: +orbit.pitch.toFixed(3), zoom: +orbit.zoom.toFixed(3), yawT: +orbit.yawT.toFixed(3), mode: camMode },
    hopInches: car ? car.hopInches : 0,
    grounded: car ? car.groundedCount : 0,
    fwd: car ? car.debugFwd : null,
    throttle: car ? car.throttleOut : 0,
    liveInches: state.liveInches,
    best: ui.best,
    audio: { src: audio.src || '', paused: audio.paused, volume: audio.volume },
  };
}

window.addEventListener('error', (e) => {
  if (!e.error) return;
  const el = document.getElementById('boot-label');
  if (el && !bootEl.hidden) el.textContent = 'Something stalled. Reload.';
});

boot().catch((err) => {
  console.error(err);
  document.getElementById('boot-label').textContent = 'Could not load the block.';
});
