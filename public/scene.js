import * as THREE from './vendor/three.module.js';

const SURFACE = 1.148;
const TABLE_RADIUS = 1.31;
const SEAT = 1.64;
const TAU = Math.PI * 2;
const Y = new THREE.Vector3(0, 1, 0);
const limbDirection = new THREE.Vector3();

const linear = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const saturated = (value) => THREE.MathUtils.clamp(value, 0, 1);
const vector = (x, y, z) => new THREE.Vector3(x, y, z);

function surface(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...options });
}

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const item = new THREE.Mesh(geometry, material);
  item.position.set(x, y, z);
  parent.add(item);
  return item;
}

function box(parent, material, width, height, depth, x, y, z) {
  return mesh(parent, new THREE.BoxGeometry(width, height, depth), material, x, y, z);
}

function cylinder(parent, material, top, bottom, height, x, y, z, sides = 32, openEnded = false) {
  return mesh(parent, new THREE.CylinderGeometry(top, bottom, height, sides, 1, openEnded), material, x, y, z);
}

const ball = new THREE.SphereGeometry(1, 20, 12);

function oval(parent, material, x, y, z, rx, ry, rz) {
  const item = mesh(parent, ball, material, x, y, z);
  item.scale.set(rx, ry, rz);
  return item;
}

function ring(parent, material, radius, thickness, x, y, z, arc = TAU) {
  const segments = THREE.MathUtils.clamp(Math.ceil(radius * 120), 16, 72);
  const item = mesh(parent, new THREE.TorusGeometry(radius, thickness, 6, segments, arc), material, x, y, z);
  item.rotation.x = -Math.PI / 2;
  return item;
}

function line(parent, material, points, radius, detail = 16) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => vector(x, y, z)));
  return mesh(parent, new THREE.TubeGeometry(curve, detail, radius, 6), material);
}

function texture(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  paint(canvas.getContext('2d'), size);
  const result = new THREE.CanvasTexture(canvas);
  result.colorSpace = THREE.SRGBColorSpace;
  result.anisotropy = 4;
  return result;
}

function randomSource(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function fineGrain(context, size, color, strength) {
  const random = randomSource(19);
  const data = context.createImageData(size, size);
  for (let offset = 0; offset < data.data.length; offset += 4) {
    const change = (random() - 0.5) * strength;
    for (let channel = 0; channel < 3; channel++) data.data[offset + channel] = color[channel] + change;
    data.data[offset + 3] = 255;
  }
  context.putImageData(data, 0, 0);
}

function createFinishes() {
  const walnut = texture(256, (context, size) => {
    fineGrain(context, size, [71, 38, 24], 16);
    const random = randomSource(133);
    for (let row = 0; row < 170; row++) {
      const y = random() * size;
      context.strokeStyle = row % 3 === 0 ? 'rgba(185,110,61,0.16)' : 'rgba(15,6,5,0.16)';
      context.beginPath();
      context.moveTo(-8, y);
      context.bezierCurveTo(66, y + 13 * random(), 172, y - 11 * random(), size + 8, y + 4);
      context.stroke();
    }
  });
  walnut.wrapS = walnut.wrapT = THREE.RepeatWrapping;

  const felt = texture(512, (context, size) => {
    fineGrain(context, size, [15, 66, 64], 15);
    const vignette = context.createRadialGradient(size / 2, size / 2, 30, size / 2, size / 2, size * 0.58);
    vignette.addColorStop(0, 'rgba(77,156,142,0.24)');
    vignette.addColorStop(1, 'rgba(2,20,17,0.34)');
    context.fillStyle = vignette;
    context.fillRect(0, 0, size, size);
  });

  const pinstripes = texture(256, (context, size) => {
    fineGrain(context, size, [13, 26, 43], 12);
    for (let x = 0; x < size; x += 16) {
      context.fillStyle = 'rgba(111,135,159,0.43)';
      context.fillRect(x, 0, 1, size);
      context.fillStyle = 'rgba(102,122,146,0.13)';
      context.fillRect(x + 2, 0, 1, size);
    }
  });

  const leather = texture(128, (context, size) => {
    fineGrain(context, size, [21, 69, 63], 18);
  });
  leather.wrapS = leather.wrapT = THREE.RepeatWrapping;

  const brass = surface(0xb9854e, { metalness: 0.5, roughness: 0.33 });
  return {
    wood: surface(0xf9d5b5, { map: walnut, roughness: 0.67 }),
    leather: surface(0xbee3db, { map: leather, roughness: 0.62 }),
    welt: surface(0x486a62, { roughness: 0.57 }),
    felt: surface(0xffffff, { map: felt, roughness: 0.99 }),
    brass,
    bright: surface(0xf0bc73, { metalness: 0.42, roughness: 0.29 }),
    paint: surface(0x302622),
    shadow: surface(0x191b20),
    stripe: surface(0xffffff, { map: pinstripes, roughness: 0.95 }),
    coat: surface(0x282629, { roughness: 0.94 }),
    coatTrim: surface(0x363135, { roughness: 0.89 }),
    ivory: surface(0xd1c6ad, { roughness: 0.94 }),
    black: surface(0x171719, { roughness: 0.73 }),
    wallLight: surface(0xd6a773, { emissive: 0xe2a05d, emissiveIntensity: 0.72, roughness: 0.62 }),
  };
}

function wallPanel(parent, material, portrait, x, y, z, width, height) {
  box(parent, material, width + 0.075, height + 0.075, 0.038, x, y, z);
  mesh(parent, new THREE.PlaneGeometry(width, height), portrait, x, y, z + 0.023);
}

function cityWindow() {
  return texture(512, (context, size) => {
    const random = randomSource(851);
    const night = context.createLinearGradient(0, 0, 0, size);
    night.addColorStop(0, '#101e22');
    night.addColorStop(0.47, '#172829');
    night.addColorStop(1, '#344744');
    context.fillStyle = night;
    context.fillRect(0, 0, size, size);
    for (let x = -10; x < size;) {
      const width = 18 + random() * 42;
      const top = 60 + random() * 228;
      context.fillStyle = random() > 0.5 ? '#182726' : '#132021';
      context.fillRect(x, top, width, size - top);
      for (let row = top + 16; row < size; row += 27) {
        for (let column = x + 8; column < x + width - 3; column += 12) {
          if (random() > 0.47) continue;
          const shade = random() > 0.27 ? '#a47e58' : '#639d94';
          context.globalAlpha = 0.15 + random() * 0.48;
          context.fillStyle = shade;
          context.fillRect(column, row, 5, 9);
        }
      }
      context.globalAlpha = 1;
      x += width + random() * 4;
    }
    for (let index = 0; index < 34; index++) {
      const x = random() * size;
      const y = 315 + random() * 171;
      const radius = 4 + random() * 17;
      const glow = context.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, index % 3 === 0 ? '#8ea39599' : '#b37e5488');
      glow.addColorStop(1, '#00000000');
      context.fillStyle = glow;
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    for (let index = 0; index < 95; index++) {
      const x = random() * size;
      const y = random() * size;
      context.strokeStyle = 'rgba(145,177,163,0.12)';
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x - 2, y + 8 + random() * 18);
      context.stroke();
    }
    context.fillStyle = '#bca37755';
    context.fillRect(0, 19, size, 3);
    context.fillStyle = '#8cb3ab28';
    context.fillRect(0, 38, size, 6);
  });
}

function venueArt() {
  return texture(512, (context, size) => {
    const dark = context.createLinearGradient(0, 0, 0, size);
    dark.addColorStop(0, '#304946');
    dark.addColorStop(1, '#172725');
    context.fillStyle = dark;
    context.fillRect(0, 0, size, size);
    context.strokeStyle = '#a48156';
    context.lineWidth = 2;
    context.strokeRect(25, 25, size - 50, size - 50);

    context.strokeStyle = '#b1986b';
    for (let radius = 28; radius <= 77; radius += 12) {
      context.beginPath();
      context.arc(size / 2, 157, radius, Math.PI, Math.PI * 2);
      context.stroke();
    }
    context.beginPath();
    context.moveTo(166, 157);
    context.lineTo(346, 157);
    context.stroke();

    context.textAlign = 'center';
    context.fillStyle = '#d6b779';
    context.font = '600 44px "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
    context.fillText('막차 식당', size / 2, 255);
    context.fillStyle = '#b1986b';
    context.font = '20px Georgia, serif';
    context.fillText('S E O U L    ·    A F T E R    H O U R S', size / 2, 315);
    context.fillRect(171, 354, 170, 1);
  });
}

function addRoom(scene, finish) {
  const plaster = surface(0x343831, { roughness: 0.98 });
  const floor = surface(0x51372b, { roughness: 0.72 });
  const join = surface(0x2a2321, { roughness: 0.89 });
  const panel = surface(0x342a25, { roughness: 0.88 });
  const window = new THREE.MeshBasicMaterial({ map: cityWindow(), color: 0xeedcc2 });
  const poster = new THREE.MeshBasicMaterial({ map: venueArt(), color: 0xeedcc2 });

  const floorBase = box(scene, floor, 14, 0.07, 15, 0, -0.04, 0);
  floorBase.receiveShadow = true;
  for (let index = 0; index < 38; index++) {
    box(scene, join, 0.011, 0.001, 15, (index - 19) * 0.33, -0.004, 0);
  }
  box(scene, plaster, 14, 0.2, 15, 0, 4.62, 0);

  for (const side of [-1, 1]) {
    const wall = new THREE.Group();
    wall.rotation.y = side === 1 ? Math.PI : 0;
    wall.position.z = side * 3.42;
    scene.add(wall);
    box(wall, plaster, 12, 4.62, 0.16, 0, 2.31, -0.1);
    box(wall, panel, 12, 0.88, 0.12, 0, 0.44, 0.025);
    box(wall, finish.wood, 12, 0.06, 0.13, 0, 0.92, 0.035);
    box(wall, finish.wood, 12, 0.09, 0.13, 0, 3.72, 0.035);
    box(wall, finish.brass, 12, 0.014, 0.143, 0, 3.664, 0.043);
    wallPanel(wall, finish.wood, window, -1.92, 2.28, 0.025, 1.84, 2.15);
    wallPanel(wall, finish.wood, window, 1.93, 2.28, 0.025, 1.85, 2.15);
    for (const x of [-1.92, 1.93]) {
      box(wall, finish.wood, 0.042, 2.17, 0.05, x, 2.28, 0.059);
      box(wall, finish.wood, 1.92, 0.055, 0.09, x, 1.2, 0.066);
      box(wall, finish.brass, 1.92, 0.012, 0.093, x, 1.232, 0.068);
    }
    wallPanel(wall, finish.brass, poster, 0.02, 2.73, 0.055, 0.88, 0.88);
    wallLamp(wall, finish, -0.62, 2.53, 0.14);
    wallLamp(wall, finish, 0.62, 2.53, 0.14);
    for (const x of [-3.29, 3.28]) {
      wallLamp(wall, finish, x, 2.55, 0.14);
    }
  }

  const side = new THREE.Group();
  side.position.x = -3.9;
  side.rotation.y = Math.PI / 2;
  scene.add(side);
  box(side, plaster, 7, 4.62, 0.15, 0, 2.31, -0.1);
  box(side, panel, 7, 0.96, 0.14, 0, 0.48, 0.025);
  box(side, finish.wood, 7, 0.065, 0.17, 0, 0.97, 0.045);
  wallPanel(side, finish.wood, window, -1.55, 2.3, 0.035, 1.68, 2.25);
  wallPanel(side, finish.wood, window, 1.55, 2.3, 0.035, 1.68, 2.25);
  wallPanel(side, finish.brass, poster, 0, 2.52, 0.04, 0.96, 0.96);
  for (const x of [-2.83, 2.83]) wallLamp(side, finish, x, 2.32, 0.14);

  const shade = surface(0x60402a, { metalness: 0.47, side: THREE.DoubleSide, roughness: 0.38 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffcc83 });
  cylinder(scene, finish.black, 0.018, 0.018, 1.03, 0, 3.93, 0);
  cylinder(scene, finish.brass, 0.074, 0.073, 0.18, 0, 3.4, 0);
  cylinder(scene, shade, 0.1, 0.46, 0.26, 0, 3.20, 0, 64, true);
  cylinder(scene, glow, 0.405, 0.405, 0.014, 0, 3.074, 0);
  ring(scene, finish.bright, 0.452, 0.015, 0, 3.068, 0);
}

function wallLamp(parent, finish, x, y, z) {
  box(parent, finish.wood, 0.15, 0.45, 0.055, x, y, z - 0.047);
  cylinder(parent, finish.wallLight, 0.043, 0.043, 0.28, x, y, z);
  for (const delta of [-0.147, 0.147]) {
    cylinder(parent, finish.brass, 0.051, 0.051, 0.048, x, y + delta, z);
  }
}

function roundedBox(parent, material, width, height, depth, radius, x, y, z) {
  const halfWidth = width / 2 - radius;
  const halfHeight = height / 2 - radius;
  const face = new THREE.Shape([
    new THREE.Vector2(-halfWidth, -halfHeight),
    new THREE.Vector2(halfWidth, -halfHeight),
    new THREE.Vector2(halfWidth, halfHeight),
    new THREE.Vector2(-halfWidth, halfHeight),
  ]);
  const geometry = new THREE.ExtrudeGeometry(face, {
    depth: depth - radius * 2, bevelEnabled: true, bevelThickness: radius,
    bevelSize: radius, bevelSegments: 3, steps: 1,
  });
  geometry.center();
  return mesh(parent, geometry, material, x, y, z);
}

function addSeat(scene, finish, z) {
  const booth = new THREE.Group();
  booth.position.z = z;
  booth.rotation.y = z > 0 ? Math.PI : 0;
  scene.add(booth);
  const distance = -0.64;
  box(booth, finish.wood, 1.86, 0.47, 1.18, 0, 0.30, distance + 0.246);
  roundedBox(booth, finish.leather, 1.89, 0.165, 1.16, 0.047, 0, 0.629, distance + 0.25);
  const back = roundedBox(booth, finish.leather, 1.85, 0.77, 0.19, 0.055, 0, 0.99, distance - 0.29);
  back.rotation.x = -0.13;
  for (let index = -4; index <= 4; index++) {
    const seam = box(booth, finish.welt, 0.008, 0.7, 0.012, index * 0.192, 1.005, distance - 0.197);
    seam.rotation.x = -0.13;
  }
  line(booth, finish.welt, [
    [-0.92, 0.646, distance + 0.804],
    [0, 0.646, distance + 0.827],
    [0.92, 0.646, distance + 0.804],
  ], 0.008);
  box(booth, finish.wood, 1.91, 0.08, 0.215, 0, 1.42, distance - 0.344);
  box(booth, finish.brass, 1.91, 0.011, 0.217, 0, 1.38, distance - 0.344);
  return booth;
}

function addTable(scene, finish) {
  const table = new THREE.Group();
  scene.add(table);
  cylinder(table, finish.paint, 0.37, 0.51, 0.072, 0, 0.04, 0);
  cylinder(table, finish.wood, 0.175, 0.245, 1.02, 0, 0.54, 0);
  cylinder(table, finish.brass, 0.187, 0.187, 0.054, 0, 0.92, 0);
  ring(table, finish.brass, 0.247, 0.014, 0, 0.096, 0);
  cylinder(table, finish.wood, TABLE_RADIUS + 0.035, TABLE_RADIUS - 0.12, 0.14, 0, 1.046, 0, 96);
  cylinder(table, finish.wood, TABLE_RADIUS + 0.043, TABLE_RADIUS + 0.027, 0.032, 0, 1.13, 0, 96);
  const top = cylinder(table, finish.felt, TABLE_RADIUS - 0.041, TABLE_RADIUS - 0.041, 0.016, 0, SURFACE - 0.008, 0, 96);
  top.receiveShadow = true;
  ring(table, finish.bright, TABLE_RADIUS + 0.033, 0.011, 0, 1.131, 0);
  ring(table, finish.brass, TABLE_RADIUS + 0.008, 0.006, 0, 1.106, 0);
  const imprint = surface(0x9b9070, { transparent: true, opacity: 0.46, roughness: 1 });
  ring(table, imprint, 1.16, 0.003, 0, SURFACE + 0.002, 0);
  ring(table, imprint, 1.12, 0.002, 0, SURFACE + 0.002, 0);
  for (const direction of [-1, 1]) {
    addGlass(table, finish, -direction * 0.83, direction * 0.54);
  }
  return table;
}

function addGlass(table, finish, x, z) {
  const glass = surface(0xbadad0, {
    transparent: true, opacity: 0.24, metalness: 0.17, roughness: 0.15, side: THREE.DoubleSide, depthWrite: false,
  });
  const amber = surface(0x9c633a, { metalness: 0.1, roughness: 0.28 });
  cylinder(table, finish.wood, 0.101, 0.103, 0.015, x, SURFACE + 0.006, z, 24);
  cylinder(table, glass, 0.065, 0.055, 0.12, x, SURFACE + 0.076, z, 12, true);
  cylinder(table, amber, 0.058, 0.055, 0.05, x, SURFACE + 0.041, z, 12);
  ring(table, glass, 0.065, 0.0036, x, SURFACE + 0.137, z);
}

function buildDial(table, finish) {
  const housing = new THREE.Group();
  housing.position.set(0, SURFACE, 0);
  table.add(housing);
  const enamel = surface(0x2b3430, { metalness: 0.41, roughness: 0.38 });
  cylinder(housing, finish.wood, 0.291, 0.323, 0.04, 0, 0.021, 0, 48);
  cylinder(housing, finish.brass, 0.277, 0.296, 0.027, 0, 0.047, 0, 48);
  cylinder(housing, enamel, 0.263, 0.267, 0.018, 0, 0.063, 0, 48);
  ring(housing, finish.bright, 0.267, 0.0045, 0, 0.072, 0);
  ring(housing, finish.brass, 0.125, 0.0021, 0, 0.073, 0);
  for (let index = 0; index < 6; index++) {
    const angle = index * TAU / 6;
    const motif = box(housing, finish.brass, 0.004, 0.004, 0.03, Math.sin(angle) * 0.093, 0.075, Math.cos(angle) * 0.093);
    motif.rotation.y = angle;
  }
  cylinder(housing, finish.bright, 0.043, 0.036, 0.009, 0, 0.076, 0, 32);
  const lights = Array.from({ length: 6 }, (_, index) => {
    const angle = index * TAU / 6;
    const x = Math.sin(angle) * 0.195;
    const z = Math.cos(angle) * 0.195;
    cylinder(housing, finish.brass, 0.038, 0.039, 0.01, x, 0.072, z, 24);
    const light = surface(0x625741, { emissive: 0xffb970, emissiveIntensity: 0.04, roughness: 0.31 });
    oval(housing, light, x, 0.077, z, 0.029, 0.013, 0.029);
    return light;
  });
  return { lights, time: -100, step: 0, hit: false };
}

function bodyMesh(parent, material, profile) {
  const vertices = [];
  const uvs = [];
  const triangles = [];
  const segments = 32;
  profile.forEach(([height, width, depth, z], row) => {
    for (let index = 0; index <= segments; index++) {
      const angle = index / segments * TAU;
      vertices.push(Math.sin(angle) * width, height, Math.cos(angle) * depth + z);
      uvs.push(index / segments, row / (profile.length - 1));
      if (index && row) {
        const a = row * (segments + 1) + index;
        const c = a - segments - 1;
        triangles.push(c - 1, c, a, c - 1, a, a - 1);
      }
    }
  });
  return mesh(parent, vertexGeometry(vertices, uvs, triangles), material);
}

function vertexGeometry(vertices, uvs, triangles) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

function fabricPanel(parent, material, points) {
  const vertices = points.flat();
  const uvs = points.flatMap(([x, y]) => [(x + 0.36) / 0.72, (y - 0.9) / 0.79]);
  const faces = [];
  for (let index = 2; index < points.length; index++) faces.push(0, index - 1, index);
  return mesh(parent, vertexGeometry(vertices, uvs, faces), material);
}

function limb(parent, material, nearRadius, farRadius) {
  const section = mesh(parent, new THREE.CylinderGeometry(farRadius, nearRadius, 1, 16, 3), material);
  section.castShadow = true;
  return section;
}

function poseLimb(item, start, end) {
  const direction = limbDirection.subVectors(end, start);
  item.position.copy(start).lerp(end, 0.5);
  item.scale.y = direction.length();
  item.quaternion.setFromUnitVectors(Y, direction.normalize());
}

function humanHand(parent, material, side) {
  const hand = new THREE.Group();
  parent.add(hand);
  oval(hand, material, 0, 0.003, 0.022, 0.046, 0.025, 0.069);
  for (let index = 0; index < 4; index++) {
    const x = (index - 1.5) * 0.02;
    const length = index === 0 || index === 3 ? 0.034 : 0.046;
    const finger = oval(hand, material, x, -0.005, 0.073, 0.0115, 0.011, length);
    finger.rotation.y = (index - 1.5) * 0.065;
    finger.rotation.x = 0.18;
  }
  const thumb = oval(hand, material, -side * 0.047, -0.002, 0.031, 0.016, 0.016, 0.039);
  thumb.rotation.y = -side * 0.51;
  mergeStaticMeshes(hand);
  return hand;
}

function makeArm(parent, jacket, skin, side) {
  const arm = {
    side,
    top: oval(parent, jacket, 0, 0, 0, 0.09, 0.087, 0.094),
    upper: limb(parent, jacket, 0.09, 0.075),
    elbow: oval(parent, jacket, 0, 0, 0, 0.075, 0.074, 0.075),
    fore: limb(parent, jacket, 0.072, 0.050),
    cuff: limb(parent, jacket, 0.054, 0.052),
    hand: humanHand(parent, skin, side),
    shoulder: vector(0, 0, 0),
    bend: vector(0, 0, 0),
    wrist: vector(0, 0, 0),
    cuffPos: vector(0, 0, 0),
  };
  return arm;
}

function poseArm(arm, time, movement, breathing) {
  const { side, shoulder, bend, wrist, cuffPos } = arm;
  const wave = Math.sin(time * 1.42 + side * 0.6) * 0.007;
  shoulder.set(side * 0.294, 1.574 + breathing, -0.004);
  bend.set(side * (0.432 - movement * 0.081), 1.216 + movement * 0.116, 0.315 + movement * 0.16);
  wrist.set(side * (0.315 - movement * 0.199), 1.184 + movement * 0.15 + wave, 0.706 + movement * 0.29);
  cuffPos.copy(bend).lerp(wrist, 0.9);
  poseLimb(arm.upper, shoulder, bend);
  poseLimb(arm.fore, bend, cuffPos);
  poseLimb(arm.cuff, cuffPos, wrist);
  arm.top.position.copy(shoulder);
  arm.elbow.position.copy(bend);
  arm.hand.position.copy(wrist);
  arm.hand.rotation.set(-movement * 0.27, -side * (0.18 + movement * 0.23), side * 0.04);
}

function hairLock(parent, material, points, radius) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => vector(x, y, z)));
  const segments = 18;
  const sides = 8;
  const geometry = new THREE.TubeGeometry(curve, segments, radius, sides);
  const attribute = geometry.getAttribute('position');
  const center = new THREE.Vector3();
  for (let ring = 0; ring <= segments; ring++) {
    const position = ring / segments;
    curve.getPointAt(position, center);
    const width = Math.max(0.05, Math.sin(Math.PI * position) ** 0.46);
    for (let side = 0; side <= sides; side++) {
      const index = ring * (sides + 1) + side;
      attribute.setXYZ(
        index,
        linear(center.x, attribute.getX(index), width),
        linear(center.y, attribute.getY(index), width),
        linear(center.z, attribute.getZ(index), width * 0.75),
      );
    }
  }
  geometry.computeVertexNormals();
  return mesh(parent, geometry, material);
}

function createHair(parent, guest) {
  const hair = surface(guest ? 0x211d20 : 0x211c21, { roughness: 0.74 });
  const sheen = surface(guest ? 0x282629 : 0x2b2929, { roughness: 0.76 });
  const fine = surface(0x19191b, { roughness: 0.83 });
  const vertices = [];
  const triangles = [];
  const uvs = [];
  const sectors = 64;
  const rows = 19;
  const point = (fraction, angle, lift = 0) => {
    const front = Math.max(0, Math.cos(angle));
    const edge = 2.12 - (guest ? 1.045 : 1.20) * front ** 3 + 0.045 * Math.sin(angle * 11);
    const distance = fraction * edge;
    const waviness = 1 + 0.035 * Math.sin(angle * 9 + distance * 2.6);
    return [
      Math.sin(angle) * Math.sin(distance) * (0.219 + lift) * waviness,
      0.025 + Math.cos(distance) * (0.282 + lift),
      -0.064 + Math.cos(angle) * Math.sin(distance) * (0.215 + lift) * waviness,
    ];
  };
  for (let row = 0; row <= rows; row++) {
    for (let index = 0; index <= sectors; index++) {
      vertices.push(...point((row + 0.03) / (rows + 0.03), index / sectors * TAU));
      uvs.push(index / sectors, row / rows);
      if (row && index) {
        const a = row * (sectors + 1) + index;
        const c = a - sectors - 1;
        triangles.push(c - 1, a, c, c - 1, a - 1, a);
      }
    }
  }
  const cap = mesh(parent, vertexGeometry(vertices, uvs, triangles), hair);
  cap.material.side = THREE.DoubleSide;
  for (let index = 0; index < 27; index++) {
    const angle = index / 27 * TAU;
    const points = [];
    for (let length = 0; length < 6; length++) {
      const travel = length / 5;
      points.push(point(0.11 + travel * 0.84, angle + (guest ? 0.28 : 0.44) * (1 - travel), 0.003));
    }
    line(parent, index % 4 === 0 ? sheen : fine, points, index % 4 === 0 ? 0.0028 : 0.0017, 12);
  }

  for (const side of [-1, 1]) {
    for (let index = 0; index < (guest ? 6 : 5); index++) {
      const spread = index * 0.018;
      const endX = side * ((guest ? 0.015 : 0.075) + spread * 1.65);
      const endY = (guest ? 0.152 : 0.187) - spread * (guest ? 0.87 : 1.4) + Math.sin(index * 3) * 0.014;
      const startX = side * ((guest ? -0.045 : 0.012) + spread * 0.7);
      const lock = [
        [startX, 0.285 - spread * 0.29, 0.015],
        [startX + side * 0.025, 0.258, 0.102 + spread * 0.25],
        [endX - side * 0.006, endY + 0.035, 0.158 - spread * 0.12],
        [endX, endY, 0.15 - spread * 0.15],
      ];
      hairLock(parent, hair, lock, 0.026 - index * 0.00135);
      if (index % 2 === 0) {
        const highlight = lock.slice(0, 3).map(([x, y, z]) => [x + side * 0.006, y + 0.003, z + 0.016]);
        hairLock(parent, sheen, highlight, 0.0025);
      }
    }
    if (!guest) {
      for (let index = 0; index < 3; index++) {
        line(parent, index === 1 ? sheen : hair, [
          [side * 0.174, 0.165, 0.071 - index * 0.029],
          [side * 0.22, 0.068, 0.075 - index * 0.026],
          [side * 0.209, -0.011, 0.042 - index * 0.029],
          [side * 0.18, -0.106 - index * 0.008, -0.002 - index * 0.019],
        ], index === 1 ? 0.009 : 0.016);
      }
    }
  }
}

function addHeadphones(parent, finish) {
  const pad = surface(0x252a2e, { roughness: 0.91 });
  const shell = surface(0x2d3438, { roughness: 0.42, metalness: 0.31 });
  const trim = surface(0x7a7470, { roughness: 0.42, metalness: 0.43 });
  line(parent, finish.black, [
    [-0.231, 0.063, -0.032],
    [-0.228, 0.192, -0.036],
    [-0.171, 0.294, -0.049],
    [0, 0.331, -0.056],
    [0.171, 0.294, -0.049],
    [0.228, 0.192, -0.036],
    [0.231, 0.063, -0.032],
  ], 0.017, 28);
  for (const side of [-1, 1]) {
    oval(parent, pad, 0.208 * side, 0.011, -0.015, 0.031, 0.065, 0.058);
    oval(parent, shell, 0.234 * side, 0.012, -0.015, 0.029, 0.062, 0.052);
    oval(parent, trim, 0.258 * side, 0.012, -0.016, 0.006, 0.039, 0.032);
    oval(parent, finish.black, 0.261 * side, 0.012, -0.016, 0.006, 0.033, 0.027);
  }
}

function createHead(parent, skin, guest, finish) {
  const head = new THREE.Group();
  head.position.set(0, 1.913, 0.035);
  parent.add(head);
  oval(head, skin, 0, 0.025, -0.061, 0.174, 0.224, 0.163);
  oval(head, skin, 0, -0.111, 0.018, 0.147, 0.125, 0.105);
  const earInner = surface(guest ? 0x9c6660 : 0x9f7164);
  for (const side of [-1, 1]) {
    oval(head, skin, side * 0.166, -0.011, 0.016, 0.029, 0.055, 0.027);
    oval(head, earInner, side * 0.182, -0.018, 0.035, 0.013, 0.029, 0.01);
  }

  const generic = new THREE.Group();
  head.add(generic);
  oval(generic, skin, 0, -0.001, 0.084, 0.164, 0.216, 0.078);
  oval(generic, skin, 0, -0.052, 0.156, 0.027, 0.048, 0.035);
  oval(generic, skin, 0, -0.072, 0.178, 0.032, 0.021, 0.031);
  const white = surface(0xcec2a7);
  const eye = surface(0x241a1c, { roughness: 0.44 });
  const lips = surface(guest ? 0x8d5952 : 0x925f55);
  for (const side of [-1, 1]) {
    oval(generic, white, side * 0.064, 0.026, 0.149, 0.031, 0.011, 0.012);
    oval(generic, eye, side * 0.065, 0.025, 0.159, 0.012, 0.011, 0.006);
    line(generic, eye, [
      [side * 0.034, 0.058, 0.15],
      [side * 0.065, 0.067, 0.149],
      [side * 0.095, 0.061, 0.139],
    ], 0.006);
  }
  oval(generic, lips, 0, -0.134, 0.148, 0.044, 0.009, 0.014);
  const accessories = new THREE.Group();
  head.add(accessories);
  createHair(accessories, guest);
  if (guest) addHeadphones(accessories, finish);
  mergeStaticMeshes(generic);
  mergeStaticMeshes(accessories);
  return { head, generic, portrait: null, revision: 0 };
}

function addAvatar(scene, finish, role) {
  const guest = role === 'guest';
  const avatar = new THREE.Group();
  avatar.position.z = guest ? -SEAT : SEAT;
  if (!guest) avatar.rotation.y = Math.PI;
  scene.add(avatar);
  const core = new THREE.Group();
  avatar.add(core);
  const skin = surface(guest ? 0xad7c68 : 0xbb8b71, { roughness: 0.86 });
  const jacket = guest ? finish.stripe : finish.coat;
  const body = bodyMesh(core, jacket, [
    [0.74, 0.24, 0.145, -0.04],
    [0.87, 0.275, 0.159, -0.046],
    [1.13, 0.282, 0.165, -0.062],
    [1.36, 0.306, 0.173, -0.069],
    [1.53, 0.334, 0.154, -0.049],
    [1.62, 0.322, 0.118, -0.029],
    [1.68, 0.245, 0.103, -0.021],
    [1.71, 0.092, 0.092, 0.001],
  ]);
  body.castShadow = true;
  const clothTop = finish.ivory.clone();
  clothTop.side = THREE.DoubleSide;
  const darkTrim = finish.coatTrim.clone();
  darkTrim.side = THREE.DoubleSide;
  if (!guest) {
    fabricPanel(core, clothTop, [
      [-0.091, 1.67, 0.09],
      [-0.08, 1.459, 0.116],
      [-0.017, 1.171, 0.109],
      [0.073, 1.488, 0.116],
      [0.086, 1.677, 0.089],
    ]);
    for (const side of [-1, 1]) {
      fabricPanel(core, darkTrim, [
        [side * 0.087, 1.681, 0.102],
        [side * 0.194, 1.619, 0.089],
        [side * 0.132, 1.51, 0.12],
        [side * 0.17, 1.473, 0.115],
        [side * 0.016, 1.177, 0.125],
      ]);
      fabricPanel(core, clothTop, [
        [side * 0.08, 1.688, 0.103],
        [side * 0.114, 1.616, 0.102],
        [side * 0.054, 1.563, 0.132],
        [side * 0.014, 1.624, 0.142],
      ]);
    }
  } else {
    const collar = finish.stripe.clone();
    collar.side = THREE.DoubleSide;
    for (const side of [-1, 1]) {
      fabricPanel(core, collar, [
        [side * 0.068, 1.697, 0.093],
        [side * 0.13, 1.643, 0.09],
        [side * 0.07, 1.563, 0.132],
        [side * 0.014, 1.625, 0.15],
      ]);
    }
    box(core, finish.coatTrim, 0.018, 0.17, 0.008, 0, 1.545, 0.108);
  }
  for (let index = 0; index < 3; index++) {
    oval(core, guest ? finish.shadow : finish.brass, 0.006, 1.48 - index * 0.105, 0.111, 0.007, 0.007, 0.003);
  }
  oval(core, skin, 0, 1.713, 0.014, 0.085, 0.145, 0.082);
  mergeStaticMeshes(core);
  const face = createHead(core, skin, guest, finish);

  for (const side of [-1, 1]) {
    const thigh = limb(avatar, finish.black, 0.14, 0.104);
    const calf = limb(avatar, finish.black, 0.101, 0.061);
    poseLimb(thigh, vector(side * 0.155, 0.77, 0.02), vector(side * 0.225, 0.56, 0.59));
    poseLimb(calf, vector(side * 0.225, 0.56, 0.59), vector(side * 0.205, 0.16, 0.385));
    oval(avatar, finish.black, side * 0.225, 0.56, 0.59, 0.103, 0.1, 0.1);
    oval(avatar, finish.black, side * 0.209, 0.078, 0.451, 0.083, 0.068, 0.152);
  }
  return {
    avatar, core, skin, face,
    arms: [-1, 1].map((side) => makeArm(avatar, jacket, skin, side)),
    id: guest ? 1 : 0,
  };
}

function decorateCard(context, size, rank) {
  const parchment = rank === 'W' ? '#e9c68e' : '#e8d8b8';
  const ink = rank === 'W' ? '#673f50' : rank === 'Q' ? '#8a423a' : '#25413c';
  context.fillStyle = parchment;
  context.fillRect(0, 0, size, size);
  context.strokeStyle = ink;
  context.lineWidth = 2;
  context.strokeRect(17, 15, size - 34, size - 30);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = ink;
  context.font = '90px Georgia, serif';
  context.fillText(rank, size / 2, size * 0.49);
  context.font = '22px Georgia, serif';
  context.fillText(rank, 32, 31);
  context.save();
  context.translate(size - 32, size - 31);
  context.rotate(Math.PI);
  context.fillText(rank, 0, 0);
  context.restore();
  context.beginPath();
  context.moveTo(size * 0.37, size * 0.72);
  context.lineTo(size * 0.63, size * 0.72);
  context.stroke();
}

function addCards(table) {
  const backTexture = texture(256, (context, size) => {
    fineGrain(context, size, [29, 55, 52], 12);
    context.lineWidth = 2;
    context.strokeStyle = '#cfaa73';
    context.strokeRect(15, 12, size - 30, size - 24);
    context.strokeStyle = '#ad8d60';
    context.strokeRect(22, 17, size - 44, size - 34);
    const x = size / 2;
    const y = size / 2;
    for (let index = 0; index < 17; index++) {
      const radius = 13 + index * 4;
      context.lineWidth = 1.2;
      context.beginPath();
      context.moveTo(x - radius, y);
      context.lineTo(x, y - radius * 1.28);
      context.lineTo(x + radius, y);
      context.lineTo(x, y + radius * 1.28);
      context.closePath();
      context.stroke();
    }
  });
  const back = surface(0xffffff, { map: backTexture, roughness: 0.78, side: THREE.DoubleSide });
  const faces = new Map(['K', 'Q', 'J', 'W'].map((rank) => {
    const map = texture(256, (context, size) => decorateCard(context, size, rank));
    return [rank, surface(0xffffff, { map, roughness: 0.76, side: THREE.DoubleSide })];
  }));
  const edge = surface(0xa18c72, { roughness: 0.96 });
  const cards = Array.from({ length: 6 }, () => {
    const object = new THREE.Group();
    const underside = new THREE.Group();
    underside.rotation.z = Math.PI;
    object.add(underside);
    box(object, edge, 0.137, 0.004, 0.191, 0, 0, 0);
    const bottom = mesh(underside, new THREE.PlaneGeometry(0.135, 0.189), faces.get('K'), 0, 0.0028, 0);
    bottom.rotation.x = -Math.PI / 2;
    const top = mesh(object, new THREE.PlaneGeometry(0.135, 0.189), back, 0, 0.0028, 0);
    top.rotation.x = -Math.PI / 2;
    table.add(object);
    object.visible = false;
    return { object, bottom, yaw: 0 };
  });
  return {
    cards, faces, count: 0, actor: 'guest', rank: '', id: null, revealed: false, playTime: -100, flipTime: -100,
  };
}

function updateCards(state, time, view) {
  const actorSide = state.actor === 'host' ? 1 : -1;
  const facing = view === 'guest' ? -1 : 1;
  state.cards.forEach(({ object, yaw }, index) => {
    if (!object.visible) return;
    const placement = ease(saturated((time - state.playTime - index * 0.064) / 0.43));
    const flip = state.revealed ? ease(saturated((time - state.flipTime - index * 0.10) / 0.42)) : 0;
    const x = (index - (state.count - 1) / 2) * 0.149;
    const z = -0.601 * facing + Math.abs(x) * 0.072 * facing;
    object.position.set(
      linear(0.21 * actorSide, x, placement),
      SURFACE + 0.008 + Math.sin(placement * Math.PI) * 0.19 + Math.sin(flip * Math.PI) * 0.11 + index * 0.001,
      linear(actorSide * 0.67, z, placement),
    );
    object.rotation.order = 'YXZ';
    object.rotation.set(Math.sin(placement * TAU) * -0.44, (facing < 0 ? Math.PI : 0) + yaw, flip * Math.PI);
  });
}

function addLighting(scene) {
  scene.add(new THREE.HemisphereLight(0xc2d5d5, 0x6d5751, 1.38));
  const key = new THREE.DirectionalLight(0xffdbbb, 1.53);
  key.position.set(-2.36, 4.6, 1.85);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -2.25;
  key.shadow.camera.right = 2.25;
  key.shadow.camera.top = 2.8;
  key.shadow.camera.bottom = -2.8;
  key.shadow.bias = -0.00017;
  key.shadow.normalBias = 0.015;
  key.shadow.radius = 3;
  scene.add(key);

  const bounce = new THREE.DirectionalLight(0xb3d9d6, 0.93);
  bounce.position.set(2.5, 2.7, -1.2);
  scene.add(bounce);

  const pendant = new THREE.PointLight(0xffc78c, 23, 8, 2);
  pendant.position.set(0, 2.89, 0);
  scene.add(pendant);
  return pendant;
}

function addDust(scene) {
  const random = randomSource(1201);
  const positions = [];
  for (let index = 0; index < 73; index++) {
    positions.push((random() - 0.5) * 7, 0.8 + random() * 2.66, (random() - 0.5) * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0xffcb97, size: 0.008, transparent: true, opacity: 0.41, depthWrite: false,
  });
  const dust = new THREE.Points(geometry, material);
  scene.add(dust);
  return dust;
}

function faceBorder(asset) {
  const { positions, uvs, indices } = asset;
  const incidence = new Map();
  for (let index = 0; index < indices.length; index += 3) {
    for (let side = 0; side < 3; side++) {
      const a = indices[index + side];
      const b = indices[index + (side + 1) % 3];
      const key = a < b ? a + '/' + b : b + '/' + a;
      if (incidence.has(key)) incidence.get(key).shared = true;
      else incidence.set(key, { a, b, shared: false });
    }
  }
  const perimeter = [...incidence.values()].filter((edge) => !edge.shared);
  const neighbors = new Map();
  for (const { a, b } of perimeter) {
    if (!neighbors.has(a)) neighbors.set(a, []);
    if (!neighbors.has(b)) neighbors.set(b, []);
    neighbors.get(a).push(b);
    neighbors.get(b).push(a);
  }
  const visited = new Set();
  let outer = new Set();
  for (const start of neighbors.keys()) {
    if (visited.has(start)) continue;
    const component = new Set([start]);
    const queue = [start];
    visited.add(start);
    while (queue.length) {
      for (const next of neighbors.get(queue.pop())) {
        if (visited.has(next)) continue;
        visited.add(next);
        component.add(next);
        queue.push(next);
      }
    }
    if (component.size > outer.size) outer = component;
  }
  if (outer.size < 8) return null;
  const vertices = [];
  const coords = [];
  const colors = [];
  const triangles = [];
  const rows = [[1, 1, 1], [0.997, 0.63, 0.82], [0.89, 0, 0]];
  const lookup = new Map();
  for (const point of outer) {
    lookup.set(point, vertices.length / 3);
    const x = positions[point * 3];
    const y = positions[point * 3 + 1];
    const z = positions[point * 3 + 2];
    for (const [scale, depth, alpha] of rows) {
      vertices.push(x * scale, y * Math.sqrt(scale), linear(-0.018, z, depth));
      coords.push(uvs[point * 2], uvs[point * 2 + 1]);
      colors.push(1, 1, 1, alpha);
    }
  }
  for (const { a, b } of perimeter) {
    if (!outer.has(a)) continue;
    const start = lookup.get(a);
    const end = lookup.get(b);
    for (let row = 0; row < rows.length - 1; row++) {
      triangles.push(start + row, start + row + 1, end + row, end + row, start + row + 1, end + row + 1);
    }
  }
  const geometry = vertexGeometry(vertices, coords, triangles);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  return geometry;
}

async function showPortrait(player, asset, url, loader) {
  if (!asset?.positions?.length || !asset.uvs?.length || !asset.indices?.length || !url) return;
  const { face } = player;
  const revision = ++face.revision;
  const geometry = vertexGeometry(asset.positions, asset.uvs, asset.indices);
  const material = surface(0xffffff, { roughness: 0.91, side: THREE.DoubleSide });
  let map;
  try {
    map = await loader.loadAsync(url);
  } catch (error) {
    geometry.dispose();
    material.dispose();
    throw error;
  }
  if (face.revision !== revision) {
    map.dispose();
    geometry.dispose();
    material.dispose();
    return;
  }
  if (face.portrait) {
    face.portrait.removeFromParent();
    cleanScene(face.portrait, []);
  }
  if (asset.skin) player.skin.color.set(asset.skin);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  material.map = map;
  const portrait = new THREE.Group();
  portrait.add(new THREE.Mesh(geometry, material));
  const border = faceBorder(asset);
  if (border) {
    const backing = player.skin.clone();
    backing.side = THREE.DoubleSide;
    mesh(portrait, border, backing, 0, 0, -0.0008);
    const feathered = surface(0xffffff, {
      map, side: THREE.DoubleSide, roughness: 0.91, vertexColors: true, transparent: true, depthWrite: false,
    });
    mesh(portrait, border, feathered);
  }
  face.head.add(portrait);
  face.portrait = portrait;
  face.generic.visible = false;
}

function animateAvatar(player, time, move, alarm) {
  const breath = Math.sin(time * 1.45 + player.id * 1.8) * 0.012;
  player.core.position.y = breath;
  player.core.rotation.x = move * 0.072 - alarm * 0.071;
  player.face.head.rotation.y = Math.sin(time * 0.39 + player.id * 1.4) * 0.066;
  player.face.head.rotation.x = move * 0.125 - alarm * 0.087 + Math.sin(time * 0.7 + player.id) * 0.022;
  player.face.head.rotation.z = Math.sin(time * 0.55 + player.id) * 0.021;
  player.arms.forEach((arm) => poseArm(arm, time, arm.side === 1 ? move : 0, breath));
}

function animateDial(dial, time) {
  const interval = time - dial.time;
  dial.lights.forEach((lamp, index) => {
    const current = dial.stage === 'rolling' ? (dial.step - 1 + Math.floor(interval * 14)) % 6 : dial.step - 1;
    const isActive = index === current && dial.step > 0;
    lamp.color.setHex(isActive ? dial.hit ? 0xef6551 : 0xf4ab59 : 0x625741);
    lamp.emissive.setHex(dial.hit ? 0xff3925 : 0xffa553);
    lamp.emissiveIntensity = isActive
      ? 0.7 + Math.max(0, 1 - interval * 1.5) * 1.7 + Math.sin(time * 10) * 0.12
      : 0.042;
  });
}

function mergeStaticMeshes(root) {
  root.updateWorldMatrix(true, true);
  const inverseRoot = root.matrixWorld.clone().invert();
  const batches = new Map();
  root.traverse((object) => {
    if (!object.isMesh || object.material.transparent || Array.isArray(object.material)) return;
    const key = [object.material.id, Number(object.castShadow), Number(object.receiveShadow)].join('/');
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(object);
  });
  const transform = new THREE.Matrix4();
  for (const objects of batches.values()) {
    if (objects.length < 2) continue;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    for (const object of objects) {
      transform.multiplyMatrices(inverseRoot, object.matrixWorld);
      const part = object.geometry.clone().applyMatrix4(transform);
      const vertexOffset = positions.length / 3;
      for (const position of part.getAttribute('position').array) positions.push(position);
      for (const normal of part.getAttribute('normal').array) normals.push(normal);
      for (const uv of part.getAttribute('uv').array) uvs.push(uv);
      if (part.index) {
        for (const index of part.index.array) indices.push(index + vertexOffset);
      } else {
        for (let index = vertexOffset; index < positions.length / 3; index++) indices.push(index);
      }
      object.removeFromParent();
      if (object.geometry !== ball) object.geometry.dispose();
      part.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    const sample = objects[0];
    const batch = mesh(root, geometry, sample.material);
    batch.castShadow = sample.castShadow;
    batch.receiveShadow = sample.receiveShadow;
  }
}

function cleanScene(scene, extraMaterials) {
  const geometries = new Set();
  const materials = new Set(extraMaterials);
  const textures = new Set();
  scene.traverse((child) => {
    if (child.geometry && child.geometry !== ball) geometries.add(child.geometry);
    if (child.material) materials.add(child.material);
  });
  for (const material of materials) {
    if (material.map) textures.add(material.map);
    material.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const map of textures) map.dispose();
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const gl = renderer.getContext();
  const debugRenderer = gl.getExtension('WEBGL_debug_renderer_info');
  const vendor = debugRenderer ? gl.getParameter(debugRenderer.UNMASKED_RENDERER_WEBGL) : '';
  const software = /swiftshader|llvmpipe|software/i.test(vendor || '');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x171918);
  scene.fog = new THREE.FogExp2(0x191d1b, 0.071);
  const camera = new THREE.PerspectiveCamera(41, 1, 0.075, 25);
  const finishes = createFinishes();
  const pendant = addLighting(scene);
  const room = new THREE.Group();
  scene.add(room);
  addRoom(room, finishes);
  mergeStaticMeshes(room);
  const table = addTable(scene, finishes);
  mergeStaticMeshes(table);
  const dial = buildDial(table, finishes);
  const pile = addCards(table);
  const dust = addDust(scene);
  const booths = { host: addSeat(scene, finishes, SEAT), guest: addSeat(scene, finishes, -SEAT) };
  Object.values(booths).forEach(mergeStaticMeshes);
  const players = { host: addAvatar(scene, finishes, 'host'), guest: addAvatar(scene, finishes, 'guest') };
  const loader = new THREE.TextureLoader();
  const target = vector(0, 0, 0);
  const epoch = performance.now() / 1000;
  let view = 'host';
  let spectator = false;
  let frame = 0;
  let previous = 0;
  let previousShadow = 0;
  let needsResize = true;
  let disposed = false;

  function sizeCanvas() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const pixelBudget = software ? 630000 : 2100000;
    const maxRatio = software ? 1 : 1.55;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio, Math.sqrt(pixelBudget / (width * height))));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    updateCamera();
    needsResize = false;
  }

  function updateCamera() {
    const narrow = camera.aspect < 1.03;
    const direction = view === 'host' ? 1 : -1;
    if (spectator) {
      camera.position.set(narrow ? 6.27 : 4.32, narrow ? 2.56 : 2.58, narrow ? 1.88 : 1.87);
      target.set(0.02, narrow ? 1.42 : 1.46, narrow ? 0.10 : 0.015);
    } else {
      camera.position.set(0.12 * direction, narrow ? 2.15 : 2.09, 2.29 * direction);
      target.set(0, narrow ? 1.48 : 1.38, -0.56 * direction);
    }
    camera.fov = spectator && narrow ? 62 : narrow ? 46 : 41;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    for (const role of ['host', 'guest']) {
      const local = view === role && !spectator;
      players[role].core.visible = !local;
      booths[role].visible = !local;
    }
  }

  function render(now) {
    frame = 0;
    if (disposed || document.hidden) return;
    frame = requestAnimationFrame(render);
    const absolute = now / 1000;
    const time = absolute - epoch;
    const elapsed = absolute - previous;
    if (!needsResize && elapsed < (software ? 0.095 : 0.029)) return;
    previous = absolute;
    if (needsResize) sizeCanvas();
    const play = saturated((time - pile.playTime) / 0.73);
    const move = pile.count ? Math.sin(play * Math.PI) ** 2 : 0;
    const reaction = dial.hit ? Math.max(0, 1 - (time - dial.time) * 1.45) : 0;
    for (const [role, player] of Object.entries(players)) {
      const flinch = !dial.target || dial.target === role ? reaction : 0;
      animateAvatar(player, time, pile.actor === role ? move : 0, flinch);
    }
    updateCards(pile, time, view);
    animateDial(dial, time);
    dust.rotation.y = time * 0.014;
    dust.position.y = Math.sin(time * 0.44) * 0.08;
    pendant.intensity = 23 + Math.sin(time * 0.91) * 0.8 + Math.sin(time * 3.83) * 0.28 - Math.sqrt(reaction) * 4.4;
    if (!software && absolute - previousShadow > 0.13) {
      renderer.shadowMap.needsUpdate = true;
      previousShadow = absolute;
    }
    renderer.render(scene, camera);
  }

  function updateVisibility() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else if (!frame && !disposed) {
      previous = 0;
      frame = requestAnimationFrame(render);
    }
  }

  const observer = new ResizeObserver(() => { needsResize = true; });
  observer.observe(canvas);
  sizeCanvas();
  document.addEventListener('visibilitychange', updateVisibility);
  updateVisibility();

  return {
    setModel(role, asset, textureURL) {
      if (players[role]) return showPortrait(players[role], asset, textureURL, loader);
    },
    setView(role) {
      if (!players[role] || view === role) return;
      view = role;
      renderer.shadowMap.needsUpdate = true;
      updateCamera();
    },
    setSpectator(enabled) {
      const next = Boolean(enabled);
      if (spectator === next) return;
      spectator = next;
      renderer.shadowMap.needsUpdate = true;
      updateCamera();
    },
    setCards({ count = 0, rank = '', revealed = false, actor, id = null } = {}) {
      const now = performance.now() / 1000 - epoch;
      const length = THREE.MathUtils.clamp(Math.trunc(Number(count) || 0), 0, pile.cards.length);
      const nextActor = players[actor] ? actor : pile.actor;
      const nextRank = Array.isArray(rank) ? rank.join(',') : String(rank || '');
      const newPlay = length !== pile.count || nextActor !== pile.actor ||
        (!revealed && ((id !== null && id !== pile.id) || pile.revealed || pile.rank !== nextRank));
      if (newPlay) pile.playTime = now;
      if (revealed && (!pile.revealed || newPlay)) pile.flipTime = now;
      pile.count = length;
      pile.actor = nextActor;
      pile.rank = nextRank;
      pile.id = id;
      pile.revealed = Boolean(revealed);
      pile.cards.forEach((card, index) => {
        card.object.visible = index < length;
        card.yaw = index * 0.041 - length * 0.025;
        const value = String((Array.isArray(rank) ? rank[index] : rank) ?? '').toUpperCase();
        card.bottom.material = pile.faces.get(value) || pile.faces.get('W');
      });
    },
    pulse({ stage = 'result', hit = false, step, target } = {}) {
      dial.stage = stage;
      dial.target = players[target] ? target : null;
      dial.step = stage === 'reset' ? 0 : THREE.MathUtils.clamp(Math.trunc(Number(step) || 1), 1, 6);
      dial.hit = stage === 'result' && Boolean(hit);
      dial.time = performance.now() / 1000 - epoch;
    },
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', updateVisibility);
      observer.disconnect();
      cancelAnimationFrame(frame);
      for (const player of Object.values(players)) player.face.revision++;
      cleanScene(scene, [...pile.faces.values(), ...Object.values(finishes)]);
      renderer.dispose();
    },
  };
}
