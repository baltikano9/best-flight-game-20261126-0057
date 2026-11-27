// terrain.js — procedural canyon world: heightfield, river, runway, mesas,
// sky dome, clouds, distant mountains and lighting. One job: the world the
// aircraft flies in. Deterministic (no Math.random in terrain shape) so the
// course is identical every flight.
import * as THREE from 'three';

// Course runs along -Z. The canyon centreline winds gently with z.
export function canyonCenterX(z) {
  return 55 * Math.sin(z * 0.0035) + 25 * Math.sin(z * 0.0013 + 1.7);
}

// Runway strip on the flat canyon floor near the start (z = +40 .. +160).
export const RUNWAY = { x: 0, zMin: 40, zMax: 160, halfWidth: 8, y: 2.15 };
export const COURSE_END_Z = -1820;
export const STALL_SPEED = 18;

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function sstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
// Cheap deterministic value noise in [-1, 1].
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const h = (a, b) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
  const v = a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
  return v * 2 - 1;
}

// Ground height at (x, z). Canyon floor ~2 m, mesa plateau ~42-56 m.
export function heightAt(x, z) {
  const cx = canyonCenterX(z);
  const d = Math.abs(x - cx);
  const floorH = 2.0 + 1.2 * vnoise(x * 0.05, z * 0.05);
  const mesaH = 42 + 14 * vnoise(x * 0.02 + 7, z * 0.02 + 3);
  const wall = sstep(48, 135, d);
  let h = floorH + (mesaH - floorH) * wall;
  // Flat, calm floor around the runway at the start of the course.
  const flat = sstep(210, 60, z) * sstep(105, 45, d);
  h = h + (2.0 - h) * flat;
  // Gentle undulation on the plateau so it is not a tabletop.
  h += wall * 2.5 * vnoise(x * 0.11, z * 0.11);
  return h;
}

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1f5fa8');
  grad.addColorStop(0.45, '#6fa8d8');
  grad.addColorStop(0.72, '#cfe6f2');
  grad.addColorStop(0.82, '#f6dfae');
  grad.addColorStop(1.0, '#e8d9b0');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function runwayTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#2e3138';
  g.fillRect(0, 0, 64, 256);
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, 64, 6);
  g.fillRect(0, 250, 64, 6);
  g.fillRect(2, 0, 3, 256);
  g.fillRect(59, 0, 3, 256);
  for (let y = 16; y < 250; y += 32) g.fillRect(30, y, 4, 18);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTerrain(scene) {
  scene.fog = new THREE.Fog(0xcfe0ea, 220, 950);

  // Sky dome (gradient, BackSide so we see it from inside).
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1600, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }),
  );
  sky.position.set(0, 0, -800);
  scene.add(sky);

  // Sun: directional light + a visible disc low over the canyon.
  const sun = new THREE.DirectionalLight(0xfff2d0, 2.4);
  sun.position.set(-300, 420, 500);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xbfd9ee, 0x8a6a4a, 1.1));
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(46, 32),
    new THREE.MeshBasicMaterial({ color: 0xfff6c8, fog: false }),
  );
  sunDisc.position.set(-620, 300, -1500);
  sunDisc.lookAt(0, 40, -800);
  scene.add(sunDisc);

  // --- Heightfield terrain with vertex colours by height / zone. ---
  const W = 1100, D = 2500, SX = 96, SZ = 150;
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cFloor = new THREE.Color(0xc9a06a);   // sandy canyon floor
  const cWall = new THREE.Color(0x9a5f3c);    // red-brown rock wall
  const cWall2 = new THREE.Color(0x7d4a30);
  const cMesa = new THREE.Color(0x8f7a4e);    // dry scrub plateau
  const cMesa2 = new THREE.Color(0x6f7d46);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 800; // centre the plane on the course
    pos.setZ(i, z);
    const h = heightAt(x, z);
    pos.setY(i, h);
    const cx = canyonCenterX(z);
    const d = Math.abs(x - cx);
    const wall = sstep(48, 135, d);
    if (wall < 0.35) tmp.copy(cFloor).lerp(cWall, wall / 0.35);
    else if (wall < 0.8) tmp.copy(cWall).lerp(cWall2, (wall - 0.35) / 0.45);
    else tmp.copy(cWall2).lerp(vnoise(x * 0.08, z * 0.08) > 0 ? cMesa : cMesa2, 0.7);
    // Riverbed tint near the waterline.
    if (h < 3.4 && wall < 0.3) tmp.lerp(new THREE.Color(0x7d8a5a), 0.45);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  scene.add(terrain);

  // --- River ribbon following the canyon centreline. ---
  const riverPts = [];
  for (let z = 220; z >= -1950; z -= 40) riverPts.push(z);
  const rGeo = new THREE.BufferGeometry();
  const rPos = [], rIdx = [];
  riverPts.forEach((z, i) => {
    const cx = canyonCenterX(z);
    rPos.push(cx - 9, 1.35, z, cx + 9, 1.35, z);
    if (i > 0) {
      const a = (i - 1) * 2;
      rIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
  rGeo.setIndex(rIdx);
  rGeo.computeVertexNormals();
  const river = new THREE.Mesh(
    rGeo,
    new THREE.MeshLambertMaterial({ color: 0x3f7fa8, transparent: true, opacity: 0.85 }),
  );
  scene.add(river);

  // --- Runway strip (flat floor near the start, heading down the canyon). ---
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 120),
    new THREE.MeshLambertMaterial({ map: runwayTexture() }),
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(canyonCenterX(100), RUNWAY.y, 100);
  scene.add(runway);

  // --- Mesas: flat-topped rock blocks on the plateau, clear of the canyon. ---
  const mesaMat = new THREE.MeshLambertMaterial({ color: 0x8a5136 });
  const mesaMat2 = new THREE.MeshLambertMaterial({ color: 0x74503a });
  const mesaSpots = [
    [260, -250, 70, 55, 60], [-280, -420, 90, 70, 80], [300, -700, 60, 48, 55],
    [-320, -900, 110, 80, 95], [270, -1150, 80, 60, 70], [-260, -1400, 95, 72, 85],
    [310, -1600, 70, 55, 60], [-300, -1750, 85, 65, 75], [240, -1850, 60, 50, 55],
  ];
  for (let i = 0; i < mesaSpots.length; i++) {
    const [x, z, w, h, dpt] = mesaSpots[i];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dpt), i % 2 ? mesaMat : mesaMat2);
    m.position.set(x, heightAt(x, z) + h / 2 - 6, z);
    m.rotation.y = (x * 0.7) % 0.6;
    scene.add(m);
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.82, 6, dpt * 0.82),
      new THREE.MeshLambertMaterial({ color: 0xa4714a }),
    );
    cap.position.set(x, heightAt(x, z) + h - 3, z);
    cap.rotation.y = m.rotation.y;
    scene.add(cap);
  }

  // --- Distant mountains ringing the far horizon. ---
  const mtnMat = new THREE.MeshLambertMaterial({ color: 0x6d7f92 });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 1250 + (i % 3) * 120;
    const h = 260 + ((i * 37) % 160);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(190 + (i % 4) * 40, h, 5), mtnMat);
    cone.position.set(Math.cos(a) * r, h / 2 - 20, -800 + Math.sin(a) * r);
    scene.add(cone);
  }

  // --- Drifting clouds (shared geometry, a few soft blobs each). ---
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
  const clouds = [];
  const blob = new THREE.SphereGeometry(1, 10, 8);
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group();
    const n = 3 + (i % 3);
    for (let j = 0; j < n; j++) {
      const s = new THREE.Mesh(blob, cloudMat);
      s.scale.set(22 + j * 9, 7 + j * 1.5, 15 + j * 4);
      s.position.set(j * 18 - n * 8, j * 1.5, (j % 2) * 8 - 4);
      g.add(s);
    }
    g.position.set(-480 + ((i * 173) % 960), 110 + ((i * 53) % 70), 150 - i * 150);
    scene.add(g);
    clouds.push(g);
  }

  return {
    update(dt) {
      for (const c of clouds) {
        c.position.x += dt * 1.6;
        if (c.position.x > 560) c.position.x = -560;
      }
    },
  };
}
