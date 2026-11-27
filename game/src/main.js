// main.js — bootstrap + game loop + state machine. One job: run the game.
// States: menu -> flying -> paused / crashed / complete. The world, the
// aircraft, the rings, the camera, the HUD and the audio each live in their
// own module; this file wires them together and decides what happened.
import * as THREE from 'three';
import { createTerrain, heightAt, canyonCenterX, RUNWAY } from './terrain.js';
import { createAircraft } from './aircraft.js';
import { createRings, RING_COUNT, RING_POINTS, RING_FUEL_BONUS } from './rings.js';
import { createControls } from './controls.js';
import { createHud } from './hud.js';
import { createAudio } from './audio.js';
import { createCamera } from './camera.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 4000);
const terrain = createTerrain(scene);
const aircraft = createAircraft(scene);
const rings = createRings(scene);
const hud = createHud();
const audio = createAudio();
const chase = createCamera(camera);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Game state ------------------------------------------------------------
let mode = 'menu'; // menu | flying | paused | crashed | complete
let score = 0;
let elapsed = 0;
let crashReason = '';
let debris = [];
let debrisTime = 0;
let endShown = false;
let warnedBounds = 0;

const PAR_TIME = 240; // seconds: ring run + return + landing

// --- Screenshot presets (?shot=cover|rings|landing) -------------------------
// Deterministic composed frames for the shots named in shots.json. Parses
// URLSearchParams, skips the menu and freezes the aircraft on a fixed
// placement (no physics, no input, no randomness) so the same URL renders
// the same view on every load. &seed= is accepted and ignored: placements
// are fixed, never random. Normal play (no ?shot=) is untouched.
const shotParams = new URLSearchParams(window.location.search);
const SHOT_NAMES = ['cover', 'rings', 'landing'];
const shotName = SHOT_NAMES.includes(shotParams.get('shot')) ? shotParams.get('shot') : null;
const shotMode = shotName !== null;
let shotFrames = 0;
window.__shotReady = false;

// HUD values shown in a shot frame (fixed, so the instruments never flicker).
const shotHud = { speed: 0, throttle: 0, fuel: 100, elapsed: 0, score: 0, done: 0, objective: '' };

function yawForVector(fx, fz) {
  // Forward is (-sin yaw, ..., -cos yaw); invert it for a desired heading.
  return Math.atan2(-fx, -fz);
}

function placeShotAircraft(x, y, z, yaw, pitch, speed, throttle, fuel) {
  const s = aircraft.state;
  s.position.set(x, y, z);
  s.yaw = yaw; s.pitch = pitch; s.bank = 0;
  s.speed = speed; s.throttle = throttle; s.fuel = fuel; s.stalled = false;
  aircraft.group.position.copy(s.position);
  aircraft.group.rotation.set(pitch, yaw, 0, 'YXZ');
}

function setupShot() {
  mode = 'flying';
  if (shotName === 'landing') {
    // All 12 rings done: fly them through in order so the course state
    // settles, then place low on final approach to the runway strip.
    for (let i = 0; i < RING_COUNT; i++) rings.checkPass(rings.rings[i].position.clone());
    placeShotAircraft(canyonCenterX(205), 7.5, 205, 0, -0.05, 28, 0.30, 45);
    Object.assign(shotHud, {
      speed: 28, throttle: 0.30, fuel: 45, elapsed: 210, score: 1200, done: 12,
      objective: 'All rings done — land on the runway',
    });
  } else {
    const targetIndex = shotName === 'cover' ? 3 : 2; // ring 4 / ring 3
    // Metres before the ring. Chase camera sits 13 m behind the aircraft,
    // so the ring is distance+13 m from the lens: cover 45 m -> ring ~26% of
    // frame height (readable gold ring, canyon still in frame); rings 16 m
    // -> ring ~51% of frame height, filling the centre of the frame.
    const distance = shotName === 'cover' ? 45 : 16;
    for (let i = 0; i < targetIndex; i++) rings.checkPass(rings.rings[i].position.clone());
    const ring = rings.rings[targetIndex];
    const n = ring.normal;
    const yaw = yawForVector(n.x, n.z);
    placeShotAircraft(
      ring.position.x - n.x * distance, ring.position.y, ring.position.z - n.z * distance,
      yaw, 0,
      shotName === 'cover' ? 45 : 42,
      shotName === 'cover' ? 0.75 : 0.70,
      shotName === 'cover' ? 82 : 88,
    );
    Object.assign(shotHud, {
      speed: shotName === 'cover' ? 45 : 42,
      throttle: shotName === 'cover' ? 0.75 : 0.70,
      fuel: shotName === 'cover' ? 82 : 88,
      elapsed: shotName === 'cover' ? 95 : 62,
      score: targetIndex * RING_POINTS,
      done: targetIndex,
      objective: `Fly through ring ${targetIndex + 1} of ${RING_COUNT}`,
    });
  }
  score = shotHud.score;
  elapsed = shotHud.elapsed;
  chase.snapTo(aircraft.state.position, aircraft.state.yaw, aircraft.state.pitch);
  hud.showFlying();
}

function resetGame() {
  aircraft.reset();
  aircraft.group.visible = true; // crash() hides the mesh; bring it back
  rings.reset();
  score = 0;
  elapsed = 0;
  crashReason = '';
  endShown = false;
  warnedBounds = 0;
  clearDebris();
  chase.snapTo(aircraft.state.position, aircraft.state.yaw, aircraft.state.pitch);
  hud.showFlying();
  hud.showMessage('Take off!', 'Full throttle, then thread ring 1 — it glows gold.', 3);
}

function startFlying() {
  if (shotMode) return; // frozen frame: clicks/keys must not reset the shot
  if (mode === 'menu' || mode === 'crashed' || mode === 'complete') {
    resetGame();
    mode = 'flying';
    audio.start();
  } else if (mode === 'paused') {
    mode = 'flying';
    hud.hidePause();
    audio.start();
  }
}

function togglePause() {
  if (shotMode) return;
  if (mode === 'flying') {
    mode = 'paused';
    hud.showPause();
    audio.stop();
  } else if (mode === 'paused') {
    startFlying();
  }
}

function restart() {
  if (shotMode) return;
  if (mode !== 'menu') {
    resetGame();
    mode = 'flying';
    audio.start();
  }
}

const controls = createControls(startFlying, togglePause, restart);
document.getElementById('startBtn').addEventListener('click', startFlying);
document.getElementById('resumeBtn').addEventListener('click', startFlying);
document.getElementById('restartBtn').addEventListener('click', restart);

// --- Crash debris ----------------------------------------------------------
function spawnDebris(position) {
  clearDebris();
  const mat = new THREE.MeshLambertMaterial({ color: 0xe8452c });
  const mat2 = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
  for (let i = 0; i < 26; i++) {
    const piece = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.25, 0.6), i % 3 ? mat : mat2);
    piece.position.copy(position);
    piece.userData.vel = new THREE.Vector3(
      (Math.random() - 0.5) * 22,
      Math.random() * 14 + 4,
      (Math.random() - 0.5) * 22,
    );
    piece.userData.spin = new THREE.Vector3(
      (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9,
    );
    scene.add(piece);
    debris.push(piece);
  }
  debrisTime = 0;
}

function clearDebris() {
  for (const d of debris) scene.remove(d);
  debris = [];
}

function updateDebris(dt) {
  debrisTime += dt;
  for (const d of debris) {
    d.userData.vel.y -= 22 * dt;
    d.position.addScaledVector(d.userData.vel, dt);
    d.rotation.x += d.userData.spin.x * dt;
    d.rotation.y += d.userData.spin.y * dt;
    d.rotation.z += d.userData.spin.z * dt;
    const g = heightAt(d.position.x, d.position.z) + 0.2;
    if (d.position.y < g) { d.position.y = g; d.userData.vel.set(0, 0, 0); d.userData.spin.set(0, 0, 0); }
  }
}

// --- Landing ----------------------------------------------------------------
// After all 12 rings: touch down gently on the runway strip to finish.
function tryLanding() {
  const p = aircraft.state.position;
  const overRunway =
    Math.abs(p.x - canyonCenterX(100)) <= RUNWAY.halfWidth + 3 &&
    p.z >= RUNWAY.zMin - 10 && p.z <= RUNWAY.zMax + 10;
  if (!overRunway) return false;
  const ground = heightAt(p.x, p.z);
  if (p.y > ground + 3.5) return false;
  if (aircraft.state.speed > 32 || Math.abs(aircraft.state.pitch) > 0.3) {
    crash('You came in too hot — the runway ran out under you.');
    return true;
  }
  return 'landed';
}

function crashReasonFor(p) {
  const overRunway =
    Math.abs(p.x - canyonCenterX(100)) <= RUNWAY.halfWidth + 3 &&
    p.z >= RUNWAY.zMin - 10 && p.z <= RUNWAY.zMax + 10;
  if (overRunway) return 'You hit the runway hard — come in slower and flatter.';
  if (aircraft.state.stalled) return 'You stalled into the canyon floor.';
  const ground = heightAt(p.x, p.z);
  return ground < 4 ? 'You ditched in the river.' : 'You hit the canyon wall.';
}

function crash(reason) {
  if (mode !== 'flying') return;
  mode = 'crashed';
  crashReason = reason;
  aircraft.group.visible = false;
  spawnDebris(aircraft.state.position);
  chase.addShake(2.2);
  audio.crashThud();
  audio.stop();
}

function completeCourse() {
  if (mode !== 'flying') return;
  mode = 'complete';
  const timeBonus = Math.max(0, Math.round((PAR_TIME - elapsed) * 5));
  const fuelBonus = Math.round(aircraft.state.fuel * 2);
  score += timeBonus + fuelBonus;
  audio.landFanfare();
  audio.stop();
  hud.showEnd(
    'Course complete!',
    'All 12 rings, and a clean landing back on the runway strip.',
    score,
    `Rings 12/12 · Time ${fmtClock(elapsed)} · Time bonus +${timeBonus} · Fuel bonus +${fuelBonus}`,
  );
  endShown = true;
}

function fmtClock(s) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

// --- Main loop ---------------------------------------------------------------
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!shotMode) terrain.update(dt); // frozen clouds in shot mode: deterministic frame

  if (shotMode) {
    // Frozen composed frame: fixed aircraft, fixed chase camera, fixed HUD.
    // No physics, no input, no ring pulse — the same URL, the same view.
    chase.snapTo(aircraft.state.position, aircraft.state.yaw, aircraft.state.pitch);
    hud.update({
      position: aircraft.state.position,
      speed: shotHud.speed,
      heading: aircraft.headingDegrees(),
      throttle: shotHud.throttle,
      fuel: shotHud.fuel,
      time: shotHud.elapsed,
      score: shotHud.score,
      pitch: aircraft.state.pitch,
      bank: aircraft.state.bank,
      stalled: false,
    }, { done: shotHud.done, total: RING_COUNT }, shotHud.objective);
  } else if (mode === 'flying') {
    elapsed += dt;
    const input = controls.read();
    const result = aircraft.update(dt, input);
    const p = aircraft.state.position;

    // Ring in order: +100 pts, +6 fuel, chime.
    const passed = rings.checkPass(p);
    if (passed) {
      score += RING_POINTS;
      aircraft.addFuel(RING_FUEL_BONUS);
      audio.ringChime();
      const left = rings.remaining();
      hud.showMessage(
        left === 0 ? 'All rings!' : `Ring ${passed.index + 1} of ${RING_COUNT}`,
        left === 0
          ? 'Turn around — land on the runway to finish.'
          : `+${RING_POINTS} pts · +${RING_FUEL_BONUS} fuel · ${left} to go`,
        2.2,
      );
    }
    rings.update(dt, elapsed);

    // Out-of-course nudge (the terrain mesh ends; the maths does not).
    if ((Math.abs(p.x) > 520 || p.z < -1980 || p.z > 380) && elapsed - warnedBounds > 6) {
      warnedBounds = elapsed;
      hud.showMessage('Turn back!', 'The course is behind you.', 2.5);
    }

    if (result.crashed) {
      if (rings.remaining() === 0) {
        const landing = tryLanding();
        if (landing === 'landed') completeCourse();
        else if (!landing) crash(crashReasonFor(p));
        // tryLanding() may itself have called crash() for a hot landing.
      } else {
        crash(crashReasonFor(p));
      }
    }

    chase.update(dt, p, aircraft.state.yaw, aircraft.state.pitch);
    audio.update(aircraft.state.throttle, aircraft.state.speed, true);
    const objective = rings.remaining() === 0
      ? 'All rings done — land on the runway'
      : `Fly through ring ${RING_COUNT - rings.remaining() + 1} of ${RING_COUNT}`;
    hud.update({
      position: aircraft.state.position,
      speed: aircraft.state.speed,
      heading: aircraft.headingDegrees(),
      throttle: aircraft.state.throttle,
      fuel: aircraft.state.fuel,
      time: elapsed,
      score,
      pitch: aircraft.state.pitch,
      bank: aircraft.state.bank,
      stalled: aircraft.state.stalled,
    }, { done: RING_COUNT - rings.remaining(), total: RING_COUNT }, objective);
  } else if (mode === 'menu') {
    // Idle on the runway: slow orbit so the start screen shows the world.
    const t = clock.elapsedTime * 0.08;
    const p = aircraft.state.position;
    camera.position.set(p.x + Math.sin(t) * 16, p.y + 6, p.z + Math.cos(t) * 16);
    camera.lookAt(p.x, p.y + 1, p.z - 10);
    aircraft.group.rotation.y = 0;
  } else if (mode === 'crashed' || mode === 'complete') {
    updateDebris(dt);
    chase.update(dt, aircraft.state.position, aircraft.state.yaw, aircraft.state.pitch);
    if (mode === 'crashed' && debrisTime > 1.4 && !endShown) {
      endShown = true;
      const detail = `Rings ${RING_COUNT - rings.remaining()}/${RING_COUNT} · Time ${fmtClock(elapsed)} · ` +
        `Top speed ${Math.round(aircraft.state.speed)} m/s`;
      hud.showEnd('Crashed', crashReason, score, detail);
    }
  } else if (mode === 'paused') {
    // Frozen frame: render, but advance nothing.
  }

  renderer.render(scene, camera);
  if (shotMode) {
    // Signal the screenshot script only after 2 frames rendered with the HUD up.
    shotFrames += 1;
    if (shotFrames >= 2) window.__shotReady = true;
  }
}

// Start on the runway, camera settled behind the aircraft — unless a shot
// preset was requested, in which case go straight to the composed frame.
if (shotMode) {
  setupShot();
} else {
  chase.snapTo(aircraft.state.position, aircraft.state.yaw, aircraft.state.pitch);
  hud.showStart();
}
animate();
