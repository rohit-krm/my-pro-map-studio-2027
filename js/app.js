import { JAUNPUR_CONFIG } from './config.js';
import { JAUNPUR_AC_GEOJSON, AC_HINDI_MAP, AC_PALETTE } from './jaunpurData.js';
import { vaultSet, vaultGet, vaultDel } from './vault.js';
import { createGlbEngine } from './glbEngine.js';
import { attachSmartSearch } from './smartSearch.js';
import { createSoundEngine } from './soundEngine.js';
import { normalizeGeoJson, applyGeoLayerToMap, findActivePolygonFeature } from './geoLayerEngine.js';
import {
  fetchRouteCoords,
  buildRouteTable,
  sampleRouteAt,
  computeFitZoom,
  findNearestKmOnRoute,
  parseGoogleCoords,
  lerpAngle
} from './routeMath.js';
import {
  drawRadarPin,
  drawNeonLaser,
  drawHookTitle,
  drawHighwayStopBoard,
  drawPromoBillboard,
  drawDraggableCircleLogo,
  drawLiveHud,
  drawActiveZoneBadge,
  drawMinimalEnding,
  drawSleekSUV,
  drawTrainCoach,
  drawAirplane,
  easeOutBack,
  easeInOutCubic
} from './canvasRenderer.js';

const $ = (id) => document.getElementById(id);

const MAP_TILES = {
  clean_sat: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  hybrid_sat: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
};

const BUILTIN_AC_SLOT = { key: 'jaunpur_builtin_ac', kind: 'polygon', label: 'Jaunpur 9 AC' };

const state = {
  supabaseReady: false,
  routeMode: 'road',
  trainCoaches: 5,
  start: { ...JAUNPUR_CONFIG.defaultStart, mediaEl: null, pinSize: 1.0 },
  end: { ...JAUNPUR_CONFIG.defaultEnd, mediaEl: null, pinSize: 1.2, bigText: '' },
  hook: {
    enabled: true,
    style: 'neon_pan', // 'neon_pan' | 'neon_overview' | 'fast_dive'
    titleOn: true,
    title: JAUNPUR_CONFIG.defaultHook,
    boxStyle: 'clean_float', // 'clean_float' | 'frosted_glass' | 'minimal_pill'
    grad: 'royal_gold',
    fontSize: 24,
    yPct: 7,
    autoFit: true,
    overviewZoom: 9.8,
    durSec: 3.8
  },
  trip: {
    durationSec: 22,
    glideSec: 0.9,
    endHoldSec: 3.0,
    timeLabel: '1h 15m',
    cost: 180,
    cta: JAUNPUR_CONFIG.defaultEndingCta
  },
  camera: {
    mode: 'smooth_follow',
    driveZoom: 13.8,
    driveTilt: 50,
    soundOn: true
  },
  keyframes: [],
  vehicle: { customType: null, customImg: null, size: 1.2, rotOffset: 0, animSpeed: 1.0 },
  brand: {
    display_name: 'Jaunpur Ki Life',
    logo_url: '',
    mode: 'logo_text', // 'none' | 'logo_only' | 'logo_text' | 'text_only'
    size: 44,
    opacity: 0.92,
    xPct: 24,
    yPct: 88,
    accent: '#f59e0b'
  },
  brandLogoImg: null,
  mapStyle: 'clean_sat',
  builtinAcEnabled: true,
  acBadgeEnabled: false,
  acMapLabelsEnabled: false,
  builtinAcGeo: null,
  acLabelCentroids: [],
  layers: {},
  layerColorMode: 'pastel',
  layerOpacity: 0.16,
  activeZoneName: '',
  stopsVisible: true,
  stops: [],
  routeTable: null
};

let map = null;
let pickTarget = null;
let playing = false;
let exporting = false;
let cancelExportFlag = false;
let rafId = null;
let curSec = 0;
let lastFrameTs = 0;
let smoothBear = 0;
let lastLogoRect = null;
let draggingLogo = false;
let logicalW = 360;
let logicalH = 640;

const glbEngine = createGlbEngine({ onToast: (m, ms) => toast(m, ms) });
const soundEngine = createSoundEngine();

function toast(msg, ms = 2400) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._tm);
  el._tm = setTimeout(() => el.classList.add('hidden'), ms);
}

function getHookDur() { return state.hook.enabled ? state.hook.durSec : 0; }
function getTotalSec() {
  return getHookDur() + (state.hook.enabled ? state.trip.glideSec : 0) + state.trip.durationSec + state.trip.endHoldSec;
}
function fmtSec(s) { return `${Math.max(0, Number(s) || 0).toFixed(1)}s`; }

function prepareBuiltinAcGeo() {
  const norm = normalizeGeoJson(JAUNPUR_AC_GEOJSON);
  if (!norm) return null;
  const centroids = [];
  norm.features.forEach((f) => {
    const acNo = Number(f.properties?.AC_NO);
    const acEn = f.properties?.AC_NAME || f.properties?._msName;
    if (AC_PALETTE[acNo]) f.properties._msColor = AC_PALETTE[acNo];
    const hiName = AC_HINDI_MAP[acEn] || acEn;
    f.properties._msName = `${hiName} विधानसभा`;

    // Compute simple bbox centroid for optional Hindi map label
    const ring = f.geometry?.type === 'Polygon'
      ? f.geometry.coordinates?.[0]
      : f.geometry?.type === 'MultiPolygon'
        ? f.geometry.coordinates?.[0]?.[0]
        : null;
    if (Array.isArray(ring) && ring.length) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const pt of ring) {
        if (pt[0] < minX) minX = pt[0]; if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minY) minY = pt[1]; if (pt[1] > maxY) maxY = pt[1];
      }
      centroids.push({ name: hiName, lng: (minX + maxX) / 2, lat: (minY + maxY) / 2 });
    }
  });
  state.acLabelCentroids = centroids;
  return norm;
}

// ==============================================================================
// 1. VERCEL PASSWORD GATE
// ==============================================================================
async function checkAuthOnBoot() {
  try {
    const r = await fetch('/api/auth', { credentials: 'include' });
    const d = await r.json();
    state.supabaseReady = Boolean(d.supabaseConfigured);
    if (d.authenticated) { bootStudio(); return; }
    if (!d.configured) {
      $('auth-err').textContent = 'Vercel ENV में STUDIO_PASSWORD सेट करें।';
      $('auth-err').classList.remove('hidden');
    }
    $('auth-gate').classList.remove('hidden');
  } catch {
    $('auth-gate').classList.remove('hidden');
  }
}

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('auth-submit').disabled = true;
  $('auth-err').classList.add('hidden');
  try {
    const r = await fetch('/api/auth', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ password: $('auth-password').value })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      $('auth-err').textContent = d.error || 'Galat password';
      $('auth-err').classList.remove('hidden');
      return;
    }
    $('auth-password').value = '';
    bootStudio();
  } finally {
    $('auth-submit').disabled = false;
  }
});

$('btn-logout').addEventListener('click', async () => {
  await fetch('/api/auth', { method: 'DELETE', credentials: 'include' });
  location.reload();
});

// ==============================================================================
// 2. BOOT PRO FUSION STUDIO v4
// ==============================================================================
async function bootStudio() {
  $('auth-gate').classList.add('hidden');
  $('studio-view').classList.remove('hidden');
  $('lbl-cloud-status').textContent = state.supabaseReady ? '☁ Supabase Connected' : '💾 Local Mode';
  state.builtinAcGeo = prepareBuiltinAcGeo();

  await restoreBrandPreset();
  await restoreSavedVehicle();
  syncInputs();
  renderLayerManager();
  renderStopsList();
  renderKeyframes();
  initMap();
  wireSmartSearches();
  await restoreGeoLayers();
  await refreshSavedRoutes();
  await rebuildRoute();
}

function syncInputs() {
  $('inp-start-search').value = state.start.name;
  $('inp-start-label').value = state.start.name;
  $('inp-start-coords').value = `${state.start.lat.toFixed(5)}, ${state.start.lng.toFixed(5)}`;
  $('inp-start-pin-size').value = state.start.pinSize;
  $('val-start-pin-size').textContent = `${state.start.pinSize.toFixed(1)}x`;

  $('inp-end-search').value = state.end.name;
  $('inp-end-label').value = state.end.name;
  $('inp-end-coords').value = `${state.end.lat.toFixed(5)}, ${state.end.lng.toFixed(5)}`;
  $('inp-end-pin-size').value = state.end.pinSize;
  $('val-end-pin-size').textContent = `${state.end.pinSize.toFixed(1)}x`;
  $('inp-end-bigtext').value = state.end.bigText || '';

  $('inp-hook-on').checked = state.hook.enabled;
  $('inp-hook-style').value = state.hook.style;
  $('inp-hook-title-on').checked = state.hook.titleOn;
  $('inp-hook-title').value = state.hook.title;
  $('inp-hook-box-style').value = state.hook.boxStyle;
  $('inp-hook-grad').value = state.hook.grad;
  $('inp-hook-fontsize').value = state.hook.fontSize;
  $('val-hook-fontsize').textContent = `${state.hook.fontSize}px`;
  $('inp-hook-ypos').value = state.hook.yPct;
  $('val-hook-ypos').textContent = `${state.hook.yPct}%`;
  $('inp-hook-autofit').checked = state.hook.autoFit;
  $('inp-hook-zoom').value = state.hook.overviewZoom;
  $('val-hook-zoom').textContent = state.hook.overviewZoom.toFixed(1);
  $('inp-hook-dur').value = state.hook.durSec;
  $('val-hook-dur').textContent = `${state.hook.durSec.toFixed(1)}s`;

  $('inp-trip-dur').value = state.trip.durationSec;
  $('val-trip-dur').textContent = `${state.trip.durationSec}s`;
  $('inp-time-label').value = state.trip.timeLabel;
  $('inp-cost').value = state.trip.cost;
  $('inp-cta').value = state.trip.cta;
  $('inp-stops-visible').checked = state.stopsVisible;

  $('inp-veh-size').value = state.vehicle.size;
  $('val-veh-size').textContent = `${state.vehicle.size.toFixed(1)}x`;
  $('inp-veh-anim').value = state.vehicle.animSpeed;
  $('val-veh-anim').textContent = `${state.vehicle.animSpeed.toFixed(1)}x`;
  $('inp-cam-mode').value = state.camera.mode;
  $('inp-drive-zoom').value = state.camera.driveZoom;
  $('val-drive-zoom').textContent = state.camera.driveZoom.toFixed(1);
  $('inp-drive-tilt').value = state.camera.driveTilt;
  $('val-drive-tilt').textContent = `${state.camera.driveTilt}°`;
  $('inp-sound-on').checked = state.camera.soundOn;

  $('inp-map-style').value = state.mapStyle;
  $('inp-builtin-ac').checked = state.builtinAcEnabled;
  $('inp-ac-badge-on').checked = state.acBadgeEnabled;
  $('inp-ac-map-labels').checked = state.acMapLabelsEnabled;
  $('inp-layer-color-mode').value = state.layerColorMode;
  $('inp-layer-opacity').value = state.layerOpacity;
  $('val-layer-opacity').textContent = `${Math.round(state.layerOpacity * 100)}%`;

  $('inp-brand-name').value = state.brand.display_name || '';
  $('inp-logo-mode').value = state.brand.mode || 'logo_text';
  $('inp-logo-size').value = state.brand.size || 44;
  $('val-logo-size').textContent = `${state.brand.size || 44}px`;
  $('inp-logo-opacity').value = state.brand.opacity ?? 0.92;
  $('val-logo-opacity').textContent = `${Math.round((state.brand.opacity ?? 0.92) * 100)}%`;
}

// ==============================================================================
// 3. MAP + NATIVE MAPLIBRE FULL ROAD & FULL RAILWAY TRACK LAYERS
// ==============================================================================
function buildMapStyleSpec(styleKey) {
  const tileUrl = MAP_TILES[styleKey] || MAP_TILES.clean_sat;
  return {
    version: 8,
    sources: {
      sat: { type: 'raster', tiles: [tileUrl], tileSize: 256, maxzoom: 20 }
    },
    layers: [{ id: 'sat-layer', type: 'raster', source: 'sat' }]
  };
}

function initMap() {
  map = new maplibregl.Map({
    container: 'map',
    style: buildMapStyleSpec(state.mapStyle),
    center: JAUNPUR_CONFIG.defaultCenter,
    zoom: state.hook.overviewZoom,
    preserveDrawingBuffer: true,
    attributionControl: false
  });

  map.on('load', () => {
    resizeCanvas();
    ensureTrackLayers();
    reapplyAllGeoLayers();
    renderFrame(curSec);
  });

  map.on('style.load', () => {
    ensureTrackLayers();
    if (state.routeTable) {
      map.getSource('ms-road-full')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: state.routeTable.coords } });
    }
    reapplyAllGeoLayers();
    renderFrame(curSec);
  });

  map.on('move', () => {
    if (pickTarget) {
      const c = map.getCenter();
      $('pick-coords-live').textContent = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
    }
  });

  window.addEventListener('resize', () => { resizeCanvas(); if (!pickTarget) renderFrame(curSec); });
}

function ensureTrackLayers() {
  if (!map || !map.isStyleLoaded()) return;
  const empty = { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } };
  if (!map.getSource('ms-road-full')) map.addSource('ms-road-full', { type: 'geojson', data: empty });
  if (!map.getSource('ms-road-done')) map.addSource('ms-road-done', { type: 'geojson', data: empty });

  // ROAD LAYERS
  if (!map.getLayer('ms-road-casing')) {
    map.addLayer({ id: 'ms-road-casing', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 11, 'line-opacity': 0.9 } });
  }
  if (!map.getLayer('ms-road-asphalt')) {
    map.addLayer({ id: 'ms-road-asphalt', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0f172a', 'line-width': 8 } });
  }
  if (!map.getLayer('ms-road-dash')) {
    map.addLayer({ id: 'ms-road-dash', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2.2, 2.2] } });
  }
  if (!map.getLayer('ms-road-done-line')) {
    map.addLayer({ id: 'ms-road-done-line', type: 'line', source: 'ms-road-done', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#22c55e', 'line-width': 6.5 } });
  }

  // NATIVE WEBGL FULL RAILWAY TRACK LAYERS (ENTIRE ROUTE START->END, ZERO CUTOFF, ZERO GHOST LINES!)
  if (!map.getLayer('ms-rail-ballast')) {
    map.addLayer({ id: 'ms-rail-ballast', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#334155', 'line-width': 14, 'line-opacity': 0.85 } });
  }
  if (!map.getLayer('ms-rail-ties')) {
    map.addLayer({ id: 'ms-rail-ties', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#92400e', 'line-width': 11, 'line-dasharray': [0.35, 0.75] } });
  }
  if (!map.getLayer('ms-rail-steel-outer')) {
    map.addLayer({ id: 'ms-rail-steel-outer', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#e2e8f0', 'line-width': 6.4 } });
  }
  if (!map.getLayer('ms-rail-steel-inner')) {
    map.addLayer({ id: 'ms-rail-steel-inner', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1e293b', 'line-width': 3.4 } });
  }
  if (!map.getLayer('ms-rail-done-glow')) {
    map.addLayer({ id: 'ms-rail-done-glow', type: 'line', source: 'ms-road-done', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#38bdf8', 'line-width': 3.0, 'line-opacity': 0.85 } });
  }
}

function setTrackModeVisibility(modeToShow, doneCoords = []) {
  if (!map || !map.isStyleLoaded()) return;
  const roadIds = ['ms-road-casing', 'ms-road-asphalt', 'ms-road-dash', 'ms-road-done-line'];
  const railIds = ['ms-rail-ballast', 'ms-rail-ties', 'ms-rail-steel-outer', 'ms-rail-steel-inner', 'ms-rail-done-glow'];
  roadIds.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', modeToShow === 'road' ? 'visible' : 'none'); });
  railIds.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', modeToShow === 'train' ? 'visible' : 'none'); });
  if ((modeToShow === 'road' || modeToShow === 'train') && map.getSource('ms-road-done')) {
    map.getSource('ms-road-done').setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: doneCoords.length >= 2 ? doneCoords : [] }
    });
  }
}

async function rebuildRoute() {
  const coords = await fetchRouteCoords(state.start, state.end, state.routeMode);
  state.routeTable = buildRouteTable(coords);
  if (state.hook.autoFit) {
    state.hook.overviewZoom = computeFitZoom(state.start, state.end, logicalW, logicalH);
    $('inp-hook-zoom').value = state.hook.overviewZoom;
    $('val-hook-zoom').textContent = state.hook.overviewZoom.toFixed(1);
  }
  if (map && map.isStyleLoaded()) {
    ensureTrackLayers();
    map.getSource('ms-road-full')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } });
  }
  smoothBear = state.routeTable.bearings[0] || 0;
  renderFrame(curSec);
  toast(`✓ Route Ready (${Math.round(state.routeTable.totalKm)} km)`);
}

function resizeCanvas() {
  const frame = $('preview-frame'), cv = $('overlay-canvas');
  if (!frame || !cv) return;
  const r = frame.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  logicalW = Math.max(100, Math.round(r.width));
  logicalH = Math.max(100, Math.round(r.height));
  cv.width = Math.round(logicalW * dpr);
  cv.height = Math.round(logicalH * dpr);
  if (map) map.resize();
}

// ==============================================================================
// 4. DRAGGABLE CLEAN MAP PIN PICKER + FIXED SMART SEARCH
// ==============================================================================
function enterPickMode(target) {
  stopPlayback();
  pickTarget = target;
  const labels = {
    start: '🟢 Drag Map → Lock Start',
    end: '🔴 Drag Map → Lock End',
    stop: '🚩 Drag Map → Lock Stop',
    promo: '📢 Drag Map → Lock Promo'
  };
  $('pick-title').textContent = labels[target] || '📌 Drag Map to Pin';
  $('inp-pick-search').value = '';
  $('dd-pick').classList.add('hidden');
  $('preview-frame').classList.add('pick-expanded');
  $('pick-overlay').classList.remove('hidden');
  $('overlay-canvas').style.opacity = '0';
  setTrackModeVisibility('none');
  if (map) {
    const focus = target === 'end' ? state.end : state.start;
    $('pick-coords-live').textContent = `${focus.lat.toFixed(5)}, ${focus.lng.toFixed(5)}`;
    setTimeout(() => {
      map.resize();
      map.easeTo({ center: [focus.lng, focus.lat], zoom: Math.max(13, map.getZoom()), pitch: 0, bearing: 0, duration: 300 });
    }, 40);
  }
}

function exitPickMode() {
  pickTarget = null;
  $('preview-frame').classList.remove('pick-expanded');
  $('pick-overlay').classList.add('hidden');
  $('overlay-canvas').style.opacity = '1';
  setTimeout(() => { resizeCanvas(); renderFrame(curSec); }, 60);
}

$('btn-pick-cancel').addEventListener('click', exitPickMode);
$('btn-pick-lock').addEventListener('click', () => {
  if (!pickTarget || !map) return;
  const c = map.getCenter();
  const lat = c.lat, lng = c.lng;
  const target = pickTarget;
  exitPickMode();
  if (target === 'start') {
    state.start.lat = lat; state.start.lng = lng;
    syncInputs(); rebuildRoute();
    toast('✓ Start Pin Locked!');
  } else if (target === 'end') {
    state.end.lat = lat; state.end.lng = lng;
    syncInputs(); rebuildRoute();
    toast('✓ End Pin Locked!');
  } else if (target === 'stop' || target === 'promo') {
    const isPromo = target === 'promo';
    const nm = window.prompt(isPromo ? '📢 Promo Banner Text:' : '🚩 Highway Stop Name:', isPromo ? '🔥 SPECIAL OFFER' : 'बाज़ार स्टॉप');
    if (nm && nm.trim()) {
      const km = state.routeTable ? findNearestKmOnRoute(state.routeTable, lat, lng) : 0;
      state.stops.push({ id: `st_${Date.now()}`, name: nm.trim(), lat, lng, km, isPromo, enabled: true, color: state.stops.length % 2 === 0 ? 'green' : 'yellow' });
      renderStopsList();
      renderFrame(curSec);
    }
  }
});

// Enter key in Pick Search jumps directly if Lat, Lng pasted!
$('inp-pick-search').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const p = parseGoogleCoords(e.target.value);
  if (p && map) {
    e.preventDefault();
    map.easeTo({ center: [p.lng, p.lat], zoom: 15.2, pitch: 0, bearing: 0, duration: 350 });
    $('dd-pick').classList.add('hidden');
  }
});

function wireSmartSearches() {
  attachSmartSearch({
    inputEl: $('inp-start-search'),
    listEl: $('dd-start'),
    getRegion: () => 'india_hi',
    getMode: () => state.routeMode,
    onSelect: (item) => {
      state.start.name = item.name;
      state.start.lat = item.lat;
      state.start.lng = item.lng;
      syncInputs();
      rebuildRoute();
    }
  });
  attachSmartSearch({
    inputEl: $('inp-end-search'),
    listEl: $('dd-end'),
    getRegion: () => 'india_hi',
    getMode: () => state.routeMode,
    onSelect: (item) => {
      state.end.name = item.name;
      state.end.lat = item.lat;
      state.end.lng = item.lng;
      syncInputs();
      rebuildRoute();
    }
  });
  attachSmartSearch({
    inputEl: $('inp-pick-search'),
    listEl: $('dd-pick'),
    getRegion: () => 'india_hi',
    getMode: () => 'road', // Always allow searching any village/block/market in Map Picker!
    onSelect: (item) => {
      if (map) map.easeTo({ center: [item.lng, item.lat], zoom: 14.8, pitch: 0, bearing: 0, duration: 380 });
      if (pickTarget === 'start' && !/^-?\d/.test(item.name)) state.start.name = item.name;
      if (pickTarget === 'end' && !/^-?\d/.test(item.name)) state.end.name = item.name;
    }
  });
}

$('btn-clear-start').addEventListener('click', () => {
  $('inp-start-search').value = ''; $('inp-start-search').focus(); $('dd-start').classList.add('hidden');
});
$('btn-clear-end').addEventListener('click', () => {
  $('inp-end-search').value = ''; $('inp-end-search').focus(); $('dd-end').classList.add('hidden');
});

$('btn-edit-start').addEventListener('click', () => $('panel-edit-start').classList.toggle('hidden'));
$('btn-edit-end').addEventListener('click', () => $('panel-edit-end').classList.toggle('hidden'));

$('inp-start-label').addEventListener('input', (e) => { state.start.name = e.target.value; renderFrame(curSec); });
$('inp-end-label').addEventListener('input', (e) => { state.end.name = e.target.value; renderFrame(curSec); });
$('inp-start-coords').addEventListener('change', (e) => {
  const p = parseGoogleCoords(e.target.value);
  if (p) { state.start.lat = p.lat; state.start.lng = p.lng; rebuildRoute(); } else toast('Format: 25.74944, 82.68494');
});
$('inp-end-coords').addEventListener('change', (e) => {
  const p = parseGoogleCoords(e.target.value);
  if (p) { state.end.lat = p.lat; state.end.lng = p.lng; rebuildRoute(); } else toast('Format: 25.66260, 82.19550');
});
$('inp-start-pin-size').addEventListener('input', (e) => { state.start.pinSize = Number(e.target.value); $('val-start-pin-size').textContent = `${state.start.pinSize.toFixed(1)}x`; renderFrame(curSec); });
$('inp-end-pin-size').addEventListener('input', (e) => { state.end.pinSize = Number(e.target.value); $('val-end-pin-size').textContent = `${state.end.pinSize.toFixed(1)}x`; renderFrame(curSec); });
$('inp-end-bigtext').addEventListener('input', (e) => { state.end.bigText = e.target.value; renderFrame(curSec); });

function bindPinMedia(inputId, target) {
  $(inputId).addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const url = URL.createObjectURL(f);
    if (f.type.startsWith('video/')) {
      const v = document.createElement('video');
      v.src = url; v.muted = true; v.loop = true; v.playsInline = true;
      v.onloadeddata = () => { v.play().catch(() => {}); target.mediaEl = v; renderFrame(curSec); toast('✓ Pin Video set!'); };
    } else {
      const im = new Image();
      im.onload = () => { target.mediaEl = im; renderFrame(curSec); toast('✓ Pin Image set!'); };
      im.src = url;
    }
  });
}
bindPinMedia('inp-start-media', state.start);
bindPinMedia('inp-end-media', state.end);

// ==============================================================================
// 5. CAMERA KEYFRAME TIMELINE
// ==============================================================================
function renderKeyframes() {
  const list = $('kf-list'), markers = $('kf-markers');
  if (!list || !markers) return;
  list.innerHTML = ''; markers.innerHTML = '';
  const total = Math.max(0.1, getTotalSec());
  state.keyframes.sort((a, b) => a.sec - b.sec);
  state.keyframes.forEach((kf, idx) => {
    const m = document.createElement('div');
    m.className = 'kf-diamond';
    m.style.left = `${Math.max(0, Math.min(100, (kf.sec / total) * 100))}%`;
    markers.appendChild(m);

    const chip = document.createElement('span');
    chip.className = 'kf-chip';
    chip.innerHTML = `◆ ${kf.sec.toFixed(1)}s (Z${kf.zoom.toFixed(1)} · ${kf.angleMode}) <button type="button">✕</button>`;
    chip.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') {
        state.keyframes.splice(idx, 1);
        renderKeyframes(); renderFrame(curSec);
      } else {
        stopPlayback(); curSec = kf.sec; renderFrame(curSec);
      }
    });
    list.appendChild(chip);
  });
}

$('btn-add-kf').addEventListener('click', () => {
  const angleMode = $('inp-kf-angle').value || 'driving';
  const sec = Number(curSec.toFixed(1));
  const zoom = angleMode === 'topdown' ? Math.max(10.5, state.camera.driveZoom - 2.0) : state.camera.driveZoom;
  const tilt = angleMode === 'topdown' ? 0 : state.camera.driveTilt;
  state.keyframes = state.keyframes.filter((k) => Math.abs(k.sec - sec) > 0.25);
  state.keyframes.push({ id: `kf_${Date.now()}`, sec, zoom, tilt, angleMode });
  renderKeyframes();
  toast(`◆ Keyframe added at ${sec}s (${angleMode})`);
});

function sampleCameraKeyframe(s, baseZoom, baseTilt, baseBear) {
  if (!state.keyframes.length) return { zoom: baseZoom, tilt: baseTilt, bear: baseBear };
  const sorted = state.keyframes;
  let prev = null, next = null;
  for (const k of sorted) {
    if (k.sec <= s) prev = k;
    else if (!next) next = k;
  }
  const evalKf = (k) => {
    const b = k.angleMode === 'topdown' ? 0 : k.angleMode === 'orbit' ? (baseBear + 35) % 360 : baseBear;
    return { zoom: k.zoom, tilt: k.tilt, bear: b };
  };
  if (prev && next) {
    const t = easeInOutCubic((s - prev.sec) / Math.max(0.05, next.sec - prev.sec));
    const a = evalKf(prev), b = evalKf(next);
    return {
      zoom: a.zoom + (b.zoom - a.zoom) * t,
      tilt: a.tilt + (b.tilt - a.tilt) * t,
      bear: lerpAngle(a.bear, b.bear, t)
    };
  }
  if (prev) return evalKf(prev);
  return { zoom: baseZoom, tilt: baseTilt, bear: baseBear };
}

// ==============================================================================
// 6. CUSTOM 3D .GLB MOVING VEHICLE
// ==============================================================================
function loadVehicleFile(file, skipSave = false) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    glbEngine.loadMainGlb(file, ({ hasAnim }) => {
      state.vehicle.customType = 'glb';
      state.vehicle.customImg = null;
      $('lbl-veh-status').textContent = `✓ 3D GLB Loaded: ${file.name.slice(0, 22)}${hasAnim ? ' (Anim)' : ''}`;
      if (!skipSave) { vaultSet('jaunpur_vehicle_file', { name: file.name, type: file.type, blob: file }); toast('✓ 3D .GLB Vehicle Saved!'); }
      renderFrame(curSec);
    });
  } else {
    const im = new Image();
    im.onload = () => {
      state.vehicle.customType = 'image';
      state.vehicle.customImg = im;
      $('lbl-veh-status').textContent = `✓ Image Loaded: ${file.name.slice(0, 22)}`;
      if (!skipSave) vaultSet('jaunpur_vehicle_file', { name: file.name, type: file.type, blob: file });
      renderFrame(curSec);
    };
    im.src = URL.createObjectURL(file);
  }
}
async function restoreSavedVehicle() {
  const rec = await vaultGet('jaunpur_vehicle_file');
  if (rec?.blob) loadVehicleFile(new File([rec.blob], rec.name, { type: rec.type }), true);
}
$('inp-veh-glb').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) loadVehicleFile(f); });
$('btn-glb-rot').addEventListener('click', () => { state.vehicle.rotOffset = (state.vehicle.rotOffset + Math.PI / 2) % (Math.PI * 2); renderFrame(curSec); });
$('btn-glb-clear').addEventListener('click', async () => { state.vehicle.customType = null; state.vehicle.customImg = null; await vaultDel('jaunpur_vehicle_file'); $('lbl-veh-status').textContent = 'Built-in Vehicle active'; renderFrame(curSec); });

// ==============================================================================
// 7. DRAGGABLE CIRCLE LOGO (NON-BLOCKING SO MAP ALWAYS DRAGS!)
// ==============================================================================
async function restoreBrandPreset() {
  const local = await vaultGet('jaunpur_brand_preset');
  if (local) Object.assign(state.brand, local);
  if (state.supabaseReady) {
    try {
      const r = await fetch('/api/profile?channel=jaunpur', { credentials: 'include' });
      const d = await r.json();
      if (d.ok && d.profiles?.[0]) {
        const p = d.profiles[0];
        if (p.display_name) state.brand.display_name = p.display_name;
        if (p.logo_url) state.brand.logo_url = p.logo_url;
        if (p.accent) state.brand.accent = p.accent;
      }
    } catch {}
  }
  loadBrandLogoImg();
}
function loadBrandLogoImg() {
  if (!state.brand.logo_url) { state.brandLogoImg = null; return; }
  const im = new Image();
  im.onload = () => { state.brandLogoImg = im; renderFrame(curSec); };
  im.src = state.brand.logo_url;
}
$('inp-brand-logo').addEventListener('change', (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => { state.brand.logo_url = String(rd.result || ''); loadBrandLogoImg(); toast('✓ Circle Logo Loaded!'); };
  rd.readAsDataURL(f);
});
$('btn-save-brand').addEventListener('click', async () => {
  await vaultSet('jaunpur_brand_preset', state.brand);
  if (state.supabaseReady) {
    await fetch('/api/profile', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ channel: 'jaunpur', display_name: state.brand.display_name, logo_url: state.brand.logo_url, accent: state.brand.accent, watermark: '' })
    });
  }
  toast('💾 Brand Preset Saved!');
});

// Listen on preview-frame in capture phase ONLY if pointer hits logo rect (map drag stays 100% free!)
const previewFrame = $('preview-frame');
previewFrame.addEventListener('pointerdown', (e) => {
  if (pickTarget || !lastLogoRect || state.brand.mode === 'none') return;
  const r = previewFrame.getBoundingClientRect();
  const mx = ((e.clientX - r.left) / r.width) * logicalW;
  const my = ((e.clientY - r.top) / r.height) * logicalH;
  if (mx >= lastLogoRect.x - 8 && mx <= lastLogoRect.x + lastLogoRect.w + 8 && my >= lastLogoRect.y - 8 && my <= lastLogoRect.y + lastLogoRect.h + 8) {
    draggingLogo = true;
    e.stopPropagation();
    previewFrame.setPointerCapture(e.pointerId);
  }
}, true);
previewFrame.addEventListener('pointermove', (e) => {
  if (!draggingLogo) return;
  const r = previewFrame.getBoundingClientRect();
  state.brand.xPct = Math.max(8, Math.min(92, ((e.clientX - r.left) / r.width) * 100));
  state.brand.yPct = Math.max(6, Math.min(94, ((e.clientY - r.top) / r.height) * 100));
  renderFrame(curSec);
});
previewFrame.addEventListener('pointerup', () => { draggingLogo = false; });

// ==============================================================================
// 8. BUILT-IN JAUNPUR 9-AC GEOJSON + CUSTOM LAYERS + STOPS
// ==============================================================================
function renderLayerManager() {
  const wrap = $('geo-slots-list'); wrap.innerHTML = '';
  JAUNPUR_CONFIG.layerSlots.forEach((slot) => {
    const loaded = Boolean(state.layers[slot.key]);
    const row = document.createElement('div');
    row.className = `geo-slot${loaded ? ' is-loaded' : ''}`;
    row.innerHTML = `<div><div class="geo-slot-title">${slot.label}</div><div class="geo-slot-sub">${loaded ? `✓ Loaded (${state.layers[slot.key].features?.length || 0})` : slot.desc}</div></div>
      <div class="geo-slot-btns"><label class="btn-mini">📂<input type="file" accept=".json,.geojson" class="hidden" /></label>${loaded ? '<button type="button" class="btn-mini btn-del">✕</button>' : ''}</div>`;
    row.querySelector('input').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        const norm = normalizeGeoJson(JSON.parse(await f.text()));
        state.layers[slot.key] = norm;
        await vaultSet(`geo_jaunpur_${slot.key}`, norm);
        applyGeoLayerToMap(map, slot, norm, { colorMode: state.layerColorMode, opacity: state.layerOpacity });
        renderLayerManager();
        toast(`✓ ${slot.label} saved!`);
      } catch (err) { toast(`GeoJSON error: ${err.message}`); }
    });
    const del = row.querySelector('.btn-del');
    if (del) del.addEventListener('click', async () => { delete state.layers[slot.key]; await vaultDel(`geo_jaunpur_${slot.key}`); applyGeoLayerToMap(map, slot, null); renderLayerManager(); });
    wrap.appendChild(row);
  });
}
async function restoreGeoLayers() {
  for (const slot of JAUNPUR_CONFIG.layerSlots) {
    const s = await vaultGet(`geo_jaunpur_${slot.key}`);
    if (s) state.layers[slot.key] = s;
  }
  renderLayerManager(); reapplyAllGeoLayers();
}
function reapplyAllGeoLayers(activeId = null) {
  if (!map || !map.isStyleLoaded()) return;
  applyGeoLayerToMap(
    map,
    BUILTIN_AC_SLOT,
    state.builtinAcEnabled ? state.builtinAcGeo : null,
    { colorMode: state.layerColorMode, opacity: state.layerOpacity, activeId }
  );
  JAUNPUR_CONFIG.layerSlots.forEach((slot) => {
    applyGeoLayerToMap(map, slot, state.layers[slot.key] || null, { colorMode: state.layerColorMode, opacity: state.layerOpacity, activeId });
  });
}

function renderStopsList() {
  const wrap = $('stops-list'); wrap.innerHTML = '';
  if (!state.stops.length) {
    wrap.innerHTML = '<div class="hint" style="text-align:center;padding:8px;">Abhi koi stop nahi hai — AI se generate karein ya + Pin Stop dabayein.</div>';
    return;
  }
  state.stops.forEach((st, idx) => {
    const row = document.createElement('div'); row.className = 'stop-row';
    const on = st.enabled !== false;
    row.innerHTML = `<label class="row" style="flex:1;cursor:pointer;"><input type="checkbox" ${on ? 'checked' : ''} /><span>${st.isPromo ? '📢' : '🚩'} ${st.name}</span></label><button type="button" class="btn-mini btn-del">✕</button>`;
    row.querySelector('input').addEventListener('change', (e) => { st.enabled = e.target.checked; renderFrame(curSec); });
    row.querySelector('.btn-del').addEventListener('click', () => { state.stops.splice(idx, 1); renderStopsList(); renderFrame(curSec); });
    wrap.appendChild(row);
  });
}

$('btn-ai-stops').addEventListener('click', async () => {
  const btn = $('btn-ai-stops'); btn.disabled = true; btn.textContent = '⏳ Generating...';
  try {
    const r = await fetch('/api/ai-stops', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ mode: state.routeMode, query: $('inp-ai-stops-prompt').value.trim(), start: state.start.name, end: state.end.name })
    });
    const d = await r.json();
    if (d.ok && Array.isArray(d.stops)) {
      d.stops.forEach((s, i) => {
        const km = state.routeTable ? findNearestKmOnRoute(state.routeTable, s.lat, s.lng) : 0;
        state.stops.push({ id: `ai_${Date.now()}_${i}`, ...s, km, enabled: true, color: i % 2 === 0 ? 'green' : 'yellow' });
      });
      renderStopsList(); renderFrame(curSec); toast(`✨ ${d.stops.length} stops added!`);
    } else toast(d.error || 'AI stops unavailable');
  } finally { btn.disabled = false; btn.textContent = '✨ Generate Stops with AI'; }
});

// ==============================================================================
// 9. PREMIUM CINEMATIC FRAME RENDERER
// ==============================================================================
function drawAcMapLabels(ctx, w, h) {
  if (!state.builtinAcEnabled || !state.acMapLabelsEnabled || !state.acLabelCentroids.length) return;
  ctx.save();
  ctx.font = '800 12px "Noto Sans Devanagari", "Inter", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const c of state.acLabelCentroids) {
    const p = map.project([c.lng, c.lat]);
    if (p.x < 10 || p.x > w - 10 || p.y < 70 || p.y > h - 30) continue;
    ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 8;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(c.name, p.x, p.y);
  }
  ctx.restore();
}

function renderFrame(sec, targetCanvas = null, targetW = null, targetH = null) {
  const cv = targetCanvas || $('overlay-canvas');
  if (!cv || !map || !state.routeTable || pickTarget) return;
  const ctx = cv.getContext('2d');
  const w = targetW || logicalW;
  const h = targetH || logicalH;
  const scaleX = cv.width / w;
  const scaleY = cv.height / h;
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const hookDur = getHookDur();
  const glideDur = state.hook.enabled ? state.trip.glideSec : 0;
  const total = getTotalSec();
  const s = Math.max(0, Math.min(total, sec));
  if (!targetCanvas) {
    $('timecode-badge').textContent = `${fmtSec(s)} / ${fmtSec(total)}`;
    $('scrubber').value = Math.round((s / Math.max(0.1, total)) * 1000);
  }

  const midLng = (state.start.lng + state.end.lng) / 2;
  const midLat = (state.start.lat + state.end.lat) / 2;
  const accent = state.brand.accent || '#f59e0b';
  const fitZ = computeFitZoom(state.start, state.end, w, h);
  const overviewBaseZ = state.hook.autoFit ? fitZ : state.hook.overviewZoom;

  // PHASE 1: CINEMATIC OPENING HOOK (START -> TRACK NEON -> END PIN!)
  if (s < hookDur) {
    setTrackModeVisibility('none');
    const kAll = s / Math.max(0.1, hookDur);
    const traceStart = hookDur * 0.16, traceEnd = hookDur * 0.78;
    const traceProg = s <= traceStart ? 0 : Math.min(1, (s - traceStart) / (traceEnd - traceStart));
    const endPop = s < traceEnd ? 0 : easeOutBack(Math.min(1, (s - traceEnd) / Math.max(0.1, hookDur - traceEnd)));

    let camCenter = [midLng, midLat];
    let camZ = overviewBaseZ;

    if (state.hook.style === 'neon_pan') {
      // Camera starts cleanly on Start Pin, tracks active Neon Tip, arrives cleanly on End Pin!
      const tipPose = sampleRouteAt(state.routeTable, easeInOutCubic(traceProg));
      const panZ = Math.min(11.4, Math.max(overviewBaseZ + 0.6, fitZ + 0.7));
      camCenter = [tipPose.lng, tipPose.lat];
      camZ = panZ;
    } else if (state.hook.style === 'fast_dive') {
      const diveT = easeInOutCubic(kAll);
      camCenter = [midLng + (state.start.lng - midLng) * diveT, midLat + (state.start.lat - midLat) * diveT];
      camZ = overviewBaseZ + diveT * 2.2;
    }
    map.jumpTo({ center: camCenter, zoom: camZ, pitch: 0, bearing: 0 });
    drawAcMapLabels(ctx, w, h);

    const sPt = map.project([state.start.lng, state.start.lat]);
    const ePt = map.project([state.end.lng, state.end.lat]);

    drawNeonLaser(ctx, map, state.routeTable.coords, traceProg, '#00f0ff', w, h);
    drawRadarPin(ctx, sPt.x, sPt.y, 22 * state.start.pinSize, state.start.name, '#22c55e', state.start.mediaEl, easeOutBack(Math.min(1, s / 0.38)), s, '', w);
    if (endPop > 0.01) {
      drawRadarPin(ctx, ePt.x, ePt.y, 24 * state.end.pinSize, state.end.name, '#facc15', state.end.mediaEl, endPop, s, state.end.bigText, w);
    }
    if (state.hook.titleOn) {
      drawHookTitle(ctx, w, h, state.hook.title, {
        gradKey: state.hook.grad,
        fontSize: state.hook.fontSize,
        boxStyle: state.hook.boxStyle,
        yPct: state.hook.yPct,
        alpha: Math.min(1, s / 0.3)
      });
    }
    lastLogoRect = drawDraggableCircleLogo(ctx, w, h, state.brand, state.brandLogoImg);
    return;
  }

  // PHASE 2: SMOOTH 0.9s GLIDE FROM HOOK END -> 3D DRIVING START
  const startPose = sampleRouteAt(state.routeTable, 0);
  const targetStartBear = state.camera.mode === 'steady_north' ? 0 : startPose.camBear;
  if (s < hookDur + glideDur) {
    const g = easeInOutCubic((s - hookDur) / Math.max(0.1, glideDur));
    const fromLng = state.hook.style === 'neon_pan' ? state.end.lng : midLng;
    const fromLat = state.hook.style === 'neon_pan' ? state.end.lat : midLat;
    const fromZ = state.hook.style === 'neon_pan' ? Math.min(11.4, Math.max(overviewBaseZ + 0.6, fitZ + 0.7)) : overviewBaseZ;

    map.jumpTo({
      center: [fromLng + (startPose.lng - fromLng) * g, fromLat + (startPose.lat - fromLat) * g],
      zoom: fromZ + (state.camera.driveZoom - fromZ) * g,
      pitch: state.camera.driveTilt * g,
      bearing: lerpAngle(0, targetStartBear, g)
    });
    smoothBear = targetStartBear;
    setTrackModeVisibility(state.routeMode === 'train' ? 'train' : 'none', []);
    if (state.routeMode !== 'train') drawNeonLaser(ctx, map, state.routeTable.coords, 1, '#00f0ff', w, h);
    const sPt = map.project([state.start.lng, state.start.lat]);
    drawRadarPin(ctx, sPt.x, sPt.y, 19 * state.start.pinSize, state.start.name, '#22c55e', state.start.mediaEl, 1, s, '', w);
    lastLogoRect = drawDraggableCircleLogo(ctx, w, h, state.brand, state.brandLogoImg);
    return;
  }

  // PHASE 3: ZERO-JITTER DRIVE (NATIVE ROAD / NATIVE FULL RAILWAY / FLIGHT SKY ARC)
  const driveSec = Math.max(0, s - hookDur - glideDur);
  const frac = Math.min(1, driveSec / Math.max(0.1, state.trip.durationSec));
  const isEnd = driveSec >= state.trip.durationSec;
  const pose = sampleRouteAt(state.routeTable, frac);
  const aheadPose = sampleRouteAt(state.routeTable, Math.min(1, frac + 0.0025));

  if (isEnd) {
    const endK = easeInOutCubic(Math.min(1, (driveSec - state.trip.durationSec) / 1.2));
    map.jumpTo({
      center: [pose.lng + (midLng - pose.lng) * endK, pose.lat + (midLat - pose.lat) * endK],
      zoom: state.camera.driveZoom + (fitZ - state.camera.driveZoom) * endK,
      pitch: state.camera.driveTilt * (1 - endK),
      bearing: lerpAngle(smoothBear, 0, endK)
    });
  } else {
    const desiredBear = state.camera.mode === 'steady_north' ? 0 : pose.camBear;
    smoothBear = state.camera.mode === 'steady_north' ? 0 : lerpAngle(smoothBear, desiredBear, 0.065);
    const kfCam = sampleCameraKeyframe(s, state.camera.driveZoom, state.camera.driveTilt, smoothBear);
    map.jumpTo({
      center: [pose.lng, pose.lat],
      zoom: kfCam.zoom,
      pitch: kfCam.tilt,
      bearing: kfCam.bear
    });
  }

  const doneCoords = state.routeTable.coords.slice(0, Math.max(2, pose.idx + 1));
  if (state.routeMode === 'road') {
    setTrackModeVisibility('road', doneCoords);
  } else if (state.routeMode === 'train') {
    setTrackModeVisibility('train', doneCoords);
  } else {
    setTrackModeVisibility('none');
    drawNeonLaser(ctx, map, state.routeTable.coords, frac, '#38bdf8', w, h);
  }

  drawAcMapLabels(ctx, w, h);

  // Active GeoJSON Zone Highlight
  let foundZone = false;
  if (state.builtinAcEnabled && state.builtinAcGeo) {
    const f = findActivePolygonFeature(pose.lng, pose.lat, state.builtinAcGeo);
    if (f) {
      foundZone = true;
      if (state.activeZoneName !== f.properties._msName) {
        state.activeZoneName = f.properties._msName;
        applyGeoLayerToMap(map, BUILTIN_AC_SLOT, state.builtinAcGeo, { colorMode: state.layerColorMode, opacity: state.layerOpacity, activeId: f.properties._msId });
      }
    }
  }
  if (!foundZone) {
    for (const slot of JAUNPUR_CONFIG.layerSlots) {
      if (slot.kind === 'polygon' && state.layers[slot.key]) {
        const f = findActivePolygonFeature(pose.lng, pose.lat, state.layers[slot.key]);
        if (f && state.activeZoneName !== f.properties._msName) {
          state.activeZoneName = f.properties._msName;
          applyGeoLayerToMap(map, slot, state.layers[slot.key], { colorMode: state.layerColorMode, opacity: state.layerOpacity, activeId: f.properties._msId });
        }
        if (f) break;
      }
    }
  }

  // Highway Stops & Promo Billboards
  if (state.stopsVisible) {
    state.stops.forEach((st) => {
      if (st.enabled === false) return;
      const p = map.project([st.lng, st.lat]);
      if (p.x < -30 || p.x > w + 30 || p.y < 65 || p.y > h + 20) return;
      if (st.isPromo) drawPromoBillboard(ctx, p.x, p.y, st.name, accent);
      else drawHighwayStopBoard(ctx, p.x, p.y, st.name, st.color, pose.km >= (st.km || 0));
    });
  }

  // End Radar Pin
  const ePt = map.project([state.end.lng, state.end.lat]);
  if (ePt.x >= -60 && ePt.x <= w + 60 && ePt.y >= -60 && ePt.y <= h + 60) {
    drawRadarPin(ctx, ePt.x, ePt.y, 17 * state.end.pinSize, state.end.name, '#ef4444', state.end.mediaEl, isEnd ? 1.1 : 0.85, s, state.end.bigText, w);
  }

  // Moving Vehicle DEAD-CENTER on road/track/air
  if (!isEnd) {
    const vp = map.project([pose.lng, pose.lat]);
    const vpAhead = map.project([aheadPose.lng, aheadPose.lat]);
    const screenAng = Math.atan2(vpAhead.y - vp.y, vpAhead.x - vp.x) + Math.PI / 2;
    const drawSize = Math.round(92 * state.vehicle.size);

    if (state.vehicle.customType === 'glb' && glbEngine.hasMainGlb()) {
      const snap = glbEngine.renderMainSnapshot({
        angRad: screenAng,
        sec: s,
        tiltDeg: state.camera.driveTilt,
        rotOffset: state.vehicle.rotOffset,
        animOn: true,
        animSpeed: state.vehicle.animSpeed,
        spdFactor: 1.0,
        isStopped: false
      });
      if (snap) ctx.drawImage(snap, vp.x - drawSize / 2, vp.y - drawSize / 2, drawSize, drawSize);
    } else if (state.vehicle.customType === 'image' && state.vehicle.customImg) {
      ctx.save();
      ctx.translate(vp.x, vp.y);
      ctx.rotate(screenAng);
      ctx.drawImage(state.vehicle.customImg, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
      ctx.restore();
    } else if (state.routeMode === 'train') {
      const coaches = Math.max(2, Math.min(12, state.trainCoaches || 5));
      const spacingFrac = Math.min(0.013, 0.32 / Math.max(5, state.routeTable.totalKm));
      for (let c = coaches - 1; c >= 0; c--) {
        const cf = Math.max(0, frac - c * spacingFrac);
        const cp = sampleRouteAt(state.routeTable, cf);
        const cpA = sampleRouteAt(state.routeTable, Math.min(1, cf + 0.0025));
        const p1 = map.project([cp.lng, cp.lat]);
        const p2 = map.project([cpA.lng, cpA.lat]);
        const cAng = Math.atan2(p2.y - p1.y, p2.x - p1.x) + Math.PI / 2;
        drawTrainCoach(ctx, p1.x, p1.y, cAng, state.vehicle.size * 0.86, c === 0);
      }
    } else if (state.routeMode === 'flight') {
      drawAirplane(ctx, vp.x, vp.y, screenAng, state.vehicle.size, Math.sin(frac * Math.PI));
    } else {
      drawSleekSUV(ctx, vp.x, vp.y, screenAng, state.vehicle.size, state.camera.driveTilt);
    }

    if (state.acBadgeEnabled && state.activeZoneName) drawActiveZoneBadge(ctx, w, state.activeZoneName);
    if (playing && state.camera.soundOn && !exporting) {
      try { soundEngine.updateLive(1.0, false, state.routeMode === 'train' ? 'train' : state.routeMode === 'flight' ? 'flight' : 'car'); } catch {}
    }
  }

  drawLiveHud(ctx, w, pose.km, state.routeTable.totalKm, state.trip.timeLabel, state.trip.cost, frac, state.routeMode, accent);
  lastLogoRect = drawDraggableCircleLogo(ctx, w, h, state.brand, state.brandLogoImg);

  if (isEnd) {
    drawMinimalEnding(ctx, w, h, state.routeTable.totalKm, state.trip.timeLabel, state.trip.cost, state.trip.cta, Math.min(1, (driveSec - state.trip.durationSec) / 0.5));
  }
}

// ==============================================================================
// 10. PLAYBACK, SUPABASE SAVE/LOAD & FRAME-SYNCED CRISP MP4 EXPORT + CANCEL
// ==============================================================================
function loop(ts) {
  if (!playing) return;
  curSec += Math.min(0.08, (ts - lastFrameTs) / 1000);
  lastFrameTs = ts;
  if (curSec >= getTotalSec()) { curSec = getTotalSec(); renderFrame(curSec); stopPlayback(); return; }
  renderFrame(curSec);
  rafId = requestAnimationFrame(loop);
}
function stopPlayback() { playing = false; cancelAnimationFrame(rafId); soundEngine.stopEngine(); $('btn-play').textContent = '▶ Play'; }
$('btn-play').addEventListener('click', () => {
  if (playing) { stopPlayback(); return; }
  if (curSec >= getTotalSec() - 0.1) curSec = 0;
  playing = true; lastFrameTs = performance.now(); $('btn-play').textContent = '❚❚ Pause';
  try { soundEngine.setEnabled(state.camera.soundOn); } catch {}
  rafId = requestAnimationFrame(loop);
});
$('btn-replay').addEventListener('click', () => { curSec = 0; stopPlayback(); $('btn-play').click(); });
$('scrubber').addEventListener('input', (e) => { stopPlayback(); curSec = (Number(e.target.value) / 1000) * getTotalSec(); renderFrame(curSec); });

function waitMapRender(timeoutMs = 80) {
  return new Promise((resolve) => {
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    map.once('render', () => requestAnimationFrame(fin));
    map.triggerRepaint();
    setTimeout(fin, timeoutMs);
  });
}

$('btn-export-cancel').addEventListener('click', () => { cancelExportFlag = true; });

$('btn-export-mp4').addEventListener('click', async () => {
  if (exporting || !state.routeTable || typeof VideoEncoder === 'undefined' || typeof Mp4Muxer === 'undefined') {
    toast('Use Chrome/Edge desktop browser for MP4 export');
    return;
  }
  stopPlayback();
  exporting = true;
  cancelExportFlag = false;
  $('btn-export-mp4').disabled = true;
  $('btn-export-cancel').classList.remove('hidden');

  const is1080 = $('inp-export-res').value === '1080';
  const W = is1080 ? 1080 : 720;
  const H = is1080 ? 1920 : 1280;
  const bitrate = is1080 ? 18_000_000 : 10_000_000;
  const fps = 30;
  const totalFrames = Math.round(getTotalSec() * fps);

  const comp = document.createElement('canvas'); comp.width = W; comp.height = H;
  const cc = comp.getContext('2d');
  cc.imageSmoothingEnabled = true; cc.imageSmoothingQuality = 'high';

  const hiOv = document.createElement('canvas'); hiOv.width = W; hiOv.height = H;
  const mapCv = map.getCanvas();

  try {
    const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
    const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (err) => console.error(err) });
    enc.configure({ codec: is1080 ? 'avc1.640028' : 'avc1.420028', width: W, height: H, bitrate, framerate: fps });

    // Pre-warm starting camera tiles
    renderFrame(0, hiOv, logicalW, logicalH);
    await waitMapRender(350);

    for (let i = 0; i <= totalFrames; i++) {
      if (cancelExportFlag) break;
      renderFrame(i / fps, hiOv, logicalW, logicalH);
      await waitMapRender(48);
      cc.drawImage(mapCv, 0, 0, W, H);
      cc.drawImage(hiOv, 0, 0, W, H);
      const vf = new VideoFrame(comp, { timestamp: Math.round((i * 1_000_000) / fps), duration: Math.round(1_000_000 / fps) });
      enc.encode(vf, { keyFrame: i % 60 === 0 });
      vf.close();
      if (i % 4 === 0) $('btn-export-mp4').textContent = `Exporting ${Math.round((i / totalFrames) * 100)}%`;
    }

    if (!cancelExportFlag) {
      await enc.flush();
      muxer.finalize();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([muxer.target.buffer], { type: 'video/mp4' }));
      a.download = `jaunpur-pro-v4-${is1080 ? '1080p' : '720p'}.mp4`;
      a.click();
      toast(`✓ Premium ${is1080 ? '1080p Full HD' : '720p'} MP4 Downloaded!`);
    } else {
      try { enc.close(); } catch {}
      toast('Export cancelled');
    }
  } catch (err) {
    toast(`Export error: ${err.message || err}`);
  } finally {
    exporting = false;
    $('btn-export-mp4').disabled = false;
    $('btn-export-mp4').textContent = '⬇ Export MP4';
    $('btn-export-cancel').classList.add('hidden');
    renderFrame(curSec);
  }
});

async function refreshSavedRoutes() {
  const list = $('saved-routes-list'); list.innerHTML = '';
  let routes = [];
  if (state.supabaseReady) {
    try { const r = await fetch('/api/routes?channel=jaunpur', { credentials: 'include' }); const d = await r.json(); if (d.ok) routes = d.routes || []; } catch {}
  } else routes = (await vaultGet('jaunpur_local_routes')) || [];
  routes.forEach((row) => {
    const el = document.createElement('div'); el.className = 'stop-row';
    el.innerHTML = `<button type="button" class="link-btn">${row.name}</button><button type="button" class="btn-mini btn-del">✕</button>`;
    el.querySelector('.link-btn').addEventListener('click', () => {
      const p = row.payload || {};
      if (p.start) Object.assign(state.start, p.start);
      if (p.end) Object.assign(state.end, p.end);
      if (p.hook) Object.assign(state.hook, p.hook);
      if (p.trip) Object.assign(state.trip, p.trip);
      if (p.camera) Object.assign(state.camera, p.camera);
      if (Array.isArray(p.stops)) state.stops = p.stops;
      if (Array.isArray(p.keyframes)) state.keyframes = p.keyframes;
      syncInputs(); renderStopsList(); renderKeyframes(); rebuildRoute();
    });
    el.querySelector('.btn-del').addEventListener('click', async () => {
      if (state.supabaseReady) await fetch(`/api/routes?id=${encodeURIComponent(row.id)}`, { method: 'DELETE', credentials: 'include' });
      else { const c = (await vaultGet('jaunpur_local_routes')) || []; await vaultSet('jaunpur_local_routes', c.filter((x) => x.id !== row.id)); }
      refreshSavedRoutes();
    });
    list.appendChild(el);
  });
}

$('btn-save-route').addEventListener('click', async () => {
  const name = $('inp-save-name').value.trim() || `${state.start.name} → ${state.end.name}`;
  const payload = {
    start: { name: state.start.name, lat: state.start.lat, lng: state.start.lng, pinSize: state.start.pinSize },
    end: { name: state.end.name, lat: state.end.lat, lng: state.end.lng, pinSize: state.end.pinSize, bigText: state.end.bigText },
    hook: state.hook, trip: state.trip, camera: state.camera, stops: state.stops, keyframes: state.keyframes
  };
  if (state.supabaseReady) {
    const r = await fetch('/api/routes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ channel: 'jaunpur', name, summary_meta: { cost: state.trip.cost }, payload }) });
    const d = await r.json();
    if (d.ok) { toast('☁ Saved to Supabase!'); refreshSavedRoutes(); }
  } else {
    const c = (await vaultGet('jaunpur_local_routes')) || [];
    c.unshift({ id: `loc_${Date.now()}`, name, payload });
    await vaultSet('jaunpur_local_routes', c);
    toast('💾 Saved locally!'); refreshSavedRoutes();
  }
});

// ==============================================================================
// 11. REAL-TIME UI BINDINGS
// ==============================================================================
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-mode]').forEach((x) => x.classList.remove('active'));
  b.classList.add('active');
  state.routeMode = b.dataset.mode;
  $('train-coaches-wrap')?.classList.toggle('hidden', state.routeMode !== 'train');
  rebuildRoute();
}));
$('inp-train-coaches')?.addEventListener('input', (e) => {
  state.trainCoaches = Number(e.target.value) || 5;
  $('val-train-coaches').textContent = String(state.trainCoaches);
  renderFrame(curSec);
});

$('btn-pick-start').addEventListener('click', () => enterPickMode('start'));
$('btn-pick-end').addEventListener('click', () => enterPickMode('end'));
$('btn-add-stop').addEventListener('click', () => enterPickMode('stop'));
$('btn-add-promo').addEventListener('click', () => enterPickMode('promo'));

$('inp-hook-on').addEventListener('change', (e) => { state.hook.enabled = e.target.checked; renderKeyframes(); renderFrame(curSec); });
$('inp-hook-style').addEventListener('change', (e) => { state.hook.style = e.target.value; renderFrame(curSec); });
$('inp-hook-title-on').addEventListener('change', (e) => { state.hook.titleOn = e.target.checked; renderFrame(curSec); });
$('inp-hook-title').addEventListener('input', (e) => { state.hook.title = e.target.value; renderFrame(curSec); });
$('inp-hook-box-style').addEventListener('change', (e) => { state.hook.boxStyle = e.target.value; renderFrame(curSec); });
$('inp-hook-grad').addEventListener('change', (e) => { state.hook.grad = e.target.value; renderFrame(curSec); });
$('inp-hook-fontsize').addEventListener('input', (e) => { state.hook.fontSize = Number(e.target.value); $('val-hook-fontsize').textContent = `${state.hook.fontSize}px`; renderFrame(curSec); });
$('inp-hook-ypos').addEventListener('input', (e) => { state.hook.yPct = Number(e.target.value); $('val-hook-ypos').textContent = `${state.hook.yPct}%`; renderFrame(curSec); });
$('inp-hook-autofit').addEventListener('change', (e) => { state.hook.autoFit = e.target.checked; renderFrame(curSec); });
$('inp-hook-zoom').addEventListener('input', (e) => {
  state.hook.autoFit = false; $('inp-hook-autofit').checked = false;
  state.hook.overviewZoom = Number(e.target.value);
  $('val-hook-zoom').textContent = state.hook.overviewZoom.toFixed(1);
  renderFrame(curSec);
});
$('inp-hook-dur').addEventListener('input', (e) => { state.hook.durSec = Number(e.target.value); $('val-hook-dur').textContent = `${state.hook.durSec.toFixed(1)}s`; renderKeyframes(); renderFrame(curSec); });
$('inp-trip-dur').addEventListener('input', (e) => { state.trip.durationSec = Number(e.target.value); $('val-trip-dur').textContent = `${state.trip.durationSec}s`; renderKeyframes(); renderFrame(curSec); });
$('inp-time-label').addEventListener('input', (e) => { state.trip.timeLabel = e.target.value; renderFrame(curSec); });
$('inp-cost').addEventListener('input', (e) => { state.trip.cost = Number(e.target.value) || 0; renderFrame(curSec); });
$('inp-cta').addEventListener('input', (e) => { state.trip.cta = e.target.value; renderFrame(curSec); });
$('inp-stops-visible').addEventListener('change', (e) => { state.stopsVisible = e.target.checked; renderFrame(curSec); });

$('inp-veh-size').addEventListener('input', (e) => { state.vehicle.size = Number(e.target.value); $('val-veh-size').textContent = `${state.vehicle.size.toFixed(1)}x`; renderFrame(curSec); });
$('inp-veh-anim').addEventListener('input', (e) => { state.vehicle.animSpeed = Number(e.target.value); $('val-veh-anim').textContent = `${state.vehicle.animSpeed.toFixed(1)}x`; renderFrame(curSec); });
$('inp-cam-mode').addEventListener('change', (e) => { state.camera.mode = e.target.value; renderFrame(curSec); });
$('inp-drive-zoom').addEventListener('input', (e) => { state.camera.driveZoom = Number(e.target.value); $('val-drive-zoom').textContent = state.camera.driveZoom.toFixed(1); renderFrame(curSec); });
$('inp-drive-tilt').addEventListener('input', (e) => { state.camera.driveTilt = Number(e.target.value); $('val-drive-tilt').textContent = `${state.camera.driveTilt}°`; renderFrame(curSec); });
$('inp-sound-on').addEventListener('change', (e) => { state.camera.soundOn = e.target.checked; });

$('inp-map-style').addEventListener('change', (e) => {
  state.mapStyle = e.target.value;
  if (map) map.setStyle(buildMapStyleSpec(state.mapStyle));
});
$('inp-builtin-ac').addEventListener('change', (e) => {
  state.builtinAcEnabled = e.target.checked;
  if (!state.builtinAcEnabled) state.activeZoneName = '';
  reapplyAllGeoLayers(); renderFrame(curSec);
});
$('inp-ac-badge-on').addEventListener('change', (e) => { state.acBadgeEnabled = e.target.checked; renderFrame(curSec); });
$('inp-ac-map-labels').addEventListener('change', (e) => { state.acMapLabelsEnabled = e.target.checked; renderFrame(curSec); });
$('inp-layer-color-mode').addEventListener('change', (e) => { state.layerColorMode = e.target.value; reapplyAllGeoLayers(); });
$('inp-layer-opacity').addEventListener('input', (e) => { state.layerOpacity = Number(e.target.value); $('val-layer-opacity').textContent = `${Math.round(state.layerOpacity * 100)}%`; reapplyAllGeoLayers(); });

$('inp-brand-name').addEventListener('input', (e) => { state.brand.display_name = e.target.value; renderFrame(curSec); });
$('inp-logo-mode').addEventListener('change', (e) => { state.brand.mode = e.target.value; renderFrame(curSec); });
$('inp-logo-size').addEventListener('input', (e) => { state.brand.size = Number(e.target.value); $('val-logo-size').textContent = `${state.brand.size}px`; renderFrame(curSec); });
$('inp-logo-opacity').addEventListener('input', (e) => { state.brand.opacity = Number(e.target.value); $('val-logo-opacity').textContent = `${Math.round(state.brand.opacity * 100)}%`; renderFrame(curSec); });

// Left Sidebar Tabs (Route | Stops)
document.querySelectorAll('[data-ltab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-ltab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.ltab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `lp-${btn.dataset.ltab}`));
  });
});

// Right Sidebar Tabs (Hook | 3D/Cam | Map | Brand)
document.querySelectorAll('[data-rtab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-rtab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.rtab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `rp-${btn.dataset.rtab}`));
  });
});

checkAuthOnBoot();
