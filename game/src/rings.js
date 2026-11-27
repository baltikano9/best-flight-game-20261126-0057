// rings.js — the 12-ring course down the canyon: ring placement along the
// winding centreline, the glowing torus meshes, and pass-through detection.
// One job: the course and its scoring gates.
import * as THREE from 'three';
import { canyonCenterX } from './terrain.js';

export const RING_COUNT = 12;
export const RING_RADIUS = 9;
export const RING_FUEL_BONUS = 6;
export const RING_POINTS = 100;

// Ring heights alternate low (thread the canyon) and high (climb over a spur)
// so the course asks for pitch work, not just steering.
const RING_HEIGHTS = [16, 24, 14, 30, 18, 26, 15, 32, 20, 28, 16, 24];

export function createRings(scene) {
  const rings = [];
  const geo = new THREE.TorusGeometry(RING_RADIUS, 0.7, 12, 40);
  const matNext = new THREE.MeshBasicMaterial({ color: 0xffc93c });
  const matLater = new THREE.MeshBasicMaterial({ color: 0x2fd4ff, transparent: true, opacity: 0.55 });
  const matDone = new THREE.MeshBasicMaterial({ color: 0x37d67a, transparent: true, opacity: 0.35 });

  for (let i = 0; i < RING_COUNT; i++) {
    const z = -170 - i * 138;
    const x = canyonCenterX(z);
    const y = RING_HEIGHTS[i];
    const mesh = new THREE.Mesh(geo, i === 0 ? matNext : matLater);
    mesh.position.set(x, y, z);
    // Face the ring along the course (roughly -Z, tilted to the centreline).
    const ahead = new THREE.Vector3(canyonCenterX(z - 60) - x, 0, -60).normalize();
    mesh.lookAt(mesh.position.clone().add(ahead));
    scene.add(mesh);
    // A small floating marker above the next ring so it reads from afar.
    const beacon = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 2.6, 8),
      new THREE.MeshBasicMaterial({ color: 0xffc93c }),
    );
    beacon.position.set(x, y + RING_RADIUS + 4, z);
    beacon.rotation.x = Math.PI;
    scene.add(beacon);
    rings.push({ index: i, mesh, beacon, position: mesh.position.clone(), normal: ahead, done: false });
  }

  let next = 0;
  let pulse = 0;

  function reset() {
    next = 0;
    for (const r of rings) {
      r.done = false;
      r.mesh.material = r.index === 0 ? matNext : matLater;
      r.beacon.visible = r.index === 0;
    }
  }

  // Returns the ring just flown through, or null. Only the next ring counts,
  // and only while crossing its plane within the hoop.
  function checkPass(position) {
    if (next >= RING_COUNT) return null;
    const ring = rings[next];
    const d = new THREE.Vector3().subVectors(position, ring.position);
    const along = d.dot(ring.normal);
    if (Math.abs(along) > 4) return null;
    const radial = d.clone().addScaledVector(ring.normal, -along).length();
    if (radial > RING_RADIUS) return null;
    ring.done = true;
    ring.mesh.material = matDone;
    ring.beacon.visible = false;
    next += 1;
    if (next < RING_COUNT) {
      rings[next].mesh.material = matNext;
      rings[next].beacon.visible = true;
    }
    return ring;
  }

  function update(dt, time) {
    pulse += dt;
    if (next < RING_COUNT) {
      const s = 1 + 0.06 * Math.sin(time * 4);
      rings[next].mesh.scale.setScalar(s);
      rings[next].beacon.position.y = rings[next].position.y + RING_RADIUS + 4 + Math.sin(time * 2) * 0.8;
    }
  }

  function nextRing() { return next < RING_COUNT ? rings[next] : null; }
  function remaining() { return RING_COUNT - next; }

  return { rings, reset, checkPass, update, nextRing, remaining, count: RING_COUNT };
}
