import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GROUND, CHASSIS } from './vehicle.js';

const ROAD_Y = 0.0;

function tex(loader, url, repeat, colorSpace) {
  return loader.loadAsync(url).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = 4;
    t.colorSpace = colorSpace;
    return t;
  });
}

async function pbr(loader, name, repeat, tint, withRough = true) {
  const base = `assets/tex/${name}`;
  const jobs = [
    tex(loader, `${base}_diff.webp`, repeat, THREE.SRGBColorSpace),
    tex(loader, `${base}_nor.webp`, repeat, THREE.LinearSRGBColorSpace),
  ];
  if (withRough) jobs.push(tex(loader, `${base}_rough.webp`, repeat, THREE.LinearSRGBColorSpace));
  const [map, normalMap, roughnessMap] = await Promise.all(jobs);
  return new THREE.MeshStandardMaterial({
    map, normalMap, roughnessMap: roughnessMap || null,
    color: tint || '#ffffff',
    roughness: roughnessMap ? 1 : 0.86,
    metalness: name === 'iron' ? 0.75 : 0,
    envMapIntensity: name === 'iron' ? 0.8 : 0.55,
  });
}

export function canvasTex(draw, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function gable(w, d, rise) {
  const hw = w / 2, hd = d / 2;
  const v = new Float32Array([
    -hw, 0, -hd,  hw, 0, -hd,  hw, 0, hd,  -hw, 0, hd,
    0, rise, -hd,  0, rise, hd,
  ]);
  const i = [
    0, 1, 4,  1, 2, 5,  1, 5, 4,  2, 3, 5,  3, 0, 4,  3, 4, 5,
    0, 4, 1,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  g.setIndex(i);
  g.computeVertexNormals();
  return g;
}

export function label(text, sub, bg, fg) {
  return canvasTex((g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e7c27a';
    g.lineWidth = 8;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = fg;
    g.font = '700 92px "Bebas Neue", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, sub ? h * 0.40 : h * 0.52);
    if (sub) {
      g.font = '600 36px Barlow, sans-serif';
      g.fillStyle = '#f4efe6';
      g.fillText(sub, w / 2, h * 0.72);
    }
  }, 1024, 256);
}

export function frondMap() {
  return canvasTex((g, w, h) => {
    g.clearRect(0, 0, w, h);
    const mid = w / 2;
    g.strokeStyle = '#1a4a24';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(mid, 6);
    g.lineTo(mid, h - 4);
    g.stroke();
    for (let i = 0; i < 18; i++) {
      const y = 16 + i * ((h - 30) / 18);
      const len = 18 + (1 - i / 18) * (w * 0.42);
      const lean = 0.55 + i * 0.03;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(mid, y);
        g.quadraticCurveTo(mid + s * len * 0.4, y + 8, mid + s * len, y + len * lean * 0.15);
        g.lineWidth = 7 - i * 0.2;
        const shade = 70 + i * 6;
        g.strokeStyle = `rgb(${18 + i}, ${shade + 40}, ${28 + i})`;
        g.stroke();
      }
    }
  }, 512, 1024);
}

export async function buildWorld(scene, physics, loader) {
  const [asphalt, concrete, stucco, roof, iron, bark, ground, brick, wood, sidewalk] = await Promise.all([
    pbr(loader, 'asphalt', [8, 8]),
    pbr(loader, 'concrete', [4, 4], '#d9d3c8'),
    pbr(loader, 'stucco', [2.2, 2.2]),
    pbr(loader, 'roof', [3.2, 2.4], '#a24b32', false),
    pbr(loader, 'iron', [2, 1], '#c5ced4'),
    pbr(loader, 'bark', [1, 3], '#8a6a45', false),
    pbr(loader, 'ground', [12, 12], '#c2a57a'),
    pbr(loader, 'brick', [1.7, 1.7]),
    pbr(loader, 'wood', [2.4, 1.1], '#e7d3b0'),
    pbr(loader, 'walk', [6, 6], '#e4ddd2'),
  ]);
  brick.envMapIntensity = 0.35;
  stucco.envMapIntensity = 0.28;
  wood.envMapIntensity = 0.3;
  sidewalk.envMapIntensity = 0.25;
  asphalt.roughness = 0.92;
  ground.roughness = 1;

  const groundMat = new CANNON.Material('ground');
  const chassisMat = new CANNON.Material('chassis');
  physics.addContactMaterial(new CANNON.ContactMaterial(groundMat, chassisMat, {
    // No friction on the body box: a frame corner, bumper or sill scraping the street (laid out, one corner
    // locked up, a bumper stand) slides and throws sparks; the tires do all the gripping. With friction here
    // (cannon caps it per contact point, not by load) a scraping corner glued the car and GAS went dead.
    friction: 0, restitution: 0.02,
  }));
  const plane = new CANNON.Body({
    mass: 0, material: groundMat,
    collisionFilterGroup: GROUND, collisionFilterMask: CHASSIS,
  });
  plane.addShape(new CANNON.Plane());
  plane.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  plane.position.y = ROAD_Y;
  physics.addBody(plane);

  function solid(x, y, z, hx, hy, hz) {
    const b = new CANNON.Body({
      mass: 0, material: groundMat,
      collisionFilterGroup: GROUND, collisionFilterMask: CHASSIS,
    });
    b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
    b.position.set(x, y, z);
    physics.addBody(b);
    return b;
  }

  const dirt = new THREE.Mesh(new THREE.CircleGeometry(220, 48), ground);
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.y = -0.02;
  dirt.receiveShadow = true;
  scene.add(dirt);

  // Donut of pavement: outer 80 x 44, inner hole 56 x 24.
  const roadShape = new THREE.Shape();
  roadShape.moveTo(-40, -22); roadShape.lineTo(40, -22); roadShape.lineTo(40, 22); roadShape.lineTo(-40, 22); roadShape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-28, -12); hole.lineTo(28, -12); hole.lineTo(28, 12); hole.lineTo(-28, 12); hole.closePath();
  roadShape.holes.push(hole);
  const roadGeo = new THREE.ShapeGeometry(roadShape, 8);
  const uv = roadGeo.attributes.uv;
  const pos = roadGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) * 0.09, pos.getY(i) * 0.09);
  roadGeo.rotateX(-Math.PI / 2);
  const road = new THREE.Mesh(roadGeo, asphalt);
  road.position.y = 0.01;
  road.receiveShadow = true;
  scene.add(road);

  const walkShape = new THREE.Shape();
  walkShape.moveTo(-46, -28); walkShape.lineTo(46, -28); walkShape.lineTo(46, 28); walkShape.lineTo(-46, 28); walkShape.closePath();
  const walkHole = new THREE.Path();
  walkHole.moveTo(-40, -22); walkHole.lineTo(40, -22); walkHole.lineTo(40, 22); walkHole.lineTo(-40, 22); walkHole.closePath();
  walkShape.holes.push(walkHole);
  const innerWalk = new THREE.Path();
  // sidewalk ring only — inner block is yards, not walk. (hole already removes the road)
  const walkGeo = new THREE.ShapeGeometry(walkShape, 4);
  const wuv = walkGeo.attributes.uv;
  const wp = walkGeo.attributes.position;
  for (let i = 0; i < wp.count; i++) wuv.setXY(i, wp.getX(i) * 0.16, wp.getY(i) * 0.16);
  walkGeo.rotateX(-Math.PI / 2);
  const walk = new THREE.Mesh(walkGeo, sidewalk);
  walk.position.y = 0.07;
  walk.receiveShadow = true;
  scene.add(walk);
  void innerWalk;

  // Curbs. Low enough that the Impala's frame can creep over them.
  const curbMat = concrete.clone();
  curbMat.color = new THREE.Color('#cfc6b8');
  function curb(x, z, hx, hz) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 0.12, hz * 2), curbMat);
    m.position.set(x, 0.07, z);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    solid(x, 0.06, z, hx, 0.06, hz);
  }
  curb(0, 22.2, 40, 0.16);
  curb(0, -22.2, 40, 0.16);
  curb(40.2, 0, 0.16, 22);
  curb(-40.2, 0, 0.16, 22);
  curb(0, 11.8, 28, 0.16);
  curb(0, -11.8, 28, 0.16);
  curb(28.2, 0, 0.16, 12);
  curb(-28.2, 0, 0.16, 12);

  // Lane paint.
  const paint = new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.7 });
  const yellow = new THREE.MeshStandardMaterial({ color: '#e2b43a', roughness: 0.65 });
  function stripe(x, z, w, d, mat, yaw) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, d), mat);
    m.position.set(x, 0.025, z);
    if (yaw) m.rotation.y = yaw;
    m.receiveShadow = true;
    scene.add(m);
  }
  for (let x = -36; x <= 36; x += 4) {
    stripe(x, 17, 1.8, 0.1, yellow);
    stripe(x, -17, 1.8, 0.1, yellow);
  }
  for (let z = -8; z <= 8; z += 4) {
    stripe(34, z, 0.1, 1.8, yellow);
    stripe(-34, z, 0.1, 1.8, yellow);
  }
  stripe(0, 21.5, 78, 0.12, paint);
  stripe(0, 12.5, 54, 0.12, paint);
  stripe(0, -21.5, 78, 0.12, paint);
  stripe(0, -12.5, 54, 0.12, paint);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#b7c9d4',
    roughness: 0.035,
    metalness: 0.08,
    transparent: true,
    opacity: 0.42,
    envMapIntensity: 2.1,
    emissive: new THREE.Color('#ffc48a'),
    emissiveIntensity: 0.02,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: '#3d2a22', roughness: 0.62, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.48 });
  const windowGroup = [];
  const neons = [];

  function wallMat(style, tint) {
    const src = style === 'brick' ? brick : style === 'wood' ? wood : stucco;
    const m = src.clone();
    m.color = new THREE.Color(tint);
    m.envMapIntensity = 0.32;
    return m;
  }

  function addWindow(g, x, y, z, bars) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.42, 0.14), trimMat);
    frame.position.set(x, y, z);
    frame.castShadow = false;
    g.add(frame);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 0.28), concrete);
    sill.position.set(x, y - 0.72, z + 0.08);
    sill.castShadow = true;
    g.add(sill);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.12), glassMat);
    pane.position.set(x, y, z + 0.08);
    g.add(pane);
    windowGroup.push(pane);
    if (bars) {
      for (let i = -1; i <= 1; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.2, 0.03), iron);
        bar.position.set(x + i * 0.24, y, z + 0.12);
        g.add(bar);
      }
    }
  }

  function house({ x, z, w, d, h, rot = 0, color, style = 'stucco', porch = true, bars = false }) {
    const g = new THREE.Group();
    const wall = wallMat(style, color);
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wall);
    body.position.y = 0.32 + h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const found = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, 0.36, d + 0.18), concrete);
    found.position.y = 0.18;
    found.receiveShadow = true;
    found.castShadow = true;
    g.add(found);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.1, d + 0.08), trimMat);
    belt.position.y = 0.36;
    g.add(belt);
    const rf = gable(w + 0.55, d + 0.5, Math.max(1.15, h * 0.42));
    const roofMesh = new THREE.Mesh(rf, roof);
    roofMesh.position.y = 0.32 + h;
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    g.add(roofMesh);
    const eave = new THREE.Mesh(new THREE.BoxGeometry(w + 0.85, 0.1, d + 0.7), wood);
    eave.position.y = 0.32 + h - 0.02;
    eave.castShadow = true;
    g.add(eave);

    const faceZ = d / 2 + 0.04;
    if (porch) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.1, 1.55), wood);
      slab.position.set(0, 0.42, faceZ + 0.55);
      slab.castShadow = true;
      slab.receiveShadow = true;
      g.add(slab);
      const awn = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.07, 1.7), iron);
      awn.position.set(0, 0.32 + h * 0.72, faceZ + 0.7);
      awn.rotation.x = 0.14;
      awn.castShadow = true;
      g.add(awn);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, h * 0.7, 10), trimMat);
        post.position.set(s * w * 0.32, 0.42 + h * 0.35, faceZ + 1.05);
        post.castShadow = true;
        g.add(post);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 0.08, 0.06), wood);
        rail.position.set(s * w * 0.16, 0.95, faceZ + 1.05);
        g.add(rail);
      }
    }
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.15, 0.12), trimMat);
    doorFrame.position.set(porch ? -w * 0.12 : 0, 0.32 + 1.05, faceZ);
    g.add(doorFrame);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.82, 1.95, 0.08), doorMat);
    door.position.set(porch ? -w * 0.12 : 0, 0.32 + 1.02, faceZ + 0.04);
    door.castShadow = true;
    g.add(door);

    const wins = porch ? [-w * 0.30, w * 0.22] : [-w * 0.24, w * 0.24];
    for (const wx of wins) addWindow(g, wx, 0.32 + h * 0.55, faceZ, bars);
    const ac = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.36), iron);
    ac.position.set(w / 2 + 0.12, 0.32 + h * 0.58, 0);
    ac.castShadow = true;
    g.add(ac);

    g.position.set(x, 0, z);
    g.rotation.y = rot;
    scene.add(g);
    const yaw90 = Math.abs(Math.sin(rot)) > 0.5;
    solid(x, (0.32 + h) / 2, z, (yaw90 ? d : w) / 2, (0.32 + h) / 2, (yaw90 ? w : d) / 2);
    return g;
  }

  const styles = [
    ['stucco', '#f4e2c4'], ['brick', '#ffffff'], ['wood', '#f0d7b0'],
    ['stucco', '#e7c2a4'], ['brick', '#f3e6dc'], ['stucco', '#efe6d4'],
    ['wood', '#e8c99a'], ['stucco', '#f7d7c4'], ['brick', '#ffffff'],
  ];
  const row = [
    [-30, 27], [-18, 27.2], [-6, 26.6], [8, 27.4], [20, 26.8], [32, 27],
    [-30, -27], [-16, -27.3], [-2, -26.7], [12, -27.2], [26, -26.9],
  ];
  row.forEach(([x, z], i) => {
    const [style, color] = styles[i % styles.length];
    house({
      x, z, w: 8.4 + (i % 3) * 0.35, d: 7.4, h: 3.35 + (i % 2) * 0.4,
      rot: z > 0 ? Math.PI : 0,
      color, style,
      bars: i % 2 === 0,
      porch: i % 3 !== 1,
    });
  });
  house({ x: 46, z: 8, w: 7.6, d: 9.2, h: 3.6, rot: -Math.PI / 2, color: '#ffffff', style: 'brick', bars: true });
  house({ x: 46.2, z: -8, w: 7.4, d: 8.6, h: 3.3, rot: -Math.PI / 2, color: '#f6e0c8', style: 'stucco', porch: true });
  house({ x: -46, z: 6, w: 7.8, d: 8.8, h: 3.5, rot: Math.PI / 2, color: '#ead2a4', style: 'wood', bars: true });
  house({ x: -46.2, z: -9, w: 8.1, d: 8.2, h: 3.7, rot: Math.PI / 2, color: '#ffffff', style: 'brick' });

  // Taqueria on the inside corner, facing the south cruise lane.
  const tacoSign = label('TAQUERIA SOL', 'SOUTH SIDE', '#8e1d1d', '#f6e27a');
  const taco = new THREE.Group();
  const tacoWall = wallMat('stucco', '#f6e7c1');
  const tacoBody = new THREE.Mesh(new THREE.BoxGeometry(11, 3.4, 7), tacoWall);
  tacoBody.position.y = 1.7;
  tacoBody.castShadow = true;
  tacoBody.receiveShadow = true;
  taco.add(tacoBody);
  const awningTex = canvasTex((g, w, h) => {
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 2 ? '#f4efe6' : '#c4342c';
      g.fillRect(i * (w / 12), 0, w / 12 + 1, h);
    }
  }, 512, 128);
  const awning = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.08, 2.2), new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.6 }));
  awning.position.set(0, 3.15, 4.4);
  awning.rotation.x = 0.18;
  awning.castShadow = true;
  taco.add(awning);
  const tacoMat = new THREE.MeshStandardMaterial({ map: tacoSign, roughness: 0.4, emissive: '#ffb15a', emissiveIntensity: 0.45, emissiveMap: tacoSign });
  neons.push(tacoMat);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.35, 0.12), tacoMat);
  sign.position.set(0, 4.15, 3.4);
  sign.castShadow = true;
  taco.add(sign);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(6, 1.05, 0.7), wallMat('stucco', '#efe6d4'));
  counter.position.set(-1.5, 0.7, 4.7);
  taco.add(counter);
  for (const s of [-2.2, 0, 2.2]) {
    const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.7, 12), iron);
    stool.position.set(s, 0.4, 5.5);
    taco.add(stool);
  }
  // Storefront glass.
  const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.8), glassMat);
  frontGlass.position.set(2.4, 1.7, 3.52);
  taco.add(frontGlass);
  windowGroup.push(frontGlass);
  taco.position.set(-14, 0, -4);
  scene.add(taco);
  solid(-14, 1.8, -4, 5.5, 1.8, 3.5);

  const marketSign = label('SOUTH SIDE MARKET', 'OPEN LATE', '#142033', '#f4efe6');
  const market = new THREE.Group();
  const mWall = wallMat('brick', '#f4efe8');
  const mBody = new THREE.Mesh(new THREE.BoxGeometry(12, 4.1, 8), mWall);
  mBody.position.y = 2.05;
  mBody.castShadow = true;
  mBody.receiveShadow = true;
  market.add(mBody);
  const marketMat = new THREE.MeshStandardMaterial({ map: marketSign, emissive: '#7fd0ff', emissiveIntensity: 0.55, emissiveMap: marketSign, roughness: 0.35 });
  neons.push(marketMat);
  const band = new THREE.Mesh(new THREE.BoxGeometry(8.4, 1.15, 0.12), marketMat);
  band.position.set(0, 3.5, 4.06);
  market.add(band);
  const storeGlass = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.1), glassMat);
  storeGlass.position.set(0, 1.7, 4.02);
  market.add(storeGlass);
  windowGroup.push(storeGlass);
  const mDoor = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.08), doorMat);
  mDoor.position.set(-4.6, 1.2, 4.05);
  market.add(mDoor);
  market.position.set(12, 0, 2);
  scene.add(market);
  solid(12, 2.1, 2, 6, 2.1, 4);

  // One inside house so the block isn't a parking lot.
  house({ x: -2, z: 4, w: 8, d: 7, h: 3.4, rot: Math.PI, color: '#ffffff', style: 'brick', bars: true });
  const tireSignMap = label('LLANTAS', 'TIRE SHOP', '#102018', '#7dffb0');
  const tireMat = new THREE.MeshStandardMaterial({ map: tireSignMap, emissive: '#39ff88', emissiveIntensity: 0.7, emissiveMap: tireSignMap, roughness: 0.3 });
  neons.push(tireMat);
  const tireSign = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.05, 0.1), tireMat);
  tireSign.position.set(-46.2, 4.3, -9);
  tireSign.rotation.y = Math.PI / 2;
  scene.add(tireSign);

  // Street blades.
  function blade(text, x, z, yaw) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.2, 8), iron);
    pole.position.set(x, 1.6, z);
    pole.castShadow = true;
    scene.add(pole);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.38, 0.06), new THREE.MeshStandardMaterial({
      map: label(text, '', '#0e4d2c', '#f4efe6'), roughness: 0.5,
    }));
    board.position.set(x, 3.15, z);
    board.rotation.y = yaw;
    scene.add(board);
  }
  blade('S 1ST ST', -30, 23.6, 0);
  blade('OLTORF', 38.4, 8, Math.PI / 2);

  // Palms.
  const frondTex = frondMap();
  const frondMat = new THREE.MeshStandardMaterial({
    map: frondTex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8, color: '#d5e6c8',
  });
  function palm(x, z, h, lean) {
    const g = new THREE.Group();
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, h, 14, 8);
    const arr = trunkGeo.attributes.position;
    for (let i = 0; i < arr.count; i++) {
      const y = arr.getY(i);
      const bend = ((y + h / 2) / h);
      arr.setX(i, arr.getX(i) + lean * bend * bend * 0.8);
    }
    trunkGeo.computeVertexNormals();
    const trunk = new THREE.Mesh(trunkGeo, bark);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    g.add(trunk);
    const crown = new THREE.Group();
    crown.position.set(lean * 0.8, h / 2 - 0.15, 0);
    for (let layer = 0; layer < 2; layer++) {
      const n = layer ? 7 : 10;
      for (let i = 0; i < n; i++) {
        const leaf = new THREE.Mesh(new THREE.PlaneGeometry(layer ? 0.85 : 1.15, layer ? 2.2 : 3.1), frondMat);
        leaf.rotation.y = (i / n) * Math.PI * 2 + layer * 0.2;
        leaf.rotation.x = (layer ? 1.05 : 0.62) + (i % 3) * 0.08;
        leaf.translateY(layer ? 0.7 : 1.15);
        leaf.castShadow = false;
        crown.add(leaf);
      }
    }
    g.add(crown);
    g.position.set(x, h / 2, z);
    scene.add(g);
    solid(x, h / 2, z, 0.3, h / 2, 0.3);
  }
  [[-24, 23.2], [-8, 23.4], [10, 23.1], [26, 23.5], [-22, -23.2], [4, -23.4], [22, -23.1], [34, 10], [-34, -6], [0, -6]].forEach(([x, z], i) => {
    palm(x, z, 7.2 + (i % 3) * 0.7, (i % 2 ? 0.35 : -0.25));
  });

  // Power poles and a catenary.
  const wireMat = new THREE.MeshStandardMaterial({ color: '#1a1c1f', roughness: 0.6, metalness: 0.3 });
  const poles = [];
  function pole(x, z) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 8.2, 10), bark);
    p.position.set(x, 4.1, z);
    p.castShadow = true;
    scene.add(p);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.1), bark);
    arm.position.set(x, 7.6, z);
    scene.add(arm);
    for (const s of [-0.7, 0, 0.7]) {
      const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.16, 8), trimMat);
      ins.position.set(x + s, 7.75, z);
      scene.add(ins);
    }
    poles.push(new THREE.Vector3(x, 7.7, z));
    solid(x, 4, z, 0.2, 4, 0.2);
  }
  [[-38, 24.5], [-16, 24.6], [8, 24.4], [30, 24.6], [-38, -24.5], [-12, -24.6], [14, -24.4], [36, -24.5]].forEach(([x, z]) => pole(x, z));
  function wire(a, b) {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push(new THREE.Vector3(
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t - Math.sin(Math.PI * t) * 0.7,
        a.z + (b.z - a.z) * t,
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.015, 4, false), wireMat);
    scene.add(m);
  }
  for (let i = 0; i < poles.length - 1; i++) {
    if (Math.abs(poles[i].z - poles[i + 1].z) < 2) wire(poles[i], poles[i + 1]);
  }

  const poolTex = canvasTex((g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,214,150,0.95)');
    grd.addColorStop(0.45, 'rgba(255,170,80,0.35)');
    grd.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  }, 256, 256);
  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTex, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0,
  });
  // Street lamps. Spots and asphalt pools stay off until night.
  const lamps = [];
  function lamp(x, z, yaw) {
    const poleM = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.4, 8), iron);
    poleM.position.set(x, 2.7, z);
    poleM.castShadow = true;
    scene.add(poleM);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.28), new THREE.MeshStandardMaterial({
      color: '#222', emissive: '#ffd9a0', emissiveIntensity: 0.05, metalness: 0.6, roughness: 0.4,
    }));
    head.position.set(x + Math.sin(yaw) * 0.7, 5.35, z + Math.cos(yaw) * 0.7);
    scene.add(head);
    const spot = new THREE.SpotLight('#ffc98a', 0, 22, 0.7, 0.5, 1);
    spot.position.copy(head.position);
    spot.target.position.set(x + Math.sin(yaw) * 4, 0, z + Math.cos(yaw) * 4);
    scene.add(spot);
    scene.add(spot.target);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(3.4, 24), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(x + Math.sin(yaw) * 1.6, 0.045, z + Math.cos(yaw) * 1.6);
    scene.add(pool);
    lamps.push({ head, spot, pool });
    solid(x, 2.7, z, 0.12, 2.7, 0.12);
  }
  [[-20, 23.8, Math.PI], [6, 23.8, Math.PI], [28, 23.8, Math.PI], [-22, -23.8, 0], [8, -23.8, 0], [30, -23.8, 0], [39.2, 0, -Math.PI / 2], [-39.2, 0, Math.PI / 2]].forEach(([x, z, yaw]) => lamp(x, z, yaw));

  // A hand-painted wall, not a copied mural.
  const mural = canvasTex((g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#1c3358');
    sky.addColorStop(0.45, '#e36a3a');
    sky.addColorStop(1, '#f2c14e');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#142033';
    g.fillRect(0, h * 0.62, w, h * 0.38);
    g.fillStyle = '#c81d25';
    g.beginPath();
    g.moveTo(80, h * 0.7);
    g.quadraticCurveTo(180, h * 0.48, 420, h * 0.58);
    g.lineTo(430, h * 0.74);
    g.quadraticCurveTo(200, h * 0.66, 70, h * 0.78);
    g.fill();
    g.fillStyle = '#111';
    g.beginPath(); g.arc(150, h * 0.74, 28, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(340, h * 0.74, 28, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f4efe6';
    g.font = '700 64px "Bebas Neue", Impact, sans-serif';
    g.fillText('SOUTH SIDE', 48, 90);
  }, 512, 512);
  const muralMesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.2), new THREE.MeshStandardMaterial({ map: mural, roughness: 0.8 }));
  muralMesh.position.set(16.2, 2.2, -2);
  muralMesh.rotation.y = -Math.PI / 2;
  scene.add(muralMesh);

  // Chain link along one yard.
  const fenceTex = canvasTex((g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#c5ccd1';
    g.lineWidth = 2;
    for (let i = -h; i < w + h; i += 14) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
      g.beginPath(); g.moveTo(i, h); g.lineTo(i + h, 0); g.stroke();
    }
  }, 256, 128);
  fenceTex.wrapS = fenceTex.wrapT = THREE.RepeatWrapping;
  fenceTex.repeat.set(8, 1);
  function yardFence(x, z, len, yaw) {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.35), new THREE.MeshStandardMaterial({
      map: fenceTex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.55, roughness: 0.35, color: '#d5dde2',
    }));
    mesh.position.y = 0.75;
    g.add(mesh);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.06), iron);
    rail.position.y = 1.42;
    g.add(rail);
    const posts = Math.ceil(len / 2.2);
    for (let i = 0; i <= posts; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.6, 0.07), iron);
      post.position.set(-len / 2 + (len / posts) * i, 0.8, 0);
      post.castShadow = true;
      g.add(post);
    }
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    scene.add(g);
  }
  yardFence(-14, 7.4, 16, 0);
  yardFence(24, -24.2, 12, 0);

  // Sidewalk cracks, drawn once and scattered along the parkway.
  const crack = canvasTex((g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,32,24,0.85)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(w * 0.1, h * 0.5);
    g.lineTo(w * 0.4, h * 0.46);
    g.lineTo(w * 0.55, h * 0.62);
    g.lineTo(w * 0.9, h * 0.4);
    g.stroke();
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(w * 0.55, h * 0.62);
    g.lineTo(w * 0.7, h * 0.85);
    g.stroke();
  }, 256, 128);
  const crackMat = new THREE.MeshBasicMaterial({ map: crack, transparent: true, depthWrite: false, opacity: 0.65 });
  [[-20, 23.5, 1.6], [4, 23.6, 1.2], [18, -23.5, 1.4], [-8, -23.4, 1.1], [36, 4, 0.9]].forEach(([x, z, s], i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4 * s, 0.7 * s), crackMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = i * 0.4;
    m.position.set(x, 0.09, z);
    scene.add(m);
  });

  return {
    lamps,
    windows: windowGroup,
    glassMat,
    neons,
    poolMat,
    sign,
    band,
    groundMat,
    chassisMat,
    solid,
    mats: { asphalt, concrete, stucco, brick, wood, sidewalk, roof, iron, bark, ground, glassMat },
  };
}
