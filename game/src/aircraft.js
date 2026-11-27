// aircraft.js — the aircraft mesh (built from three.js geometry: fuselage,
// wings, tail, canopy, navigation lights) and the flight model: throttle,
// lift, drag, banking turns, stall and fuel burn. One job: how the plane
// looks and how it flies.
import * as THREE from 'three';
import { heightAt, canyonCenterX, STALL_SPEED } from './terrain.js';

export const MAX_SPEED = 62;      // m/s at full throttle
export const MIN_SPEED = 12;      // m/s at idle
export const STALL_WARN_SPEED = 22;
const GRAVITY_SINK = 14;          // m/s^2 of sink at a full stall

export function buildAircraftMesh() {
  const g = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ color: 0xe8452c }); // sunset red
  const paint2 = new THREE.MeshLambertMaterial({ color: 0xf6f1e6 }); // cream
  const dark = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
  const glass = new THREE.MeshLambertMaterial({ color: 0x9fd4e8, emissive: 0x1c4a5e });

  // Fuselage: a tapered cylinder pointing -Z, plus a pointed nose cone.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.95, 4.6, 10), paint);
  body.rotation.x = Math.PI / 2;
  g.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.4, 10), paint2);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -3.0;
  g.add(nose);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 8), dark);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -3.85;
  g.add(spinner);

  // Main wings: low, slightly swept, with cream tips.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.16, 1.5), paint);
  wing.position.set(0, -0.15, -0.3);
  g.add(wing);
  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 1.4), paint2);
    tip.position.set(s * 3.9, -0.15, -0.3);
    g.add(tip);
  }
  // Tail: horizontal stabiliser + vertical fin.
  const stab = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 0.9), paint2);
  stab.position.set(0, 0.1, 2.1);
  g.add(stab);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.3, 1.1), paint);
  fin.position.set(0, 0.65, 2.05);
  g.add(fin);
  // Canopy: a glass bubble the pilot sits under.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10), glass);
  canopy.scale.set(0.85, 0.62, 1.5);
  canopy.position.set(0, 0.62, -0.9);
  g.add(canopy);
  // Propeller: two thin blades that spin with speed (updated in main loop).
  const prop = new THREE.Group();
  for (const a of [0, Math.PI / 2]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.6, 0.08), dark);
    blade.rotation.z = a;
    prop.add(blade);
  }
  prop.position.z = -3.95;
  g.add(prop);
  // Navigation lights: red port, green starboard, white tail strobe.
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  navL.position.set(-4.2, -0.15, -0.3);
  g.add(navL);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0x2aff66 }));
  navR.position.set(4.2, -0.15, -0.3);
  g.add(navR);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  strobe.position.set(0, 0.15, 2.6);
  g.add(strobe);

  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { group: g, prop, strobe };
}

export function createAircraft(scene) {
  const { group, prop, strobe } = buildAircraftMesh();
  scene.add(group);

  const state = {
    position: new THREE.Vector3(),
    yaw: 0, pitch: 0, bank: 0,
    speed: 0, throttle: 0,
    fuel: 100, stalled: false, time: 0,
  };
  let sinkVel = 0;
  let strobeT = 0;

  function reset() {
    const cx = canyonCenterX(100);
    state.position.set(cx, 4.5, 100);
    state.yaw = 0; state.pitch = 0; state.bank = 0;
    state.speed = 0; state.throttle = 0.35;
    state.fuel = 100; state.stalled = false; state.time = 0;
    sinkVel = 0;
    group.position.copy(state.position);
    group.rotation.set(0, 0, 0);
  }
  reset();

  // input: { pitch: -1..1 (positive = pull up), roll: -1..1 (positive = bank right),
  //          throttleUp, throttleDown } — all from controls.js.
  function update(dt, input) {
    state.time += dt;
    // Throttle: Shift/W up, Ctrl/S down, 0.45 per second.
    if (input.throttleUp) state.throttle += 0.45 * dt;
    if (input.throttleDown) state.throttle -= 0.55 * dt;
    state.throttle = Math.max(0, Math.min(1, state.throttle));
    if (state.fuel <= 0) state.throttle = 0;

    // Speed chases the throttle target; drag pulls it back.
    const target = MIN_SPEED + state.throttle * (MAX_SPEED - MIN_SPEED);
    const rate = target > state.speed ? 11 : 16;
    state.speed += Math.max(-rate * dt, Math.min(rate * dt, target - state.speed));

    // Stall: below STALL_SPEED the wings quit and the nose drops.
    const stallFrac = Math.max(0, (STALL_SPEED - state.speed) / STALL_SPEED);
    state.stalled = stallFrac > 0.25;
    const authority = 0.35 + 0.65 * Math.min(1, state.speed / STALL_SPEED);

    // Bank toward the input, then turn at a rate set by the bank and speed.
    const bankTarget = input.roll * 0.95;
    state.bank += (bankTarget - state.bank) * Math.min(1, 3.2 * dt);
    const speedFactor = Math.max(0.3, Math.min(1.15, state.speed / 40));
    state.yaw -= state.bank * 0.62 * speedFactor * dt;

    // Pitch toward the input; a stalled wing barely answers the stick.
    const pitchTarget = input.pitch * 0.5 * authority;
    state.pitch += (pitchTarget - state.pitch) * Math.min(1, 2.4 * dt);

    // Forward vector from yaw + pitch (roll does not steer the nose).
    const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw);
    const fwd = new THREE.Vector3(-sy * cp, sp, -cy * cp);
    state.position.addScaledVector(fwd, state.speed * dt);

    // Stall sink: gravity wins while the wing is stalled. sinkVel is a
    // velocity (m/s) chasing a target of up to GRAVITY_SINK m/s down.
    const sinkTarget = stallFrac * GRAVITY_SINK;
    sinkVel += (sinkTarget - sinkVel) * Math.min(1, 2.0 * dt);
    state.position.y -= sinkVel * dt;

    // Fuel: cruise sips, full throttle drinks. Rings refund some.
    const drain = (0.22 + state.throttle * 0.85) * dt;
    state.fuel = Math.max(0, state.fuel - drain);

    // Terrain collision (caller reads crashed flag).
    const ground = heightAt(state.position.x, state.position.z);
    const crashed = state.position.y <= ground + 1.0;

    // Pose the mesh: pitch, yaw, bank (bank right = right wing down).
    group.position.copy(state.position);
    group.rotation.set(state.pitch, state.yaw, -state.bank, 'YXZ');
    prop.rotation.z += dt * (4 + state.speed * 1.1);
    strobeT += dt;
    strobe.visible = (strobeT % 1.2) < 0.12;

    return { crashed, ground, stallFrac };
  }

  function headingDegrees() {
    // 0 deg = -Z (north, down the canyon), clockwise positive.
    const fwdX = -Math.sin(state.yaw) * Math.cos(state.pitch);
    const fwdZ = -Math.cos(state.yaw) * Math.cos(state.pitch);
    let h = (Math.atan2(fwdX, -fwdZ) * 180) / Math.PI;
    if (h < 0) h += 360;
    return h;
  }

  function addFuel(amount) { state.fuel = Math.min(100, state.fuel + amount); }

  return { group, state, update, reset, headingDegrees, addFuel };
}
