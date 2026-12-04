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
import { Lowrider } from './vehicle.js';
import { buildWorld } from './world.js';
import { createUI } from './ui.js';

const PRESETS = {
  low: { dpr: 1, shadow: 512, ssao: false, bloom: false, aa: false },
  medium: { dpr: 1.15, shadow: 1024, ssao: false, bloom: true, bloomStrength: 0.22, aa: true },
  high: { dpr: 1.5, shadow: 2048, ssao: true, bloom: true, bloomStrength: 0.32, aa: true },
  ultra: { dpr: 1.85, shadow: 4096, ssao: true, bloom: true, bloomStrength: 0.38, aa: true },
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
  quality: (new URLSearchParams(location.search).get('quality')) || autoPreset(),
  timer: 45,
  speed: 0,
  liveInches: 0,
  np: '',
  rams: null,
  resultShown: false,
};

let renderer, scene, camera, composer, car, physics, sun, hemi, skyMat, world;
let sunsetEnv, nightEnv;
let lookX = 0, lookY = 0, lookVX = 0, lookVY = 0;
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
    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), p.bloomStrength, 0.4, 0.86);
    composer.addPass(bloom);
  }
  composer.addPass(new OutputPass());
}

function applyNight() {
  const night = state.night;
  renderer.toneMappingExposure = night ? 0.7 : 1.02;
  scene.environment = night ? nightEnv : sunsetEnv;
  skyMat.uniforms.top.value.set(night ? '#07091a' : '#24365f');
  skyMat.uniforms.horizon.value.set(night ? '#1a2040' : '#f0a36a');
  skyMat.uniforms.bottom.value.set(night ? '#05060c' : '#c46a3a');
  scene.fog.color.set(night ? '#121628' : '#e0b08a');
  scene.fog.density = night ? 0.018 : 0.011;
  sun.color.set(night ? '#9bb4e0' : '#ffb15a');
  sun.intensity = night ? 0.18 : 3.6;
  hemi.color.set(night ? '#1c2744' : '#ffd2a8');
  hemi.groundColor.set(night ? '#07080c' : '#3a2a22');
  hemi.intensity = night ? 0.35 : 0.55;
  const preset = PRESETS[state.quality];
  const count = preset.shadow <= 512 ? 4 : world.lamps.length;
  world.lamps.forEach((lamp, i) => {
    const on = night && i < count;
    lamp.spot.intensity = on ? 8 : 0;
    lamp.head.material.emissiveIntensity = night ? 1.6 : 0.02;
  });
  world.glassMat.emissiveIntensity = night ? 0.85 : 0.04;
  if (car) car.setHeadlights(night);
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
  camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.15, 280);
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
  const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), skyMat);
  scene.add(sky);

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
  const [meta, gltf, envA, envB] = await Promise.all([
    fetch('assets/impala.meta.json').then((r) => r.json()),
    gltfLoader.loadAsync('assets/impala.glb'),
    loadHDR('assets/hdri/sunset.hdr'),
    loadHDR('assets/hdri/night.hdr'),
  ]);
  sunsetEnv = envA;
  nightEnv = envB;
  scene.environment = sunsetEnv;
  setBoot(0.62, 'Pouring the street');

  world = await buildWorld(scene, physics, loader);
  setBoot(0.88, 'Bleeding the lines');
  car = new Lowrider(gltf, meta, physics);
  car.chassis.material = world.chassisMat;
  scene.add(car.root);

  const parked = [
    { x: -24, z: 14.15, yaw: Math.PI / 2, tint: '#c81d25' },
    { x: 6, z: 14.15, yaw: Math.PI / 2, tint: '#f2c14e' },
    { x: 22, z: -14.15, yaw: -Math.PI / 2, tint: '#2f6fed' },
  ];
  for (const p of parked) {
    const g = car.makeParked(p.tint);
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.yaw;
    scene.add(g);
    const along = Math.abs(Math.sin(p.yaw)) > 0.5;
    world.solid(p.x, 0.6, p.z, along ? 2.5 : 1.05, 0.6, along ? 1.05 : 2.5);
  }

  makeComposer();
  applyNight();
  setBoot(1, 'South Side');
  bootEl.hidden = true;
  state.mode = 'title';
  bindMenus();
  window.addEventListener('resize', () => { applySize(); });
  requestAnimationFrame(frame);
}

function bindMenus() {
  const start = (mode, ev, withAudio = true) => {
    if (ev) ev.preventDefault();
    if (withAudio) ui.startRadio();
    ui.resetRound();
    state.resultShown = false;
    state.timer = 45;
    state.mode = mode;
    car.hopInches = 0;
    car.restNose = null;
    car.reset(-8, 17, Math.PI / 2);
    if (document.getElementById('q-select').value) {
      const q = document.getElementById('q-select').value;
      if (q !== state.quality) setQuality(q);
    }
  };
  for (const [id, mode] of [['go-cruise', 'cruise'], ['go-contest', 'contest']]) {
    const el = document.getElementById(id);
    el.addEventListener('pointerdown', (e) => start(mode, e));
  }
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
    camMode = camMode === 'chase' ? 'hood' : camMode === 'hood' ? 'bumper' : 'chase';
  });
  document.getElementById('q-cycle').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const order = ['low', 'medium', 'high', 'ultra'];
    const next = order[(order.indexOf(state.quality) + 1) % order.length];
    setQuality(next);
  });
  window.__startMode = (mode) => start(mode, null, false);
  document.getElementById('result-ok').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    state.mode = 'cruise';
    state.resultShown = false;
  });

  let dragging = false;
  let lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.target !== canvas) return;
    dragging = true;
    lx = e.clientX; ly = e.clientY;
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    lookVX += (e.clientX - lx) * 0.005;
    lookVY += (e.clientY - ly) * 0.003;
    lx = e.clientX; ly = e.clientY;
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('keydown', (e) => {
    if (state.mode !== 'cruise' && state.mode !== 'contest') return;
    if (e.key.toLowerCase() === 'c') camMode = camMode === 'chase' ? 'hood' : camMode === 'hood' ? 'bumper' : 'chase';
    if (e.key.toLowerCase() === 'n') { state.night = !state.night; applyNight(); }
    if (e.key.toLowerCase() === 'r') car.reset(-8, 17, Math.PI / 2);
  });
}

function setQuality(name) {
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
  root.getWorldDirection(forward);
  // Object3D.getWorldDirection is the -Z axis. Our nose is +Z, so flip it.
  forward.multiplyScalar(-1);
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
  lookX += lookVX;
  lookY += lookVY;
  lookVX = 0; lookVY = 0;
  lookX = Math.max(-1.2, Math.min(1.2, lookX));
  lookY = Math.max(-0.25, Math.min(0.55, lookY));
  if (camMode !== 'chase') { lookX *= 0.9; lookY *= 0.9; }
  else {
    lookX *= Math.exp(-dt * 1.4);
    lookY *= Math.exp(-dt * 1.4);
  }

  if (camMode === 'hood' || camMode === 'bumper') {
    const p = camMode === 'hood' ? new THREE.Vector3(0, 1.12, 0.85) : new THREE.Vector3(0, 0.48, 2.25);
    const target = camMode === 'hood' ? new THREE.Vector3(0, 0.95, 8) : new THREE.Vector3(0, 0.4, 12);
    root.localToWorld(p);
    root.localToWorld(target);
    camera.position.lerp(p, 1 - Math.exp(-dt * 10));
    camera.lookAt(target);
    camera.fov = camMode === 'hood' ? 68 : 72;
    camera.updateProjectionMatrix();
    return;
  }

  const speed = Math.abs(car.speed);
  const back = forward.clone().multiplyScalar(-1);
  const side = new THREE.Vector3().crossVectors(up, back).normalize();
  desired.copy(root.position)
    .addScaledVector(back, 8.2 + speed * 0.08)
    .addScaledVector(up, 2.35)
    .addScaledVector(side, lookX * 2.4);
  desired.y += lookY * 1.4;
  const k = 1 - Math.exp(-dt * 3.4);
  camPos.lerp(desired, k);
  const focus = root.position.clone().addScaledVector(forward, 1.4).addScaledVector(up, 0.7);
  lookAt.lerp(focus, 1 - Math.exp(-dt * 6));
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
  if (state.mode === 'title') { input.hop = false; input.three = false; }
  if (state.mode === 'cruise' || state.mode === 'contest' || state.mode === 'title') {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 10) {
      if (state.mode === 'title') {
        car.chassis.velocity.x *= 0.9;
        car.chassis.velocity.z *= 0.9;
      }
      car.prePhysics(STEP, state.mode === 'title' ? { throttle: 0, brake: 0, steer: 0, reverse: false, pump: {}, dump: {}, dumpAll: false, hop: false, three: false } : input, state.mode);
      physics.step(STEP);
      acc -= STEP;
      n++;
    }
    car.postPhysics();
  }
  if (state.mode === 'contest') {
    state.timer -= dt;
    if (state.timer < 0) state.timer = 0;
  }
  if ((state.mode === 'cruise' || state.mode === 'contest') && car) ui.remember(car.hopInches);

  updateCamera(dt);
  const p = PRESETS[state.quality];
  const map = p.shadow;
  sun.shadow.mapSize.set(map, map);
  const follow = car ? car.root.position : new THREE.Vector3();
  sun.position.set(follow.x + (state.night ? -16 : 22), state.night ? 22 : 16, follow.z + (state.night ? -10 : 8));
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
    pos: car ? { x: car.root.position.x, y: car.root.position.y, z: car.root.position.z } : null,
    speed: state.speed,
    vel: car ? { x: car.chassis.velocity.x, y: car.chassis.velocity.y, z: car.chassis.velocity.z } : null,
    pitch: car ? car.root.rotation.x : 0,
    roll: car ? car.root.rotation.z : 0,
    rams: state.rams,
    wheelLift: car ? { ...car.wheelLift } : null,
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
