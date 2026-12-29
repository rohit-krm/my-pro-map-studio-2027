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
    renderKidsSnapshot,
    renderPropSnapshot,
    hasMainGlb: () => Boolean(mainRoot),
    hasKidsGlb: () => Boolean(kidsRoot)
  };
}
