// Unified High-Res 3D GLB Engine for MapStudio Pro (Phase 1 Upgrade)
// Uses 1 single shared 512x512 WebGLRenderer (cuts WebGL contexts from 4 down to 2),
// 3-point studio lighting + rim light + soft contact shadow, and full GPU .dispose() cleanup.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const RENDER_SIZE = 512;

export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry && typeof obj.geometry.dispose === 'function') {
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        const texKeys = [
          'map', 'normalMap', 'roughnessMap', 'metalnessMap',
          'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap', 'envMap'
        ];
        for (const k of texKeys) {
          if (m[k] && typeof m[k].dispose === 'function') {
            m[k].dispose();
          }
        }
        if (typeof m.dispose === 'function') m.dispose();
      }
    }
  });
}

function createContactShadowMesh(radius = 1.15) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85
  });
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -1;
  return mesh;
}

function createStudioScene(withContactShadow = true) {
  const scene = new THREE.Scene();
  // 1. Soft sky/ground fill
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.35));
  // 2. Warm key light
  const keyLight = new THREE.DirectionalLight(0xfffaf0, 2.15);
  keyLight.position.set(3.5, 6.5, 4.5);
  scene.add(keyLight);
  // 3. Cool back rim light for crisp 3D edge separation against satellite map
  const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.95);
  rimLight.position.set(-4.0, 3.2, -5.0);
  scene.add(rimLight);

  let shadowMesh = null;
  if (withContactShadow) {
    shadowMesh = createContactShadowMesh(1.1);
    shadowMesh.position.y = -0.85;
    scene.add(shadowMesh);
  }
  return { scene, shadowMesh };
}

function normalizeModelIntoWrapper(model, targetMaxDim, shadowMesh = null) {
  const wrapper = new THREE.Group();
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const normScale = targetMaxDim / maxDim;

  model.scale.setScalar(normScale);
  // Lock vehicle wheels flat onto ground plane y = 0 (zero nose-dive or floating)
  model.position.set(
    -center.x * normScale,
    -box.min.y * normScale,
    -center.z * normScale
  );
  wrapper.add(model);
  wrapper.userData.visualCenterY = Math.max(0.18, (size.y * normScale) * 0.42);

  if (shadowMesh) {
    shadowMesh.position.y = 0.005;
    const footprint = Math.max(0.78, Math.min(1.42, Math.max(size.x, size.z) * normScale * 0.64));
    shadowMesh.scale.set(footprint, footprint, 1);
  }
  return wrapper;
}


function buildAlloyWheelAssembly(radius, width, tireMat, rimMat, hubMat) {
  const pivot = new THREE.Group();
  const spinner = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
  tireGeo.rotateZ(Math.PI / 2);
  spinner.add(new THREE.Mesh(tireGeo, tireMat));

  const rimGeo = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.012, 14);
  rimGeo.rotateZ(Math.PI / 2);
  spinner.add(new THREE.Mesh(rimGeo, rimMat));

  const hubGeo = new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.022, 10);
  hubGeo.rotateZ(Math.PI / 2);
  spinner.add(new THREE.Mesh(hubGeo, hubMat));

  // Twin crossed alloy spokes so wheel rotation is visibly crisp
  const spokeGeo = new THREE.BoxGeometry(width + 0.018, radius * 1.12, radius * 0.14);
  const sp1 = new THREE.Mesh(spokeGeo, rimMat);
  const sp2 = new THREE.Mesh(spokeGeo, rimMat);
  sp2.rotation.x = Math.PI / 2;
  spinner.add(sp1, sp2);

  pivot.add(spinner);
  return { pivot, spinner };
}

function createDefault3DSUV() {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const wheels = [];
  const frontWheelPivots = [];
  const wheelSpinners = [];
  const headlights = [];
  const taillights = [];

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.18, metalness: 0.38 });
  const silverTrimMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.22, metalness: 0.78 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.62, metalness: 0.22 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x09101d, roughness: 0.07, metalness: 0.90 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.88, metalness: 0.06 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.88 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.75 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0xfff7d6), emissiveIntensity: 0.25, roughness: 0.12 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: new THREE.Color(0xff1e1e), emissiveIntensity: 0.24, roughness: 0.18 });
  headlights.push(headMat);
  taillights.push(tailMat);

  // 1. Lower dark cladding, refined front/rear bumpers & metallic skid plates (front = -Z, rear = +Z)
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.14, 2.08), skirtMat);
  skirt.position.set(0, 0.21, 0);
  bodyGroup.add(skirt);

  const frontSkid = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.12), silverTrimMat);
  frontSkid.position.set(0, 0.19, -1.03);
  frontSkid.rotation.x = 0.22;
  bodyGroup.add(frontSkid);

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 0.10), silverTrimMat);
  rearDiffuser.position.set(0, 0.20, 1.03);
  bodyGroup.add(rearDiffuser);

  // 2. Sculpted main SUV body shell + tapered lower beltline
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.32, 2.02), bodyMat);
  lowerBody.position.set(0, 0.43, 0);
  bodyGroup.add(lowerBody);

  // Sculpted hood slope + center power dome
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.10, 0.68), bodyMat);
  hood.position.set(0, 0.615, -0.63);
  hood.rotation.x = 0.11;
  bodyGroup.add(hood);

  const hoodDome = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.56), bodyMat);
  hoodDome.position.set(0, 0.665, -0.60);
  hoodDome.rotation.x = 0.11;
  bodyGroup.add(hoodDome);

  // Refined dark radiator grille + twin chrome slats
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.19, 0.05), skirtMat);
  grille.position.set(0, 0.41, -1.02);
  bodyGroup.add(grille);
  [0.455, 0.395].forEach((gy) => {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.022, 0.06), silverTrimMat);
    slat.position.set(0, gy, -1.025);
    bodyGroup.add(slat);
  });

  // 3. Sleek beveled upper SUV cabin + panoramic sunroof + roof rails + shark-fin antenna
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.33, 1.14), bodyMat);
  cabin.position.set(0, 0.75, 0.15);
  bodyGroup.add(cabin);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.045, 1.04), bodyMat);
  roofCap.position.set(0, 0.925, 0.15);
  bodyGroup.add(roofCap);

  const sunroof = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.028, 0.68), glassMat);
  sunroof.position.set(0, 0.945, 0.13);
  bodyGroup.add(sunroof);

  [-0.37, 0.37].forEach((rx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.042, 1.00), silverTrimMat);
    rail.position.set(rx, 0.96, 0.15);
    bodyGroup.add(rail);
  });

  // 4. Dark-tinted glossy windshield, rear glass, side glass + B/C pillars + sculpted side mirrors
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.83, 0.29, 0.055), glassMat);
  windshield.position.set(0, 0.74, -0.44);
  windshield.rotation.x = -0.38;
  bodyGroup.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.26, 0.05), glassMat);
  rearGlass.position.set(0, 0.75, 0.73);
  rearGlass.rotation.x = 0.25;
  bodyGroup.add(rearGlass);

  [-0.448, 0.448].forEach((sx) => {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22, 0.96), glassMat);
    sideWin.position.set(sx, 0.76, 0.15);
    bodyGroup.add(sideWin);
    [0.02, 0.42].forEach((pz) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.23, 0.06), skirtMat);
      pillar.position.set(sx, 0.76, pz);
      bodyGroup.add(pillar);
    });
  });

  [-1, 1].forEach((sgn) => {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.04), skirtMat);
    stalk.position.set(sgn * 0.51, 0.63, -0.32);
    bodyGroup.add(stalk);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.065, 0.085), bodyMat);
    mirror.position.set(sgn * 0.57, 0.65, -0.33);
    bodyGroup.add(mirror);
  });

  // 5. Four 3D Alloy Wheels (Front Steering Pivots + Inner Spinners) + Crisp Wheel Arches
  const wheelSpecs = [
    [-0.53, 0.22, -0.62, true],
    [0.53, 0.22, -0.62, true],
    [-0.53, 0.22, 0.62, false],
    [0.53, 0.22, 0.62, false]
  ];
  const archGeo = new THREE.BoxGeometry(0.11, 0.22, 0.52);

  wheelSpecs.forEach(([wx, wy, wz, isFront]) => {
    const { pivot, spinner } = buildAlloyWheelAssembly(0.22, 0.16, tireMat, rimMat, hubMat);
    pivot.position.set(wx, wy, wz);
    root.add(pivot);
    wheels.push(spinner);
    wheelSpinners.push(spinner);
    if (isFront) frontWheelPivots.push(pivot);

    const arch = new THREE.Mesh(archGeo, skirtMat);
    arch.position.set(wx * 0.94, 0.32, wz);
    bodyGroup.add(arch);
  });

  // 6. Sharp LED Headlight Lenses + DRL Strip (-Z) & Wide Rear LED Taillight Bar (+Z)
  [-0.36, 0.36].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.085, 0.055), headMat);
    hl.position.set(lx, 0.49, -1.02);
    bodyGroup.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.095, 0.055), tailMat);
    tl.position.set(lx, 0.50, 1.02);
    bodyGroup.add(tl);
  });
  const rearLightBar = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.045, 0.048), tailMat);
  rearLightBar.position.set(0, 0.50, 1.018);
  bodyGroup.add(rearLightBar);

  root.userData.bodyGroup = bodyGroup;
  root.userData.frontWheelPivots = frontWheelPivots;
  root.userData.wheelSpinners = wheelSpinners;
  return { root, wheels, frontWheelPivots, wheelSpinners, bodyGroup, bodyMat, lights: { headlights, taillights } };
}


function createProceduralSedan() {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const wheels = [], frontWheelPivots = [], wheelSpinners = [], headlights = [], taillights = [];
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.16, metalness: 0.48 });
  const silverTrimMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.22, metalness: 0.80 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.58, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x080f1c, roughness: 0.06, metalness: 0.90 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.88, metalness: 0.06 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.88 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.75 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0xfff7d6), emissiveIntensity: 0.25, roughness: 0.12 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: new THREE.Color(0xff1e1e), emissiveIntensity: 0.24, roughness: 0.18 });
  headlights.push(headMat); taillights.push(tailMat);

  // 1. Sleek lower chassis + sculpted hood slope + rear trunk deck
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.27, 2.18), bodyMat);
  chassis.position.set(0, 0.34, 0);
  bodyGroup.add(chassis);

  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.03, 0.10, 2.22), skirtMat);
  skirt.position.set(0, 0.185, 0);
  bodyGroup.add(skirt);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.075, 0.72), bodyMat);
  hood.position.set(0, 0.485, -0.70);
  hood.rotation.x = 0.09;
  bodyGroup.add(hood);

  // Front radiator grille + chrome bar
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.05), skirtMat);
  grille.position.set(0, 0.33, -1.095);
  bodyGroup.add(grille);
  const chromeBar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.022, 0.06), silverTrimMat);
  chromeBar.position.set(0, 0.36, -1.10);
  bodyGroup.add(chromeBar);

  // Subtle rear lip spoiler
  const lipSpoiler = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.035, 0.08), skirtMat);
  lipSpoiler.position.set(0, 0.495, 1.05);
  bodyGroup.add(lipSpoiler);

  // 2. Aerodynamic cabin + dark-tinted glass + B-pillar + mirrors
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.27, 1.00), bodyMat);
  cabin.position.set(0, 0.60, 0.05);
  bodyGroup.add(cabin);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.04, 0.88), bodyMat);
  roofCap.position.set(0, 0.745, 0.05);
  bodyGroup.add(roofCap);

  const frontWind = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.25, 0.055), glassMat);
  frontWind.position.set(0, 0.59, -0.47); frontWind.rotation.x = -0.48;
  bodyGroup.add(frontWind);

  const rearWind = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.25, 0.055), glassMat);
  rearWind.position.set(0, 0.59, 0.56); rearWind.rotation.x = 0.45;
  bodyGroup.add(rearWind);

  [-0.425, 0.425].forEach((sx) => {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.20, 0.84), glassMat);
    sw.position.set(sx, 0.60, 0.05);
    bodyGroup.add(sw);
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.21, 0.055), skirtMat);
    pillar.position.set(sx, 0.60, 0.04);
    bodyGroup.add(pillar);
  });

  [-1, 1].forEach((sgn) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.055, 0.08), bodyMat);
    mirror.position.set(sgn * 0.54, 0.51, -0.34);
    bodyGroup.add(mirror);
  });

  // 3. Four 3D Alloy Wheels (Front Steering Pivots + Inner Spinners) + Crisp Wheel Arches
  const wheelSpecs = [
    [-0.51, 0.19, -0.66, true],
    [0.51, 0.19, -0.66, true],
    [-0.51, 0.19, 0.66, false],
    [0.51, 0.19, 0.66, false]
  ];
  const archGeo = new THREE.BoxGeometry(0.095, 0.18, 0.46);
  wheelSpecs.forEach(([x, y, z, isFront]) => {
    const { pivot, spinner } = buildAlloyWheelAssembly(0.19, 0.14, tireMat, rimMat, hubMat);
    pivot.position.set(x, y, z);
    root.add(pivot);
    wheels.push(spinner);
    wheelSpinners.push(spinner);
    if (isFront) frontWheelPivots.push(pivot);

    const arch = new THREE.Mesh(archGeo, skirtMat);
    arch.position.set(x * 0.94, 0.28, z);
    bodyGroup.add(arch);
  });

  // 4. Sharp LED Headlights (-Z) + Wide Rear Taillight Bar (+Z)
  [-0.35, 0.35].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.075, 0.05), headMat);
    hl.position.set(lx, 0.39, -1.095); bodyGroup.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.078, 0.05), tailMat);
    tl.position.set(lx, 0.40, 1.095); bodyGroup.add(tl);
  });
  const rearBar = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.038, 0.045), tailMat);
  rearBar.position.set(0, 0.40, 1.093);
  bodyGroup.add(rearBar);

  root.userData.bodyGroup = bodyGroup;
  root.userData.frontWheelPivots = frontWheelPivots;
  root.userData.wheelSpinners = wheelSpinners;
  return { root, wheels, frontWheelPivots, wheelSpinners, bodyGroup, bodyMat, rotors: [], tailRotors: [], strobes: [], lights: { headlights, taillights } };
}

function createProceduralAuto() {
  // Iconic Indian Yellow-Green 3D Auto-Rickshaw
  const root = new THREE.Group();
  const wheels = [], headlights = [], taillights = [];
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.32, metalness: 0.25 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.18 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12, metalness: 0.75 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.88 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0xfff5cc), emissiveIntensity: 0.25 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: new THREE.Color(0xff1e1e), emissiveIntensity: 0.2 });
  headlights.push(headMat); taillights.push(tailMat);

  const lower = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.44, 1.55), greenMat);
  lower.position.set(0, 0.38, 0.05);
  root.add(lower);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 0.42), greenMat);
  nose.position.set(0, 0.37, -0.78);
  root.add(nose);

  const band = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.12, 1.57), yellowMat);
  band.position.set(0, 0.56, 0.05);
  root.add(band);

  // Yellow canopy roof + pillars
  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.16, 1.48), yellowMat);
  roof.position.set(0, 1.04, 0.02);
  root.add(roof);

  const wind = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.42, 0.06), glassMat);
  wind.position.set(0, 0.80, -0.68); wind.rotation.x = -0.18;
  root.add(wind);

  [[-0.41, 0.80, 0.70], [0.41, 0.80, 0.70], [-0.41, 0.80, -0.58], [0.41, 0.80, -0.58]].forEach(([px, py, pz]) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 0.06), darkMat);
    p.position.set(px, py, pz); root.add(p);
  });

  // 3 Wheels: 1 front center, 2 rear
  const tireGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.13, 14); tireGeo.rotateZ(Math.PI / 2);
  [[0, 0.17, -0.74], [-0.46, 0.17, 0.54], [0.46, 0.17, 0.54]].forEach(([x, y, z]) => {
    const wg = new THREE.Group(); wg.position.set(x, y, z);
    wg.add(new THREE.Mesh(tireGeo, tireMat));
    root.add(wg); wheels.push(wg);
  });

  // Center front round headlight + twin rear taillights
  const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12), headMat);
  hl.rotation.x = Math.PI / 2; hl.position.set(0, 0.46, -0.99);
  root.add(hl);
  [-0.32, 0.32].forEach((lx) => {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.05), tailMat);
    tl.position.set(lx, 0.42, 0.83); root.add(tl);
  });

  return { root, wheels, rotors: [], tailRotors: [], strobes: [], lights: { headlights, taillights } };
}

function createProceduralBike() {
  // Sleek 3D Motorcycle + Helmeted Rider (flat on y=0 ground plane, front = -Z)
  const root = new THREE.Group();
  const wheels = [], headlights = [], taillights = [];
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.22, metalness: 0.45 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.50, metalness: 0.55 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.20, metalness: 0.88 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.88 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.18 });
  const jeansMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.72, metalness: 0.10 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.18, metalness: 0.42 });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x090f1d, roughness: 0.08, metalness: 0.90 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0xfff7cc), emissiveIntensity: 0.45 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: new THREE.Color(0xff1e1e), emissiveIntensity: 0.35 });
  headlights.push(headMat); taillights.push(tailMat);

  // Front & Rear 3D Wheels
  const tireGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.11, 18); tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.125, 12); rimGeo.rotateZ(Math.PI / 2);
  [[0, 0.24, -0.58], [0, 0.24, 0.56]].forEach(([x, y, z]) => {
    const wg = new THREE.Group(); wg.position.set(x, y, z);
    wg.add(new THREE.Mesh(tireGeo, tireMat));
    wg.add(new THREE.Mesh(rimGeo, chromeMat));
    root.add(wg); wheels.push(wg);
  });

  // Lower engine block & frame
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.62), frameMat);
  engine.position.set(0, 0.34, 0.0);
  root.add(engine);

  // Sculpted sporty fuel tank + rear tail fairing
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.52), tankMat);
  tank.position.set(0, 0.54, -0.14);
  tank.rotation.x = 0.12;
  root.add(tank);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.10, 0.56), frameMat);
  seat.position.set(0, 0.52, 0.30);
  root.add(seat);

  const tailCowling = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.34), tankMat);
  tailCowling.position.set(0, 0.54, 0.60);
  tailCowling.rotation.x = -0.18;
  root.add(tailCowling);

  // Twin Front Forks + Handlebars + Chrome Exhaust
  [-0.09, 0.09].forEach((fx) => {
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.52, 8), chromeMat);
    fork.position.set(fx, 0.44, -0.48);
    fork.rotation.x = -0.34;
    root.add(fork);
  });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.56, 8), chromeMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0.68, -0.38);
  root.add(bar);

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.045, 0.56, 10), chromeMat);
  exhaust.rotation.x = Math.PI / 2 - 0.12;
  exhaust.position.set(0.17, 0.28, 0.38);
  root.add(exhaust);

  // Front LED Headlamp + Rear Taillamp
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.08), headMat);
  hl.position.set(0, 0.58, -0.58);
  root.add(hl);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.05), tailMat);
  tl.position.set(0, 0.56, 0.77);
  root.add(tl);

  // Helmeted Rider (seated upright with natural slight forward lean)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.22), jacketMat);
  torso.position.set(0, 0.78, 0.16);
  torso.rotation.x = 0.28;
  root.add(torso);

  [-0.17, 0.17].forEach((lx) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.28, 0.14), jeansMat);
    leg.position.set(lx, 0.44, 0.14);
    leg.rotation.x = -0.32;
    root.add(leg);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.34), jacketMat);
    arm.position.set(lx * 1.12, 0.74, -0.14);
    arm.rotation.x = 0.16;
    root.add(arm);
  });

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), helmetMat);
  helmet.position.set(0, 1.07, 0.06);
  root.add(helmet);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 0.08), visorMat);
  visor.position.set(0, 1.07, -0.06);
  root.add(visor);

  return { root, wheels, bodyMat: tankMat, rotors: [], tailRotors: [], strobes: [], lights: { headlights, taillights } };
}

function createProceduralTrain(variant = 'vande_bharat', isEngine = true) {
  const root = new THREE.Group();
  const headlights = [], taillights = [];
  const isMetro = variant === 'metro';
  const isVande = variant === 'vande_bharat';
  const isExpress = !isMetro && !isVande;

  // Sleek, elongated, low-profile aerodynamic proportions (~2.6x length-to-width)
  const bodyW = 0.72;
  const bodyH = 0.42;
  const bodyLen = isEngine ? 1.86 : 1.98;

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.56, metalness: 0.30 });
  const couplerMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.74, metalness: 0.20 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.30, metalness: 0.85 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.65 });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xfffbeb),
    emissiveIntensity: 0.45,
    roughness: 0.08
  });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0x080e1a,
    emissive: new THREE.Color(isMetro ? 0x38bdf8 : 0xfde68a),
    emissiveIntensity: 0.22,
    roughness: 0.06,
    metalness: 0.90
  });
  headlights.push(headMat, winMat);

  // Under-body bogie frames + twin axle housings
  const bogie = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.82, 0.11, bodyLen + 0.02), darkMat);
  bogie.position.set(0, 0.08, 0);
  root.add(bogie);
  [-bodyLen * 0.34, bodyLen * 0.34].forEach((bz) => {
    const axle = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.92, 0.09, 0.32), couplerMat);
    axle.position.set(0, 0.085, bz);
    root.add(axle);
  });

  // Tight dark corrugated vestibule couplers / gangways at coach ends
  const coupRear = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.70, bodyH * 0.84, 0.20), couplerMat);
  coupRear.position.set(0, 0.31, bodyLen / 2 + 0.09);
  root.add(coupRear);
  if (!isEngine) {
    const coupFront = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.70, bodyH * 0.84, 0.20), couplerMat);
    coupFront.position.set(0, 0.31, -bodyLen / 2 - 0.09);
    root.add(coupFront);
  }

  if (isExpress) {
    // ===== IRCTC LHB EXPRESS: WAP-7 White-Red Loco + Crimson-Red & Silver LHB Coaches =====
    const bodyColor = isEngine ? 0xf8fafc : 0xb91c1c;
    const roofColor = isEngine ? 0xdbeafe : 0xcbd5e1;
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.20, metalness: 0.48 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.24, metalness: 0.40 });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.26, metalness: 0.68 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28, metalness: 0.35 });
    const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.30, metalness: 0.58 });

    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyLen), bodyMat);
    mainBody.position.set(0, 0.32, 0);
    root.add(mainBody);

    if (isEngine) {
      // Iconic WAP-7 Crimson Waist Band + Gold Pinstripe
      const waist = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.018, 0.13, bodyLen - 0.02), redMat);
      waist.position.set(0, 0.22, 0);
      root.add(waist);
      const pin = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.022, 0.026, bodyLen - 0.02), goldMat);
      pin.position.set(0, 0.295, 0);
      root.add(pin);
      // Side louver grilles
      [-bodyW / 2 - 0.008, bodyW / 2 + 0.008].forEach((sx) => {
        for (let gz = -0.42; gz <= 0.44; gz += 0.28) {
          const grille = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.11, 0.18), steelMat);
          grille.position.set(sx, 0.40, gz);
          root.add(grille);
        }
      });
      // Sculpted sloped WAP-7 front cab (-Z)
      const cabNose = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.96, bodyH * 0.88, 0.34), bodyMat);
      cabNose.position.set(0, 0.29, -bodyLen / 2 - 0.14);
      cabNose.rotation.x = 0.14;
      root.add(cabNose);
      const cabRed = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.97, 0.13, 0.34), redMat);
      cabRed.position.set(0, 0.20, -bodyLen / 2 - 0.14);
      root.add(cabRed);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.94, 0.07, 0.12), darkMat);
      bumper.position.set(0, 0.12, -bodyLen / 2 - 0.30);
      root.add(bumper);
      // Twin front cab windshields
      [-0.17, 0.17].forEach((wx) => {
        const cw = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.05), winMat);
        cw.position.set(wx, 0.41, -bodyLen / 2 - 0.28);
        cw.rotation.x = -0.24;
        root.add(cw);
      });
      // Twin LED headlights + upper marker lamp
      [-0.21, 0.21].forEach((lx) => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.065, 0.05), headMat);
        hl.position.set(lx, 0.22, -bodyLen / 2 - 0.31);
        root.add(hl);
      });
      const topLamp = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.05, 0.05), headMat);
      topLamp.position.set(0, 0.49, -bodyLen / 2 - 0.24);
      root.add(topLamp);
    } else {
      // LHB Coach: Metallic Silver lower skirt & window accent band
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.016, 0.10, bodyLen - 0.02), silverMat);
      skirt.position.set(0, 0.16, 0);
      root.add(skirt);
      const topTrim = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.016, 0.036, bodyLen - 0.02), silverMat);
      topTrim.position.set(0, 0.485, 0);
      root.add(topTrim);
      // Continuous dark-tinted side window strip + recessed doors at both ends
      [-bodyW / 2 - 0.008, bodyW / 2 + 0.008].forEach((sx) => {
        const wBand = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.13, bodyLen - 0.34), winMat);
        wBand.position.set(sx, 0.37, 0);
        root.add(wBand);
        for (let pz = -0.64; pz <= 0.65; pz += 0.32) {
          const pil = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.135, 0.026), redMat);
          pil.position.set(sx, 0.37, pz);
          root.add(pil);
        }
        [-bodyLen / 2 + 0.10, bodyLen / 2 - 0.10].forEach((dz) => {
          const door = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.32, 0.13), doorMat);
          door.position.set(sx, 0.31, dz);
          root.add(door);
        });
      });
    }

    // Corrugated LHB metallic roof + AC pods
    const roof = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.86, 0.085, bodyLen - 0.04), roofMat);
    roof.position.set(0, 0.565, 0);
    root.add(roof);
    [-0.20, 0, 0.20].forEach((rx) => {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, bodyLen - 0.08), steelMat);
      rib.position.set(rx, 0.612, 0);
      root.add(rib);
    });
    if (isEngine) {
      // Scissor Pantograph on WAP-7
      const pBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.26), steelMat);
      pBase.position.set(0, 0.625, 0.10);
      root.add(pBase);
      const pArm1 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.28), steelMat);
      pArm1.position.set(0, 0.695, 0.06); pArm1.rotation.x = 0.48;
      root.add(pArm1);
      const pArm2 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.28), steelMat);
      pArm2.position.set(0, 0.695, 0.16); pArm2.rotation.x = -0.48;
      root.add(pArm2);
      const pBar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.024, 0.045), steelMat);
      pBar.position.set(0, 0.77, 0.11);
      root.add(pBar);
    } else {
      [-0.54, 0.54].forEach((az) => {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.055, 0.44), steelMat);
        pod.position.set(0, 0.635, az);
        root.add(pod);
      });
    }
  } else if (isMetro) {
    // ===== URBAN METRO: Metallic Silver-White + Glowing Cyan Side Accent + Panoramic Windshield =====
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.18, metalness: 0.55 });
    const cyanMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: new THREE.Color(0x06b6d4), emissiveIntensity: 0.35, roughness: 0.22, metalness: 0.35 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.26, metalness: 0.62 });

    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyLen), bodyMat);
    mainBody.position.set(0, 0.32, 0);
    root.add(mainBody);

    // Glowing cyan accent stripe + dark slate lower band
    const sCyan = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.018, 0.058, bodyLen - 0.02), cyanMat);
    sCyan.position.set(0, 0.22, 0);
    root.add(sCyan);
    const sSkirt = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.014, 0.055, bodyLen - 0.02), darkMat);
    sSkirt.position.set(0, 0.145, 0);
    root.add(sSkirt);

    // Continuous flush dark window band + metro double doors
    [-bodyW / 2 - 0.008, bodyW / 2 + 0.008].forEach((sx) => {
      const wBand = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.145, bodyLen - 0.14), winMat);
      wBand.position.set(sx, 0.39, 0);
      root.add(wBand);
      [-0.45, 0.45].forEach((dz) => {
        const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.30, 0.22), doorMat);
        doorFrame.position.set(sx, 0.31, dz);
        root.add(doorFrame);
        const doorWin = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.16), winMat);
        doorWin.position.set(sx, 0.39, dz);
        root.add(doorWin);
      });
    });

    const roof = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.88, 0.08, bodyLen - 0.04), roofMat);
    roof.position.set(0, 0.56, 0);
    root.add(roof);
    [-0.50, 0.50].forEach((az) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.42), steelMat);
      pod.position.set(0, 0.625, az);
      root.add(pod);
    });

    if (isEngine) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.94, bodyH * 0.86, 0.34), bodyMat);
      cab.position.set(0, 0.29, -bodyLen / 2 - 0.14);
      cab.rotation.x = 0.20;
      root.add(cab);
      const pano = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.90, 0.21, 0.14), winMat);
      pano.position.set(0, 0.40, -bodyLen / 2 - 0.22);
      pano.rotation.x = -0.34;
      root.add(pano);
      const frontCyan = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.95, 0.055, 0.12), cyanMat);
      frontCyan.position.set(0, 0.21, -bodyLen / 2 - 0.27);
      root.add(frontCyan);
      [-0.20, 0.20].forEach((lx) => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.05), headMat);
        hl.position.set(lx, 0.25, -bodyLen / 2 - 0.31);
        root.add(hl);
      });
    }
  } else {
    // ===== VANDE BHARAT EXPRESS (Default Featured Train): Sleek Pearl-White Aerodynamic Bullet =====
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.16, metalness: 0.50 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.22, metalness: 0.40 });
    const saffronMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.24, metalness: 0.30 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.58 });

    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyLen), bodyMat);
    mainBody.position.set(0, 0.32, 0);
    root.add(mainBody);

    // Crisp Royal-Blue & Saffron racing stripes
    const sBlue = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.018, 0.078, bodyLen - 0.02), blueMat);
    sBlue.position.set(0, 0.23, 0);
    root.add(sBlue);
    const sSaf = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.022, 0.036, bodyLen - 0.02), saffronMat);
    sSaf.position.set(0, 0.165, 0);
    root.add(sSaf);

    // Continuous flush dark window band + subtle recessed passenger doors
    [-bodyW / 2 - 0.008, bodyW / 2 + 0.008].forEach((sx) => {
      const wBand = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.135, bodyLen - 0.32), winMat);
      wBand.position.set(sx, 0.39, 0);
      root.add(wBand);
      for (let pz = -0.62; pz <= 0.64; pz += 0.31) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.023, 0.138, 0.022), darkMat);
        pil.position.set(sx, 0.39, pz);
        root.add(pil);
      }
      [-bodyLen / 2 + 0.11, bodyLen / 2 - 0.11].forEach((dz) => {
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.32, 0.13), doorMat);
        door.position.set(sx, 0.31, dz);
        root.add(door);
      });
    });

    // Sculpted beveled metallic roof + detailed twin HVAC pods
    const roof = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.84, 0.085, bodyLen - 0.04), roofMat);
    roof.position.set(0, 0.565, 0);
    root.add(roof);
    [-0.54, 0.54].forEach((az) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.055, 0.44), steelMat);
      pod.position.set(0, 0.632, az);
      root.add(pod);
    });

    if (isEngine) {
      // Tapered aerodynamic bullet nose cone (-Z)
      const noseFairing = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.90, bodyH * 0.76, 0.40), bodyMat);
      noseFairing.position.set(0, 0.275, -bodyLen / 2 - 0.17);
      noseFairing.rotation.x = 0.25;
      root.add(noseFairing);

      const noseCone = new THREE.Mesh(new THREE.ConeGeometry(bodyW * 0.45, 0.60, 18), bodyMat);
      noseCone.rotation.x = -Math.PI / 2;
      noseCone.scale.set(1.0, 1.0, 0.60);
      noseCone.position.set(0, 0.215, -bodyLen / 2 - 0.52);
      root.add(noseCone);

      const noseSkirt = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.82, 0.075, 0.44), darkMat);
      noseSkirt.position.set(0, 0.115, -bodyLen / 2 - 0.26);
      root.add(noseSkirt);

      const nBlue = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.92, 0.070, 0.38), blueMat);
      nBlue.position.set(0, 0.205, -bodyLen / 2 - 0.17);
      root.add(nBlue);
      const nSaf = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.925, 0.032, 0.36), saffronMat);
      nSaf.position.set(0, 0.155, -bodyLen / 2 - 0.17);
      root.add(nSaf);

      // Sculpted wrap-around dark-tinted cockpit windshield
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.86, 0.19, 0.15), winMat);
      cabGlass.position.set(0, 0.425, -bodyLen / 2 - 0.11);
      cabGlass.rotation.x = -0.54;
      root.add(cabGlass);

      // Metallic scissor pantograph on engine roof
      const pBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.028, 0.26), steelMat);
      pBase.position.set(0, 0.63, 0.04);
      root.add(pBase);
      const pArm1 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.28), steelMat);
      pArm1.position.set(0, 0.70, 0.0); pArm1.rotation.x = 0.48;
      root.add(pArm1);
      const pArm2 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.28), steelMat);
      pArm2.position.set(0, 0.70, 0.10); pArm2.rotation.x = -0.48;
      root.add(pArm2);
      const pBar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.024, 0.045), steelMat);
      pBar.position.set(0, 0.775, 0.05);
      root.add(pBar);

      // Twin glowing LED nose headlights
      [-0.19, 0.19].forEach((lx) => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, 0.06), headMat);
        hl.position.set(lx, 0.225, -bodyLen / 2 - 0.42);
        root.add(hl);
      });
    }
  }

  return { root, wheels: [], rotors: [], tailRotors: [], strobes: [], isTrain: true, lights: { headlights, taillights } };
}
function createProceduralAirliner() {
  const root = new THREE.Group();
  const strobes = [], headlights = [], taillights = [];
  const fuseMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.22, metalness: 0.38 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.55 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.3, metalness: 0.35 });
  const engMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.85 });
  const redStrobe = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: new THREE.Color(0xff2222), emissiveIntensity: 3.0 });
  const greenStrobe = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: new THREE.Color(0x22ff55), emissiveIntensity: 3.0 });
  strobes.push(redStrobe, greenStrobe);

  // Cylindrical fuselage oriented along Z (front = -Z)
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 1.85, 16), fuseMat);
  fuse.rotation.x = Math.PI / 2; fuse.position.set(0, 0.38, 0);
  root.add(fuse);

  // Tapered nose cone (-Z) & tail cone (+Z)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.42, 16), fuseMat);
  nose.rotation.x = -Math.PI / 2; nose.position.set(0, 0.38, -1.13);
  root.add(nose);

  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.46, 16), fuseMat);
  tailCone.rotation.x = Math.PI / 2; tailCone.position.set(0, 0.40, 1.15);
  root.add(tailCone);

  // Cockpit windshield
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.10, 0.22), glassMat);
  cockpit.position.set(0, 0.46, -0.92);
  root.add(cockpit);

  // Swept Main Wings (left & right)
  [-1, 1].forEach((side) => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.045, 0.38), wingMat);
    wing.position.set(side * 0.58, 0.34, 0.06);
    wing.rotation.y = side * -0.34;
    root.add(wing);

    // Under-wing Turbofan Engine
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.36, 12), engMat);
    eng.rotation.x = Math.PI / 2;
    eng.position.set(side * 0.46, 0.26, -0.05);
    root.add(eng);

    // Wingtip Nav Light (Left = Red, Right = Green)
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), side < 0 ? redStrobe : greenStrobe);
    nav.position.set(side * 1.10, 0.36, 0.25);
    root.add(nav);
  });

  // Horizontal stabilizers + Vertical Tail Fin
  const hStab = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.035, 0.22), wingMat);
  hStab.position.set(0, 0.40, 0.96);
  root.add(hStab);

  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.44, 0.34), tailMat);
  vFin.position.set(0, 0.62, 0.96);
  vFin.rotation.x = -0.28;
  root.add(vFin);

  return { root, wheels: [], rotors: [], tailRotors: [], strobes, lights: { headlights, taillights }, isAircraft: true };
}

function createProceduralHelicopter() {
  const root = new THREE.Group();
  const rotors = [], tailRotors = [], strobes = [], headlights = [], taillights = [];
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.25, metalness: 0.45 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.3 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.85 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.6 });
  const strobeMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: new THREE.Color(0xff2222), emissiveIntensity: 3.0 });
  strobes.push(strobeMat);

  // Rounded cabin pod
  const pod = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.46, 1.05), cabinMat);
  pod.position.set(0, 0.44, -0.18);
  root.add(pod);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.11, 1.06), accentMat);
  stripe.position.set(0, 0.40, -0.18);
  root.add(stripe);

  const noseGlass = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.34), glassMat);
  noseGlass.position.set(0, 0.47, -0.66); noseGlass.rotation.x = 0.25;
  root.add(noseGlass);

  // Landing skids
  [-0.32, 0.32].forEach((sx) => {
    const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.15, 8), darkMat);
    skid.rotation.x = Math.PI / 2; skid.position.set(sx, 0.12, -0.16);
    root.add(skid);
  });

  // Tail boom + fin + tail beacon
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.10, 1.15, 10), cabinMat);
  boom.rotation.x = Math.PI / 2; boom.position.set(0, 0.48, 0.85);
  root.add(boom);

  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.22), accentMat);
  fin.position.set(0, 0.56, 1.38);
  root.add(fin);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), strobeMat);
  beacon.position.set(0, 0.74, 1.38);
  root.add(beacon);

  // Spinning Top Main Rotor Hub (4 blades)
  const rotorHub = new THREE.Group();
  rotorHub.position.set(0, 0.76, -0.16);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 8), darkMat);
  mast.position.set(0, -0.06, 0);
  rotorHub.add(mast);
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.02, 0.08), darkMat);
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 2.15), darkMat);
  rotorHub.add(b1, b2);
  root.add(rotorHub);
  rotors.push(rotorHub);

  // Spinning Tail Rotor
  const tailHub = new THREE.Group();
  tailHub.position.set(0.06, 0.56, 1.40);
  const tb = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.38, 0.05), darkMat);
  tailHub.add(tb);
  root.add(tailHub);
  tailRotors.push(tailHub);

  return { root, wheels: [], rotors, tailRotors, strobes, lights: { headlights, taillights }, isAircraft: true };
}

export function createGlbEngine({ onToast = () => {} } = {}) {
  // Single shared high-res WebGLRenderer for Vehicle, Happy Kids, Flags & Props
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(1);
  renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const sharedLoader = new GLTFLoader();
  const sharedCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

  // Auto-detect emissive headlights & taillights in any uploaded .glb
  function detectLightMaterials(root) {
    const headlights = [];
    const taillights = [];
    if (!root) return { headlights, taillights };
    const seen = new Set();
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const meshName = String(obj.name || '').toLowerCase();
      for (const m of mats) {
        if (!m || seen.has(m) || !m.emissive) continue;
        const matName = String(m.name || '').toLowerCase();
        const tag = `${meshName} ${matName}`;
        const c = m.emissive;
        const hasEmissiveColor = (c.r + c.g + c.b) > 0.05;
        const isHeadByName = /head|front|beam|foglight|drl/.test(tag);
        const isTailByName = /tail|brake|rear|stop_light|stoplight/.test(tag);
        const isRed = c.r > 0.45 && c.r > c.g * 1.55 && c.r > c.b * 1.55;
        if (isTailByName || (hasEmissiveColor && isRed)) {
          if (!hasEmissiveColor) m.emissive.setHex(0xff1e1e);
          taillights.push(m);
          seen.add(m);
        } else if (isHeadByName || hasEmissiveColor) {
          if (!hasEmissiveColor) m.emissive.setHex(0xfff4cc);
          headlights.push(m);
          seen.add(m);
        }
      }
    });
    return { headlights, taillights };
  }

  function applyAutoLights(lights, isNight, braking) {
    if (!lights) return;
    const headIntensity = isNight ? 3.2 : 0.2;
    const tailIntensity = braking ? 3.4 : (isNight ? 2.6 : 0.2);
    for (const m of lights.headlights) m.emissiveIntensity = headIntensity;
    for (const m of lights.taillights) m.emissiveIntensity = tailIntensity;
  }

  // Main Vehicle Scene + Per-Stage .GLB Registry
  const mainStudio = createStudioScene(true);
  let mainRoot = null;
  let mainMixer = null;
  let mainLights = null;
  let mainClockPrev = 0;
  const stageGlbs = new Map(); // stageKey -> { studio, root, mixer, lights, clockPrev, name }

  // Built-in Default Procedural 3D SUV Scene (used automatically in Road mode when no custom .GLB is uploaded!)
  const defaultSuvStudio = createStudioScene(true);
  const defaultSuvObj = createDefault3DSUV();
  const defaultSuvWrapper = normalizeModelIntoWrapper(defaultSuvObj.root, 2.08, defaultSuvStudio.shadowMesh);
  defaultSuvStudio.scene.add(defaultSuvWrapper);
  let defaultSuvPrevSec = 0;

  // Happy Kids Scene
  const kidsStudio = createStudioScene(true);
  let kidsRoot = null;
  let kidsMixer = null;
  let kidsClockPrev = 0;

  function loadMainGlb(file, onLoaded) {
    const url = URL.createObjectURL(file);
    sharedLoader.load(
      url,
      (gltf) => {
        if (mainRoot) {
          mainStudio.scene.remove(mainRoot);
          disposeObject3D(mainRoot);
          mainRoot = null;
        }
        const model = gltf.scene;
        const wrapper = normalizeModelIntoWrapper(model, 2.05, mainStudio.shadowMesh);
        mainStudio.scene.add(wrapper);
        mainRoot = wrapper;
        mainLights = detectLightMaterials(model);

        mainMixer = null;
        if (gltf.animations && gltf.animations.length > 0) {
          mainMixer = new THREE.AnimationMixer(model);
          gltf.animations.forEach((clip) => {
            try { mainMixer.clipAction(clip).play(); } catch {}
          });
        }
        mainClockPrev = 0;
        URL.revokeObjectURL(url);
        if (onLoaded) onLoaded({ hasAnim: Boolean(mainMixer) });
      },
      undefined,
      () => {
        onToast('GLB लोड नहीं हो सका — valid .glb/.gltf फ़ाइल चुनें।');
        URL.revokeObjectURL(url);
      }
    );
  }

  function loadKidsGlb(file, onLoaded) {
    const url = URL.createObjectURL(file);
    sharedLoader.load(
      url,
      (gltf) => {
        if (kidsRoot) {
          kidsStudio.scene.remove(kidsRoot);
          disposeObject3D(kidsRoot);
          kidsRoot = null;
        }
        const model = gltf.scene;
        const wrapper = normalizeModelIntoWrapper(model, 2.15, kidsStudio.shadowMesh);
        kidsStudio.scene.add(wrapper);
        kidsRoot = wrapper;

        kidsMixer = null;
        if (gltf.animations && gltf.animations.length > 0) {
          kidsMixer = new THREE.AnimationMixer(model);
          gltf.animations.forEach((clip) => {
            try { kidsMixer.clipAction(clip).play(); } catch {}
          });
        }
        kidsClockPrev = 0;
        URL.revokeObjectURL(url);
        if (onLoaded) onLoaded({ hasAnim: Boolean(kidsMixer) });
      },
      undefined,
      () => {
        onToast('Happy Kids GLB लोड नहीं हो सका।');
        URL.revokeObjectURL(url);
      }
    );
  }

  function loadPropAsset(file, onReady, { withShadow = true } = {}) {
    const lower = file.name.toLowerCase();
    const url = URL.createObjectURL(file);
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      sharedLoader.load(
        url,
        (gltf) => {
          const studio = createStudioScene(withShadow);
          const model = gltf.scene;
          const wrapper = normalizeModelIntoWrapper(model, 2.1, studio.shadowMesh);
          studio.scene.add(wrapper);

          let mixer = null;
          if (gltf.animations && gltf.animations.length > 0) {
            mixer = new THREE.AnimationMixer(model);
            gltf.animations.forEach((clip) => {
              try { mixer.clipAction(clip).play(); } catch {}
            });
          }

          onReady({
            type: 'glb',
            name: file.name,
            scene: studio.scene,
            shadowMesh: studio.shadowMesh,
            root: wrapper,
            mixer,
            img: null,
            clockPrev: 0
          });
          URL.revokeObjectURL(url);
        },
        undefined,
        () => {
          onToast('3D .GLB लोड नहीं हो सका।');
          URL.revokeObjectURL(url);
        }
      );
    } else {
      const im = new Image();
      im.onload = () => {
        onReady({
          type: 'image',
          name: file.name,
          scene: null,
          shadowMesh: null,
          root: null,
          mixer: null,
          img: im,
          imgUrl: url,
          clockPrev: 0
        });
      };
      im.onerror = () => {
        onToast('इमेज लोड नहीं हो सकी।');
        URL.revokeObjectURL(url);
      };
      im.src = url;
    }
  }

  function disposeProp(prop) {
    if (!prop) return;
    if (prop.root) disposeObject3D(prop.root);
    if (prop.shadowMesh) disposeObject3D(prop.shadowMesh);
    if (prop.imgUrl) {
      try { URL.revokeObjectURL(prop.imgUrl); } catch {}
    }
  }

  function loadStageGlb(stageKey, file, onLoaded) {
    if (!stageKey || !file) return;
    const url = URL.createObjectURL(file);
    sharedLoader.load(
      url,
      (gltf) => {
        clearStageGlb(stageKey);
        const studio = createStudioScene(true);
        const model = gltf.scene;
        const wrapper = normalizeModelIntoWrapper(model, 2.05, studio.shadowMesh);
        studio.scene.add(wrapper);
        const lights = detectLightMaterials(model);
        let mixer = null;
        if (gltf.animations && gltf.animations.length > 0) {
          mixer = new THREE.AnimationMixer(model);
          gltf.animations.forEach((clip) => {
            try { mixer.clipAction(clip).play(); } catch {}
          });
        }
        stageGlbs.set(stageKey, { studio, root: wrapper, mixer, lights, clockPrev: 0, name: file.name || 'model.glb' });
        URL.revokeObjectURL(url);
        if (onLoaded) onLoaded({ hasAnim: Boolean(mixer), name: file.name || 'model.glb' });
      },
      undefined,
      () => {
        onToast('Stage GLB लोड नहीं हो सका — valid .glb/.gltf फ़ाइल चुनें।');
        URL.revokeObjectURL(url);
      }
    );
  }

  function clearStageGlb(stageKey) {
    const entry = stageGlbs.get(stageKey);
    if (!entry) return;
    try {
      entry.studio.scene.remove(entry.root);
      disposeObject3D(entry.root);
    } catch {}
    stageGlbs.delete(stageKey);
  }

  function hasStageGlb(stageKey) {
    return Boolean(stageKey && stageGlbs.has(stageKey));
  }

  const glbUrlCache = new Map();
  async function loadStageGlbUrl(stageKey, url, name = 'model.glb', onLoaded = null, onError = null) {
    if (!stageKey || !url) {
      if (onError) onError(new Error('Missing stageKey or URL'));
      return false;
    }
    try {
      let bufPromise = glbUrlCache.get(url);
      if (!bufPromise) {
        bufPromise = fetch(url, { mode: 'cors' }).then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        });
        glbUrlCache.set(url, bufPromise);
      }
      const arrayBuffer = await bufPromise;
      return await new Promise((resolve) => {
        sharedLoader.parse(
          arrayBuffer.slice(0),
          '',
          (gltf) => {
            clearStageGlb(stageKey);
            const studio = createStudioScene(true);
            const model = gltf.scene;
            const wrapper = normalizeModelIntoWrapper(model, 2.05, studio.shadowMesh);
            studio.scene.add(wrapper);
            const lights = detectLightMaterials(model);
            let mixer = null;
            if (gltf.animations && gltf.animations.length > 0) {
              mixer = new THREE.AnimationMixer(model);
              gltf.animations.forEach((clip) => {
                try { mixer.clipAction(clip).play(); } catch {}
              });
            }
            const cleanName = name || url.split('/').pop() || 'model.glb';
            stageGlbs.set(stageKey, { studio, root: wrapper, mixer, lights, clockPrev: 0, name: cleanName, url, isRemote: true });
            if (onLoaded) onLoaded({ hasAnim: Boolean(mixer), name: cleanName, url });
            resolve(true);
          },
          (err) => {
            glbUrlCache.delete(url);
            if (onError) onError(err);
            resolve(false);
          }
        );
      });
    } catch (err) {
      glbUrlCache.delete(url);
      if (onError) onError(err);
      return false;
    }
  }

  function getStageGlbName(stageKey) {
    return stageGlbs.get(stageKey)?.name || '';
  }

  function isStageGlbRemote(stageKey) {
    return Boolean(stageKey && stageGlbs.get(stageKey)?.isRemote);
  }

  function positionCameraForTilt(cam, tiltDeg = 48, dist = 3.65, mapFovDeg = 36.87, carOffsetPct = 50, targetY = 0.28) {
    const fovDeg = Math.max(20, Math.min(60, Number(mapFovDeg) || 36.87));
    if (Math.abs(cam.fov - fovDeg) > 0.05) {
      cam.fov = fovDeg;
      cam.updateProjectionMatrix();
    }
    const carOff = Number.isFinite(Number(carOffsetPct)) ? Number(carOffsetPct) : 50;
    const offsetPitchAdjust = ((carOff - 50) / 50) * (fovDeg * 0.42);
    const effTilt = Math.max(0, Math.min(72, (Number(tiltDeg) || 0) - offsetPitchAdjust));
    const ty = Number.isFinite(Number(targetY)) ? Number(targetY) : 0.28;
    if (effTilt < 2) {
      cam.up.set(0, 0, -1);
      cam.position.set(0, ty + dist, 0.001);
    } else {
      cam.up.set(0, 1, 0);
      const tiltRad = THREE.MathUtils.degToRad(effTilt);
      cam.position.set(0, ty + Math.cos(tiltRad) * dist, Math.sin(tiltRad) * dist);
    }
    cam.lookAt(0, ty, 0);
  }

  function renderMainSnapshot({ angRad, sec, tiltDeg, rotOffset, animOn, animSpeed, spdFactor, isStopped, isNight = false, braking = false, stageKey = null, mapFovDeg = 36.87, carOffsetPct = 50 }) {
    const stEntry = stageKey ? stageGlbs.get(stageKey) : null;
    const activeRoot = stEntry ? stEntry.root : mainRoot;
    const activeStudio = stEntry ? stEntry.studio : mainStudio;
    const activeMixer = stEntry ? stEntry.mixer : mainMixer;
    const activeLights = stEntry ? stEntry.lights : mainLights;
    if (!activeRoot) return null;

    // Strictly flat ground-plane Y yaw only (zero X-axis nose-down pitch)
    activeRoot.rotation.set(0, -angRad + rotOffset, 0);
    applyAutoLights(activeLights, Boolean(isNight), Boolean(braking));

    const ty = activeRoot.userData?.visualCenterY ?? 0.28;
    positionCameraForTilt(sharedCamera, tiltDeg, 3.7, mapFovDeg, carOffsetPct, ty);

    if (activeMixer && animOn) {
      const spdScale = Math.max(0.2, Math.min(6.0, Number(animSpeed) || 1.0));
      if (isStopped || spdFactor < 0.04) {
        activeMixer.update(0);
      } else {
        const detTime = Math.max(0, (Number(sec) || 0) * spdScale * Math.max(0.35, Number(spdFactor) || 1.0));
        activeMixer.setTime(detTime);
      }
    }
    if (stEntry) stEntry.clockPrev = sec;
    else mainClockPrev = sec;

    renderer.clear();
    renderer.render(activeStudio.scene, sharedCamera);
    return renderer.domElement;
  }

  function renderDefaultSuvSnapshot({ angRad, sec, tiltDeg, spdFactor = 1, isStopped = false, isNight = false, braking = false, mapFovDeg = 36.87, carOffsetPct = 50 }) {
    defaultSuvWrapper.rotation.set(0, -angRad, 0);
    applyAutoLights(defaultSuvObj.lights, Boolean(isNight), Boolean(braking));

    const dt = Math.min(0.1, Math.max(0, (sec || 0) - defaultSuvPrevSec));
    defaultSuvPrevSec = sec || 0;
    if (!isStopped && spdFactor > 0.03) {
      const spin = dt * 11 * Math.max(0.25, spdFactor);
      for (const w of defaultSuvObj.wheels) w.rotation.x -= spin;
    }

    positionCameraForTilt(sharedCamera, tiltDeg, 3.65, mapFovDeg, carOffsetPct, defaultSuvWrapper.userData?.visualCenterY ?? 0.28);

    renderer.clear();
    renderer.render(defaultSuvStudio.scene, sharedCamera);
    return renderer.domElement;
  }

  function addWeddingCarDecor(root, kind, bodyMat) {
    const k = String(kind || 'suv').toLowerCase();
    if (bodyMat) {
      bodyMat.color.set('#fffdf7');
      bodyMat.roughness = 0.18;
      bodyMat.metalness = 0.32;
    }
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.72 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42, metalness: 0.06, emissive: new THREE.Color(0x9a3412), emissiveIntensity: 0.16 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.38, metalness: 0.08, emissive: new THREE.Color(0x854d0e), emissiveIntensity: 0.16 });
    const roseMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.36, metalness: 0.08, emissive: new THREE.Color(0x881337), emissiveIntensity: 0.20 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.48, metalness: 0.05 });
    const ribbonRedMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.32, metalness: 0.18 });
    const flowerMats = [orangeMat, yellowMat, roseMat];
    const bloomGeo = new THREE.SphereGeometry(0.052, 8, 8);
    const leafGeo = new THREE.SphereGeometry(0.036, 6, 6);

    const cfg = k === 'sedan'
      ? { sideX: 0.508, sideY: 0.35, sideLen: 1.98, hoodY: 0.50, hoodZ0: -1.04, hoodZ1: -0.50, frontY: 0.39, frontZ: -1.11, roofY: 0.77, roofZ: 0.05, rearY: 0.50, rearZ: 1.10, halfW: 0.42 }
      : k === 'auto'
        ? { sideX: 0.475, sideY: 0.56, sideLen: 1.48, hoodY: 0.61, hoodZ0: -0.96, hoodZ1: -0.68, frontY: 0.43, frontZ: -1.01, roofY: 1.15, roofZ: 0.02, rearY: 0.62, rearZ: 0.85, halfW: 0.36 }
        : { sideX: 0.526, sideY: 0.45, sideLen: 1.90, hoodY: 0.68, hoodZ0: -0.96, hoodZ1: -0.46, frontY: 0.51, frontZ: -1.04, roofY: 0.97, roofZ: 0.12, rearY: 0.63, rearZ: 1.03, halfW: 0.43 };

    const targetHost = root.userData?.bodyGroup || root;
    const placeBloom = (x, y, z, idx, sc = 1.0) => {
      const m = new THREE.Mesh(bloomGeo, flowerMats[idx % flowerMats.length]);
      m.position.set(x, y, z);
      m.scale.setScalar(sc);
      targetHost.add(m);
      if (idx % 2 === 0) {
        const lf = new THREE.Mesh(leafGeo, leafMat);
        lf.position.set(x + (x >= 0 ? 0.032 : -0.032), y - 0.012, z + 0.018);
        lf.scale.set(1.2, 0.55, 0.9);
        targetHost.add(lf);
      }
    };

    // 1. Subtle champagne-gold side trim strips
    [-cfg.sideX, cfg.sideX].forEach((sx) => {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.036, cfg.sideLen), goldMat);
      trim.position.set(sx, cfg.sideY, 0);
      targetHost.add(trim);
    });

    // 2. Symmetrical Hood V-Garland (front center -> left & right mirror corners)
    placeBloom(0, cfg.hoodY + 0.01, cfg.hoodZ0 + 0.03, 2, 1.25);
    const vSteps = 5;
    for (let i = 1; i <= vSteps; i++) {
      const t = i / vSteps;
      const vx = cfg.halfW * t;
      const vz = cfg.hoodZ0 + (cfg.hoodZ1 - cfg.hoodZ0) * t;
      const vy = cfg.hoodY + 0.015 * t;
      placeBloom(-vx, vy, vz, i, 1.0);
      placeBloom(vx, vy, vz, i + 1, 1.0);
    }

    // 3. Festive Side Ribbons (crimson-red & gold along front bonnet edges toward side mirrors)
    const ribLen = Math.hypot(cfg.halfW, cfg.hoodZ1 - cfg.hoodZ0);
    const ribAng = Math.atan2(cfg.halfW, cfg.hoodZ1 - cfg.hoodZ0);
    [-1, 1].forEach((sgn) => {
      const rRed = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, ribLen), ribbonRedMat);
      rRed.position.set(sgn * cfg.halfW * 0.5, cfg.hoodY + 0.008, (cfg.hoodZ0 + cfg.hoodZ1) * 0.5);
      rRed.rotation.y = sgn * ribAng;
      targetHost.add(rRed);
      const rGold = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, ribLen * 0.96), goldMat);
      rGold.position.set(sgn * cfg.halfW * 0.52, cfg.hoodY + 0.011, (cfg.hoodZ0 + cfg.hoodZ1) * 0.5);
      rGold.rotation.y = sgn * ribAng;
      targetHost.add(rGold);
    });

    // 4. Front Bumper / Grille Garland
    const fCount = 8;
    for (let i = 0; i <= fCount; i++) {
      const u = i / fCount;
      const fx = -cfg.halfW + 2 * cfg.halfW * u;
      const dip = Math.sin(u * Math.PI) * 0.045;
      placeBloom(fx, cfg.frontY - dip, cfg.frontZ, i, 0.92);
    }

    // 5. Sculpted Rooftop Floral Bouquet (marigold + crimson roses + green leaves)
    const bPts = [
      [0, 0.045, 0, 2, 1.35],
      [-0.08, 0.02, -0.05, 0, 1.1], [0.08, 0.02, -0.05, 1, 1.1],
      [-0.08, 0.02, 0.06, 1, 1.1], [0.08, 0.02, 0.06, 0, 1.1],
      [0, 0.02, -0.10, 0, 1.0], [0, 0.02, 0.10, 2, 1.0],
      [-0.14, 0.0, 0.0, 2, 0.95], [0.14, 0.0, 0.0, 2, 0.95]
    ];
    bPts.forEach(([bx, by, bz, cIdx, sc]) => {
      placeBloom(bx, cfg.roofY + by, cfg.roofZ + bz, cIdx, sc);
    });
    for (let li = 0; li < 6; li++) {
      const ang = (li / 6) * Math.PI * 2;
      const lf = new THREE.Mesh(leafGeo, leafMat);
      lf.position.set(Math.cos(ang) * 0.16, cfg.roofY - 0.005, cfg.roofZ + Math.sin(ang) * 0.14);
      lf.scale.set(1.3, 0.5, 1.1);
      targetHost.add(lf);
    }

    // 6. Festive Rear Trunk Garland
    const rCount = 8;
    for (let i = 0; i <= rCount; i++) {
      const u = i / rCount;
      const rx = -cfg.halfW + 2 * cfg.halfW * u;
      const dip = Math.sin(u * Math.PI) * 0.035;
      placeBloom(rx, cfg.rearY - dip, cfg.rearZ, i + 1, 0.9);
    }
  }

  const procCache = new Map();
  function getProceduralEntry(kind = 'suv', isDecorated = false) {
    const k = String(kind || 'suv').toLowerCase();
    const decoEligible = Boolean(isDecorated) && (k === 'suv' || k === 'sedan' || k === 'auto');
    const cacheKey = decoEligible ? `${k}__wedding` : k;
    if (procCache.has(cacheKey)) return procCache.get(cacheKey);
    const studio = createStudioScene(true);
    let obj;
    if (k === 'sedan') obj = createProceduralSedan();
    else if (k === 'auto') obj = createProceduralAuto();
    else if (k === 'bike') obj = createProceduralBike();
    else if (k === 'airliner') obj = createProceduralAirliner();
    else if (k === 'helicopter') obj = createProceduralHelicopter();
    else if (k.startsWith('vande_bharat')) obj = createProceduralTrain('vande_bharat', !k.endsWith('_coach'));
    else if (k.startsWith('metro')) obj = createProceduralTrain('metro', !k.endsWith('_coach'));
    else if (k.startsWith('express')) obj = createProceduralTrain('express', !k.endsWith('_coach'));
    else {
      const suv = createDefault3DSUV();
      obj = { ...suv, rotors: [], tailRotors: [], strobes: [] };
    }
    if (decoEligible) {
      addWeddingCarDecor(obj.root, k, obj.bodyMat);
    }
    const targetSpan = obj.isTrain ? 2.42 : (obj.isAircraft ? 2.25 : 2.08);
    const wrapper = normalizeModelIntoWrapper(obj.root, targetSpan, studio.shadowMesh);
    studio.scene.add(wrapper);
    const entry = { studio, obj, wrapper, prevSec: 0, isDecorated: decoEligible };
    procCache.set(cacheKey, entry);
    return entry;
  }

  function renderProceduralVehicleSnapshot({ kind = 'suv', angRad = 0, sec = 0, tiltDeg = 50, spdFactor = 1, isStopped = false, isNight = false, braking = false, altFrac = 0.5, bodyTint = null, isDecorated = false, steerAngle = 0, mapFovDeg = 36.87, carOffsetPct = 50 }) {
    const entry = getProceduralEntry(kind, isDecorated);
    const { studio, obj, wrapper } = entry;
    wrapper.rotation.set(0, -angRad, 0);
    if (obj.bodyMat) {
      if (entry.isDecorated) obj.bodyMat.color.set('#fffdf7');
      else if (bodyTint) obj.bodyMat.color.set(bodyTint);
      else obj.bodyMat.color.setHex(kind === 'sedan' ? 0x38bdf8 : kind === 'bike' ? 0xe11d48 : 0xf8fafc);
    }
    applyAutoLights(obj.lights, Boolean(isNight), Boolean(braking));

    const steer = Math.max(-0.45, Math.min(0.45, Number(steerAngle) || 0));
    const frontPivots = obj.root?.userData?.frontWheelPivots || obj.frontWheelPivots;
    if (frontPivots?.length) {
      for (const pv of frontPivots) pv.rotation.y = -steer;
    }
    const bGroup = obj.root?.userData?.bodyGroup || obj.bodyGroup;
    if (bGroup) {
      bGroup.rotation.z = steer * 0.09;
    }

    const dt = Math.min(0.1, Math.max(0, (sec || 0) - entry.prevSec));
    entry.prevSec = sec || 0;

    const spinners = obj.root?.userData?.wheelSpinners || obj.wheelSpinners || obj.wheels;
    if (spinners?.length && !isStopped && spdFactor > 0.03) {
      const spin = dt * 11 * Math.max(0.25, spdFactor);
      for (const w of spinners) w.rotation.x -= spin;
    }
    if (obj.rotors?.length) {
      for (const r of obj.rotors) r.rotation.y = (sec || 0) * 26;
    }
    if (obj.tailRotors?.length) {
      for (const tr of obj.tailRotors) tr.rotation.x = (sec || 0) * 34;
    }
    if (obj.strobes?.length) {
      const blink = Math.sin((sec || 0) * 14) > 0.2 ? 3.5 : 0.35;
      for (const sm of obj.strobes) sm.emissiveIntensity = blink;
    }
    if (obj.isAircraft && studio.shadowMesh) {
      const af = Math.max(0, Math.min(1, Number(altFrac) || 0));
      studio.shadowMesh.position.set(af * 0.55, 0.01, af * 0.55);
      if (studio.shadowMesh.material) studio.shadowMesh.material.opacity = 0.42 - af * 0.22;
    }

    const dist = obj.isAircraft ? 3.85 : 3.65;
    positionCameraForTilt(sharedCamera, tiltDeg, dist, mapFovDeg, carOffsetPct, wrapper.userData?.visualCenterY ?? 0.28);

    renderer.clear();
    renderer.render(studio.scene, sharedCamera);
    return renderer.domElement;
  }

  function renderKidsSnapshot({ sec, tiltDeg, rotOffset, animOn, animSpeed }) {
    if (!kidsRoot) return null;
    kidsRoot.rotation.set(0, rotOffset, 0);

    const tiltRad = THREE.MathUtils.degToRad(Math.max(22, Math.min(70, tiltDeg)));
    const dist = 3.5;
    sharedCamera.position.set(0, Math.cos(tiltRad) * dist * 0.85, Math.sin(tiltRad) * dist);
    sharedCamera.lookAt(0, 0, 0);

    if (kidsMixer && animOn) {
      const dt = Math.min(0.1, Math.max(0, sec - kidsClockPrev));
      kidsMixer.update(dt * animSpeed);
    }
    kidsClockPrev = sec;

    renderer.clear();
    renderer.render(kidsStudio.scene, sharedCamera);
    return renderer.domElement;
  }

  function renderPropSnapshot(prop, sec, tiltDeg = 42, spinY = 0, straightFront = false) {
    if (!prop || prop.type !== 'glb' || !prop.scene) return null;
    if (prop.root) prop.root.rotation.set(0, spinY, 0);
    if (prop.shadowMesh) prop.shadowMesh.visible = !straightFront;

    if (straightFront) {
      sharedCamera.position.set(0, 0, 3.15);
      sharedCamera.lookAt(0, 0, 0);
    } else {
      const tiltRad = THREE.MathUtils.degToRad(Math.max(18, Math.min(72, tiltDeg)));
      const dist = 3.5;
      sharedCamera.position.set(0, Math.cos(tiltRad) * dist * 0.85, Math.sin(tiltRad) * dist);
      sharedCamera.lookAt(0, 0, 0);
    }

    if (prop.mixer) {
      const dt = Math.min(0.1, Math.max(0, sec - (prop.clockPrev || 0)));
      prop.mixer.update(dt);
    }
    prop.clockPrev = sec;

    renderer.clear();
    renderer.render(prop.scene, sharedCamera);
    return renderer.domElement;
  }

  const thumbCache = new Map();
  async function renderPreviewThumb(kindOrUrl = 'vande_bharat', opts = {}) {
    const key = String(kindOrUrl || 'vande_bharat').trim();
    if (thumbCache.has(key)) return thumbCache.get(key);

    const drawThumbFromScene = (sceneObj, angRad = 0.72, tiltDeg = 56, dist = 3.55) => {
      positionCameraForTilt(sharedCamera, tiltDeg, dist);
      renderer.clear();
      renderer.render(sceneObj, sharedCamera);
      const outCv = document.createElement('canvas');
      outCv.width = 256;
      outCv.height = 176;
      const octx = outCv.getContext('2d');
      const bg = octx.createRadialGradient(128, 108, 14, 128, 90, 145);
      bg.addColorStop(0, 'rgba(30, 58, 138, 0.32)');
      bg.addColorStop(1, 'rgba(7, 13, 25, 0.96)');
      octx.fillStyle = bg;
      octx.fillRect(0, 0, 256, 176);
      octx.drawImage(renderer.domElement, 26, -14, 204, 204);
      return outCv.toDataURL('image/png');
    };

    try {
      if (key.startsWith('http://') || key.startsWith('https://')) {
        let bufPromise = glbUrlCache.get(key);
        if (!bufPromise) {
          bufPromise = fetch(key, { mode: 'cors' }).then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.arrayBuffer();
          });
          glbUrlCache.set(key, bufPromise);
        }
        const ab = await bufPromise;
        const dataUrl = await new Promise((resolve, reject) => {
          sharedLoader.parse(
            ab.slice(0),
            '',
            (gltf) => {
              const studio = createStudioScene(true);
              const wrapper = normalizeModelIntoWrapper(gltf.scene, 2.25, studio.shadowMesh);
              wrapper.rotation.set(0, -0.72, 0);
              studio.scene.add(wrapper);
              const urlOut = drawThumbFromScene(studio.scene, 0.72, 54, 3.55);
              disposeObject3D(wrapper);
              if (studio.shadowMesh) disposeObject3D(studio.shadowMesh);
              resolve(urlOut);
            },
            (err) => reject(err)
          );
        });
        thumbCache.set(key, dataUrl);
        return dataUrl;
      }

      const k = key.toLowerCase();
      if (k === 'vande_bharat' || k === 'express' || k === 'metro') {
        // Coupled 2-coach mini train 3/4 isometric preview!
        const studio = createStudioScene(true);
        const combo = new THREE.Group();
        const eng = createProceduralTrain(k, true);
        const coach = createProceduralTrain(k, false);
        eng.root.position.set(0, 0, -1.04);
        coach.root.position.set(0, 0, 1.04);
        combo.add(eng.root);
        combo.add(coach.root);
        const wrapper = normalizeModelIntoWrapper(combo, 2.55, studio.shadowMesh);
        wrapper.rotation.set(0, -0.78, 0);
        studio.scene.add(wrapper);
        const urlOut = drawThumbFromScene(studio.scene, 0.78, 56, 3.45);
        disposeObject3D(wrapper);
        if (studio.shadowMesh) disposeObject3D(studio.shadowMesh);
        thumbCache.set(key, urlOut);
        return urlOut;
      }

      const entry = getProceduralEntry(k);
      const prevRot = entry.wrapper.rotation.y;
      entry.wrapper.rotation.set(0, -0.68, 0);
      applyAutoLights(entry.obj.lights, false, false);
      const urlOut = drawThumbFromScene(entry.studio.scene, 0.68, 54, entry.obj.isAircraft ? 3.65 : 3.45);
      entry.wrapper.rotation.y = prevRot;
      thumbCache.set(key, urlOut);
      return urlOut;
    } catch {
      return '';
    }
  }

  return {
    loadMainGlb,
    loadStageGlb,
    loadStageGlbUrl,
    clearStageGlb,
    hasStageGlb,
    getStageGlbName,
    isStageGlbRemote,
    loadKidsGlb,
    loadPropAsset,
    disposeProp,
    renderMainSnapshot,
    renderDefaultSuvSnapshot,
    renderProceduralVehicleSnapshot,
    renderPreviewThumb,
    renderKidsSnapshot,
    renderPropSnapshot,
    hasMainGlb: () => Boolean(mainRoot),
    hasKidsGlb: () => Boolean(kidsRoot)
  };
}
