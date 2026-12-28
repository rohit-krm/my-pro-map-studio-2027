import { CHANNELS, CHANNEL_LIST } from './config.js';
import { vaultSet, vaultGet, vaultDel } from './vault.js';
import { normalizeGeoJson, applyGeoLayerToMap, findActivePolygonFeature } from './geoLayerEngine.js';
import { fetchRouteCoords, buildRouteTable, sampleRouteAt } from './routeMath.js';
import {
  drawHookTitle,
  drawNeonPath,
  drawPinCircle,
  drawLiveHud,
  drawActiveZoneBadge,
  drawPromoBanner,
  drawMinimalEnding,
  drawChannelBrandBadge,
  drawVehicleBadge,
  easeOutBack
} from './hookRenderer.js';

const $ = (id) => document.getElementById(id);

const state = {
  channel: null,
  supabaseReady: false,
  brand: { display_name: '', watermark: '', logo_url: '', accent: '#f59e0b' },
  brandLogoImg: null,
  legs: [],                // [{ id, mode, fromName, fromLat, fromLng, toName, toLat, toLng, timeLabel, cost, coords, table }]
  combinedCoords: [],
  combinedTable: null,
  startMediaEl: null,
  endMediaEl: null,
  hook: {
    enabled: true,
    title: '',
    grad: 'royal_gold',
    fontSize: 24,
    durSec: 3.2,
    destZoom: 13.5,
    endBigText: ''
  },
  trip: { durationSec: 20, endHoldSec: 3.0, cta: '' },
  keyframes: [],           // [{ id, sec, target: 'vehicle'|stopId, angle: 'driving'|'orbit'|'topdown'|'zoomin' }]
  layers: {},
  layerColorMode: 'pastel',
  layerOpacity: 0.22,
  activeZoneName: '',
  stops: []
};

let map = null;
let pickTarget = null;
let playing = false;
let exporting = false;
let rafId = null;
let curSec = 0;
let lastFrameTs = 0;

function toast(msg, ms = 2600) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._tm);
  el._tm = setTimeout(() => el.classList.add('hidden'), ms);
}

function getTotalSec() {
  return (state.hook.enabled ? state.hook.durSec : 0) + state.trip.durationSec + state.trip.endHoldSec;
}
function fmtSec(s) { return `${Math.max(0, Number(s) || 0).toFixed(1)}s`; }
function getTotalCost() { return state.legs.reduce((a, l) => a + (Number(l.cost) || 0), 0); }
function getPrimaryTimeLabel() {
  if (state.legs.length === 1) return state.legs[0].timeLabel || '—';
  return state.legs.map((l) => l.timeLabel).filter(Boolean).join(' + ') || '—';
}

// ==============================================================================
// 1. AUTH GATE
// ==============================================================================
async function checkAuthOnBoot() {
  try {
    const r = await fetch('/api/auth', { credentials: 'include' });
    const data = await r.json();
    state.supabaseReady = Boolean(data.supabaseConfigured);
    if (data.authenticated) { showPostAuth(); return; }
    if (!data.configured) {
      $('auth-err').textContent = 'Vercel ENV me STUDIO_PASSWORD set karein.';
      $('auth-err').classList.remove('hidden');
    }
    $('auth-gate').classList.remove('hidden');
  } catch {
    $('auth-gate').classList.remove('hidden');
    $('auth-err').textContent = 'Vercel deployment ke baad password lock active hoga.';
    $('auth-err').classList.remove('hidden');
  }
}

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('auth-submit').disabled = true;
  $('auth-err').classList.add('hidden');
  try {
    const r = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ password: $('auth-password').value })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      $('auth-err').textContent = d.error || 'Wrong password';
      $('auth-err').classList.remove('hidden');
      return;
    }
    $('auth-password').value = '';
    showPostAuth();
  } finally {
    $('auth-submit').disabled = false;
  }
});

$('btn-logout').addEventListener('click', async () => {
  await fetch('/api/auth', { method: 'DELETE', credentials: 'include' });
  location.reload();
});

// ==============================================================================
// 2. CHANNEL LAUNCHER
// ==============================================================================
function renderLauncherCards() {
  const grid = $('launcher-grid');
  grid.innerHTML = '';
  CHANNEL_LIST.forEach((ch) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ch-card';
    card.style.setProperty('--ch-accent', ch.accent);
    card.innerHTML = `
      <div class="ch-card-top">
        <span class="ch-emoji">${ch.emoji}</span>
        <span class="ch-badge">${ch.badge}</span>
      </div>
      <div class="ch-name">${ch.name}</div>
      <div class="ch-tag">${ch.tagline}</div>
      <div class="ch-meta">${ch.unit.toUpperCase()} • ${ch.currency} • Open Studio →</div>
    `;
    card.addEventListener('click', () => {
      localStorage.setItem('mapstudio_active_channel', ch.id);
      openChannelStudio(ch.id);
    });
    grid.appendChild(card);
  });
}

function showPostAuth() {
  $('auth-gate').classList.add('hidden');
  const last = localStorage.getItem('mapstudio_active_channel');
  if (last && CHANNELS[last]) openChannelStudio(last);
  else {
    renderLauncherCards();
    $('launcher-view').classList.remove('hidden');
    $('studio-view').classList.add('hidden');
  }
}

$('btn-switch-channel').addEventListener('click', () => {
  stopPlayback();
  renderLauncherCards();
  $('studio-view').classList.add('hidden');
  $('launcher-view').classList.remove('hidden');
});

// ==============================================================================
// 3. CHANNEL STUDIO & BRANDING
// ==============================================================================
async function openChannelStudio(channelId) {
  const ch = CHANNELS[channelId] || CHANNELS.jaunpur;
  state.channel = ch;
  state.brand = { display_name: ch.name, watermark: '', logo_url: '', accent: ch.accent };
  state.brandLogoImg = null;
  state.legs = [{
    id: `leg_${Date.now()}`,
    mode: 'road',
    fromName: ch.defaultStart.name, fromLat: ch.defaultStart.lat, fromLng: ch.defaultStart.lng,
    toName: ch.defaultEnd.name, toLat: ch.defaultEnd.lat, toLng: ch.defaultEnd.lng,
    timeLabel: ch.defaultTimeLabel, cost: ch.defaultCost
  }];
  state.hook.title = ch.defaultHook;
  state.hook.grad = ch.hookGrad;
  state.hook.destZoom = Math.max(8, ch.defaultZoom + 1.5);
  state.trip.durationSec = ch.defaultDuration;
  state.trip.cta = ch.defaultEndingCta;
  state.keyframes = [];
  state.stops = [];
  state.layers = {};

  $('launcher-view').classList.add('hidden');
  $('studio-view').classList.remove('hidden');
  await loadChannelBrand(ch);
  applyBrandToUI();
  initOrResetMap(ch);
  renderLegsList();
  renderLayerManager();
  renderStopsList();
  renderKeyframesList();
  await restoreChannelGeoLayers(ch);
  await refreshSavedRoutes();
  await buildAllLegsRoute();
}

function applyBrandToUI() {
  const accent = state.brand.accent || state.channel.accent;
  $('studio-view').style.setProperty('--ch-accent', accent);
  $('active-ch-badge').textContent = `${state.channel.emoji} ${state.brand.display_name || state.channel.name}`;
  $('inp-brand-name').value = state.brand.display_name || '';
  $('inp-brand-watermark').value = state.brand.watermark || '';
  $('inp-brand-accent').value = accent;
  $('inp-hook-on').checked = state.hook.enabled;
  $('inp-hook-title').value = state.hook.title;
  $('inp-hook-grad').value = state.hook.grad;
  $('inp-hook-zoom').value = state.hook.destZoom;
  $('val-hook-zoom').textContent = state.hook.destZoom.toFixed(1);
  $('inp-hook-dur').value = state.hook.durSec;
  $('val-hook-dur').textContent = `${state.hook.durSec.toFixed(1)}s`;
  $('inp-trip-dur').value = state.trip.durationSec;
  $('val-trip-dur').textContent = `${state.trip.durationSec}s`;
  $('inp-cta').value = state.trip.cta;
  $('lbl-cloud-status').textContent = state.supabaseReady ? '☁ Supabase Connected' : '💾 Local Mode';

  if (state.brand.logo_url) {
    const im = new Image();
    im.onload = () => { state.brandLogoImg = im; renderFrame(curSec); };
    im.src = state.brand.logo_url;
  } else {
    state.brandLogoImg = null;
  }
}

async function loadChannelBrand(ch) {
  if (state.supabaseReady) {
    try {
      const r = await fetch(`/api/profile?channel=${encodeURIComponent(ch.id)}`, { credentials: 'include' });
      const d = await r.json();
      if (d.ok && d.profiles?.[0]) {
        Object.assign(state.brand, d.profiles[0]);
        return;
      }
    } catch {}
  }
  const local = await vaultGet(`brand_${ch.id}`);
  if (local) Object.assign(state.brand, local);
}

$('inp-brand-logo').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    state.brand.logo_url = String(reader.result || '');
    applyBrandToUI();
    toast('✓ Logo loaded (Click Save Channel Branding)');
  };
  reader.readAsDataURL(f);
});

$('btn-save-brand').addEventListener('click', async () => {
  state.brand.display_name = $('inp-brand-name').value.trim() || state.channel.name;
  state.brand.watermark = $('inp-brand-watermark').value.trim();
  state.brand.accent = $('inp-brand-accent').value;
  await vaultSet(`brand_${state.channel.id}`, state.brand);
  if (state.supabaseReady) {
    await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ channel: state.channel.id, ...state.brand })
    });
  }
  applyBrandToUI();
  renderFrame(curSec);
  toast('✓ Channel Branding Saved!');
});

// ==============================================================================
// 4. MULTI-LEG JOURNEY BUILDER
// ==============================================================================
function renderLegsList() {
  const wrap = $('legs-list');
  wrap.innerHTML = '';
  state.legs.forEach((leg, idx) => {
    const box = document.createElement('div');
    box.className = 'leg-card';
    box.innerHTML = `
      <div class="row-between">
        <strong class="hint">Leg ${idx + 1}</strong>
        <div class="row">
          <select class="leg-mode" style="width:104px;padding:4px 6px;">
            <option value="road"${leg.mode === 'road' ? ' selected' : ''}>🚗 Car</option>
            <option value="bike"${leg.mode === 'bike' ? ' selected' : ''}>🏍️ Bike</option>
            <option value="bus"${leg.mode === 'bus' ? ' selected' : ''}>🚌 Bus</option>
            <option value="train"${leg.mode === 'train' ? ' selected' : ''}>🚆 Train</option>
            <option value="flight"${leg.mode === 'flight' ? ' selected' : ''}>✈️ Flight</option>
            <option value="heli"${leg.mode === 'heli' ? ' selected' : ''}>🚁 Heli</option>
          </select>
          ${state.legs.length > 1 ? '<button type="button" class="btn-mini btn-del">✕</button>' : ''}
        </div>
      </div>
      <div class="row">
        <input class="leg-from" type="text" value="${leg.fromName}" placeholder="From..." />
        <button type="button" class="btn-mini leg-pick-from" title="Pick Start on Map">📌</button>
      </div>
      <div class="row">
        <input class="leg-to" type="text" value="${leg.toName}" placeholder="To..." />
        <button type="button" class="btn-mini leg-pick-to" title="Pick End on Map">📌</button>
      </div>
      <div class="row">
        <input class="leg-time" type="text" value="${leg.timeLabel || ''}" placeholder="Time (e.g. 1h 20m)" />
        <input class="leg-cost" type="number" value="${leg.cost || 0}" placeholder="Cost" />
      </div>
    `;
    box.querySelector('.leg-mode').addEventListener('change', (e) => { leg.mode = e.target.value; });
    box.querySelector('.leg-from').addEventListener('input', (e) => { leg.fromName = e.target.value; });
    box.querySelector('.leg-to').addEventListener('input', (e) => { leg.toName = e.target.value; });
    box.querySelector('.leg-time').addEventListener('input', (e) => { leg.timeLabel = e.target.value; renderFrame(curSec); });
    box.querySelector('.leg-cost').addEventListener('input', (e) => { leg.cost = Number(e.target.value) || 0; renderFrame(curSec); });
    box.querySelector('.leg-pick-from').addEventListener('click', () => { pickTarget = { type: 'leg_from', idx }; $('pick-banner').textContent = `📌 Leg ${idx + 1} Start क्लिक करें`; $('pick-banner').classList.remove('hidden'); });
    box.querySelector('.leg-pick-to').addEventListener('click', () => { pickTarget = { type: 'leg_to', idx }; $('pick-banner').textContent = `📌 Leg ${idx + 1} End क्लिक करें`; $('pick-banner').classList.remove('hidden'); });
    const del = box.querySelector('.btn-del');
    if (del) del.addEventListener('click', () => { state.legs.splice(idx, 1); renderLegsList(); buildAllLegsRoute(); });
    wrap.appendChild(box);
  });
}

$('btn-add-leg').addEventListener('click', () => {
  const prev = state.legs[state.legs.length - 1];
  state.legs.push({
    id: `leg_${Date.now()}`,
    mode: prev.mode === 'road' ? 'flight' : 'train',
    fromName: prev.toName, fromLat: prev.toLat, fromLng: prev.toLng,
    toName: 'New City', toLat: prev.toLat + 1.0, toLng: prev.toLng - 1.0,
    timeLabel: '1h 30m', cost: 1000
  });
  renderLegsList();
});

async function buildAllLegsRoute() {
  const all = [];
  for (const leg of state.legs) {
    const modeForRouter = (leg.mode === 'flight' || leg.mode === 'heli') ? 'flight' : 'road';
    const coords = await fetchRouteCoords(
      { lat: leg.fromLat, lng: leg.fromLng },
      { lat: leg.toLat, lng: leg.toLng },
      modeForRouter
    );
    leg.coords = coords;
    leg.table = buildRouteTable(coords);
    leg.startFracKm = all.length ? all[all.length - 1].km : 0;
    coords.forEach((c) => all.push(c));
  }
  state.combinedCoords = all;
  state.combinedTable = buildRouteTable(all);
  curSec = 0;
  fitOverview();
  renderFrame(0);
  toast(`✓ Multi-Leg Ready (${Math.round(state.combinedTable.totalKm)} km)`);
}
$('btn-build-route').addEventListener('click', buildAllLegsRoute);

function getActiveLegAt(frac) {
  const kmNow = frac * (state.combinedTable?.totalKm || 1);
  let acc = 0;
  for (const leg of state.legs) {
    const len = leg.table?.totalKm || 0;
    if (kmNow <= acc + len) return leg;
    acc += len;
  }
  return state.legs[state.legs.length - 1];
}

// ==============================================================================
// 5. CAMERA KEYFRAMES
// ==============================================================================
function syncKeyframeTargets() {
  const sel = $('inp-kf-target');
  if (!sel) return;
  sel.innerHTML = '<option value="vehicle">Focus: Vehicle</option>';
  state.stops.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.isPromo ? '📢' : '🚩'} ${s.name}`;
    sel.appendChild(opt);
  });
}

function renderKeyframesList() {
  const wrap = $('kf-list');
  wrap.innerHTML = '';
  state.keyframes.sort((a, b) => a.sec - b.sec).forEach((kf, idx) => {
    const row = document.createElement('div');
    row.className = 'stop-row';
    row.innerHTML = `<span>🎥 ${kf.sec.toFixed(1)}s • ${kf.angle}</span><button type="button" class="btn-mini btn-del">✕</button>`;
    row.querySelector('.btn-del').addEventListener('click', () => { state.keyframes.splice(idx, 1); renderKeyframesList(); });
    wrap.appendChild(row);
  });
}

$('btn-add-kf').addEventListener('click', () => {
  state.keyframes.push({
    id: `kf_${Date.now()}`,
    sec: Number(curSec.toFixed(1)),
    target: $('inp-kf-target').value || 'vehicle',
    angle: $('inp-kf-angle').value || 'driving'
  });
  renderKeyframesList();
  toast(`🎥 Keyframe added at ${curSec.toFixed(1)}s`);
});

// ==============================================================================
// 6. MAP, GEOJSON LAYERS & AI STOPS
// ==============================================================================
function initOrResetMap(ch) {
  if (!map) {
    map = new maplibregl.Map({
      container: 'map',
      style: {
        version: 8,
        sources: { sat: { type: 'raster', tiles: ['https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'], tileSize: 256, maxzoom: 20 } },
        layers: [{ id: 'sat-layer', type: 'raster', source: 'sat' }]
      },
      center: ch.defaultCenter, zoom: ch.defaultZoom, preserveDrawingBuffer: true, attributionControl: false
    });
    map.on('load', () => { resizeCanvas(); reapplyAllGeoLayers(); renderFrame(curSec); });
    map.on('click', (e) => {
      if (!pickTarget) return;
      const { lat, lng } = e.lngLat;
      if (pickTarget?.type === 'leg_from') {
        state.legs[pickTarget.idx].fromLat = lat; state.legs[pickTarget.idx].fromLng = lng;
        renderLegsList(); buildAllLegsRoute();
      } else if (pickTarget?.type === 'leg_to') {
        state.legs[pickTarget.idx].toLat = lat; state.legs[pickTarget.idx].toLng = lng;
        renderLegsList(); buildAllLegsRoute();
      } else if (pickTarget === 'promo' || pickTarget === 'stop') {
        const isPromo = pickTarget === 'promo';
        const nm = window.prompt(isPromo ? '📢 Promo Banner Text:' : '🚩 Stop Name:', isPromo ? '🔥 SPECIAL OFFER' : 'Stop');
        if (nm && nm.trim()) {
          state.stops.push({ id: `s_${Date.now()}`, name: nm.trim(), lat, lng, isPromo });
          renderStopsList(); syncKeyframeTargets(); renderFrame(curSec);
        }
      }
      pickTarget = null;
      $('pick-banner').classList.add('hidden');
    });
    window.addEventListener('resize', () => { resizeCanvas(); renderFrame(curSec); });
  } else {
    map.jumpTo({ center: ch.defaultCenter, zoom: ch.defaultZoom, pitch: 0, bearing: 0 });
    reapplyAllGeoLayers();
  }
}

function resizeCanvas() {
  const frame = $('preview-frame'), cv = $('overlay-canvas');
  if (!frame || !cv) return;
  const r = frame.getBoundingClientRect();
  cv.width = Math.max(360, Math.round(r.width));
  cv.height = Math.max(640, Math.round(r.height));
}

function fitOverview() {
  if (!map || !state.combinedTable) return;
  const b = new maplibregl.LngLatBounds();
  state.combinedTable.coords.forEach((c) => b.extend(c));
  map.fitBounds(b, { padding: { top: 150, bottom: 130, left: 60, right: 60 }, duration: 0, maxZoom: 14 });
}

function renderLayerManager() {
  const wrap = $('geo-slots-list');
  wrap.innerHTML = '';
  state.channel.layerSlots.forEach((slot) => {
    const loaded = Boolean(state.layers[slot.key]);
    const count = loaded ? (state.layers[slot.key].features?.length || 0) : 0;
    const row = document.createElement('div');
    row.className = `geo-slot${loaded ? ' is-loaded' : ''}`;
    row.innerHTML = `
      <div><div class="geo-slot-title">${slot.label}</div><div class="geo-slot-sub">${loaded ? `✓ Loaded (${count})` : slot.desc}</div></div>
      <div class="geo-slot-btns"><label class="btn-mini">📂 Upload<input type="file" accept=".json,.geojson" class="hidden" /></label>${loaded ? '<button type="button" class="btn-mini btn-del">✕</button>' : ''}</div>
    `;
    row.querySelector('input').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const norm = normalizeGeoJson(JSON.parse(await f.text()));
        state.layers[slot.key] = norm;
        await vaultSet(`geo_${state.channel.id}_${slot.key}`, norm);
        applyGeoLayerToMap(map, slot, norm, { colorMode: state.layerColorMode, opacity: state.layerOpacity });
        renderLayerManager();
        toast(`✓ ${slot.label} saved!`);
      } catch (err) { toast(`GeoJSON error: ${err.message}`); }
    });
    const del = row.querySelector('.btn-del');
    if (del) del.addEventListener('click', async () => {
      delete state.layers[slot.key];
      await vaultDel(`geo_${state.channel.id}_${slot.key}`);
      applyGeoLayerToMap(map, slot, null);
      renderLayerManager();
    });
    wrap.appendChild(row);
  });
}

async function restoreChannelGeoLayers(ch) {
  for (const slot of ch.layerSlots) {
    const s = await vaultGet(`geo_${ch.id}_${slot.key}`);
    if (s) state.layers[slot.key] = s;
  }
  renderLayerManager();
  reapplyAllGeoLayers();
}
function reapplyAllGeoLayers(activeId = null) {
  if (!map || !map.isStyleLoaded() || !state.channel) return;
  state.channel.layerSlots.forEach((slot) => {
    applyGeoLayerToMap(map, slot, state.layers[slot.key] || null, { colorMode: state.layerColorMode, opacity: state.layerOpacity, activeId });
  });
}
$('inp-layer-color-mode').addEventListener('change', (e) => { state.layerColorMode = e.target.value; reapplyAllGeoLayers(); });
$('inp-layer-opacity').addEventListener('input', (e) => { state.layerOpacity = Number(e.target.value); $('val-layer-opacity').textContent = `${Math.round(state.layerOpacity * 100)}%`; reapplyAllGeoLayers(); });

$('btn-ai-stops').addEventListener('click', async () => {
  const first = state.legs[0];
  const last = state.legs[state.legs.length - 1];
  const btn = $('btn-ai-stops');
  btn.disabled = true; btn.textContent = '⏳ Fetching...';
  try {
    const r = await fetch('/api/ai-stops', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ mode: $('inp-ai-mode').value, query: $('inp-ai-query').value.trim(), start: first.fromName, end: last.toName })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) { toast(d.error || 'AI error', 3500); return; }
    state.stops.push(...d.stops);
    renderStopsList(); syncKeyframeTargets(); renderFrame(curSec);
    toast(`✨ ${d.stops.length} stops added!`);
  } finally {
    btn.disabled = false; btn.textContent = '✨ Auto-Fetch Stops';
  }
});

$('btn-add-stop').addEventListener('click', () => { pickTarget = 'stop'; $('pick-banner').textContent = '🚩 मैप पर क्लिक करें'; $('pick-banner').classList.remove('hidden'); });
$('btn-add-promo').addEventListener('click', () => { pickTarget = 'promo'; $('pick-banner').textContent = '📢 Promo Banner लगाने के लिए क्लिक करें'; $('pick-banner').classList.remove('hidden'); });
function renderStopsList() {
  const wrap = $('stops-list'); wrap.innerHTML = '';
  if (!state.stops.length) { wrap.innerHTML = '<div class="hint">अभी कोई स्टॉप या बैनर नहीं है।</div>'; return; }
  state.stops.forEach((st, idx) => {
    const row = document.createElement('div'); row.className = 'stop-row';
    row.innerHTML = `<span>${st.isPromo ? '📢' : '🚩'} ${st.name}</span><button type="button" class="btn-mini btn-del">✕</button>`;
    row.querySelector('.btn-del').addEventListener('click', () => { state.stops.splice(idx, 1); renderStopsList(); syncKeyframeTargets(); renderFrame(curSec); });
    wrap.appendChild(row);
  });
}

// ==============================================================================
// 7. RENDER LOOP (HOOK + MULTI-LEG + KEYFRAMES + BRANDING + ENDING)
// ==============================================================================
function renderFrame(sec) {
  const cv = $('overlay-canvas');
  if (!cv || !map || !state.combinedTable) return;
  const ctx = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  ctx.clearRect(0, 0, w, h);

  const hookDur = state.hook.enabled ? state.hook.durSec : 0;
  const total = getTotalSec();
  const s = Math.max(0, Math.min(total, sec));
  $('timecode-badge').textContent = `${fmtSec(s)} / ${fmtSec(total)}`;
  $('scrubber').value = Math.round((s / Math.max(0.1, total)) * 1000);

  const first = state.legs[0], last = state.legs[state.legs.length - 1];
  const accent = state.brand.accent || state.channel.accent;

  if (s < hookDur) {
    const beat1End = hookDur * 0.28, beat2End = hookDur * 0.68;
    const traceProg = s <= beat1End ? 0 : Math.min(1, (s - beat1End) / (beat2End - beat1End));
    const endRev = s < beat2End ? 0 : easeOutBack(Math.min(1, (s - beat2End) / (hookDur - beat2End)));
    if (s >= beat2End) {
      const k = Math.min(1, (s - beat2End) / (hookDur - beat2End));
      map.jumpTo({
        center: [first.fromLng + (last.toLng - first.fromLng) * (0.5 + k * 0.45), first.fromLat + (last.toLat - first.fromLat) * (0.5 + k * 0.45)],
        zoom: state.channel.defaultZoom + (state.hook.destZoom - state.channel.defaultZoom) * k * 0.45,
        pitch: 0
      });
    } else fitOverview();

    const sPt = map.project([first.fromLng, first.fromLat]);
    const ePt = map.project([last.toLng, last.toLat]);
    drawNeonPath(ctx, map, state.combinedTable.coords, traceProg, '#00f0ff');
    drawPinCircle(ctx, sPt.x, sPt.y, 26, first.fromName, '#22c55e', state.startMediaEl, easeOutBack(Math.min(1, s / 0.45)));
    if (endRev > 0.01) drawPinCircle(ctx, ePt.x, ePt.y, 32, last.toName, accent, state.endMediaEl, endRev, state.hook.endBigText);
    drawHookTitle(ctx, w, state.hook.title, state.hook.grad, state.hook.fontSize, Math.min(1, s / 0.35));
    drawChannelBrandBadge(ctx, w, state.brand, state.brandLogoImg, accent);
    return;
  }

  const driveSec = Math.max(0, s - hookDur);
  const frac = Math.min(1, driveSec / Math.max(0.1, state.trip.durationSec));
  const pose = sampleRouteAt(state.combinedTable, frac);
  const activeLeg = getActiveLegAt(frac);
  const isEnd = driveSec >= state.trip.durationSec;

  // Apply latest active Camera Keyframe if present
  let focusLng = pose.lng, focusLat = pose.lat, pitch = 46, bear = pose.bear * 0.25, zoom = Math.max(5.5, state.channel.defaultZoom + 1.1);
  const activeKf = [...state.keyframes].sort((a, b) => a.sec - b.sec).filter((k) => k.sec <= s).pop();
  if (activeKf && !isEnd) {
    if (activeKf.target !== 'vehicle') {
      const targetStop = state.stops.find((st) => st.id === activeKf.target);
      if (targetStop) { focusLng = targetStop.lng; focusLat = targetStop.lat; }
    }
    if (activeKf.angle === 'topdown') pitch = 0;
    else if (activeKf.angle === 'orbit') { pitch = 52; bear = (s * 18) % 360; }
    else if (activeKf.angle === 'zoomin') { pitch = 58; zoom += 1.6; }
  }

  if (isEnd) fitOverview();
  else map.jumpTo({ center: [focusLng, focusLat], zoom, pitch, bearing: bear });

  // Active GeoJSON Zone Highlight
  for (const slot of state.channel.layerSlots) {
    if (slot.kind === 'polygon' && state.layers[slot.key]) {
      const f = findActivePolygonFeature(pose.lng, pose.lat, state.layers[slot.key]);
      if (f && state.activeZoneName !== f.properties._msName) {
        state.activeZoneName = f.properties._msName;
        applyGeoLayerToMap(map, slot, state.layers[slot.key], { colorMode: state.layerColorMode, opacity: state.layerOpacity, activeId: f.properties._msId });
      }
      if (f) break;
    }
  }

  state.stops.forEach((st) => {
    const p = map.project([st.lng, st.lat]);
    if (st.isPromo) drawPromoBanner(ctx, p.x, p.y, st.name, accent);
    else drawPinCircle(ctx, p.x, p.y, 10, st.name, '#38bdf8', null, 0.85);
  });

  drawNeonPath(ctx, map, state.combinedTable.coords, frac, '#00f0ff');
  if (!isEnd) {
    const vp = map.project([pose.lng, pose.lat]);
    drawVehicleBadge(ctx, vp.x, vp.y, activeLeg?.mode || 'road', accent, pose.bear);
    if (state.activeZoneName) drawActiveZoneBadge(ctx, w, state.activeZoneName, accent, 0.95);
  }
  drawLiveHud(ctx, w, { ...state.channel, accent }, pose.km, state.combinedTable.totalKm, getPrimaryTimeLabel(), getTotalCost(), frac);
  drawChannelBrandBadge(ctx, w, state.brand, state.brandLogoImg, accent);

  if (isEnd) {
    drawMinimalEnding(ctx, w, h, { ...state.channel, accent }, state.combinedTable.totalKm, getPrimaryTimeLabel(), getTotalCost(), state.trip.cta, Math.min(1, (driveSec - state.trip.durationSec) / 0.5));
  }
}

function attachMedia(id, key) {
  $(id).addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const url = URL.createObjectURL(f);
    if (f.type.startsWith('video/')) {
      const v = document.createElement('video'); v.src = url; v.muted = true; v.loop = true; v.playsInline = true;
      v.onloadeddata = () => { state[key] = v; renderFrame(curSec); };
    } else {
      const im = new Image(); im.onload = () => { state[key] = im; renderFrame(curSec); }; im.src = url;
    }
  });
}
attachMedia('inp-start-media', 'startMediaEl');
attachMedia('inp-end-media', 'endMediaEl');

function loop(ts) {
  if (!playing) return;
  curSec += Math.min(0.1, (ts - lastFrameTs) / 1000);
  lastFrameTs = ts;
  if (curSec >= getTotalSec()) { curSec = getTotalSec(); renderFrame(curSec); stopPlayback(); return; }
  renderFrame(curSec);
  rafId = requestAnimationFrame(loop);
}
function stopPlayback() { playing = false; cancelAnimationFrame(rafId); $('btn-play').textContent = '▶ Play'; }
$('btn-play').addEventListener('click', () => {
  if (playing) { stopPlayback(); return; }
  if (curSec >= getTotalSec() - 0.1) curSec = 0;
  playing = true; lastFrameTs = performance.now(); $('btn-play').textContent = '❚❚ Pause'; rafId = requestAnimationFrame(loop);
});
$('btn-replay').addEventListener('click', () => { curSec = 0; playing = false; $('btn-play').click(); });
$('scrubber').addEventListener('input', (e) => { stopPlayback(); curSec = (Number(e.target.value) / 1000) * getTotalSec(); renderFrame(curSec); });

// Save / Load routes
async function refreshSavedRoutes() {
  const listEl = $('saved-routes-list'); listEl.innerHTML = '';
  let routes = [];
  if (state.supabaseReady) {
    try { const r = await fetch(`/api/routes?channel=${encodeURIComponent(state.channel.id)}`, { credentials: 'include' }); const d = await r.json(); if (d.ok) routes = d.routes || []; } catch {}
  } else routes = (await vaultGet(`local_routes_${state.channel.id}`)) || [];
  if (!routes.length) { listEl.innerHTML = '<div class="hint">कोई सेव रूट नहीं है।</div>'; return; }
  routes.forEach((row) => {
    const el = document.createElement('div'); el.className = 'stop-row';
    el.innerHTML = `<button type="button" class="link-btn">${row.name}</button><button type="button" class="btn-mini btn-del">✕</button>`;
    el.querySelector('.link-btn').addEventListener('click', () => {
      const p = row.payload || {};
      if (Array.isArray(p.legs) && p.legs.length) state.legs = p.legs;
      if (p.hook) Object.assign(state.hook, p.hook);
      if (p.trip) Object.assign(state.trip, p.trip);
      if (Array.isArray(p.stops)) state.stops = p.stops;
      if (Array.isArray(p.keyframes)) state.keyframes = p.keyframes;
      applyBrandToUI(); renderLegsList(); renderStopsList(); syncKeyframeTargets(); renderKeyframesList(); buildAllLegsRoute();
    });
    el.querySelector('.btn-del').addEventListener('click', async () => {
      if (state.supabaseReady) await fetch(`/api/routes?id=${encodeURIComponent(row.id)}`, { method: 'DELETE', credentials: 'include' });
      else { const c = (await vaultGet(`local_routes_${state.channel.id}`)) || []; await vaultSet(`local_routes_${state.channel.id}`, c.filter((x) => x.id !== row.id)); }
      refreshSavedRoutes();
    });
    listEl.appendChild(el);
  });
}

$('btn-save-route').addEventListener('click', async () => {
  const name = $('inp-save-name').value.trim() || `${state.legs[0].fromName} → ${state.legs[state.legs.length - 1].toName}`;
  const payload = {
    legs: state.legs.map(({ coords, table, ...rest }) => rest),
    hook: state.hook, trip: state.trip, stops: state.stops, keyframes: state.keyframes
  };
  if (state.supabaseReady) {
    const r = await fetch('/api/routes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ channel: state.channel.id, name, summary_meta: { cost: getTotalCost() }, payload })
    });
    const d = await r.json();
    if (d.ok) { toast('☁ Saved to Supabase!'); refreshSavedRoutes(); } else toast(d.error || 'Error');
  } else {
    const c = (await vaultGet(`local_routes_${state.channel.id}`)) || [];
    c.unshift({ id: `loc_${Date.now()}`, name, payload });
    await vaultSet(`local_routes_${state.channel.id}`, c);
    toast('💾 Saved locally!'); refreshSavedRoutes();
  }
});

// MP4 Export
$('btn-export-mp4').addEventListener('click', async () => {
  if (exporting || !state.combinedTable || typeof VideoEncoder === 'undefined' || typeof Mp4Muxer === 'undefined') return;
  stopPlayback(); exporting = true; $('btn-export-mp4').disabled = true;
  const W = 720, H = 1280, fps = 30, totalFrames = Math.round(getTotalSec() * fps);
  const comp = document.createElement('canvas'); comp.width = W; comp.height = H;
  const cc = comp.getContext('2d'), mapCv = map.getCanvas(), ovCv = $('overlay-canvas');
  const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
  const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: console.error });
  enc.configure({ codec: 'avc1.420028', width: W, height: H, bitrate: 8_000_000, framerate: fps });
  for (let i = 0; i <= totalFrames; i++) {
    renderFrame(i / fps);
    await new Promise((r) => setTimeout(r, 25));
    cc.drawImage(mapCv, 0, 0, W, H); cc.drawImage(ovCv, 0, 0, W, H);
    const vf = new VideoFrame(comp, { timestamp: Math.round((i * 1_000_000) / fps), duration: Math.round(1_000_000 / fps) });
    enc.encode(vf, { keyFrame: i % 60 === 0 }); vf.close();
    $('btn-export-mp4').textContent = `Exporting ${Math.round((i / totalFrames) * 100)}%`;
  }
  await enc.flush(); muxer.finalize();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([muxer.target.buffer], { type: 'video/mp4' }));
  a.download = `${state.channel.id}-v5-reel.mp4`; a.click();
  exporting = false; $('btn-export-mp4').disabled = false; $('btn-export-mp4').textContent = '⬇ Export MP4 (9:16)';
  toast('✓ MP4 downloaded!');
});

// Live bindings & tabs
$('inp-hook-on').addEventListener('change', (e) => { state.hook.enabled = e.target.checked; renderFrame(curSec); });
$('inp-hook-title').addEventListener('input', (e) => { state.hook.title = e.target.value; renderFrame(curSec); });
$('inp-hook-grad').addEventListener('change', (e) => { state.hook.grad = e.target.value; renderFrame(curSec); });
$('inp-hook-zoom').addEventListener('input', (e) => { state.hook.destZoom = Number(e.target.value); $('val-hook-zoom').textContent = state.hook.destZoom.toFixed(1); renderFrame(curSec); });
$('inp-hook-dur').addEventListener('input', (e) => { state.hook.durSec = Number(e.target.value); $('val-hook-dur').textContent = `${state.hook.durSec.toFixed(1)}s`; renderFrame(curSec); });
$('inp-end-bigtext').addEventListener('input', (e) => { state.hook.endBigText = e.target.value; renderFrame(curSec); });
$('inp-trip-dur').addEventListener('input', (e) => { state.trip.durationSec = Number(e.target.value); $('val-trip-dur').textContent = `${state.trip.durationSec}s`; renderFrame(curSec); });
$('inp-cta').addEventListener('input', (e) => { state.trip.cta = e.target.value; renderFrame(curSec); });

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `pane-${btn.dataset.tab}`));
  });
});

checkAuthOnBoot();
