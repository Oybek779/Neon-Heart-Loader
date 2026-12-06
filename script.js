const PARTICLE_COUNT = 120000;
const HEART_SCALE = 3.75;
const HEART_VERTICAL_OFFSET = -24;
const BASE_SPREAD = 0.9;
const SPRING_FORCE = 0.018;
const DAMPING = 0.9;
const MOUSE_RADIUS = 30;
const MOUSE_FORCE = 0.5;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.1,
  1200
);
camera.position.set(0, 0, 175);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById("app").appendChild(renderer.domElement);

const composer = new THREE.EffectComposer(renderer);
composer.addPass(new THREE.RenderPass(scene, camera));

const bloomPass = new THREE.UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  1.5,
  0.4,
  0.85
);
composer.addPass(bloomPass);

const geometry = new THREE.BufferGeometry();
const positions = new Float32Array(PARTICLE_COUNT * 3);
const velocities = new Float32Array(PARTICLE_COUNT * 3);
const targets = new Float32Array(PARTICLE_COUNT * 3);
const heartTargets = new Float32Array(PARTICLE_COUNT * 3);
const phases = new Float32Array(PARTICLE_COUNT);
const jitters = new Float32Array(PARTICLE_COUNT);

const tempVec = new THREE.Vector3();
const mouseWorld = new THREE.Vector3(9999, 9999, 9999);
const pointerNdc = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const interactionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

let explosionAmount = 0;
let isTextTarget = false;
let lastTime = performance.now();

const color = new THREE.Color("#ff1493");

const material = new THREE.PointsMaterial({
  size: 0.5,
  color,
  transparent: true,
  opacity: 0.96,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});

const points = new THREE.Points(geometry, material);
scene.add(points);

function heartPoint(t) {
  const x = 16 * Math.pow(Math.sin(t), 3);
  const y =
    13 * Math.cos(t) -
    5 * Math.cos(2 * t) -
    2 * Math.cos(3 * t) -
    Math.cos(4 * t);
  return { x, y };
}

function fillHeartTargets(buffer) {
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const idx = i * 3;
    const t = Math.random() * Math.PI * 2;
    const border = heartPoint(t);
    const radial = Math.pow(Math.random(), 0.55);
    const organic = 0.76 + Math.random() * 0.24;

    const x = border.x * HEART_SCALE * radial * organic;
    const y = border.y * HEART_SCALE * radial * organic - HEART_VERTICAL_OFFSET;
    const z = (Math.random() - 0.5) * 20 * (0.2 + (1 - radial));

    buffer[idx] = x;
    buffer[idx + 1] = y;
    buffer[idx + 2] = z;
  }
}

function initParticles() {
  fillHeartTargets(heartTargets);
  targets.set(heartTargets);

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const idx = i * 3;
    positions[idx] = heartTargets[idx] + (Math.random() - 0.5) * BASE_SPREAD * 6;
    positions[idx + 1] =
      heartTargets[idx + 1] + (Math.random() - 0.5) * BASE_SPREAD * 6;
    positions[idx + 2] =
      heartTargets[idx + 2] + (Math.random() - 0.5) * BASE_SPREAD * 8;

    velocities[idx] = (Math.random() - 0.5) * 0.2;
    velocities[idx + 1] = (Math.random() - 0.5) * 0.2;
    velocities[idx + 2] = (Math.random() - 0.5) * 0.2;

    phases[i] = Math.random() * Math.PI * 2;
    jitters[i] = Math.random();
  }

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.computeBoundingSphere();
}

function updateTargetArray(newTargets) {
  targets.set(newTargets);
  triggerExplosion(5.5);
}

function triggerExplosion(intensity) {
  explosionAmount = Math.max(explosionAmount, intensity);
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const idx = i * 3;
    velocities[idx] += (Math.random() - 0.5) * intensity;
    velocities[idx + 1] += (Math.random() - 0.5) * intensity;
    velocities[idx + 2] += (Math.random() - 0.5) * intensity * 1.15;
  }
}

const textCanvas = document.createElement("canvas");
const textCtx = textCanvas.getContext("2d");

function generateTextTargets(text) {
  const width = 1400;
  const height = 460;
  textCanvas.width = width;
  textCanvas.height = height;
  textCtx.clearRect(0, 0, width, height);

  let fontSize = Math.max(280, Math.min(560, 2600 / Math.max(text.length, 1)));
  textCtx.fillStyle = "#ffffff";
  textCtx.textAlign = "center";
  textCtx.textBaseline = "middle";
  textCtx.font = `700 ${fontSize}px "Segoe UI", sans-serif`;
  const maxTextWidth = width * 0.82;
  const measuredWidth = Math.max(1, textCtx.measureText(text).width);
  if (measuredWidth > maxTextWidth) {
    fontSize *= maxTextWidth / measuredWidth;
  }
  textCtx.font = `700 ${fontSize}px "Segoe UI", sans-serif`;
  textCtx.fillText(text, width * 0.5, height * 0.5);

  const pixels = textCtx.getImageData(0, 0, width, height).data;
  const coords = [];
  const sampleStep = 1;

  for (let y = 0; y < height; y += sampleStep) {
    for (let x = 0; x < width; x += sampleStep) {
      const alpha = pixels[(y * width + x) * 4 + 3];
      if (alpha > 40) {
        // Slight oversampling at every solid pixel to keep density
        // uniformly high across the full text width.
        coords.push({ x, y });
        coords.push({ x: x + 0.35, y });
      }
    }
  }

  const textTargets = new Float32Array(PARTICLE_COUNT * 3);
  if (coords.length === 0) {
    textTargets.set(heartTargets);
    return textTargets;
  }

  const lengthScale = Math.min(1, 10 / Math.max(text.length, 1));
  const scale = 0.16 + 0.08 * lengthScale;
  const centerX = width * 0.5;
  const centerY = height * 0.5;

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const idx = i * 3;
    const p = coords[(Math.random() * coords.length) | 0];
    textTargets[idx] = (p.x - centerX) * scale + (Math.random() - 0.5) * 0.9;
    textTargets[idx + 1] =
      (centerY - p.y) * scale + (Math.random() - 0.5) * 0.9;
    textTargets[idx + 2] = (Math.random() - 0.5) * 12;
  }

  return textTargets;
}

function setMorphTargetFromInput(text) {
  if (text.trim().length === 0) {
    isTextTarget = false;
    updateTargetArray(heartTargets);
    return;
  }

  isTextTarget = true;
  const newTargets = generateTextTargets(text.trim().slice(0, 32));
  updateTargetArray(newTargets);
}

function updateMouseWorld(event) {
  pointerNdc.x = (event.clientX / window.innerWidth) * 2 - 1;
  pointerNdc.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  if (!raycaster.ray.intersectPlane(interactionPlane, mouseWorld)) {
    clearMouseInfluence();
  }
}

function clearMouseInfluence() {
  mouseWorld.set(9999, 9999, 9999);
}

function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min(0.033, (now - lastTime) / 1000 || 0.016);
  lastTime = now;

  explosionAmount *= 0.965;
  const t = now * 0.001;

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const idx = i * 3;

    const tx = targets[idx];
    const ty = targets[idx + 1];
    const tz = targets[idx + 2];

    const driftX = Math.sin(t * 1.6 + phases[i]) * 0.22;
    const driftY = Math.cos(t * 1.8 + phases[i] * 0.73) * 0.24;
    const driftZ = Math.sin(t * 1.2 + phases[i] * 1.9) * 0.42;

    const desiredX = tx + driftX + (Math.random() - 0.5) * 0.05 * jitters[i];
    const desiredY = ty + driftY + (Math.random() - 0.5) * 0.05 * jitters[i];
    const desiredZ = tz + driftZ + (Math.random() - 0.5) * 0.09 * jitters[i];

    velocities[idx] += (desiredX - positions[idx]) * SPRING_FORCE;
    velocities[idx + 1] += (desiredY - positions[idx + 1]) * SPRING_FORCE;
    velocities[idx + 2] += (desiredZ - positions[idx + 2]) * SPRING_FORCE;

    tempVec.set(
      positions[idx] - mouseWorld.x,
      positions[idx + 1] - mouseWorld.y,
      positions[idx + 2] - mouseWorld.z
    );
    const distSq = tempVec.lengthSq();
    if (distSq > 16 && distSq < MOUSE_RADIUS * MOUSE_RADIUS) {
      const dist = Math.sqrt(Math.max(1e-4, distSq));
      const force = (1 - dist / MOUSE_RADIUS) * MOUSE_FORCE;
      tempVec.multiplyScalar(1 / dist);
      velocities[idx] += tempVec.x * force;
      velocities[idx + 1] += tempVec.y * force;
      velocities[idx + 2] += tempVec.z * force * 0.6;
    } else if (distSq <= 16) {
      // If a particle somehow gets extremely close to the cursor,
      // snap it just outside a small inner radius so it cannot jitter
      // directly under the mouse.
      const dist = Math.sqrt(Math.max(1e-4, distSq));
      tempVec.multiplyScalar(1 / dist);
      const safeRadius = 4.1;
      positions[idx] = mouseWorld.x + tempVec.x * safeRadius;
      positions[idx + 1] = mouseWorld.y + tempVec.y * safeRadius;
      positions[idx + 2] = mouseWorld.z + tempVec.z * safeRadius;
    }

    velocities[idx] *= DAMPING;
    velocities[idx + 1] *= DAMPING;
    velocities[idx + 2] *= DAMPING;

    positions[idx] += velocities[idx] * dt * 60;
    positions[idx + 1] += velocities[idx + 1] * dt * 60;
    positions[idx + 2] += velocities[idx + 2] * dt * 60;

    if (explosionAmount > 0.03 && !isTextTarget) {
      positions[idx + 2] += Math.sin(t + phases[i]) * explosionAmount * 0.02;
    }
  }

  geometry.attributes.position.needsUpdate = true;
  composer.render();
}

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  composer.setSize(width, height);
  bloomPass.setSize(width, height);
}

initParticles();

window.addEventListener("resize", onResize);
window.addEventListener("mousemove", updateMouseWorld);
window.addEventListener("mouseleave", clearMouseInfluence);
window.addEventListener("touchmove", (event) => {
  if (event.touches.length === 0) {
    return;
  }
  updateMouseWorld(event.touches[0]);
});
window.addEventListener("touchend", clearMouseInfluence);

const input = document.getElementById("text-input");
const ui = document.querySelector(".ui");
if (ui) {
  ui.style.width = "min(760px, 88vw)";
}
input.addEventListener("input", (event) => {
  setMorphTargetFromInput(event.target.value);
});

animate(performance.now());
