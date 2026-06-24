"use strict";

/* =========================================================================
   City Drive 3D – ein Fahrspiel mit Three.js
   - echtes 3D mit Chase-Kamera hinter dem Auto
   - Stadt mit Straßenraster, 3D-Gebäuden, Parks
   - Coins sammeln, Hindernissen & anderem Verkehr ausweichen, Ziel erreichen
   - Garage: bessere Autos mit Coins kaufen
   ========================================================================= */

import * as THREE from "three";

/* ---------- Welt-Konfiguration (Welt-Einheiten ≈ Meter) ---------- */
const TILE = 44;          // Kachelgröße (Block + Straße)
const ROAD = 16;          // Straßenbreite
const GRID = 10;          // Stadt = GRID x GRID Kacheln
const WORLD = TILE * GRID; // Weltgröße
const LANE = ROAD / 4;    // Spur-Versatz (rechts fahren)

/* ---------- Auto-Katalog ---------- */
const CARS = [
  { id: "kaefer",   name: "Käfer",         color: 0x6fa8dc, price: 0,
    topSpeed: 30, accel: 16, grip: 9,  handling: 1.8 },
  { id: "kombi",    name: "Stadt-Kombi",   color: 0x9fc95e, price: 120,
    topSpeed: 35, accel: 18, grip: 9,  handling: 1.9 },
  { id: "hothatch", name: "Hot Hatch",     color: 0xffb84d, price: 320,
    topSpeed: 42, accel: 22, grip: 10, handling: 2.2 },
  { id: "muscle",   name: "Muscle Car",    color: 0xe8554e, price: 650,
    topSpeed: 52, accel: 28, grip: 8,  handling: 2.0 },
  { id: "sport",    name: "Sportwagen",    color: 0xb06bff, price: 1100,
    topSpeed: 60, accel: 32, grip: 11, handling: 2.5 },
  { id: "super",    name: "Supersportler", color: 0x33e6c0, price: 2000,
    topSpeed: 72, accel: 38, grip: 12, handling: 2.7 },
];

/* ---------- Persistenter Speicherstand ---------- */
const SAVE_KEY = "citydrive3d.save.v1";
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && typeof s.coins === "number" && Array.isArray(s.owned)) return s;
  } catch (e) {}
  return { coins: 0, owned: ["kaefer"], current: "kaefer" };
}
function persist() {
  localStorage.setItem(SAVE_KEY, JSON.stringify({
    coins: state.coins, owned: state.owned, current: state.current,
  }));
}

/* ---------- Spielzustand ---------- */
const save = loadSave();
const state = {
  coins: save.coins,
  owned: save.owned,
  current: save.current,
  running: false,
  car: null,
  coinsField: [],
  obstacles: [],
  traffic: [],
  buildings: [],   // {x,z,w,d} für Kollision
  goal: null,
  t: 0,
};

const keys = {};

/* =========================================================================
   Three.js Grundgerüst
   ========================================================================= */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.id = "three-canvas";
renderer.domElement.style.position = "absolute";
renderer.domElement.style.inset = "0";
document.getElementById("game-wrap").prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8ec5e8);
scene.fog = new THREE.Fog(0x8ec5e8, 120, 280);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 1000);
camera.position.set(0, 20, 30);

/* Licht */
const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4a4a44, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d8, 1.1);
sun.position.set(80, 140, 60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 400;
const sc = 160;
sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc;
sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
scene.add(sun);
scene.add(sun.target);

/* Container, der pro Runde neu aufgebaut wird */
let cityGroup = new THREE.Group();
scene.add(cityGroup);

/* wiederverwendbare Geometrien/Materialien */
const coinGeo = new THREE.CylinderGeometry(1.3, 1.3, 0.35, 16);
const coinMat = new THREE.MeshStandardMaterial({ color: 0xffd84d, metalness: 0.7, roughness: 0.3, emissive: 0x6b5200, emissiveIntensity: 0.3 });
const coneGeo = new THREE.ConeGeometry(1.3, 3, 12);
const coneMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a });
const barrierMat = new THREE.MeshStandardMaterial({ color: 0xd23b3b });

/* =========================================================================
   Stadt erzeugen
   ========================================================================= */
function clearGroup(g) {
  for (let i = g.children.length - 1; i >= 0; i--) {
    const c = g.children[i];
    g.remove(c);
    c.traverse?.((o) => { o.geometry?.dispose?.(); });
  }
}

function onRoad(x, z) {
  const mx = ((x % TILE) + TILE) % TILE;
  const mz = ((z % TILE) + TILE) % TILE;
  return mx < ROAD || mz < ROAD;
}

function randRoadPos() {
  for (let i = 0; i < 200; i++) {
    const gx = 1 + Math.floor(Math.random() * (GRID - 2));
    const gz = 1 + Math.floor(Math.random() * (GRID - 2));
    const horiz = Math.random() < 0.5;
    const x = horiz ? gx * TILE + ROAD / 2 + Math.random() * (TILE - ROAD) : gx * TILE + ROAD / 2;
    const z = horiz ? gz * TILE + ROAD / 2 : gz * TILE + ROAD / 2 + Math.random() * (TILE - ROAD);
    if (onRoad(x, z)) return { x, z };
  }
  return { x: TILE * 2 + ROAD / 4, z: TILE * 2 + ROAD / 4 };
}

function buildCity() {
  clearGroup(cityGroup);
  state.buildings = [];

  // Boden (Gras-Untergrund)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD + 200, WORLD + 200),
    new THREE.MeshStandardMaterial({ color: 0x3f6b40 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(WORLD / 2, -0.05, WORLD / 2);
  ground.receiveShadow = true;
  cityGroup.add(ground);

  // Straßen als ein dunkles Gitter (zwei Sätze von Streifen)
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x33373d });
  for (let g = 0; g <= GRID; g++) {
    const v = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, WORLD), roadMat);
    v.rotation.x = -Math.PI / 2;
    v.position.set(g * TILE + ROAD / 2, 0, WORLD / 2);
    v.receiveShadow = true;
    cityGroup.add(v);
    const h = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, ROAD), roadMat);
    h.rotation.x = -Math.PI / 2;
    h.position.set(WORLD / 2, 0.001, g * TILE + ROAD / 2);
    h.receiveShadow = true;
    cityGroup.add(h);
  }

  // Mittelstreifen (gelb gestrichelt)
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xffdd4d });
  for (let g = 0; g <= GRID; g++) {
    for (let s = 0; s < GRID * 3; s++) {
      const len = TILE / 3 * 0.5;
      const sv = new THREE.Mesh(new THREE.PlaneGeometry(0.5, len), stripeMat);
      sv.rotation.x = -Math.PI / 2;
      sv.position.set(g * TILE + ROAD / 2, 0.02, s * (TILE / 3) + len);
      cityGroup.add(sv);
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.5), stripeMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(s * (TILE / 3) + len, 0.02, g * TILE + ROAD / 2);
      cityGroup.add(sh);
    }
  }

  // Gebäude
  const palette = [0x8a8f98, 0x9aa0a8, 0x77828c, 0xa79e93, 0x8d9b86, 0x9d8d8d];
  for (let gx = 0; gx < GRID; gx++) {
    for (let gz = 0; gz < GRID; gz++) {
      const bx = gx * TILE + ROAD / 2 + 2;
      const bz = gz * TILE + ROAD / 2 + 2;
      const bw = TILE - ROAD - 4;
      const bd = TILE - ROAD - 4;
      const isPark = ((gx * 7 + gz * 13) % 11) === 0;
      if (isPark) {
        const park = new THREE.Mesh(
          new THREE.BoxGeometry(bw, 0.3, bd),
          new THREE.MeshStandardMaterial({ color: 0x4f8050 })
        );
        park.position.set(bx + bw / 2, 0.15, bz + bd / 2);
        park.receiveShadow = true;
        cityGroup.add(park);
        // ein paar Bäume
        for (let i = 0; i < 4; i++) {
          const tx = bx + 4 + (i * 53 % (bw - 8));
          const tz = bz + 4 + (i * 37 % (bd - 8));
          const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(0.4, 0.5, 3, 6),
            new THREE.MeshStandardMaterial({ color: 0x6b4a2b })
          );
          trunk.position.set(tx, 1.5, tz); trunk.castShadow = true;
          const crown = new THREE.Mesh(
            new THREE.SphereGeometry(2.2, 8, 8),
            new THREE.MeshStandardMaterial({ color: 0x357a37 })
          );
          crown.position.set(tx, 4, tz); crown.castShadow = true;
          cityGroup.add(trunk, crown);
        }
        continue;
      }
      // Block in 1-4 Gebäude unterteilen
      const cols = 1 + ((gx + gz) % 2);
      const rows = 1 + ((gx * 3 + gz) % 2);
      const gap = 2.5;
      const cw = (bw - (cols - 1) * gap) / cols;
      const cd = (bd - (rows - 1) * gap) / rows;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const h = 10 + ((gx * 5 + gz * 3 + c * 2 + r) % 7) * 6;
          const x = bx + c * (cw + gap) + cw / 2;
          const z = bz + r * (cd + gap) + cd / 2;
          const col = palette[(gx + gz + c + r) % palette.length];
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(cw, h, cd),
            new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 })
          );
          mesh.position.set(x, h / 2, z);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          cityGroup.add(mesh);
          state.buildings.push({ x: bx + c * (cw + gap), z: bz + r * (cd + gap), w: cw, d: cd });
        }
      }
    }
  }
}

/* =========================================================================
   Auto-Modell (Three.js Group)
   ========================================================================= */
function buildCarMesh(color) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.45 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.9, 4.4), bodyMat);
  body.position.y = 0.8; body.castShadow = true;
  g.add(body);
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.8, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x18242e, metalness: 0.2, roughness: 0.3 })
  );
  cabin.position.set(0, 1.45, -0.2); cabin.castShadow = true;
  g.add(cabin);
  // Räder
  const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.4, 12);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
  const wpos = [[-1.05, 0.55, 1.4], [1.05, 0.55, 1.4], [-1.05, 0.55, -1.4], [1.05, 0.55, -1.4]];
  for (const [x, y, z] of wpos) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, y, z); w.castShadow = true;
    g.add(w);
  }
  // Scheinwerfer
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff7c4, emissive: 0xfff2b0, emissiveIntensity: 0.6 });
  for (const x of [-0.6, 0.6]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, 0.15), lightMat);
    l.position.set(x, 0.8, 2.2);
    g.add(l);
  }
  return g;
}

/* =========================================================================
   Coins / Hindernisse / Verkehr / Ziel
   ========================================================================= */
function spawnCoins(n) {
  for (const c of state.coinsField) cityGroup.remove(c.mesh);
  state.coinsField = [];
  for (let i = 0; i < n; i++) {
    const p = randRoadPos();
    const mesh = new THREE.Mesh(coinGeo, coinMat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(p.x, 1.6, p.z);
    mesh.castShadow = true;
    cityGroup.add(mesh);
    state.coinsField.push({ x: p.x, z: p.z, mesh, got: false, bob: Math.random() * 6.28 });
  }
}

function spawnObstacles(n) {
  for (const o of state.obstacles) cityGroup.remove(o.mesh);
  state.obstacles = [];
  for (let i = 0; i < n; i++) {
    const p = randRoadPos();
    let mesh, r;
    if (Math.random() < 0.5) {
      mesh = new THREE.Mesh(coneGeo, coneMat);
      mesh.position.set(p.x, 1.5, p.z); r = 1.4;
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(5, 2, 1.4), barrierMat);
      mesh.position.set(p.x, 1, p.z);
      mesh.rotation.y = Math.random() < 0.5 ? 0 : Math.PI / 2;
      r = 2.6;
    }
    mesh.castShadow = true;
    cityGroup.add(mesh);
    state.obstacles.push({ x: p.x, z: p.z, r, mesh });
  }
}

const TRAFFIC_COLORS = [0xdddddd, 0x3b6fb0, 0xcc4444, 0x444444, 0xe0a93b, 0x5a9e5a, 0x8d6cc0];
function spawnTraffic(n) {
  for (const t of state.traffic) cityGroup.remove(t.mesh);
  state.traffic = [];
  for (let i = 0; i < n; i++) {
    const horiz = Math.random() < 0.5;
    const g1 = 1 + Math.floor(Math.random() * (GRID - 2));
    const g2 = 1 + Math.floor(Math.random() * (GRID - 2));
    const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
    const mesh = buildCarMesh(color);
    cityGroup.add(mesh);
    state.traffic.push({
      axis: horiz ? "h" : "v",
      line: (horiz ? g1 : g2) * TILE + ROAD / 2,
      pos: (horiz ? g2 : g1) * TILE + ROAD / 2,
      dir: Math.random() < 0.5 ? 1 : -1,
      speed: 10 + Math.random() * 8,
      turnCD: 0, slow: 0, r: 2.4, mesh,
    });
  }
}

function trafficXZ(c) {
  if (c.axis === "h") {
    return { x: c.pos, z: c.line + c.dir * LANE, yaw: c.dir > 0 ? Math.PI / 2 : -Math.PI / 2 };
  }
  return { x: c.line - c.dir * LANE, z: c.pos, yaw: c.dir > 0 ? 0 : Math.PI };
}

function updateTraffic(dt) {
  const lo = TILE + ROAD / 2, hi = (GRID - 1) * TILE + ROAD / 2;
  for (const c of state.traffic) {
    if (c.slow > 0) c.slow -= dt;
    const spd = c.speed * (c.slow > 0 ? 0.25 : 1);
    c.pos += c.dir * spd * dt;
    c.turnCD -= dt;
    if (c.pos < lo) { c.pos = lo; c.dir = 1; }
    if (c.pos > hi) { c.pos = hi; c.dir = -1; }
    if (c.turnCD <= 0) {
      const nearest = Math.round((c.pos - ROAD / 2) / TILE) * TILE + ROAD / 2;
      if (Math.abs(c.pos - nearest) < 2 && nearest > lo - 1 && nearest < hi + 1) {
        if (Math.random() < 0.35) {
          const oldLine = c.line;
          c.axis = c.axis === "h" ? "v" : "h";
          c.line = nearest; c.pos = oldLine;
          c.dir = Math.random() < 0.5 ? 1 : -1;
        }
        c.turnCD = 1.0;
      }
    }
    const p = trafficXZ(c);
    c.mesh.position.set(p.x, 0, p.z);
    c.mesh.rotation.y = p.yaw;
  }
}

function newGoal() {
  let best = null, bestD = -1;
  for (let i = 0; i < 30; i++) {
    const p = randRoadPos();
    const d = Math.hypot(p.x - state.car.x, p.z - state.car.z);
    if (d > bestD) { bestD = d; best = p; }
  }
  if (!state.goal) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(5, 0.6, 12, 32),
      new THREE.MeshStandardMaterial({ color: 0x6ee7ff, emissive: 0x227788, emissiveIntensity: 0.6 })
    );
    ring.rotation.x = -Math.PI / 2;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.5, 60, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x6ee7ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide })
    );
    beam.position.y = 30;
    const grp = new THREE.Group();
    grp.add(ring, beam);
    cityGroup.add(grp);
    state.goal = { x: best.x, z: best.z, r: 6, mesh: grp };
  } else {
    state.goal.x = best.x; state.goal.z = best.z;
  }
  state.goal.mesh.position.set(best.x, 0.4, best.z);
}

/* =========================================================================
   Spieler-Auto
   ========================================================================= */
function makeCar(def, x, z) {
  return { def, x, z, yaw: 0, vx: 0, vz: 0, vel: 0, mesh: null };
}

function setPlayerMesh(def) {
  if (state.car.mesh) cityGroup.remove(state.car.mesh);
  const mesh = buildCarMesh(def.color);
  cityGroup.add(mesh);
  state.car.mesh = mesh;
  state.car.def = def;
}

function startGame() {
  buildCity();
  const def = CARS.find(c => c.id === state.current) || CARS[0];
  state.car = makeCar(def, TILE + ROAD / 4, TILE + ROAD / 4);
  state.goal = null;
  setPlayerMesh(def);
  spawnCoins(40);
  spawnObstacles(26);
  spawnTraffic(20);
  newGoal();
  // Kamera initial hinter dem Auto
  camera.position.set(state.car.x, 14, state.car.z + 22);
  state.running = true;
  clock.getDelta();
  animate();
}

function updateCar(dt) {
  const car = state.car;
  const d = car.def;

  const throttle = (keys["KeyW"] || keys["ArrowUp"] || keys["touch-up"]) ? 1 : 0;
  const brake = (keys["KeyS"] || keys["ArrowDown"] || keys["touch-down"]) ? 1 : 0;
  let steer = 0;
  if (keys["KeyA"] || keys["ArrowLeft"] || keys["touch-left"]) steer += 1;
  if (keys["KeyD"] || keys["ArrowRight"] || keys["touch-right"]) steer -= 1;
  const handbrake = keys["Space"] ? 1 : 0;

  // Vorwärtsrichtung (yaw=0 → +z)
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  let vel = car.vx * fx + car.vz * fz;

  if (throttle) vel += d.accel * dt;
  if (brake) {
    if (vel > 1) vel -= d.accel * 1.6 * dt;
    else vel -= d.accel * 0.7 * dt;
  }
  if (!throttle && !brake) vel *= (1 - 0.7 * dt);
  if (handbrake) vel *= (1 - 1.4 * dt);
  vel = Math.max(-d.topSpeed * 0.4, Math.min(d.topSpeed, vel));

  // Lenken (abhängig vom Tempo, beim Rückwärtsfahren invertiert)
  const speedRamp = Math.min(1, Math.abs(vel) / 6);
  car.yaw += steer * d.handling * dt * speedRamp * Math.sign(vel || 1);

  // gewünschte Geschwindigkeit entlang neuer Richtung + Grip (Drift)
  const nfx = Math.sin(car.yaw), nfz = Math.cos(car.yaw);
  const desVx = nfx * vel, desVz = nfz * vel;
  const grip = Math.min(1, (handbrake ? d.grip * 0.35 : d.grip) * dt);
  car.vx += (desVx - car.vx) * grip;
  car.vz += (desVz - car.vz) * grip;

  let nx = car.x + car.vx * dt;
  let nz = car.z + car.vz * dt;
  const cr = 1.6;

  // Gebäude-Kollision (AABB)
  for (const b of state.buildings) {
    if (nx + cr > b.x && nx - cr < b.x + b.w && nz + cr > b.z && nz - cr < b.z + b.d) {
      const overL = (nx + cr) - b.x, overR = (b.x + b.w) - (nx - cr);
      const overT = (nz + cr) - b.z, overB = (b.z + b.d) - (nz - cr);
      const m = Math.min(overL, overR, overT, overB);
      if (m === overL) nx = b.x - cr;
      else if (m === overR) nx = b.x + b.w + cr;
      else if (m === overT) nz = b.z - cr;
      else nz = b.z + b.d + cr;
      car.vx *= 0.3; car.vz *= 0.3; vel *= 0.3;
    }
  }
  // Hindernisse
  for (const o of state.obstacles) {
    const dist = Math.hypot(nx - o.x, nz - o.z);
    if (dist < o.r + cr) {
      const ang = Math.atan2(nz - o.z, nx - o.x);
      nx = o.x + Math.cos(ang) * (o.r + cr);
      nz = o.z + Math.sin(ang) * (o.r + cr);
      car.vx *= 0.5; car.vz *= 0.5; vel *= 0.5;
    }
  }
  // Verkehr
  for (const tc of state.traffic) {
    const p = trafficXZ(tc);
    const mind = cr + tc.r;
    const dist = Math.hypot(nx - p.x, nz - p.z);
    if (dist < mind) {
      const ang = Math.atan2(nz - p.z, nx - p.x);
      nx = p.x + Math.cos(ang) * mind;
      nz = p.z + Math.sin(ang) * mind;
      car.vx *= 0.4; car.vz *= 0.4; vel *= 0.4;
      tc.slow = 0.7;
    }
  }

  nx = Math.max(cr, Math.min(WORLD - cr, nx));
  nz = Math.max(cr, Math.min(WORLD - cr, nz));
  car.x = nx; car.z = nz; car.vel = vel;

  // Mesh setzen (+ leichtes Wanken)
  car.mesh.position.set(car.x, 0, car.z);
  car.mesh.rotation.y = car.yaw;
  car.mesh.rotation.z = -steer * 0.04 * speedRamp;
}

function updateCamera(dt) {
  const car = state.car;
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  // Zielposition hinter & über dem Auto
  const camDist = 17, camHeight = 8.5;
  const tx = car.x - fx * camDist;
  const tz = car.z - fz * camDist;
  const k = 1 - Math.pow(0.001, dt); // weiches Nachziehen
  camera.position.x += (tx - camera.position.x) * k;
  camera.position.z += (tz - camera.position.z) * k;
  camera.position.y += (camHeight - camera.position.y) * k;
  camera.lookAt(car.x + fx * 6, 1.5, car.z + fz * 6);
}

/* =========================================================================
   Coins / Ziel einsammeln
   ========================================================================= */
let toastTimer = 0;
function checkPickups() {
  const car = state.car;
  for (const c of state.coinsField) {
    if (c.got) continue;
    if (Math.hypot(car.x - c.x, car.z - c.z) < 2.6) {
      c.got = true;
      c.mesh.visible = false;
      state.coins += 5;
      persist();
    }
  }
  if (state.coinsField.every(c => c.got)) spawnCoins(40);

  if (state.goal && Math.hypot(car.x - state.goal.x, car.z - state.goal.z) < state.goal.r) {
    state.coins += 50;
    persist();
    showToast("🎯 Ziel erreicht! +50 🪙");
    newGoal();
  }
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  toastTimer = 1.6;
}

/* =========================================================================
   Minimap (2D-Overlay)
   ========================================================================= */
const mini = document.getElementById("minimap");
const mctx = mini.getContext("2d");
function drawMinimap() {
  const S = 160, scale = S / WORLD;
  mctx.clearRect(0, 0, S, S);
  mctx.fillStyle = "rgba(30,34,40,0.9)";
  mctx.fillRect(0, 0, S, S);
  mctx.strokeStyle = "rgba(120,130,140,0.5)";
  mctx.lineWidth = 1;
  for (let g = 0; g <= GRID; g++) {
    const p = (g * TILE + ROAD / 2) * scale;
    mctx.beginPath(); mctx.moveTo(p, 0); mctx.lineTo(p, S); mctx.stroke();
    mctx.beginPath(); mctx.moveTo(0, p); mctx.lineTo(S, p); mctx.stroke();
  }
  mctx.fillStyle = "#ffd84d";
  for (const c of state.coinsField) { if (!c.got) mctx.fillRect(c.x * scale - 1, c.z * scale - 1, 2, 2); }
  mctx.fillStyle = "#cfd4da";
  for (const tc of state.traffic) { const p = trafficXZ(tc); mctx.fillRect(p.x * scale - 1, p.z * scale - 1, 2, 2); }
  if (state.goal) {
    mctx.fillStyle = "#6ee7ff";
    mctx.beginPath(); mctx.arc(state.goal.x * scale, state.goal.z * scale, 4, 0, 7); mctx.fill();
  }
  mctx.fillStyle = "#ff5050";
  mctx.beginPath(); mctx.arc(state.car.x * scale, state.car.z * scale, 3, 0, 7); mctx.fill();
}

/* =========================================================================
   HUD
   ========================================================================= */
function updateHUD() {
  const car = state.car;
  document.getElementById("coins").textContent = state.coins;
  document.getElementById("speed").textContent = Math.round(Math.abs(car.vel) * 3.6);
  document.getElementById("car-name").textContent = car.def.name;
  const gd = state.goal ? Math.round(Math.hypot(car.x - state.goal.x, car.z - state.goal.z)) : 0;
  document.getElementById("goal-dist").textContent = gd;
}

/* =========================================================================
   Hauptschleife
   ========================================================================= */
const clock = new THREE.Clock();
function animate() {
  if (!state.running) return;
  requestAnimationFrame(animate);
  let dt = clock.getDelta();
  if (dt > 0.05) dt = 0.05;
  state.t += dt;

  updateTraffic(dt);
  updateCar(dt);
  updateCamera(dt);
  checkPickups();

  // Coins drehen + wippen
  for (const c of state.coinsField) {
    if (c.got) continue;
    c.mesh.rotation.z += dt * 2;
    c.mesh.position.y = 1.6 + Math.sin(state.t * 4 + c.bob) * 0.3;
  }
  if (state.goal) {
    state.goal.mesh.rotation.y += dt * 0.8;
  }

  renderer.render(scene, camera);
  drawMinimap();
  updateHUD();

  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) document.getElementById("toast").classList.add("hidden");
  }
}

/* =========================================================================
   Garage / Shop
   ========================================================================= */
function openGarage() {
  state.running = false;
  document.getElementById("garage-coins").textContent = state.coins;
  const list = document.getElementById("car-list");
  list.innerHTML = "";

  for (const def of CARS) {
    const owned = state.owned.includes(def.id);
    const active = state.current === def.id;
    const card = document.createElement("div");
    card.className = "car-card" + (owned ? " owned" : "") + (active ? " active" : "");
    const swatch = "#" + def.color.toString(16).padStart(6, "0");
    const stat = (label, val, max) =>
      `<span>${label} <b>${"▮".repeat(Math.round(val / max * 5)).padEnd(5, "▯")}</b></span>`;
    card.innerHTML = `
      <div class="car-swatch" style="background:${swatch}"></div>
      <div class="car-info">
        <div class="cname">${def.name}</div>
        <div class="car-stats">
          ${stat("Speed", def.topSpeed, 72)}
          ${stat("Beschl.", def.accel, 38)}
          ${stat("Handling", def.handling, 2.7)}
        </div>
      </div>
      <div class="car-action"></div>`;
    const action = card.querySelector(".car-action");
    if (active) {
      action.innerHTML = `<span class="tag active">Aktiv</span>`;
    } else if (owned) {
      const b = document.createElement("button");
      b.textContent = "Fahren";
      b.onclick = () => { state.current = def.id; persist(); openGarage(); };
      action.appendChild(b);
    } else {
      const b = document.createElement("button");
      b.innerHTML = `Kaufen <span class="price">🪙 ${def.price}</span>`;
      b.disabled = state.coins < def.price;
      b.onclick = () => {
        if (state.coins >= def.price) {
          state.coins -= def.price;
          state.owned.push(def.id);
          state.current = def.id;
          persist(); openGarage();
        }
      };
      action.appendChild(b);
    }
    list.appendChild(card);
  }
  document.getElementById("garage").classList.remove("hidden");
}

function closeGarage() {
  document.getElementById("garage").classList.add("hidden");
  const def = CARS.find(c => c.id === state.current) || CARS[0];
  setPlayerMesh(def);
  state.running = true;
  clock.getDelta();
  animate();
}

/* =========================================================================
   Eingabe
   ========================================================================= */
window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
  if (e.code === "KeyG") {
    const garageHidden = document.getElementById("garage").classList.contains("hidden");
    const startHidden = document.getElementById("start").classList.contains("hidden");
    if (state.running) { openGarage(); return; }
    if (!garageHidden && startHidden) { closeGarage(); return; }
  }
  keys[e.code] = true;
});
window.addEventListener("keyup", (e) => { keys[e.code] = false; });

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.getElementById("start-btn").onclick = () => {
  document.getElementById("start").classList.add("hidden");
  if (isTouch) document.getElementById("touch-controls").classList.add("show");
  startGame();
};
document.getElementById("close-garage").onclick = closeGarage;

const isTouch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
document.querySelectorAll(".tbtn").forEach((btn) => {
  const key = "touch-" + btn.dataset.key;
  const on = (e) => { e.preventDefault(); keys[key] = true; };
  const off = (e) => { e.preventDefault(); keys[key] = false; };
  btn.addEventListener("touchstart", on, { passive: false });
  btn.addEventListener("touchend", off, { passive: false });
  btn.addEventListener("touchcancel", off, { passive: false });
  btn.addEventListener("mousedown", on);
  btn.addEventListener("mouseup", off);
  btn.addEventListener("mouseleave", off);
});
