// camera.js — the chase camera. One job: follow the aircraft smoothly from
// behind and above, look ahead down the course, and never fight the pilot:
// it trails the aircraft's position, not its bank, so the horizon stays
// steady while the plane rolls.
import * as THREE from 'three';

export function createCamera(camera) {
  const desired = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let shake = 0;

  function snapTo(position, yaw, pitch) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fwd = new THREE.Vector3(-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp);
    desired.copy(position).addScaledVector(fwd, -13).addScaledVector(up, 3.6);
    camera.position.copy(desired);
    lookTarget.copy(position).addScaledVector(fwd, 26).addScaledVector(up, 1.2);
    camera.lookAt(lookTarget);
  }

  function update(dt, position, yaw, pitch) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fwd = new THREE.Vector3(-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp);
    desired.copy(position).addScaledVector(fwd, -13).addScaledVector(up, 3.6);
    // Exponential smoothing: fast enough to feel attached, slow enough to
    // swallow bumps. Frame-rate independent via 1 - exp(-k dt).
    const k = 1 - Math.exp(-5.5 * dt);
    camera.position.lerp(desired, k);
    lookTarget.copy(position).addScaledVector(fwd, 26).addScaledVector(up, 1.2);
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.position.z += (Math.random() - 0.5) * shake;
      shake *= Math.exp(-3.5 * dt);
    }
    camera.lookAt(lookTarget);
  }

  function addShake(amount) { shake = Math.max(shake, amount); }

  return { snapTo, update, addShake };
}
