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
  model.position.sub(center.multiplyScalar(normScale));
  wrapper.add(model);

  if (shadowMesh) {
    const halfH = (size.y * normScale) * 0.5;
    shadowMesh.position.y = -halfH - 0.03;
    const footprint = Math.max(0.75, Math.min(1.35, Math.max(size.x, size.z) * normScale * 0.62));
    shadowMesh.scale.set(footprint, footprint, 1);
  }
  return wrapper;
}


function createDefault3DSUV() {
  const root = new THREE.Group();
  const wheels = [];
  const headlights = [];
  const taillights = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.22,
    metalness: 0.36
  });
  const silverTrimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.28,
    metalness: 0.65
  });
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.2
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.1,
    metalness: 0.82
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f19,
    roughness: 0.85,
    metalness: 0.08
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.85
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xfff5cc),
    emissiveIntensity: 0.2,
    roughness: 0.15
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: new THREE.Color(0xff1e1e),
    emissiveIntensity: 0.2,
    roughness: 0.2
  });
  headlights.push(headMat);
  taillights.push(tailMat);

  // 1. Lower dark chassis skirt & bumpers (front = -Z, rear = +Z)
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.16, 2.08), skirtMat);
  skirt.position.set(0, 0.22, 0);
  root.add(skirt);

  // 2. Main glossy pearl-white SUV body shell
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.34, 2.02), bodyMat);
  lowerBody.position.set(0, 0.44, 0);
  root.add(lowerBody);

  // Subtle sculpted hood slope at front (-Z)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.10, 0.66), bodyMat);
  hood.position.set(0, 0.62, -0.62);
  hood.rotation.x = 0.09;
  root.add(hood);

  // Front mesh grille + chrome accent bar
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.05), skirtMat);
  grille.position.set(0, 0.42, -1.015);
  root.add(grille);
  const chromeBar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.035, 0.06), silverTrimMat);
  chromeBar.position.set(0, 0.45, -1.02);
  root.add(chromeBar);

  // 3. Upper SUV cabin & beveled roof
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.34, 1.18), bodyMat);
  cabin.position.set(0, 0.76, 0.14);
  root.add(cabin);

  // Panoramic dark sunroof panel on top
  const sunroof = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.03, 0.72), glassMat);
  sunroof.position.set(0, 0.935, 0.12);
  root.add(sunroof);

  // Twin sleek roof rails
  [-0.38, 0.38].forEach((rx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 1.02), silverTrimMat);
    rail.position.set(rx, 0.95, 0.14);
    root.add(rail);
  });

  // 4. Dark tinted windshield, rear glass & side windows (clearly visible in 3D side view!)
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.28, 0.06), glassMat);
  windshield.position.set(0, 0.75, -0.45);
  windshield.rotation.x = -0.34;
  root.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.26, 0.05), glassMat);
  rearGlass.position.set(0, 0.75, 0.73);
  rearGlass.rotation.x = 0.22;
  root.add(rearGlass);

  // Side windows (left & right — front & rear panes)
  [-0.455, 0.455].forEach((sx) => {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.23, 0.98), glassMat);
    sideWin.position.set(sx, 0.76, 0.14);
    root.add(sideWin);
    // B-pillar divider for realistic SUV profile
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.07), skirtMat);
    pillar.position.set(sx, 0.76, 0.02);
    root.add(pillar);
  });

  // Side wing mirrors
  [-0.57, 0.57].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.09), bodyMat);
    mirror.position.set(mx, 0.65, -0.32);
    root.add(mirror);
  });

  // 5. Four 3D Wheels + Alloy Rims + Dark Wheel Arches
  const wheelPositions = [
    [-0.54, 0.22, -0.62],
    [0.54, 0.22, -0.62],
    [-0.54, 0.22, 0.62],
    [0.54, 0.22, 0.62]
  ];
  const tireGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.16, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.175, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const archGeo = new THREE.BoxGeometry(0.12, 0.24, 0.52);

  wheelPositions.forEach(([wx, wy, wz]) => {
    const wGroup = new THREE.Group();
    wGroup.position.set(wx, wy, wz);
    wGroup.add(new THREE.Mesh(tireGeo, tireMat));
    wGroup.add(new THREE.Mesh(rimGeo, rimMat));
    root.add(wGroup);
    wheels.push(wGroup);

    const arch = new THREE.Mesh(archGeo, skirtMat);
    arch.position.set(wx * 0.94, 0.31, wz);
    root.add(arch);
  });

  // 6. Glowing Front LED Headlights (-Z) & Rear Crimson Taillights (+Z)
  [-0.36, 0.36].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.10, 0.05), headMat);
    hl.position.set(lx, 0.48, -1.015);
    root.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.10, 0.05), tailMat);
    tl.position.set(lx, 0.49, 1.015);
    root.add(tl);
  });

  return { root, wheels, lights: { headlights, taillights } };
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

  function getStageGlbName(stageKey) {
    return stageGlbs.get(stageKey)?.name || '';
  }

  function renderMainSnapshot({ angRad, sec, tiltDeg, rotOffset, animOn, animSpeed, spdFactor, isStopped, isNight = false, braking = false, stageKey = null }) {
    const stEntry = stageKey ? stageGlbs.get(stageKey) : null;
    const activeRoot = stEntry ? stEntry.root : mainRoot;
    const activeStudio = stEntry ? stEntry.studio : mainStudio;
    const activeMixer = stEntry ? stEntry.mixer : mainMixer;
    const activeLights = stEntry ? stEntry.lights : mainLights;
    if (!activeRoot) return null;

    activeRoot.rotation.set(0, -angRad + rotOffset, 0);
    applyAutoLights(activeLights, Boolean(isNight), Boolean(braking));

    // Exact MapLibre pitch sync (0° top-down -> 65° low oblique)
    const clampedTilt = Math.max(0, Math.min(65, Number(tiltDeg) || 0));
    const tiltRad = THREE.MathUtils.degToRad(Math.max(2, clampedTilt));
    const dist = 3.7;
    sharedCamera.position.set(0, Math.cos(tiltRad) * dist, Math.sin(tiltRad) * dist);
    sharedCamera.lookAt(0, 0, 0);

    const prevT = stEntry ? stEntry.clockPrev : mainClockPrev;
    if (activeMixer && animOn) {
      const dt = Math.min(0.1, Math.max(0, sec - prevT));
      if (isStopped || spdFactor < 0.04) {
        activeMixer.setTime(0);
      } else {
        const speedMul = Math.max(0.18, spdFactor);
        activeMixer.update(dt * animSpeed * speedMul);
      }
    }
    if (stEntry) stEntry.clockPrev = sec;
    else mainClockPrev = sec;

    renderer.clear();
    renderer.render(activeStudio.scene, sharedCamera);
    return renderer.domElement;
  }

  function renderDefaultSuvSnapshot({ angRad, sec, tiltDeg, spdFactor = 1, isStopped = false, isNight = false, braking = false }) {
    defaultSuvWrapper.rotation.set(0, -angRad, 0);
    applyAutoLights(defaultSuvObj.lights, Boolean(isNight), Boolean(braking));

    const dt = Math.min(0.1, Math.max(0, (sec || 0) - defaultSuvPrevSec));
    defaultSuvPrevSec = sec || 0;
    if (!isStopped && spdFactor > 0.03) {
      const spin = dt * 11 * Math.max(0.25, spdFactor);
      for (const w of defaultSuvObj.wheels) w.rotation.x -= spin;
    }

    const clampedTilt = Math.max(0, Math.min(65, Number(tiltDeg) || 0));
    const tiltRad = THREE.MathUtils.degToRad(Math.max(2, clampedTilt));
    const dist = 3.65;
    sharedCamera.position.set(0, Math.cos(tiltRad) * dist, Math.sin(tiltRad) * dist);
    sharedCamera.lookAt(0, 0, 0);

    renderer.clear();
    renderer.render(defaultSuvStudio.scene, sharedCamera);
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

  return {
    loadMainGlb,
    loadStageGlb,
    clearStageGlb,
    hasStageGlb,
    getStageGlbName,
    loadKidsGlb,
    loadPropAsset,
    disposeProp,
    renderMainSnapshot,
    renderDefaultSuvSnapshot,
    renderKidsSnapshot,
    renderPropSnapshot,
    hasMainGlb: () => Boolean(mainRoot),
    hasKidsGlb: () => Boolean(kidsRoot)
  };
}
