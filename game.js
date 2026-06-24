"use strict";

/* =========================================================================
   City Drive – ein Top-Down Fahrspiel
   - realistische(re) Fahrphysik (Beschleunigung, Reibung, Grip, Drift)
   - Stadt mit Straßenraster und Gebäuden
   - Coins sammeln, Hindernissen ausweichen, Ziel erreichen
   - Garage: bessere Autos mit Coins kaufen
   ========================================================================= */

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const mini = document.getElementById("minimap");
const mctx = mini.getContext("2d");

/* ---------- Welt-Konfiguration ---------- */
const TILE = 240;          // Größe einer Stadt-"Kachel" (Block + Straße)
const ROAD = 90;           // Straßenbreite
const GRID = 12;           // Stadt = GRID x GRID Kacheln
const WORLD = TILE * GRID; // Weltgröße in px

/* ---------- Auto-Katalog ---------- */
const CARS = [
  { id: "kaefer",   name: "Käfer",        color: "#6fa8dc", price: 0,
    maxSpeed: 230, accel: 520,  grip: 0.86, handling: 3.0, w: 28, h: 50 },
  { id: "kombi",    name: "Stadt-Kombi",  color: "#9fc95e", price: 120,
    maxSpeed: 280, accel: 620,  grip: 0.88, handling: 3.2, w: 30, h: 56 },
  { id: "hothatch", name: "Hot Hatch",    color: "#ffb84d", price: 320,
    maxSpeed: 340, accel: 760,  grip: 0.90, handling: 3.8, w: 28, h: 50 },
  { id: "muscle",   name: "Muscle Car",   color: "#e8554e", price: 650,
    maxSpeed: 410, accel: 900,  grip: 0.84, handling: 3.2, w: 32, h: 60 },
  { id: "sport",    name: "Sportwagen",   color: "#b06bff", price: 1100,
    maxSpeed: 480, accel: 1050, grip: 0.93, handling: 4.4, w: 28, h: 52 },
  { id: "super",    name: "Supersportler",color: "#33e6c0", price: 2000,
    maxSpeed: 560, accel: 1250, grip: 0.95, handling: 4.8, w: 28, h: 54 },
];

/* ---------- Persistenter Speicherstand ---------- */
const SAVE_KEY = "citydrive.save.v1";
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
  car: null,           // aktuelles physikalisches Auto-Objekt
  coinsField: [],      // einsammelbare Coins in der Welt
  obstacles: [],       // Hindernisse
  buildings: [],       // Gebäude (Kollision)
  goal: null,          // Zielposition
  camera: { x: 0, y: 0 },
  t: 0,
};

const keys = {};
function setKey(code, down) { keys[code] = down; }

/* =========================================================================
   Stadt erzeugen: Gebäude füllen die Blöcke zwischen den Straßen
   ========================================================================= */
function buildCity() {
  state.buildings = [];
  for (let gx = 0; gx < GRID; gx++) {
    for (let gy = 0; gy < GRID; gy++) {
      // Block-Bereich (Innenfläche der Kachel, abzüglich Straße)
      const bx = gx * TILE + ROAD / 2 + 8;
      const by = gy * TILE + ROAD / 2 + 8;
      const bw = TILE - ROAD - 16;
      const bh = TILE - ROAD - 16;
      // Ein paar Blöcke als "Park" frei lassen
      const isPark = ((gx * 7 + gy * 13) % 11) === 0;
      if (isPark) {
        state.buildings.push({ x: bx, y: by, w: bw, h: bh, park: true });
        continue;
      }
      // Block in 1-4 Gebäude unterteilen
      const cols = 1 + ((gx + gy) % 2);
      const rows = 1 + ((gx * 3 + gy) % 2);
      const gap = 10;
      const cw = (bw - (cols - 1) * gap) / cols;
      const ch = (bh - (rows - 1) * gap) / rows;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const shade = 0.6 + ((c + r + gx + gy) % 4) * 0.1;
          state.buildings.push({
            x: bx + c * (cw + gap),
            y: by + r * (ch + gap),
            w: cw, h: ch, shade,
          });
        }
      }
    }
  }
}

/* Liegt ein Weltpunkt auf der Straße (nicht im Block)? */
function onRoad(x, y) {
  const mx = ((x % TILE) + TILE) % TILE;
  const my = ((y % TILE) + TILE) % TILE;
  return mx < ROAD || my < ROAD;
}

/* Zufällige Straßenposition (für Coins, Ziel, Start) */
function randRoadPos() {
  for (let i = 0; i < 200; i++) {
    const gx = 1 + Math.floor(Math.random() * (GRID - 2));
    const gy = 1 + Math.floor(Math.random() * (GRID - 2));
    const horiz = Math.random() < 0.5;
    const x = horiz ? gx * TILE + ROAD / 2 + Math.random() * (TILE - ROAD)
                    : gx * TILE + ROAD / 2;
    const y = horiz ? gy * TILE + ROAD / 2
                    : gy * TILE + ROAD / 2 + Math.random() * (TILE - ROAD);
    if (onRoad(x, y)) return { x, y };
  }
  return { x: TILE * 2 + ROAD / 4, y: TILE * 2 + ROAD / 4 };
}

/* =========================================================================
   Eine Runde / Level aufbauen
   ========================================================================= */
function spawnCoins(n) {
  state.coinsField = [];
  for (let i = 0; i < n; i++) {
    const p = randRoadPos();
    state.coinsField.push({ x: p.x, y: p.y, r: 11, got: false, bob: Math.random() * 6.28 });
  }
}
function spawnObstacles(n) {
  state.obstacles = [];
  for (let i = 0; i < n; i++) {
    const p = randRoadPos();
    const type = Math.random() < 0.5 ? "cone" : "barrier";
    state.obstacles.push({ x: p.x, y: p.y, type, r: type === "cone" ? 12 : 18 });
  }
}
function newGoal() {
  // Ziel möglichst weit weg vom Auto
  let best = null, bestD = -1;
  for (let i = 0; i < 30; i++) {
    const p = randRoadPos();
    const d = Math.hypot(p.x - state.car.x, p.y - state.car.y);
    if (d > bestD) { bestD = d; best = p; }
  }
  state.goal = { x: best.x, y: best.y, r: 30 };
}

function makeCar(def, x, y) {
  return {
    def, x, y,
    angle: 0,        // Blickrichtung (rad)
    vx: 0, vy: 0,    // Geschwindigkeit (px/s) im Weltkoordinatensystem
    speed: 0,        // skalar (px/s, vorzeichenbehaftet)
  };
}

function startGame() {
  buildCity();
  const def = CARS.find(c => c.id === state.current) || CARS[0];
  const start = { x: 1 * TILE + ROAD / 4, y: 1 * TILE + ROAD / 4 };
  state.car = makeCar(def, start.x, start.y);
  state.car.angle = 0;
  spawnCoins(40);
  spawnObstacles(28);
  newGoal();
  state.running = true;
  last = performance.now();
  requestAnimationFrame(loop);
}

/* =========================================================================
   Fahrphysik (vereinfachtes Fahrradmodell mit Grip/Drift)
   ========================================================================= */
function updateCar(dt) {
  const car = state.car;
  const d = car.def;

  const throttle = (keys["KeyW"] || keys["ArrowUp"] || keys["touch-up"]) ? 1 : 0;
  const brake    = (keys["KeyS"] || keys["ArrowDown"] || keys["touch-down"]) ? 1 : 0;
  let steer = 0;
  if (keys["KeyA"] || keys["ArrowLeft"] || keys["touch-left"]) steer -= 1;
  if (keys["KeyD"] || keys["ArrowRight"] || keys["touch-right"]) steer += 1;
  const handbrake = keys["Space"] ? 1 : 0;

  // aktuelle Vorwärtsgeschwindigkeit (Projektion auf Blickrichtung)
  const fwdX = Math.cos(car.angle), fwdY = Math.sin(car.angle);
  let forwardSpeed = car.vx * fwdX + car.vy * fwdY;

  // Antrieb / Bremse
  if (throttle) forwardSpeed += d.accel * dt;
  if (brake) {
    if (forwardSpeed > 5) forwardSpeed -= d.accel * 1.4 * dt; // bremsen
    else forwardSpeed -= d.accel * 0.6 * dt;                  // rückwärts
  }
  // Luftwiderstand / Rollreibung
  forwardSpeed *= (1 - (handbrake ? 2.5 : 0.9) * dt * 0.7);
  if (!throttle && !brake) forwardSpeed *= (1 - 0.8 * dt);

  // Tempolimit
  const maxF = d.maxSpeed;
  forwardSpeed = Math.max(-maxF * 0.4, Math.min(maxF, forwardSpeed));

  // Lenken: stärker bei höherem Tempo wirksam, aber bei sehr hohem Tempo träger
  const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 60);
  const turn = steer * d.handling * dt * (1.2 - 0.4 * (Math.abs(forwardSpeed) / maxF));
  if (Math.abs(forwardSpeed) > 2) {
    car.angle += turn * speedFactor * Math.sign(forwardSpeed);
  }

  // Geschwindigkeitsvektor neu zusammensetzen (mit Grip → seitliches Wegrutschen)
  const newFwdX = Math.cos(car.angle), newFwdY = Math.sin(car.angle);
  // gewünschter Vektor entlang neuer Blickrichtung
  const desiredVx = newFwdX * forwardSpeed;
  const desiredVy = newFwdY * forwardSpeed;
  const grip = handbrake ? 0.55 : d.grip;
  car.vx = car.vx + (desiredVx - car.vx) * grip;
  car.vy = car.vy + (desiredVy - car.vy) * grip;

  // Position aktualisieren
  let nx = car.x + car.vx * dt;
  let ny = car.y + car.vy * dt;

  // Kollision mit Gebäuden (Auto als Kreis genähert)
  const cr = Math.max(d.w, d.h) * 0.42;
  for (const b of state.buildings) {
    if (b.park) continue;
    if (nx + cr > b.x && nx - cr < b.x + b.w && ny + cr > b.y && ny - cr < b.y + b.h) {
      // einfachste Auflösung: zurück auf vorherige Achse + abbremsen
      const overL = (nx + cr) - b.x;
      const overR = (b.x + b.w) - (nx - cr);
      const overT = (ny + cr) - b.y;
      const overB = (b.y + b.h) - (ny - cr);
      const minOver = Math.min(overL, overR, overT, overB);
      if (minOver === overL) nx = b.x - cr;
      else if (minOver === overR) nx = b.x + b.w + cr;
      else if (minOver === overT) ny = b.y - cr;
      else ny = b.y + b.h + cr;
      car.vx *= 0.3; car.vy *= 0.3;
      forwardSpeed *= 0.3;
    }
  }

  // Hindernisse: bremsen das Auto stark ab
  for (const o of state.obstacles) {
    const dist = Math.hypot(nx - o.x, ny - o.y);
    if (dist < o.r + cr) {
      const ang = Math.atan2(ny - o.y, nx - o.x);
      nx = o.x + Math.cos(ang) * (o.r + cr);
      ny = o.y + Math.sin(ang) * (o.r + cr);
      car.vx *= 0.45; car.vy *= 0.45;
    }
  }

  // Weltgrenzen
  nx = Math.max(cr, Math.min(WORLD - cr, nx));
  ny = Math.max(cr, Math.min(WORLD - cr, ny));

  car.x = nx; car.y = ny;
  car.speed = forwardSpeed;
}

/* =========================================================================
   Coins & Ziel prüfen
   ========================================================================= */
function checkPickups() {
  const car = state.car;
  const cr = Math.max(car.def.w, car.def.h) * 0.5;
  for (const c of state.coinsField) {
    if (c.got) continue;
    if (Math.hypot(car.x - c.x, car.y - c.y) < cr + c.r) {
      c.got = true;
      state.coins += 5;
      persist();
    }
  }
  // alle Coins eingesammelt? → neue ausstreuen
  if (state.coinsField.every(c => c.got)) spawnCoins(40);

  // Ziel erreicht?
  if (state.goal && Math.hypot(car.x - state.goal.x, car.y - state.goal.y) < state.goal.r) {
    state.coins += 50;
    persist();
    showToast("🎯 Ziel erreicht! +50 🪙");
    newGoal();
  }
}

let toastTimer = 0;
function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  toastTimer = 1.6;
}

/* =========================================================================
   Render
   ========================================================================= */
function resize() {
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  canvas.style.width = window.innerWidth + "px";
  canvas.style.height = window.innerHeight + "px";
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
}
window.addEventListener("resize", resize);

function draw() {
  const W = window.innerWidth, H = window.innerHeight;
  const car = state.car;

  // Kamera folgt dem Auto (leicht weich)
  state.camera.x += (car.x - W / 2 - state.camera.x) * 0.12;
  state.camera.y += (car.y - H / 2 - state.camera.y) * 0.12;
  const cam = state.camera;

  ctx.clearRect(0, 0, W, H);

  // Hintergrund (Asphalt/Gras)
  ctx.fillStyle = "#2f3338";
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(-cam.x, -cam.y);

  // sichtbarer Bereich für Culling
  const view = { x0: cam.x - 50, y0: cam.y - 50, x1: cam.x + W + 50, y1: cam.y + H + 50 };

  // Straßenraster zeichnen
  drawRoads(view);

  // Gebäude
  for (const b of state.buildings) {
    if (b.x > view.x1 || b.x + b.w < view.x0 || b.y > view.y1 || b.y + b.h < view.y0) continue;
    if (b.park) {
      ctx.fillStyle = "#3f6b40";
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = "#4f8050";
      for (let i = 0; i < 5; i++) {
        const tx = b.x + (i * 53 % b.w), ty = b.y + (i * 37 % b.h);
        ctx.beginPath(); ctx.arc(tx + 12, ty + 12, 12, 0, 7); ctx.fill();
      }
    } else {
      const c = Math.floor(70 * b.shade) + 40;
      ctx.fillStyle = `rgb(${c},${c+6},${c+12})`;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      // Dach-Highlight
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(b.x, b.y, b.w, 6);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
  }

  // Coins
  for (const c of state.coinsField) {
    if (c.got) continue;
    if (c.x < view.x0 || c.x > view.x1 || c.y < view.y0 || c.y > view.y1) continue;
    const bob = Math.sin(state.t * 4 + c.bob) * 2;
    ctx.beginPath();
    ctx.fillStyle = "#ffd84d";
    ctx.arc(c.x, c.y + bob, c.r, 0, 7);
    ctx.fill();
    ctx.strokeStyle = "#bb8e00"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#bb8e00"; ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("$", c.x, c.y + bob + 1);
  }

  // Ziel
  if (state.goal) {
    const g = state.goal;
    const pulse = 0.6 + 0.4 * Math.sin(state.t * 3);
    ctx.beginPath();
    ctx.fillStyle = `rgba(110,231,255,${0.18 * pulse + 0.1})`;
    ctx.arc(g.x, g.y, g.r, 0, 7); ctx.fill();
    ctx.strokeStyle = "#6ee7ff"; ctx.lineWidth = 4;
    ctx.setLineDash([10, 8]); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "#6ee7ff"; ctx.font = "bold 26px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("🎯", g.x, g.y);
  }

  // Hindernisse
  for (const o of state.obstacles) {
    if (o.x < view.x0 || o.x > view.x1 || o.y < view.y0 || o.y > view.y1) continue;
    if (o.type === "cone") {
      ctx.fillStyle = "#ff7a1a";
      ctx.beginPath();
      ctx.moveTo(o.x, o.y - 14);
      ctx.lineTo(o.x - 11, o.y + 12);
      ctx.lineTo(o.x + 11, o.y + 12);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillRect(o.x - 8, o.y - 1, 16, 5);
    } else {
      ctx.fillStyle = "#d23b3b";
      ctx.fillRect(o.x - 20, o.y - 8, 40, 16);
      ctx.fillStyle = "#fff";
      for (let i = -1; i <= 1; i++) ctx.fillRect(o.x + i * 12 - 3, o.y - 8, 6, 16);
    }
  }

  // Auto
  drawCar(car);

  ctx.restore();

  // HUD aktualisieren
  document.getElementById("coins").textContent = state.coins;
  document.getElementById("speed").textContent = Math.round(Math.abs(car.speed) * 0.35);
  document.getElementById("car-name").textContent = car.def.name;
  const gd = state.goal ? Math.round(Math.hypot(car.x - state.goal.x, car.y - state.goal.y) / 6) : 0;
  document.getElementById("goal-dist").textContent = gd;

  drawMinimap();
}

function drawRoads(view) {
  // Asphalt-Flächen
  ctx.fillStyle = "#42474d";
  for (let gx = 0; gx <= GRID; gx++) {
    const x = gx * TILE;
    ctx.fillRect(x, view.y0, ROAD, view.y1 - view.y0); // vertikale Straße
  }
  for (let gy = 0; gy <= GRID; gy++) {
    const y = gy * TILE;
    ctx.fillRect(view.x0, y, view.x1 - view.x0, ROAD); // horizontale Straße
  }
  // Mittelstreifen
  ctx.strokeStyle = "rgba(255,221,77,0.55)";
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 16]);
  for (let gx = 0; gx <= GRID; gx++) {
    const x = gx * TILE + ROAD / 2;
    ctx.beginPath(); ctx.moveTo(x, view.y0); ctx.lineTo(x, view.y1); ctx.stroke();
  }
  for (let gy = 0; gy <= GRID; gy++) {
    const y = gy * TILE + ROAD / 2;
    ctx.beginPath(); ctx.moveTo(view.x0, y); ctx.lineTo(view.x1, y); ctx.stroke();
  }
  ctx.setLineDash([]);
}

function drawCar(car) {
  const d = car.def;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle + Math.PI / 2); // Sprite zeigt nach oben → +90° an Blickrichtung

  // Schatten
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  roundRect(-d.w / 2 + 3, -d.h / 2 + 4, d.w, d.h, 6); ctx.fill();

  // Karosserie
  ctx.fillStyle = d.color;
  roundRect(-d.w / 2, -d.h / 2, d.w, d.h, 6); ctx.fill();

  // Fenster
  ctx.fillStyle = "rgba(20,30,40,0.85)";
  roundRect(-d.w / 2 + 4, -d.h / 2 + 7, d.w - 8, d.h * 0.32, 3); ctx.fill();
  roundRect(-d.w / 2 + 4, d.h * 0.05, d.w - 8, d.h * 0.28, 3); ctx.fill();

  // Frontlichter
  ctx.fillStyle = "#fff7c4";
  ctx.fillRect(-d.w / 2 + 2, -d.h / 2, 5, 4);
  ctx.fillRect(d.w / 2 - 7, -d.h / 2, 5, 4);

  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawMinimap() {
  const S = 160;
  mctx.clearRect(0, 0, S, S);
  const scale = S / WORLD;
  mctx.fillStyle = "rgba(30,34,40,0.9)";
  mctx.fillRect(0, 0, S, S);
  // Straßen grob
  mctx.strokeStyle = "rgba(120,130,140,0.5)";
  mctx.lineWidth = 1;
  for (let g = 0; g <= GRID; g++) {
    const p = g * TILE * scale;
    mctx.beginPath(); mctx.moveTo(p, 0); mctx.lineTo(p, S); mctx.stroke();
    mctx.beginPath(); mctx.moveTo(0, p); mctx.lineTo(S, p); mctx.stroke();
  }
  // Coins
  mctx.fillStyle = "#ffd84d";
  for (const c of state.coinsField) {
    if (c.got) continue;
    mctx.fillRect(c.x * scale - 1, c.y * scale - 1, 2, 2);
  }
  // Ziel
  if (state.goal) {
    mctx.fillStyle = "#6ee7ff";
    mctx.beginPath();
    mctx.arc(state.goal.x * scale, state.goal.y * scale, 4, 0, 7);
    mctx.fill();
  }
  // Auto
  mctx.fillStyle = "#ff5050";
  mctx.beginPath();
  mctx.arc(state.car.x * scale, state.car.y * scale, 3, 0, 7);
  mctx.fill();
}

/* =========================================================================
   Hauptschleife
   ========================================================================= */
let last = 0;
function loop(now) {
  if (!state.running) return;
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05; // Stabilität bei Tab-Wechsel
  state.t += dt;

  updateCar(dt);
  checkPickups();
  draw();

  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) document.getElementById("toast").classList.add("hidden");
  }

  requestAnimationFrame(loop);
}

/* =========================================================================
   Garage / Shop
   ========================================================================= */
function openGarage() {
  state.running = false;
  const g = document.getElementById("garage");
  document.getElementById("garage-coins").textContent = state.coins;
  const list = document.getElementById("car-list");
  list.innerHTML = "";

  for (const def of CARS) {
    const owned = state.owned.includes(def.id);
    const active = state.current === def.id;
    const card = document.createElement("div");
    card.className = "car-card" + (owned ? " owned" : "") + (active ? " active" : "");

    const stat = (label, val, max) =>
      `<span>${label} <b>${"▮".repeat(Math.round(val / max * 5)).padEnd(5, "▯")}</b></span>`;

    card.innerHTML = `
      <div class="car-swatch" style="background:${def.color}"></div>
      <div class="car-info">
        <div class="cname">${def.name}</div>
        <div class="car-stats">
          ${stat("Speed", def.maxSpeed, 560)}
          ${stat("Beschl.", def.accel, 1250)}
          ${stat("Handling", def.handling, 4.8)}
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
          persist();
          openGarage();
        }
      };
      action.appendChild(b);
    }
    list.appendChild(card);
  }
  g.classList.remove("hidden");
}

function closeGarage() {
  document.getElementById("garage").classList.add("hidden");
  // Auto auf gewähltes Modell aktualisieren (Position behalten)
  const def = CARS.find(c => c.id === state.current) || CARS[0];
  state.car.def = def;
  state.running = true;
  last = performance.now();
  requestAnimationFrame(loop);
}

/* =========================================================================
   Eingabe
   ========================================================================= */
window.addEventListener("keydown", (e) => {
  if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].includes(e.code)) e.preventDefault();
  if (e.code === "KeyG" && state.running) { openGarage(); return; }
  if (e.code === "KeyG" && !state.running && !document.getElementById("garage").classList.contains("hidden")) {
    closeGarage(); return;
  }
  setKey(e.code, true);
});
window.addEventListener("keyup", (e) => setKey(e.code, false));

document.getElementById("start-btn").onclick = () => {
  document.getElementById("start").classList.add("hidden");
  if (isTouch) document.getElementById("touch-controls").classList.add("show");
  startGame();
};
document.getElementById("close-garage").onclick = closeGarage;

/* Touch */
const isTouch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
document.querySelectorAll(".tbtn").forEach(btn => {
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

resize();
