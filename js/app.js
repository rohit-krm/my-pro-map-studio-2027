import { JAUNPUR_CONFIG, CHANNEL_PRESETS } from './config.js';
import { INDIA_CITIES } from './indiaCities.js';
import { initAiChat } from './aiChat.js';
import { openPathEditor } from './pathEditor.js';
import { vaultSet, vaultGet, vaultDel } from './vault.js';
import { createGlbEngine } from './glbEngine.js';
import { attachSmartSearch } from './smartSearch.js';
import { createSoundEngine } from './soundEngine.js';
import {
  fetchRouteCoords,
  shapeRoadCoords,
  buildRouteTable,
  buildSpeedCurve,
  mapTimeToDistAndSpeed,
  sampleAtKm,
  sampleRouteAt,
  getLookAheadBearing,
  computeFitZoom,
  findNearestKmOnRoute,
  parseGoogleCoords,
  lerpAngle
} from './routeMath.js';
import {
  drawRadarPin,
  drawNeonLaser,
  drawMiniHookVehicle,
  drawDirectionalSunlight,
  drawLiveClock,
  drawStatChip,
  draw3DRoadsideShop,
  draw3DPromoPin,
  drawCelebrationBurst,
  drawWalkingHuman,
  drawWalkFootpath,
  drawHaltBadge,
  drawCenterHaltClock,
  drawMiniWaypointDot,
  drawPipLayers,
  drawHookTitle,
  drawHighwayStopBoard,
  drawPromoBillboard,
  drawLiveHud,
  drawCustomOverlays,
  drawMinimalEnding,
  drawSleekSUV,
  drawVehicleHeadlights,
  drawTrainCoach,
  drawAirplane,
  parseTimeToMinutes,
  easeOutBack,
  easeInOutCubic
} from './canvasRenderer.js';

const $ = (id) => document.getElementById(id);

const MAP_TILES = {
  esri_hd: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  clean_sat: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  hybrid_sat: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
};

const savedChannelId = (() => {
  try {
    const c = localStorage.getItem('ms_active_channel');
    return (c && CHANNEL_PRESETS[c]) ? c : 'jaunpur';
  } catch { return 'jaunpur'; }
})();
const initChPreset = CHANNEL_PRESETS[savedChannelId] || CHANNEL_PRESETS.jaunpur;

const state = {
  channel: savedChannelId,
  supabaseReady: false,
  journeyId: null,
  journeyName: 'New Journey',
  routeMode: 'road',
  trainCoaches: 5,
  start: { ...JAUNPUR_CONFIG.defaultStart, mediaEl: null, pinSize: 1.0, photoZoom: 1.0 },
  end: { name: '', lat: null, lng: null, mediaEl: null, pinSize: 1.2, bigText: '', photoZoom: 1.0 },
  hook: {
    enabled: true,
    style: 'cinematic_tilt',
    neonColor: '#00f0ff',
    titleOn: true,
    title: JAUNPUR_CONFIG.defaultHook,
    boxStyle: 'frosted_glass',
    grad: 'blue_gold',
    customColorOn: false,
    customColor: '#facc15',
    fontSize: 30,
    yPct: 8,
    autoFit: true,
    overviewZoom: 9.8,
    durSec: 2.6
  },
  hud: {
    enabled: true,
    showTitle: true,
    title: JAUNPUR_CONFIG.defaultStart.name,
    titleColor: '#facc15',
    titleFontSize: 16,
    showTime: false,
    showCost: false,
    showBg: true,
    yPct: 3
  },
  overlays: [],
  pips: [],
  trip: {
    durationSec: 22,
    speedKmh: 120,
    glideSec: 0.55,
    endHoldSec: 3.5,
    timeLabel: '1h 15m',
    stageZoom: 14.2,
    stageTilt: 48,
    carOffsetPct: 62,
    roadWidth: 1.0,
    soundMode: 'auto',
    vehSize: 1.2,
    animSpeed: 1.0,
    cameraMode: 'smooth_follow',
    variant: 'suv',
    modelAssetSlug: '',
    flightColor: '#00f0ff',
    roadPatternSlug: 'road-highway-dark',
    roadLightsOn: false,
    roadLightStyle: 'wedding_colorful',
    roadLightGap: 64,
    roadLightScale: 1.15,
    headlightMode: 'auto',
    convoyCount: 1,
    convoyGap: 1.4,
    leadCarDecor: false,
    turnCurvePct: 25,
    roadSmoothPct: 0,
    customCoords: null,
    showLabels: false,
    labelFilter: 'popular_cities',
    labelStyle: 'upright',
    labelSize: 1.0,
    cost: 180,
    cta: JAUNPUR_CONFIG.defaultEndingCta
  },
  camera: {
    mode: 'smooth_follow',
    driveZoom: 14.2,
    driveTilt: 50,
    carOffsetPct: 62,
    physicsOn: true,
    dynamicZoom: true,
    soundOn: true,
    bgmMode: 'auto'
  },
  clock: { enabled: true, startTime: '06:30', style: 'both', scale: 1.0, sunlightOn: true, xPct: 83, yPct: 29 },
  costChip: { enabled: true, xPct: 82, yPct: 58, fontSize: 16, color: '#facc15', showBg: true },
  kmChip: { enabled: false, xPct: 18, yPct: 58, fontSize: 16, color: '#38bdf8', showBg: true },
  legs: [],
  outro: { enabled: true, style: 'pop_zoom_neon', fx: 'confetti', showNeon: true, showSummary: true, showKm: true, showTime: true, showCost: true, customSummary: '', yPct: 84 },
  shops: [],
  keyframes: [],
  vehicle: { customType: null, customImg: null, size: 1.2, rotOffset: 0, animSpeed: 1.0 },
  brand: {
    display_name: 'Jaunpur Ki Life',
    logo_url: '',
    mode: 'logo_text',
    size: 44,
    opacity: 0.92,
    xPct: 24,
    yPct: 88,
    accent: '#38bdf8'
  },
  brandLogoImg: null,
  mapStyle: 'clean_sat', // Google HD Satellite (lyrs=s, maxzoom 20) default!
  map3d: { skyOn: true, buildingsOn: true },
  pickShowLabels: false,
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

// Exact Old-App Exponential Smoothing State
let smoothBearing = 0;
let smoothAngle = 0;
let smoothWorldYaw = 0;
let smoothZoom = state.camera.driveZoom;
let smoothTilt = state.camera.driveTilt;
let wheelSteer = 0;

let lastLogoRect = null;
let lastHudRect = null;
let lastOutroRect = null;
let draggingOutro = false;
let lastOverlayRects = [];
let lastPipRects = [];
let draggingPipId = null;
let lastClockRect = null;
let lastCostRect = null;
let lastKmRect = null;
let draggingClock = false;
let draggingCost = false;
let draggingKm = false;
let pickLegIndex = -1;
let pickShopIndex = -1;
let draggingHud = false;
let draggingOverlayId = null;
let isDirty = false;
let pickStopIndex = -1;
function markDirty() { isDirty = true; scheduleAutoSave(); }
let logicalW = 360;
let logicalH = 640;

window.addEventListener('beforeunload', (e) => {
  if (!isDirty) return;
  e.preventDefault();
  e.returnValue = 'Changes you made may not be saved. Are you sure you want to leave?';
  return e.returnValue;
});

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

function hasValidEnd() {
  return Boolean(state.end && state.end.lat !== null && state.end.lng !== null && state.end.lat !== '' && state.end.lng !== '' && Number.isFinite(Number(state.end.lat)) && Number.isFinite(Number(state.end.lng)));
}
function getHookDur() { return state.hook.enabled ? state.hook.durSec : 0; }

function parseStartClockMinutes(str) {
  const parts = String(str || '06:30').split(':');
  const hh = parseInt(parts[0], 10) || 6;
  const mm = parseInt(parts[1], 10) || 30;
  return hh * 60 + mm;
}

// Helpers: Numeric minutes <-> human label ('1h 15m')
function toSafeMins(val, fallback = 60) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  const s = String(val ?? '').trim();
  if (!s) return fallback;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.max(1, Math.round(Number(s)));
  const parsed = parseTimeToMinutes(s);
  return (Number.isFinite(parsed) && parsed > 0) ? Math.round(parsed) : fallback;
}

function formatMinutesHuman(totalMins) {
  const m = Math.max(1, Math.round(Number(totalMins) || 0));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h <= 0) return `${r}m`;
  if (r === 0) return `${h}h`;
  return `${h}h ${r}m`;
}

// Helper: Format total minutes into 24h HH:MM for <input type="time">
function formatMinutesToHHMM(totalMins) {
  const m = ((Math.round(Number(totalMins) || 0) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

// Compute per-stage clock schedule (Stage 1 + Extra Stages) for 2-Way Smart Time Sync
function computeStageClockSchedule() {
  const baseStart = parseStartClockMinutes(state.clock.startTime);
  const s1Real = toSafeMins(state.trip.timeLabel, 75);
  const sched = [{ startMins: baseStart, realMins: s1Real, endMins: baseStart + s1Real, haltMins: 0 }];
  let cursor = baseStart + s1Real;
  for (const lg of (state.legs || [])) {
    const hMins = Math.max(0, Number(lg.haltMins) || 0);
    const stStart = cursor + hMins;
    const rMins = toSafeMins(lg.realTime, 30);
    const stEnd = stStart + rMins;
    sched.push({ startMins: stStart, realMins: rMins, endMins: stEnd, haltMins: hMins });
    cursor = stEnd;
  }
  return sched;
}

let hudTitleManuallyEdited = false;
function syncAutoHudTitle() {
  if (hudTitleManuallyEdited) return;
  const endObj = getFinalDestination();
  const sName = (state.start?.name || 'Start').trim();
  const eName = (endObj?.name || 'End').trim();
  state.hud.title = `${sName} → ${eName}`;
  if ($('inp-hud-title')) $('inp-hud-title').value = state.hud.title;
}

// Compute effective timeline including 3D Sponsor Shop Orbit pauses!
function shouldTriggerStageHalt(lg) {
  if (!lg) return false;
  return (Number(lg.haltMins) > 0) || (lg.haltEffect && lg.haltEffect !== 'clock_spin');
}
function getHaltPauseTotalSec() {
  return (state.legs || []).reduce((acc, lg) => acc + (shouldTriggerStageHalt(lg) ? 2.0 : 0), 0);
}

function getTotalStagesDriveSec() {
  const segs = state.legSegments;
  if (Array.isArray(segs) && segs.length) {
    return Math.max(0.5, segs.reduce((acc, sg, idx) => acc + Math.max(1, Number(idx === 0 ? state.trip.durationSec : sg.durSec) || 12), 0));
  }
  const s1 = Math.max(1, Number(state.trip.durationSec) || 22);
  const extra = (state.legs || []).reduce((acc, lg) => acc + Math.max(3, Number(lg.durSec) || 12), 0);
  return s1 + extra;
}

function getDriveTimeForKm(targetKm) {
  const segs = state.legSegments;
  if (!Array.isArray(segs) || !segs.length) {
    const totalKm = Math.max(0.01, state.routeTable?.totalKm || 1);
    return Math.max(0, Math.min(1, targetKm / totalKm)) * Math.max(1, Number(state.trip.durationSec) || 22);
  }
  let tAcc = 0;
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i];
    const dur = Math.max(1, Number(i === 0 ? state.trip.durationSec : sg.durSec) || 12);
    if (targetKm <= sg.kmEnd + 0.001 || i === segs.length - 1) {
      const span = Math.max(0.0001, sg.kmEnd - sg.kmStart);
      const frac = Math.max(0, Math.min(1, (targetKm - sg.kmStart) / span));
      return tAcc + frac * dur;
    }
    tAcc += dur;
  }
  return tAcc;
}

function mapStageDriveTimeToKmAndSpeed(driveT) {
  const totalKm = Math.max(0.001, state.routeTable?.totalKm || 1);
  const segs = state.legSegments;
  if (!Array.isArray(segs) || !segs.length) {
    const baseDur = Math.max(0.1, Number(state.trip.durationSec) || 22);
    const u = Math.max(0, Math.min(1, driveT / baseDur));
    return { km: u * totalKm, distFrac: u, speedFactor: 1.0, activeSeg: null };
  }
  let tAcc = 0;
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i];
    const dur = Math.max(1, Number(i === 0 ? state.trip.durationSec : sg.durSec) || 12);
    if (driveT <= tAcc + dur + 0.0001 || i === segs.length - 1) {
      const localT = Math.max(0, Math.min(dur, driveT - tAcc));
      const u = localT / dur;
      // Smooth 1.2s easeIn acceleration + 1.2s easeOut braking on EVERY stage!
      let segFrac = u;
      let speedFactor = 1.0;
      if (dur >= 3) {
        const rampSec = Math.min(1.2, dur * 0.28);
        const a = rampSec / dur; // normalized accel/brake fraction
        const vCruise = 1 / (1 - a); // exact area-preserving cruise speed so u=1 -> segFrac=1
        if (u < a) {
          const k = u / a;
          segFrac = 0.5 * vCruise * a * k * k;
          speedFactor = Math.max(0.2, k);
        } else if (u > 1 - a) {
          const rem = (1 - u) / a;
          segFrac = 1 - 0.5 * vCruise * a * rem * rem;
          speedFactor = Math.max(0.2, rem);
        } else {
          segFrac = 0.5 * vCruise * a + vCruise * (u - a);
          speedFactor = 1.0;
        }
      }
      const km = sg.kmStart + (sg.kmEnd - sg.kmStart) * Math.max(0, Math.min(1, segFrac));
      return {
        km,
        distFrac: Math.max(0, Math.min(1, km / totalKm)),
        speedFactor,
        activeSeg: sg,
        localT,
        stageDur: dur
      };
    }
    tAcc += dur;
  }
  const lastSeg = segs[segs.length - 1];
  return { km: totalKm, distFrac: 1, speedFactor: 1.0, activeSeg: lastSeg, localT: lastSeg?.durSec || 12, stageDur: lastSeg?.durSec || 12 };
}

function getSponsorOrbitTotalSec() {
  const shopSec = (state.shops || []).reduce((acc, sh) => acc + (sh.enabled !== false && sh.orbitZoom ? Math.max(1.5, Math.min(2.5, sh.orbitSec || 2.0)) : 0), 0);
  return shopSec + getHaltPauseTotalSec();
}

function resolveDriveWithSponsorOrbits(rawDriveSec) {
  const totalDriveDur = getTotalStagesDriveSec();
  const events = [];

  (state.shops || [])
    .filter((sh) => sh.enabled !== false && sh.orbitZoom && Number.isFinite(sh.km))
    .forEach((sh) => {
      const tDrive = Math.max(0.05, Math.min(totalDriveDur - 0.05, getDriveTimeForKm(sh.km)));
      events.push({
        kind: 'shop',
        driveT: tDrive,
        dur: Math.max(1.5, Math.min(2.5, sh.orbitSec || 2.0)),
        shop: sh
      });
    });

  const segs = state.legSegments || [];
  let stageTAcc = 0;
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i];
    if (i > 0) {
      const lgObj = state.legs[i - 1];
      if (shouldTriggerStageHalt(lgObj)) {
        const prevSeg = segs[i - 1];
        events.push({
          kind: 'halt',
          driveT: stageTAcc,
          dur: 2.0,
          stageIdx: i,
          haltMins: Number(sg.haltMins) || 0,
          effect: (lgObj?.haltEffect) || 'clock_spin',
          placeName: sg.startPt?.name || `Stage ${i + 1}`,
          prevMode: prevSeg?.mode || state.routeMode,
          nextMode: sg.mode || 'road',
          fromClockMins: Number.isFinite(prevSeg?.clockEndMins) ? prevSeg.clockEndMins : null,
          toClockMins: Number.isFinite(sg.clockStartMins) ? sg.clockStartMins : null
        });
      }
    }
    stageTAcc += Math.max(1, Number(i === 0 ? state.trip.durationSec : sg.durSec) || 12);
  }

  events.sort((a, b) => a.driveT - b.driveT);

  const elapsed = Math.max(0, rawDriveSec);
  let pausedBefore = 0;
  for (const ev of events) {
    const arriveT = ev.driveT + pausedBefore;
    if (elapsed >= arriveT && elapsed <= arriveT + ev.dur) {
      if (ev.kind === 'shop') {
        return {
          driveT: ev.driveT,
          orbitShop: ev.shop,
          orbitProg: (elapsed - arriveT) / ev.dur,
          haltEvent: null
        };
      }
      return {
        driveT: ev.driveT,
        orbitShop: null,
        orbitProg: 0,
        haltEvent: {
          stageIdx: ev.stageIdx,
          haltMins: ev.haltMins,
          effect: ev.effect,
          prog: (elapsed - arriveT) / ev.dur,
          placeName: ev.placeName,
          prevMode: ev.prevMode,
          nextMode: ev.nextMode,
          fromClockMins: ev.fromClockMins,
          toClockMins: ev.toClockMins
        }
      };
    }
    if (elapsed > arriveT + ev.dur) pausedBefore += ev.dur;
  }

  return {
    driveT: Math.max(0, Math.min(totalDriveDur, elapsed - pausedBefore)),
    orbitShop: null,
    orbitProg: 0,
    haltEvent: null
  };
}

function getOutroHoldSec() {
  return state.outro?.enabled === false ? 0.35 : Math.max(3.5, Number(state.trip.endHoldSec) || 3.5);
}
function getTotalSec() {
  return getHookDur() + (state.hook.enabled ? state.trip.glideSec : 0) + getTotalStagesDriveSec() + getSponsorOrbitTotalSec() + getOutroHoldSec();
}
function fmtSec(s) { return `${Math.max(0, Number(s) || 0).toFixed(1)}s`; }

// Smart 9:16 Bounding-Box Auto-Fit (supports 10 km road up to 2,500+ km flights, minZoom = 2.0!)
function computeSmartRouteFit(viewportW = 360, viewportH = 640) {
  const finalEnd = getFinalDestination();
  const pts = (state.routeTable?.coords && state.routeTable.coords.length >= 2)
    ? state.routeTable.coords
    : [[state.start.lng, state.start.lat], [finalEnd.lng, finalEnd.lat]];

  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const pt of pts) {
    const lng = Number(pt[0]), lat = Number(pt[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  [state.start, finalEnd].forEach((p) => {
    if (!p) return;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
  });

  if (!Number.isFinite(minLng)) {
    return { centerLng: state.start.lng, centerLat: state.start.lat, fitZ: 10.0 };
  }

  const mapEl = map && typeof map.getContainer === 'function' ? map.getContainer() : null;
  const mapW = (mapEl && mapEl.clientWidth > 40) ? mapEl.clientWidth : viewportW;
  const mapH = (mapEl && mapEl.clientHeight > 40) ? mapEl.clientHeight : viewportH;
  const usableW = Math.max(80, mapW * 0.56); // 22% left + 22% right safe margin for pins & labels
  const usableH = Math.max(120, mapH * 0.50); // generous top/bottom safe margin for HUD & Outro card
  const mercY = (latDeg) => {
    const cl = Math.max(-85, Math.min(85, latDeg));
    const r = (cl * Math.PI) / 180;
    return Math.log(Math.tan(Math.PI / 4 + r / 2));
  };

  const dLng = Math.max(0.012, maxLng - minLng);
  const dMercY = Math.max(0.00025, Math.abs(mercY(maxLat) - mercY(minLat)));
  const zLng = Math.log2((usableW * 360) / (dLng * 512));
  const zLat = Math.log2((usableH * 2 * Math.PI) / (dMercY * 512));
  const fitZ = Math.max(2.0, Math.min(13.2, Number(Math.min(zLng, zLat).toFixed(2))));

  // Slight vertical shift so route sits cleanly between Top HUD (22%) and Bottom Outro Card (26%)
  const latSpan = maxLat - minLat;
  const centerLng = (minLng + maxLng) / 2;
  const centerLat = (minLat + maxLat) / 2 - latSpan * 0.03;
  return { centerLng, centerLat, fitZ };
}
function refreshSpeedProfile() {
  if (!state.routeTable) return;
  state.routeTable.speedProfile = buildSpeedCurve(state.routeTable, state.trip.durationSec, {
    slowStart: state.camera.physicsOn,
    pickupSec: 1.5,
    turnSlow: state.camera.physicsOn
  });
}


// ==============================================================================
// 1. SUPABASE EMAIL/PASSWORD AUTH GATE & ADMIN USER APPROVAL PANEL
// ==============================================================================
let authMode = 'login'; // 'login' | 'register'

function setAuthMode(mode) {
  authMode = mode === 'register' ? 'register' : 'login';
  $('tab-auth-login')?.classList.toggle('active', authMode === 'login');
  $('tab-auth-register')?.classList.toggle('active', authMode === 'register');
  $('auth-fullname')?.classList.toggle('hidden', authMode !== 'register');
  if ($('auth-fullname')) $('auth-fullname').required = (authMode === 'register');
  if ($('auth-submit')) $('auth-submit').textContent = authMode === 'register' ? 'Submit Access Request →' : 'Sign In →';
  if ($('auth-subtitle')) {
    $('auth-subtitle').textContent = authMode === 'register'
      ? 'Request creator access — Admin approval ke baad aap sign in kar sakenge.'
      : 'Sign in with your approved creator account or request access.';
  }
  $('auth-err')?.classList.add('hidden');
  $('auth-ok')?.classList.add('hidden');
}

$('tab-auth-login')?.addEventListener('click', () => setAuthMode('login'));
$('tab-auth-register')?.addEventListener('click', () => setAuthMode('register'));

function applyUserPermissions(user) {
  state.currentUser = user || null;
  const isAdmin = user?.role === 'admin';
  $('btn-home-admin-users')?.classList.toggle('hidden', !isAdmin);
  $('btn-studio-admin-users')?.classList.toggle('hidden', !isAdmin);

  const allowed = isAdmin
    ? ['jaunpur', 'up', 'bharat', 'routemath']
    : (Array.isArray(user?.allowed_channels) && user.allowed_channels.length ? user.allowed_channels : ['jaunpur']);

  ['sel-home-channel', 'sel-studio-channel'].forEach((selId) => {
    const sel = $(selId);
    if (!sel) return;
    Array.from(sel.options).forEach((opt) => {
      const ok = allowed.includes(opt.value);
      opt.hidden = !ok;
      opt.disabled = !ok;
    });
  });

  if (!allowed.includes(state.channel)) {
    state.channel = allowed[0];
    try { localStorage.setItem('ms_active_channel', state.channel); } catch {}
  }
  if (typeof syncChannelUI === 'function') syncChannelUI();
  renderDrawerChannels();
  if ($('drawer-user-info')) {
    $('drawer-user-info').textContent = user ? `${user.full_name || user.email} (${user.role})` : 'Creator';
  }
  $('btn-drawer-admin-users')?.classList.toggle('hidden', !isAdmin);
  $('btn-drawer-assets')?.classList.toggle('hidden', !isAdmin);
  $('btn-objects-upload')?.classList.toggle('hidden', !isAdmin);
  $('btn-ai-prompt-gear')?.classList.toggle('hidden', !isAdmin);
  $('btn-drawer-ai-prompt')?.classList.toggle('hidden', !isAdmin);
}

// ==============================================================================
// v2 SPRINT 4: SHORT JOURNEY IDs, CLEAN URL ROUTING & LEFT (☰) DRAWER
// ==============================================================================
const VALID_CHANNELS = ['jaunpur', 'up', 'bharat', 'routemath'];

function getShortJourneyId(id) {
  if (!id) return '';
  return String(id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toLowerCase();
}

function parseUrlRoute() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  const first = (parts[0] || '').toLowerCase();
  const channel = VALID_CHANNELS.includes(first) ? first : null;
  const shortId = channel && parts[1] ? parts[1].toLowerCase() : null;
  return { channel, shortId };
}

function updateBrowserUrl(channel, shortId = null, replace = false) {
  const ch = VALID_CHANNELS.includes(channel) ? channel : (state.channel || 'jaunpur');
  const nextPath = shortId ? `/${ch}/${encodeURIComponent(shortId)}` : `/${ch}`;
  if (window.location.pathname === nextPath) return;
  try {
    if (replace) window.history.replaceState({ channel: ch, shortId }, '', nextPath);
    else window.history.pushState({ channel: ch, shortId }, '', nextPath);
  } catch {}
}

function openNavDrawer() {
  renderDrawerChannels();
  $('nav-drawer-backdrop')?.classList.remove('hidden');
}

function closeNavDrawer() {
  $('nav-drawer-backdrop')?.classList.add('hidden');
}

function renderDrawerChannels() {
  const list = $('drawer-channels-list');
  if (!list) return;
  const user = state.currentUser;
  const isAdmin = user?.role === 'admin';
  const allowed = isAdmin
    ? VALID_CHANNELS
    : (Array.isArray(user?.allowed_channels) && user.allowed_channels.length ? user.allowed_channels : ['jaunpur']);

  const meta = {
    jaunpur: '🟠 Jaunpur Ki Life',
    up: '🔵 UP Ki Life',
    bharat: '🟢 Bharat Ki Life',
    routemath: '🟣 Route Math'
  };
  list.innerHTML = '';
  allowed.forEach((chId) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `drawer-item ${state.channel === chId ? 'active' : ''}`;
    btn.innerHTML = `<span class="ms-ico">tv</span> ${meta[chId] || chId}`;
    btn.addEventListener('click', async () => {
      closeNavDrawer();
      await switchChannel(chId);
      updateBrowserUrl(chId, null);
    });
    list.appendChild(btn);
  });
}

function setMobileStudioMode(mode = 'edit') {
  const shell = $('studio-view');
  if (!shell) return;
  const isPreview = mode === 'preview';
  shell.classList.toggle('mob-mode-edit', !isPreview);
  shell.classList.toggle('mob-mode-preview', isPreview);
  $('btn-mob-edit')?.classList.toggle('active', !isPreview);
  $('btn-mob-preview')?.classList.toggle('active', isPreview);
  if (isPreview) {
    const syncMob = () => { if (map) map.resize(); resizeCanvas(); renderFrame(curSec, true, 0.033); };
    setTimeout(syncMob, 40);
    setTimeout(syncMob, 160);
  }
}

$('btn-home-menu')?.addEventListener('click', openNavDrawer);
$('btn-studio-menu')?.addEventListener('click', openNavDrawer);
$('btn-drawer-close')?.addEventListener('click', closeNavDrawer);
$('nav-drawer-backdrop')?.addEventListener('click', (e) => {
  if (e.target === $('nav-drawer-backdrop')) closeNavDrawer();
});
$('btn-drawer-home')?.addEventListener('click', () => {
  closeNavDrawer();
  if ($('studio-view') && !$('studio-view').classList.contains('hidden')) {
    autoSaveCurrentJourney();
  }
  showHomeView();
  updateBrowserUrl(state.channel, null);
});
$('btn-drawer-new')?.addEventListener('click', () => {
  closeNavDrawer();
  $('btn-new-journey')?.click();
});
$('btn-drawer-admin-users')?.addEventListener('click', () => {
  closeNavDrawer();
  openAdminUsersModal();
});
$('btn-drawer-logout')?.addEventListener('click', () => {
  closeNavDrawer();
  performLogout();
});

// ==============================================================================
// SPRINT B: IN-APP SUPABASE ASSETS & ROAD PATTERN MANAGER
// ==============================================================================
window.STUDIO_ASSETS = [];
let adminAssetsList = [];
let activeAssetFilter = 'all';

async function loadStudioAssets() {
  try {
    const r = await fetch('/api/assets', { credentials: 'include' });
    const d = await r.json();
    if (r.ok && d.ok && Array.isArray(d.assets)) {
      window.STUDIO_ASSETS = d.assets;
      // Refresh Stage 1 & Stage 2+ headers, DB .glb model dropdowns & patterns live
      syncStage1Accordion();
      const s1ModeNow = state.routeMode || 'road';
      state.trip.variant = populateVariantSelect($('sel-s1-variant'), s1ModeNow, state.trip.modelAssetSlug || state.trip.variant) || getDefaultVariant(s1ModeNow);
      if ($('sel-s1-pattern')) {
        state.trip.roadPatternSlug = populateRoadPatternSelect($('sel-s1-pattern'), s1ModeNow, state.trip.roadPatternSlug);
      }
      if (typeof autoHydrateStageDbGlbs === 'function') autoHydrateStageDbGlbs();
      if (typeof renderLegsList === 'function') renderLegsList();
    }
  } catch {}
}

function getHeaderModeIconHtml(mode = 'road') {
  const fallbacks = { road: 'directions_car', bike: 'two_wheeler', train: 'train', flight: 'flight', walk: 'directions_walk', baraat: 'celebration' };
  const active = (window.STUDIO_ASSETS || []).find(
    (a) => a.is_active !== false && a.placement === 'header' && a.mode === mode && a.asset_type === 'material_icon' && a.icon_value
  );
  const ico = active?.icon_value || fallbacks[mode] || 'directions_car';
  return `<span class="ms-ico stage-hdr-ico">${ico}</span>`;
}

function getTrainDbAssetBySlug(slug) {
  if (!slug) return null;
  return (window.STUDIO_ASSETS || []).find(
    (a) => a.is_active !== false && a.placement === 'on_road' && a.mode === 'train' && a.slug === slug
  ) || null;
}

// ==============================================================================
// SPRINT C: DYNAMIC ROAD PATTERNS + BARAAT STANDING LIGHTS + CONVOY HELPERS
// ==============================================================================
const FALLBACK_ROAD_PATTERNS = [
  {
    slug: 'road-highway-dark',
    name: 'Dark Highway',
    mode: 'road',
    config: { roadColor: '#111827', shoulderColor: '#f8fafc', dashColor: '#ffffff', width: 1.0, lights: false }
  },
  {
    slug: 'road-village-kacchi',
    name: 'Village Kacchi Road',
    mode: 'road',
    config: { roadColor: '#785a3a', shoulderColor: '#a68a64', dashColor: '#d6c3a5', width: 0.92, lights: false }
  },
  {
    slug: 'road-baraat-royal',
    name: 'Royal Baraat Lights',
    mode: 'baraat',
    config: {
      roadColor: '#1e1b4b',
      shoulderColor: '#facc15',
      dashColor: '#fde047',
      width: 1.12,
      lights: true,
      lightSpacingM: 28,
      lightColors: ['#ff2e63', '#facc15', '#00f0ff', '#22c55e', '#a855f7']
    }
  },
  {
    slug: 'rail-express-track',
    name: 'Express Rail Track',
    mode: 'train',
    config: { roadColor: '#1e293b', sleeperColor: '#e2e8f0', railColor: '#f1f5f9', width: 1.0 }
  }
];

function getRoadPatternOptionsForMode(mode = 'road') {
  const isTrain = mode === 'train';
  const dbRows = (window.STUDIO_ASSETS || [])
    .filter((a) => a.is_active !== false && a.placement === 'road_pattern')
    .filter((a) => isTrain ? (a.mode === 'train') : (a.mode === 'road' || a.mode === 'baraat' || a.mode === 'general'))
    .map((a) => ({ slug: a.slug, name: a.name || a.slug, mode: a.mode, config: (a.config && typeof a.config === 'object') ? a.config : {} }));

  const fallbacks = FALLBACK_ROAD_PATTERNS.filter((f) => isTrain ? f.mode === 'train' : f.mode !== 'train');
  const seen = new Set(dbRows.map((x) => x.slug));
  return [...dbRows, ...fallbacks.filter((f) => !seen.has(f.slug))];
}

function getDefaultRoadPatternSlug(mode = 'road') {
  return mode === 'train' ? 'rail-express-track' : 'road-highway-dark';
}

function getRoadPatternBySlug(slug, mode = 'road') {
  const opts = getRoadPatternOptionsForMode(mode);
  return opts.find((p) => p.slug === slug) || opts[0] || FALLBACK_ROAD_PATTERNS[0];
}

function populateRoadPatternSelect(selEl, mode, currentSlug) {
  if (!selEl) return currentSlug;
  const opts = getRoadPatternOptionsForMode(mode);
  const valid = opts.some((o) => o.slug === currentSlug) ? currentSlug : opts[0].slug;
  selEl.innerHTML = opts.map((o) => `<option value="${o.slug}" ${o.slug === valid ? 'selected' : ''}>${o.name}</option>`).join('');
  selEl.value = valid;
  return valid;
}

let lastAppliedPatternSig = '';
function applyStageRoadPattern(patternObj, roadWidthScale = 1.0) {
  if (!map || !map.isStyleLoaded()) return;
  const cfg = (patternObj && typeof patternObj.config === 'object') ? patternObj.config : {};
  const wScale = Math.max(0.6, Math.min(2.2, (Number(roadWidthScale) || 1.0) * (Number(cfg.width) || 1.0)));
  const roadColor = cfg.roadColor || '#111827';
  const shoulderColor = cfg.shoulderColor || '#f8fafc';
  const dashColor = cfg.dashColor || '#ffffff';
  const sleeperColor = cfg.sleeperColor || '#e2e8f0';
  const railColor = cfg.railColor || '#f1f5f9';
  const sig = `${roadColor}|${shoulderColor}|${dashColor}|${sleeperColor}|${railColor}|${wScale.toFixed(2)}`;
  if (lastAppliedPatternSig === sig) return;
  lastAppliedPatternSig = sig;

  const paintUpdates = [
    ['ms-road-asphalt', 'line-color', roadColor],
    ['ms-road-casing', 'line-color', shoulderColor],
    ['ms-road-dash', 'line-color', dashColor],
    ['ms-rail-ballast', 'line-color', roadColor === '#111827' ? '#1e293b' : roadColor],
    ['ms-rail-ties', 'line-color', sleeperColor],
    ['ms-rail-steel-outer', 'line-color', railColor]
  ];
  for (const [lid, prop, val] of paintUpdates) {
    if (map.getLayer(lid)) {
      try { map.setPaintProperty(lid, prop, val); } catch {}
    }
  }
  applyRoadWidthScale(wScale);
}

function drawRoadsideBaraatLights(ctx, w, h, km, activeSeg, patternCfg, sec, roadWidthScale = 1.0) {
  if (!state.routeTable || !activeSeg) return;
  const spacingM = Math.max(28, Math.min(90, Number(patternCfg?.lightSpacingM) || 28));
  const stepKm = spacingM / 1000;
  const colors = (Array.isArray(patternCfg?.lightColors) && patternCfg.lightColors.length)
    ? patternCfg.lightColors
    : ['#ff2e63', '#facc15', '#00f0ff', '#22c55e', '#a855f7'];

  // Persistent lights: ZERO rear cutoff! Stay lit from segStart all the way to km + 1.35 km (only cull off-screen)
  const segStart = Number(activeSeg.kmStart) || 0;
  const segEnd = Number(activeSeg.kmEnd) || state.routeTable.totalKm;
  const winStart = segStart;
  const winEnd = Math.min(segEnd, km + 1.35);
  if (winEnd <= winStart) return;

  const firstIdx = Math.ceil(winStart / stepKm);
  const lastIdx = Math.floor(winEnd / stepKm);
  const maxVisiblePoles = 130;
  let drawnPoles = 0;
  const shoulderPx = 13 * Math.max(0.7, Math.min(1.8, roadWidthScale));

  ctx.save();
  // Fixed world spacing (no dynamic stride -> zero jumping/blinking); iterate from ahead backward so near poles always draw first
  for (let i = lastIdx; i >= firstIdx; i--) {
    if (drawnPoles >= maxVisiblePoles) break;
    const pKm = i * stepKm;
    const p0 = sampleAtKm(state.routeTable, pKm);
    const p1 = sampleAtKm(state.routeTable, Math.min(state.routeTable.totalKm, pKm + 0.025));
    if (!p0 || !p1) continue;
    const s0 = projectToVirtual([p0.lng, p0.lat]);
    if (s0.x < -24 || s0.x > w + 24 || s0.y < -24 || s0.y > h + 24) continue;
    drawnPoles++;
    const s1 = projectToVirtual([p1.lng, p1.lat]);
    const dx = s1.x - s0.x;
    const dy = s1.y - s0.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    for (const side of [-1, 1]) {
      const bx = s0.x + nx * shoulderPx * side;
      const by = s0.y + ny * shoulderPx * side;
      const col = colors[Math.abs(i + (side > 0 ? 2 : 0)) % colors.length];
      const twinkle = 0.72 + 0.28 * Math.sin(sec * 7.5 + i * 1.3 + side);
      const poleH = 13;

      // Vertical dark standing pole
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx, by - poleH);
      ctx.stroke();

      // Festive glowing bulb on top of pole
      ctx.save();
      ctx.globalAlpha = twinkle;
      ctx.shadowColor = col;
      ctx.shadowBlur = 14;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(bx, by - poleH, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(bx, by - poleH, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

function setAssetsModalTab(tab = 'list') {
  const isAdd = tab === 'add';
  $('tab-assets-list')?.classList.toggle('active', !isAdd);
  $('tab-assets-add')?.classList.toggle('active', isAdd);
  $('pane-assets-list')?.classList.toggle('hidden', isAdd);
  $('pane-assets-add')?.classList.toggle('hidden', !isAdd);
}

function syncAssetAddFields() {
  const mode = $('ast-mode')?.value || 'road';
  const typ = $('ast-type')?.value || 'glb';
  $('wrap-ast-coaches')?.classList.toggle('hidden', mode !== 'train');
  $('wrap-ast-file')?.classList.toggle('hidden', !['glb', 'png', 'svg'].includes(typ));
  $('wrap-ast-icon')?.classList.toggle('hidden', typ !== 'material_icon');
  $('wrap-ast-json')?.classList.toggle('hidden', typ !== 'pattern_json');
}

function renderAdminAssetsList() {
  const body = $('assets-list-body');
  if (!body) return;
  const rows = (adminAssetsList || []).filter((a) => activeAssetFilter === 'all' || a.placement === activeAssetFilter);
  if (!rows.length) {
    body.innerHTML = '<div class="hint" style="padding:18px;text-align:center;">No assets in this category yet.</div>';
    return;
  }
  body.innerHTML = '';
  rows.forEach((a) => {
    const row = document.createElement('div');
    row.className = 'asset-row';
    let thumbHtml = '<span class="ms-ico">deployed_code</span>';
    if (a.asset_type === 'material_icon' && a.icon_value) {
      thumbHtml = `<span class="ms-ico" style="font-size:22px;">${a.icon_value}</span>`;
    } else if ((a.asset_type === 'png' || a.asset_type === 'svg') && a.file_url) {
      thumbHtml = `<img src="${a.file_url}" alt="${a.name || ''}" />`;
    } else if (a.asset_type === 'pattern_json') {
      thumbHtml = '<span class="ms-ico">data_object</span>';
    }
    row.innerHTML = `
      <div class="asset-thumb">${thumbHtml}</div>
      <div class="asset-info">
        <div class="asset-name">${a.name || a.slug}</div>
        <div class="asset-badges">
          <span class="ast-badge ast-badge-accent">${a.placement}</span>
          <span class="ast-badge">${a.mode}</span>
          <span class="ast-badge">${a.asset_type}</span>
          ${a.coach_count ? `<span class="ast-badge ast-badge-accent">${a.coach_count} Coaches</span>` : ''}
        </div>
      </div>
      <label class="ast-switch" title="Toggle Active">
        <input type="checkbox" data-act="toggle" ${a.is_active !== false ? 'checked' : ''} />
        <span class="ast-slider"></span>
      </label>
      <button type="button" class="btn-xs btn-danger" data-act="del" title="Delete Asset"><span class="ms-ico">delete</span></button>
    `;

    row.querySelector('[data-act="toggle"]')?.addEventListener('change', async (e) => {
      const nextActive = Boolean(e.target.checked);
      e.target.disabled = true;
      try {
        const pr = await fetch('/api/assets', {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ id: a.id, is_active: nextActive })
        });
        const pd = await pr.json();
        if (!pr.ok || !pd.ok) {
          e.target.checked = !nextActive;
          toast(pd.error || 'Update failed', 4000);
          return;
        }
        a.is_active = nextActive;
        await loadStudioAssets();
        toast(`${a.name} ${nextActive ? 'enabled' : 'disabled'}`);
      } catch (err) {
        e.target.checked = !nextActive;
        toast(err?.message || 'Network error', 4000);
      } finally {
        e.target.disabled = false;
      }
    });

    row.querySelector('[data-act="del"]')?.addEventListener('click', async () => {
      if (!window.confirm(`Delete asset "${a.name || a.slug}" permanently?`)) return;
      try {
        const dr = await fetch(`/api/assets?id=${encodeURIComponent(a.id)}`, { method: 'DELETE', credentials: 'include' });
        const dd = await dr.json();
        if (!dr.ok || !dd.ok) { toast(dd.error || 'Delete failed', 4000); return; }
        toast(`🗑 Deleted "${a.name}"`);
        await fetchAdminAssets();
        await loadStudioAssets();
      } catch (err) {
        toast(err?.message || 'Delete error', 4000);
      }
    });

    body.appendChild(row);
  });
}

async function fetchAdminAssets() {
  const body = $('assets-list-body');
  if (body) body.innerHTML = '<div class="hint" style="padding:18px;text-align:center;">⏳ Loading assets...</div>';
  try {
    const r = await fetch('/api/assets?all=1', { credentials: 'include' });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      if (body) body.innerHTML = `<div class="auth-err" style="margin:8px;">${d.error || 'Failed to load assets'}</div>`;
      return;
    }
    adminAssetsList = d.assets || [];
    renderAdminAssetsList();
  } catch (err) {
    if (body) body.innerHTML = `<div class="auth-err" style="margin:8px;">${err?.message || 'Network error'}</div>`;
  }
}

function openAssetsModal() {
  $('assets-modal')?.classList.remove('hidden');
  setAssetsModalTab('list');
  syncAssetAddFields();
  fetchAdminAssets();
}

function closeAssetsModal() {
  $('assets-modal')?.classList.add('hidden');
}

$('btn-drawer-assets')?.addEventListener('click', () => {
  closeNavDrawer();
  openAssetsModal();
});
$('btn-assets-close')?.addEventListener('click', closeAssetsModal);
$('btn-assets-refresh')?.addEventListener('click', fetchAdminAssets);
$('assets-modal')?.addEventListener('click', (e) => { if (e.target === $('assets-modal')) closeAssetsModal(); });
$('tab-assets-list')?.addEventListener('click', () => setAssetsModalTab('list'));
$('tab-assets-add')?.addEventListener('click', () => { setAssetsModalTab('add'); syncAssetAddFields(); });

document.querySelectorAll('.af-pill[data-af]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.af-pill[data-af]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeAssetFilter = btn.dataset.af || 'all';
    renderAdminAssetsList();
  });
});

// ==============================================================================
// 3D OBJECTS GALLERY MODAL (Live 3/4 Isometric Previews + 1-Click Use on Map)
// ==============================================================================
let activeObjFilter = 'all';

const BUILTIN_OBJECTS_CATALOG = [
  { id: 'vande_bharat', name: 'Vande Bharat', mode: 'train', source: 'builtin', thumbKey: 'vande_bharat', defaultCoaches: 5 },
  { id: 'express', name: 'IRCTC LHB Express', mode: 'train', source: 'builtin', thumbKey: 'express', defaultCoaches: 5 },
  { id: 'metro', name: 'Urban Metro', mode: 'train', source: 'builtin', thumbKey: 'metro', defaultCoaches: 4 },
  { id: 'suv', name: '3D SUV', mode: 'road', source: 'builtin', thumbKey: 'suv' },
  { id: 'sedan', name: '3D Sedan', mode: 'road', source: 'builtin', thumbKey: 'sedan' },
  { id: 'auto', name: '3D Auto', mode: 'road', source: 'builtin', thumbKey: 'auto' },
  { id: 'bike', name: '3D Bike', mode: 'bike', source: 'builtin', thumbKey: 'bike' },
  { id: 'airliner', name: '3D Airliner', mode: 'flight', source: 'builtin', thumbKey: 'airliner' },
  { id: 'helicopter', name: '3D Helicopter', mode: 'flight', source: 'builtin', thumbKey: 'helicopter' }
];

function getObjectsGalleryItems() {
  const dbRows = (window.STUDIO_ASSETS || [])
    .filter((a) => a.is_active !== false && a.placement === 'on_road')
    .map((a) => {
      const m = a.mode === 'train' ? 'train' : (a.mode === 'flight' ? 'flight' : 'road');
      const hasUrl = Boolean(a.asset_type === 'glb' && a.file_url && String(a.file_url).trim().startsWith('http'));
      const fallbackThumb = m === 'train'
        ? (/vande/i.test(a.slug || a.name) ? 'vande_bharat' : /metro/i.test(a.slug || a.name) ? 'metro' : 'express')
        : (m === 'flight' ? 'airliner' : 'suv');
      return {
        id: a.slug,
        name: a.name || a.slug,
        mode: m,
        source: 'db',
        fileUrl: hasUrl ? a.file_url : '',
        thumbKey: hasUrl ? a.file_url : fallbackThumb,
        defaultCoaches: Math.max(2, Math.min(8, Number(a.coach_count) || 5))
      };
    });
  return [...BUILTIN_OBJECTS_CATALOG, ...dbRows];
}

async function applyObjectToActiveStage(item, chosenCoaches = 5) {
  const targetStageIdx = openStageIdx >= 1 && state.legs?.[openStageIdx - 1] ? openStageIdx : 0;
  const targetMode = item.mode || 'road';

  if (targetStageIdx === 0) {
    const modeChanged = state.routeMode !== targetMode;
    state.routeMode = targetMode;
    if (targetMode === 'train') {
      state.trainCoaches = Math.max(2, Math.min(12, Number(chosenCoaches) || 5));
      if ($('inp-train-coaches')) $('inp-train-coaches').value = state.trainCoaches;
      if ($('val-train-coaches')) $('val-train-coaches').textContent = String(state.trainCoaches);
    }
    if (targetMode === 'flight' && (Number(state.trip.stageZoom) || 14.2) > 9.0) {
      state.trip.stageZoom = 6.0;
    }
    state.trip.variant = item.id;
    state.trip.modelAssetSlug = (item.source === 'db' && item.fileUrl) ? item.id : '';
    if (targetMode === 'road' || targetMode === 'train') {
      state.trip.roadPatternSlug = getDefaultRoadPatternSlug(targetMode);
    }
    if (state.legSegments?.[0]) {
      state.legSegments[0].mode = targetMode;
      state.legSegments[0].variant = item.id;
      state.legSegments[0].modelAssetSlug = state.trip.modelAssetSlug;
      if (targetMode === 'train') state.legSegments[0].trainCoaches = state.trainCoaches;
    }
    syncInputs();
    await applyStageModelSelection('s1', item.id, targetMode, $('s1-glb-spinner'));
    markDirty();
    if (modeChanged) await rebuildRoute();
    else renderFrame(curSec, true, 0.033);
    toast(`✓ Stage 1 updated: ${item.name}`);
  } else {
    const lg = state.legs[targetStageIdx - 1];
    const modeChanged = (lg.mode || 'road') !== targetMode;
    lg.mode = targetMode;
    lg.variant = item.id;
    lg.modelAssetSlug = (item.source === 'db' && item.fileUrl) ? item.id : '';
    if (targetMode === 'train') {
      lg.trainCoaches = Math.max(2, Math.min(12, Number(chosenCoaches) || 5));
    }
    if (targetMode === 'flight' && (!lg.stageZoom || lg.stageZoom > 9.0)) {
      lg.stageZoom = 6.0;
    }
    if (targetMode === 'road' || targetMode === 'train') {
      lg.roadPatternSlug = getDefaultRoadPatternSlug(targetMode);
    }
    if (state.legSegments?.[targetStageIdx]) {
      state.legSegments[targetStageIdx].mode = targetMode;
      state.legSegments[targetStageIdx].variant = item.id;
      state.legSegments[targetStageIdx].modelAssetSlug = lg.modelAssetSlug;
      if (targetMode === 'train') state.legSegments[targetStageIdx].trainCoaches = lg.trainCoaches;
    }
    await applyStageModelSelection(lg.id, item.id, targetMode);
    renderLegsList();
    markDirty();
    if (modeChanged) await rebuildRoute();
    else renderFrame(curSec, true, 0.033);
    toast(`✓ Stage ${targetStageIdx + 1} updated: ${item.name}`);
  }

  closeObjectsModal();
  if ($('studio-view')?.classList.contains('hidden')) {
    openStudioView();
    updateBrowserUrl(state.channel, getShortJourneyId(state.journeyId), true);
  }
}

function renderObjectsGallery() {
  const grid = $('objects-grid');
  if (!grid) return;
  const allItems = getObjectsGalleryItems();
  const filtered = allItems.filter((it) => {
    if (activeObjFilter === 'all') return true;
    if (activeObjFilter === 'custom') return it.source === 'db';
    return it.mode === activeObjFilter;
  });

  grid.innerHTML = '';
  if (!filtered.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:28px 12px;color:#94a3b8;font-size:12.5px;">No objects in this category yet.</div>';
    return;
  }

  const modeLabels = { train: 'Train', road: 'Car', flight: 'Flight' };
  filtered.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'obj-card';
    const isTrain = item.mode === 'train';
    const defC = item.defaultCoaches || 5;
    card.innerHTML = `
      <div class="obj-thumb-wrap">
        <span class="glb-spinner" data-role="thumb-spin"></span>
        <img class="hidden" alt="${item.name}" />
      </div>
      <div class="obj-card-body">
        <div class="obj-card-title" title="${item.name}">${item.name}</div>
        <div class="obj-badges">
          <span class="obj-badge obj-badge-mode">${modeLabels[item.mode] || 'Car'}</span>
          <span class="obj-badge ${item.source === 'db' ? 'obj-badge-db' : 'obj-badge-builtin'}">${item.source === 'db' ? 'DB' : 'Built-in'}</span>
        </div>
        <div class="obj-card-foot">
          ${isTrain ? `
            <select class="obj-coach-sel" title="Coaches">
              ${[2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}" ${n === defC ? 'selected' : ''}>${n} C</option>`).join('')}
            </select>` : ''}
          <button type="button" class="obj-use-btn">Use</button>
        </div>
      </div>
    `;
    const imgEl = card.querySelector('img');
    const spinEl = card.querySelector('[data-role="thumb-spin"]');
    glbEngine.renderPreviewThumb(item.thumbKey).then((dataUrl) => {
      if (spinEl) spinEl.classList.add('hidden');
      if (dataUrl && imgEl) {
        imgEl.src = dataUrl;
        imgEl.classList.remove('hidden');
      }
    });

    card.querySelector('.obj-use-btn')?.addEventListener('click', () => {
      const cSel = card.querySelector('.obj-coach-sel');
      const coachesVal = cSel ? Number(cSel.value) || defC : defC;
      applyObjectToActiveStage(item, coachesVal);
    });
    grid.appendChild(card);
  });
}

function openObjectsModal() {
  $('objects-modal')?.classList.remove('hidden');
  renderObjectsGallery();
}

function closeObjectsModal() {
  $('objects-modal')?.classList.add('hidden');
}

$('btn-drawer-objects')?.addEventListener('click', () => {
  closeNavDrawer();
  openObjectsModal();
});
$('btn-objects-close')?.addEventListener('click', closeObjectsModal);
$('objects-modal')?.addEventListener('click', (e) => { if (e.target === $('objects-modal')) closeObjectsModal(); });
$('btn-objects-upload')?.addEventListener('click', () => {
  closeObjectsModal();
  openAssetsModal();
  setAssetsModalTab('add');
  syncAssetAddFields();
});
document.querySelectorAll('.obj-fpill[data-of]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.obj-fpill[data-of]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeObjFilter = btn.dataset.of || 'all';
    renderObjectsGallery();
  });
});

let astSlugEdited = false;
$('ast-name')?.addEventListener('input', (e) => {
  if (!astSlugEdited && $('ast-slug')) {
    $('ast-slug').value = e.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  }
});
$('ast-slug')?.addEventListener('input', () => { astSlugEdited = Boolean($('ast-slug')?.value.trim()); });
$('ast-mode')?.addEventListener('change', syncAssetAddFields);
$('ast-type')?.addEventListener('change', syncAssetAddFields);
$('ast-icon-val')?.addEventListener('input', (e) => {
  if ($('ast-icon-preview')) $('ast-icon-preview').textContent = e.target.value.trim() || 'help';
});

$('asset-add-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const saveBtn = $('btn-asset-save');
  const statusEl = $('ast-upload-status');
  const name = $('ast-name')?.value.trim() || '';
  const slug = $('ast-slug')?.value.trim() || '';
  const placement = $('ast-placement')?.value || 'on_road';
  const mode = $('ast-mode')?.value || 'road';
  const asset_type = $('ast-type')?.value || 'glb';
  const coach_count = mode === 'train' ? ($('ast-coaches')?.value || null) : null;

  if (!name) { toast('Asset name required'); return; }

  let file_url = null;
  let icon_value = null;
  let config = {};

  if (asset_type === 'material_icon') {
    icon_value = $('ast-icon-val')?.value.trim() || '';
    if (!icon_value) { toast('Material Icon name required'); return; }
  } else if (asset_type === 'pattern_json') {
    const rawJson = $('ast-json-val')?.value.trim() || '{}';
    try {
      config = JSON.parse(rawJson);
      if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Must be JSON object');
    } catch (err) {
      toast(`Invalid Pattern JSON: ${err.message}`, 4000);
      return;
    }
  }

  saveBtn.disabled = true;
  saveBtn.textContent = '⏳ Saving...';
  try {
    // Direct Signed Upload to Supabase Storage for glb/png/svg (bypasses Vercel 4.5MB limit!)
    if (['glb', 'png', 'svg'].includes(asset_type)) {
      const f = $('ast-file')?.files?.[0];
      if (f) {
        if (statusEl) { statusEl.textContent = `⏳ Signing upload for ${f.name}...`; statusEl.classList.remove('hidden'); }
        const sRes = await fetch('/api/assets', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ action: 'sign-upload', filename: f.name, contentType: f.type || 'application/octet-stream', folder: `${placement}-${mode}` })
        });
        const sData = await sRes.json();
        if (!sRes.ok || !sData.ok || !sData.signedUrl) {
          throw new Error(sData.error || 'Could not sign upload URL');
        }
        if (statusEl) statusEl.textContent = `⬆️ Uploading ${(f.size / (1024 * 1024)).toFixed(2)} MB directly to storage...`;
        const putRes = await fetch(sData.signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': f.type || 'application/octet-stream', 'x-upsert': 'true' },
          body: f
        });
        if (!putRes.ok) {
          throw new Error(`Storage upload failed (HTTP ${putRes.status})`);
        }
        file_url = sData.publicUrl;
      }
    }

    if (statusEl) { statusEl.textContent = '💾 Saving asset record...'; statusEl.classList.remove('hidden'); }
    const cRes = await fetch('/api/assets', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ action: 'create', name, slug, placement, mode, asset_type, coach_count, file_url, icon_value, config })
    });
    const cData = await cRes.json();
    if (!cRes.ok || !cData.ok) {
      throw new Error(cData.error || 'Failed to save asset');
    }

    $('asset-add-form')?.reset();
    astSlugEdited = false;
    statusEl?.classList.add('hidden');
    toast(`✓ Asset "${name}" saved!`);
    await fetchAdminAssets();
    await loadStudioAssets();
    setAssetsModalTab('list');
  } catch (err) {
    toast(`Asset Error: ${err?.message || 'Save failed'}`, 5000);
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = 'Save Asset';
  }
});
$('btn-mob-edit')?.addEventListener('click', () => setMobileStudioMode('edit'));
$('btn-mob-preview')?.addEventListener('click', () => setMobileStudioMode('preview'));

let isInitialBoot = true;

async function checkAuthOnBoot() {
  try {
    const r = await fetch('/api/auth', { credentials: 'include' });
    const d = await r.json();
    state.supabaseReady = Boolean(d.supabaseConfigured);
    if (d.authenticated) {
      applyUserPermissions(d.user);
      await bootStudio();
      $('boot-loader')?.classList.add('hidden');
      isInitialBoot = false;
      return;
    }
    if (!d.configured) {
      $('auth-err').textContent = 'Supabase ENV (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) Vercel me set karein.';
      $('auth-err').classList.remove('hidden');
    }
    $('auth-gate').classList.remove('hidden');
    $('boot-loader')?.classList.add('hidden');
    isInitialBoot = false;
  } catch {
    $('auth-gate').classList.remove('hidden');
    $('boot-loader')?.classList.add('hidden');
    isInitialBoot = false;
  }
}

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('auth-submit').disabled = true;
  $('auth-err').classList.add('hidden');
  $('auth-ok')?.classList.add('hidden');
  try {
    const payload = authMode === 'register'
      ? {
          action: 'register',
          full_name: $('auth-fullname')?.value.trim() || '',
          email: $('auth-email')?.value.trim() || '',
          password: $('auth-password')?.value || ''
        }
      : {
          action: 'login',
          email: $('auth-email')?.value.trim() || '',
          password: $('auth-password')?.value || ''
        };

    const r = await fetch('/api/auth', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify(payload)
    });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      $('auth-err').textContent = d.error || 'Authentication failed';
      $('auth-err').classList.remove('hidden');
      return;
    }
    if (authMode === 'register') {
      if ($('auth-ok')) {
        $('auth-ok').textContent = d.message || 'Request submitted! Wait for Admin approval.';
        $('auth-ok').classList.remove('hidden');
      }
      if ($('auth-password')) $('auth-password').value = '';
      return;
    }
    $('auth-password').value = '';
    applyUserPermissions(d.user);
    bootStudio();
  } catch (err) {
    $('auth-err').textContent = err?.message || 'Network error';
    $('auth-err').classList.remove('hidden');
  } finally {
    $('auth-submit').disabled = false;
  }
});

async function performLogout() {
  try {
    await fetch('/api/auth', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ action: 'logout' })
    });
  } catch {}
  location.reload();
}

$('btn-logout').addEventListener('click', performLogout);

// Admin Approval Modal Logic
const ADMIN_CHANNELS = [
  { id: 'jaunpur', label: 'Jaunpur' },
  { id: 'up', label: 'UP' },
  { id: 'bharat', label: 'Bharat' },
  { id: 'routemath', label: 'RouteMath' }
];

async function loadAdminUsers() {
  const body = $('admin-users-body');
  if (!body) return;
  body.innerHTML = '<div class="hint" style="padding:16px;text-align:center;">⏳ Loading users...</div>';
  try {
    const r = await fetch('/api/admin-users', { credentials: 'include' });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      body.innerHTML = `<div class="auth-err" style="margin:8px;">${d.error || 'Failed to load users'}</div>`;
      return;
    }
    const users = d.users || [];
    if (!users.length) {
      body.innerHTML = '<div class="hint" style="padding:16px;text-align:center;">No users found.</div>';
      return;
    }
    body.innerHTML = `
      <table class="admin-table">
        <thead>
          <tr>
            <th>Name &amp; Email</th>
            <th>Status</th>
            <th>Role</th>
            <th>Allowed Channels</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    `;
    const tbody = body.querySelector('tbody');
    users.forEach((u) => {
      const isSelf = state.currentUser && state.currentUser.id === u.id;
      const isAdminRow = u.role === 'admin';
      const allowed = Array.isArray(u.allowed_channels) ? u.allowed_channels : ['jaunpur'];
      const stCls = u.status === 'approved' ? 'st-approved' : (u.status === 'blocked' ? 'st-blocked' : 'st-pending');
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>
          <div style="font-weight:700;color:#f8fafc;">${u.full_name || 'Creator'}${isSelf ? ' <span style="font-size:10px;color:#38bdf8;">(You)</span>' : ''}</div>
          <div style="font-size:11px;color:#94a3b8;">${u.email}</div>
        </td>
        <td><span class="st-badge ${stCls}">${u.status || 'pending'}</span></td>
        <td>
          <select data-act="role" style="padding:3px 6px;font-size:11px;" ${isSelf ? 'disabled' : ''}>
            <option value="user" ${u.role !== 'admin' ? 'selected' : ''}>User</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
          </select>
        </td>
        <td>
          <div class="ch-checks">
            ${ADMIN_CHANNELS.map((c) => `
              <label class="ch-chk-lbl">
                <input type="checkbox" data-ch="${c.id}" ${(isAdminRow || allowed.includes(c.id)) ? 'checked' : ''} ${isAdminRow ? 'disabled' : ''} />
                ${c.label}
              </label>
            `).join('')}
          </div>
        </td>
        <td>
          <div class="jt-actions">
            ${u.status !== 'approved' ? '<button type="button" class="btn-primary" data-act="approve" style="width:auto;padding:4px 8px;font-size:11px;">✓ Approve</button>' : ''}
            ${(!isSelf && u.status !== 'blocked') ? '<button type="button" class="btn-xs" data-act="block" title="Block User">Block</button>' : ''}
            ${(!isSelf && !isAdminRow) ? '<button type="button" class="btn-xs btn-danger" data-act="delete" title="Delete User"><span class="ms-ico">delete</span></button>' : ''}
          </div>
        </td>
      `;

      const patchUser = async (patchBody, msg) => {
        const pr = await fetch('/api/admin-users', {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ id: u.id, ...patchBody })
        });
        const pd = await pr.json();
        if (!pr.ok || !pd.ok) { toast(pd.error || 'Update failed', 4000); return; }
        toast(msg);
        loadAdminUsers();
      };

      tr.querySelector('[data-act="approve"]')?.addEventListener('click', () => patchUser({ status: 'approved' }, `✓ Approved ${u.email}`));
      tr.querySelector('[data-act="block"]')?.addEventListener('click', () => patchUser({ status: 'blocked' }, `Blocked ${u.email}`));
      tr.querySelector('[data-act="role"]')?.addEventListener('change', (ev) => patchUser({ role: ev.target.value }, `Role updated for ${u.email}`));
      tr.querySelectorAll('input[data-ch]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const picked = Array.from(tr.querySelectorAll('input[data-ch]:checked')).map((el) => el.dataset.ch);
          patchUser({ allowed_channels: picked.length ? picked : ['jaunpur'] }, `Channels updated for ${u.email}`);
        });
      });
      tr.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
        if (!window.confirm(`Delete user "${u.email}"?`)) return;
        const dr = await fetch(`/api/admin-users?id=${encodeURIComponent(u.id)}`, { method: 'DELETE', credentials: 'include' });
        const dd = await dr.json();
        if (!dr.ok || !dd.ok) { toast(dd.error || 'Delete failed', 4000); return; }
        toast(`🗑 Deleted ${u.email}`);
        loadAdminUsers();
      });

      tbody.appendChild(tr);
    });
  } catch (err) {
    body.innerHTML = `<div class="auth-err" style="margin:8px;">${err?.message || 'Error loading users'}</div>`;
  }
}

function openAdminUsersModal() {
  $('admin-users-modal')?.classList.remove('hidden');
  loadAdminUsers();
}
function closeAdminUsersModal() {
  $('admin-users-modal')?.classList.add('hidden');
}

$('btn-home-admin-users')?.addEventListener('click', openAdminUsersModal);
$('btn-studio-admin-users')?.addEventListener('click', openAdminUsersModal);
$('btn-admin-refresh')?.addEventListener('click', loadAdminUsers);
$('btn-admin-close')?.addEventListener('click', closeAdminUsersModal);
$('admin-users-modal')?.addEventListener('click', (e) => {
  if (e.target === $('admin-users-modal')) closeAdminUsersModal();
});

// ==============================================================================
// 2. BOOT PRO FUSION STUDIO v5
// ==============================================================================
async function bootStudio() {
  $('auth-gate').classList.add('hidden');
  $('studio-view').classList.remove('hidden');
  $('lbl-cloud-status').textContent = state.supabaseReady ? '☁ Supabase Connected' : '💾 Local Mode';

  await loadStudioAssets();
  await restoreSavedVehicle();
  syncInputs();
  renderStopsList();
  renderKeyframes();
  initMap();
  wireSmartSearches();
  try { await refreshSavedRoutes(); } catch {}
  try { await rebuildRoute(); } catch (e) { toast('Route init error: ' + e.message, 4000); }
  if (typeof applyWizardStep === 'function') applyWizardStep(0);
  const urlRoute = parseUrlRoute();
  const isAdmin = state.currentUser?.role === 'admin';
  const allowed = isAdmin
    ? VALID_CHANNELS
    : (Array.isArray(state.currentUser?.allowed_channels) && state.currentUser.allowed_channels.length ? state.currentUser.allowed_channels : ['jaunpur']);

  if (urlRoute.channel && allowed.includes(urlRoute.channel)) {
    state.channel = urlRoute.channel;
    try { localStorage.setItem('ms_active_channel', state.channel); } catch {}
    syncChannelUI();
    renderDrawerChannels();
  }

  if (urlRoute.shortId) {
    await loadHomeJourneys(true);
    const cached = journeysCache.get(state.channel) || [];
    const match = cached.find((rt) => getShortJourneyId(rt.id) === urlRoute.shortId || String(rt.id) === urlRoute.shortId);
    if (match) {
      state.journeyPriority = match?.summary_meta?.priority || 'normal';
      hydrateJourneyPayload(match.payload, match.id, match.name);
      openStudioView();
      syncInputs();
      renderStopsList();
      renderShopsList();
      renderLegsList();
      renderOverlaysList();
      renderKeyframes();
      await rebuildRoute();
      renderMultiTrackTimeline();
      updateBrowserUrl(state.channel, getShortJourneyId(match.id), true);
      return;
    }
  }
  showHomeView();
  updateBrowserUrl(state.channel, null, true);
}

window.addEventListener('popstate', async () => {
  if (!state.currentUser) return;
  const r = parseUrlRoute();
  if (r.channel && r.channel !== state.channel) {
    await switchChannel(r.channel);
  }
  if (r.shortId) {
    const list = journeysCache.get(state.channel) || [];
    const match = list.find((rt) => getShortJourneyId(rt.id) === r.shortId || String(rt.id) === r.shortId);
    if (match) {
      hydrateJourneyPayload(match.payload, match.id, match.name);
      openStudioView();
      syncInputs(); renderLegsList(); renderStopsList(); renderShopsList();
      await rebuildRoute();
      return;
    }
  }
  showHomeView();
});

function syncQuickToggles() {
  if ($('qt-hud')) $('qt-hud').checked = state.hud.enabled !== false;
  if ($('qt-clock')) $('qt-clock').checked = state.clock.enabled !== false;
  if ($('qt-cost')) $('qt-cost').checked = state.costChip.enabled !== false;
  if ($('qt-km')) $('qt-km').checked = Boolean(state.kmChip.enabled);
  if ($('qt-hook-title')) $('qt-hook-title').checked = state.hook.titleOn !== false;
  if ($('qt-outro-summary')) {
    const hasSummaryItems = state.outro.showKm !== false || state.outro.showTime !== false || state.outro.showCost !== false || Boolean(state.outro.customSummary);
    $('qt-outro-summary').checked = state.outro.showSummary !== false && hasSummaryItems;
  }
  if ($('qt-stops')) $('qt-stops').checked = state.stopsVisible !== false;

  const qtLights = $('qt-lights');
  const qtLightsPill = $('qt-lights-pill');
  if (qtLights) {
    const activeLeg = (typeof openStageIdx === 'number' && openStageIdx >= 1 && state.legs?.[openStageIdx - 1])
      ? state.legs[openStageIdx - 1]
      : null;
    const activeMode = activeLeg ? (activeLeg.mode || 'road') : (state.routeMode || 'road');
    const supportsLights = activeMode === 'road' || activeMode === 'bike';
    qtLights.disabled = !supportsLights;
    qtLights.checked = supportsLights && Boolean(activeLeg ? activeLeg.roadLightsOn : state.trip.roadLightsOn);
    qtLightsPill?.classList.toggle('is-disabled', !supportsLights);
  }
}

function syncInputs() {
  $('inp-start-search').value = state.start.name;
  $('inp-start-label').value = state.start.name;
  $('inp-start-coords').value = `${state.start.lat.toFixed(5)}, ${state.start.lng.toFixed(5)}`;
  $('inp-start-pin-size').value = state.start.pinSize;
  $('val-start-pin-size').textContent = `${state.start.pinSize.toFixed(1)}x`;

  const validEndNow = hasValidEnd();
  $('inp-end-search').value = state.end?.name || '';
  $('inp-end-label').value = state.end?.name || '';
  $('inp-end-coords').value = validEndNow ? `${Number(state.end.lat).toFixed(5)}, ${Number(state.end.lng).toFixed(5)}` : '';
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
  $('val-trip-dur').textContent = `${state.trip.durationSec}s`; syncStage1Accordion(); renderLegsList();
  $('inp-time-label').value = toSafeMins(state.trip.timeLabel, 75);
  if ($('inp-s1-zoom')) {
    const z1 = Number(state.trip.stageZoom) || 14.2;
    $('inp-s1-zoom').value = z1;
    if ($('val-s1-zoom')) $('val-s1-zoom').textContent = z1.toFixed(1);
  }
  if ($('inp-s1-tilt')) {
    const t1 = Number.isFinite(Number(state.trip.stageTilt)) ? Number(state.trip.stageTilt) : 48;
    $('inp-s1-tilt').value = t1;
    if ($('val-s1-tilt')) $('val-s1-tilt').textContent = `${Math.round(t1)}°`;
  }
  if ($('inp-s1-carpos')) {
    const cp1 = Number.isFinite(Number(state.trip.carOffsetPct)) ? Number(state.trip.carOffsetPct) : (Number(state.camera.carOffsetPct) || 62);
    $('inp-s1-carpos').value = cp1;
    if ($('val-s1-carpos')) $('val-s1-carpos').textContent = `${Math.round(cp1)}%`;
  }
  if ($('inp-s1-roadw')) {
    const rw1 = Number(state.trip.roadWidth) || 1.0;
    $('inp-s1-roadw').value = rw1;
    if ($('val-s1-roadw')) $('val-s1-roadw').textContent = `${rw1.toFixed(2).replace(/\.00$/, '.0')}x`;
  }
  if ($('inp-s1-vehsize')) {
    const vs1 = Number(state.trip.vehSize) || Number(state.vehicle.size) || 1.2;
    $('inp-s1-vehsize').value = vs1;
    if ($('val-s1-vehsize')) $('val-s1-vehsize').textContent = `${vs1.toFixed(2).replace(/\.00$/, '.0')}x`;
  }
  if ($('sel-s1-cammode')) $('sel-s1-cammode').value = state.trip.cameraMode || state.camera.mode || 'smooth_follow';
  if ($('chk-s1-labels')) $('chk-s1-labels').checked = Boolean(state.trip.showLabels);
  $('wrap-s1-label-opts')?.classList.toggle('hidden', !state.trip.showLabels);
  if ($('sel-s1-labelfilter')) $('sel-s1-labelfilter').value = state.trip.labelFilter || 'popular_cities';
  if ($('sel-s1-labelstyle')) $('sel-s1-labelstyle').value = state.trip.labelStyle || 'upright';
  if ($('inp-s1-labelsize')) {
    const ls1 = Number(state.trip.labelSize) || 1.0;
    $('inp-s1-labelsize').value = ls1;
    if ($('val-s1-labelsize')) $('val-s1-labelsize').textContent = `${ls1.toFixed(2).replace(/\.00$/, '.0')}x`;
  }
  if ($('sel-s1-mode')) $('sel-s1-mode').value = state.routeMode || 'road';
  state.trip.variant = populateVariantSelect($('sel-s1-variant'), state.routeMode || 'road', state.trip.modelAssetSlug || state.trip.variant) || getDefaultVariant(state.routeMode || 'road');
  if ($('sel-s1-sound')) $('sel-s1-sound').value = state.trip.soundMode || 'auto';
  $('train-coaches-wrap')?.classList.toggle('hidden', state.routeMode !== 'train');
  $('wrap-s1-flightcol')?.classList.toggle('hidden', state.routeMode !== 'flight');
  const showPatNow = state.routeMode === 'road' || state.routeMode === 'bike' || state.routeMode === 'train';
  $('wrap-s1-pattern')?.classList.toggle('hidden', !showPatNow);
  const s1IsRoadOrBike = state.routeMode === 'road' || state.routeMode === 'bike';
  $('wrap-s1-lights')?.classList.toggle('hidden', !s1IsRoadOrBike);
  $('wrap-s1-convoy')?.classList.toggle('hidden', !s1IsRoadOrBike);
  $('wrap-s1-convoygap')?.classList.toggle('hidden', !s1IsRoadOrBike);
  $('wrap-s1-leaddecor')?.classList.toggle('hidden', state.routeMode !== 'road');
  $('wrap-s1-roadshape')?.classList.toggle('hidden', !s1IsRoadOrBike);
  const s1CanConnect = hasValidEnd() && (state.routeMode === 'road' || state.routeMode === 'bike' || state.routeMode === 'walk');
  $('wrap-s1-connect-path')?.classList.toggle('hidden', !s1CanConnect);
  $('badge-s1-custom-path')?.classList.toggle('hidden', !(Array.isArray(state.trip.customCoords) && state.trip.customCoords.length >= 2));
  if (showPatNow && $('sel-s1-pattern')) {
    state.trip.roadPatternSlug = populateRoadPatternSelect($('sel-s1-pattern'), state.routeMode, getDefaultRoadPatternSlug(state.routeMode));
  }
  if ($('inp-s1-flightcol')) $('inp-s1-flightcol').value = state.trip.flightColor || '#00f0ff';
  const s1ShowPat = state.routeMode === 'road' || state.routeMode === 'bike' || state.routeMode === 'train';
  $('wrap-s1-pattern')?.classList.toggle('hidden', !s1ShowPat);
  $('wrap-s1-lights')?.classList.toggle('hidden', !(state.routeMode === 'road' || state.routeMode === 'bike'));
  $('wrap-s1-convoy')?.classList.toggle('hidden', !(state.routeMode === 'road' || state.routeMode === 'bike'));
  if (s1ShowPat && $('sel-s1-pattern')) {
    state.trip.roadPatternSlug = populateRoadPatternSelect($('sel-s1-pattern'), state.routeMode, state.trip.roadPatternSlug);
  }
  if ($('sel-s1-headlights')) $('sel-s1-headlights').value = state.trip.headlightMode || 'auto';
  if ($('chk-s1-leaddecor')) $('chk-s1-leaddecor').checked = Boolean(state.trip.leadCarDecor);
  if ($('chk-s1-lights')) $('chk-s1-lights').checked = Boolean(state.trip.roadLightsOn);
  $('wrap-s1-light-opts')?.classList.toggle('hidden', !state.trip.roadLightsOn);
  if ($('sel-s1-lightstyle')) $('sel-s1-lightstyle').value = state.trip.roadLightStyle || 'wedding_colorful';
  if ($('sel-s1-lightgap')) $('sel-s1-lightgap').value = String(state.trip.roadLightGap || 64);
  if ($('inp-s1-lightscale')) {
    const lsc1 = Number(state.trip.roadLightScale) || 1.15;
    $('inp-s1-lightscale').value = lsc1;
    if ($('val-s1-lightscale')) $('val-s1-lightscale').textContent = `${lsc1.toFixed(2).replace(/\.00$/, '.0')}x`;
  }
  if ($('inp-s1-convoy')) {
    const cc1 = Math.max(1, Math.min(7, Number(state.trip.convoyCount) || 1));
    $('inp-s1-convoy').value = cc1;
    if ($('val-s1-convoy')) $('val-s1-convoy').textContent = String(cc1);
  }
  if ($('inp-s1-animspeed')) {
    const as1 = Math.max(0.2, Math.min(6.0, Number(state.trip.animSpeed) || Number(state.vehicle.animSpeed) || 1.0));
    $('inp-s1-animspeed').value = as1;
    if ($('val-s1-animspeed')) $('val-s1-animspeed').textContent = `${as1.toFixed(1)}x`;
  }
  if ($('inp-s1-convoygap')) {
    const cg1 = Math.max(0.8, Math.min(2.5, Number(state.trip.convoyGap) || 1.4));
    $('inp-s1-convoygap').value = cg1;
    if ($('val-s1-convoygap')) $('val-s1-convoygap').textContent = `${cg1.toFixed(1)}x`;
  }
  if ($('inp-s1-turncurve')) {
    const tc1 = Math.max(0, Math.min(100, Number.isFinite(Number(state.trip.turnCurvePct)) ? Number(state.trip.turnCurvePct) : 25));
    $('inp-s1-turncurve').value = tc1;
    if ($('val-s1-turncurve')) $('val-s1-turncurve').textContent = `${Math.round(tc1)}%`;
  }
  if ($('inp-s1-roadsmooth')) {
    const rs1 = Math.max(0, Math.min(100, Number.isFinite(Number(state.trip.roadSmoothPct)) ? Number(state.trip.roadSmoothPct) : 0));
    $('inp-s1-roadsmooth').value = rs1;
    if ($('val-s1-roadsmooth')) $('val-s1-roadsmooth').textContent = `${Math.round(rs1)}%`;
  }
  if ($('chk-outro-km')) $('chk-outro-km').checked = state.outro.showKm !== false;
  if ($('chk-outro-time')) $('chk-outro-time').checked = state.outro.showTime !== false;
  if ($('chk-outro-cost')) $('chk-outro-cost').checked = state.outro.showCost !== false;
  if ($('inp-outro-custom')) $('inp-outro-custom').value = state.outro.customSummary || '';
  $('inp-cost').value = state.trip.cost;
  $('inp-cta').value = state.trip.cta;
  $('inp-stops-visible').checked = state.stopsVisible;

  if ($('inp-veh-size')) $('inp-veh-size').value = state.vehicle.size;
  if ($('val-veh-size')) $('val-veh-size').textContent = `${state.vehicle.size.toFixed(1)}x`;
  if ($('inp-veh-anim')) $('inp-veh-anim').value = state.vehicle.animSpeed;
  if ($('val-veh-anim')) $('val-veh-anim').textContent = `${state.vehicle.animSpeed.toFixed(1)}x`;
  if ($('inp-cam-mode')) $('inp-cam-mode').value = state.camera.mode;
  if ($('inp-drive-zoom')) $('inp-drive-zoom').value = state.camera.driveZoom;
  if ($('val-drive-zoom')) $('val-drive-zoom').textContent = state.camera.driveZoom.toFixed(1);
  if ($('inp-drive-tilt')) $('inp-drive-tilt').value = state.camera.driveTilt;
  if ($('val-drive-tilt')) $('val-drive-tilt').textContent = `${state.camera.driveTilt}°`;
  if ($('inp-car-offset')) $('inp-car-offset').value = state.camera.carOffsetPct;
  if ($('val-car-offset')) $('val-car-offset').textContent = `${state.camera.carOffsetPct}%`;
  $('inp-physics-on').checked = state.camera.physicsOn;
  $('inp-dyn-zoom').checked = state.camera.dynamicZoom;
  $('inp-sound-on').checked = state.camera.soundOn;
  if (typeof syncSoundToggleUI === 'function') syncSoundToggleUI();
  if ($('sel-bgm-mode')) $('sel-bgm-mode').value = state.camera.bgmMode || 'auto';
  if ($('inp-start-pzoom')) { $('inp-start-pzoom').value = state.start.photoZoom || 1.0; $('val-start-pzoom').textContent = `${(state.start.photoZoom || 1.0).toFixed(1)}x`; }
  if ($('inp-end-pzoom')) { $('inp-end-pzoom').value = state.end.photoZoom || 1.0; $('val-end-pzoom').textContent = `${(state.end.photoZoom || 1.0).toFixed(1)}x`; }
  if ($('chk-hook-custom-color')) $('chk-hook-custom-color').checked = Boolean(state.hook.customColorOn);
  if ($('inp-hook-color')) $('inp-hook-color').value = state.hook.customColor || '#facc15';
  if ($('chk-hud-on')) $('chk-hud-on').checked = state.hud.enabled !== false;
  if ($('chk-hud-title')) $('chk-hud-title').checked = state.hud.showTitle !== false;
  if ($('inp-hud-title')) $('inp-hud-title').value = state.hud.title || '';
  if ($('inp-hud-title-color')) $('inp-hud-title-color').value = state.hud.titleColor || '#facc15';
  if ($('inp-hud-title-size')) { $('inp-hud-title-size').value = state.hud.titleFontSize || 16; $('val-hud-title-size').textContent = `${state.hud.titleFontSize || 16}px`; }
  if ($('chk-hud-time')) $('chk-hud-time').checked = Boolean(state.hud.showTime);
  if ($('chk-hud-cost')) $('chk-hud-cost').checked = Boolean(state.hud.showCost);
  if ($('chk-hud-bg')) $('chk-hud-bg').checked = state.hud.showBg !== false;
  if ($('chk-clock-on')) $('chk-clock-on').checked = state.clock.enabled !== false;
  if ($('inp-clock-start')) $('inp-clock-start').value = state.clock.startTime || '06:30';
  if ($('inp-start-time')) $('inp-start-time').value = state.clock.startTime || '06:30';
  if ($('inp-clock-size')) { $('inp-clock-size').value = state.clock.scale || 1.0; $('val-clock-size').textContent = `${(state.clock.scale || 1.0).toFixed(1)}x`; }
  if ($('chk-chip-cost')) $('chk-chip-cost').checked = state.costChip.enabled !== false;
  if ($('chk-chip-km')) $('chk-chip-km').checked = Boolean(state.kmChip.enabled);
  if ($('inp-neon-color')) $('inp-neon-color').value = state.hook.neonColor || '#00f0ff';
  if ($('inp-cost-size')) { $('inp-cost-size').value = state.costChip.fontSize || 16; $('val-cost-size').textContent = `${state.costChip.fontSize || 16}px`; }
  if ($('inp-cost-color')) $('inp-cost-color').value = state.costChip.color || '#facc15';
  if ($('chk-cost-bg')) $('chk-cost-bg').checked = state.costChip.showBg !== false;
  if ($('inp-km-size')) { $('inp-km-size').value = state.kmChip.fontSize || 16; $('val-km-size').textContent = `${state.kmChip.fontSize || 16}px`; }
  if ($('inp-km-color')) $('inp-km-color').value = state.kmChip.color || '#38bdf8';
  if ($('chk-km-bg')) $('chk-km-bg').checked = state.kmChip.showBg !== false;
  if ($('inp-outro-on')) $('inp-outro-on').checked = state.outro.enabled !== false;
  if (typeof syncHookOutroToggleUI === 'function') syncHookOutroToggleUI();
  if ($('sel-outro-style')) $('sel-outro-style').value = state.outro.style || 'pop_zoom_neon';
  if ($('inp-outro-dur')) { $('inp-outro-dur').value = state.trip.endHoldSec || 3.5; $('val-outro-dur').textContent = `${(state.trip.endHoldSec || 3.5).toFixed(1)}s`; }
  if ($('sel-outro-fx')) $('sel-outro-fx').value = state.outro.fx || 'confetti';
  if ($('chk-outro-neon')) $('chk-outro-neon').checked = state.outro.showNeon !== false;
  renderLegsList();
  updateReadinessChecklist();
  updateReadinessChecklist();
  if ($('sel-clock-style')) $('sel-clock-style').value = state.clock.style || 'both';
  if ($('chk-sunlight-on')) $('chk-sunlight-on').checked = state.clock.sunlightOn !== false;
  renderShopsList();
  renderOverlaysList();

  $('inp-map-style').value = state.mapStyle;
  if ($('chk-3d-sky')) $('chk-3d-sky').checked = state.map3d?.skyOn !== false;
  if ($('chk-3d-buildings')) $('chk-3d-buildings').checked = state.map3d?.buildingsOn !== false;
  syncQuickToggles();

}

// ==============================================================================
// 3. CRISP ESRI HD / GOOGLE HYBRID MAP + FULL WEBGL ROAD & RAILWAY LAYERS
// ==============================================================================
function buildMapStyleSpec(styleKey) {
  const tileUrl = MAP_TILES[styleKey] || MAP_TILES.clean_sat;
  return {
    version: 8,
    sources: {
      sat: { type: 'raster', tiles: [tileUrl], tileSize: 256, maxzoom: styleKey === 'esri_hd' ? 17 : 20 },
      'ms-labels-src': { type: 'raster', tiles: ['https://mt1.google.com/vt/lyrs=h&x={x}&y={y}&z={z}'], tileSize: 256, maxzoom: 20 }
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0b1410' } },
      { id: 'sat-layer', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0 } },
      { id: 'ms-map-labels', type: 'raster', source: 'ms-labels-src', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0, 'raster-opacity': 0.92 } }
    ]
  };
}

let lastLabelsVis = null;
let lastLabelsSize = null;
function applyStageMapLabels(showLabels = false, labelSize = 1.0, labelFilter = 'popular_cities') {
  if (!map || !map.isStyleLoaded() || !map.getLayer('ms-map-labels')) return;
  const useSatelliteRaster = Boolean(showLabels) && (labelFilter === 'satellite' || labelFilter === 'satellite_native');
  const vis = useSatelliteRaster ? 'visible' : 'none';
  if (lastLabelsVis !== vis) {
    lastLabelsVis = vis;
    try { map.setLayoutProperty('ms-map-labels', 'visibility', vis); } catch {}
  }
  const sz = Math.max(0.7, Math.min(1.6, Number(labelSize) || 1.0));
  if (useSatelliteRaster && (lastLabelsSize === null || Math.abs(lastLabelsSize - sz) > 0.02)) {
    lastLabelsSize = sz;
    try {
      map.setPaintProperty('ms-map-labels', 'raster-opacity', Math.min(1, 0.72 + (sz - 0.7) * 0.32));
      map.setPaintProperty('ms-map-labels', 'raster-contrast', Math.max(-0.15, Math.min(0.45, (sz - 1.0) * 0.55)));
    } catch {}
  }
}

function drawCuratedCityLabels(ctx, w, h, { showLabels = false, labelFilter = 'popular_cities', labelStyle = 'upright', labelSize = 1.0, tiltDeg = 0, bearingDeg = 0, channel = 'jaunpur', avoidPts = [] } = {}) {
  if (!showLabels) return;
  if (labelFilter === 'satellite' || labelFilter === 'satellite_native') return;
  if (!Array.isArray(INDIA_CITIES) || !INDIA_CITIES.length) return;

  const allowTier2 = (labelFilter === 'towns' || labelFilter === 'cities_towns');
  const useEn = channel === 'routemath';
  const scale = Math.max(0.7, Math.min(1.6, Number(labelSize) || 1.0));
  const isFlat = labelStyle === 'flat';
  const tiltRad = (Math.max(0, Math.min(72, Number(tiltDeg) || 0)) * Math.PI) / 180;
  const flatYScale = Math.max(0.45, Math.cos(tiltRad));

  // Gentle map-aligned rotation for Flat mode with auto-180-deg flip so text is NEVER upside down
  let flatRot = -((Number(bearingDeg) || 0) * Math.PI) / 180;
  while (flatRot > Math.PI) flatRot -= Math.PI * 2;
  while (flatRot < -Math.PI) flatRot += Math.PI * 2;
  if (flatRot > Math.PI / 2) flatRot -= Math.PI;
  else if (flatRot < -Math.PI / 2) flatRot += Math.PI;

  const occupied = [];
  for (const ap of avoidPts) {
    if (!ap || !Number.isFinite(ap.x) || !Number.isFinite(ap.y)) continue;
    const rx = ap.rx || 44;
    const ry = ap.ry || 34;
    occupied.push([ap.x - rx, ap.y - ry, ap.x + rx, ap.y + ry]);
  }
  const overlapsAny = (b) => {
    for (let i = 0; i < occupied.length; i++) {
      const o = occupied[i];
      if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return true;
    }
    return false;
  };

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // INDIA_CITIES is already ordered tier 1 before tier 2
  for (let i = 0; i < INDIA_CITIES.length; i++) {
    const city = INDIA_CITIES[i];
    if (!allowTier2 && city.tier > 1) continue;
    const pt = projectToVirtual([city.lng, city.lat]);
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    // Viewport & Top HUD safe zone (y < 95 skipped)
    if (pt.x < 16 || pt.x > w - 24 || pt.y < 95 || pt.y > h - 22) continue;

    const text = useEn ? city.en : city.hi;
    const isT1 = city.tier === 1;
    const fontPx = Math.round((isT1 ? 12.5 : 10.5) * scale);
    ctx.font = `${isT1 ? '700' : '600'} ${fontPx}px "Noto Sans Devanagari", "Inter", sans-serif`;

    const textW = ctx.measureText(text).width;
    const dotR = isT1 ? 2.6 : 2.0;
    const gapX = dotR + 4.5;
    const padX = 5;
    const padY = 4;
    const boxH = fontPx * (isFlat ? flatYScale : 1) + padY * 2;
    const box = [
      pt.x - dotR - padX,
      pt.y - boxH / 2,
      pt.x + gapX + textW + padX,
      pt.y + boxH / 2
    ];
    if (box[2] > w - 6 || overlapsAny(box)) continue;
    occupied.push(box);

    ctx.save();
    ctx.translate(pt.x, pt.y);
    if (isFlat) {
      ctx.scale(1, flatYScale);
      ctx.rotate(flatRot);
    }

    // Crisp city dot
    ctx.beginPath();
    ctx.arc(0, 0, dotR, 0, Math.PI * 2);
    ctx.fillStyle = isT1 ? '#facc15' : '#e2e8f0';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.9)';
    ctx.stroke();

    // Clean bold text with crisp dark outline + soft drop shadow (NO heavy black box!)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = isT1 ? 3.4 : 2.8;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.strokeText(text, gapX, 0);

    ctx.shadowBlur = 0;
    ctx.fillStyle = isT1 ? '#ffffff' : '#e2e8f0';
    ctx.fillText(text, gapX, 0);
    ctx.restore();
  }
  ctx.restore();
}

function initMap() {
  map = new maplibregl.Map({
    container: 'map',
    maxPitch: 75,
    maxTileCacheSize: window.innerWidth <= 768 ? 60 : 140,
    style: buildMapStyleSpec(state.mapStyle),
    center: JAUNPUR_CONFIG.defaultCenter,
    zoom: state.hook.overviewZoom,
    preserveDrawingBuffer: true,
    attributionControl: false
  });

  map.on('load', () => {
    resizeCanvas();
    ensureTrackLayers();
    renderFrame(curSec, true, 0.033);
  });

  map.on('style.load', () => {
    ensureTrackLayers();
    if (state.routeTable) {
      map.getSource('ms-road-full')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: state.routeTable.coords } });
    }
    if (pickTarget === 'stop' || pickTarget === 'shop' || pickTarget === 'leg') {
      const gc = getSelectedStageCoords(pickTarget === 'shop' ? 'sel-promo-stage' : 'sel-stop-stage');
      map.getSource('ms-pick-guide-src')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: gc } });
      if (map.getLayer('ms-pick-guide-glow')) map.setLayoutProperty('ms-pick-guide-glow', 'visibility', 'visible');
      if (map.getLayer('ms-pick-guide-core')) map.setLayoutProperty('ms-pick-guide-core', 'visibility', 'visible');
    } else if (!pickTarget) {
      renderFrame(curSec, true, 0.033);
    }
  });

  map.on('move', () => {
    if (pickTarget) {
      const c = map.getCenter();
      $('pick-coords-live').textContent = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
    }
  });

  window.addEventListener('resize', () => { if (!exporting) { resizeCanvas(); if (!pickTarget) renderFrame(curSec, true, 0.033); } });
}

function ensureTrackLayers() {
  if (!map || !map.isStyleLoaded()) return;
  lastAppliedRoadWidth = null;
  lastLabelsVis = null;
  lastLabelsSize = null;
  lastAppliedPatternSig = '';
  const empty = { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } };
  const emptyFC = { type: 'FeatureCollection', features: [] };
  if (!map.getSource('ms-road-full')) map.addSource('ms-road-full', { type: 'geojson', data: emptyFC });
  if (!map.getSource('ms-rail-full')) map.addSource('ms-rail-full', { type: 'geojson', data: emptyFC });
  if (!map.getSource('ms-road-done')) map.addSource('ms-road-done', { type: 'geojson', data: empty });
  if (!map.getSource('ms-flight-trail')) map.addSource('ms-flight-trail', { type: 'geojson', data: empty });

  // KEYLESS 3D BUILDINGS (OpenFreeMap fill-extrusion, safely try/caught, inserted BELOW ms-road-casing!)
  try {
    if (!map.getSource('ms-osm-3d')) {
      map.addSource('ms-osm-3d', { type: 'vector', url: 'https://tiles.openfreemap.org/planet' });
    }
    if (!map.getLayer('ms-3d-buildings')) {
      const beforeRoad = map.getLayer('ms-road-casing') ? 'ms-road-casing' : undefined;
      map.addLayer({
        id: 'ms-3d-buildings',
        type: 'fill-extrusion',
        source: 'ms-osm-3d',
        'source-layer': 'building',
        minzoom: 13.5,
        layout: { visibility: state.map3d?.buildingsOn === false ? 'none' : 'visible' },
        paint: {
          'fill-extrusion-color': '#cbd5e1',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.62
        }
      }, beforeRoad);
    }
  } catch {}

  // CRISP REALISTIC BLACK-AND-WHITE HIGHWAY LAYERS
  if (!map.getLayer('ms-road-casing')) {
    map.addLayer({ id: 'ms-road-casing', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#f8fafc', 'line-width': 14, 'line-opacity': 0.95 } });
  }
  if (!map.getLayer('ms-road-asphalt')) {
    map.addLayer({ id: 'ms-road-asphalt', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#111827', 'line-width': 10.5 } });
  }
  if (!map.getLayer('ms-road-dash')) {
    map.addLayer({ id: 'ms-road-dash', type: 'line', source: 'ms-road-full', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2.0, 'line-dasharray': [2.8, 2.8], 'line-opacity': 0.92 } });
  }
  if (!map.getLayer('ms-road-done-line')) {
    map.addLayer({ id: 'ms-road-done-line', type: 'line', source: 'ms-road-done', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#22c55e', 'line-width': 4.5, 'line-opacity': 0.78 } });
  }
  // RAZOR-SHARP CAMERA-FACING 2x HiDPI WEDDING LIGHT SPRITES (128x96 physical = 64x48 logical; center y=11..37 100% clear!)
  const makeLightSprite = (pairs) => {
    const cvS = document.createElement('canvas');
    cvS.width = 128;
    cvS.height = 96;
    const c = cvS.getContext('2d');
    c.scale(2, 2); // 2x HiDPI: logical 64x48
    c.clearRect(0, 0, 64, 48);
    const drawCrispBulb = (x, y, hex) => {
      // 1. Crisp tiny bright halo (r=5.8, alpha 0.55)
      c.save();
      c.globalAlpha = 0.55;
      const g = c.createRadialGradient(x, y, 0.6, x, y, 5.8);
      g.addColorStop(0, hex);
      g.addColorStop(0.55, hex + '88');
      g.addColorStop(1, hex + '00');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, 5.8, 0, Math.PI * 2); c.fill();
      c.restore();

      // 2. Subtle dark contrast rim so bulbs pop in bright daylight AND night!
      c.fillStyle = 'rgba(2, 6, 23, 0.65)';
      c.beginPath(); c.arc(x, y, 3.65, 0, Math.PI * 2); c.fill();

      // 3. 100% saturated vivid color body (r=3.2)
      c.fillStyle = hex;
      c.beginPath(); c.arc(x, y, 3.2, 0, Math.PI * 2); c.fill();

      // 4. Pure #ffffff specular hot-core (r=1.6)
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(x, y, 1.6, 0, Math.PI * 2); c.fill();
    };
    // 2 alternating pairs at x=16 & x=48 strictly on top edge (y=5.5) & bottom edge (y=42.5); center y=11..37 100% transparent!
    drawCrispBulb(16, 5.5, pairs[0][0]);
    drawCrispBulb(16, 42.5, pairs[0][1]);
    drawCrispBulb(48, 5.5, pairs[1][0]);
    drawCrispBulb(48, 42.5, pairs[1][1]);
    return c.getImageData(0, 0, 128, 96);
  };
  const spriteDefs = {
    'ms-light-wedding_colorful': [['#ff1e56', '#00f0ff'], ['#facc15', '#22c55e']],
    'ms-light-golden_lamps': [['#fbbf24', '#f59e0b'], ['#fde047', '#f59e0b']],
    'ms-light-royal_festive': [['#facc15', '#ef4444'], ['#ef4444', '#facc15']]
  };
  Object.entries(spriteDefs).forEach(([imgId, pairs]) => {
    try {
      if (map.hasImage(imgId)) map.removeImage(imgId);
      map.addImage(imgId, makeLightSprite(pairs), { pixelRatio: 2 });
    } catch {}
  });
  if (!map.getLayer('ms-lights-symbols')) {
    map.addLayer({
      id: 'ms-lights-symbols',
      type: 'symbol',
      source: 'ms-road-full',
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 64,
        'icon-image': 'ms-light-wedding_colorful',
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'viewport',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': 1.15,
        visibility: 'none'
      }
    });
  }
  if (!map.getLayer('ms-lights-rail-l')) {
    map.addLayer({
      id: 'ms-lights-rail-l',
      type: 'line',
      source: 'ms-road-full',
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#facc15', 'line-width': 3.2, 'line-offset': -9.5, 'line-blur': 1.0, 'line-opacity': 0.95 }
    });
  }
  if (!map.getLayer('ms-lights-rail-l-core')) {
    map.addLayer({
      id: 'ms-lights-rail-l-core',
      type: 'line',
      source: 'ms-road-full',
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 1.1, 'line-offset': -9.5, 'line-opacity': 0.96 }
    });
  }
  if (!map.getLayer('ms-lights-rail-r')) {
    map.addLayer({
      id: 'ms-lights-rail-r',
      type: 'line',
      source: 'ms-road-full',
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#00f0ff', 'line-width': 3.2, 'line-offset': 9.5, 'line-blur': 1.0, 'line-opacity': 0.95 }
    });
  }
  if (!map.getLayer('ms-lights-rail-r-core')) {
    map.addLayer({
      id: 'ms-lights-rail-r-core',
      type: 'line',
      source: 'ms-road-full',
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 1.1, 'line-offset': 9.5, 'line-opacity': 0.96 }
    });
  }

  // CRISP REALISTIC WEBGL RAILWAY TRACK (Dark Gravel + Prominent Horizontal Sleepers + 2 Metallic Silver Rails)
  if (!map.getLayer('ms-rail-ballast')) {
    map.addLayer({ id: 'ms-rail-ballast', type: 'line', source: 'ms-rail-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1e293b', 'line-width': 16, 'line-opacity': 0.92 } });
  }
  if (!map.getLayer('ms-rail-ties')) {
    map.addLayer({ id: 'ms-rail-ties', type: 'line', source: 'ms-rail-full', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#e2e8f0', 'line-width': 13.5, 'line-dasharray': [0.32, 0.68], 'line-opacity': 0.95 } });
  }
  if (!map.getLayer('ms-rail-steel-outer')) {
    map.addLayer({ id: 'ms-rail-steel-outer', type: 'line', source: 'ms-rail-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#f1f5f9', 'line-width': 7.2 } });
  }
  if (!map.getLayer('ms-rail-steel-inner')) {
    map.addLayer({ id: 'ms-rail-steel-inner', type: 'line', source: 'ms-rail-full', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0f172a', 'line-width': 4.0 } });
  }
  if (!map.getLayer('ms-rail-done-glow')) {
    map.addLayer({ id: 'ms-rail-done-glow', type: 'line', source: 'ms-road-done', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#38bdf8', 'line-width': 2.8, 'line-opacity': 0.85 } });
  }
  if (!map.getSource('ms-pick-guide-src')) {
    map.addSource('ms-pick-guide-src', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
  }
  if (!map.getLayer('ms-pick-guide-glow')) {
    map.addLayer({ id: 'ms-pick-guide-glow', type: 'line', source: 'ms-pick-guide-src', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#00f0ff', 'line-width': 9, 'line-opacity': 0.45 } });
  }
  if (!map.getLayer('ms-pick-guide-core')) {
    map.addLayer({ id: 'ms-pick-guide-core', type: 'line', source: 'ms-pick-guide-src', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#facc15', 'line-width': 4, 'line-opacity': 1 } });
  }
  // NATIVE WEBGL FLIGHT NEON TRAIL (Zero behind-camera projection flip, zero double/ahead line!)
  if (!map.getLayer('ms-flight-glow')) {
    map.addLayer({ id: 'ms-flight-glow', type: 'line', source: 'ms-flight-trail', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#00f0ff', 'line-width': 13, 'line-blur': 6, 'line-opacity': 0.42 } });
  }
  if (!map.getLayer('ms-flight-mid')) {
    map.addLayer({ id: 'ms-flight-mid', type: 'line', source: 'ms-flight-trail', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#00f0ff', 'line-width': 5.5, 'line-opacity': 0.92 } });
  }
  if (!map.getLayer('ms-flight-core')) {
    map.addLayer({ id: 'ms-flight-core', type: 'line', source: 'ms-flight-trail', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2.2, 'line-opacity': 1.0 } });
  }
  syncStageGeoJsonSources();
}

let stageSourcesSynced = false;
function syncStageGeoJsonSources() {
  if (!map || !map.getSource('ms-road-full')) return;
  const segs = state.legSegments || [];
  const roadFeatures = [];
  const railFeatures = [];
  segs.forEach((sg) => {
    if (!Array.isArray(sg.coords) || sg.coords.length < 2) return;
    const feat = { type: 'Feature', geometry: { type: 'LineString', coordinates: sg.coords } };
    if (sg.mode === 'road' || sg.mode === 'bike') roadFeatures.push(feat);
    else if (sg.mode === 'train') railFeatures.push(feat);
  });
  map.getSource('ms-road-full')?.setData({ type: 'FeatureCollection', features: roadFeatures });
  map.getSource('ms-rail-full')?.setData({ type: 'FeatureCollection', features: railFeatures });
  stageSourcesSynced = true;
}

let lastFlightColApplied = '';
let lastLightsCfgSig = '';
function setTrackModeVisibility(modeToShow, doneCoords = [], flightCoords = [], flightColor = '#00f0ff', lightsCfg = null) {
  if (!map) return;
  if (!map.getSource('ms-road-full') || !map.getLayer('ms-rail-ballast') || !map.getLayer('ms-flight-core') || !map.getLayer('ms-lights-symbols')) {
    try { ensureTrackLayers(); } catch { return; }
  }
  if (!stageSourcesSynced) syncStageGeoJsonSources();
  const isRoadLike = modeToShow === 'road' || modeToShow === 'bike';
  const roadIds = ['ms-road-casing', 'ms-road-asphalt', 'ms-road-dash', 'ms-road-done-line'];
  const railIds = ['ms-rail-ballast', 'ms-rail-ties', 'ms-rail-steel-outer', 'ms-rail-steel-inner', 'ms-rail-done-glow'];
  const flightIds = ['ms-flight-glow', 'ms-flight-mid', 'ms-flight-core'];

  roadIds.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', isRoadLike ? 'visible' : 'none'); });
  railIds.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', modeToShow === 'train' ? 'visible' : 'none'); });
  flightIds.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', modeToShow === 'flight' ? 'visible' : 'none'); });

  const lightsOn = Boolean(isRoadLike && lightsCfg && lightsCfg.active);
  const lStyle = lightsCfg?.style || 'wedding_colorful';
  const lGap = Math.max(32, Math.min(120, Number(lightsCfg?.gap) || 64));
  const lRw = Math.max(0.6, Math.min(1.8, Number(lightsCfg?.roadWidth) || 1.0));
  const lScale = Math.max(0.7, Math.min(1.6, Number(lightsCfg?.scale) || 1.15));
  const isNeonRails = lightsOn && lStyle === 'neon_rails';
  const isSpriteLights = lightsOn && !isNeonRails;

  if (map.getLayer('ms-lights-symbols')) {
    map.setLayoutProperty('ms-lights-symbols', 'visibility', isSpriteLights ? 'visible' : 'none');
  }
  ['ms-lights-rail-l', 'ms-lights-rail-l-core', 'ms-lights-rail-r', 'ms-lights-rail-r-core'].forEach((rid) => {
    if (map.getLayer(rid)) map.setLayoutProperty(rid, 'visibility', isNeonRails ? 'visible' : 'none');
  });
  if (lightsOn) {
    const sig = `${lStyle}|${lGap}|${lRw.toFixed(2)}|${lScale.toFixed(2)}`;
    if (lastLightsCfgSig !== sig) {
      lastLightsCfgSig = sig;
      if (isNeonRails) {
        const off = 9.5 * lRw;
        const outerW = Number((2.8 * lScale).toFixed(2));
        const innerW = Number((1.0 * lScale).toFixed(2));
        try { map.setPaintProperty('ms-lights-rail-l', 'line-offset', -off); map.setPaintProperty('ms-lights-rail-l', 'line-width', outerW); } catch {}
        try { map.setPaintProperty('ms-lights-rail-l-core', 'line-offset', -off); map.setPaintProperty('ms-lights-rail-l-core', 'line-width', innerW); } catch {}
        try { map.setPaintProperty('ms-lights-rail-r', 'line-offset', off); map.setPaintProperty('ms-lights-rail-r', 'line-width', outerW); } catch {}
        try { map.setPaintProperty('ms-lights-rail-r-core', 'line-offset', off); map.setPaintProperty('ms-lights-rail-r-core', 'line-width', innerW); } catch {}
      } else {
        const imgKey = ['wedding_colorful', 'golden_lamps', 'royal_festive'].includes(lStyle) ? `ms-light-${lStyle}` : 'ms-light-wedding_colorful';
        const iconSz = Math.max(0.65, Math.min(1.85, (0.88 + (lRw - 1) * 0.42) * lScale));
        try { map.setLayoutProperty('ms-lights-symbols', 'icon-image', imgKey); } catch {}
        try { map.setLayoutProperty('ms-lights-symbols', 'symbol-spacing', lGap); } catch {}
        try { map.setLayoutProperty('ms-lights-symbols', 'icon-size', iconSz); } catch {}
      }
    }
  }

  if (!pickTarget) {
    if (map.getLayer('ms-pick-guide-glow')) map.setLayoutProperty('ms-pick-guide-glow', 'visibility', 'none');
    if (map.getLayer('ms-pick-guide-core')) map.setLayoutProperty('ms-pick-guide-core', 'visibility', 'none');
  }
  if (map.getSource('ms-road-done')) {
    const showDone = (isRoadLike || modeToShow === 'train') && doneCoords.length >= 2;
    map.getSource('ms-road-done').setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: showDone ? doneCoords : [] }
    });
  }
  if (map.getSource('ms-flight-trail')) {
    const showFl = modeToShow === 'flight' && flightCoords.length >= 2;
    map.getSource('ms-flight-trail').setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: showFl ? flightCoords : [] }
    });
    if (showFl && flightColor && lastFlightColApplied !== flightColor) {
      lastFlightColApplied = flightColor;
      try { map.setPaintProperty('ms-flight-glow', 'line-color', flightColor); } catch {}
      try { map.setPaintProperty('ms-flight-mid', 'line-color', flightColor); } catch {}
    }
  }
}

let lastEnvSig = '';
function apply3DEnvironment(hour24 = 10) {
  if (!map) return;
  const skyOn = state.map3d?.skyOn !== false;
  const bldgOn = state.map3d?.buildingsOn !== false;
  const h = ((Number(hour24) || 10) % 24 + 24) % 24;
  const mood = (h >= 19.2 || h < 5.3) ? 'night' : ((h >= 17.2 || h < 6.8) ? 'dusk' : 'day');
  const sig = `${skyOn ? 1 : 0}|${bldgOn ? 1 : 0}|${mood}`;
  if (lastEnvSig === sig) return;
  lastEnvSig = sig;

  if (map.getLayer('ms-3d-buildings')) {
    try {
      map.setLayoutProperty('ms-3d-buildings', 'visibility', bldgOn ? 'visible' : 'none');
      if (bldgOn) {
        const bCol = mood === 'night' ? '#1e293b' : (mood === 'dusk' ? '#94a3b8' : '#cbd5e1');
        map.setPaintProperty('ms-3d-buildings', 'fill-extrusion-color', bCol);
      }
    } catch {}
  }

  try {
    if (typeof map.setSky === 'function') {
      if (skyOn) {
        const skyPalette = mood === 'night'
          ? { sky: '#04091a', horizon: '#172554', fog: '#0b1530' }
          : mood === 'dusk'
            ? { sky: '#1e3a5f', horizon: '#f59e0b', fog: '#7c2d12' }
            : { sky: '#38bdf8', horizon: '#dbeafe', fog: '#e0f2fe' };
        map.setSky({
          'sky-color': skyPalette.sky,
          'horizon-color': skyPalette.horizon,
          'fog-color': skyPalette.fog,
          'sky-horizon-blend': 0.5
        });
      } else {
        map.setSky(undefined);
      }
    }
  } catch {}
}

function drawHorizonAtmosphereMist(ctx, w, h, tiltDeg = 0, hour24 = 10) {
  if (state.map3d?.skyOn === false) return;
  const t = Number(tiltDeg) || 0;
  if (t < 38) return;
  const strength = Math.min(1, (t - 38) / 28);
  const hr = ((Number(hour24) || 10) % 24 + 24) % 24;
  const isNightH = hr >= 19.2 || hr < 5.3;
  const isDuskH = !isNightH && (hr >= 17.2 || hr < 6.8);
  const topCol = isNightH ? 'rgba(6, 13, 36, 0.56)' : isDuskH ? 'rgba(245, 158, 11, 0.34)' : 'rgba(186, 230, 253, 0.38)';
  const midCol = isNightH ? 'rgba(15, 23, 52, 0.20)' : isDuskH ? 'rgba(251, 146, 60, 0.14)' : 'rgba(224, 242, 254, 0.14)';
  const bandH = Math.round(h * (0.12 + strength * 0.06));
  ctx.save();
  ctx.globalAlpha = 0.55 + strength * 0.45;
  const g = ctx.createLinearGradient(0, 0, 0, bandH);
  g.addColorStop(0, topCol);
  g.addColorStop(0.55, midCol);
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, bandH);
  ctx.restore();
}

function setRouteReadyUI(ready) {
  updateReadinessChecklist();
}

function getCumulativeLegMetrics(km, distFrac) {
  const segs = state.legSegments;
  if (!Array.isArray(segs) || !segs.length) {
    const tc = Number(state.trip.cost) || 0;
    return { liveCost: tc * distFrac, totalCost: tc, activeMode: state.routeMode };
  }
  const totalCost = segs[segs.length - 1].costEnd;
  for (const seg of segs) {
    if (km <= seg.kmEnd + 0.001) {
      const span = Math.max(0.001, seg.kmEnd - seg.kmStart);
      const f = Math.max(0, Math.min(1, (km - seg.kmStart) / span));
      return {
        liveCost: seg.costStart + (seg.costEnd - seg.costStart) * f,
        totalCost,
        activeMode: seg.mode || state.routeMode
      };
    }
  }
  return { liveCost: totalCost, totalCost, activeMode: segs[segs.length - 1].mode || state.routeMode };
}

async function rebuildRoute() {
  if (!hasValidEnd()) {
    state.legSegments = [];
    state.routeTable = null;
    stageSourcesSynced = false;
    setRouteReadyUI(false);
    if ($('val-route-dist')) $('val-route-dist').textContent = '-- km';
    if (map) {
      try {
        map.jumpTo({ center: [state.start.lng, state.start.lat], zoom: 13.5, pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
      } catch {}
      try { setTrackModeVisibility('none'); } catch {}
    }
    syncStage1Accordion();
    renderFrame(0, true, 0.033);
    return;
  }
  setRouteReadyUI(false);
  const segs = [];
  let allCoords = [];
  let kmCursor = 0;
  let costCursor = 0;

  // Leg 1: Start -> End
  const s1HasCustom = (state.routeMode === 'road' || state.routeMode === 'bike' || state.routeMode === 'walk') && Array.isArray(state.trip.customCoords) && state.trip.customCoords.length >= 2;
  const leg1Raw = s1HasCustom
    ? state.trip.customCoords.map((c) => [Number(c[0]), Number(c[1])])
    : await fetchRouteCoords(state.start, state.end, state.routeMode);
  const s1TurnCurve = Math.max(0, Math.min(100, Number.isFinite(Number(state.trip.turnCurvePct)) ? Number(state.trip.turnCurvePct) : 25));
  const s1RoadSmooth = Math.max(0, Math.min(100, Number.isFinite(Number(state.trip.roadSmoothPct)) ? Number(state.trip.roadSmoothPct) : 0));
  const leg1Coords = (state.routeMode === 'road' || state.routeMode === 'bike')
    ? shapeRoadCoords(leg1Raw, { turnCurvePct: s1TurnCurve, roadSmoothPct: s1RoadSmooth })
    : leg1Raw;
  const leg1Tbl = buildRouteTable(leg1Coords);
  const leg1Cost = Number(state.trip.cost) || 0;
  segs.push({ kmStart: 0, kmEnd: leg1Tbl.totalKm, coordStartIdx: 0, costStart: 0, costEnd: leg1Cost, mode: state.routeMode, rawCoords: leg1Raw, turnCurvePct: s1TurnCurve, roadSmoothPct: s1RoadSmooth, convoyGap: Math.max(0.8, Math.min(2.5, Number(state.trip.convoyGap) || 1.4)) });
  allCoords = allCoords.concat(leg1Coords);
  kmCursor = leg1Tbl.totalKm;
  costCursor = leg1Cost;

  // Extra Stages (2, 3, ...): Sums cost, Real Journey Time & Halt/Wait minutes!
  let prevPt = { lat: state.end.lat, lng: state.end.lng, name: state.end.name };
  let haltCursor = 0;
  const baseStartClock = parseStartClockMinutes(state.clock.startTime);
  const s1RealMins = toSafeMins(state.trip.timeLabel, 75);
  let clockCursor = baseStartClock + s1RealMins;
  segs[0].startPt = state.start; segs[0].endPt = state.end; segs[0].haltMins = 0; segs[0].haltBeforeMins = 0;
  segs[0].coords = leg1Coords; segs[0].durSec = state.trip.durationSec;
  segs[0].realMins = s1RealMins; segs[0].clockStartMins = baseStartClock; segs[0].clockEndMins = clockCursor; segs[0].stageZoom = Number(state.trip.stageZoom) || 14.2; segs[0].stageTilt = Number.isFinite(Number(state.trip.stageTilt)) ? Number(state.trip.stageTilt) : 48; segs[0].carOffsetPct = Number.isFinite(Number(state.trip.carOffsetPct)) ? Number(state.trip.carOffsetPct) : (Number(state.camera.carOffsetPct) || 62); segs[0].roadWidth = Number(state.trip.roadWidth) || 1.0; segs[0].stageKey = 's1'; segs[0].soundMode = state.trip.soundMode || 'auto'; segs[0].rotOffset = state.vehicle.rotOffset || 0; segs[0].vehSize = Number(state.trip.vehSize) || Number(state.vehicle.size) || 1.2; segs[0].animSpeed = Math.max(0.2, Math.min(6.0, Number(state.trip.animSpeed) || Number(state.vehicle.animSpeed) || 1.0)); segs[0].cameraMode = state.trip.cameraMode || state.camera.mode || 'smooth_follow'; segs[0].variant = state.trip.variant || getDefaultVariant(state.routeMode); segs[0].flightColor = state.trip.flightColor || '#00f0ff'; segs[0].roadPatternSlug = state.trip.roadPatternSlug || getDefaultRoadPatternSlug(state.routeMode); segs[0].roadLightsOn = Boolean(state.trip.roadLightsOn); segs[0].roadLightStyle = state.trip.roadLightStyle || 'wedding_colorful'; segs[0].roadLightGap = Number(state.trip.roadLightGap) || 64; segs[0].roadLightScale = Number(state.trip.roadLightScale) || 1.15; segs[0].headlightMode = state.trip.headlightMode || 'auto'; segs[0].convoyCount = Math.max(1, Math.min(7, Number(state.trip.convoyCount) || 1)); segs[0].leadCarDecor = Boolean(state.trip.leadCarDecor); segs[0].showLabels = Boolean(state.trip.showLabels); segs[0].labelFilter = state.trip.labelFilter || 'popular_cities'; segs[0].labelStyle = state.trip.labelStyle || 'upright'; segs[0].labelSize = Number(state.trip.labelSize) || 1.0; segs[0].modelAssetSlug = state.trip.modelAssetSlug || ''; segs[0].trainCoaches = Number(state.trainCoaches) || 5;
  for (const lg of (state.legs || [])) {
    if (!Number.isFinite(lg.lat) || !Number.isFinite(lg.lng)) continue;
    const lgMode = lg.mode || 'road';
    const lgHasCustom = (lgMode === 'road' || lgMode === 'bike' || lgMode === 'walk') && Array.isArray(lg.customCoords) && lg.customCoords.length >= 2;
    const lcRaw = lgHasCustom
      ? lg.customCoords.map((c) => [Number(c[0]), Number(c[1])])
      : await fetchRouteCoords(prevPt, lg, lgMode);
    const lgTurnCurve = Math.max(0, Math.min(100, Number.isFinite(Number(lg.turnCurvePct)) ? Number(lg.turnCurvePct) : 25));
    const lgRoadSmooth = Math.max(0, Math.min(100, Number.isFinite(Number(lg.roadSmoothPct)) ? Number(lg.roadSmoothPct) : 0));
    const lc = (lgMode === 'road' || lgMode === 'bike')
      ? shapeRoadCoords(lcRaw, { turnCurvePct: lgTurnCurve, roadSmoothPct: lgRoadSmooth })
      : lcRaw;
    const lt = buildRouteTable(lc);
    const lCost = Number(lg.cost) || 0;
    const hMins = Math.max(0, Number(lg.haltMins) || 0);
    const rMins = toSafeMins(lg.realTime, 30);
    haltCursor += hMins;
    const segClockStart = clockCursor + hMins;
    const segClockEnd = segClockStart + rMins;
    segs.push({
      kmStart: kmCursor, kmEnd: kmCursor + lt.totalKm,
      coordStartIdx: Math.max(0, allCoords.length - 1),
      costStart: costCursor, costEnd: costCursor + lCost,
      mode: lg.mode || 'road',
      haltMins: hMins,
      haltBeforeMins: haltCursor,
      realMins: rMins,
      clockStartMins: segClockStart,
      clockEndMins: segClockEnd,
      startPt: { ...prevPt },
      endPt: { lat: lg.lat, lng: lg.lng, name: lg.name || 'Stage End', mediaEl: lg.mediaEl || null, pinSize: lg.pinSize || 1.2 },
      rawCoords: lcRaw,
      coords: lc,
      turnCurvePct: lgTurnCurve,
      roadSmoothPct: lgRoadSmooth,
      convoyGap: Math.max(0.8, Math.min(2.5, Number(lg.convoyGap) || 1.4)),
      durSec: Math.max(3, Number(lg.durSec) || 12),
      stageZoom: Number(lg.stageZoom) || 14.2,
      stageTilt: Number.isFinite(Number(lg.stageTilt)) ? Number(lg.stageTilt) : 48,
      carOffsetPct: Number.isFinite(Number(lg.carOffsetPct)) ? Number(lg.carOffsetPct) : (Number(state.camera.carOffsetPct) || 62),
      roadWidth: Number(lg.roadWidth) || 1.0,
      stageKey: lg.id,
      soundMode: lg.soundMode || 'auto',
      rotOffset: Number.isFinite(lg.rotOffset) ? lg.rotOffset : (state.vehicle.rotOffset || 0),
      vehSize: Number(lg.vehSize) || Number(state.vehicle.size) || 1.2,
      animSpeed: Math.max(0.2, Math.min(6.0, Number(lg.animSpeed) || Number(state.vehicle.animSpeed) || 1.0)),
      cameraMode: lg.cameraMode || state.camera.mode || 'smooth_follow',
      variant: lg.variant || getDefaultVariant(lg.mode || 'road'),
      flightColor: lg.flightColor || '#00f0ff',
      roadPatternSlug: lg.roadPatternSlug || getDefaultRoadPatternSlug(lg.mode || 'road'),
      roadLightsOn: Boolean(lg.roadLightsOn),
      roadLightStyle: lg.roadLightStyle || 'wedding_colorful',
      roadLightGap: Number(lg.roadLightGap) || 64,
      roadLightScale: Number(lg.roadLightScale) || 1.15,
      headlightMode: lg.headlightMode || 'auto',
      convoyCount: Math.max(1, Math.min(7, Number(lg.convoyCount) || 1)),
      leadCarDecor: Boolean(lg.leadCarDecor),
      showLabels: Boolean(lg.showLabels),
      labelFilter: lg.labelFilter || 'popular_cities',
      labelStyle: lg.labelStyle || 'upright',
      labelSize: Number(lg.labelSize) || 1.0,
      modelAssetSlug: lg.modelAssetSlug || '',
      trainCoaches: Number(lg.trainCoaches) || Number(state.trainCoaches) || 5
    });
    allCoords = allCoords.concat(lc.slice(1));
    kmCursor += lt.totalKm;
    costCursor += lCost;
    clockCursor = segClockEnd;
    prevPt = { lat: lg.lat, lng: lg.lng, name: lg.name || 'Stage End' };
  }
  syncStopStageSelector(segs);

  state.legSegments = segs;
  stageSourcesSynced = false;
  const coords = allCoords;
  state.routeTable = buildRouteTable(coords);
  // Sprint 7: Always snap every stop (AI or saved) onto the exact highway line!
  if (Array.isArray(state.stops) && state.stops.length && state.routeTable) {
    state.stops.forEach((st) => {
      if (!Number.isFinite(Number(st.lat)) || !Number.isFinite(Number(st.lng))) return;
      const snappedKm = findNearestKmOnRoute(state.routeTable, Number(st.lat), Number(st.lng));
      const snappedPt = sampleAtKm(state.routeTable, snappedKm);
      st.km = snappedKm;
      if (snappedPt) {
        st.lat = snappedPt.lat;
        st.lng = snappedPt.lng;
      }
    });
  }
  setRouteReadyUI(true);
  refreshSpeedProfile();
  if (state.hook.autoFit) {
    state.hook.overviewZoom = computeSmartRouteFit(logicalW, logicalH).fitZ;
    $('inp-hook-zoom').value = state.hook.overviewZoom;
    $('val-hook-zoom').textContent = state.hook.overviewZoom.toFixed(1);
  }
  if (map) {
    try {
      ensureTrackLayers();
      syncStageGeoJsonSources();
    } catch {}
  }
  smoothBearing = getLookAheadBearing(state.routeTable, 0);
  smoothZoom = state.camera.driveZoom;
  smoothTilt = state.camera.driveTilt;
  renderFrame(curSec, true, 0.033);
  if ($('val-route-dist')) $('val-route-dist').textContent = `${state.routeTable.totalKm.toFixed(1)} km`;
  if (state.routeTable.totalKm > 0 && state.trip.durationSec > 0) {
    const kmh = Math.max(15, Math.min(600, Math.round((state.routeTable.totalKm / state.trip.durationSec) * 3600 / 25)));
    state.trip.speedKmh = kmh;
    if ($('inp-veh-speed')) $('inp-veh-speed').value = kmh;
    if ($('val-veh-speed')) $('val-veh-speed').textContent = `${kmh} km/h`;
  }
  renderMultiTrackTimeline();
  if (!isInitialBoot) toast(`✓ Ultra-Smooth Route Ready (${state.routeTable.totalKm.toFixed(1)} km)`);
}


function reshapeFromRawCoords() {
  const segs = state.legSegments;
  if (!Array.isArray(segs) || !segs.length) return;
  let allCoords = [];
  let kmCursor = 0;
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i];
    const baseRaw = Array.isArray(sg.rawCoords) && sg.rawCoords.length >= 2 ? sg.rawCoords : sg.coords;
    if (!Array.isArray(baseRaw) || baseRaw.length < 2) continue;
    const isRoadOrBike = sg.mode === 'road' || sg.mode === 'bike';
    const tc = Math.max(0, Math.min(100, Number.isFinite(Number(sg.turnCurvePct)) ? Number(sg.turnCurvePct) : 25));
    const rs = Math.max(0, Math.min(100, Number.isFinite(Number(sg.roadSmoothPct)) ? Number(sg.roadSmoothPct) : 0));
    const shaped = isRoadOrBike ? shapeRoadCoords(baseRaw, { turnCurvePct: tc, roadSmoothPct: rs }) : baseRaw.map((p) => [p[0], p[1]]);
    const lt = buildRouteTable(shaped);
    sg.coords = shaped;
    sg.kmStart = kmCursor;
    sg.kmEnd = kmCursor + lt.totalKm;
    sg.coordStartIdx = i === 0 ? 0 : Math.max(0, allCoords.length - 1);
    allCoords = i === 0 ? allCoords.concat(shaped) : allCoords.concat(shaped.slice(1));
    kmCursor += lt.totalKm;
  }
  if (allCoords.length < 2) return;
  state.routeTable = buildRouteTable(allCoords);
  if (Array.isArray(state.stops) && state.stops.length && state.routeTable) {
    state.stops.forEach((st) => {
      if (!Number.isFinite(Number(st.lat)) || !Number.isFinite(Number(st.lng))) return;
      const snappedKm = findNearestKmOnRoute(state.routeTable, Number(st.lat), Number(st.lng));
      const snappedPt = sampleAtKm(state.routeTable, snappedKm);
      st.km = snappedKm;
      if (snappedPt) {
        st.lat = snappedPt.lat;
        st.lng = snappedPt.lng;
      }
    });
  }
  refreshSpeedProfile();
  stageSourcesSynced = false;
  if (map) {
    try {
      ensureTrackLayers();
      syncStageGeoJsonSources();
    } catch {}
  }
  if ($('val-route-dist')) $('val-route-dist').textContent = `${state.routeTable.totalKm.toFixed(1)} km`;
  renderFrame(curSec, true, 0.033);
}

// Fixed Virtual 360x640 Coordinate Space — guarantees 100% 1:1 WYSIWYG Preview & MP4 Export!
const VIRTUAL_W = 360;
const VIRTUAL_H = 640;

function projectToVirtual(lngLat) {
  if (!map) return { x: 0, y: 0 };
  const p = map.project(lngLat);
  const cv = map.getCanvas ? map.getCanvas() : null;
  const cssW = (map.transform && map.transform.width > 20)
    ? map.transform.width
    : ((cv && cv.clientWidth > 20) ? cv.clientWidth : VIRTUAL_W);
  const cssH = (map.transform && map.transform.height > 20)
    ? map.transform.height
    : ((cv && cv.clientHeight > 20) ? cv.clientHeight : VIRTUAL_H);
  return {
    x: (p.x / cssW) * VIRTUAL_W,
    y: (p.y / cssH) * VIRTUAL_H
  };
}

function isLngLatVisibleIn3D(lngLat) {
  if (!map || !Array.isArray(lngLat) || lngLat.length < 2) return true;
  try {
    const cam = map.getFreeCameraOptions?.()?.position;
    if (!cam || !Number.isFinite(cam.x) || !Number.isFinite(cam.y) || !Number.isFinite(cam.z)) return true;
    const pt = maplibregl.MercatorCoordinate.fromLngLat(lngLat, 0);
    const ctr = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter(), 0);
    const lx = ctr.x - cam.x, ly = ctr.y - cam.y, lz = -cam.z;
    const vx = pt.x - cam.x, vy = pt.y - cam.y, vz = -cam.z;
    const lLen = Math.hypot(lx, ly, lz);
    const vLen = Math.hypot(vx, vy, vz);
    if (lLen < 1e-12 || vLen < 1e-12) return true;
    const cosAngle = (lx * vx + ly * vy + lz * vz) / (lLen * vLen);
    return Number.isFinite(cosAngle) && cosAngle >= 0.22;
  } catch {
    return true;
  }
}


function computeWorldBearingDeg(pBack, pFwd) {
  if (!pBack || !pFwd) return 0;
  const midLatRad = (((pBack.lat + pFwd.lat) * 0.5) * Math.PI) / 180;
  const dE = (pFwd.lng - pBack.lng) * Math.cos(midLatRad);
  const dN = pFwd.lat - pBack.lat;
  if (Math.hypot(dE, dN) < 1e-10) return 0;
  return ((Math.atan2(dE, dN) * 180) / Math.PI + 360) % 360;
}

const virtualMap = { project: (c) => projectToVirtual(c) };

function resizeCanvas() {
  if (exporting) return;
  const frame = (map && map.getContainer ? map.getContainer() : null) || $('preview-frame');
  const cv = $('overlay-canvas');
  if (!frame || !cv) return;
  const r = frame.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  logicalW = VIRTUAL_W;
  logicalH = VIRTUAL_H;
  cv.width = Math.max(100, Math.round(r.width * dpr));
  cv.height = Math.max(100, Math.round(r.height * dpr));
  if (map) map.resize();
}

// ==============================================================================
// 4. GOOGLE-MAPS-STYLE DRAGGABLE MAP PICKER (WITH LIVE PLACE NAMES TOGGLE!)
// ==============================================================================
function syncPickLabelsBtn() {
  const btn = $('btn-pick-labels');
  if (!btn) return;
  btn.textContent = state.pickShowLabels ? '🏷️ Names: ON' : '🏷️ Names: OFF';
  btn.style.borderColor = state.pickShowLabels ? '#38bdf8' : '';
  btn.style.color = state.pickShowLabels ? '#7dd3fc' : '';
}

function enterPickMode(target) {
  stopPlayback();
  pickTarget = target;
  const labels = {
    start: '🟢 Drag Map → Lock Start',
    end: '🔴 Drag Map → Lock End',
    stop: '🚩 Drag Map → Lock Stop',
    shop: '🏪 Drag Map → Pin Sponsor Shop',
    leg: '🔗 Drag Map → Pin Leg Destination'
  };
  $('pick-title').textContent = labels[target] || '📌 Drag Map to Pin';
  $('inp-pick-search').value = '';
  $('dd-pick').classList.add('hidden');
  $('preview-frame').classList.add('pick-expanded');
  $('pick-overlay').classList.remove('hidden');
  $('overlay-canvas').style.opacity = '0';
  $('overlay-canvas').style.pointerEvents = 'none';
  const showRouteInPicker = (target === 'stop' || target === 'shop' || target === 'leg');
  if (map) {
    if (showRouteInPicker) {
      // STAY on the exact same map with ONLY the bright Selected-Stage Route visible (NO new map!)
      state.pickShowLabels = (state.mapStyle === 'hybrid_sat');
      syncPickLabelsBtn();
      ensureTrackLayers();
      setTrackModeVisibility('none');
      const guideCoords = getSelectedStageCoords(target === 'shop' ? 'sel-promo-stage' : 'sel-stop-stage');
      map.getSource('ms-pick-guide-src')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: guideCoords } });
      if (map.getLayer('ms-pick-guide-glow')) map.setLayoutProperty('ms-pick-guide-glow', 'visibility', 'visible');
      if (map.getLayer('ms-pick-guide-core')) map.setLayoutProperty('ms-pick-guide-core', 'visibility', 'visible');
      const midPt = guideCoords.length ? guideCoords[Math.floor(guideCoords.length / 2)] : [state.start.lng, state.start.lat];
      $('pick-coords-live').textContent = `${midPt[1].toFixed(5)}, ${midPt[0].toFixed(5)}`;
      setTimeout(() => {
        map.resize();
        map.easeTo({ center: midPt, pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 280 });
      }, 35);
    } else {
      setTrackModeVisibility('none');
      state.pickShowLabels = true;
      syncPickLabelsBtn();
      map.setStyle(buildMapStyleSpec('hybrid_sat'));
      const focus = target === 'end' ? state.end : state.start;
      $('pick-coords-live').textContent = `${focus.lat.toFixed(5)}, ${focus.lng.toFixed(5)}`;
      setTimeout(() => {
        map.resize();
        map.easeTo({ center: [focus.lng, focus.lat], zoom: Math.max(13.2, map.getZoom()), pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 });
      }, 45);
    }
  }
}

$('btn-pick-labels').addEventListener('click', () => {
  state.pickShowLabels = !state.pickShowLabels;
  syncPickLabelsBtn();
  if (map) map.setStyle(buildMapStyleSpec(state.pickShowLabels ? 'hybrid_sat' : state.mapStyle));
});

function exitPickMode() {
  pickTarget = null;
  $('preview-frame').classList.remove('pick-expanded');
  $('pick-overlay').classList.add('hidden');
  $('overlay-canvas').style.opacity = '1';
  $('overlay-canvas').style.pointerEvents = 'auto';
  if (map && map.getLayer('ms-pick-guide-glow')) map.setLayoutProperty('ms-pick-guide-glow', 'visibility', 'none');
  if (map && map.getLayer('ms-pick-guide-core')) map.setLayoutProperty('ms-pick-guide-core', 'visibility', 'none');
  if (map && state.pickShowLabels && state.mapStyle !== 'hybrid_sat') {
    map.setStyle(buildMapStyleSpec(state.mapStyle));
  }
  setTimeout(() => { resizeCanvas(); renderFrame(curSec, true, 0.033); }, 80);
}

$('btn-pick-cancel').addEventListener('click', exitPickMode);
$('btn-pick-zoom-in')?.addEventListener('click', () => { if (map) map.zoomIn({ duration: 220 }); });
$('btn-pick-zoom-out')?.addEventListener('click', () => { if (map) map.zoomOut({ duration: 220 }); });
$('btn-pick-lock').addEventListener('click', () => {
  if (!pickTarget || !map) return;
  const c = map.getCenter();
  const lat = c.lat, lng = c.lng;
  const target = pickTarget;
  exitPickMode();
  if (target === 'start') {
    state.start.lat = lat; state.start.lng = lng;
    state.trip.customCoords = null;
    syncInputs(); rebuildRoute();
    toast('✓ Start Pin Locked!');
  } else if (target === 'end') {
    state.end.lat = lat; state.end.lng = lng;
    state.trip.customCoords = null;
    if (state.legs[0]) state.legs[0].customCoords = null;
    syncInputs(); rebuildRoute();
    toast('✓ End Pin Locked!');
  } else if (target === 'leg') {
    if (pickLegIndex >= 0 && state.legs[pickLegIndex]) {
      state.legs[pickLegIndex].lat = lat;
      state.legs[pickLegIndex].lng = lng;
      state.legs[pickLegIndex].customCoords = null;
      if (state.legs[pickLegIndex + 1]) state.legs[pickLegIndex + 1].customCoords = null;
      pickLegIndex = -1;
    } else {
      state.legs.push({ id: `leg_${Date.now()}`, name: `Stage ${state.legs.length + 2} End`, lat, lng, mode: 'road', cost: 100, haltMins: 0, durSec: 12, pinSize: 1.2 });
      openStageIdx = state.legs.length;
    }
    markDirty();
    renderLegsList();
  updateReadinessChecklist();
  updateReadinessChecklist();
    rebuildRoute();
  } else if (target === 'shop') {
    const km = state.routeTable ? findNearestKmOnRoute(state.routeTable, lat, lng) : 0;
    if (pickShopIndex >= 0 && state.shops[pickShopIndex]) {
      state.shops[pickShopIndex].lat = lat;
      state.shops[pickShopIndex].lng = lng;
      state.shops[pickShopIndex].km = km;
      pickShopIndex = -1;
      toast('✓ 3D Sponsor Shop moved!');
    } else {
      state.shops.push({
        id: `shop_${Date.now()}`,
        name: 'शर्मा स्वीट्स, जौनपुर',
        offer: '20% OFF • स्पेशल ऑफर',
        lat, lng, km,
        color: '#facc15',
        orbitZoom: true,
        orbitSec: 3.2,
        enabled: true
      });
      toast('✓ 3D Sponsor Shop pinned!');
    }
    markDirty();
    renderShopsList();
    renderFrame(curSec, true, 0.033);
  } else if (target === 'stop') {
    const km = state.routeTable ? findNearestKmOnRoute(state.routeTable, lat, lng) : 0;
    if (pickStopIndex >= 0 && state.stops[pickStopIndex]) {
      state.stops[pickStopIndex].lat = lat;
      state.stops[pickStopIndex].lng = lng;
      state.stops[pickStopIndex].km = km;
      pickStopIndex = -1;
      toast('✓ Stop position updated!');
      markDirty();
      renderStopsList();
      renderFrame(curSec, true, 0.033);
    } else {
      const nm = window.prompt('🚩 Highway Stop Name:', 'बाज़ार स्टॉप');
      if (nm && nm.trim()) {
        state.stops.push({ id: `st_${Date.now()}`, name: nm.trim(), lat, lng, km, isPromo: false, enabled: true, color: state.stops.length % 2 === 0 ? 'green' : 'yellow' });
        markDirty();
        renderStopsList();
        renderFrame(curSec, true, 0.033);
      }
    }
  }
});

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
      state.start.name = item.name; state.start.lat = item.lat; state.start.lng = item.lng;
      state.trip.customCoords = null;
      syncInputs(); rebuildRoute();
    }
  });
  attachSmartSearch({
    inputEl: $('inp-end-search'),
    listEl: $('dd-end'),
    getRegion: () => 'india_hi',
    getMode: () => state.routeMode,
    onSelect: (item) => {
      state.end.name = item.name; state.end.lat = item.lat; state.end.lng = item.lng;
      state.trip.customCoords = null;
      if (state.legs[0]) state.legs[0].customCoords = null;
      syncInputs(); rebuildRoute();
    }
  });
  attachSmartSearch({
    inputEl: $('inp-pick-search'),
    listEl: $('dd-pick'),
    getRegion: () => 'india_hi',
    getMode: () => 'road',
    onSelect: (item) => {
      if (map) map.easeTo({ center: [item.lng, item.lat], zoom: 14.8, pitch: 0, bearing: 0, duration: 380 });
      if (pickTarget === 'start' && !/^-?\d/.test(item.name)) state.start.name = item.name;
      if (pickTarget === 'end' && !/^-?\d/.test(item.name)) state.end.name = item.name;
    }
  });
}

$('btn-clear-start').addEventListener('click', () => { $('inp-start-search').value = ''; $('inp-start-search').focus(); $('dd-start').classList.add('hidden'); });
$('btn-clear-end').addEventListener('click', () => { $('inp-end-search').value = ''; $('inp-end-search').focus(); $('dd-end').classList.add('hidden'); });
$('btn-edit-start').addEventListener('click', () => $('panel-edit-start').classList.toggle('hidden'));
$('btn-edit-end').addEventListener('click', () => $('panel-edit-end').classList.toggle('hidden'));

$('inp-start-label').addEventListener('input', (e) => { state.start.name = e.target.value; syncAutoHudTitle(); renderFrame(curSec, true, 0.033); });
$('inp-end-label').addEventListener('input', (e) => { state.end.name = e.target.value; syncAutoHudTitle(); syncStage1Accordion(); renderLegsList(); renderFrame(curSec, true, 0.033); });
$('inp-start-coords').addEventListener('change', (e) => {
  const p = parseGoogleCoords(e.target.value);
  if (p) { state.start.lat = p.lat; state.start.lng = p.lng; state.trip.customCoords = null; syncInputs(); rebuildRoute(); } else toast('Format: 25.74944, 82.68494');
});
$('inp-end-coords').addEventListener('change', (e) => {
  const p = parseGoogleCoords(e.target.value);
  if (p) { state.end.lat = p.lat; state.end.lng = p.lng; state.trip.customCoords = null; if (state.legs[0]) state.legs[0].customCoords = null; syncInputs(); rebuildRoute(); } else toast('Format: 25.66260, 82.19550');
});
$('inp-start-pin-size').addEventListener('input', (e) => { state.start.pinSize = Number(e.target.value); $('val-start-pin-size').textContent = `${state.start.pinSize.toFixed(1)}x`; renderFrame(curSec, true, 0.033); });
$('inp-end-pin-size').addEventListener('input', (e) => { state.end.pinSize = Number(e.target.value); $('val-end-pin-size').textContent = `${state.end.pinSize.toFixed(1)}x`; renderFrame(curSec, true, 0.033); });
$('inp-end-bigtext').addEventListener('input', (e) => { state.end.bigText = e.target.value; renderFrame(curSec, true, 0.033); });

function bindPinMedia(inputId, target) {
  $(inputId).addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const url = URL.createObjectURL(f);
    if (f.type.startsWith('video/')) {
      const v = document.createElement('video');
      v.src = url; v.muted = true; v.loop = true; v.playsInline = true;
      v.onloadeddata = () => { v.play().catch(() => {}); target.mediaEl = v; renderFrame(curSec, true, 0.033); toast('✓ Pin Video set!'); };
    } else {
      const im = new Image();
      im.onload = () => { target.mediaEl = im; renderFrame(curSec, true, 0.033); toast('✓ Pin Image set!'); };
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
        state.keyframes.splice(idx, 1); renderKeyframes(); renderFrame(curSec, true, 0.033);
      } else {
        stopPlayback(); curSec = kf.sec; renderFrame(curSec, true, 0.033);
      }
    });
    list.appendChild(chip);
  });
}

$('btn-add-kf')?.addEventListener('click', () => {
  const angleMode = $('inp-kf-angle')?.value || 'driving';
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
  for (const k of sorted) { if (k.sec <= s) prev = k; else if (!next) next = k; }
  const evalKf = (k) => ({
    zoom: k.zoom, tilt: k.tilt,
    bear: k.angleMode === 'topdown' ? 0 : k.angleMode === 'orbit' ? (baseBear + 35) % 360 : baseBear
  });
  if (prev && next) {
    const t = easeInOutCubic((s - prev.sec) / Math.max(0.05, next.sec - prev.sec));
    const a = evalKf(prev), b = evalKf(next);
    return { zoom: a.zoom + (b.zoom - a.zoom) * t, tilt: a.tilt + (b.tilt - a.tilt) * t, bear: lerpAngle(a.bear, b.bear, t) };
  }
  if (prev) return evalKf(prev);
  return { zoom: baseZoom, tilt: baseTilt, bear: baseBear };
}

// ==============================================================================
// 6. CUSTOM 3D .GLB + DRAGGABLE LOGO + GEOJSON + STOPS
// ==============================================================================
function loadVehicleFile(file, skipSave = false) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    glbEngine.loadMainGlb(file, ({ hasAnim }) => {
      state.vehicle.customType = 'glb'; state.vehicle.customImg = null;
      $('lbl-veh-status').textContent = `✓ 3D GLB Loaded: ${file.name.slice(0, 22)}${hasAnim ? ' (Anim)' : ''}`;
      if (!skipSave) { vaultSet('jaunpur_vehicle_file', { name: file.name, type: file.type, blob: file }); toast('✓ 3D .GLB Vehicle Saved!'); }
      renderFrame(curSec, true, 0.033);
    });
  } else {
    const im = new Image();
    im.onload = () => {
      state.vehicle.customType = 'image'; state.vehicle.customImg = im;
      $('lbl-veh-status').textContent = `✓ Image Loaded: ${file.name.slice(0, 22)}`;
      if (!skipSave) vaultSet('jaunpur_vehicle_file', { name: file.name, type: file.type, blob: file });
      renderFrame(curSec, true, 0.033);
    };
    im.src = URL.createObjectURL(file);
  }
}
async function restoreSavedVehicle() {
  const rec = await vaultGet('jaunpur_vehicle_file');
  if (rec?.blob) loadVehicleFile(new File([rec.blob], rec.name, { type: rec.type }), true);
}
$('inp-veh-glb').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) loadVehicleFile(f); });
$('btn-glb-rot').addEventListener('click', () => { state.vehicle.rotOffset = (state.vehicle.rotOffset + Math.PI / 2) % (Math.PI * 2); renderFrame(curSec, true, 0.033); });
$('btn-glb-clear').addEventListener('click', async () => { state.vehicle.customType = null; state.vehicle.customImg = null; await vaultDel('jaunpur_vehicle_file'); $('lbl-veh-status').textContent = 'Built-in Vehicle active'; renderFrame(curSec, true, 0.033); });


const previewFrame = $('preview-frame');
previewFrame.addEventListener('pointerdown', (e) => {
  if (e.target && typeof e.target.closest === 'function' && e.target.closest('button, input, select, .fs-exit-btn, .fs-playback-bar, .fs-topbar, .fs-controls')) return;
  if (pickTarget) return;
  const r = previewFrame.getBoundingClientRect();
  const mx = ((e.clientX - r.left) / r.width) * logicalW;
  const my = ((e.clientY - r.top) / r.height) * logicalH;

  // 0. Picture-in-Picture (PiP) Image Layers
  for (let i = lastPipRects.length - 1; i >= 0; i--) {
    const o = lastPipRects[i];
    if (mx >= o.x && mx <= o.x + o.w && my >= o.y && my <= o.y + o.h) {
      draggingPipId = o.id; e.stopPropagation(); previewFrame.setPointerCapture(e.pointerId);
      return;
    }
  }
  // 1. Custom Timeline Overlays
  for (let i = lastOverlayRects.length - 1; i >= 0; i--) {
    const o = lastOverlayRects[i];
    if (mx >= o.x - 8 && mx <= o.x + o.w + 8 && my >= o.y - 8 && my <= o.y + o.h + 8) {
      draggingOverlayId = o.id; e.stopPropagation(); previewFrame.setPointerCapture(e.pointerId);
      return;
    }
  }
  // 2. Live Analog/Digital Clock
  if (lastClockRect && state.clock.enabled !== false &&
      mx >= lastClockRect.x - 8 && mx <= lastClockRect.x + lastClockRect.w + 8 &&
      my >= lastClockRect.y - 8 && my <= lastClockRect.y + lastClockRect.h + 8) {
    draggingClock = true; e.stopPropagation(); previewFrame.setPointerCapture(e.pointerId);
    return;
  }
  // 2b. Live 💰 Cost Chip
  if (lastCostRect && state.costChip.enabled !== false &&
      mx >= lastCostRect.x - 8 && mx <= lastCostRect.x + lastCostRect.w + 8 &&
      my >= lastCostRect.y - 8 && my <= lastCostRect.y + lastCostRect.h + 8) {
    draggingCost = true; e.stopPropagation(); previewFrame.setPointerCapture(e.pointerId);
    return;
  }
  // 2c. Live 📍 KM Chip
  if (lastKmRect && state.kmChip.enabled !== false &&
      mx >= lastKmRect.x - 8 && mx <= lastKmRect.x + lastKmRect.w + 8 &&
      my >= lastKmRect.y - 8 && my <= lastKmRect.y + lastKmRect.h + 8) {
    draggingKm = true; e.stopPropagation(); previewFrame.setPointerCapture(e.pointerId);
    return;
  }
  // 3. Top Route Progress HUD
  if (lastHudRect && state.hud.enabled !== false &&
      mx >= lastHudRect.x && mx <= lastHudRect.x + lastHudRect.w &&
      my >= lastHudRect.y && my <= lastHudRect.y + lastHudRect.h) {
    draggingHud = true; e.stopPropagation(); previewFrame.setPointerCapture(e.pointerId);
    return;
  }
  // 4. Outro Ending CTA / Summary Card
  if (lastOutroRect &&
      mx >= lastOutroRect.x && mx <= lastOutroRect.x + lastOutroRect.w &&
      my >= lastOutroRect.y && my <= lastOutroRect.y + lastOutroRect.h) {
    draggingOutro = true; e.stopPropagation(); previewFrame.setPointerCapture(e.pointerId);
  }
}, true);
previewFrame.addEventListener('pointermove', (e) => {
  if (!draggingClock && !draggingCost && !draggingKm && !draggingHud && !draggingOutro && !draggingOverlayId && !draggingPipId) return;
  const r = previewFrame.getBoundingClientRect();
  const xPct = Math.max(5, Math.min(95, ((e.clientX - r.left) / r.width) * 100));
  const yPct = Math.max(2, Math.min(94, ((e.clientY - r.top) / r.height) * 100));
  if (draggingPipId) {
    const pp = (state.pips || []).find((x) => x.id === draggingPipId);
    if (pp) { pp.xPct = xPct; pp.yPct = yPct; markDirty(); renderFrame(curSec, true, 0.033); }
  } else if (draggingOverlayId) {
    const ov = state.overlays.find((o) => o.id === draggingOverlayId);
    if (ov) { ov.xPct = xPct; ov.yPct = yPct; markDirty(); renderFrame(curSec, true, 0.033); }
  } else if (draggingClock) {
    state.clock.xPct = xPct;
    state.clock.yPct = yPct;
  } else if (draggingCost) {
    state.costChip.xPct = xPct;
    state.costChip.yPct = yPct;
  } else if (draggingKm) {
    state.kmChip.xPct = xPct;
    state.kmChip.yPct = yPct;
    markDirty();
    renderFrame(curSec, true, 0.033);
  } else if (draggingHud) {
    state.hud.yPct = Math.max(1, Math.min(82, yPct));
    markDirty();
    renderFrame(curSec, true, 0.033);
  } else if (draggingOutro) {
    state.outro.yPct = Math.max(6, Math.min(88, Number(yPct.toFixed(1))));
    markDirty();
    renderFrame(curSec, true, 0.033);
  }
});
previewFrame.addEventListener('pointerup', () => {
  draggingClock = false; draggingCost = false; draggingKm = false; draggingHud = false; draggingOutro = false; draggingOverlayId = null; draggingPipId = null;
});
let openStopIdx = -1;
function renderStopsList() {
  const wrap = $('stops-list'); wrap.innerHTML = '';
  if (!state.stops.length) {
    wrap.innerHTML = '<div class="hint" style="text-align:center;padding:8px;">Abhi koi stop nahi hai — AI se generate karein ya + Pin Stop dabayein.</div>';
    return;
  }
  state.stops.forEach((st, idx) => {
    const div = document.createElement('div');
    div.className = 'stop-card';
    const on = st.enabled !== false;
    const isOpen = (openStopIdx === idx) || (openStopIdx === -1 && idx === state.stops.length - 1);
    div.innerHTML = `
      <div class="stop-head" data-act="acc" style="cursor:pointer;">
        <label class="row" style="font-size:11px;gap:5px;cursor:pointer;"><input type="checkbox" ${on ? 'checked' : ''} data-act="toggle" /> 🚩 Stop (${(st.km || 0).toFixed(1)} km)</label>
        <div style="display:flex;gap:4px">
          <button type="button" class="btn-xs" data-act="move" title="Move Stop on Map">📍 Move</button>
          <button type="button" class="btn-xs btn-danger" data-act="del">✕</button>
        </div>
      </div>
      <div class="acc-body ${isOpen ? '' : 'collapsed'}">
      <input type="text" value="${st.name || ''}" data-act="name" placeholder="Stop Name..." style="margin-top:4px" />
      <input type="text" value="${Number(st.lat).toFixed(5)}, ${Number(st.lng).toFixed(5)}" data-act="coords" placeholder="Lat, Lng (e.g. 25.7397, 82.6484)" style="margin-top:4px;font-size:11px;" />
      <div class="row" style="margin-top:4px;gap:4px">
        <select data-act="fx" style="flex:1;font-size:11px;">
          <option value="none" ${(!st.fx || st.fx === 'none') ? 'selected' : ''}>No Burst</option>
          <option value="confetti" ${st.fx === 'confetti' ? 'selected' : ''}>🎉 Confetti</option>
          <option value="balloons" ${st.fx === 'balloons' ? 'selected' : ''}>🎈 Balloons</option>
          <option value="sparkles" ${st.fx === 'sparkles' ? 'selected' : ''}>✨ Sparkles</option>
        </select>
        <select data-act="fxInt" style="width:74px;font-size:11px;">
          <option value="low" ${st.fxIntensity === 'low' ? 'selected' : ''}>Low</option>
          <option value="med" ${(!st.fxIntensity || st.fxIntensity === 'med') ? 'selected' : ''}>Med</option>
          <option value="high" ${st.fxIntensity === 'high' ? 'selected' : ''}>High</option>
        </select>
      </div>
      </div>
    `;
    div.querySelector('[data-act="acc"]').addEventListener('click', (ev) => { if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'BUTTON') return; openStopIdx = isOpen ? -2 : idx; renderStopsList(); });
    div.querySelector('[data-act="toggle"]').addEventListener('change', (e) => { st.enabled = e.target.checked; markDirty(); renderFrame(curSec, true, 0.033); });
    div.querySelector('[data-act="move"]').addEventListener('click', () => { pickStopIndex = idx; enterPickMode('stop'); });
    div.querySelector('[data-act="del"]').addEventListener('click', () => { state.stops.splice(idx, 1); markDirty(); renderStopsList(); renderFrame(curSec, true, 0.033); });
    div.querySelector('[data-act="name"]').addEventListener('input', (e) => { st.name = e.target.value; markDirty(); renderFrame(curSec, true, 0.033); });
    div.querySelector('[data-act="coords"]').addEventListener('change', (e) => {
      const parsed = parseGoogleCoords(e.target.value);
      if (parsed) {
        st.lat = parsed.lat; st.lng = parsed.lng;
        st.km = state.routeTable ? findNearestKmOnRoute(state.routeTable, parsed.lat, parsed.lng) : 0;
        markDirty(); renderStopsList(); renderFrame(curSec, true, 0.033); toast('✓ Stop exact Lat, Lng updated!');
      }
    });
    div.querySelector('[data-act="fx"]').addEventListener('change', (e) => { st.fx = e.target.value; markDirty(); renderFrame(curSec, true, 0.033); });
    div.querySelector('[data-act="fxInt"]').addEventListener('change', (e) => { st.fxIntensity = e.target.value; markDirty(); renderFrame(curSec, true, 0.033); });
    wrap.appendChild(div);
  });
}

$('btn-ai-stops').addEventListener('click', async () => {
  const btn = $('btn-ai-stops'); btn.disabled = true; btn.textContent = '⏳ Generating...';
  try {
    const r = await fetch('/api/ai-stops', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify((() => {
        const sIdx = parseInt($('sel-stop-stage')?.value || '0', 10) || 0;
        const seg = (state.legSegments && state.legSegments[sIdx]) ? state.legSegments[sIdx] : null;
        return {
          mode: seg ? seg.mode : state.routeMode,
          query: $('inp-ai-stops-prompt').value.trim(),
          start: seg?.startPt?.name || state.start.name,
          end: seg?.endPt?.name || state.end.name
        };
      })())
    });
    const d = await r.json();
    if (d.ok && Array.isArray(d.stops)) {
      d.stops.forEach((s, i) => {
        const km = state.routeTable ? findNearestKmOnRoute(state.routeTable, s.lat, s.lng) : 0;
        const snapped = state.routeTable ? sampleAtKm(state.routeTable, km) : null;
        state.stops.push({
          id: `ai_${Date.now()}_${i}`,
          ...s,
          lat: snapped ? snapped.lat : Number(s.lat),
          lng: snapped ? snapped.lng : Number(s.lng),
          km,
          enabled: true,
          color: i % 2 === 0 ? 'green' : 'yellow'
        });
      });
      renderStopsList(); renderFrame(curSec, true, 0.033); toast(`✨ ${d.stops.length} stops added!`);
    } else toast(d.error || 'AI stops unavailable');
  } finally { btn.disabled = false; btn.textContent = '✨ Generate Stops with AI'; }
});

// ==============================================================================
// 7. OLD-APP BUTTER-SMOOTH DRIVING PHYSICS + PREMIUM FRAME RENDERER
// ==============================================================================
function getActiveStageSegment(km) {
  const segs = state.legSegments;
  if (!Array.isArray(segs) || !segs.length) return null;
  for (let i = 0; i < segs.length; i++) {
    if (km <= segs[i].kmEnd + 0.001 || i === segs.length - 1) return segs[i];
  }
  return segs[segs.length - 1];
}

let lastAppliedRoadWidth = null;
function applyRoadWidthScale(scale = 1.0) {
  if (!map || !map.isStyleLoaded()) return;
  const s = Math.max(0.6, Math.min(1.8, Number(scale) || 1.0));
  if (lastAppliedRoadWidth !== null && Math.abs(lastAppliedRoadWidth - s) < 0.005) return;
  lastAppliedRoadWidth = s;
  const widths = [
    ['ms-road-casing', 14 * s],
    ['ms-road-asphalt', 10.5 * s],
    ['ms-road-dash', 2.0 * s],
    ['ms-road-done-line', 4.5 * s],
    ['ms-rail-ballast', 16 * s],
    ['ms-rail-ties', 13.5 * s],
    ['ms-rail-steel-outer', 7.2 * s],
    ['ms-rail-steel-inner', 4.0 * s],
    ['ms-rail-done-glow', 2.8 * s]
  ];
  for (const [lid, wVal] of widths) {
    if (map.getLayer(lid)) {
      try { map.setPaintProperty(lid, 'line-width', wVal); } catch {}
    }
  }
}

function getDynamicTurnZoom(km) {
  const activeSeg = getActiveStageSegment(km);
  const baseZ = Number(activeSeg?.stageZoom) || Number(state.trip.stageZoom) || state.camera.driveZoom || 14.2;
  let target = baseZ;
  if (!state.camera.dynamicZoom || !state.routeTable) return target;
  for (const t of state.routeTable.turns) {
    const d = Math.abs(km - t.km);
    if (d < 0.75) {
      const prox = 1 - d / 0.75;
      const bell = 0.5 - 0.5 * Math.cos(prox * Math.PI);
      target = Math.max(target, Math.min(17.5, baseZ + bell * (0.85 + 0.4 * t.sev)));
    }
  }
  return target;
}
function drawIntroWaypointPop(ctx, x, y, reached, popAge = 0, colorHex = '#10b981') {
  ctx.save();
  if (!reached) {
    // Subtle muted white dot before neon trace reaches this junction
    ctx.beginPath();
    ctx.arc(x, y, 6.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.stroke();
  } else {
    // Bright colorful glow + pop ring as soon as neon trace hits this waypoint
    const pop = Math.min(1, Math.max(0, popAge));
    const ringR = 7 + pop * 9;
    const ringAlpha = Math.max(0.18, 0.85 * (1 - pop * 0.65));
    ctx.shadowColor = colorHex;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = colorHex;
    ctx.globalAlpha = ringAlpha;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, 5.4, 0, Math.PI * 2);
    ctx.fillStyle = colorHex;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(x, y, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  ctx.restore();
}

function renderFrame(sec, instant = false, dtHint = 0.033) {
  const cv = $('overlay-canvas');
  if (!cv || !map || pickTarget) return;
  if (!state.routeTable) {
    const ctx0 = cv.getContext('2d');
    logicalW = VIRTUAL_W;
    logicalH = VIRTUAL_H;
    ctx0.setTransform(cv.width / VIRTUAL_W, 0, 0, cv.height / VIRTUAL_H, 0, 0);
    ctx0.clearRect(0, 0, VIRTUAL_W, VIRTUAL_H);
    try { setTrackModeVisibility('none'); } catch {}
    if (state.start && Number.isFinite(Number(state.start.lat)) && Number.isFinite(Number(state.start.lng))) {
      const sp0 = projectToVirtual([state.start.lng, state.start.lat]);
      drawRadarPin(ctx0, sp0.x, sp0.y, 19 * (state.start.pinSize || 1.0), state.start.name || 'Start', '#22c55e', state.start.mediaEl, 1, 0, '', VIRTUAL_W, { photoZoom: state.start.photoZoom || 1.0 });
    }
    // Subtle bottom pill hint prompting user to set destination or use AI Chat
    const hintText = 'Destination set karein ya AI Chat me route bhejein';
    ctx0.save();
    ctx0.font = '600 11px "Noto Sans Devanagari", "Inter", sans-serif';
    const tw = ctx0.measureText(hintText).width;
    const pw = Math.min(VIRTUAL_W - 24, tw + 24);
    const px = (VIRTUAL_W - pw) / 2;
    const py = VIRTUAL_H - 54;
    ctx0.fillStyle = 'rgba(7, 13, 25, 0.86)';
    ctx0.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx0.lineWidth = 1;
    ctx0.beginPath();
    ctx0.roundRect(px, py, pw, 30, 15);
    ctx0.fill();
    ctx0.stroke();
    ctx0.fillStyle = '#e2e8f0';
    ctx0.textAlign = 'center';
    ctx0.textBaseline = 'middle';
    ctx0.fillText(hintText, VIRTUAL_W / 2, py + 15);
    ctx0.restore();
    return;
  }
  const ctx = cv.getContext('2d');
  logicalW = VIRTUAL_W;
  logicalH = VIRTUAL_H;
  const w = VIRTUAL_W, h = VIRTUAL_H;
  ctx.setTransform(cv.width / VIRTUAL_W, 0, 0, cv.height / VIRTUAL_H, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const hookDur = getHookDur();
  const glideDur = state.hook.enabled ? state.trip.glideSec : 0;
  const total = getTotalSec();
  const s = Math.max(0, Math.min(total, sec));
  if (!exporting) {
    const tcStr = `${fmtSec(s)} / ${fmtSec(total)}`;
    const scrubVal = Math.round((s / Math.max(0.1, total)) * 1000);
    $('timecode-badge').textContent = tcStr;
    $('scrubber').value = scrubVal;
    if ($('fs-timecode')) $('fs-timecode').textContent = tcStr;
    if ($('fs-scrubber')) $('fs-scrubber').value = scrubVal;
  }

  const startClockMins = parseStartClockMinutes(state.clock.startTime);
  const tripRealMins = toSafeMins(state.trip.timeLabel, 75);
  const finalEnd = getFinalDestination();
  const smartFit = computeSmartRouteFit(w, h);
  const midLng = smartFit.centerLng;
  const midLat = smartFit.centerLat;
  const accent = state.brand.accent || '#38bdf8';
  const fitZ = smartFit.fitZ;
  const overviewBaseZ = fitZ;

  // PHASE 1: 4 CREATIVE CINEMATIC OPENING HOOKS (Big Bold Pop Title, ZERO Clock Overlap!)
  const neonCol = state.hook.neonColor || '#00f0ff';
  if (s < hookDur) {
    setTrackModeVisibility('none');
    const kAll = s / Math.max(0.1, hookDur);
    const traceStart = hookDur * 0.08, traceEnd = hookDur * 0.82;
    const rawTraceProg = s <= traceStart ? 0 : Math.min(1, (s - traceStart) / (traceEnd - traceStart));
    const traceProg = easeInOutCubic(rawTraceProg);
    const endPop = s < traceEnd ? 0 : easeOutBack(Math.min(1, (s - traceEnd) / Math.max(0.1, hookDur - traceEnd)));

    let camCenter = [midLng, midLat];
    let camZ = overviewBaseZ;
    let camPitch = 0;
    let camBear = 0;

    if (state.hook.style === 'cinematic_tilt') {
      // Pattern 1: Gentle fitZ-0.25 -> fitZ settle (max 14 deg pitch, 0 deg bearing) so BOTH pins stay 100% inside frame!
      const e = easeInOutCubic(kAll);
      camZ = Math.max(2.0, overviewBaseZ - 0.25) + e * 0.25;
      camPitch = e * 14;
      camBear = 0;
    } else if (state.hook.style === 'pulse_laser') {
      // Pattern 2: High-Energy Radar Pulse + Fast Laser Strike
      camZ = Math.max(2.0, overviewBaseZ - 0.20) + Math.sin(kAll * Math.PI) * 0.20;
      camPitch = 12;
      camBear = 0;
    } else if (state.hook.style === 'neon_pan') {
      // Pattern 3: Neon Track Pan
      const tipPose = sampleRouteAt(state.routeTable, easeInOutCubic(traceProg));
      camCenter = [tipPose.lng, tipPose.lat];
      camZ = Math.min(11.6, Math.max(overviewBaseZ + 0.6, fitZ + 0.7));
      camPitch = 18;
    } else if (state.hook.style === 'fast_dive') {
      // Pattern 4: Rocket Dive straight into Start Pin
      const diveT = easeInOutCubic(kAll);
      camCenter = [midLng + (state.start.lng - midLng) * diveT, midLat + (state.start.lat - midLat) * diveT];
      camZ = overviewBaseZ + diveT * 2.4;
      camPitch = diveT * 36;
    }

    map.jumpTo({ center: camCenter, zoom: camZ, pitch: camPitch, bearing: camBear, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
    const sPt = projectToVirtual([state.start.lng, state.start.lat]);
    const roadEndC = state.routeTable.coords[state.routeTable.coords.length - 1];
    const ePt = projectToVirtual(roadEndC || [finalEnd.lng, finalEnd.lat]);

    if (state.clock.sunlightOn) drawDirectionalSunlight(ctx, w, h, startClockMins / 60, camBear);
    // Distance-uniform slicing by real km so Road+Flight mixed routes trace smoothly with ZERO jump!
    const totalIntroKm = state.routeTable?.totalKm || 0;
    const targetDistKm = totalIntroKm * traceProg;
    let tip = null;
    if (traceProg > 0.005 && state.routeTable && totalIntroKm > 0) {
      const introSteps = Math.max(24, Math.min(96, Math.round(96 * traceProg) + 12));
      const introSlice = [];
      for (let ii = 0; ii <= introSteps; ii++) {
        const dp = sampleAtKm(state.routeTable, (targetDistKm * ii) / introSteps);
        if (dp) introSlice.push([dp.lng, dp.lat]);
      }
      if (introSlice.length >= 2) {
        tip = drawNeonLaser(ctx, virtualMap, introSlice, 1, neonCol, w, h);
      }
    }
    if (tip && traceProg > 0.02 && traceProg < 0.99 && state.hook.style !== 'pulse_laser') {
      drawMiniHookVehicle(ctx, tip, state.routeMode);
    }
    const startPop = easeOutBack(Math.min(1, s / 0.22));
    drawRadarPin(ctx, sPt.x, sPt.y, 21 * state.start.pinSize, state.start.name, '#22c55e', state.start.mediaEl, startPop, s, '', w, { photoZoom: state.start.photoZoom });
    // Intermediate Stage Waypoints: subtle white dot before neon arrives -> vibrant emerald/amber pop glow on touch!
    if (Array.isArray(state.legSegments) && state.legSegments.length > 1) {
      const popPalette = ['#10b981', '#f59e0b', '#38bdf8', '#a855f7'];
      for (let i = 0; i < state.legSegments.length - 1; i++) {
        const sg = state.legSegments[i];
        if (sg.mode === 'walk' || !sg.endPt) continue;
        const wp = projectToVirtual([sg.endPt.lng, sg.endPt.lat]);
        const wpKm = Number(sg.kmEnd) || 0;
        const reached = traceProg > 0.005 && targetDistKm >= wpKm;
        const popAge = reached ? Math.min(1, (targetDistKm - wpKm) / Math.max(1, totalIntroKm * 0.14)) : 0;
        drawIntroWaypointPop(ctx, wp.x, wp.y, reached, popAge, popPalette[i % popPalette.length]);
      }
    }
    if (endPop > 0.01) {
      drawRadarPin(ctx, ePt.x, ePt.y, 23 * (finalEnd.pinSize || state.end.pinSize), finalEnd.name, '#ef4444', finalEnd.mediaEl || state.end.mediaEl, endPop, s, state.end.bigText, w, { photoZoom: state.end.photoZoom });
    }
    if (state.hook.titleOn) {
      const titlePop = easeOutBack(Math.min(1, s / 0.35));
      drawHookTitle(ctx, w, h, state.hook.title, {
        gradKey: state.hook.grad,
        customColor: state.hook.customColorOn ? state.hook.customColor : '',
        fontSize: state.hook.fontSize,
        boxStyle: state.hook.boxStyle,
        yPct: state.hook.yPct,
        alpha: Math.min(1, s / 0.2),
        popScale: 0.72 + titlePop * 0.28
      });
    }
    // Clock, Cost & KM Chips intentionally hidden during Hook for 100% clean, zero-overlap opening!
    lastClockRect = null; lastCostRect = null; lastKmRect = null;
    lastPipRects = drawPipLayers(ctx, w, h, state.pips, s);
  lastOverlayRects = drawCustomOverlays(ctx, w, h, state.overlays, s);
    return;
  }

  // PHASE 2: SMOOTH 0.9s GLIDE INTO 62% FORWARD-VIEW DRIVING CAMERA
  const startPose = sampleAtKm(state.routeTable, 0);
  const startBear = state.camera.mode === 'steady_north' ? 0 : getLookAheadBearing(state.routeTable, 0);
  const s1CarOffset = Number.isFinite(Number(state.trip.carOffsetPct)) ? Number(state.trip.carOffsetPct) : (Number(state.camera.carOffsetPct) || 62);
  const liveMapCvH = map.getCanvas ? map.getCanvas().clientHeight : 0;
  const mapH = (map.transform && map.transform.height > 20) ? map.transform.height : (liveMapCvH > 20 ? liveMapCvH : VIRTUAL_H);
  const s1PadTop = Math.max(0, Math.min(Math.round(mapH * 0.52), Math.round(mapH * ((s1CarOffset - 50) / 100) * 2)));

  if (s < hookDur + glideDur) {
    const g = easeInOutCubic((s - hookDur) / Math.max(0.1, glideDur));
    const fromLng = state.hook.style === 'neon_pan' ? state.end.lng : midLng;
    const fromLat = state.hook.style === 'neon_pan' ? state.end.lat : midLat;
    const fromZ = state.hook.style === 'neon_pan' ? Math.min(11.4, Math.max(overviewBaseZ + 0.6, fitZ + 0.7)) : overviewBaseZ;

    map.jumpTo({
      center: [fromLng + (startPose.lng - fromLng) * g, fromLat + (startPose.lat - fromLat) * g],
      zoom: fromZ + (state.camera.driveZoom - fromZ) * g,
      pitch: state.camera.driveTilt * g,
      bearing: lerpAngle(0, startBear, g),
      padding: { top: Math.round(s1PadTop * g), bottom: 0, left: 0, right: 0 }
    });
    smoothBearing = startBear;
    smoothZoom = state.camera.driveZoom;
    smoothTilt = state.camera.driveTilt;
    setTrackModeVisibility(state.routeMode === 'train' ? 'train' : 'none', []);
    if (state.routeMode !== 'train') drawNeonLaser(ctx, virtualMap, state.routeTable.coords, 1, neonCol, w, h);
    const sPt = projectToVirtual([state.start.lng, state.start.lat]);
    if (state.clock.sunlightOn) drawDirectionalSunlight(ctx, w, h, startClockMins / 60, 0);
    drawRadarPin(ctx, sPt.x, sPt.y, 19 * state.start.pinSize, state.start.name, '#22c55e', state.start.mediaEl, 1, s, '', w, { photoZoom: state.start.photoZoom });
    lastClockRect = drawLiveClock(ctx, w, h, startClockMins, state.clock);
  lastPipRects = drawPipLayers(ctx, w, h, state.pips, s);
  lastOverlayRects = drawCustomOverlays(ctx, w, h, state.overlays, s);
      return;
  }

  // PHASE 3: BUTTER-SMOOTH DRIVING ENGINE + 3D SPONSOR SHOP 360° ORBIT SPOTLIGHT!
  const rawDriveSec = Math.max(0, s - hookDur - glideDur);
  const totalStagesDrive = getTotalStagesDriveSec();
  const totalDriveWithOrbits = totalStagesDrive + getSponsorOrbitTotalSec();
  const isEnd = rawDriveSec >= totalDriveWithOrbits;
  const { driveT, orbitShop, orbitProg, haltEvent } = isEnd
    ? { driveT: totalStagesDrive, orbitShop: null, orbitProg: 0, haltEvent: null }
    : resolveDriveWithSponsorOrbits(rawDriveSec);

  const stagePos = mapStageDriveTimeToKmAndSpeed(driveT);
  const activeCarOffsetPct = Number.isFinite(Number(stagePos.activeSeg?.carOffsetPct))
    ? Number(stagePos.activeSeg.carOffsetPct)
    : s1CarOffset;
  const padTop = Math.max(0, Math.min(Math.round(mapH * 0.52), Math.round(mapH * ((activeCarOffsetPct - 50) / 100) * 2)));
  const shiftDownPx = padTop / 2;
  const km = stagePos.km;
  const distFrac = stagePos.distFrac;
  const speedFactor = stagePos.speedFactor;
  const pose = sampleAtKm(state.routeTable, km);
  const segMinKmNow = Number(stagePos.activeSeg?.kmStart) || 0;
  const segMaxKmNow = Number(stagePos.activeSeg?.kmEnd) || state.routeTable.totalKm;
  const axleEpsKm = Math.max(0.003, Math.min(0.007, (state.routeTable.totalKm || 1) * 0.0005));
  const backPose = sampleAtKm(state.routeTable, Math.max(segMinKmNow, km - axleEpsKm));
  const fwdPose = sampleAtKm(state.routeTable, Math.min(segMaxKmNow, km + axleEpsKm));
  const braking = !isEnd && (speedFactor < 0.70 || Boolean(orbitShop));

  const kZoom = 1 - Math.exp(-1.8 * dtHint);
  const kBear = 1 - Math.exp(-0.75 * dtHint);

  let activeBearing = smoothBearing;
  const outroElapsed = isEnd ? Math.max(0, rawDriveSec - totalDriveWithOrbits) : 0;
  if (isEnd) {
    // Immediately hide WebGL flight/road/rail tracks before camera jump so ZERO 1-frame blink or overshoot occurs!
    setTrackModeVisibility('none');
    if (state.outro?.enabled === false) {
      activeBearing = smoothBearing;
      map.jumpTo({
        center: [finalEnd.lng, finalEnd.lat],
        zoom: smoothZoom,
        pitch: smoothTilt,
        bearing: activeBearing,
        padding: { top: shiftDownPx * 2, bottom: 0, left: 0, right: 0 }
      });
    } else {
    const outroFitZ = Math.max(2.0, fitZ - 0.12);
    const oStyle = state.outro?.style || 'pop_zoom_neon';
    if (oStyle === 'hero_freeze') {
      const zIn = easeOutBack(Math.min(1, outroElapsed / 0.65));
      activeBearing = smoothBearing;
      map.jumpTo({
        center: [finalEnd.lng, finalEnd.lat],
        zoom: Math.min(17.2, smoothZoom + zIn * 1.1),
        pitch: Math.min(60, smoothTilt + zIn * 6),
        bearing: activeBearing,
        padding: { top: Math.round(shiftDownPx * 0.8), bottom: 0, left: 0, right: 0 }
      });
    } else if (oStyle === 'orbit_zoom_neon') {
      if (outroElapsed < 1.35) {
        const u = outroElapsed / 1.35;
        activeBearing = smoothBearing + u * 110;
        map.jumpTo({
          center: [finalEnd.lng, finalEnd.lat],
          zoom: Math.min(17.0, smoothZoom + Math.sin(u * Math.PI) * 1.2),
          pitch: 56,
          bearing: activeBearing,
          padding: { top: Math.round(shiftDownPx * 0.6), bottom: 0, left: 0, right: 0 }
        });
      } else {
        const endK = easeInOutCubic(Math.min(1, (outroElapsed - 1.35) / 1.1));
        activeBearing = lerpAngle(smoothBearing + 110, 0, endK);
        map.jumpTo({
          center: [finalEnd.lng + (midLng - finalEnd.lng) * endK, finalEnd.lat + (midLat - finalEnd.lat) * endK],
          zoom: smoothZoom + (outroFitZ - smoothZoom) * endK,
          pitch: 56 * (1 - endK),
          bearing: activeBearing,
          padding: { top: Math.round(shiftDownPx * 0.6 * (1 - endK)), bottom: 0, left: 0, right: 0 }
        });
      }
    } else if (oStyle === 'pop_zoom_neon') {
      // Pattern 1 (Default): 0.0-0.6s Smooth Hold + Confetti -> 0.6-2.2s Smooth Zoom-Out to fitZ - 0.12 (pitch 0°, bearing 0°)!
      const peakZ = Math.min(17.2, smoothZoom + 0.55);
      const peakPitch = Math.min(58, smoothTilt + 3);
      if (outroElapsed < 0.6) {
        const u = easeInOutCubic(Math.min(1, outroElapsed / 0.6));
        activeBearing = smoothBearing;
        map.jumpTo({
          center: [finalEnd.lng, finalEnd.lat],
          zoom: smoothZoom + (peakZ - smoothZoom) * u,
          pitch: smoothTilt + (peakPitch - smoothTilt) * u,
          bearing: activeBearing,
          padding: { top: Math.round(shiftDownPx * (2 - 1.2 * u)), bottom: 0, left: 0, right: 0 }
        });
      } else {
        const endK = easeInOutCubic(Math.min(1, (outroElapsed - 0.6) / 1.6));
        activeBearing = lerpAngle(smoothBearing, 0, endK);
        map.jumpTo({
          center: [finalEnd.lng + (midLng - finalEnd.lng) * endK, finalEnd.lat + (midLat - finalEnd.lat) * endK],
          zoom: peakZ + (outroFitZ - peakZ) * endK,
          pitch: peakPitch * (1 - endK),
          bearing: activeBearing,
          padding: { top: Math.round(shiftDownPx * 0.8 * (1 - endK)), bottom: 0, left: 0, right: 0 }
        });
      }
    } else {
      const endK = outroElapsed < 0.6 ? 0 : easeInOutCubic(Math.min(1, (outroElapsed - 0.6) / 1.6));
      activeBearing = lerpAngle(smoothBearing, 0, endK);
      map.jumpTo({
        center: [finalEnd.lng + (midLng - finalEnd.lng) * endK, finalEnd.lat + (midLat - finalEnd.lat) * endK],
        zoom: smoothZoom + (outroFitZ - smoothZoom) * endK,
        pitch: smoothTilt * (1 - endK),
        bearing: activeBearing,
        padding: { top: Math.round(shiftDownPx * 2 * (1 - endK)), bottom: 0, left: 0, right: 0 }
      });
    }
    }
  } else if (orbitShop) {
    // Sprint 4A: Calm Center-Locked Promo Spotlight (+0.9 max zoom, ±24° calm sweep, exact screen center!)
    const bell = Math.sin(orbitProg * Math.PI);
    const lockK = Math.min(1, bell * 1.45);
    const orbitZoom = Math.min(17.2, smoothZoom + bell * 0.9);
    const orbitPitch = Math.min(58, smoothTilt + bell * 6);
    const orbitSweep = Math.sin(orbitProg * Math.PI * 2) * 24 * bell;
    activeBearing = smoothBearing + orbitSweep;
    const cLng = pose.lng + (orbitShop.lng - pose.lng) * lockK;
    const cLat = pose.lat + (orbitShop.lat - pose.lat) * lockK;
    map.jumpTo({
      center: [cLng, cLat],
      zoom: orbitZoom,
      pitch: orbitPitch,
      bearing: activeBearing,
      padding: { top: Math.round(shiftDownPx * 2 * (1 - lockK)), bottom: 0, left: 0, right: 0 }
    });
  } else if (haltEvent && haltEvent.effect === 'zoom_swap') {
    // Sprint 3A: Zoom Swap — smooth -1.8 zoom-out & back in while vehicle swaps at 50%!
    const bell = Math.sin(haltEvent.prog * Math.PI);
    const swapZoom = Math.max(8.0, smoothZoom - bell * 1.8);
    const swapPitch = Math.max(12, smoothTilt - bell * 16);
    activeBearing = smoothBearing;
    map.jumpTo({
      center: [pose.lng, pose.lat],
      zoom: swapZoom,
      pitch: swapPitch,
      bearing: activeBearing,
      padding: { top: Math.round(shiftDownPx * 2 * (1 - bell * 0.45)), bottom: 0, left: 0, right: 0 }
    });
  } else {
    const activeSegCam = stagePos.activeSeg || getActiveStageSegment(km);
    let targetZ = getDynamicTurnZoom(km);
    if (activeSegCam?.mode === 'flight') {
      const fLocalT = stagePos.localT ?? 0;
      const fDur = Math.max(5, stagePos.stageDur ?? 15);
      const takeoffBoost = fLocalT < 2.5 ? (1 - easeInOutCubic(fLocalT / 2.5)) * 1.6 : 0;
      const landRem = fDur - fLocalT;
      const landBoost = landRem < 2.5 ? (1 - easeInOutCubic(Math.max(0, landRem) / 2.5)) * 1.6 : 0;
      targetZ = Math.min(14.5, targetZ + Math.max(takeoffBoost, landBoost));
    }
    const activeCamMode = activeSegCam?.cameraMode || state.camera.mode || 'smooth_follow';
    const isNorthUp3D = activeCamMode === 'steady_north';
    const isOrbit360 = activeCamMode === 'orbit_360';
    const stageTiltVal = Number.isFinite(Number(activeSegCam?.stageTilt))
      ? Number(activeSegCam.stageTilt)
      : (Number.isFinite(Number(state.trip.stageTilt)) ? Number(state.trip.stageTilt) : (Number(state.camera.driveTilt) || 48));
    const desiredTilt = Math.max(0, Math.min(75, isOrbit360 ? Math.max(stageTiltVal, 52) : stageTiltVal));
    smoothZoom = instant ? targetZ : smoothZoom + (targetZ - smoothZoom) * kZoom;
    smoothTilt = instant ? desiredTilt : smoothTilt + (desiredTilt - smoothTilt) * kZoom;
    const targetBearing = isOrbit360
      ? (((stagePos.localT || 0) * 20) % 360)
      : (isNorthUp3D ? 0 : getLookAheadBearing(state.routeTable, km));
    if (instant || isNorthUp3D) {
      smoothBearing = targetBearing;
    } else if (isOrbit360) {
      smoothBearing = lerpAngle(smoothBearing, targetBearing, 1 - Math.exp(-3.5 * dtHint));
    } else {
      // Sprint 7: 12° Deadzone — camera stays rock-solid on gentle bends, glides smoothly on real turns!
      const rawDiff = ((targetBearing - smoothBearing + 540) % 360) - 180;
      if (Math.abs(rawDiff) > 12) {
        const excessTarget = (smoothBearing + (rawDiff - Math.sign(rawDiff) * 12) + 360) % 360;
        const desiredBear = lerpAngle(smoothBearing, excessTarget, kBear);
        let deltaBear = ((desiredBear - smoothBearing + 540) % 360) - 180;
        const maxDeltaDeg = 32 * Math.max(0.008, dtHint);
        if (deltaBear > maxDeltaDeg) deltaBear = maxDeltaDeg;
        else if (deltaBear < -maxDeltaDeg) deltaBear = -maxDeltaDeg;
        smoothBearing = (smoothBearing + deltaBear + 360) % 360;
      }
    }

    const kfCam = sampleCameraKeyframe(s, smoothZoom, smoothTilt, smoothBearing);
    activeBearing = kfCam.bear;
    map.jumpTo({
      center: [pose.lng, pose.lat],
      zoom: kfCam.zoom,
      pitch: kfCam.tilt,
      bearing: kfCam.bear,
      padding: { top: padTop, bottom: 0, left: 0, right: 0 }
    });
  }

  // Exact vertex-sliced doneCoords from active stage start -> pose.idx + exact [pose.lng, pose.lat] (ZERO field shortcutting!)
  const activeSegPre = stagePos.activeSeg || getActiveStageSegment(km);
  const doneStartKm = Number(activeSegPre?.kmStart) || 0;
  const doneSpanKm = Math.max(0, km - doneStartKm);
  let doneCoords = [];
  if (doneSpanKm > 0.002 && state.routeTable?.coords?.length >= 2) {
    const startIdx = Math.max(0, Math.min(state.routeTable.coords.length - 1, Number(activeSegPre?.coordStartIdx) || 0));
    const endIdx = Math.max(startIdx, Math.min(state.routeTable.coords.length - 1, Number(pose.idx) || startIdx));
    doneCoords = state.routeTable.coords.slice(startIdx, endIdx + 1);
    doneCoords.push([pose.lng, pose.lat]);
  }
  // Compute BOTH un-distorted 3D World Yaw (Three.js) and 2D Screen Angle (2D headlights/sprites) from tight +-5m axle tangent!
  const vp = projectToVirtual([pose.lng, pose.lat]);
  const vpBack = projectToVirtual([backPose.lng, backPose.lat]);
  const vpFwd = projectToVirtual([fwdPose.lng, fwdPose.lat]);
  const rawScreenAng = Math.hypot(vpFwd.x - vpBack.x, vpFwd.y - vpBack.y) > 0.001
    ? Math.atan2(vpFwd.y - vpBack.y, vpFwd.x - vpBack.x) + Math.PI / 2
    : smoothAngle;
  const leadWorldBearDeg = computeWorldBearingDeg(backPose, fwdPose);
  const rawWorldYaw = ((leadWorldBearDeg - activeBearing) * Math.PI) / 180;
  if (isEnd && playing && !exporting) {
    try { soundEngine.stopEngine(); } catch {}
  }
  if (orbitShop && orbitProg < 0.08 && playing && state.camera.soundOn && !exporting) {
    try { soundEngine.playSponsorChime(); } catch {}
  }
  if (!isEnd) {
    if (instant) {
      smoothAngle = rawScreenAng;
      smoothWorldYaw = rawWorldYaw;
      wheelSteer = 0;
    } else {
      let sDiff = rawScreenAng - smoothAngle;
      while (sDiff > Math.PI) sDiff -= Math.PI * 2;
      while (sDiff < -Math.PI) sDiff += Math.PI * 2;
      smoothAngle += sDiff * (1 - Math.exp(-16 * dtHint));

      let wDiff = rawWorldYaw - smoothWorldYaw;
      while (wDiff > Math.PI) wDiff -= Math.PI * 2;
      while (wDiff < -Math.PI) wDiff += Math.PI * 2;
      wheelSteer = wheelSteer * 0.7 + wDiff * 0.3;
      smoothWorldYaw += wDiff * (1 - Math.exp(-16 * dtHint));
    }
  }
  const liveMapFovDeg = (map && map.transform && Number.isFinite(map.transform.fov)) ? map.transform.fov : 36.87;

  // Live Clock (Per-Stage Real Journey Time + Wait Sync) & North/South-Aware Directional Sunlight!
  let currentClockMins = startClockMins + tripRealMins * distFrac + getCumulativeHaltMins(km);
  if (Array.isArray(state.legSegments) && state.legSegments.length) {
    const sched = computeStageClockSchedule();
    let matchedSeg = false;
    for (let si = 0; si < state.legSegments.length; si++) {
      const seg = state.legSegments[si];
      const sc = sched[si];
      if (!sc) continue;
      if (km <= seg.kmEnd + 0.001 || si === state.legSegments.length - 1) {
        const span = Math.max(0.001, seg.kmEnd - seg.kmStart);
        const sf = Math.max(0, Math.min(1, (km - seg.kmStart) / span));
        currentClockMins = sc.startMins + sc.realMins * sf;
        matchedSeg = true;
        break;
      }
    }
    if (!matchedSeg && sched.length) currentClockMins = sched[sched.length - 1].endMins;
  }
  if (haltEvent && Number.isFinite(haltEvent.stageIdx)) {
    const sched = computeStageClockSchedule();
    const prevSc = sched[haltEvent.stageIdx - 1];
    const nextSc = sched[haltEvent.stageIdx];
    if (prevSc && nextSc) {
      currentClockMins = prevSc.endMins + (nextSc.startMins - prevSc.endMins) * easeInOutCubic(haltEvent.prog);
    }
  }
  // Route Track / Outro Glowing Neon Overview (curMode declared FIRST — zero TDZ!)
  const activeSegNow = stagePos.activeSeg || getActiveStageSegment(km);
  const activeLegMetrics = getCumulativeLegMetrics(km, distFrac);
  const curMode = haltEvent
    ? (haltEvent.prog < 0.5 ? (haltEvent.prevMode || state.routeMode) : (haltEvent.nextMode || state.routeMode))
    : (activeLegMetrics.activeMode || state.routeMode);
  const hlModeNow = activeSegNow?.headlightMode || state.trip.headlightMode || 'auto';
  const clockHrNow = ((currentClockMins / 60) % 24 + 24) % 24;
  const approxNightNow = state.clock.sunlightOn && (clockHrNow >= 18.25 || clockHrNow < 5.75);
  const cutoutHeadlightsOn = (curMode === 'road' || curMode === 'bike')
    ? (hlModeNow === 'on' || (hlModeNow === 'auto' && approxNightNow))
    : (curMode === 'train' && approxNightNow);
  const cutoutVehScale = Number(activeSegNow?.vehSize) || Number(state.trip.vehSize) || Number(state.vehicle.size) || 1.2;
  const headlightCfg = (!isEnd && distFrac < 0.99 && curMode !== 'flight' && cutoutHeadlightsOn)
    ? { x: vp.x, y: vp.y, angRad: smoothAngle, scale: cutoutVehScale, isTrain: curMode === 'train' }
    : null;
  const solar = state.clock.sunlightOn
    ? drawDirectionalSunlight(ctx, w, h, currentClockMins / 60, activeBearing, headlightCfg)
    : { isNight: false };
  const isNight = Boolean(solar.isNight);
  const headlightsOn = hlModeNow === 'on' || (hlModeNow === 'auto' && isNight);
  const leadDecorOn = curMode === 'road' && Boolean(activeSegNow ? activeSegNow.leadCarDecor : state.trip.leadCarDecor);
  apply3DEnvironment(currentClockMins / 60);
  if (!isEnd) drawHorizonAtmosphereMist(ctx, w, h, smoothTilt, currentClockMins / 60);
  const activePatternObj = getRoadPatternBySlug(activeSegNow?.roadPatternSlug || state.trip.roadPatternSlug, curMode === 'bike' ? 'road' : curMode);
  const activeRoadW = activeSegNow?.roadWidth ?? state.trip.roadWidth ?? 1.0;
  applyStageRoadPattern(activePatternObj, activeRoadW);
  const activeLabelFilter = activeSegNow?.labelFilter || state.trip.labelFilter || 'popular_cities';
  const activeLabelStyle = activeSegNow?.labelStyle || state.trip.labelStyle || 'upright';
  applyStageMapLabels(Boolean(activeSegNow?.showLabels), Number(activeSegNow?.labelSize) || 1.0, activeLabelFilter);

  const baraatLightsActive = !isEnd && (curMode === 'road' || curMode === 'bike') && (Boolean(activeSegNow?.roadLightsOn) || Boolean(activePatternObj?.config?.lights));
  if (isEnd) {
    setTrackModeVisibility('none');
    if (state.outro?.enabled !== false && state.outro?.showNeon !== false && outroElapsed >= 0.6 && state.routeTable?.totalKm > 0) {
      const revTraceProg = easeInOutCubic(Math.min(1, (outroElapsed - 0.6) / 1.4));
      const totalKmEnd = state.routeTable.totalKm;
      const revSpanKm = totalKmEnd * revTraceProg;
      const revSteps = Math.max(24, Math.min(96, Math.round(96 * revTraceProg) + 12));
      const revSlice = [];
      for (let ri = 0; ri <= revSteps; ri++) {
        const rk = Math.max(0, Math.min(totalKmEnd, totalKmEnd - (revSpanKm * ri) / revSteps));
        const rp = sampleAtKm(state.routeTable, rk);
        if (rp) revSlice.push([rp.lng, rp.lat]);
      }
      if (revSlice.length >= 2) {
        drawNeonLaser(ctx, virtualMap, revSlice, 1, neonCol, w, h);
      }
    }
  } else if (curMode === 'road' || curMode === 'bike') {
    const lStyleNow = activeSegNow?.roadLightStyle || state.trip.roadLightStyle || 'wedding_colorful';
    const lGapNow = Number(activeSegNow?.roadLightGap) || Number(state.trip.roadLightGap) || 64;
    const lScaleNow = Number(activeSegNow?.roadLightScale) || Number(state.trip.roadLightScale) || 1.15;
    setTrackModeVisibility('road', doneCoords, [], '#00f0ff', { active: baraatLightsActive, style: lStyleNow, gap: lGapNow, scale: lScaleNow, roadWidth: activeRoadW });
  } else if (curMode === 'train') {
    setTrackModeVisibility('train', doneCoords);
  } else if (curMode === 'walk') {
    setTrackModeVisibility('none');
    drawWalkFootpath(ctx, virtualMap, doneCoords.length >= 2 ? doneCoords : state.routeTable.coords, 1);
  } else {
    // Native WebGL Flight Neon Trail strictly from segStartKm to plane's TAIL (zero behind-camera flip, zero double/ahead line!)
    const segStartKm = Number(activeSegNow?.kmStart) || 0;
    const fVehSz = Math.max(0.4, Math.min(2.5, Number(activeSegNow?.vehSize) || Number(state.trip.vehSize) || 1.2));
    const metersPerPxF = (78271.51696 * Math.cos(((pose.lat || 25.7) * Math.PI) / 180)) / Math.pow(2, smoothZoom);
    const tailOffsetKm = Math.max(0.015, ((30 * fVehSz) * metersPerPxF) / 1000);
    const tailKm = Math.max(segStartKm, km - tailOffsetKm);
    const spanKm = Math.max(0, tailKm - segStartKm);
    const flightTrail = [];
    if (spanKm > 0.005) {
      const steps = Math.max(12, Math.min(84, Math.ceil(spanKm / 8) + 14));
      for (let fi = 0; fi <= steps; fi++) {
        const fKm = segStartKm + (spanKm * fi) / steps;
        const fp = sampleAtKm(state.routeTable, fKm);
        if (fp) flightTrail.push([fp.lng, fp.lat]);
      }
    }
    const flightNeonCol = activeSegNow?.flightColor || state.trip.flightColor || '#00f0ff';
    setTrackModeVisibility('flight', [], flightTrail, flightNeonCol);
  }
  if (!isEnd && Boolean(activeSegNow?.showLabels)) {
    const lblStartPt = projectToVirtual([state.start.lng, state.start.lat]);
    const lblEndC = state.routeTable.coords[state.routeTable.coords.length - 1];
    const lblEndPt = projectToVirtual(lblEndC || [finalEnd.lng, finalEnd.lat]);
    drawCuratedCityLabels(ctx, w, h, {
      showLabels: true,
      labelFilter: activeLabelFilter,
      labelStyle: activeLabelStyle,
      labelSize: Number(activeSegNow?.labelSize) || 1.0,
      tiltDeg: smoothTilt,
      bearingDeg: activeBearing,
      channel: state.channel,
      avoidPts: [
        { x: lblStartPt.x, y: lblStartPt.y, rx: 46, ry: 34 },
        { x: lblEndPt.x, y: lblEndPt.y, rx: 50, ry: 38 }
      ]
    });
  }

  // 1. DRAW VEHICLE FIRST -> Car naturally drives UNDERNEATH Highway Stop Boards!
  if (!isEnd) {
    ctx.save();
    const activeVehSize = Math.max(0.4, Math.min(2.5, Number(activeSegNow?.vehSize) || Number(state.trip.vehSize) || Number(state.vehicle.size) || 1.2));
    const drawSize = Math.round(86 * activeVehSize);

    const activeStageKey = activeSegNow?.stageKey || 's1';
    const hasStageCustomGlb = glbEngine.hasStageGlb(activeStageKey);
    const useGlbVehicle = hasStageCustomGlb || (state.vehicle.customType === 'glb' && glbEngine.hasMainGlb());
    if (useGlbVehicle) {
      if (isNight) {
        drawVehicleHeadlights(ctx, vp.x, vp.y, smoothAngle, activeVehSize, curMode === 'train');
      }
      const snap = glbEngine.renderMainSnapshot({
        angRad: smoothWorldYaw,
        sec: s,
        tiltDeg: smoothTilt,
        rotOffset: Number.isFinite(activeSegNow?.rotOffset) ? activeSegNow.rotOffset : state.vehicle.rotOffset,
        animOn: true,
        animSpeed: Math.max(0.2, Math.min(6.0, Number(activeSegNow?.animSpeed) || Number(state.trip.animSpeed) || Number(state.vehicle.animSpeed) || 1.0)),
        spdFactor: speedFactor,
        isStopped: Boolean(orbitShop || haltEvent),
        isNight: headlightsOn,
        braking,
        stageKey: hasStageCustomGlb ? activeStageKey : null,
        mapFovDeg: liveMapFovDeg,
        carOffsetPct: activeCarOffsetPct
      });
      const glbEm = ((stagePos.stageIdx || 0) === 0 && (Number(stagePos.localT) || 0) < 0.7)
        ? Math.max(0.12, Math.min(1.06, 0.12 + 0.88 * easeOutBack(Math.max(0, (Number(stagePos.localT) || 0) / 0.7))))
        : 1.0;
      const glbSz = Math.round(drawSize * glbEm);
      if (snap) ctx.drawImage(snap, vp.x - glbSz / 2, vp.y - glbSz / 2, glbSz, glbSz);
    } else if (state.vehicle.customType === 'image' && state.vehicle.customImg) {
      ctx.save(); ctx.translate(vp.x, vp.y); ctx.rotate(smoothAngle);
      ctx.drawImage(state.vehicle.customImg, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
      ctx.restore();
    } else if (curMode === 'train') {
      const rawTrainVar = activeSegNow?.variant || getDefaultVariant('train');
      const dbTrainAsset = getTrainDbAssetBySlug(rawTrainVar);
      const coaches = Math.max(2, Math.min(12, Number(dbTrainAsset?.coach_count) || Number(activeSegNow?.trainCoaches) || state.trainCoaches || 5));
      const trainVar = ['express', 'vande_bharat', 'metro'].includes(rawTrainVar)
        ? rawTrainVar
        : (/vande/i.test(rawTrainVar) ? 'vande_bharat' : /metro/i.test(rawTrainVar) ? 'metro' : 'express');
      const mapElT = map && typeof map.getContainer === 'function' ? map.getContainer() : null;
      const cssPerVirtual = ((mapElT && mapElT.clientWidth > 40) ? mapElT.clientWidth : VIRTUAL_W) / VIRTUAL_W;
      const metersPerCssPx = (78271.51696 * Math.cos(((pose.lat || 25.7) * Math.PI) / 180)) / Math.pow(2, smoothZoom);
      const coachDrawSz = Math.round(drawSize * 0.96);
      // Consistent world arc-length spacing tightly matched to sleek 3D coach length (zero pixel-hunting scatter!)
      const coachStepKm = Math.max(0.011, (coachDrawSz * 0.76 * cssPerVirtual * metersPerCssPx) / 1000);
      const segMinKm = Number(activeSegNow?.kmStart) || 0;
      const tangentEpsKm = Math.max(0.015, coachStepKm * 0.25);

      // Compute exact consistent spline positions from front engine (c=0) backward to last coach
      const coachPlacements = [];
      for (let c = 0; c < coaches; c++) {
        const cKm = Math.max(segMinKm, km - c * coachStepKm);
        const cp = sampleAtKm(state.routeTable, cKm);
        const p1 = projectToVirtual([cp.lng, cp.lat]);
        const cpBack = sampleAtKm(state.routeTable, Math.max(segMinKm, cKm - tangentEpsKm));
        const cpFwd = sampleAtKm(state.routeTable, Math.min(state.routeTable.totalKm, cKm + tangentEpsKm));
        const pBack = projectToVirtual([cpBack.lng, cpBack.lat]);
        const pFwd = projectToVirtual([cpFwd.lng, cpFwd.lat]);
        const cScreenAng = Math.hypot(pFwd.x - pBack.x, pFwd.y - pBack.y) > 0.001
          ? Math.atan2(pFwd.y - pBack.y, pFwd.x - pBack.x) + Math.PI / 2
          : smoothAngle;
        const cWorldYaw = ((computeWorldBearingDeg(cpBack, cpFwd) - activeBearing) * Math.PI) / 180;
        coachPlacements.push({ c, p1, cScreenAng, cWorldYaw });
      }

      // Draw back-to-front so engine renders cleanly on top
      for (let idxC = coachPlacements.length - 1; idxC >= 0; idxC--) {
        const { c, p1, cScreenAng, cWorldYaw } = coachPlacements[idxC];
        if (c === 0 && isNight) drawVehicleHeadlights(ctx, p1.x, p1.y, cScreenAng, activeVehSize * 0.88, true);
        const tSnap = glbEngine.renderProceduralVehicleSnapshot({
          kind: `${trainVar}_${c === 0 ? 'engine' : 'coach'}`,
          angRad: cWorldYaw,
          sec: s,
          tiltDeg: smoothTilt,
          spdFactor: speedFactor,
          isStopped: Boolean(orbitShop || haltEvent),
          isNight,
          braking,
          mapFovDeg: liveMapFovDeg,
          carOffsetPct: activeCarOffsetPct
        });
        if (tSnap) ctx.drawImage(tSnap, p1.x - coachDrawSz / 2, p1.y - coachDrawSz / 2, coachDrawSz, coachDrawSz);
        else drawTrainCoach(ctx, p1.x, p1.y, cScreenAng, activeVehSize * 0.88, c === 0, isNight, smoothTilt);
      }
    } else if (curMode === 'walk') {
      drawWalkingHuman(ctx, vp.x, vp.y, smoothAngle, activeVehSize * 1.05, s, smoothTilt);
    } else if (curMode === 'flight') {
      const fLocalT = stagePos.localT ?? 0;
      const fDur = Math.max(5, stagePos.stageDur ?? 15);
      const fTakeoffAlt = Math.min(1, easeInOutCubic(Math.min(1, fLocalT / 2.5)));
      const fLandAlt = Math.min(1, easeInOutCubic(Math.min(1, Math.max(0, fDur - fLocalT) / 2.5)));
      const flightAltFrac = Math.max(0, Math.min(1, Math.min(fTakeoffAlt, fLandAlt)));
      const airVar = activeSegNow?.variant || getDefaultVariant('flight');
      const airDrawSz = Math.round(drawSize * (1.05 + flightAltFrac * 0.22));
      const aSnap = glbEngine.renderProceduralVehicleSnapshot({
        kind: airVar,
        angRad: smoothWorldYaw,
        sec: s,
        tiltDeg: smoothTilt,
        spdFactor: speedFactor,
        isStopped: Boolean(orbitShop || haltEvent),
        isNight,
        braking,
        altFrac: flightAltFrac,
        mapFovDeg: liveMapFovDeg,
        carOffsetPct: activeCarOffsetPct
      });
      if (aSnap) ctx.drawImage(aSnap, vp.x - airDrawSz / 2, vp.y - airDrawSz / 2, airDrawSz, airDrawSz);
      else drawAirplane(ctx, vp.x, vp.y, smoothAngle, activeVehSize, flightAltFrac);
    } else {
      const roadVar = curMode === 'bike'
        ? (activeSegNow?.variant || 'bike')
        : (activeSegNow?.variant || getDefaultVariant('road'));
      const convoyCount = Math.max(1, Math.min(7, Number(activeSegNow?.convoyCount) || Number(state.trip.convoyCount) || 1));
      const convoyTints = [null, '#e2e8f0', '#fef08a', '#bae6fd', '#f8fafc', '#fed7aa', '#cbd5e1'];

      // Smooth Start-Pin Emerge on Stage 1 start (0.0 -> 0.7s: scale 0.12 -> 1.0 via easeOutBack)
      const isStage1Start = (stagePos.stageIdx || 0) === 0;
      const localStageT = Number(stagePos.localT) || 0;
      const leadEmerge = (isStage1Start && localStageT < 0.7)
        ? Math.max(0.12, Math.min(1.06, 0.12 + 0.88 * easeOutBack(Math.max(0, localStageT / 0.7))))
        : 1.0;

      if (convoyCount <= 1) {
        const emDrawSz = Math.round(drawSize * leadEmerge);
        if (headlightsOn && leadEmerge > 0.45) {
          drawVehicleHeadlights(ctx, vp.x, vp.y, smoothAngle, activeVehSize * leadEmerge, false, 1.0);
        }
        const leadSteerRad = Math.max(-0.45, Math.min(0.45, (Number(wheelSteer) || 0) * 1.4));
        const suvSnap = glbEngine.renderProceduralVehicleSnapshot({
          kind: roadVar,
          angRad: smoothWorldYaw,
          sec: s,
          tiltDeg: smoothTilt,
          spdFactor: speedFactor,
          isStopped: Boolean(orbitShop || haltEvent),
          isNight: headlightsOn,
          braking,
          isDecorated: leadDecorOn,
          steerAngle: leadSteerRad,
          mapFovDeg: liveMapFovDeg,
          carOffsetPct: activeCarOffsetPct
        });
        if (suvSnap) ctx.drawImage(suvSnap, vp.x - emDrawSz / 2, vp.y - emDrawSz / 2, emDrawSz, emDrawSz);
        else drawSleekSUV(ctx, vp.x, vp.y, smoothAngle, activeVehSize * leadEmerge, smoothTilt, braking, wheelSteer, headlightsOn);
      } else {
        // Multi-Car Convoy: pitch-compensated spacing + screen-space non-overlap + depth sort
        const mapElC = map && typeof map.getContainer === 'function' ? map.getContainer() : null;
        const cssPerVirtC = ((mapElC && mapElC.clientWidth > 40) ? mapElC.clientWidth : VIRTUAL_W) / VIRTUAL_W;
        const metersPerPxC = (78271.51696 * Math.cos(((pose.lat || 25.7) * Math.PI) / 180)) / Math.pow(2, smoothZoom);
        const convoyGap = Math.max(0.8, Math.min(2.5, Number(activeSegNow?.convoyGap) || Number(state.trip.convoyGap) || 1.4));
        const tiltRadC = (Math.max(0, Math.min(75, Number(smoothTilt) || 0)) * Math.PI) / 180;
        const pitchComp = 1 / Math.max(0.32, Math.cos(tiltRadC));
        const targetCarGapPx = drawSize * 0.96 * convoyGap * pitchComp;
        const baseCarStepKm = Math.max(0.016, (targetCarGapPx * cssPerVirtC * metersPerPxC) / 1000);
        const minPxGap = drawSize * 0.62 * convoyGap;
        const segMinKm = Number(activeSegNow?.kmStart) || 0;

        const carPlacements = [];
        let prevCarKm = km;
        let prevCarP1 = null;
        for (let ci = 0; ci < convoyCount; ci++) {
          const emergeThresholdKm = segMinKm + ci * baseCarStepKm * 0.25;
          if (ci > 0 && km <= emergeThresholdKm) continue; // Keep hidden inside Start Pin until lead car clears!
          let cKm = ci === 0 ? km : Math.max(segMinKm, prevCarKm - baseCarStepKm);
          let cp = sampleAtKm(state.routeTable, cKm);
          let p1 = projectToVirtual([cp.lng, cp.lat]);
          if (ci > 0 && prevCarP1) {
            let steps = 0;
            while (steps < 8 && cKm > segMinKm && Math.hypot(p1.x - prevCarP1.x, p1.y - prevCarP1.y) < minPxGap) {
              cKm = Math.max(segMinKm, cKm - baseCarStepKm * 0.35);
              cp = sampleAtKm(state.routeTable, cKm);
              p1 = projectToVirtual([cp.lng, cp.lat]);
              steps++;
            }
          }
          prevCarKm = cKm;
          prevCarP1 = p1;
          let cScreenAng = smoothAngle;
          let cWorldYaw = smoothWorldYaw;
          let cSteer = Math.max(-0.45, Math.min(0.45, (Number(wheelSteer) || 0) * 1.4));
          if (ci > 0) {
            const cBack = sampleAtKm(state.routeTable, Math.max(segMinKm, cKm - axleEpsKm));
            const cFwd = sampleAtKm(state.routeTable, Math.min(segMaxKmNow, cKm + axleEpsKm));
            const pb = projectToVirtual([cBack.lng, cBack.lat]);
            const pf = projectToVirtual([cFwd.lng, cFwd.lat]);
            cScreenAng = Math.hypot(pf.x - pb.x, pf.y - pb.y) > 0.001
              ? Math.atan2(pf.y - pb.y, pf.x - pb.x) + Math.PI / 2
              : smoothAngle;
            cWorldYaw = ((computeWorldBearingDeg(cBack, cFwd) - activeBearing) * Math.PI) / 180;
            const sBack = sampleAtKm(state.routeTable, Math.max(segMinKm, cKm - 0.012));
            const sFwd = sampleAtKm(state.routeTable, Math.min(segMaxKmNow, cKm + 0.012));
            const bIn = computeWorldBearingDeg(sBack, cp);
            const bOut = computeWorldBearingDeg(cp, sFwd);
            const dDeg = ((bOut - bIn + 540) % 360) - 180;
            cSteer = Math.max(-0.45, Math.min(0.45, (dDeg * Math.PI) / 180));
          }
          const trailFrac = ci === 0
            ? 1
            : Math.min(1, (km - emergeThresholdKm) / Math.max(0.01, baseCarStepKm * 0.75));
          const carScale = ci === 0
            ? leadEmerge
            : Math.max(0.15, Math.min(1.05, 0.15 + 0.85 * easeOutBack(trailFrac)));
          carPlacements.push({ ci, p1, cScreenAng, cWorldYaw, cSteer, carScale });
        }

        // Depth-sort by ascending screen Y so closer/lower cars cleanly overlap further cars at steep tilt
        carPlacements.sort((a, b) => a.p1.y - b.p1.y);
        for (let k = 0; k < carPlacements.length; k++) {
          const { ci, p1, cScreenAng, cWorldYaw, cSteer, carScale } = carPlacements[k];
          const cDrawSz = Math.round(drawSize * carScale);
          if (headlightsOn && carScale > 0.45) {
            drawVehicleHeadlights(
              ctx,
              p1.x,
              p1.y,
              cScreenAng,
              activeVehSize * carScale * (ci === 0 ? 1.0 : 0.85),
              false,
              ci === 0 ? 1.0 : 0.32
            );
          }
          const cSnap = glbEngine.renderProceduralVehicleSnapshot({
            kind: roadVar,
            angRad: cWorldYaw,
            sec: s,
            tiltDeg: smoothTilt,
            spdFactor: speedFactor,
            isStopped: Boolean(orbitShop || haltEvent),
            isNight: headlightsOn,
            braking,
            bodyTint: curMode === 'bike' ? null : convoyTints[ci % convoyTints.length],
            isDecorated: ci === 0 && leadDecorOn,
            steerAngle: cSteer,
            mapFovDeg: liveMapFovDeg,
            carOffsetPct: activeCarOffsetPct
          });
          if (cSnap) ctx.drawImage(cSnap, p1.x - cDrawSz / 2, p1.y - cDrawSz / 2, cDrawSz, cDrawSz);
          else drawSleekSUV(ctx, p1.x, p1.y, cScreenAng, activeVehSize * carScale, smoothTilt, braking, wheelSteer, headlightsOn);
        }
      }
    }

    if (playing && state.camera.soundOn && !exporting) {
      try {
        const stageProf = resolveStageSoundProfile(activeSegNow);
        const liveProf = (stageProf && stageProf !== 'auto')
          ? stageProf
          : ((state.camera.bgmMode && state.camera.bgmMode !== 'auto') ? state.camera.bgmMode : (curMode === 'train' ? 'train' : curMode === 'flight' ? 'flight' : curMode === 'walk' ? 'off' : 'car'));
        soundEngine.updateLive(
          liveProf,
          (orbitShop || haltEvent) ? 0.05 : speedFactor, s, dtHint, Boolean(orbitShop || haltEvent || liveProf === 'off')
        );
      } catch {}
    }
    ctx.restore();
  }

  const isDrivingPhase = !isEnd && s >= hookDur + glideDur;

  // 2. DRAW STOPS OVER VEHICLE (Car drives UNDERNEATH!) + Short 1.6s Explosive Confetti/Balloons!
  if (state.stopsVisible && !isEnd) {
    const avgKmPerSec = state.routeTable.totalKm / Math.max(0.5, state.trip.durationSec);
    state.stops.forEach((st) => {
      if (st.enabled === false) return;
      if (isDrivingPhase && !isLngLatVisibleIn3D([st.lng, st.lat])) return;
      const p = projectToVirtual([st.lng, st.lat]);
      if (isDrivingPhase && km > (st.km || 0) + 0.35 && p.y < h * 0.48) return;
      if (p.x < -35 || p.x > w + 35 || p.y < 12 || p.y > h + 28) return;
      const topFade = Math.min(1, Math.max(0.18, (p.y - 12) / 52));
      const passed = km >= (st.km || 0);
      drawHighwayStopBoard(ctx, p.x, p.y, st.name, st.color, passed, topFade);

      // Short explosive celebration burst when car crosses this stop!
      if (passed && st.fx && st.fx !== 'none') {
        const sinceSec = (km - (st.km || 0)) / Math.max(0.1, avgKmPerSec);
        if (sinceSec >= 0 && sinceSec <= 1.75) {
          drawCelebrationBurst(ctx, p.x, p.y - 18, sinceSec, st.fx, st.fxIntensity || 'med');
        }
      }
    });
  }

  // 3. DRAW 3D ROADSIDE SPONSOR SHOPS / MEDIA PINS (Auto Left/Right Roadside Offset — never blocking asphalt!)
  if (!isEnd && Array.isArray(state.shops)) {
    state.shops.forEach((sh) => {
      if (sh.enabled === false) return;
      const isSpot = Boolean(orbitShop && orbitShop.id === sh.id);
      if (!isSpot && isDrivingPhase && !isLngLatVisibleIn3D([sh.lng, sh.lat])) return;
      const p = projectToVirtual([sh.lng, sh.lat]);
      if (!isSpot && isDrivingPhase && km > (sh.km || 0) + 0.35 && p.y < h * 0.48) return;
      if (p.x < -80 || p.x > w + 80 || p.y < 10 || p.y > h + 80) return;

      // Auto-detect Left vs Right side of road so shop sits cleanly beside asphalt!
      const roadPose = sampleAtKm(state.routeTable, sh.km || 0);
      const rp = projectToVirtual([roadPose.lng, roadPose.lat]);
      const dx = p.x - rp.x;
      const sideSign = Math.abs(dx) > 4 ? Math.sign(dx) : 1;
      const minClear = 26;
      const drawX = isSpot ? p.x : (Math.abs(dx) < minClear ? rp.x + sideSign * minClear : p.x);

      if (sh.displayStyle === 'pin') {
        draw3DPromoPin(ctx, drawX, p.y, sh, { scale: sh.scale || 1.0, isSpotlight: isSpot, sec: s, w });
      } else {
        draw3DRoadsideShop(ctx, drawX, p.y, sh, { scale: sh.scale || 1.0, isNight, isSpotlight: isSpot, sec: s });
      }
    });
  }

  // 4. START & END PINS + MEGA DESTINATION CELEBRATION BURST!
  const roadStartC = state.routeTable.coords[0];
  const startCoord3D = roadStartC || [state.start.lng, state.start.lat];
  const sPt3 = projectToVirtual(startCoord3D);
  const startVisible3D = !isDrivingPhase || (isLngLatVisibleIn3D(startCoord3D) && !(km > 0.45 && sPt3.y < h * 0.48));
  if (startVisible3D && sPt3.x >= -60 && sPt3.x <= w + 60 && sPt3.y >= -60 && sPt3.y <= h + 60) {
    drawRadarPin(ctx, sPt3.x, sPt3.y, 17 * state.start.pinSize, state.start.name, '#22c55e', state.start.mediaEl, isEnd ? 1.18 : 0.9, s, '', w, { photoZoom: state.start.photoZoom, boldCreative: isEnd });
  }

  if (isEnd && Array.isArray(state.legSegments) && state.legSegments.length > 1) {
    for (let i = 0; i < state.legSegments.length - 1; i++) {
      const sg = state.legSegments[i];
      if (sg.mode === 'walk' || !sg.endPt) continue;
      const wp = projectToVirtual([sg.endPt.lng, sg.endPt.lat]);
      drawMiniWaypointDot(ctx, wp.x, wp.y, '#facc15');
    }
  }
  const roadEndC = state.routeTable.coords[state.routeTable.coords.length - 1];
  const endCoord3D = roadEndC || [finalEnd.lng, finalEnd.lat];
  const ePt = projectToVirtual(endCoord3D);
  const endVisible3D = !isDrivingPhase || isLngLatVisibleIn3D(endCoord3D);
  if (endVisible3D && ePt.x >= -60 && ePt.x <= w + 60 && ePt.y >= -60 && ePt.y <= h + 60) {
    drawRadarPin(ctx, ePt.x, ePt.y, 17 * (finalEnd.pinSize || state.end.pinSize), finalEnd.name, '#ef4444', finalEnd.mediaEl || state.end.mediaEl, isEnd ? 1.24 : 0.9, s, state.end.bigText, w, { photoZoom: state.end.photoZoom, boldCreative: isEnd });
    // MEGA Finale Celebration right as car arrives (clears in 1.6s before full zoom-out settles!)
    if (isEnd && state.outro?.enabled !== false && outroElapsed <= 1.75 && state.outro?.fx && state.outro.fx !== 'none') {
      drawCelebrationBurst(ctx, ePt.x, ePt.y - 22, outroElapsed, state.outro.fx, 'mega');
    }
  }

  const legState = getCumulativeLegMetrics(km, distFrac);
  if (haltEvent) {
    const sched = computeStageClockSchedule();
    const prevSc = sched[haltEvent.stageIdx - 1];
    const nextSc = sched[haltEvent.stageIdx];
    const beforeHaltMins = prevSc ? prevSc.endMins : (currentClockMins - haltEvent.haltMins);
    const afterHaltMins = nextSc ? nextSc.startMins : (beforeHaltMins + haltEvent.haltMins);
    const waitLabel = haltEvent.haltMins > 0
      ? `⏳ ${haltEvent.haltMins}m Wait • ${haltEvent.placeName}`
      : `⚡ Next Stage • ${haltEvent.placeName}`;
    if (haltEvent.effect === 'title_cut') {
      drawHaltBadge(ctx, w, h, waitLabel, haltEvent.prog);
    } else if (haltEvent.effect === 'zoom_swap') {
      // Pure cinematic -1.8 Zoom Out/In + Vehicle Swap at 50% (map stays clear!)
    } else {
      drawCenterHaltClock(ctx, w, h, beforeHaltMins, afterHaltMins, haltEvent.prog, waitLabel);
      if (playing && state.camera.soundOn && !exporting) {
        try { soundEngine.playClockTick(); } catch {}
      }
    }
  }
  const hideForPromo = Boolean((orbitShop && orbitShop.hideHud !== false) || haltEvent);
  const hudMilestones = [];
  const hudTotalKm = Math.max(0.01, state.routeTable?.totalKm || 1);
  if (Array.isArray(state.legSegments) && state.legSegments.length > 1) {
    for (let mi = 1; mi < state.legSegments.length; mi++) {
      const sk = state.legSegments[mi]?.kmStart;
      if (Number.isFinite(sk)) hudMilestones.push({ frac: sk / hudTotalKm, kind: 'stage' });
    }
  }
  lastHudRect = hideForPromo ? null : drawLiveHud(ctx, w, h, km, state.routeTable.totalKm, state.trip.timeLabel, legState.totalCost, distFrac, legState.activeMode, state.hud, hudMilestones);
  if (!isEnd) lastOutroRect = null;
  if (!isEnd && !hideForPromo) {
    lastClockRect = drawLiveClock(ctx, w, h, currentClockMins, state.clock);
    lastCostRect = drawStatChip(ctx, w, h, '💰', `₹${Math.round(legState.liveCost)}`, state.costChip, '#facc15');
    lastKmRect = drawStatChip(ctx, w, h, '📍', `${Math.round(km)} / ${Math.round(state.routeTable.totalKm)} km`, state.kmChip, '#38bdf8');
  } else {
    // Final Review: Hide floating Clock/Cost/KM chips so Start & End 3D pins shine with ZERO overlap!
    lastClockRect = null; lastCostRect = null; lastKmRect = null;
  }
  lastPipRects = drawPipLayers(ctx, w, h, state.pips, s);
  lastOverlayRects = drawCustomOverlays(ctx, w, h, state.overlays, s);

  if (isEnd && state.outro?.enabled !== false) {
    const totalJourneyMins = computeStageClockSchedule().reduce((a, sc) => a + (sc.realMins || 0), 0);
    const endingTimeLabel = totalJourneyMins > 0 ? formatMinutesHuman(totalJourneyMins) : state.trip.timeLabel;
    lastOutroRect = drawMinimalEnding(ctx, w, h, state.routeTable.totalKm, endingTimeLabel, legState.totalCost, state.trip.cta, Math.min(1, (rawDriveSec - totalDriveWithOrbits) / 0.5), state.outro);
  } else if (isEnd) {
    lastOutroRect = null;
  }
}

// ==============================================================================
// 8. PLAYBACK + EXACT OLD-APP TRUE 2x HIDPI 30/60FPS MP4 EXPORT (WAIT TILES!)
// ==============================================================================
let lastAudioPhase = null;
function syncSoundToggleUI() {
  const on = Boolean(state.camera.soundOn);
  const icoName = on ? 'volume_up' : 'volume_off';
  ['btn-sound-toggle', 'btn-fs-sound'].forEach((id) => {
    const ico = $(id)?.querySelector('.ms-ico');
    if (ico) ico.textContent = icoName;
  });
  if ($('inp-sound-on')) $('inp-sound-on').checked = on;
}
function syncLivePhaseSfx(secNow) {
  if (!playing || !state.camera.soundOn || exporting) return;
  const hookDur = getHookDur();
  const glideDur = state.hook.enabled ? state.trip.glideSec : 0;
  const driveTotal = getTotalStagesDriveSec() + getSponsorOrbitTotalSec();
  let phase = 'drive';
  if (secNow < hookDur) phase = 'hook';
  else if (secNow < hookDur + glideDur) phase = 'glide';
  else if (secNow >= hookDur + glideDur + driveTotal) phase = 'outro';

  if (phase !== lastAudioPhase) {
    const prev = lastAudioPhase;
    lastAudioPhase = phase;
    if (phase === 'hook') {
      try { soundEngine.stopEngine(); soundEngine.playHookRiser(Math.min(2.2, Math.max(1.1, hookDur - 0.15))); } catch {}
    } else if ((phase === 'glide' || phase === 'drive') && prev === 'hook') {
      try { soundEngine.playWhoosh(); } catch {}
    } else if (phase === 'outro') {
      try {
        soundEngine.stopEngine();
        if (state.outro?.enabled !== false) {
          soundEngine.playWhoosh();
          setTimeout(() => { try { soundEngine.playPop(); } catch {} }, 80);
        }
      } catch {}
    }
  }
}
function loop(ts) {
  if (!playing) return;
  const dt = Math.min(0.05, Math.max(0.004, (ts - lastFrameTs) / 1000));
  curSec += dt;
  lastFrameTs = ts;
  syncLivePhaseSfx(curSec);
  if (curSec >= getTotalSec()) { curSec = getTotalSec(); renderFrame(curSec, false, dt); stopPlayback(); return; }
  renderFrame(curSec, false, dt);
  rafId = requestAnimationFrame(loop);
}
function stopPlayback() {
  playing = false;
  lastAudioPhase = null;
  cancelAnimationFrame(rafId);
  try { soundEngine.stopEngine(); } catch {}
  $('btn-play').textContent = '▶ Play';
  if ($('btn-fs-play')) $('btn-fs-play').textContent = '▶ Play';
}
$('btn-play').addEventListener('click', () => {
  if (playing) { stopPlayback(); return; }
  if (!hasValidEnd() || !state.routeTable) {
    toast('Pehle Destination location set karein');
    return;
  }
  // Synchronously unlock Web Audio inside user gesture!
  try {
    soundEngine.setEnabled(state.camera.soundOn);
    if (state.camera.soundOn) soundEngine.unlock();
  } catch {}
  if (curSec >= getTotalSec() - 0.1) curSec = 0;
  lastAudioPhase = null;
  playing = true;
  lastFrameTs = performance.now();
  $('btn-play').textContent = '❚❚ Pause';
  if ($('btn-fs-play')) $('btn-fs-play').textContent = '❚❚ Pause';
  syncLivePhaseSfx(curSec);
  rafId = requestAnimationFrame(loop);
});
$('btn-replay').addEventListener('click', () => {
  try {
    soundEngine.setEnabled(state.camera.soundOn);
    if (state.camera.soundOn) soundEngine.unlock();
  } catch {}
  curSec = 0;
  stopPlayback();
  $('btn-play').click();
});
const toggleLiveSound = () => {
  state.camera.soundOn = !state.camera.soundOn;
  syncSoundToggleUI();
  try {
    soundEngine.setEnabled(state.camera.soundOn);
    if (state.camera.soundOn) soundEngine.unlock();
    else soundEngine.stopEngine();
  } catch {}
  markDirty();
  toast(state.camera.soundOn ? '🔊 Live Audio ON' : '🔇 Live Audio Muted');
};
$('btn-sound-toggle')?.addEventListener('click', toggleLiveSound);
$('btn-fs-sound')?.addEventListener('click', toggleLiveSound);
$('scrubber').addEventListener('input', (e) => { stopPlayback(); curSec = (Number(e.target.value) / 1000) * getTotalSec(); renderFrame(curSec, true, 0.033); });

function createExportBgHelper() {
  let worker = null;
  let workerUrl = null;
  let nextId = 1;
  const pending = new Map();
  let keepAudioCtx = null;
  let wakeLock = null;

  try {
    const code = 'self.onmessage = (e) => { const { id, ms } = e.data; setTimeout(() => self.postMessage(id), Math.max(1, ms || 16)); };';
    workerUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
    worker = new Worker(workerUrl);
    worker.onmessage = (e) => {
      const fn = pending.get(e.data);
      if (fn) { pending.delete(e.data); fn(); }
    };
  } catch {
    worker = null;
  }

  // Ultra-quiet silent Web Audio keepalive so browser doesn't freeze background tab
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      keepAudioCtx = new AC();
      const osc = keepAudioCtx.createOscillator();
      const gain = keepAudioCtx.createGain();
      gain.gain.value = 0.00001;
      osc.connect(gain);
      gain.connect(keepAudioCtx.destination);
      osc.start();
    }
  } catch {
    keepAudioCtx = null;
  }

  // Optional Screen Wake Lock
  try {
    if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
      navigator.wakeLock.request('screen').then((wl) => { wakeLock = wl; }).catch(() => {});
    }
  } catch {}

  const waitWorkerTick = (ms = 16) => new Promise((resolve) => {
    if (!worker) { setTimeout(resolve, Math.max(1, ms)); return; }
    const id = nextId++;
    pending.set(id, resolve);
    worker.postMessage({ id, ms: Math.max(1, ms) });
  });

  const cleanup = () => {
    try { pending.forEach((fn) => fn()); pending.clear(); } catch {}
    try { if (worker) worker.terminate(); } catch {}
    try { if (workerUrl) URL.revokeObjectURL(workerUrl); } catch {}
    try { if (keepAudioCtx) keepAudioCtx.close(); } catch {}
    try { if (wakeLock) wakeLock.release(); } catch {}
  };

  return { waitWorkerTick, cleanup };
}

function waitTiles(maxMs = 600, waitFn = null) {
  map.triggerRepaint();
  // When browser tab is in background, NEVER wait on requestAnimationFrame (browsers pause rAF!)
  if (document.hidden) {
    const bgWait = Math.min(maxMs, 75);
    return waitFn ? waitFn(bgWait) : new Promise((r) => setTimeout(r, bgWait));
  }
  if (map.loaded() && map.areTilesLoaded()) {
    return new Promise((r) => requestAnimationFrame(r));
  }
  return new Promise((resolve) => {
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    const onRender = () => { if (map.areTilesLoaded()) { map.off('render', onRender); fin(); } };
    map.on('render', onRender);
    if (waitFn) {
      waitFn(maxMs).then(() => { map.off('render', onRender); fin(); });
    } else {
      setTimeout(() => { map.off('render', onRender); fin(); }, maxMs);
    }
  });
}

let exportPaused = false;
let exportAutoPaused = false;
let exportResumeResolve = null;
let lastExportPct = 0;
let exportOrigDocTitle = '';

function setExportBtnState(mode) {
  const btn = $('btn-exp-start');
  if (!btn) return;
  btn.disabled = false;
  if (mode === 'pause') {
    btn.textContent = '⏸ Pause Export';
    btn.style.background = '';
    btn.style.color = '';
  } else if (mode === 'resume') {
    btn.textContent = `▶ Resume Export (${lastExportPct}%)`;
    btn.style.background = 'linear-gradient(135deg, #16a34a, #22c55e)';
    btn.style.color = '#021a0a';
  } else {
    btn.textContent = '⬇ Start Export';
    btn.style.background = '';
    btn.style.color = '';
  }
}

function pauseActiveExport(isAuto = false) {
  if (!exporting) return;
  exportPaused = true;
  exportAutoPaused = Boolean(isAuto);
  setExportBtnState('resume');
  if ($('exp-status-text')) {
    $('exp-status-text').textContent = `⏸ Paused at ${lastExportPct}% — Click "Resume Export" to continue`;
  }
  document.title = '⏸ Export Paused';
}

function resumeActiveExport() {
  if (!exporting || !exportPaused) return;
  exportPaused = false;
  exportAutoPaused = false;
  setExportBtnState('pause');
  if (exportOrigDocTitle) document.title = exportOrigDocTitle;
  const res = exportResumeResolve;
  exportResumeResolve = null;
  if (res) res();
}

function waitUntilExportResumed() {
  if (!exportPaused || cancelExportFlag) return Promise.resolve();
  return new Promise((resolve) => {
    exportResumeResolve = resolve;
  });
}

function cancelActiveExport() {
  cancelExportFlag = true;
  exportPaused = false;
  exportAutoPaused = false;
  const res = exportResumeResolve;
  exportResumeResolve = null;
  if (res) res();
}

$('btn-export-cancel')?.addEventListener('click', cancelActiveExport);

let exportModalMode = 'full'; // 'full' | 'clip'
let exportClipStart = 0;
let exportClipEnd = 10;

function getExportTimelineBounds() {
  const hookDurE = getHookDur();
  const glideDurE = state.hook.enabled ? state.trip.glideSec : 0;
  const driveTotalE = getTotalStagesDriveSec() + getSponsorOrbitTotalSec();
  const introEnd = hookDurE + glideDurE;
  const coreEnd = introEnd + driveTotalE;
  const fullTotal = Math.max(0.5, getTotalSec());
  return { hookDurE, glideDurE, driveTotalE, introEnd, coreEnd, fullTotal };
}

function computeSelectedExportPlan() {
  const b = getExportTimelineBounds();
  if (exportModalMode === 'clip') {
    const s0 = Math.max(0, Math.min(b.fullTotal - 0.5, Number(exportClipStart) || 0));
    const s1 = Math.max(s0 + 0.5, Math.min(b.fullTotal, Number(exportClipEnd) || b.fullTotal));
    const dur = Math.max(0.5, s1 - s0);
    return {
      mode: 'clip',
      intervals: [[s0, s1]],
      durSec: dur,
      clipStart: s0,
      clipEnd: s1,
      sectionTag: `clip-${Math.round(s0)}s-${Math.round(s1)}s`,
      summaryText: `Clip • ${s0.toFixed(1)}s – ${s1.toFixed(1)}s (${dur.toFixed(1)}s)`
    };
  }

  const incIntro = Boolean($('exp-inc-intro')?.checked) && !$('exp-inc-intro')?.disabled;
  const incCore = Boolean($('exp-inc-core')?.checked);
  const incOutro = Boolean($('exp-inc-outro')?.checked) && !$('exp-inc-outro')?.disabled;

  const raw = [];
  const names = [];
  const tags = [];
  if (incIntro && b.introEnd > 0.05) { raw.push([0, b.introEnd]); names.push('Intro'); tags.push('intro'); }
  if (incCore && b.coreEnd > b.introEnd + 0.05) { raw.push([b.introEnd, b.coreEnd]); names.push('Core'); tags.push('core'); }
  if (incOutro && b.fullTotal > b.coreEnd + 0.05) { raw.push([b.coreEnd, b.fullTotal]); names.push('Outro'); tags.push('outro'); }

  if (!raw.length) {
    raw.push([0, b.fullTotal]);
    names.push('Full');
    tags.push('full');
  }

  // Merge adjacent intervals cleanly
  const merged = [];
  for (const [t0, t1] of raw) {
    if (merged.length && Math.abs(merged[merged.length - 1][1] - t0) <= 0.02) {
      merged[merged.length - 1][1] = t1;
    } else {
      merged.push([t0, t1]);
    }
  }
  const durSec = merged.reduce((acc, [a, c]) => acc + Math.max(0, c - a), 0);
  const hasIntroAvail = state.hook.enabled && b.introEnd > 0.05;
  const hasOutroAvail = state.outro?.enabled !== false && b.fullTotal > b.coreEnd + 0.05;
  const isAllSelected = (!hasIntroAvail || incIntro) && incCore && (!hasOutroAvail || incOutro);
  const sectionTag = isAllSelected ? '' : tags.join('-');
  const labelLead = isAllSelected
    ? 'Full Video'
    : (names.length === 1 ? `${names[0]} Only` : names.join(' + '));
  const summaryText = isAllSelected
    ? `Full Video • ${durSec.toFixed(1)}s (${names.join(' + ')})`
    : `${labelLead} • ${durSec.toFixed(1)}s`;

  return { mode: 'full', intervals: merged, durSec: Math.max(0.5, durSec), sectionTag, summaryText };
}

function mapExportSecToTimeline(eSec, intervals) {
  let rem = Math.max(0, Number(eSec) || 0);
  for (let idx = 0; idx < intervals.length; idx++) {
    const [t0, t1] = intervals[idx];
    const len = Math.max(0, t1 - t0);
    if (rem <= len || idx === intervals.length - 1) {
      return { timelineSec: Math.min(t1, t0 + Math.min(rem, len)), segIdx: idx };
    }
    rem -= len;
  }
  return { timelineSec: 0, segIdx: 0 };
}

function syncExportRangeUI() {
  const b = getExportTimelineBounds();
  const maxT = Math.max(0.5, Number(b.fullTotal.toFixed(1)));
  exportClipStart = Math.max(0, Math.min(maxT - 0.5, Number(exportClipStart) || 0));
  exportClipEnd = Math.max(exportClipStart + 0.5, Math.min(maxT, Number(exportClipEnd) || maxT));

  const sEl = $('exp-clip-start');
  const eEl = $('exp-clip-end');
  if (sEl && eEl) {
    sEl.max = String(maxT);
    eEl.max = String(maxT);
    sEl.value = String(exportClipStart.toFixed(1));
    eEl.value = String(exportClipEnd.toFixed(1));
    // Raise active thumb z-index when close to end so start thumb stays draggable
    sEl.style.zIndex = exportClipStart > maxT - 1.0 ? '4' : '2';
    eEl.style.zIndex = '3';
  }
  const fill = $('exp-dual-fill');
  if (fill) {
    const leftPct = (exportClipStart / maxT) * 100;
    const widthPct = Math.max(0.5, ((exportClipEnd - exportClipStart) / maxT) * 100);
    fill.style.left = `${leftPct.toFixed(2)}%`;
    fill.style.width = `${widthPct.toFixed(2)}%`;
  }
  if ($('exp-val-start')) $('exp-val-start').textContent = `${exportClipStart.toFixed(1)}s`;
  if ($('exp-val-end')) $('exp-val-end').textContent = `${exportClipEnd.toFixed(1)}s`;
  if ($('exp-val-dur')) $('exp-val-dur').textContent = `${Math.max(0.5, exportClipEnd - exportClipStart).toFixed(1)}s`;

  $('exp-tab-full')?.classList.toggle('active', exportModalMode === 'full');
  $('exp-tab-clip')?.classList.toggle('active', exportModalMode === 'clip');
  $('exp-panel-full')?.classList.toggle('hidden', exportModalMode !== 'full');
  $('exp-panel-clip')?.classList.toggle('hidden', exportModalMode !== 'clip');

  const plan = computeSelectedExportPlan();
  if ($('exp-range-summary')) $('exp-range-summary').textContent = plan.summaryText;
}

$('exp-tab-full')?.addEventListener('click', () => { if (exporting) return; exportModalMode = 'full'; syncExportRangeUI(); });
$('exp-tab-clip')?.addEventListener('click', () => { if (exporting) return; exportModalMode = 'clip'; syncExportRangeUI(); });

['exp-inc-intro', 'exp-inc-core', 'exp-inc-outro'].forEach((id) => {
  $(id)?.addEventListener('change', (e) => {
    const anyOn = ['exp-inc-intro', 'exp-inc-core', 'exp-inc-outro'].some((cid) => {
      const el = $(cid);
      return el && !el.disabled && el.checked;
    });
    if (!anyOn) {
      e.target.checked = true;
      toast('Kam se kam 1 section select rakhein');
    }
    syncExportRangeUI();
  });
});

$('exp-clip-start')?.addEventListener('input', (e) => {
  if (exporting) return;
  const maxT = Math.max(0.5, getTotalSec());
  let v = Math.max(0, Math.min(maxT - 0.5, parseFloat(e.target.value) || 0));
  if (v > exportClipEnd - 0.5) v = Math.max(0, exportClipEnd - 0.5);
  exportClipStart = Number(v.toFixed(1));
  syncExportRangeUI();
  renderFrame(exportClipStart, true, 0.033);
});
$('exp-clip-end')?.addEventListener('input', (e) => {
  if (exporting) return;
  const maxT = Math.max(0.5, getTotalSec());
  let v = Math.max(0.5, Math.min(maxT, parseFloat(e.target.value) || maxT));
  if (v < exportClipStart + 0.5) v = Math.min(maxT, exportClipStart + 0.5);
  exportClipEnd = Number(v.toFixed(1));
  syncExportRangeUI();
  renderFrame(exportClipEnd, true, 0.033);
});
$('btn-exp-here5')?.addEventListener('click', () => {
  if (exporting) return;
  const maxT = Math.max(0.5, getTotalSec());
  const center = Math.max(0, Math.min(maxT, Number(curSec) || 0));
  let s0 = Math.max(0, center - 5);
  let s1 = Math.min(maxT, center + 5);
  if (s1 - s0 < 0.5) { s0 = Math.max(0, maxT - 0.5); s1 = maxT; }
  exportClipStart = Number(s0.toFixed(1));
  exportClipEnd = Number(s1.toFixed(1));
  syncExportRangeUI();
  renderFrame(exportClipStart, true, 0.033);
});
$('btn-exp-setstart')?.addEventListener('click', () => {
  if (exporting) return;
  const maxT = Math.max(0.5, getTotalSec());
  const nowS = Math.max(0, Math.min(maxT - 0.5, Number(curSec) || 0));
  exportClipStart = Number(nowS.toFixed(1));
  if (exportClipEnd < exportClipStart + 0.5) exportClipEnd = Number(Math.min(maxT, exportClipStart + 5).toFixed(1));
  syncExportRangeUI();
  renderFrame(exportClipStart, true, 0.033);
});
$('btn-exp-setend')?.addEventListener('click', () => {
  if (exporting) return;
  const maxT = Math.max(0.5, getTotalSec());
  const nowE = Math.max(0.5, Math.min(maxT, Number(curSec) || maxT));
  exportClipEnd = Number(nowE.toFixed(1));
  if (exportClipStart > exportClipEnd - 0.5) exportClipStart = Number(Math.max(0, exportClipEnd - 5).toFixed(1));
  syncExportRangeUI();
  renderFrame(exportClipEnd, true, 0.033);
});

function openExportModal() {
  if (!hasValidEnd() || !state.routeTable) {
    toast('Pehle Destination location set karein');
    return;
  }
  if (typeof VideoEncoder === 'undefined' || typeof Mp4Muxer === 'undefined') {
    toast('Use Chrome/Edge desktop browser for MP4 export');
    return;
  }
  stopPlayback();
  if ($('exp-modal-res') && $('inp-export-res')) $('exp-modal-res').value = $('inp-export-res').value;
  if ($('exp-modal-fps') && $('inp-export-fps')) $('exp-modal-fps').value = $('inp-export-fps').value;
  $('exp-progress-wrap')?.classList.add('hidden');
  if ($('exp-progress-fill')) $('exp-progress-fill').style.width = '0%';
  if ($('exp-progress-pct')) $('exp-progress-pct').textContent = '0%';
  lastExportPct = 0;
  setExportBtnState('start');
  const bOpen = getExportTimelineBounds();
  const introAvail = Boolean(state.hook.enabled && bOpen.introEnd > 0.05);
  const outroAvail = Boolean(state.outro?.enabled !== false && bOpen.fullTotal > bOpen.coreEnd + 0.05);
  if ($('exp-inc-intro')) {
    $('exp-inc-intro').disabled = !introAvail;
    $('exp-inc-intro').checked = introAvail;
    $('exp-lbl-intro')?.classList.toggle('is-disabled', !introAvail);
  }
  if ($('exp-inc-core')) {
    $('exp-inc-core').disabled = false;
    $('exp-inc-core').checked = true;
  }
  if ($('exp-inc-outro')) {
    $('exp-inc-outro').disabled = !outroAvail;
    $('exp-inc-outro').checked = outroAvail;
    $('exp-lbl-outro')?.classList.toggle('is-disabled', !outroAvail);
  }
  exportModalMode = 'full';
  exportClipStart = Number(Math.max(0, Math.min(bOpen.fullTotal - 0.5, Number(curSec) || 0)).toFixed(1));
  exportClipEnd = Number(Math.min(bOpen.fullTotal, Math.max(exportClipStart + 0.5, exportClipStart + 10)).toFixed(1));
  syncExportRangeUI();
  $('export-modal')?.classList.remove('hidden');
}

function closeExportModal() {
  if (exporting) {
    cancelActiveExport();
    return;
  }
  $('export-modal')?.classList.add('hidden');
}

$('btn-export-mp4')?.addEventListener('click', openExportModal);
$('btn-exp-close')?.addEventListener('click', closeExportModal);
$('btn-exp-cancel')?.addEventListener('click', closeExportModal);

$('btn-exp-start')?.addEventListener('click', async () => {
  if (exporting) {
    if (exportPaused) resumeActiveExport();
    else pauseActiveExport(false);
    return;
  }
  if (!state.routeTable) return;
  exporting = true;
  cancelExportFlag = false;
  exportPaused = false;
  exportAutoPaused = false;
  exportResumeResolve = null;
  lastExportPct = 0;
  exportOrigDocTitle = document.title;
  const startBtn = $('btn-exp-start');
  setExportBtnState('pause');
  $('exp-progress-wrap')?.classList.remove('hidden');
  if ($('exp-status-text')) $('exp-status-text').textContent = 'Rendering 1:1 WYSIWYG frames...';

  const resVal = $('exp-modal-res')?.value || $('inp-export-res')?.value || '1080';
  const fps = Number($('exp-modal-fps')?.value || $('inp-export-fps')?.value) || 30;
  if ($('inp-export-res')) $('inp-export-res').value = resVal;
  if ($('inp-export-fps')) $('inp-export-fps').value = String(fps);

  const EXPORT_PRESETS = {
    '240': { w: 240, h: 432, bitrate: 800_000, tileMaxMs: 80, tag: '240p' },
    '360': { w: 360, h: 640, bitrate: 1_500_000, tileMaxMs: 90, tag: '360p' },
    '480': { w: 480, h: 848, bitrate: 2_800_000, tileMaxMs: 110, tag: '480p' },
    '720': { w: 720, h: 1280, bitrate: fps === 60 ? 12_000_000 : 8_000_000, tileMaxMs: 600, tag: '720p' },
    '1080': { w: 1080, h: 1920, bitrate: fps === 60 ? 22_000_000 : 16_000_000, tileMaxMs: 600, tag: '1080p' }
  };
  const preset = EXPORT_PRESETS[resVal] || EXPORT_PRESETS['1080'];
  const outW = preset.w;
  const outH = preset.h;
  const bitrate = preset.bitrate;
  const tileWaitMaxMs = preset.tileMaxMs;
  const resTag = preset.tag;
  const totalSec = getTotalSec();
  const exportPlan = computeSelectedExportPlan();
  const exportIntervals = exportPlan.intervals;
  const exportDurSec = exportPlan.durSec;
  const bgHelper = createExportBgHelper();
  const totalFrames = Math.max(1, Math.ceil(exportDurSec * fps));

  // 1:1 WYSIWYG — NEVER mutate live #preview-frame CSS size! Scale HiDPI pixelRatio cleanly on existing 9:16 frame!
  const frameEl = $('preview-frame');
  const ovCv = $('overlay-canvas');
  const liveRect = frameEl.getBoundingClientRect();
  const liveW = Math.max(200, liveRect.width || logicalW || 360);
  const liveH = Math.max(350, liveRect.height || logicalH || 640);
  const exportDpr = outW / liveW;

  logicalW = VIRTUAL_W;
  logicalH = VIRTUAL_H;
  map.setPixelRatio(exportDpr);
  map.resize();
  ovCv.width = outW;
  ovCv.height = outH;

  const comp = document.createElement('canvas'); comp.width = outW; comp.height = outH;
  const cc = comp.getContext('2d', { alpha: false });
  const mapCv = map.getCanvas();

  try {
    const hookDurE = getHookDur();
    const glideDurE = state.hook.enabled ? state.trip.glideSec : 0;
    const driveTotalE = getTotalStagesDriveSec() + getSponsorOrbitTotalSec();

    let offlineAudioBuf = null;
    let audioCodecOk = false;
    if (state.camera.soundOn && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      try {
        const aSup = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 });
        if (aSup?.supported) {
          const sfxEvents = [];
          const outroStartE = hookDurE + glideDurE + driveTotalE;
          if (state.hook.enabled) {
            sfxEvents.push({ sec: 0.04, type: 'hook_riser', dur: Math.min(2.2, Math.max(1.2, hookDurE - 0.15)) });
            sfxEvents.push({ sec: hookDurE, type: 'whoosh' });
          }
          if (state.outro?.enabled !== false) {
            sfxEvents.push({ sec: outroStartE, type: 'whoosh' });
            sfxEvents.push({ sec: outroStartE + 0.08, type: 'pop' });
          }

          let prevOrbitId = null;
          for (let t = hookDurE + glideDurE; t < outroStartE; t += 0.12) {
            const rds = t - hookDurE - glideDurE;
            const res = resolveDriveWithSponsorOrbits(rds);
            if (res.haltEvent && (!res.haltEvent.effect || res.haltEvent.effect === 'clock_spin')) {
              sfxEvents.push({ sec: t, type: 'clock_tick' });
            }
            if (res.orbitShop && res.orbitShop.id !== prevOrbitId) {
              prevOrbitId = res.orbitShop.id;
              sfxEvents.push({ sec: t, type: 'sponsor_chime' });
            } else if (!res.orbitShop) {
              prevOrbitId = null;
            }
          }
          offlineAudioBuf = await soundEngine.renderOfflineAudio({
            startSec: 0,
            lenSec: totalSec,
            outroStartSec: outroStartE,
            profile: 'car',
            getProfileAtSec: (absSec) => {
              if (absSec < hookDurE + glideDurE) return 'off';
              const rds = absSec - hookDurE - glideDurE;
              if (rds >= driveTotalE) return 'off';
              const res = resolveDriveWithSponsorOrbits(rds);
              if (res.haltEvent || res.orbitShop) return 'off';
              const stAt = mapStageDriveTimeToKmAndSpeed(res.driveT);
              const segAt = stAt.activeSeg || getActiveStageSegment(stAt.km);
              const sp = resolveStageSoundProfile(segAt);
              if (sp && sp !== 'auto') return sp;
              const m = segAt?.mode || state.routeMode;
              return m === 'train' ? 'train' : m === 'flight' ? 'flight' : m === 'walk' ? 'off' : 'car';
            },
            getSpeedAtSec: (absSec) => {
              if (absSec < hookDurE + glideDurE) return { spd: 0, isStopped: true };
              const rds = absSec - hookDurE - glideDurE;
              if (rds >= driveTotalE) return { spd: 0, isStopped: true };
              const res = resolveDriveWithSponsorOrbits(rds);
              if (res.haltEvent || res.orbitShop) return { spd: 0, isStopped: true };
              const stAt = mapStageDriveTimeToKmAndSpeed(res.driveT);
              return { spd: stAt.speedFactor, isStopped: false };
            },
            events: sfxEvents
          });
          if (offlineAudioBuf) audioCodecOk = true;
        }
      } catch (aErr) {
        console.warn('AudioEncoder fallback to video-only:', aErr);
        audioCodecOk = false;
      }
    }

    const muxerCfg = {
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width: outW, height: outH },
      fastStart: 'in-memory'
    };
    if (audioCodecOk) {
      muxerCfg.audio = { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 };
    }
    const muxer = new Mp4Muxer.Muxer(muxerCfg);
    const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (err) => console.error(err) });
    let audioEnc = null;
    if (audioCodecOk) {
      audioEnc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (err) => console.error(err) });
      audioEnc.configure({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 });
    }

    const codecs = ['avc1.64002a', 'avc1.640028', 'avc1.4d0028', 'avc1.420028'];
    let picked = codecs[0];
    for (const cd of codecs) {
      try {
        const sup = await VideoEncoder.isConfigSupported({ codec: cd, width: outW, height: outH, bitrate, framerate: fps });
        if (sup.supported) { picked = cd; break; }
      } catch {}
    }
    enc.configure({ codec: picked, width: outW, height: outH, bitrate, framerate: fps });

    const dtStep = 1 / fps;
    const frameUs = Math.round(1_000_000 / fps);

    const onExportVisibilityChange = () => {
      if (!exporting || cancelExportFlag) return;
      if (document.hidden && !exportPaused) {
        pauseActiveExport(true);
      } else if (!document.hidden && exportPaused && exportAutoPaused) {
        resumeActiveExport();
      }
    };
    document.addEventListener('visibilitychange', onExportVisibilityChange);

    let prevExportSegIdx = -1;
    try {
      for (let i = 0; i <= totalFrames; i++) {
        if (cancelExportFlag) break;
        if (document.hidden && !exportPaused) {
          pauseActiveExport(true);
        }
        if (exportPaused) {
          await waitUntilExportResumed();
          if (cancelExportFlag) break;
          if (Math.abs((map.getPixelRatio?.() || 1) - exportDpr) > 0.001) {
            map.setPixelRatio(exportDpr);
            map.resize();
          }
          await new Promise((r) => requestAnimationFrame(r));
          try { map.triggerRepaint(); } catch {}
          await waitTiles(tileWaitMaxMs, bgHelper.waitWorkerTick);
        }
        if (Math.abs((map.getPixelRatio?.() || 1) - exportDpr) > 0.001) {
          map.setPixelRatio(exportDpr);
          map.resize();
        }
        const mapped = mapExportSecToTimeline(i / fps, exportIntervals);
        const isJump = (i === 0) || (mapped.segIdx !== prevExportSegIdx);
        prevExportSegIdx = mapped.segIdx;
        renderFrame(mapped.timelineSec, isJump, dtStep);
        await waitTiles(tileWaitMaxMs, bgHelper.waitWorkerTick);
        if ((exportPaused || document.hidden) && !cancelExportFlag) {
          if (document.hidden && !exportPaused) pauseActiveExport(true);
          i--;
          continue;
        }
        cc.fillStyle = '#070b14';
        cc.fillRect(0, 0, outW, outH);
        cc.drawImage(mapCv, 0, 0, outW, outH);
        cc.drawImage(ovCv, 0, 0, outW, outH);

        while (enc.encodeQueueSize > 6 && !cancelExportFlag) {
          await bgHelper.waitWorkerTick(8);
        }
        const vf = new VideoFrame(comp, { timestamp: i * frameUs, duration: frameUs });
        enc.encode(vf, { keyFrame: i % fps === 0 });
        vf.close();
        if (i % 3 === 0 || i === totalFrames) {
          const pct = Math.min(100, Math.round((i / Math.max(1, totalFrames)) * 100));
          lastExportPct = pct;
          if ($('exp-progress-fill')) $('exp-progress-fill').style.width = `${pct}%`;
          if ($('exp-progress-pct')) $('exp-progress-pct').textContent = `${pct}%`;
          if (!exportPaused && $('exp-status-text')) {
            $('exp-status-text').textContent = `Encoding ${resTag} (${i}/${totalFrames}) • Keep window visible (separate window OK)`;
          }
        }
      }
    } finally {
      document.removeEventListener('visibilitychange', onExportVisibilityChange);
      if (exportOrigDocTitle) document.title = exportOrigDocTitle;
    }

    if (!cancelExportFlag) {
      if ($('exp-status-text')) $('exp-status-text').textContent = 'Muxing audio & finalizing MP4...';
      await enc.flush();
      enc.close();
      if (audioEnc && offlineAudioBuf) {
        const rawCh0 = offlineAudioBuf.getChannelData(0);
        const rawCh1 = offlineAudioBuf.numberOfChannels > 1 ? offlineAudioBuf.getChannelData(1) : rawCh0;
        const sr = offlineAudioBuf.sampleRate;
        const fullLen = rawCh0.length;

        // Sample-accurate AAC audio slice matching exact exportIntervals
        const ranges = [];
        let totalSlicedSamples = 0;
        for (const [t0, t1] of exportIntervals) {
          const s0 = Math.max(0, Math.min(fullLen, Math.floor(t0 * sr)));
          const s1 = Math.max(s0, Math.min(fullLen, Math.floor(t1 * sr)));
          if (s1 > s0) {
            ranges.push([s0, s1]);
            totalSlicedSamples += (s1 - s0);
          }
        }
        const slicedCh0 = new Float32Array(totalSlicedSamples);
        const slicedCh1 = new Float32Array(totalSlicedSamples);
        let writeOff = 0;
        for (const [s0, s1] of ranges) {
          slicedCh0.set(rawCh0.subarray(s0, s1), writeOff);
          slicedCh1.set(rawCh1.subarray(s0, s1), writeOff);
          writeOff += (s1 - s0);
        }

        const chunkFrames = 4096;
        for (let offIdx = 0; offIdx < slicedCh0.length; offIdx += chunkFrames) {
          const n = Math.min(chunkFrames, slicedCh0.length - offIdx);
          const planar = new Float32Array(n * 2);
          planar.set(slicedCh0.subarray(offIdx, offIdx + n), 0);
          planar.set(slicedCh1.subarray(offIdx, offIdx + n), n);
          const ad = new AudioData({
            format: 'f32-planar',
            sampleRate: sr,
            numberOfFrames: n,
            numberOfChannels: 2,
            timestamp: Math.round((offIdx / sr) * 1_000_000),
            data: planar
          });
          audioEnc.encode(ad);
          ad.close();
        }
        await audioEnc.flush();
        audioEnc.close();
      }
      muxer.finalize();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([muxer.target.buffer], { type: 'video/mp4' }));
      const safeName = String(state.journeyName || 'mapstudio-reel').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'mapstudio-reel';
      const tagPart = exportPlan.sectionTag ? `-${exportPlan.sectionTag}` : '';
      a.download = `${safeName}${tagPart}-${resTag}-${fps}fps.mp4`;
      a.click();
      toast(`✓ 1:1 WYSIWYG ${resTag} ${fps}fps MP4 Downloaded!`);
      $('export-modal')?.classList.add('hidden');
    } else {
      try { enc.close(); } catch {}
      try { audioEnc?.close(); } catch {}
      toast('Export cancelled');
      $('export-modal')?.classList.add('hidden');
    }
  } catch (err) {
    toast(`Export error: ${err.message || err}`, 5000);
  } finally {
    bgHelper.cleanup();
    exporting = false;
    exportPaused = false;
    exportAutoPaused = false;
    exportResumeResolve = null;
    lastExportPct = 0;
    if (exportOrigDocTitle) document.title = exportOrigDocTitle;
    map.setPixelRatio(window.devicePixelRatio || 1);
    map.resize();
    resizeCanvas();
    if (startBtn) setExportBtnState('start');
    renderFrame(curSec, true, 0.033);
  }
});

const stageActiveTabs = { s1: 'route' };

function setStage1ActiveTab(tabKey = 'route') {
  stageActiveTabs.s1 = tabKey || 'route';
  const body = $('stage1-acc-body');
  if (!body) return;
  body.querySelectorAll('[data-stage-tabs="s1"] .stage-tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.stab === stageActiveTabs.s1);
  });
  body.querySelectorAll(':scope > .stage-tab-pane').forEach((p) => {
    p.classList.toggle('hidden', p.dataset.spane !== stageActiveTabs.s1);
  });
}

$('stage1-acc-body')?.querySelectorAll('[data-stage-tabs="s1"] .stage-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setStage1ActiveTab(btn.dataset.stab));
});

function getOnRoadDbAsset(slug, mode = '') {
  if (!slug) return null;
  return (window.STUDIO_ASSETS || []).find(
    (a) => a.is_active !== false && a.placement === 'on_road' && a.slug === slug && (!mode || a.mode === mode || a.mode === 'general')
  ) || null;
}

function getVariantOptionsForMode(mode = 'road') {
  const dbModels = (window.STUDIO_ASSETS || [])
    .filter((a) => a.is_active !== false && a.placement === 'on_road' && a.mode === mode)
    .map((a) => ({
      v: a.slug,
      l: `${a.asset_type === 'glb' && a.file_url ? '🧊 ' : ''}${a.name}${a.coach_count ? ` (${a.coach_count}C)` : ''}`
    }));
  let defaults;
  if (mode === 'train') {
    defaults = [
      { v: 'vande_bharat', l: '🚆 Vande Bharat' },
      { v: 'express', l: '🚆 IRCTC LHB Express' },
      { v: 'metro', l: '🚇 Urban Metro' }
    ];
  } else if (mode === 'flight') {
    defaults = [
      { v: 'airliner', l: '✈️ 3D Airliner' },
      { v: 'helicopter', l: '🚁 3D Helicopter' }
    ];
  } else if (mode === 'bike') {
    defaults = [{ v: 'bike', l: '🏍️ 3D Bike' }];
  } else if (mode === 'walk') {
    defaults = [{ v: 'walker', l: '🚶 Walker' }];
  } else {
    defaults = [
      { v: 'suv', l: '🚙 3D SUV' },
      { v: 'sedan', l: '🚗 3D Sedan' },
      { v: 'auto', l: '🛺 3D Auto' }
    ];
  }
  const seen = new Set(dbModels.map((x) => x.v));
  return [...dbModels, ...defaults.filter((d) => !seen.has(d.v))];
}

async function applyStageModelSelection(stageKey, slug, mode, spinnerEl = null, onAfter = null) {
  const asset = getOnRoadDbAsset(slug, mode);
  const hasRemoteGlb = Boolean(asset && asset.asset_type === 'glb' && asset.file_url && String(asset.file_url).trim().startsWith('http'));
  if (hasRemoteGlb) {
    if (spinnerEl) spinnerEl.classList.remove('hidden');
    await glbEngine.loadStageGlbUrl(
      stageKey,
      asset.file_url,
      asset.name || asset.slug,
      ({ name }) => {
        if (spinnerEl) spinnerEl.classList.add('hidden');
        if (stageKey === 's1') {
          if ($('lbl-s1-glb')) $('lbl-s1-glb').textContent = name.slice(0, 18);
          $('btn-s1-glb-clear')?.classList.remove('hidden');
        }
        renderFrame(curSec, true, 0.033);
        if (onAfter) onAfter(true);
      },
      () => {
        if (spinnerEl) spinnerEl.classList.add('hidden');
        if (glbEngine.isStageGlbRemote(stageKey)) glbEngine.clearStageGlb(stageKey);
        toast('⚠️ Remote .GLB load failed — using built-in 3D model');
        renderFrame(curSec, true, 0.033);
        if (onAfter) onAfter(false);
      }
    );
  } else {
    if (glbEngine.isStageGlbRemote(stageKey)) {
      glbEngine.clearStageGlb(stageKey);
      if (stageKey === 's1') {
        if ($('lbl-s1-glb')) $('lbl-s1-glb').textContent = 'Upload .glb';
        $('btn-s1-glb-clear')?.classList.add('hidden');
      }
    }
    renderFrame(curSec, true, 0.033);
    if (onAfter) onAfter(false);
  }
}

function autoHydrateStageDbGlbs() {
  if (state.trip.modelAssetSlug) {
    applyStageModelSelection('s1', state.trip.modelAssetSlug, state.routeMode || 'road', $('s1-glb-spinner'));
  }
  (state.legs || []).forEach((lg) => {
    if (lg && lg.id && lg.modelAssetSlug) {
      applyStageModelSelection(lg.id, lg.modelAssetSlug, lg.mode || 'road', null, () => {
        if (typeof renderLegsList === 'function') renderLegsList();
      });
    }
  });
}

function syncHookOutroToggleUI() {
  const hookOn = state.hook.enabled !== false;
  const outroOn = state.outro.enabled !== false;
  if ($('inp-hook-on')) $('inp-hook-on').checked = hookOn;
  if ($('inp-outro-on')) $('inp-outro-on').checked = outroOn;
  $('wrap-hook-settings')?.classList.toggle('hidden', !hookOn);
  $('wrap-outro-settings')?.classList.toggle('hidden', !outroOn);
}

function getDefaultVariant(mode = 'road') {
  return getVariantOptionsForMode(mode)[0].v;
}

function populateVariantSelect(selEl, mode, currentVal) {
  if (!selEl) return;
  const opts = getVariantOptionsForMode(mode);
  const valid = opts.some((o) => o.v === currentVal) ? currentVal : opts[0].v;
  selEl.innerHTML = opts.map((o) => `<option value="${o.v}" ${o.v === valid ? 'selected' : ''}>${o.l}</option>`).join('');
  selEl.value = valid;
  return valid;
}

function resolveStageSoundProfile(seg) {
  const sm = seg?.soundMode || (seg?.stageKey === 's1' ? state.trip.soundMode : 'auto') || 'auto';
  if (sm === 'mute') return 'off';
  if (sm === 'car' || sm === 'train' || sm === 'flight') return sm;
  return 'auto';
}

$('sel-s1-mode')?.addEventListener('change', (e) => {
  state.routeMode = e.target.value || 'road';
  state.trip.modelAssetSlug = '';
  state.trip.variant = populateVariantSelect($('sel-s1-variant'), state.routeMode, state.trip.variant) || getDefaultVariant(state.routeMode);
  if (state.routeMode === 'flight' && (Number(state.trip.stageZoom) || 14.2) > 9.0) {
    state.trip.stageZoom = 6.0;
    if ($('inp-s1-zoom')) $('inp-s1-zoom').value = 6.0;
    if ($('val-s1-zoom')) $('val-s1-zoom').textContent = '6.0';
  }
  $('train-coaches-wrap')?.classList.toggle('hidden', state.routeMode !== 'train');
  $('wrap-s1-flightcol')?.classList.toggle('hidden', state.routeMode !== 'flight');
  const showPatMode = state.routeMode === 'road' || state.routeMode === 'bike' || state.routeMode === 'train';
  $('wrap-s1-pattern')?.classList.toggle('hidden', !showPatMode);
  const isRoadOrBikeMode = state.routeMode === 'road' || state.routeMode === 'bike';
  $('wrap-s1-lights')?.classList.toggle('hidden', !isRoadOrBikeMode);
  $('wrap-s1-convoy')?.classList.toggle('hidden', !isRoadOrBikeMode);
  $('wrap-s1-convoygap')?.classList.toggle('hidden', !isRoadOrBikeMode);
  $('wrap-s1-leaddecor')?.classList.toggle('hidden', state.routeMode !== 'road');
  $('wrap-s1-roadshape')?.classList.toggle('hidden', !isRoadOrBikeMode);
  const canConnectMode = hasValidEnd() && (state.routeMode === 'road' || state.routeMode === 'bike' || state.routeMode === 'walk');
  $('wrap-s1-connect-path')?.classList.toggle('hidden', !canConnectMode);
  if (showPatMode && $('sel-s1-pattern')) {
    const pMode = state.routeMode === 'bike' ? 'road' : state.routeMode;
    state.trip.roadPatternSlug = populateRoadPatternSelect($('sel-s1-pattern'), pMode, getDefaultRoadPatternSlug(pMode));
  }
  applyStageModelSelection('s1', state.trip.variant, state.routeMode, $('s1-glb-spinner'));
  syncStage1Accordion();
  syncQuickToggles();
  markDirty();
  rebuildRoute();
});
$('sel-s1-cammode')?.addEventListener('change', (e) => {
  state.trip.cameraMode = e.target.value || 'smooth_follow';
  if (state.legSegments?.[0]) state.legSegments[0].cameraMode = state.trip.cameraMode;
  if (state.trip.cameraMode === 'steady_north') smoothBearing = 0;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-tilt')?.addEventListener('input', (e) => {
  const tVal = Math.max(0, Math.min(75, Math.round(parseFloat(e.target.value) || 0)));
  state.trip.stageTilt = tVal;
  if ($('val-s1-tilt')) $('val-s1-tilt').textContent = `${tVal}°`;
  if (state.legSegments?.[0]) state.legSegments[0].stageTilt = tVal;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-carpos')?.addEventListener('input', (e) => {
  const cpVal = Math.max(40, Math.min(75, Math.round(parseFloat(e.target.value) || 62)));
  state.trip.carOffsetPct = cpVal;
  if ($('val-s1-carpos')) $('val-s1-carpos').textContent = `${cpVal}%`;
  if (state.legSegments?.[0]) state.legSegments[0].carOffsetPct = cpVal;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
const handleStage1StartTimeChange = (e) => {
  const val = e.target.value || '06:30';
  state.clock.startTime = val;
  if (Array.isArray(state.legSegments) && state.legSegments.length) {
    const sched = computeStageClockSchedule();
    state.legSegments.forEach((sg, idx) => {
      if (sched[idx]) {
        sg.clockStartMins = sched[idx].startMins;
        sg.clockEndMins = sched[idx].endMins;
      }
    });
  }
  if (typeof refreshAllStageTimeInputs === 'function') refreshAllStageTimeInputs();
  markDirty();
  renderFrame(curSec, true, 0.033);
};
$('inp-start-time')?.addEventListener('input', handleStage1StartTimeChange);
$('inp-start-time')?.addEventListener('change', handleStage1StartTimeChange);
$('chk-s1-labels')?.addEventListener('change', (e) => {
  state.trip.showLabels = e.target.checked;
  $('wrap-s1-label-opts')?.classList.toggle('hidden', !state.trip.showLabels);
  if (state.legSegments?.[0]) state.legSegments[0].showLabels = state.trip.showLabels;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-s1-labelfilter')?.addEventListener('change', (e) => {
  state.trip.labelFilter = e.target.value || 'popular_cities';
  if (state.legSegments?.[0]) state.legSegments[0].labelFilter = state.trip.labelFilter;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-s1-labelstyle')?.addEventListener('change', (e) => {
  state.trip.labelStyle = e.target.value || 'upright';
  if (state.legSegments?.[0]) state.legSegments[0].labelStyle = state.trip.labelStyle;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-labelsize')?.addEventListener('input', (e) => {
  const ls = Math.max(0.7, Math.min(1.6, parseFloat(e.target.value) || 1.0));
  state.trip.labelSize = ls;
  if ($('val-s1-labelsize')) $('val-s1-labelsize').textContent = `${ls.toFixed(2).replace(/\.00$/, '.0')}x`;
  if (state.legSegments?.[0]) state.legSegments[0].labelSize = ls;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-s1-pattern')?.addEventListener('change', (e) => {
  const slug = e.target.value;
  state.trip.roadPatternSlug = slug;
  const pat = getRoadPatternBySlug(slug, state.routeMode || 'road');
  if (pat?.config?.lights) {
    state.trip.roadLightsOn = true;
    if ($('chk-s1-lights')) $('chk-s1-lights').checked = true;
    if ((Number(state.trip.convoyCount) || 1) <= 1) {
      state.trip.convoyCount = 4;
      if ($('inp-s1-convoy')) $('inp-s1-convoy').value = 4;
      if ($('val-s1-convoy')) $('val-s1-convoy').textContent = '4';
    }
  }
  if (state.legSegments?.[0]) {
    state.legSegments[0].roadPatternSlug = slug;
    state.legSegments[0].roadLightsOn = Boolean(state.trip.roadLightsOn);
    state.legSegments[0].convoyCount = Number(state.trip.convoyCount) || 1;
  }
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-s1-headlights')?.addEventListener('change', (e) => {
  state.trip.headlightMode = e.target.value || 'auto';
  if (state.legSegments?.[0]) state.legSegments[0].headlightMode = state.trip.headlightMode;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-s1-leaddecor')?.addEventListener('change', (e) => {
  state.trip.leadCarDecor = Boolean(e.target.checked);
  if (state.legSegments?.[0]) state.legSegments[0].leadCarDecor = state.trip.leadCarDecor;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-s1-lights')?.addEventListener('change', (e) => {
  state.trip.roadLightsOn = e.target.checked;
  $('wrap-s1-light-opts')?.classList.toggle('hidden', !state.trip.roadLightsOn);
  if (state.legSegments?.[0]) state.legSegments[0].roadLightsOn = state.trip.roadLightsOn;
  syncQuickToggles();
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-s1-lightstyle')?.addEventListener('change', (e) => {
  state.trip.roadLightStyle = e.target.value || 'wedding_colorful';
  if (state.legSegments?.[0]) state.legSegments[0].roadLightStyle = state.trip.roadLightStyle;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-s1-lightgap')?.addEventListener('change', (e) => {
  state.trip.roadLightGap = Number(e.target.value) || 64;
  if (state.legSegments?.[0]) state.legSegments[0].roadLightGap = state.trip.roadLightGap;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-lightscale')?.addEventListener('input', (e) => {
  const ls = Math.max(0.7, Math.min(1.6, parseFloat(e.target.value) || 1.15));
  state.trip.roadLightScale = ls;
  if ($('val-s1-lightscale')) $('val-s1-lightscale').textContent = `${ls.toFixed(2).replace(/\.00$/, '.0')}x`;
  if (state.legSegments?.[0]) state.legSegments[0].roadLightScale = ls;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-3d-sky')?.addEventListener('change', (e) => {
  state.map3d.skyOn = e.target.checked;
  lastEnvSig = '';
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-3d-buildings')?.addEventListener('change', (e) => {
  state.map3d.buildingsOn = e.target.checked;
  lastEnvSig = '';
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-convoy')?.addEventListener('input', (e) => {
  const cc = Math.max(1, Math.min(7, parseInt(e.target.value, 10) || 1));
  state.trip.convoyCount = cc;
  if ($('val-s1-convoy')) $('val-s1-convoy').textContent = String(cc);
  if (state.legSegments?.[0]) state.legSegments[0].convoyCount = cc;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-animspeed')?.addEventListener('input', (e) => {
  const as = Math.max(0.2, Math.min(6.0, parseFloat(e.target.value) || 1.0));
  state.trip.animSpeed = as;
  if ($('val-s1-animspeed')) $('val-s1-animspeed').textContent = `${as.toFixed(1)}x`;
  if (state.legSegments?.[0]) state.legSegments[0].animSpeed = as;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-convoygap')?.addEventListener('input', (e) => {
  const cg = Math.max(0.8, Math.min(2.5, parseFloat(e.target.value) || 1.4));
  state.trip.convoyGap = cg;
  if ($('val-s1-convoygap')) $('val-s1-convoygap').textContent = `${cg.toFixed(1)}x`;
  if (state.legSegments?.[0]) state.legSegments[0].convoyGap = cg;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-turncurve')?.addEventListener('input', (e) => {
  const tc = Math.max(0, Math.min(100, Math.round(parseFloat(e.target.value) || 0)));
  state.trip.turnCurvePct = tc;
  if ($('val-s1-turncurve')) $('val-s1-turncurve').textContent = `${tc}%`;
  if (state.legSegments?.[0]) state.legSegments[0].turnCurvePct = tc;
  markDirty();
  reshapeFromRawCoords();
});
$('inp-s1-roadsmooth')?.addEventListener('input', (e) => {
  const rs = Math.max(0, Math.min(100, Math.round(parseFloat(e.target.value) || 0)));
  state.trip.roadSmoothPct = rs;
  if ($('val-s1-roadsmooth')) $('val-s1-roadsmooth').textContent = `${rs}%`;
  if (state.legSegments?.[0]) state.legSegments[0].roadSmoothPct = rs;
  markDirty();
  reshapeFromRawCoords();
});
$('inp-s1-flightcol')?.addEventListener('input', (e) => {
  state.trip.flightColor = e.target.value || '#00f0ff';
  if (state.legSegments?.[0]) state.legSegments[0].flightColor = state.trip.flightColor;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-s1-variant')?.addEventListener('change', (e) => {
  const chosen = e.target.value || getDefaultVariant(state.routeMode);
  state.trip.variant = chosen;
  const dbAst = getOnRoadDbAsset(chosen, state.routeMode || 'road');
  state.trip.modelAssetSlug = (dbAst && dbAst.asset_type === 'glb' && dbAst.file_url) ? chosen : '';
  if (state.legSegments?.[0]) {
    state.legSegments[0].variant = chosen;
    state.legSegments[0].modelAssetSlug = state.trip.modelAssetSlug;
  }
  markDirty();
  applyStageModelSelection('s1', chosen, state.routeMode || 'road', $('s1-glb-spinner'));
});
$('sel-s1-sound')?.addEventListener('change', (e) => {
  state.trip.soundMode = e.target.value || 'auto';
  if (state.legSegments?.[0]) state.legSegments[0].soundMode = state.trip.soundMode;
  markDirty();
});
$('btn-s1-glb-rot')?.addEventListener('click', () => {
  state.vehicle.rotOffset = (Number(state.vehicle.rotOffset) || 0) + Math.PI / 2;
  if (state.legSegments?.[0]) state.legSegments[0].rotOffset = state.vehicle.rotOffset;
  if ($('inp-glb-rot')) $('inp-glb-rot').value = String(Math.round((state.vehicle.rotOffset * 180) / Math.PI) % 360);
  markDirty();
  renderFrame(curSec, true, 0.033);
  toast('↻ Stage 1 3D .GLB rotated 90°');
});
function jumpToOutroPreview() {
  stopPlayback();
  const outroStart = getHookDur() + (state.hook.enabled ? state.trip.glideSec : 0) + getTotalStagesDriveSec() + getSponsorOrbitTotalSec();
  curSec = Math.min(getTotalSec(), outroStart + 1.1);
  renderFrame(curSec, true, 0.033);
}
$('btn-preview-outro')?.addEventListener('click', jumpToOutroPreview);
$('chk-outro-km')?.addEventListener('change', (e) => { state.outro.showKm = e.target.checked; syncQuickToggles(); markDirty(); jumpToOutroPreview(); });
$('chk-outro-time')?.addEventListener('change', (e) => { state.outro.showTime = e.target.checked; syncQuickToggles(); markDirty(); jumpToOutroPreview(); });
$('chk-outro-cost')?.addEventListener('change', (e) => { state.outro.showCost = e.target.checked; syncQuickToggles(); markDirty(); jumpToOutroPreview(); });
$('inp-outro-custom')?.addEventListener('input', (e) => { state.outro.customSummary = e.target.value; markDirty(); jumpToOutroPreview(); });
$('inp-train-coaches')?.addEventListener('input', (e) => { state.trainCoaches = Number(e.target.value) || 5; $('val-train-coaches').textContent = String(state.trainCoaches); renderFrame(curSec, true, 0.033); });

$('btn-s1-connect-path')?.addEventListener('click', () => {
  if (!hasValidEnd()) { toast('⚠️ Pehle End Location set karein'); return; }
  const initC = (Array.isArray(state.trip.customCoords) && state.trip.customCoords.length >= 2)
    ? state.trip.customCoords
    : (state.legSegments?.[0]?.rawCoords || state.legSegments?.[0]?.coords || null);
  openPathEditor({
    start: state.start,
    end: state.end,
    mode: state.routeMode || 'road',
    initialCoords: initC,
    toast,
    onSave: async (coords, isCustom) => {
      state.trip.customCoords = isCustom && Array.isArray(coords) && coords.length >= 2 ? coords : null;
      syncInputs();
      markDirty();
      await rebuildRoute();
      autoSaveCurrentJourney();
      toast(isCustom ? '✓ Stage 1 Custom Path saved!' : '✓ Stage 1 Auto Route restored!');
    }
  });
});
$('btn-pick-start').addEventListener('click', () => enterPickMode('start'));
$('btn-pick-end').addEventListener('click', () => enterPickMode('end'));
$('btn-add-stop').addEventListener('click', () => enterPickMode('stop'));

$('inp-hook-on').addEventListener('change', (e) => {
  state.hook.enabled = e.target.checked;
  syncHookOutroToggleUI();
  if (!state.hook.enabled) curSec = 0;
  syncStage1Accordion();
  renderLegsList();
  renderKeyframes();
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-outro-on')?.addEventListener('change', (e) => {
  state.outro.enabled = e.target.checked;
  syncHookOutroToggleUI();
  if (curSec > getTotalSec()) curSec = getTotalSec();
  renderKeyframes();
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-hook-style').addEventListener('change', (e) => { state.hook.style = e.target.value; renderFrame(curSec, true, 0.033); });
$('inp-hook-title-on').addEventListener('change', (e) => { state.hook.titleOn = e.target.checked; syncQuickToggles(); markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-hook-title').addEventListener('input', (e) => { state.hook.title = e.target.value; renderFrame(curSec, true, 0.033); });
$('inp-hook-box-style').addEventListener('change', (e) => { state.hook.boxStyle = e.target.value; renderFrame(curSec, true, 0.033); });
$('inp-hook-grad').addEventListener('change', (e) => { state.hook.grad = e.target.value; renderFrame(curSec, true, 0.033); });
$('inp-hook-fontsize').addEventListener('input', (e) => { state.hook.fontSize = Number(e.target.value); $('val-hook-fontsize').textContent = `${state.hook.fontSize}px`; renderFrame(curSec, true, 0.033); });
$('inp-hook-ypos').addEventListener('input', (e) => { state.hook.yPct = Number(e.target.value); $('val-hook-ypos').textContent = `${state.hook.yPct}%`; renderFrame(curSec, true, 0.033); });
$('inp-hook-autofit').addEventListener('change', (e) => { state.hook.autoFit = e.target.checked; renderFrame(curSec, true, 0.033); });
$('inp-hook-zoom').addEventListener('input', (e) => {
  state.hook.autoFit = false; $('inp-hook-autofit').checked = false;
  state.hook.overviewZoom = Number(e.target.value); $('val-hook-zoom').textContent = state.hook.overviewZoom.toFixed(1);
  renderFrame(curSec, true, 0.033);
});
$('inp-hook-dur').addEventListener('input', (e) => { state.hook.durSec = Number(e.target.value); $('val-hook-dur').textContent = `${state.hook.durSec.toFixed(1)}s`; renderKeyframes(); renderFrame(curSec, true, 0.033); });
$('inp-trip-dur').addEventListener('input', (e) => {
  state.trip.durationSec = Number(e.target.value);
  $('val-trip-dur').textContent = `${state.trip.durationSec}s`;
  if (state.routeTable && state.routeTable.totalKm > 0) {
    const kmh = Math.max(15, Math.min(600, Math.round((state.routeTable.totalKm / state.trip.durationSec) * 3600 / 25)));
    state.trip.speedKmh = kmh;
    if ($('inp-veh-speed')) $('inp-veh-speed').value = kmh;
    if ($('val-veh-speed')) $('val-veh-speed').textContent = `${kmh} km/h`;
  }
  markDirty();
  refreshSpeedProfile(); renderKeyframes(); renderFrame(curSec, true, 0.033);
});
$('inp-time-label').addEventListener('input', (e) => {
  const mins = Math.max(1, Math.round(Number(e.target.value) || 1));
  state.trip.timeLabel = formatMinutesHuman(mins);
  if (state.legs?.length) refreshAllStageTimeInputs();
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-zoom')?.addEventListener('input', (e) => {
  const z = parseFloat(e.target.value) || 14.2;
  state.trip.stageZoom = z;
  state.camera.driveZoom = z;
  if ($('val-s1-zoom')) $('val-s1-zoom').textContent = z.toFixed(1);
  if (state.legSegments?.[0]) state.legSegments[0].stageZoom = z;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-roadw')?.addEventListener('input', (e) => {
  const rw = parseFloat(e.target.value) || 1.0;
  state.trip.roadWidth = rw;
  if ($('val-s1-roadw')) $('val-s1-roadw').textContent = `${rw.toFixed(2).replace(/\.00$/, '.0')}x`;
  if (state.legSegments?.[0]) state.legSegments[0].roadWidth = rw;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-s1-vehsize')?.addEventListener('input', (e) => {
  const vs = Math.max(0.4, Math.min(2.5, parseFloat(e.target.value) || 1.2));
  state.trip.vehSize = vs;
  if ($('val-s1-vehsize')) $('val-s1-vehsize').textContent = `${vs.toFixed(2).replace(/\.00$/, '.0')}x`;
  if (state.legSegments?.[0]) state.legSegments[0].vehSize = vs;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-cost').addEventListener('input', (e) => { state.trip.cost = Number(e.target.value) || 0; renderFrame(curSec, true, 0.033); });
$('inp-cta')?.addEventListener('input', (e) => { state.trip.cta = e.target.value; markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-stops-visible').addEventListener('change', (e) => { state.stopsVisible = e.target.checked; syncQuickToggles(); markDirty(); renderFrame(curSec, true, 0.033); });

$('inp-veh-size')?.addEventListener('input', (e) => { state.vehicle.size = Number(e.target.value); if ($('val-veh-size')) $('val-veh-size').textContent = `${state.vehicle.size.toFixed(1)}x`; renderFrame(curSec, true, 0.033); });
$('inp-veh-anim')?.addEventListener('input', (e) => { state.vehicle.animSpeed = Number(e.target.value); if ($('val-veh-anim')) $('val-veh-anim').textContent = `${state.vehicle.animSpeed.toFixed(1)}x`; renderFrame(curSec, true, 0.033); });
$('inp-cam-mode')?.addEventListener('change', (e) => { state.camera.mode = e.target.value; if (state.camera.mode === 'steady_north') smoothBearing = 0; markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-drive-zoom')?.addEventListener('input', (e) => { state.camera.driveZoom = Number(e.target.value); if ($('val-drive-zoom')) $('val-drive-zoom').textContent = state.camera.driveZoom.toFixed(1); renderFrame(curSec, true, 0.033); });
$('inp-drive-tilt')?.addEventListener('input', (e) => { state.camera.driveTilt = Number(e.target.value); if ($('val-drive-tilt')) $('val-drive-tilt').textContent = `${state.camera.driveTilt}°`; renderFrame(curSec, true, 0.033); });
$('inp-car-offset')?.addEventListener('input', (e) => { state.camera.carOffsetPct = Number(e.target.value); if ($('val-car-offset')) $('val-car-offset').textContent = `${state.camera.carOffsetPct}%`; renderFrame(curSec, true, 0.033); });
$('inp-physics-on')?.addEventListener('change', (e) => { state.camera.physicsOn = e.target.checked; refreshSpeedProfile(); });
$('inp-dyn-zoom')?.addEventListener('change', (e) => { state.camera.dynamicZoom = e.target.checked; });
$('inp-sound-on')?.addEventListener('change', (e) => { state.camera.soundOn = e.target.checked; if (typeof syncSoundToggleUI === 'function') syncSoundToggleUI(); try { soundEngine.setEnabled(state.camera.soundOn); if (!state.camera.soundOn) soundEngine.stopEngine(); } catch {} });

$('inp-map-style').addEventListener('change', (e) => {
  state.mapStyle = e.target.value;
  lastEnvSig = '';
  if (map) map.setStyle(buildMapStyleSpec(state.mapStyle));
});


document.querySelectorAll('[data-ltab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-ltab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.ltab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `lp-${btn.dataset.ltab}`));
  });
});

document.querySelectorAll('[data-rtab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-rtab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.rtab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `rp-${btn.dataset.rtab}`));
  });
});

checkAuthOnBoot();


// ==============================================================================
// V6: CUSTOM TIMELINE OVERLAYS, PHOTO ZOOM, SPEED<->DURATION, DAY/NIGHT, BORDER, HUD
// ==============================================================================
function renderOverlaysList() {
  const el = $('overlays-list');
  if (!el) return;
  el.innerHTML = '';
  if (!state.overlays.length) {
    el.innerHTML = '<div class="hint" style="opacity:0.75;padding:6px">Abhi koi custom overlay nahi hai. Upar se + Counter ya + Text add karein!</div>';
    return;
  }
  state.overlays.forEach((ov, idx) => {
    const div = document.createElement('div');
    div.className = 'stop-card';
    const isCounter = ov.type === 'counter';
    const isOpen = (openStopIdx === idx) || (openStopIdx === -1 && idx === state.stops.length - 1);
    div.innerHTML = `
      <div class="stop-head" data-act="acc" style="cursor:pointer;">
        <label class="row" style="font-size:11px;gap:5px"><input type="checkbox" ${ov.enabled !== false ? 'checked' : ''} data-k="enabled" /> ${isCounter ? '🔢 Animated Counter' : '📝 Custom Text'}</label>
        <button class="btn-xs btn-danger" data-act="del">✕</button>
      </div>
      ${isCounter ? `
        <div class="row" style="margin-top:4px;gap:4px">
          <input type="text" data-k="prefix" value="${ov.prefix || ''}" placeholder="Prefix (₹)" />
          <input type="text" data-k="suffix" value="${ov.suffix || ''}" placeholder="Suffix (km)" />
        </div>
        <div class="row" style="margin-top:4px;gap:4px">
          <input type="number" data-k="startVal" value="${ov.startVal ?? 0}" placeholder="Start Val" />
          <input type="number" data-k="endVal" value="${ov.endVal ?? 100}" placeholder="End Val" />
        </div>
      ` : `
        <input type="text" data-k="text" value="${ov.text || ''}" placeholder="Enter display text..." style="margin-top:4px" />
      `}
      <div class="row" style="margin-top:4px;gap:4px">
        <input type="number" step="0.5" data-k="startSec" value="${ov.startSec ?? 0}" placeholder="Start (s)" title="Start Time (s)" />
        <input type="number" step="0.5" data-k="endSec" value="${ov.endSec ?? 25}" placeholder="End (s)" title="End Time (s)" />
      </div>
      <div class="row-between" style="margin-top:6px">
        <label class="row" style="gap:4px"><input type="checkbox" ${ov.showBg !== false ? 'checked' : ''} data-k="showBg" /><span class="hint">BG Pill</span></label>
        <div class="row" style="gap:6px;align-items:center">
          <input type="color" data-k="color" value="${ov.color || '#facc15'}" style="width:24px;height:20px;border:none;padding:0;background:none;cursor:pointer;" />
          <input type="range" data-k="fontSize" min="12" max="42" value="${ov.fontSize || 20}" style="width:68px" title="Font Size" />
        </div>
      </div>
      <div class="hint" style="margin-top:4px;opacity:0.7">✋ Preview screen par drag karke position set karein</div>
    `;
    div.querySelector('[data-act="del"]').addEventListener('click', () => {
      state.overlays.splice(idx, 1);
      markDirty();
      if ($('chk-clock-on')) $('chk-clock-on').checked = state.clock.enabled !== false;
  if ($('inp-clock-start')) $('inp-clock-start').value = state.clock.startTime || '06:30';
  if ($('inp-start-time')) $('inp-start-time').value = state.clock.startTime || '06:30';
  if ($('inp-clock-size')) { $('inp-clock-size').value = state.clock.scale || 1.0; $('val-clock-size').textContent = `${(state.clock.scale || 1.0).toFixed(1)}x`; }
  if ($('chk-chip-cost')) $('chk-chip-cost').checked = state.costChip.enabled !== false;
  if ($('chk-chip-km')) $('chk-chip-km').checked = Boolean(state.kmChip.enabled);
  if ($('inp-neon-color')) $('inp-neon-color').value = state.hook.neonColor || '#00f0ff';
  if ($('inp-cost-size')) { $('inp-cost-size').value = state.costChip.fontSize || 16; $('val-cost-size').textContent = `${state.costChip.fontSize || 16}px`; }
  if ($('inp-cost-color')) $('inp-cost-color').value = state.costChip.color || '#facc15';
  if ($('chk-cost-bg')) $('chk-cost-bg').checked = state.costChip.showBg !== false;
  if ($('inp-km-size')) { $('inp-km-size').value = state.kmChip.fontSize || 16; $('val-km-size').textContent = `${state.kmChip.fontSize || 16}px`; }
  if ($('inp-km-color')) $('inp-km-color').value = state.kmChip.color || '#38bdf8';
  if ($('chk-km-bg')) $('chk-km-bg').checked = state.kmChip.showBg !== false;
  if ($('sel-outro-style')) $('sel-outro-style').value = state.outro.style || 'pop_zoom_neon';
  if ($('inp-outro-dur')) { $('inp-outro-dur').value = state.trip.endHoldSec || 3.5; $('val-outro-dur').textContent = `${(state.trip.endHoldSec || 3.5).toFixed(1)}s`; }
  if ($('sel-outro-fx')) $('sel-outro-fx').value = state.outro.fx || 'confetti';
  if ($('chk-outro-neon')) $('chk-outro-neon').checked = state.outro.showNeon !== false;
  renderLegsList();
  updateReadinessChecklist();
  updateReadinessChecklist();
  if ($('sel-clock-style')) $('sel-clock-style').value = state.clock.style || 'both';
  if ($('chk-sunlight-on')) $('chk-sunlight-on').checked = state.clock.sunlightOn !== false;
  renderShopsList();
  renderOverlaysList();
      renderFrame(curSec, true, 0.033);
    });
    div.querySelectorAll('[data-k]').forEach((inp) => {
      const k = inp.dataset.k;
      const evt = inp.type === 'checkbox' ? 'change' : 'input';
      inp.addEventListener(evt, (e) => {
        if (inp.type === 'checkbox') ov[k] = e.target.checked;
        else if (inp.type === 'number' || inp.type === 'range') ov[k] = parseFloat(e.target.value) || 0;
        else ov[k] = e.target.value;
        markDirty();
        renderFrame(curSec, true, 0.033);
      });
    });
    el.appendChild(div);
  });
}

$('btn-add-ov-counter')?.addEventListener('click', () => {
  const total = Math.round(getTotalSec());
  state.overlays.push({
    id: `ov_${Date.now()}`,
    type: 'counter',
    enabled: true,
    prefix: '₹',
    suffix: '',
    startVal: 0,
    endVal: state.trip.cost || 180,
    decimals: 0,
    startSec: Math.round(curSec * 10) / 10,
    endSec: Math.max(Math.round(curSec) + 5, total),
    xPct: 50,
    yPct: 24,
    color: '#facc15',
    fontSize: 22,
    showBg: true
  });
  markDirty();
  if ($('chk-clock-on')) $('chk-clock-on').checked = state.clock.enabled !== false;
  if ($('inp-clock-start')) $('inp-clock-start').value = state.clock.startTime || '06:30';
  if ($('inp-start-time')) $('inp-start-time').value = state.clock.startTime || '06:30';
  if ($('inp-clock-size')) { $('inp-clock-size').value = state.clock.scale || 1.0; $('val-clock-size').textContent = `${(state.clock.scale || 1.0).toFixed(1)}x`; }
  if ($('chk-chip-cost')) $('chk-chip-cost').checked = state.costChip.enabled !== false;
  if ($('chk-chip-km')) $('chk-chip-km').checked = Boolean(state.kmChip.enabled);
  if ($('inp-neon-color')) $('inp-neon-color').value = state.hook.neonColor || '#00f0ff';
  if ($('inp-cost-size')) { $('inp-cost-size').value = state.costChip.fontSize || 16; $('val-cost-size').textContent = `${state.costChip.fontSize || 16}px`; }
  if ($('inp-cost-color')) $('inp-cost-color').value = state.costChip.color || '#facc15';
  if ($('chk-cost-bg')) $('chk-cost-bg').checked = state.costChip.showBg !== false;
  if ($('inp-km-size')) { $('inp-km-size').value = state.kmChip.fontSize || 16; $('val-km-size').textContent = `${state.kmChip.fontSize || 16}px`; }
  if ($('inp-km-color')) $('inp-km-color').value = state.kmChip.color || '#38bdf8';
  if ($('chk-km-bg')) $('chk-km-bg').checked = state.kmChip.showBg !== false;
  if ($('sel-outro-style')) $('sel-outro-style').value = state.outro.style || 'pop_zoom_neon';
  if ($('inp-outro-dur')) { $('inp-outro-dur').value = state.trip.endHoldSec || 3.5; $('val-outro-dur').textContent = `${(state.trip.endHoldSec || 3.5).toFixed(1)}s`; }
  if ($('sel-outro-fx')) $('sel-outro-fx').value = state.outro.fx || 'confetti';
  if ($('chk-outro-neon')) $('chk-outro-neon').checked = state.outro.showNeon !== false;
  renderLegsList();
  updateReadinessChecklist();
  updateReadinessChecklist();
  if ($('sel-clock-style')) $('sel-clock-style').value = state.clock.style || 'both';
  if ($('chk-sunlight-on')) $('chk-sunlight-on').checked = state.clock.sunlightOn !== false;
  renderShopsList();
  renderOverlaysList();
  renderFrame(curSec, true, 0.033);
  toast('✓ Counter added! Drag on preview to position.');
});

$('btn-add-ov-text')?.addEventListener('click', () => {
  const total = Math.round(getTotalSec());
  state.overlays.push({
    id: `ov_${Date.now()}`,
    type: 'text',
    enabled: true,
    text: 'जौनपुर की लाइफ स्पेशल',
    startSec: Math.round(curSec * 10) / 10,
    endSec: Math.max(Math.round(curSec) + 5, total),
    xPct: 50,
    yPct: 30,
    color: '#38bdf8',
    fontSize: 20,
    showBg: true
  });
  markDirty();
  if ($('chk-clock-on')) $('chk-clock-on').checked = state.clock.enabled !== false;
  if ($('inp-clock-start')) $('inp-clock-start').value = state.clock.startTime || '06:30';
  if ($('inp-start-time')) $('inp-start-time').value = state.clock.startTime || '06:30';
  if ($('inp-clock-size')) { $('inp-clock-size').value = state.clock.scale || 1.0; $('val-clock-size').textContent = `${(state.clock.scale || 1.0).toFixed(1)}x`; }
  if ($('chk-chip-cost')) $('chk-chip-cost').checked = state.costChip.enabled !== false;
  if ($('chk-chip-km')) $('chk-chip-km').checked = Boolean(state.kmChip.enabled);
  if ($('inp-neon-color')) $('inp-neon-color').value = state.hook.neonColor || '#00f0ff';
  if ($('inp-cost-size')) { $('inp-cost-size').value = state.costChip.fontSize || 16; $('val-cost-size').textContent = `${state.costChip.fontSize || 16}px`; }
  if ($('inp-cost-color')) $('inp-cost-color').value = state.costChip.color || '#facc15';
  if ($('chk-cost-bg')) $('chk-cost-bg').checked = state.costChip.showBg !== false;
  if ($('inp-km-size')) { $('inp-km-size').value = state.kmChip.fontSize || 16; $('val-km-size').textContent = `${state.kmChip.fontSize || 16}px`; }
  if ($('inp-km-color')) $('inp-km-color').value = state.kmChip.color || '#38bdf8';
  if ($('chk-km-bg')) $('chk-km-bg').checked = state.kmChip.showBg !== false;
  if ($('sel-outro-style')) $('sel-outro-style').value = state.outro.style || 'pop_zoom_neon';
  if ($('inp-outro-dur')) { $('inp-outro-dur').value = state.trip.endHoldSec || 3.5; $('val-outro-dur').textContent = `${(state.trip.endHoldSec || 3.5).toFixed(1)}s`; }
  if ($('sel-outro-fx')) $('sel-outro-fx').value = state.outro.fx || 'confetti';
  if ($('chk-outro-neon')) $('chk-outro-neon').checked = state.outro.showNeon !== false;
  renderLegsList();
  updateReadinessChecklist();
  updateReadinessChecklist();
  if ($('sel-clock-style')) $('sel-clock-style').value = state.clock.style || 'both';
  if ($('chk-sunlight-on')) $('chk-sunlight-on').checked = state.clock.sunlightOn !== false;
  renderShopsList();
  renderOverlaysList();
  renderFrame(curSec, true, 0.033);
  toast('✓ Text overlay added! Drag on preview to position.');
});

$('inp-start-pzoom')?.addEventListener('input', (e) => {
  state.start.photoZoom = parseFloat(e.target.value) || 1.0;
  $('val-start-pzoom').textContent = `${state.start.photoZoom.toFixed(1)}x`;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-end-pzoom')?.addEventListener('input', (e) => {
  state.end.photoZoom = parseFloat(e.target.value) || 1.0;
  $('val-end-pzoom').textContent = `${state.end.photoZoom.toFixed(1)}x`;
  markDirty();
  renderFrame(curSec, true, 0.033);
});

$('inp-veh-speed')?.addEventListener('input', (e) => {
  const spd = parseFloat(e.target.value) || 120;
  state.trip.speedKmh = spd;
  if ($('val-veh-speed')) $('val-veh-speed').textContent = `${Math.round(spd)} km/h`;
  if (state.routeTable && state.routeTable.totalKm > 0) {
    const dur = Math.max(5, Math.min(300, Math.round((state.routeTable.totalKm / spd) * 3600 / 25)));
    state.trip.durationSec = dur;
    $('inp-trip-dur').value = dur;
    $('val-trip-dur').textContent = `${dur}s`;
    refreshSpeedProfile();
  }
  markDirty();
  renderFrame(curSec, true, 0.033);
});

$('chk-hook-custom-color')?.addEventListener('change', (e) => {
  state.hook.customColorOn = e.target.checked;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-hook-color')?.addEventListener('input', (e) => {
  state.hook.customColor = e.target.value;
  state.hook.customColorOn = true;
  if ($('chk-hook-custom-color')) $('chk-hook-custom-color').checked = true;
  markDirty();
  renderFrame(curSec, true, 0.033);
});

$('sel-bgm-mode')?.addEventListener('change', (e) => {
  state.camera.bgmMode = e.target.value;
  state.camera.soundOn = e.target.value !== 'off';
  if ($('inp-sound-on')) $('inp-sound-on').checked = state.camera.soundOn;
  markDirty();
});


$('chk-hud-on')?.addEventListener('change', (e) => { state.hud.enabled = e.target.checked; syncQuickToggles(); markDirty(); renderFrame(curSec, true, 0.033); });
$('chk-hud-title')?.addEventListener('change', (e) => { state.hud.showTitle = e.target.checked; markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-hud-title')?.addEventListener('input', (e) => { hudTitleManuallyEdited = Boolean(e.target.value.trim()); state.hud.title = e.target.value; markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-hud-title-color')?.addEventListener('input', (e) => { state.hud.titleColor = e.target.value; markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-hud-title-size')?.addEventListener('input', (e) => {
  state.hud.titleFontSize = parseInt(e.target.value, 10) || 16;
  $('val-hud-title-size').textContent = `${state.hud.titleFontSize}px`;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-hud-time')?.addEventListener('change', (e) => { state.hud.showTime = e.target.checked; markDirty(); renderFrame(curSec, true, 0.033); });
$('chk-hud-cost')?.addEventListener('change', (e) => { state.hud.showCost = e.target.checked; markDirty(); renderFrame(curSec, true, 0.033); });
$('chk-hud-bg')?.addEventListener('change', (e) => { state.hud.showBg = e.target.checked; markDirty(); renderFrame(curSec, true, 0.033); });

// Sprint 3: Quick Toggles Strip (100% 2-Way Synced with Studio Detail Controls)
$('qt-hud')?.addEventListener('change', (e) => {
  state.hud.enabled = e.target.checked;
  if ($('chk-hud-on')) $('chk-hud-on').checked = state.hud.enabled;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('qt-clock')?.addEventListener('change', (e) => {
  state.clock.enabled = e.target.checked;
  if ($('chk-clock-on')) $('chk-clock-on').checked = state.clock.enabled;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('qt-cost')?.addEventListener('change', (e) => {
  state.costChip.enabled = e.target.checked;
  if ($('chk-chip-cost')) $('chk-chip-cost').checked = state.costChip.enabled;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('qt-km')?.addEventListener('change', (e) => {
  state.kmChip.enabled = e.target.checked;
  if ($('chk-chip-km')) $('chk-chip-km').checked = state.kmChip.enabled;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('qt-hook-title')?.addEventListener('change', (e) => {
  state.hook.titleOn = e.target.checked;
  if ($('inp-hook-title-on')) $('inp-hook-title-on').checked = state.hook.titleOn;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('qt-outro-summary')?.addEventListener('change', (e) => {
  state.outro.showSummary = e.target.checked;
  if (state.outro.showSummary && state.outro.showKm === false && state.outro.showTime === false && state.outro.showCost === false && !state.outro.customSummary) {
    state.outro.showKm = true;
    state.outro.showTime = true;
    state.outro.showCost = true;
    if ($('chk-outro-km')) $('chk-outro-km').checked = true;
    if ($('chk-outro-time')) $('chk-outro-time').checked = true;
    if ($('chk-outro-cost')) $('chk-outro-cost').checked = true;
  }
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('qt-lights')?.addEventListener('change', (e) => {
  const on = e.target.checked;
  const activeLegIdx = (typeof openStageIdx === 'number' && openStageIdx >= 1 && state.legs?.[openStageIdx - 1]) ? (openStageIdx - 1) : -1;
  if (activeLegIdx >= 0) {
    const lg = state.legs[activeLegIdx];
    lg.roadLightsOn = on;
    if (state.legSegments?.[activeLegIdx + 1]) state.legSegments[activeLegIdx + 1].roadLightsOn = on;
    renderLegsList();
  } else {
    state.trip.roadLightsOn = on;
    if ($('chk-s1-lights')) $('chk-s1-lights').checked = on;
    $('wrap-s1-light-opts')?.classList.toggle('hidden', !on);
    if (state.legSegments?.[0]) state.legSegments[0].roadLightsOn = on;
  }
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('qt-stops')?.addEventListener('change', (e) => {
  state.stopsVisible = e.target.checked;
  if ($('inp-stops-visible')) $('inp-stops-visible').checked = state.stopsVisible;
  markDirty();
  renderFrame(curSec, true, 0.033);
});



// ==============================================================================
// V7: DEDICATED 🏪 PROMO (3D SPONSOR SHOP) + LIVE CLOCK & SUNLIGHT LISTENERS
// ==============================================================================
let openShopIdx = -1;
function renderShopsList() {
  const el = $('shops-list');
  if (!el) return;
  el.innerHTML = '';
  if (!state.shops || !state.shops.length) {
    el.innerHTML = '<div class="hint" style="opacity:0.75;padding:6px">Abhi koi Sponsor Shop pin nahi hai. Upar se 🏪 + Pin 3D Sponsor Shop dabayein!</div>';
    return;
  }
  state.shops.forEach((sh, idx) => {
    const div = document.createElement('div');
    div.className = 'stop-card';
    const isOpen = (openStopIdx === idx) || (openStopIdx === -1 && idx === state.stops.length - 1);
    div.innerHTML = `
      <div class="stop-head" data-act="acc" style="cursor:pointer;">
        <label class="row" style="font-size:11px;gap:5px"><input type="checkbox" ${sh.enabled !== false ? 'checked' : ''} data-k="enabled" /> 🏪 3D Shop (${(sh.km || 0).toFixed(1)} km)</label>
        <div style="display:flex;gap:4px">
          <button class="btn-xs" data-act="move" title="Move 3D Shop on Map">📍 Move</button>
          <button class="btn-xs btn-danger" data-act="del">✕</button>
        </div>
      </div>
      <div class="acc-body ${isOpen ? '' : 'collapsed'}">
      <input type="text" data-k="name" value="${sh.name || ''}" placeholder="Shop / Sponsor Name..." style="margin-top:4px" />
      <input type="text" data-k="offer" value="${sh.offer || ''}" placeholder="Offer / Tagline (e.g. 20% OFF)" style="margin-top:4px" />
      <div class="row" style="margin-top:4px;gap:4px">
        <select data-k="displayStyle" style="flex:1;font-size:11px;">
          <option value="shop" ${(!sh.displayStyle || sh.displayStyle === 'shop') ? 'selected' : ''}>🏪 3D Shop</option>
          <option value="pin" ${sh.displayStyle === 'pin' ? 'selected' : ''}>📍 3D Media Pin</option>
        </select>
        <input type="color" data-k="color" value="${sh.color || '#facc15'}" style="width:28px;height:24px;border:none;padding:0;background:none;cursor:pointer;" />
      </div>
      <label class="btn-upload-inline" style="margin-top:4px;font-size:11px;">🖼️ Attach Photo / Video (for Pin) <input type="file" accept="image/*,video/*" class="hidden" data-act="media" /></label>
      <div class="row-between" style="margin-top:6px">
        <label class="row" style="gap:4px"><input type="checkbox" ${sh.orbitZoom !== false ? 'checked' : ''} data-k="orbitZoom" /><span class="hint">🎥 360° Orbit</span></label>
        <label class="row" style="gap:4px"><input type="checkbox" ${sh.hideHud !== false ? 'checked' : ''} data-k="hideHud" /><span class="hint">Hide HUD</span></label>
      </div>
      <input type="text" data-act="coords" value="${Number(sh.lat).toFixed(5)}, ${Number(sh.lng).toFixed(5)}" placeholder="Lat, Lng..." style="margin-top:4px;font-size:11px;" />
      <label class="slider-lbl" style="margin-top:4px">Pin/Shop Size <strong>${(sh.scale || 1.0).toFixed(1)}x</strong><input type="range" data-k="scale" min="0.5" max="2.2" step="0.1" value="${sh.scale || 1.0}" /></label>
      <label class="slider-lbl" style="margin-top:4px">Orbit Pause <strong>${(sh.orbitSec || 3.2).toFixed(1)}s</strong><input type="range" data-k="orbitSec" min="1.5" max="6.0" step="0.5" value="${sh.orbitSec || 3.2}" /></label>
      </div>
    `;
    div.querySelector('[data-act="acc"]').addEventListener('click', (ev) => { if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'BUTTON') return; openShopIdx = isOpen ? -2 : idx; renderShopsList(); });
    div.querySelector('[data-act="move"]').addEventListener('click', () => {
      pickShopIndex = idx;
      enterPickMode('shop');
    });
    div.querySelector('[data-act="coords"]')?.addEventListener('change', (e) => {
      const parsed = parseGoogleCoords(e.target.value);
      if (parsed) {
        sh.lat = parsed.lat; sh.lng = parsed.lng;
        sh.km = state.routeTable ? findNearestKmOnRoute(state.routeTable, parsed.lat, parsed.lng) : 0;
        markDirty(); renderFrame(curSec, true, 0.033); toast('✓ Promo exact Lat, Lng updated!');
      }
    });
    div.querySelector('[data-act="media"]')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      if (f.type.startsWith('video/')) {
        const v = document.createElement('video');
        v.src = url; v.muted = true; v.loop = true; v.playsInline = true; v.play().catch(() => {});
        sh.mediaEl = v;
      } else {
        const im = new Image();
        im.onload = () => renderFrame(curSec, true, 0.033);
        im.src = url;
        sh.mediaEl = im;
      }
      sh.displayStyle = 'pin';
      markDirty();
      renderShopsList();
      renderFrame(curSec, true, 0.033);
      toast('✓ Business Photo/Video Pin ready!');
    });
    div.querySelector('[data-act="del"]').addEventListener('click', () => {
      state.shops.splice(idx, 1);
      markDirty();
      renderShopsList();
      renderFrame(curSec, true, 0.033);
    });
    div.querySelectorAll('[data-k]').forEach((inp) => {
      const k = inp.dataset.k;
      const evt = inp.type === 'checkbox' ? 'change' : 'input';
      inp.addEventListener(evt, (e) => {
        if (inp.type === 'checkbox') sh[k] = e.target.checked;
        else if (inp.type === 'range') {
          sh[k] = parseFloat(e.target.value) || 3.2;
          const lbl = inp.parentElement.querySelector('strong');
          if (lbl) lbl.textContent = k === 'scale' ? `${sh[k].toFixed(1)}x` : `${sh[k].toFixed(1)}s`;
        } else sh[k] = e.target.value;
        markDirty();
        renderFrame(curSec, true, 0.033);
      });
    });
    el.appendChild(div);
  });
}

$('btn-add-shop')?.addEventListener('click', () => {
  pickShopIndex = -1;
  enterPickMode('shop');
});
$('btn-add-leg')?.addEventListener('click', () => {
  pickLegIndex = -1;
  enterPickMode('leg');
});

$('chk-clock-on')?.addEventListener('change', (e) => { state.clock.enabled = e.target.checked; syncQuickToggles(); markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-clock-start')?.addEventListener('input', (e) => { state.clock.startTime = e.target.value || '06:30'; markDirty(); renderFrame(curSec, true, 0.033); });
$('inp-clock-size')?.addEventListener('input', (e) => {
  const sc = Math.max(0.5, Math.min(1.8, parseFloat(e.target.value) || 1.0));
  state.clock.scale = sc;
  if ($('val-clock-size')) $('val-clock-size').textContent = `${sc.toFixed(1)}x`;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-clock-style')?.addEventListener('change', (e) => { state.clock.style = e.target.value; markDirty(); renderFrame(curSec, true, 0.033); });
$('chk-sunlight-on')?.addEventListener('change', (e) => { state.clock.sunlightOn = e.target.checked; markDirty(); renderFrame(curSec, true, 0.033); });


// ==============================================================================
// V9: MULTI-LEG JOURNEY (CUMULATIVE ₹ COST), CLOCK SIZE, START TIME & DRAGGABLE CHIPS
// ==============================================================================
let openStageIdx = 0; // 0 = Stage 1, 1+ = extra stages
function fmtMinSec(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function getStageVideoTimeRanges() {
  const baseStart = getHookDur() + (state.hook.enabled ? state.trip.glideSec : 0);
  const ranges = [];
  let cursor = baseStart;
  const s1Dur = Math.max(1, Math.round(Number(state.trip.durationSec) || 22));
  ranges.push({ startSec: cursor, endSec: cursor + s1Dur, durSec: s1Dur });
  cursor += s1Dur;
  (state.legs || []).forEach((lg) => {
    if (shouldTriggerStageHalt(lg)) cursor += 2.0;
    const d = Math.max(3, Math.round(Number(lg.durSec) || 12));
    ranges.push({ startSec: cursor, endSec: cursor + d, durSec: d });
    cursor += d;
  });
  return ranges;
}

function seekToStage(stageIndex) {
  const ranges = getStageVideoTimeRanges();
  const rg = ranges[stageIndex];
  if (!rg) return;
  stopPlayback();
  curSec = Math.min(getTotalSec(), rg.startSec + 0.05);
  renderFrame(curSec, true, 0.033);
}

function syncStage1Accordion() {
  const head = $('stage1-acc-head'), body = $('stage1-acc-body');
  if (!head || !body) return;
  const isOpen = openStageIdx === 0;
  head.classList.toggle('open', isOpen);
  const grp1 = $('stage1-group');
  if (grp1) { grp1.className = `stage-group mode-${state.routeMode || 'road'}`; }
  body.classList.toggle('collapsed', !isOpen);
  const titleEl = $('stage1-acc-title'), metaEl = $('stage1-acc-meta');
  const rg0 = getStageVideoTimeRanges()[0] || { startSec: 0, endSec: state.trip.durationSec, durSec: state.trip.durationSec };
  const endLblAcc = (hasValidEnd() && state.end?.name) ? state.end.name : 'Set Destination';
  if (titleEl) titleEl.innerHTML = `${isOpen ? '▾' : '▸'} Stage 1: ${getHeaderModeIconHtml(state.routeMode || 'road')} ${state.start.name} → ${endLblAcc}`;
  if (metaEl) metaEl.textContent = `${fmtMinSec(rg0.startSec)}–${fmtMinSec(rg0.endSec)} • ${rg0.durSec}s`;
}

function refreshAllStageTimeInputs() {
  const sched = computeStageClockSchedule();
  document.querySelectorAll('#legs-list .stage-group').forEach((grp, i) => {
    const sc = sched[i + 1];
    if (!sc) return;
    const stInp = grp.querySelector('[data-act="stageStartTime"]');
    if (stInp && document.activeElement !== stInp) {
      stInp.value = formatMinutesToHHMM(sc.startMins);
    }
    const hmInp = grp.querySelector('[data-k="haltMins"]');
    if (hmInp && document.activeElement !== hmInp) {
      hmInp.value = state.legs[i]?.haltMins ?? 0;
    }
  });
}

function renderLegsList() {
  syncStage1Accordion();
  syncQuickToggles();
  const el = $('legs-list');
  if (!el) return;
  el.innerHTML = '';
  if (!state.legs || !state.legs.length) return;
  const sched = computeStageClockSchedule();
  state.legs.forEach((lg, idx) => {
    if (!lg.realTime) lg.realTime = '30m';
    const stageNum = idx + 2;
    const isOpen = openStageIdx === idx + 1;
    const activeTab = stageActiveTabs[lg.id] || 'route';
    const prevName = idx === 0 ? state.end.name : (state.legs[idx - 1]?.name || `Stage ${idx + 1}`);
    const sc = sched[idx + 1] || { startMins: parseStartClockMinutes(state.clock.startTime) + 60 };
    const startHHMM = formatMinutesToHHMM(sc.startMins);
    const modeNow = lg.mode || 'road';
    const curVariantVal = lg.modelAssetSlug || lg.variant || getDefaultVariant(modeNow);
    const wrap = document.createElement('div');
    wrap.className = `stage-group mode-${modeNow}`;
    wrap.innerHTML = `
      <div class="acc-head stage-col-${(idx + 1) % 4} ${isOpen ? 'open' : ''}" data-act="acc">
        <span>${isOpen ? '▾' : '▸'} Stage ${stageNum}: ${getHeaderModeIconHtml(modeNow)} ${lg.name || 'Next Stop'}</span>
        <span class="acc-meta">${(() => { const rg = getStageVideoTimeRanges()[idx + 1]; return rg ? `${fmtMinSec(rg.startSec)}–${fmtMinSec(rg.endSec)} • ${rg.durSec}s` : `${Math.round(lg.durSec || 12)}s`; })()}</span>
      </div>
      <div class="stop-card acc-body ${isOpen ? '' : 'collapsed'}">
        <div class="stage-tabs" data-stage-tabs="${lg.id}" style="grid-template-columns:repeat(5,minmax(0,1fr));">
          <button type="button" class="stage-tab-btn ${activeTab === 'route' ? 'active' : ''}" data-stab="route">Route</button>
          <button type="button" class="stage-tab-btn ${(activeTab === 'look' || activeTab === 'shot') ? 'active' : ''}" data-stab="look">Look</button>
          <button type="button" class="stage-tab-btn ${activeTab === 'road' ? 'active' : ''}" data-stab="road">Road</button>
          <button type="button" class="stage-tab-btn ${activeTab === 'trip' ? 'active' : ''}" data-stab="trip">Trip</button>
          <button type="button" class="stage-tab-btn ${activeTab === 'labels' ? 'active' : ''}" data-stab="labels">Labels</button>
        </div>

        <!-- TAB 1: ROUTE -->
        <div class="stage-tab-pane ${activeTab === 'route' ? '' : 'hidden'}" data-spane="route">
          <label style="display:block;font-size:10px;color:#94a3b8;margin-bottom:6px;">Mode
            <select data-k="mode" style="width:100%;margin-top:2px;">
              <option value="road" ${modeNow === 'road' ? 'selected' : ''}>🚗 Car / Road</option>
              <option value="bike" ${modeNow === 'bike' ? 'selected' : ''}>🏍️ Bike</option>
              <option value="walk" ${modeNow === 'walk' ? 'selected' : ''}>🚶 Walk</option>
              <option value="train" ${modeNow === 'train' ? 'selected' : ''}>🚆 Train</option>
              <option value="flight" ${modeNow === 'flight' ? 'selected' : ''}>✈️ Flight</option>
            </select>
          </label>
          <div class="stage-locked-start">
            <span>🟢 Start: <strong>${prevName}</strong></span>
            <span class="stage-locked-badge">Auto-locked</span>
          </div>
          <div class="row-between" style="margin-bottom:4px;">
            <span class="lbl" style="font-size:11px;">🔴 End Location</span>
            <button type="button" class="btn-xs" data-act="pin" title="Pin on Map">📌 Map</button>
          </div>
          <input type="text" data-k="name" value="${lg.name || ''}" placeholder="Stage ${stageNum} End Name..." style="margin-bottom:5px;" />
          <input type="text" data-act="legcoords" value="${Number(lg.lat).toFixed(5)}, ${Number(lg.lng).toFixed(5)}" placeholder="End Lat, Lng (e.g. 25.70, 82.50)" style="font-size:11px;" />
          <label class="btn-upload-inline" style="margin-top:6px;font-size:11px;">🖼️ End Pin Photo <input type="file" accept="image/*,video/*" class="hidden" data-act="legmedia" /></label>
          <label class="slider-lbl" style="margin-top:5px;">Pin Size <strong>${(lg.pinSize || 1.2).toFixed(1)}x</strong><input type="range" data-k="pinSize" min="0.6" max="2.2" step="0.1" value="${lg.pinSize || 1.2}" /></label>
          ${((modeNow === 'road' || modeNow === 'bike' || modeNow === 'walk') && Number.isFinite(Number(lg.lat)) && Number.isFinite(Number(lg.lng))) ? `<div style="margin-top:6px;"><button type="button" class="btn-connect-path" data-act="connect-path">✏️ Connect Path ${(Array.isArray(lg.customCoords) && lg.customCoords.length >= 2) ? '<span class="custom-path-badge">Custom</span>' : ''}</button></div>` : ''}
        </div>

        <!-- TAB 2: LOOK (MERGED VEHICLE + ROAD + LIGHTS + SHOT/TILT/CAMERA/SOUND) -->
        <div class="stage-tab-pane ${(activeTab === 'look' || activeTab === 'shot') ? '' : 'hidden'}" data-spane="look">
          <div class="row" style="gap:6px;align-items:flex-end;">
            <label style="flex:1;font-size:10px;color:#94a3b8;">3D Model
              <select data-k="variant" style="width:100%;margin-top:2px;">
                ${getVariantOptionsForMode(modeNow).map((o) => `<option value="${o.v}" ${curVariantVal === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}
              </select>
            </label>
            <span class="glb-spinner hidden" data-role="glb-spin" title="Loading 3D .GLB..."></span>
            <button type="button" class="btn-xs" data-act="leg-glb-rot" style="height:30px;" title="Rotate 3D .GLB 90°">↻ 90°</button>
          </div>
          <div class="row" style="margin-top:6px;gap:6px;align-items:center;">
            <label class="btn-upload-inline" style="flex:1;margin:0;font-size:11px;">🧊 <span>${glbEngine.hasStageGlb(lg.id) ? glbEngine.getStageGlbName(lg.id).slice(0, 18) : 'Upload .glb'}</span> <input type="file" accept=".glb,.gltf" class="hidden" data-act="leg-glb" /></label>
            <button type="button" class="btn-xs btn-danger ${glbEngine.hasStageGlb(lg.id) ? '' : 'hidden'}" data-act="leg-glb-clear" title="Remove Stage .GLB">✕</button>
          </div>
          <label class="slider-lbl" style="margin-top:6px;">🏃 Anim Speed <strong>${Math.max(0.2, Math.min(6.0, Number(lg.animSpeed) || Number(state.vehicle.animSpeed) || 1.0)).toFixed(1)}x</strong><input type="range" data-k="animSpeed" min="0.2" max="6.0" step="0.1" value="${Math.max(0.2, Math.min(6.0, Number(lg.animSpeed) || Number(state.vehicle.animSpeed) || 1.0))}" /></label>
          <label class="slider-lbl" style="margin-top:8px;">🚗 Object Size <strong>${(Number(lg.vehSize) || 1.2).toFixed(2).replace(/\.00$/, '.0')}x</strong><input type="range" data-k="vehSize" min="0.4" max="2.5" step="0.05" value="${Number(lg.vehSize) || 1.2}" /></label>

          ${(modeNow === 'road' || modeNow === 'bike') ? `
          <label class="slider-lbl" style="margin-top:4px;">🚗 Cars <strong>${Math.max(1, Math.min(7, Number(lg.convoyCount) || 1))}</strong><input type="range" data-k="convoyCount" min="1" max="7" step="1" value="${Math.max(1, Math.min(7, Number(lg.convoyCount) || 1))}" /></label>
          <label class="slider-lbl" style="margin-top:4px;">↔️ Car Gap <strong>${Math.max(0.8, Math.min(2.5, Number(lg.convoyGap) || 1.4)).toFixed(1)}x</strong><input type="range" data-k="convoyGap" min="0.8" max="2.5" step="0.1" value="${Math.max(0.8, Math.min(2.5, Number(lg.convoyGap) || 1.4))}" /></label>` : ''}
          ${modeNow === 'road' ? `
          <label class="row-between" style="margin-top:6px;padding:6px 9px;background:#091120;border:1px solid #1e2d4a;border-radius:8px;font-size:11.5px;cursor:pointer;">
            <span>💐 Decorate Lead Car (Baraat VIP)</span>
            <input type="checkbox" data-k="leadCarDecor" ${lg.leadCarDecor ? 'checked' : ''} />
          </label>` : ''}
          ${modeNow === 'train' ? `
          <label class="slider-lbl" style="margin-top:6px;">🚆 Coaches <strong>${Math.max(2, Math.min(12, Number(lg.trainCoaches) || state.trainCoaches || 5))}</strong><input type="range" data-k="trainCoaches" min="2" max="12" step="1" value="${Math.max(2, Math.min(12, Number(lg.trainCoaches) || state.trainCoaches || 5))}" /></label>` : ''}
          ${modeNow === 'flight' ? `
          <label class="row-between" style="margin-top:6px;padding:5px 8px;background:#091120;border:1px solid #1e2d4a;border-radius:8px;font-size:11px;">
            <span>✨ Flight Neon Color</span>
            <input type="color" data-k="flightColor" value="${lg.flightColor || '#00f0ff'}" style="width:36px;height:22px;padding:0;border:none;background:none;cursor:pointer;" />
          </label>` : ''}
          <div style="margin-top:8px;padding-top:8px;border-top:1px solid #1a2944;">
            <label class="slider-lbl">⏱️ Duration (s) <strong>${Math.round(lg.durSec || 12)}s</strong><input type="range" data-k="durSec" min="3" max="120" step="1" value="${Math.round(lg.durSec || 12)}" /></label>
            <div class="row" style="margin-top:6px;gap:8px;">
              <label class="slider-lbl" style="flex:1;margin:0;">🔍 Map Zoom <strong>${(Number(lg.stageZoom) || (modeNow === 'flight' ? 6.0 : 14.2)).toFixed(1)}</strong><input type="range" data-k="stageZoom" min="2.0" max="17.5" step="0.1" value="${Number(lg.stageZoom) || (modeNow === 'flight' ? 6.0 : 14.2)}" /></label>
              <label class="slider-lbl" style="flex:1;margin:0;">📐 Map Tilt <strong>${Math.round(Number.isFinite(Number(lg.stageTilt)) ? Number(lg.stageTilt) : 48)}°</strong><input type="range" data-k="stageTilt" min="0" max="75" step="1" value="${Math.round(Number.isFinite(Number(lg.stageTilt)) ? Number(lg.stageTilt) : 48)}" /></label>
            </div>
            <label class="slider-lbl" style="margin-top:6px;">📍 Car Screen Position <strong>${Math.round(Number.isFinite(Number(lg.carOffsetPct)) ? Number(lg.carOffsetPct) : (Number(state.camera.carOffsetPct) || 62))}%</strong><input type="range" data-k="carOffsetPct" min="40" max="75" step="1" value="${Math.round(Number.isFinite(Number(lg.carOffsetPct)) ? Number(lg.carOffsetPct) : (Number(state.camera.carOffsetPct) || 62))}" /></label>
            <div class="row" style="margin-top:8px;gap:6px;">
              <label style="flex:1;font-size:10px;color:#94a3b8;">🎥 Camera
                <select data-k="cameraMode" style="width:100%;margin-top:2px;">
                  <option value="smooth_follow" ${(!lg.cameraMode || lg.cameraMode === 'smooth_follow') ? 'selected' : ''}>Follow Drone</option>
                  <option value="steady_north" ${lg.cameraMode === 'steady_north' ? 'selected' : ''}>North-Up 3D</option>
                  <option value="orbit_360" ${lg.cameraMode === 'orbit_360' ? 'selected' : ''}>Orbit 360°</option>
                </select>
              </label>
              <label style="flex:1;font-size:10px;color:#94a3b8;">🔊 Sound
                <select data-k="soundMode" style="width:100%;margin-top:2px;">
                  <option value="auto" ${(!lg.soundMode || lg.soundMode === 'auto') ? 'selected' : ''}>Auto</option>
                  <option value="car" ${lg.soundMode === 'car' ? 'selected' : ''}>🚗 Car</option>
                  <option value="train" ${lg.soundMode === 'train' ? 'selected' : ''}>🚆 Train</option>
                  <option value="flight" ${lg.soundMode === 'flight' ? 'selected' : ''}>✈️ Flight</option>
                  <option value="mute" ${lg.soundMode === 'mute' ? 'selected' : ''}>🔇 Mute</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <!-- TAB 3: ROAD (DEDICATED ROAD DECORATION & OUTSIDE-ROAD GPU LIGHTS) -->
        <div class="stage-tab-pane ${activeTab === 'road' ? '' : 'hidden'}" data-spane="road">
          ${(modeNow === 'road' || modeNow === 'bike' || modeNow === 'train') ? `
          <label style="display:block;font-size:10px;color:#94a3b8;">Road Type / Pattern
            <select data-k="roadPatternSlug" style="width:100%;margin-top:2px;">
              ${getRoadPatternOptionsForMode(modeNow === 'bike' ? 'road' : modeNow).map((p) => `<option value="${p.slug}" ${(lg.roadPatternSlug || getDefaultRoadPatternSlug(modeNow === 'bike' ? 'road' : modeNow)) === p.slug ? 'selected' : ''}>${p.name}</option>`).join('')}
            </select>
          </label>
          <label class="slider-lbl" style="margin-top:8px;">🛣️ Road Width <strong>${(Number(lg.roadWidth) || 1.0).toFixed(2).replace(/\.00$/, '.0')}x</strong><input type="range" data-k="roadWidth" min="0.6" max="1.8" step="0.05" value="${Number(lg.roadWidth) || 1.0}" /></label>` : '<div class="hint" style="padding:6px 0;">Road decoration applies to Car, Bike, and Train stages.</div>'}
          ${(modeNow === 'road' || modeNow === 'bike') ? `
          <div style="margin-top:6px;">
            <label class="slider-lbl" style="margin-top:4px;">↪️ Turn Curve <strong>${Math.round(Math.max(0, Math.min(100, Number.isFinite(Number(lg.turnCurvePct)) ? Number(lg.turnCurvePct) : 25)))}%</strong><input type="range" data-k="turnCurvePct" min="0" max="100" step="5" value="${Math.round(Math.max(0, Math.min(100, Number.isFinite(Number(lg.turnCurvePct)) ? Number(lg.turnCurvePct) : 25)))}" /></label>
            <label class="slider-lbl" style="margin-top:4px;">〰️ Road Smooth <strong>${Math.round(Math.max(0, Math.min(100, Number.isFinite(Number(lg.roadSmoothPct)) ? Number(lg.roadSmoothPct) : 0)))}%</strong><input type="range" data-k="roadSmoothPct" min="0" max="100" step="5" value="${Math.round(Math.max(0, Math.min(100, Number.isFinite(Number(lg.roadSmoothPct)) ? Number(lg.roadSmoothPct) : 0)))}" /></label>
          </div>
          <div style="margin-top:8px;">
            <label style="display:block;font-size:10px;color:#94a3b8;margin-bottom:8px;">🔦 Vehicle Headlights
              <select data-k="headlightMode" style="width:100%;margin-top:2px;">
                <option value="auto" ${(!lg.headlightMode || lg.headlightMode === 'auto') ? 'selected' : ''}>Auto (Night Only)</option>
                <option value="on" ${lg.headlightMode === 'on' ? 'selected' : ''}>Always ON</option>
                <option value="off" ${lg.headlightMode === 'off' ? 'selected' : ''}>Always OFF</option>
              </select>
            </label>
            <label class="row-between" style="padding:6px 9px;background:#091120;border:1px solid #1e2d4a;border-radius:8px;font-size:11.5px;cursor:pointer;">
              <span>💡 Roadside Lights</span>
              <input type="checkbox" data-k="roadLightsOn" ${lg.roadLightsOn ? 'checked' : ''} />
            </label>
            <div class="${lg.roadLightsOn ? '' : 'hidden'}" data-role="light-opts" style="margin-top:8px;">
              <label style="display:block;font-size:10px;color:#94a3b8;">Light Style
                <select data-k="roadLightStyle" style="width:100%;margin-top:2px;">
                  <option value="wedding_colorful" ${(!lg.roadLightStyle || lg.roadLightStyle === 'wedding_colorful') ? 'selected' : ''}>🎉 Wedding Colorful</option>
                  <option value="golden_lamps" ${lg.roadLightStyle === 'golden_lamps' ? 'selected' : ''}>🏮 Golden Street Lamps</option>
                  <option value="royal_festive" ${lg.roadLightStyle === 'royal_festive' ? 'selected' : ''}>👑 Royal Festive</option>
                  <option value="neon_rails" ${lg.roadLightStyle === 'neon_rails' ? 'selected' : ''}>⚡ Neon Edge Rails</option>
                </select>
              </label>
              <label style="display:block;font-size:10px;color:#94a3b8;margin-top:6px;">Light Gap
                <select data-k="roadLightGap" style="width:100%;margin-top:2px;">
                  <option value="42" ${Number(lg.roadLightGap) === 42 ? 'selected' : ''}>Tight (42px)</option>
                  <option value="64" ${(!lg.roadLightGap || Number(lg.roadLightGap) === 64) ? 'selected' : ''}>Balanced (64px)</option>
                  <option value="92" ${Number(lg.roadLightGap) === 92 ? 'selected' : ''}>Wide (92px)</option>
                </select>
              </label>
              <label class="slider-lbl" style="margin-top:8px;">✨ Light Size <strong>${(Number(lg.roadLightScale) || 1.15).toFixed(2).replace(/\.00$/, '.0')}x</strong><input type="range" data-k="roadLightScale" min="0.7" max="1.6" step="0.05" value="${Number(lg.roadLightScale) || 1.15}" /></label>
            </div>
          </div>` : ''}
        </div>

        <!-- TAB 4: TRIP -->
        <div class="stage-tab-pane ${activeTab === 'trip' ? '' : 'hidden'}" data-spane="trip">
          <div class="row" style="gap:6px;">
            <label style="flex:1;font-size:10px;color:#94a3b8;">🕐 Start Time
              <input type="time" data-act="stageStartTime" value="${startHHMM}" style="width:100%;margin-top:2px;" title="Auto-synced with Wait mins" />
            </label>
            <label style="width:76px;font-size:10px;color:#94a3b8;">⏳ Wait (m)
              <input type="number" min="0" data-k="haltMins" value="${lg.haltMins ?? 0}" style="width:100%;margin-top:2px;" />
            </label>
          </div>
          <label style="display:block;font-size:10px;color:#94a3b8;margin-top:6px;">Transition
            <select data-k="haltEffect" style="width:100%;margin-top:2px;">
              <option value="clock_spin" ${(!lg.haltEffect || lg.haltEffect === 'clock_spin') ? 'selected' : ''}>🕰️ Clock Spin</option>
              <option value="zoom_swap" ${lg.haltEffect === 'zoom_swap' ? 'selected' : ''}>⚡ Zoom Swap</option>
              <option value="title_cut" ${lg.haltEffect === 'title_cut' ? 'selected' : ''}>🎬 Title Cut</option>
            </select>
          </label>
          <div class="row" style="margin-top:6px;gap:6px;">
            <label style="flex:1;font-size:10px;color:#94a3b8;">Real Time (m)
              <input type="number" min="1" step="1" data-k="realTime" value="${toSafeMins(lg.realTime, 30)}" placeholder="30" style="width:100%;margin-top:2px;" />
            </label>
            <label style="flex:1;font-size:10px;color:#94a3b8;">₹ Cost
              <input type="number" min="0" data-k="cost" value="${lg.cost ?? 100}" placeholder="₹" style="width:100%;margin-top:2px;" />
            </label>
          </div>
        </div>

        <!-- TAB 4: LABELS -->
        <div class="stage-tab-pane ${activeTab === 'labels' ? '' : 'hidden'}" data-spane="labels">
          <label class="row-between" style="padding:6px 9px;background:#091120;border:1px solid #1e2d4a;border-radius:8px;font-size:11.5px;cursor:pointer;">
            <span>🏷️ Show Labels</span>
            <input type="checkbox" data-k="showLabels" ${lg.showLabels ? 'checked' : ''} />
          </label>
          <div class="${lg.showLabels ? '' : 'hidden'}" data-role="label-opts" style="margin-top:8px;">
            <div class="row" style="gap:6px;">
              <label style="flex:1;font-size:10px;color:#94a3b8;">Filter
                <select data-k="labelFilter" style="width:100%;margin-top:2px;">
                  <option value="popular_cities" ${(!lg.labelFilter || lg.labelFilter === 'popular_cities') ? 'selected' : ''}>Popular Cities Only</option>
                  <option value="cities_towns" ${lg.labelFilter === 'cities_towns' ? 'selected' : ''}>Cities + Major Towns</option>
                  <option value="satellite_native" ${lg.labelFilter === 'satellite_native' ? 'selected' : ''}>Satellite Native</option>
                </select>
              </label>
              <label style="width:104px;font-size:10px;color:#94a3b8;">Style
                <select data-k="labelStyle" style="width:100%;margin-top:2px;">
                  <option value="upright" ${(!lg.labelStyle || lg.labelStyle === 'upright') ? 'selected' : ''}>Upright</option>
                  <option value="flat" ${lg.labelStyle === 'flat' ? 'selected' : ''}>Flat</option>
                </select>
              </label>
            </div>
            <label class="slider-lbl" style="margin-top:8px;">🔤 Font Size <strong>${(Number(lg.labelSize) || 1.0).toFixed(2).replace(/\.00$/, '.0')}x</strong><input type="range" data-k="labelSize" min="0.7" max="1.6" step="0.05" value="${Number(lg.labelSize) || 1.0}" /></label>
          </div>
        </div>

        <div class="stage-footer-row">
          <button type="button" class="btn-primary" data-act="apply">✓ Apply</button>
          <button type="button" class="btn-xs btn-danger" data-act="del" title="Delete Stage ${stageNum}">✕ Delete</button>
        </div>
      </div>
    `;

    // 5-Tab Switcher
    wrap.querySelectorAll('.stage-tab-btn').forEach((tb) => {
      tb.addEventListener('click', () => {
        const nextTab = tb.dataset.stab || 'route';
        stageActiveTabs[lg.id] = nextTab;
        wrap.querySelectorAll('.stage-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.stab === nextTab));
        wrap.querySelectorAll('.stage-tab-pane').forEach((p) => p.classList.toggle('hidden', p.dataset.spane !== nextTab));
      });
    });

    wrap.querySelector('[data-act="acc"]').addEventListener('click', () => {
      const opening = openStageIdx !== idx + 1;
      openStageIdx = opening ? (idx + 1) : -1;
      renderLegsList();
      if (opening) seekToStage(idx + 1);
    });
    wrap.querySelector('[data-act="pin"]').addEventListener('click', () => { pickLegIndex = idx; enterPickMode('leg'); });
    wrap.querySelector('[data-act="legcoords"]')?.addEventListener('change', (e) => {
      const parsed = parseGoogleCoords(e.target.value);
      if (parsed) {
        lg.lat = parsed.lat; lg.lng = parsed.lng;
        lg.customCoords = null;
        if (state.legs[idx + 1]) state.legs[idx + 1].customCoords = null;
        markDirty(); renderLegsList(); rebuildRoute(); toast(`✓ Stage ${stageNum} coords updated!`);
      }
    });
    wrap.querySelector('[data-act="connect-path"]')?.addEventListener('click', () => {
      const prevStartPt = idx === 0
        ? { name: state.end.name || 'Stage End', lat: state.end.lat, lng: state.end.lng }
        : { name: state.legs[idx - 1]?.name || `Stage ${idx + 1}`, lat: state.legs[idx - 1]?.lat, lng: state.legs[idx - 1]?.lng };
      const segNow = state.legSegments?.[idx + 1];
      const initC = (Array.isArray(lg.customCoords) && lg.customCoords.length >= 2)
        ? lg.customCoords
        : (segNow?.rawCoords || segNow?.coords || null);
      openPathEditor({
        start: prevStartPt,
        end: { name: lg.name || `Stage ${stageNum} End`, lat: lg.lat, lng: lg.lng },
        mode: lg.mode || 'road',
        initialCoords: initC,
        toast,
        onSave: async (coords, isCustom) => {
          lg.customCoords = isCustom && Array.isArray(coords) && coords.length >= 2 ? coords : null;
          renderLegsList();
          markDirty();
          await rebuildRoute();
          autoSaveCurrentJourney();
          toast(isCustom ? `✓ Stage ${stageNum} Custom Path saved!` : `✓ Stage ${stageNum} Auto Route restored!`);
        }
      });
    });
    wrap.querySelector('[data-act="del"]').addEventListener('click', () => {
      const ok = window.confirm(`Delete Stage ${stageNum} (${lg.name || 'Next Stop'})?`);
      if (!ok) return;
      glbEngine.clearStageGlb(lg.id);
      delete stageActiveTabs[lg.id];
      state.legs.splice(idx, 1);
      openStageIdx = 0;
      syncAutoHudTitle();
      markDirty(); renderLegsList(); rebuildRoute();
    });
    wrap.querySelector('[data-act="legmedia"]')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      const url = URL.createObjectURL(f);
      const im = new Image(); im.onload = () => renderFrame(curSec, true, 0.033); im.src = url;
      lg.mediaEl = im; markDirty(); toast('✓ Stage End Pin Photo attached!');
    });
    wrap.querySelector('[data-act="leg-glb"]')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      glbEngine.loadStageGlb(lg.id, f, ({ name }) => {
        lg.modelAssetSlug = '';
        renderLegsList();
        renderFrame(curSec, true, 0.033);
        toast(`✓ Stage ${stageNum} 3D .GLB loaded: ${name}`);
      });
    });
    wrap.querySelector('[data-act="leg-glb-rot"]')?.addEventListener('click', () => {
      lg.rotOffset = (Number.isFinite(lg.rotOffset) ? lg.rotOffset : (state.vehicle.rotOffset || 0)) + Math.PI / 2;
      if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].rotOffset = lg.rotOffset;
      markDirty();
      renderFrame(curSec, true, 0.033);
      toast(`↻ Stage ${stageNum} 3D .GLB rotated 90°`);
    });
    wrap.querySelector('[data-act="leg-glb-clear"]')?.addEventListener('click', () => {
      glbEngine.clearStageGlb(lg.id);
      lg.modelAssetSlug = '';
      if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].modelAssetSlug = '';
      renderLegsList();
      renderFrame(curSec, true, 0.033);
      toast(`✓ Stage ${stageNum} 3D .GLB removed`);
    });
    wrap.querySelector('[data-act="stageStartTime"]')?.addEventListener('input', (e) => {
      const val = e.target.value;
      if (!val || !val.includes(':')) return;
      const curSched = computeStageClockSchedule();
      const prevEnd = curSched[idx]?.endMins ?? parseStartClockMinutes(state.clock.startTime);
      const prevMod = ((Math.round(prevEnd) % 1440) + 1440) % 1440;
      const chosenMins = parseStartClockMinutes(val);
      let diff = chosenMins - prevMod;
      if (diff < 0) diff += 1440;
      lg.haltMins = diff;
      refreshAllStageTimeInputs();
      markDirty();
      renderFrame(curSec, true, 0.033);
    });
    wrap.querySelector('[data-act="apply"]')?.addEventListener('click', async () => {
      syncAutoHudTitle();
      markDirty();
      await rebuildRoute();
      autoSaveCurrentJourney();
      toast('✓ Stage Updated & Applied');
    });
    wrap.querySelectorAll('[data-k]').forEach((inp) => {
      const k = inp.dataset.k;
      const evt = (inp.tagName === 'SELECT' || inp.type === 'checkbox') ? 'change' : 'input';
      inp.addEventListener(evt, (e) => {
        if (k === 'showLabels') {
          lg.showLabels = Boolean(e.target.checked);
          wrap.querySelector('[data-role="label-opts"]')?.classList.toggle('hidden', !lg.showLabels);
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].showLabels = lg.showLabels;
        } else if (k === 'labelFilter' || k === 'labelStyle') {
          lg[k] = e.target.value;
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1][k] = lg[k];
        } else if (k === 'leadCarDecor') {
          lg.leadCarDecor = Boolean(e.target.checked);
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].leadCarDecor = lg.leadCarDecor;
        } else if (k === 'headlightMode') {
          lg.headlightMode = e.target.value || 'auto';
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].headlightMode = lg.headlightMode;
        } else if (k === 'roadLightsOn') {
          lg.roadLightsOn = Boolean(e.target.checked);
          wrap.querySelector('[data-role="light-opts"]')?.classList.toggle('hidden', !lg.roadLightsOn);
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].roadLightsOn = lg.roadLightsOn;
          syncQuickToggles();
        } else if (k === 'roadLightStyle') {
          lg.roadLightStyle = e.target.value || 'wedding_colorful';
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].roadLightStyle = lg.roadLightStyle;
        } else if (k === 'roadLightGap') {
          lg.roadLightGap = Number(e.target.value) || 64;
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].roadLightGap = lg.roadLightGap;
        } else if (k === 'roadLightScale') {
          lg.roadLightScale = Math.max(0.7, Math.min(1.6, parseFloat(e.target.value) || 1.15));
          const stLbl = inp.parentElement.querySelector('strong');
          if (stLbl) stLbl.textContent = `${lg.roadLightScale.toFixed(2).replace(/\.00$/, '.0')}x`;
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].roadLightScale = lg.roadLightScale;
        } else if (k === 'convoyCount') {
          lg.convoyCount = Math.max(1, Math.min(7, parseInt(e.target.value, 10) || 1));
          const stLbl = inp.parentElement.querySelector('strong');
          if (stLbl) stLbl.textContent = String(lg.convoyCount);
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].convoyCount = lg.convoyCount;
        } else if (k === 'animSpeed') {
          lg.animSpeed = Math.max(0.2, Math.min(6.0, parseFloat(e.target.value) || 1.0));
          const stLbl = inp.parentElement.querySelector('strong');
          if (stLbl) stLbl.textContent = `${lg.animSpeed.toFixed(1)}x`;
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].animSpeed = lg.animSpeed;
        } else if (k === 'convoyGap') {
          lg.convoyGap = Math.max(0.8, Math.min(2.5, parseFloat(e.target.value) || 1.4));
          const stLbl = inp.parentElement.querySelector('strong');
          if (stLbl) stLbl.textContent = `${lg.convoyGap.toFixed(1)}x`;
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].convoyGap = lg.convoyGap;
        } else if (k === 'turnCurvePct' || k === 'roadSmoothPct') {
          lg[k] = Math.max(0, Math.min(100, Math.round(parseFloat(e.target.value) || 0)));
          const stLbl = inp.parentElement.querySelector('strong');
          if (stLbl) stLbl.textContent = `${lg[k]}%`;
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1][k] = lg[k];
          markDirty();
          reshapeFromRawCoords();
          return;
        } else if (k === 'trainCoaches') {
          lg.trainCoaches = Math.max(2, Math.min(12, parseInt(e.target.value, 10) || 5));
          const stLbl = inp.parentElement.querySelector('strong');
          if (stLbl) stLbl.textContent = String(lg.trainCoaches);
          if (state.legSegments?.[idx + 1]) state.legSegments[idx + 1].trainCoaches = lg.trainCoaches;
        } else if (k === 'cost' || k === 'haltMins' || k === 'durSec' || k === 'pinSize' || k === 'stageZoom' || k === 'stageTilt' || k === 'carOffsetPct' || k === 'roadWidth' || k === 'vehSize' || k === 'labelSize') {
          lg[k] = Math.max(0, parseFloat(e.target.value) || 0);
          if (k === 'durSec') lg[k] = Math.round(lg[k]);
          if (inp.type === 'range') {
            const stLbl = inp.parentElement.querySelector('strong');
            if (stLbl) {
              if (k === 'pinSize') stLbl.textContent = `${lg[k].toFixed(1)}x`;
              else if (k === 'stageZoom') stLbl.textContent = lg[k].toFixed(1);
              else if (k === 'stageTilt') stLbl.textContent = `${Math.round(lg[k])}°`;
              else if (k === 'carOffsetPct') stLbl.textContent = `${Math.round(lg[k])}%`;
              else if (k === 'roadWidth' || k === 'vehSize' || k === 'labelSize') stLbl.textContent = `${lg[k].toFixed(2).replace(/\.00$/, '.0')}x`;
              else stLbl.textContent = `${Math.round(lg[k])}s`;
            }
          }
          if (k === 'haltMins') refreshAllStageTimeInputs();
          if (state.legSegments?.[idx + 1]) {
            if (k === 'stageZoom') state.legSegments[idx + 1].stageZoom = lg.stageZoom;
            if (k === 'stageTilt') state.legSegments[idx + 1].stageTilt = lg.stageTilt;
            if (k === 'carOffsetPct') state.legSegments[idx + 1].carOffsetPct = lg.carOffsetPct;
            if (k === 'roadWidth') state.legSegments[idx + 1].roadWidth = lg.roadWidth;
            if (k === 'vehSize') state.legSegments[idx + 1].vehSize = lg.vehSize;
            if (k === 'labelSize') state.legSegments[idx + 1].labelSize = lg.labelSize;
            if (k === 'durSec') state.legSegments[idx + 1].durSec = Math.max(3, lg.durSec);
          }
        } else if (k === 'realTime') {
          lg.realTime = `${Math.max(1, parseInt(e.target.value, 10) || 1)}m`;
          refreshAllStageTimeInputs();
        } else if (k === 'variant') {
          const chosen = e.target.value || getDefaultVariant(lg.mode || 'road');
          lg.variant = chosen;
          const dbAst = getOnRoadDbAsset(chosen, lg.mode || 'road');
          lg.modelAssetSlug = (dbAst && dbAst.asset_type === 'glb' && dbAst.file_url) ? chosen : '';
          if (state.legSegments?.[idx + 1]) {
            state.legSegments[idx + 1].variant = chosen;
            state.legSegments[idx + 1].modelAssetSlug = lg.modelAssetSlug;
          }
          const spinEl = wrap.querySelector('[data-role="glb-spin"]');
          markDirty();
          applyStageModelSelection(lg.id, chosen, lg.mode || 'road', spinEl, () => renderLegsList());
          return;
        } else {
          lg[k] = e.target.value;
          if (k === 'roadPatternSlug') {
            const pat = getRoadPatternBySlug(lg.roadPatternSlug, lg.mode || 'road');
            if (pat?.config?.lights) {
              lg.roadLightsOn = true;
              if ((Number(lg.convoyCount) || 1) <= 1) lg.convoyCount = 4;
            }
          }
          if (state.legSegments?.[idx + 1]) {
            if (k === 'soundMode') state.legSegments[idx + 1].soundMode = lg.soundMode;
            if (k === 'cameraMode') state.legSegments[idx + 1].cameraMode = lg.cameraMode;
            if (k === 'flightColor') state.legSegments[idx + 1].flightColor = lg.flightColor;
            if (k === 'roadPatternSlug') {
              state.legSegments[idx + 1].roadPatternSlug = lg.roadPatternSlug;
              state.legSegments[idx + 1].roadLightsOn = Boolean(lg.roadLightsOn);
              state.legSegments[idx + 1].convoyCount = Number(lg.convoyCount) || 1;
            }
          }
        }
        markDirty();
        if (k === 'mode') {
          lg.modelAssetSlug = '';
          lg.variant = getDefaultVariant(lg.mode || 'road');
          if (lg.mode === 'road' || lg.mode === 'train') lg.roadPatternSlug = getDefaultRoadPatternSlug(lg.mode);
          if (lg.mode === 'flight' && (!lg.stageZoom || lg.stageZoom > 9.0)) lg.stageZoom = 6.0;
          applyStageModelSelection(lg.id, lg.variant, lg.mode || 'road');
          renderLegsList();
          rebuildRoute();
        } else if (k === 'roadPatternSlug') {
          renderLegsList();
          renderFrame(curSec, true, 0.033);
        } else if (k === 'durSec') {
          syncStage1Accordion();
          renderFrame(curSec, true, 0.033);
        } else if (k === 'name') {
          syncAutoHudTitle();
          renderFrame(curSec, true, 0.033);
        } else {
          renderFrame(curSec, true, 0.033);
        }
      });
    });
    el.appendChild(wrap);
  });
}
function getSetupStatus() {
  const hasStart = Boolean(state.start && Number.isFinite(state.start.lat) && Number.isFinite(state.start.lng) && String(state.start.name || '').trim());
  const hasEnd = Boolean(state.end && Number.isFinite(state.end.lat) && Number.isFinite(state.end.lng) && String(state.end.name || '').trim());
  const hasRoute = Boolean(state.routeTable && state.routeTable.coords && state.routeTable.coords.length >= 2);
  const hasTime = Boolean(state.clock && state.clock.startTime && Number(state.trip.durationSec) >= 5);
  return { hasStart, hasEnd, hasRoute, hasTime };
}

function updateReadinessChecklist() {
  const st = getSetupStatus();
  const setChk = (id, ok) => {
    const el = $(id);
    if (!el) return;
    el.classList.toggle('done', ok);
    const cb = el.querySelector('input');
    if (cb) cb.checked = ok;
  };
  setChk('chk-step-start', st.hasStart);
  setChk('chk-step-end', st.hasEnd);
  setChk('chk-step-route', st.hasRoute);
  setChk('chk-step-time', st.hasTime);
}

function showSetupAlertDialog(missingItems) {
  const modal = $('setup-alert-modal');
  const list = $('setup-alert-list');
  if (!modal || !list) {
    toast(missingItems.join(' • '), 3500);
    return;
  }
  list.innerHTML = missingItems.map((m) => `<li>⚠️ ${m}</li>`).join('');
  modal.classList.remove('hidden');
}

function validateBeforePlayOrExport() {
  const st = getSetupStatus();
  updateReadinessChecklist();
  const missing = [];
  if (!st.hasStart) missing.push('Start Location set karein (Search ya 📌 Map se lock karein)');
  if (!st.hasEnd) missing.push('End Location set karein (Search ya 📌 Map se lock karein)');
  if (!st.hasRoute) missing.push('Route abhi build nahi hua — Start aur End select karein');
  if (!st.hasTime) missing.push('Start Time aur Duration (min 5s) set karein');
  if (missing.length) {
    showSetupAlertDialog(missing);
    return false;
  }
  return true;
}

$('btn-close-alert')?.addEventListener('click', () => {
  $('setup-alert-modal')?.classList.add('hidden');
});


// ==============================================================================
// V11: NEON COLOR PICKER + COST & KM RESIZE, COLOR & BG PILL LISTENERS
// ==============================================================================
$('inp-neon-color')?.addEventListener('input', (e) => {
  state.hook.neonColor = e.target.value || '#00f0ff';
  markDirty();
  renderFrame(curSec, true, 0.033);
});

$('chk-chip-cost')?.addEventListener('change', (e) => {
  state.costChip.enabled = e.target.checked;
  syncQuickToggles();
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-chip-km')?.addEventListener('change', (e) => {
  state.kmChip.enabled = e.target.checked;
  syncQuickToggles();
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-cost-size')?.addEventListener('input', (e) => {
  state.costChip.fontSize = parseInt(e.target.value, 10) || 16;
  $('val-cost-size').textContent = `${state.costChip.fontSize}px`;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-cost-color')?.addEventListener('input', (e) => {
  state.costChip.color = e.target.value;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-cost-bg')?.addEventListener('change', (e) => {
  state.costChip.showBg = e.target.checked;
  markDirty();
  renderFrame(curSec, true, 0.033);
});

$('inp-km-size')?.addEventListener('input', (e) => {
  state.kmChip.fontSize = parseInt(e.target.value, 10) || 16;
  $('val-km-size').textContent = `${state.kmChip.fontSize}px`;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-km-color')?.addEventListener('input', (e) => {
  state.kmChip.color = e.target.value;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-km-bg')?.addEventListener('change', (e) => {
  state.kmChip.showBg = e.target.checked;
  markDirty();
  renderFrame(curSec, true, 0.033);
});


// ==============================================================================
// V12: DEDICATED OUTRO TAB LISTENERS
// ==============================================================================
$('sel-outro-style')?.addEventListener('change', (e) => {
  state.outro.style = e.target.value;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('inp-outro-dur')?.addEventListener('input', (e) => {
  state.trip.endHoldSec = parseFloat(e.target.value) || 3.5;
  $('val-outro-dur').textContent = `${state.trip.endHoldSec.toFixed(1)}s`;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('sel-outro-fx')?.addEventListener('change', (e) => {
  state.outro.fx = e.target.value;
  markDirty();
  renderFrame(curSec, true, 0.033);
});
$('chk-outro-neon')?.addEventListener('change', (e) => {
  state.outro.showNeon = e.target.checked;
  markDirty();
  renderFrame(curSec, true, 0.033);
});


// ==============================================================================
// V13: MULTI-STAGE HALT TIME + STAGE SELECTOR FOR STOPS
// ==============================================================================
function getCumulativeHaltMins(km) {
  const segs = state.legSegments;
  if (!Array.isArray(segs) || segs.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < segs.length; i++) {
    if (km >= segs[i].kmStart - 0.05) {
      total += Number(segs[i].haltMins) || 0;
    }
  }
  return total;
}

let syncStopStageSelector = function(segs) {
  const sel = $('sel-stop-stage');
  if (!sel || !Array.isArray(segs)) return;
  const icons = { road: '🚗', walk: '🚶', train: '🚆', flight: '✈️' };
  sel.innerHTML = segs.map((sg, i) =>
    `<option value="${i}">Stage ${i + 1}: ${icons[sg.mode] || '🚗'} ${sg.startPt?.name || 'Start'} → ${sg.endPt?.name || 'End'}</option>`
  ).join('');
}


// ==============================================================================
// V14: ACCORDION STAGE 1 HEADER + FINAL DESTINATION + SELECTED STAGE GUIDE COORDS
// ==============================================================================
$('stage1-acc-head')?.addEventListener('click', () => {
  const opening = openStageIdx !== 0;
  openStageIdx = opening ? 0 : -1;
  renderLegsList();
  if (opening) seekToStage(0);
});

function getFinalDestination() {
  if (state.legs && state.legs.length > 0) {
    const last = state.legs[state.legs.length - 1];
    if (Number.isFinite(last.lat) && Number.isFinite(last.lng)) return last;
  }
  return state.end;
}

function getSelectedStageCoords(selectId) {
  const sIdx = parseInt($(selectId)?.value || '0', 10) || 0;
  if (state.legSegments && state.legSegments[sIdx] && state.legSegments[sIdx].coords?.length >= 2) {
    return state.legSegments[sIdx].coords;
  }
  return state.routeTable ? state.routeTable.coords : [];
}

// Keep both Stops & Promo Stage Selectors synced!
const _origSyncStopSel = syncStopStageSelector;
syncStopStageSelector = function(segs) {
  _origSyncStopSel(segs);
  const pSel = $('sel-promo-stage');
  if (pSel && Array.isArray(segs)) {
    const icons = { road: '🚗', walk: '🚶', train: '🚆', flight: '✈️' };
    pSel.innerHTML = segs.map((sg, i) =>
      `<option value="${i}">Stage ${i + 1}: ${icons[sg.mode] || '🚗'} ${sg.startPt?.name || 'Start'} → ${sg.endPt?.name || 'End'}</option>`
    ).join('');
  }
};


// ==============================================================================
// V15: HOMEPAGE JOURNEYS DASHBOARD + AUTO-SAVE + AI MAGIC + HINDI MIC + 3-TRACK TIMELINE
// ==============================================================================
let autoSaveTimer = null;

function roundCustomCoords(arr) {
  if (!Array.isArray(arr) || arr.length < 2) return null;
  return arr
    .filter((c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1])))
    .map((c) => [Number(Number(c[0]).toFixed(5)), Number(Number(c[1]).toFixed(5))]);
}

function serializeJourneyPayload() {
  return {
    routeMode: state.routeMode,
    trainCoaches: state.trainCoaches,
    start: { name: state.start.name, lat: state.start.lat, lng: state.start.lng, pinSize: state.start.pinSize, photoZoom: state.start.photoZoom },
    end: { name: state.end.name, lat: state.end.lat, lng: state.end.lng, pinSize: state.end.pinSize, photoZoom: state.end.photoZoom, bigText: state.end.bigText },
    legs: (state.legs || []).map((l) => ({ id: l.id, name: l.name, lat: l.lat, lng: l.lng, mode: l.mode, cost: l.cost, haltMins: l.haltMins, realTime: l.realTime, haltEffect: l.haltEffect, durSec: l.durSec, stageZoom: l.stageZoom, stageTilt: Number.isFinite(Number(l.stageTilt)) ? Number(l.stageTilt) : 48, carOffsetPct: Number.isFinite(Number(l.carOffsetPct)) ? Number(l.carOffsetPct) : (Number(state.camera.carOffsetPct) || 62), roadWidth: l.roadWidth, vehSize: l.vehSize, animSpeed: Math.max(0.2, Math.min(6.0, Number(l.animSpeed) || Number(state.vehicle.animSpeed) || 1.0)), variant: l.variant, modelAssetSlug: l.modelAssetSlug || '', trainCoaches: l.trainCoaches || null, flightColor: l.flightColor, roadPatternSlug: l.roadPatternSlug, roadLightsOn: l.roadLightsOn, roadLightStyle: l.roadLightStyle || 'wedding_colorful', roadLightGap: Number(l.roadLightGap) || 64, roadLightScale: Number(l.roadLightScale) || 1.15, headlightMode: l.headlightMode || 'auto', convoyCount: l.convoyCount, convoyGap: Number(l.convoyGap) || 1.4, leadCarDecor: Boolean(l.leadCarDecor), turnCurvePct: Number.isFinite(Number(l.turnCurvePct)) ? Number(l.turnCurvePct) : 25, roadSmoothPct: Number.isFinite(Number(l.roadSmoothPct)) ? Number(l.roadSmoothPct) : 0, customCoords: roundCustomCoords(l.customCoords), cameraMode: l.cameraMode, showLabels: l.showLabels, labelFilter: l.labelFilter || 'popular_cities', labelStyle: l.labelStyle || 'upright', labelSize: l.labelSize, soundMode: l.soundMode, rotOffset: l.rotOffset, pinSize: l.pinSize })),
    stops: (state.stops || []).map((st) => ({ id: st.id, name: st.name, lat: st.lat, lng: st.lng, km: st.km, enabled: st.enabled, color: st.color, fx: st.fx, fxIntensity: st.fxIntensity })),
    shops: (state.shops || []).map((sh) => ({ id: sh.id, name: sh.name, offer: sh.offer, lat: sh.lat, lng: sh.lng, km: sh.km, color: sh.color, displayStyle: sh.displayStyle, scale: sh.scale, orbitZoom: sh.orbitZoom, orbitSec: sh.orbitSec, hideHud: sh.hideHud, enabled: sh.enabled })),
    overlays: state.overlays || [],
    hook: state.hook,
    outro: state.outro,
    hud: state.hud,
    clock: state.clock,
    costChip: state.costChip,
    kmChip: state.kmChip,
    trip: { ...state.trip, customCoords: roundCustomCoords(state.trip.customCoords) },
    camera: state.camera,
    keyframes: state.keyframes || [],
    mapStyle: state.mapStyle,
    map3d: state.map3d
  };
}

function hydrateJourneyPayload(p, id, name) {
  state.journeyId = id || null;
  state.journeyName = name || 'Untitled Journey';
  if ($('inp-journey-title')) $('inp-journey-title').value = state.journeyName;
  if (!p || typeof p !== 'object') return;
  if (p.routeMode) state.routeMode = p.routeMode;
  if (p.trainCoaches) state.trainCoaches = p.trainCoaches;
  if (p.start) Object.assign(state.start, p.start);
  if (p.end) Object.assign(state.end, p.end);
  state.legs = Array.isArray(p.legs) ? p.legs.map((l) => ({ ...l, customCoords: roundCustomCoords(l.customCoords) })) : [];
  state.stops = Array.isArray(p.stops) ? p.stops : [];
  state.shops = Array.isArray(p.shops) ? p.shops : [];
  state.overlays = Array.isArray(p.overlays) ? p.overlays : [];
  if (p.hook) Object.assign(state.hook, p.hook);
  if (p.outro) Object.assign(state.outro, p.outro);
  if (p.hud) Object.assign(state.hud, p.hud);
  if (p.clock) Object.assign(state.clock, p.clock);
  if (p.costChip) Object.assign(state.costChip, p.costChip);
  if (p.kmChip) Object.assign(state.kmChip, p.kmChip);
  if (p.trip) {
    Object.assign(state.trip, p.trip);
    state.trip.customCoords = roundCustomCoords(p.trip.customCoords);
    if (!Number.isFinite(Number(state.trip.animSpeed))) state.trip.animSpeed = Number(state.vehicle.animSpeed) || 1.0;
  }
  if (p.camera) Object.assign(state.camera, p.camera);
  if (state.outro.enabled === undefined) state.outro.enabled = true;
  state.keyframes = Array.isArray(p.keyframes) ? p.keyframes : [];
  if (p.mapStyle) state.mapStyle = p.mapStyle;
  if (p.map3d) Object.assign(state.map3d, p.map3d);
  if (typeof syncHookOutroToggleUI === 'function') syncHookOutroToggleUI();
  if (typeof autoHydrateStageDbGlbs === 'function') autoHydrateStageDbGlbs();
}

function setAutosavePill(text, saving = false) {
  const el = $('lbl-autosave');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('saving', saving);
}

function scheduleAutoSave() {
  setAutosavePill('⏳ Saving...', true);
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => { autoSaveCurrentJourney(); }, 1600);
}

async function autoSaveCurrentJourney() {
  const payload = serializeJourneyPayload();
  const totalCost = (Number(state.trip.cost) || 0) + (state.legs || []).reduce((a, l) => a + (Number(l.cost) || 0), 0);
  const totalDistKm = Number((state.routeTable?.totalKm || 0).toFixed(1));
  const stageCount = 1 + (state.legs?.length || 0);
  const stagesSummary = [
    `${state.routeMode || 'road'}:${state.start.name}→${state.end.name}`,
    ...(state.legs || []).map((l) => `${l.mode || 'road'}:→${l.name || 'End'}`)
  ].join(' | ').slice(0, 240);
  const summary_meta = {
    stages: stageCount,
    totalCost,
    totalDistanceKm: totalDistKm,
    priority: state.journeyPriority || 'normal',
    stagesSummary,
    startName: state.start.name,
    endName: hasValidEnd() ? (getFinalDestination()?.name || '') : ''
  };
  const name = ($('inp-journey-title')?.value || state.journeyName || `${state.start.name} → ${summary_meta.endName}`).trim();
  state.journeyName = name;

  // Always save lightweight local backup too
  try { localStorage.setItem('jp_last_journey', JSON.stringify({ id: state.journeyId, name, summary_meta, payload })); } catch {}

  if (!state.supabaseReady) {
    isDirty = false;
    setAutosavePill('💾 Saved Local', false);
    return;
  }
  try {
    const r = await fetch('/api/routes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id: state.journeyId, channel: state.channel || 'jaunpur', name, summary_meta, payload, stage_count: stageCount, total_cost: totalCost, total_distance_km: totalDistKm, priority: summary_meta.priority, stages_summary: stagesSummary })
    });
    const d = await r.json();
    if (r.ok && d.ok && d.route?.id) {
      state.journeyId = d.route.id;
      if ($('studio-view') && !$('studio-view').classList.contains('hidden')) {
        updateBrowserUrl(state.channel, getShortJourneyId(d.route.id), true);
      }
      isDirty = false;
      invalidateJourneysCache();
      setAutosavePill('☁️ Auto-Saved', false);
      if ($('lbl-autosave')) $('lbl-autosave').title = 'Synced with Supabase';
    } else {
      const errMsg = d?.error || `HTTP ${r.status} Supabase save failed`;
      setAutosavePill('⚠️ Local Only', false);
      if ($('lbl-autosave')) $('lbl-autosave').title = errMsg;
      toast(`Supabase Error: ${errMsg}`, 5000);
    }
  } catch (err) {
    const errMsg = err?.message || 'Network / Supabase error';
    setAutosavePill('⚠️ Offline', false);
    if ($('lbl-autosave')) $('lbl-autosave').title = errMsg;
    toast(`Supabase Error: ${errMsg}`, 5000);
  }
}

const journeysCache = new Map(); // channel -> array of route records
const selectedJourneyIds = new Set();

function invalidateJourneysCache(ch = state.channel || 'jaunpur') {
  journeysCache.delete(ch);
}

function updateBulkDeleteBtn() {
  const btn = $('btn-home-bulk-del');
  if (!btn) return;
  const n = selectedJourneyIds.size;
  btn.textContent = `🗑 Delete Selected (${n})`;
  btn.classList.toggle('hidden', n === 0);
}

function renderHomeJourneysTable(rawList) {
  const wrap = $('home-journeys-grid');
  if (!wrap) return;
  const filterPrio = $('sel-home-priority')?.value || 'all';
  const sortMode = $('sel-home-sort')?.value || 'latest';
  const q = ($('inp-home-search')?.value || '').trim().toLowerCase();
  const prioRank = { high: 0, normal: 1, low: 2 };

  const list = (rawList || []).filter((rt) => {
    const pr = rt?.summary_meta?.priority || rt?.priority || 'normal';
    if (filterPrio !== 'all' && pr !== filterPrio) return false;
    if (q) {
      const hay = `${rt.name || ''} ${rt?.summary_meta?.startName || ''} ${rt?.summary_meta?.endName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => {
    if (sortMode === 'oldest') {
      return new Date(a.updated_at || 0) - new Date(b.updated_at || 0);
    }
    if (sortMode === 'priority') {
      const pa = prioRank[a?.summary_meta?.priority || a?.priority || 'normal'] ?? 1;
      const pb = prioRank[b?.summary_meta?.priority || b?.priority || 'normal'] ?? 1;
      if (pa !== pb) return pa - pb;
    }
    return new Date(b.updated_at || 0) - new Date(a.updated_at || 0);
  });

  if (!list.length) {
    wrap.innerHTML = '<div class="hint" style="padding:18px;text-align:center;">Koi matching journey nahi mili — upar <strong>➕ Create New Journey</strong> par click karein!</div>';
    updateBulkDeleteBtn();
    return;
  }

  const allChecked = list.length > 0 && list.every((rt) => selectedJourneyIds.has(rt.id));
  const prioMeta = {
    high: { cls: 'prio-high', label: '<span class="ms-ico">star</span> High', txt: 'High', next: 'normal' },
    normal: { cls: 'prio-normal', label: '<span class="ms-ico">radio_button_checked</span> Normal', txt: 'Normal', next: 'low' },
    low: { cls: 'prio-low', label: '<span class="ms-ico">radio_button_unchecked</span> Low', txt: 'Low', next: 'high' }
  };

  wrap.innerHTML = `
    <table class="journeys-table">
      <thead>
        <tr>
          <th style="width:32px;"><input type="checkbox" id="chk-home-select-all" ${allChecked ? 'checked' : ''} title="Select All" /></th>
          <th style="width:92px;">Priority</th>
          <th>Journey Name &amp; Route</th>
          <th style="width:125px;">Stages &amp; ₹ Cost</th>
          <th style="width:118px;">Updated</th>
          <th style="width:150px;">Actions</th>
        </tr>
      </thead>
      <tbody></tbody>
    </table>
  `;

  const tbody = wrap.querySelector('tbody');
  wrap.querySelector('#chk-home-select-all')?.addEventListener('change', (e) => {
    if (e.target.checked) list.forEach((rt) => selectedJourneyIds.add(rt.id));
    else list.forEach((rt) => selectedJourneyIds.delete(rt.id));
    renderHomeJourneysTable(rawList);
    updateBulkDeleteBtn();
  });

  list.forEach((rt) => {
    const meta = rt.summary_meta || {};
    const pr = prioMeta[meta.priority] ? meta.priority : 'normal';
    const pm = prioMeta[pr];
    const dt = rt.updated_at ? new Date(rt.updated_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="checkbox" data-act="sel" ${selectedJourneyIds.has(rt.id) ? 'checked' : ''} /></td>
      <td><button type="button" class="prio-pill ${pm.cls}" data-act="prio" title="Click to cycle Priority">${pm.label}</button></td>
      <td>
        <button type="button" class="jt-name-btn" data-act="open-name" title="Open Journey">${rt.name || 'Untitled Journey'}<span class="short-id-badge">#${getShortJourneyId(rt.id)}</span></button>
        <div class="jt-route">${meta.startName || 'Start'} → ${meta.endName || 'End'}</div>
      </td>
      <td>${meta.stages || 1} Stage(s) • ₹${Math.round(meta.totalCost || 0)}</td>
      <td style="font-size:11px;color:#94a3b8;">${dt}</td>
      <td>
        <div class="jt-actions">
          <button type="button" class="btn-primary" data-act="open" style="width:auto;padding:4px 9px;font-size:11px;display:inline-flex;align-items:center;gap:4px;" title="Open in Studio"><span class="ms-ico">open_in_new</span> Open</button>
          <button type="button" class="btn-xs" data-act="rename" title="Rename"><span class="ms-ico">edit</span></button>
          <button type="button" class="btn-xs btn-danger" data-act="del" title="Delete"><span class="ms-ico">delete</span></button>
        </div>
      </td>
    `;

    tr.querySelector('[data-act="sel"]').addEventListener('change', (e) => {
      if (e.target.checked) selectedJourneyIds.add(rt.id);
      else selectedJourneyIds.delete(rt.id);
      updateBulkDeleteBtn();
    });

    tr.querySelector('[data-act="prio"]').addEventListener('click', async () => {
      const nextPrio = pm.next;
      rt.summary_meta = { ...(rt.summary_meta || {}), priority: nextPrio };
      renderHomeJourneysTable(rawList);
      if (state.supabaseReady) {
        try {
          await fetch('/api/routes', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
            body: JSON.stringify({ id: rt.id, channel: state.channel || 'jaunpur', name: rt.name, summary_meta: rt.summary_meta, payload: rt.payload || {} })
          });
        } catch {}
      }
      toast(`Priority: ${prioMeta[nextPrio].txt}`);
    });

    const handleOpenJourney = async () => {
      state.journeyPriority = rt?.summary_meta?.priority || 'normal';
      hydrateJourneyPayload(rt.payload, rt.id, rt.name);
      openStudioView();
      syncInputs();
      renderStopsList();
      renderShopsList();
      renderLegsList();
      renderOverlaysList();
      renderKeyframes();
      await rebuildRoute();
      renderMultiTrackTimeline();
      updateBrowserUrl(state.channel, getShortJourneyId(rt.id));
      toast(`✓ Opened "${rt.name}"`);
    };
    tr.querySelector('[data-act="open-name"]')?.addEventListener('click', handleOpenJourney);
    tr.querySelector('[data-act="open"]').addEventListener('click', handleOpenJourney);
    if (false) tr.querySelector('[data-act="open"]').addEventListener('click', async () => {
      hydrateJourneyPayload(rt.payload, rt.id, rt.name);
      openStudioView();
      syncInputs();
      renderStopsList();
      renderShopsList();
      renderLegsList();
      renderOverlaysList();
      renderKeyframes();
      await rebuildRoute();
      renderMultiTrackTimeline();
      toast(`✓ Opened "${rt.name}"`);
    });

    tr.querySelector('[data-act="rename"]').addEventListener('click', async () => {
      const nn = window.prompt('New Journey Name:', rt.name || '');
      if (!nn || !nn.trim()) return;
      await fetch('/api/routes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ id: rt.id, channel: state.channel || 'jaunpur', name: nn.trim(), summary_meta: rt.summary_meta || {}, payload: rt.payload || {} })
      });
      invalidateJourneysCache();
      loadHomeJourneys(true);
      toast('✓ Journey renamed!');
    });

    tr.querySelector('[data-act="del"]').addEventListener('click', async () => {
      if (!window.confirm(`Delete "${rt.name}"?`)) return;
      await fetch(`/api/routes?id=${encodeURIComponent(rt.id)}`, { method: 'DELETE', credentials: 'include' });
      selectedJourneyIds.delete(rt.id);
      invalidateJourneysCache();
      loadHomeJourneys(true);
      toast('🗑 Deleted');
    });

    tbody.appendChild(tr);
  });

  updateBulkDeleteBtn();
}

async function loadHomeJourneys(forceRefresh = false) {
  const wrap = $('home-journeys-grid');
  if (!wrap) return;
  const ch = state.channel || 'jaunpur';
  if ($('lbl-home-cloud')) $('lbl-home-cloud').textContent = state.supabaseReady ? '☁️ Supabase Connected' : '💾 Local Mode';

  if (!forceRefresh && journeysCache.has(ch)) {
    renderHomeJourneysTable(journeysCache.get(ch));
    return;
  }

  wrap.innerHTML = '<div class="hint" style="padding:16px;">⏳ Loading your journeys...</div>';
  let list = [];
  if (state.supabaseReady) {
    try {
      const r = await fetch(`/api/routes?channel=${encodeURIComponent(ch)}`, { credentials: 'include' });
      const d = await r.json();
      if (d.ok && Array.isArray(d.routes)) list = d.routes;
    } catch {}
  }
  journeysCache.set(ch, list);
  selectedJourneyIds.clear();
  renderHomeJourneysTable(list);
}

$('sel-home-priority')?.addEventListener('change', () => {
  const ch = state.channel || 'jaunpur';
  renderHomeJourneysTable(journeysCache.get(ch) || []);
});
$('sel-home-sort')?.addEventListener('change', () => {
  const ch = state.channel || 'jaunpur';
  renderHomeJourneysTable(journeysCache.get(ch) || []);
});

// JSON Export & Import (Complete Journey Backup / Share)
$('btn-export-json')?.addEventListener('click', () => {
  const data = {
    version: 'mapstudio-v2',
    channel: state.channel || 'jaunpur',
    name: state.journeyName || `${state.start.name} → ${getFinalDestination().name}`,
    exportedAt: new Date().toISOString(),
    payload: serializeJourneyPayload()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const safeSlug = String(data.name || 'journey').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'journey';
  a.href = URL.createObjectURL(blob);
  a.download = `${safeSlug}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  toast(`✓ Exported "${safeSlug}.json"`);
});

$('inp-import-json')?.addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    const raw = await f.text();
    const parsed = JSON.parse(raw);
    const payload = parsed?.payload && typeof parsed.payload === 'object' ? parsed.payload : parsed;
    if (!payload || !payload.start || !payload.end) {
      toast('Invalid Journey JSON file', 4000);
      return;
    }
    const jName = parsed?.name || f.name.replace(/\.json$/i, '') || 'Imported Journey';
    hydrateJourneyPayload(payload, null, jName);
    curSec = 0;
    syncInputs();
    renderLegsList();
    renderStopsList();
    renderShopsList();
    renderOverlaysList();
    renderKeyframes();
    await rebuildRoute();
    renderMultiTrackTimeline();
    renderFrame(0, true, 0.033);
    markDirty();
    await autoSaveCurrentJourney();
    toast(`✓ Imported "${jName}"`);
  } catch (err) {
    toast(`JSON Import Error: ${err?.message || 'Invalid JSON'}`, 5000);
  } finally {
    e.target.value = '';
  }
});
$('inp-home-search')?.addEventListener('input', () => {
  const ch = state.channel || 'jaunpur';
  renderHomeJourneysTable(journeysCache.get(ch) || []);
});
$('btn-home-refresh')?.addEventListener('click', () => {
  invalidateJourneysCache();
  loadHomeJourneys(true);
  toast('↻ Journeys refreshed');
});
$('btn-home-bulk-del')?.addEventListener('click', async () => {
  const ids = Array.from(selectedJourneyIds);
  if (!ids.length) return;
  if (!window.confirm(`Delete ${ids.length} selected journey(s)?`)) return;
  const btn = $('btn-home-bulk-del');
  btn.disabled = true;
  try {
    await Promise.all(ids.map((id) => fetch(`/api/routes?id=${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' })));
    selectedJourneyIds.clear();
    invalidateJourneysCache();
    await loadHomeJourneys(true);
    toast(`🗑 Deleted ${ids.length} journey(s)`);
  } finally {
    btn.disabled = false;
  }
});

function showHomeView() {
  stopPlayback();
  $('studio-view')?.classList.add('hidden');
  $('mobile-mode-bar')?.classList.add('hidden');
  $('home-view')?.classList.remove('hidden');
  loadHomeJourneys();
}

function openStudioView() {
  $('home-view')?.classList.add('hidden');
  $('studio-view')?.classList.remove('hidden');
  $('mobile-mode-bar')?.classList.remove('hidden');
  setMobileStudioMode('edit');
  setTimeout(() => { resizeCanvas(); renderFrame(curSec, true, 0.033); }, 60);
}

const goToHomeJourneys = () => {
  if (isDirty) autoSaveCurrentJourney();
  showHomeView();
  updateBrowserUrl(state.channel, null);
};
const goToActiveStudio = () => {
  openStudioView();
  updateBrowserUrl(state.channel, getShortJourneyId(state.journeyId), true);
};
$('btn-go-home')?.addEventListener('click', goToHomeJourneys);
$('btn-studio-tab-journeys')?.addEventListener('click', goToHomeJourneys);
$('btn-home-tab-studio')?.addEventListener('click', goToActiveStudio);
$('btn-home-logout')?.addEventListener('click', performLogout);
// Stage 1 Custom 3D .GLB Upload / Clear
$('inp-s1-glb')?.addEventListener('change', (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  glbEngine.loadStageGlb('s1', f, ({ name }) => {
    if ($('lbl-s1-glb')) $('lbl-s1-glb').textContent = name.slice(0, 18);
    $('btn-s1-glb-clear')?.classList.remove('hidden');
    renderFrame(curSec, true, 0.033);
    toast(`✓ Stage 1 3D .GLB loaded: ${name}`);
  });
});
$('btn-s1-glb-clear')?.addEventListener('click', () => {
  glbEngine.clearStageGlb('s1');
  state.trip.modelAssetSlug = '';
  if (state.legSegments?.[0]) state.legSegments[0].modelAssetSlug = '';
  if ($('lbl-s1-glb')) $('lbl-s1-glb').textContent = 'Upload .glb';
  if ($('inp-s1-glb')) $('inp-s1-glb').value = '';
  $('btn-s1-glb-clear')?.classList.add('hidden');
  renderFrame(curSec, true, 0.033);
  toast('✓ Stage 1 3D .GLB removed');
});

// Unified Stage 1 Apply & Update Route button
$('btn-apply-stage1')?.addEventListener('click', async () => {
  syncAutoHudTitle();
  syncStage1Accordion();
  markDirty();
  await rebuildRoute();
  autoSaveCurrentJourney();
  toast('✓ Stage 1 Updated & Applied');
});

// Multi-Channel Switcher (4 Channels: Jaunpur / UP / Bharat / Route Math)
function getChannelPreset(chId = state.channel) {
  return CHANNEL_PRESETS[chId] || CHANNEL_PRESETS.jaunpur;
}

function syncChannelUI() {
  const preset = getChannelPreset();
  if ($('sel-home-channel')) $('sel-home-channel').value = preset.id;
  if ($('sel-studio-channel')) $('sel-studio-channel').value = preset.id;
  if ($('lbl-home-badge')) $('lbl-home-badge').textContent = preset.badge;
  ['dot-home-ch', 'dot-studio-ch'].forEach((dotId) => {
    const d = $(dotId);
    if (d) {
      d.style.background = preset.accent;
      d.style.boxShadow = `0 0 8px ${preset.accent}`;
    }
  });
  state.brand.accent = preset.accent;
  document.documentElement.style.setProperty('--accent', preset.accent);
}

async function switchChannel(chId) {
  const preset = getChannelPreset(chId);
  state.channel = preset.id;
  try { localStorage.setItem('ms_active_channel', preset.id); } catch {}
  syncChannelUI();
  if ($('home-view') && !$('home-view').classList.contains('hidden')) {
    await loadHomeJourneys();
  }
  if ($('saved-routes-list')) {
    await refreshSavedRoutes();
  }
  renderDrawerChannels();
  const inStudio = $('studio-view') && !$('studio-view').classList.contains('hidden');
  updateBrowserUrl(preset.id, inStudio ? getShortJourneyId(state.journeyId) : null, true);
  if (inStudio) renderFrame(curSec, true, 0.033);
  toast(`📺 Switched to ${preset.name}`);
}

$('sel-home-channel')?.addEventListener('change', (e) => switchChannel(e.target.value));
$('sel-studio-channel')?.addEventListener('change', (e) => switchChannel(e.target.value));
syncChannelUI();

$('btn-new-journey')?.addEventListener('click', async () => {
  const preset = getChannelPreset();
  const defTitle = `${preset.name} New Trip`;
  const title = window.prompt('New Journey Name:', defTitle) || defTitle;
  state.journeyId = null;
  state.journeyName = title.trim();
  state.start = { ...preset.defaultStart, mediaEl: null, pinSize: 1.0, photoZoom: 1.0 };
  state.end = { name: '', lat: null, lng: null, mediaEl: null, pinSize: 1.2, bigText: '', photoZoom: 1.0 };
  state.trip.customCoords = null;
  state.brand.accent = preset.accent;
  state.hook.title = preset.defaultHook;
  state.outro.cta = preset.defaultEndingCta;
  hudTitleManuallyEdited = false;
  syncAutoHudTitle();
  state.legs = [];
  state.stops = [];
  state.shops = [];
  state.overlays = [];
  if ($('inp-journey-title')) $('inp-journey-title').value = state.journeyName;
  openStudioView();
  if (map && preset.defaultCenter) {
    try { map.jumpTo({ center: preset.defaultCenter, zoom: preset.defaultZoom || 10 }); } catch {}
  }
  syncInputs();
  renderLegsList();
  renderStopsList();
  renderShopsList();
  renderOverlaysList();
  await rebuildRoute();
  renderMultiTrackTimeline();
  scheduleAutoSave();
  toast(`✨ New ${preset.name} Journey "${state.journeyName}" created!`);
});
$('inp-journey-title')?.addEventListener('input', (e) => {
  state.journeyName = e.target.value;
  markDirty();
});

// ✨ SPRINT 3: INTERACTIVE AI TRIP BUILDER CHATBOX HOOK (js/aiChat.js)
function getCurrentJourneySummary() {
  return {
    journeyName: state.journeyName || '',
    startTime: state.clock?.startTime || '06:30',
    stages: [
      {
        stage: 1,
        startName: state.start?.name || '',
        startLat: Number((state.start?.lat || 0).toFixed(5)),
        startLng: Number((state.start?.lng || 0).toFixed(5)),
        endName: state.end?.name || '',
        endLat: hasValidEnd() ? Number(Number(state.end.lat).toFixed(5)) : null,
        endLng: hasValidEnd() ? Number(Number(state.end.lng).toFixed(5)) : null,
        mode: state.routeMode || 'road',
        cost: Number(state.trip?.cost) || 0,
        durSec: Number(state.trip?.durationSec) || 22,
        roadLightsOn: Boolean(state.trip?.roadLightsOn),
        roadLightStyle: state.trip?.roadLightStyle || 'wedding_colorful',
        convoyCount: Number(state.trip?.convoyCount) || 1
      },
      ...(state.legs || []).map((l, idx) => ({
        stage: idx + 2,
        endName: l.name || '',
        endLat: Number((l.lat || 0).toFixed(5)),
        endLng: Number((l.lng || 0).toFixed(5)),
        mode: l.mode || 'road',
        cost: Number(l.cost) || 0,
        durSec: Number(l.durSec) || 12,
        roadLightsOn: Boolean(l.roadLightsOn),
        convoyCount: Number(l.convoyCount) || 1
      }))
    ]
  };
}

async function applyAiPlan(plan, operation = 'replace') {
  if (!plan || !Array.isArray(plan.stages) || !plan.stages.length) {
    throw new Error('AI plan has no valid stages');
  }
  const validModes = ['road', 'bike', 'walk', 'train', 'flight'];
  const validLights = ['wedding_colorful', 'golden_lamps', 'royal_festive', 'neon_rails'];
  const validCams = ['smooth_follow', 'steady_north', 'orbit_360'];
  const pickSmartZoom = (mode, zVal) => {
    const n = Number(zVal);
    if (Number.isFinite(n) && n >= 2 && n <= 17.5) return Number(Math.max(2.0, Math.min(17.5, n)).toFixed(1));
    if (mode === 'walk') return 16.0;
    if (mode === 'train') return 12.0;
    if (mode === 'flight') return 6.0;
    return 14.2;
  };
  const mapStageToLeg = (st, idx) => {
    const m = validModes.includes(st.mode) ? st.mode : 'road';
    const rMins = Math.max(1, Math.round(Number(st.realMins) || toSafeMins(st.realTime, 30)));
    return {
      id: `leg_ai_${Date.now()}_${idx}`,
      name: st.endName || `Stage ${idx + 2}`,
      lat: (st.endLat !== null && st.endLat !== undefined && st.endLat !== '' && Number.isFinite(Number(st.endLat))) ? Number(st.endLat) : state.end.lat,
      lng: (st.endLng !== null && st.endLng !== undefined && st.endLng !== '' && Number.isFinite(Number(st.endLng))) ? Number(st.endLng) : state.end.lng,
      mode: m,
      variant: getDefaultVariant(m),
      cost: Math.max(0, Number(st.cost) || 0),
      haltMins: Math.max(0, Math.round(Number(st.haltMins) || 0)),
      realTime: `${rMins}m`,
      haltEffect: ['clock_spin', 'zoom_swap', 'title_cut'].includes(st.haltEffect) ? st.haltEffect : 'clock_spin',
      durSec: Math.max(4, Math.min(120, Math.round(Number(st.durSec) || 14))),
      stageZoom: pickSmartZoom(m, st.mapZoom),
      stageTilt: Number.isFinite(Number(st.stageTilt)) ? Math.max(0, Math.min(75, Math.round(Number(st.stageTilt)))) : 48,
      carOffsetPct: Number.isFinite(Number(st.carOffsetPct)) ? Math.max(40, Math.min(75, Math.round(Number(st.carOffsetPct)))) : 62,
      cameraMode: validCams.includes(st.cameraMode) ? st.cameraMode : 'smooth_follow',
      roadPatternSlug: st.roadPatternSlug || getDefaultRoadPatternSlug(m === 'bike' ? 'road' : m),
      roadLightsOn: Boolean(st.roadLightsOn),
      roadLightStyle: validLights.includes(st.roadLightStyle) ? st.roadLightStyle : 'wedding_colorful',
      roadLightGap: [42, 64, 92].includes(Number(st.roadLightGap)) ? Number(st.roadLightGap) : 64,
      roadLightScale: 1.15,
      headlightMode: 'auto',
      convoyCount: Math.max(1, Math.min(7, parseInt(st.convoyCount, 10) || 1)),
      convoyGap: 1.4,
      leadCarDecor: false,
      turnCurvePct: 25,
      roadSmoothPct: 0,
      roadWidth: 1.0,
      vehSize: 1.2,
      animSpeed: 1.0,
      soundMode: 'auto',
      pinSize: 1.2
    };
  };

  if (plan.journeyName) {
    state.journeyName = String(plan.journeyName).trim();
    if ($('inp-journey-title')) $('inp-journey-title').value = state.journeyName;
  }
  if (plan.hookTitle) state.hook.title = String(plan.hookTitle);
  if (plan.endingCta) state.trip.cta = String(plan.endingCta);
  if (plan.startTime && /^\d{1,2}:\d{2}$/.test(String(plan.startTime).trim())) {
    state.clock.startTime = String(plan.startTime).trim().padStart(5, '0');
  }

  if (operation === 'append_stages') {
    const appended = plan.stages.map((st, idx) => mapStageToLeg(st, (state.legs?.length || 0) + idx));
    state.legs = [...(state.legs || []), ...appended];
  } else {
    const s0 = plan.stages[0];
    const s0Mode = validModes.includes(s0.mode) ? s0.mode : 'road';
    const s0RealMins = Math.max(1, Math.round(Number(s0.realMins) || toSafeMins(s0.realTime, 45)));
    const s0Zoom = pickSmartZoom(s0Mode, s0.mapZoom);

    state.routeMode = s0Mode;
    const parseCoordSafe = (val, fallback) => (val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val)) ? Number(val) : fallback);
    state.start = {
      ...state.start,
      name: s0.startName || state.start.name,
      lat: parseCoordSafe(s0.startLat, state.start.lat),
      lng: parseCoordSafe(s0.startLng, state.start.lng)
    };
    state.end = {
      ...state.end,
      name: s0.endName || state.end.name || 'Destination',
      lat: parseCoordSafe(s0.endLat, state.end.lat),
      lng: parseCoordSafe(s0.endLng, state.end.lng)
    };
    state.trip.variant = getDefaultVariant(s0Mode);
    state.trip.modelAssetSlug = '';
    state.trip.customCoords = null;
    state.trip.cost = Math.max(0, Number(s0.cost) || 0);
    state.trip.timeLabel = formatMinutesHuman(s0RealMins);
    state.trip.durationSec = Math.max(5, Math.min(300, Math.round(Number(s0.durSec) || 18)));
    state.trip.stageZoom = s0Zoom;
    state.camera.driveZoom = s0Zoom;
    if (Number.isFinite(Number(s0.stageTilt))) state.trip.stageTilt = Math.max(0, Math.min(75, Math.round(Number(s0.stageTilt))));
    if (Number.isFinite(Number(s0.carOffsetPct))) state.trip.carOffsetPct = Math.max(40, Math.min(75, Math.round(Number(s0.carOffsetPct))));
    if (validCams.includes(s0.cameraMode)) state.trip.cameraMode = s0.cameraMode;
    if (s0.roadPatternSlug) state.trip.roadPatternSlug = s0.roadPatternSlug;
    state.trip.roadLightsOn = Boolean(s0.roadLightsOn);
    if (validLights.includes(s0.roadLightStyle)) state.trip.roadLightStyle = s0.roadLightStyle;
    if ([42, 64, 92].includes(Number(s0.roadLightGap))) state.trip.roadLightGap = Number(s0.roadLightGap);
    state.trip.convoyCount = Math.max(1, Math.min(7, parseInt(s0.convoyCount, 10) || 1));

    state.legs = plan.stages.slice(1).map((st, idx) => mapStageToLeg(st, idx));
  }

  hudTitleManuallyEdited = false;
  syncAutoHudTitle();
  await rebuildRoute();

  // Merge stops & shops cleanly
  const rawStops = [];
  const seenStopNames = new Set();
  plan.stages.forEach((st) => {
    if (Array.isArray(st?.stops)) {
      st.stops.forEach((sp) => {
        const key = String(sp?.name || '').trim().toLowerCase();
        if (key && !seenStopNames.has(key)) { seenStopNames.add(key); rawStops.push(sp); }
      });
    }
  });
  if (Array.isArray(plan.stops)) {
    plan.stops.forEach((sp) => {
      const key = String(sp?.name || '').trim().toLowerCase();
      if (key && !seenStopNames.has(key)) { seenStopNames.add(key); rawStops.push(sp); }
    });
  }
  const builtStops = rawStops
    .filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)))
    .map((s, i) => {
      const km = state.routeTable ? findNearestKmOnRoute(state.routeTable, Number(s.lat), Number(s.lng)) : 0;
      const snapped = state.routeTable ? sampleAtKm(state.routeTable, km) : null;
      return {
        id: `st_ai_${Date.now()}_${i}`,
        name: s.name || `Stop ${i + 1}`,
        lat: snapped ? snapped.lat : Number(s.lat),
        lng: snapped ? snapped.lng : Number(s.lng),
        km,
        enabled: true,
        color: i % 2 === 0 ? 'green' : 'yellow',
        fx: ['confetti', 'balloons', 'sparkles', 'none'].includes(s.fx) ? s.fx : 'confetti',
        fxIntensity: 'med'
      };
    });
  state.stops = operation === 'append_stages' ? [...(state.stops || []), ...builtStops] : builtStops;

  if (Array.isArray(plan.shops) && plan.shops.length) {
    const builtShops = plan.shops
      .filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)))
      .map((s, i) => ({
        id: `sh_ai_${Date.now()}_${i}`,
        name: s.name,
        offer: s.offer || 'Special Offer',
        lat: Number(s.lat),
        lng: Number(s.lng),
        km: state.routeTable ? findNearestKmOnRoute(state.routeTable, Number(s.lat), Number(s.lng)) : 0,
        color: '#facc15',
        displayStyle: 'shop',
        scale: 1.0,
        orbitZoom: true,
        orbitSec: 2.0,
        hideHud: true,
        enabled: true
      }));
    state.shops = operation === 'append_stages' ? [...(state.shops || []), ...builtShops] : builtShops;
  } else if (operation !== 'append_stages') {
    state.shops = [];
  }

  curSec = 0;
  syncInputs();
  renderLegsList();
  renderStopsList();
  renderShopsList();
  renderMultiTrackTimeline();
  renderFrame(0, true, 0.033);
  markDirty();
  await autoSaveCurrentJourney();
  toast(`✨ Applied ${plan.stages.length} Stage(s) to Studio!`);
}

initAiChat({
  getCurrentJourneySummary,
  applyAiPlan,
  toast,
  isAdminFn: () => state.currentUser?.role === 'admin',
  closeNavDrawer
});

// 3-TRACK VISUAL MULTI-TRACK TIMELINE RENDERER
function renderMultiTrackTimeline() {
  const stBar = $('mt-stages'), camBar = $('mt-cam'), hudBar = $('mt-hud');
  if (!stBar || !camBar || !hudBar) return;
  const total = Math.max(0.1, getTotalSec());
  const hookD = getHookDur() + (state.hook.enabled ? state.trip.glideSec : 0);
  const outroD = state.trip.endHoldSec || 3.5;
  const driveTotal = Math.max(1, total - hookD - outroD);

  // Track 1: Color-Coded Stages (Clickable to jump!)
  const stageCols = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7'];
  const segs = state.legSegments && state.legSegments.length ? state.legSegments : [{ mode: state.routeMode, durSec: state.trip.durationSec }];
  const sumDur = segs.reduce((a, s) => a + (Number(s.durSec) || 12), 0) || 1;
  let cursor = 0;
  const blocks = [];
  if (hookD > 0) {
    blocks.push({ label: '⚡Hook', start: 0, dur: hookD, bg: '#06b6d4' });
    cursor += hookD;
  }
  segs.forEach((sg, i) => {
    if (i > 0 && sg.haltMins > 0) {
      blocks.push({ label: `⏳${sg.haltMins}m`, start: cursor, dur: 2.0, bg: '#fde047' });
      cursor += 2.0;
    }
    const wDur = ((Number(sg.durSec) || 12) / sumDur) * Math.max(1, driveTotal - getHaltPauseTotalSec());
    blocks.push({ label: `S${i + 1}`, start: cursor, dur: wDur, bg: stageCols[i % 4] });
    cursor += wDur;
  });
  blocks.push({ label: '🎬Outro', start: Math.max(0, total - outroD), dur: outroD, bg: '#f43f5e' });

  stBar.innerHTML = '';
  blocks.forEach((b) => {
    const d = document.createElement('div');
    d.className = 'mt-seg';
    d.style.width = `${Math.max(4, (b.dur / total) * 100)}%`;
    d.style.background = b.bg;
    d.textContent = b.label;
    d.title = `${b.label} (${b.start.toFixed(1)}s)`;
    d.addEventListener('click', () => { curSec = b.start + 0.05; renderFrame(curSec, true, 0.033); });
    stBar.appendChild(d);
  });

  // Track 2: Camera Keyframes & 3D Promo Orbit Dots
  camBar.innerHTML = '';
  (state.keyframes || []).forEach((kf) => {
    const dot = document.createElement('div');
    dot.className = 'mt-dot';
    dot.style.left = `${Math.min(98, Math.max(2, (kf.sec / total) * 100))}%`;
    dot.style.background = '#38bdf8';
    dot.title = `Cam Keyframe @ ${kf.sec.toFixed(1)}s`;
    dot.addEventListener('click', () => { curSec = kf.sec; renderFrame(curSec, true, 0.033); });
    camBar.appendChild(dot);
  });
  (state.shops || []).forEach((sh) => {
    if (sh.enabled === false || !state.routeTable) return;
    const tEst = hookD + (sh.km / Math.max(0.1, state.routeTable.totalKm)) * driveTotal;
    const dot = document.createElement('div');
    dot.className = 'mt-dot';
    dot.style.left = `${Math.min(98, Math.max(2, (tEst / total) * 100))}%`;
    dot.style.background = '#facc15';
    dot.title = `🏪 ${sh.name} @ ${tEst.toFixed(1)}s`;
    dot.addEventListener('click', () => { curSec = tEst; renderFrame(curSec, true, 0.033); });
    camBar.appendChild(dot);
  });

  // Track 3: Active HUD / Clock Span + Custom Overlays
  hudBar.innerHTML = '';
  const activeSpan = document.createElement('div');
  activeSpan.className = 'mt-seg';
  activeSpan.style.marginLeft = `${(hookD / total) * 100}%`;
  activeSpan.style.width = `${(driveTotal / total) * 100}%`;
  activeSpan.style.background = 'rgba(56, 189, 248, 0.45)';
  activeSpan.style.color = '#e0f2fe';
  activeSpan.textContent = 'Clock + HUD Active';
  hudBar.appendChild(activeSpan);
  const pipBar = $('mt-pip');
  if (pipBar) {
    pipBar.innerHTML = '';
    (state.pips || []).forEach((p, i) => {
      const s0 = Math.max(0, Number(p.startSec) || 0);
      const s1 = Math.min(total, Number(p.endSec) || total);
      const seg = document.createElement('div');
      seg.className = 'mt-seg';
      seg.style.marginLeft = `${(s0 / total) * 100}%`;
      seg.style.width = `${Math.max(4, ((s1 - s0) / total) * 100)}%`;
      seg.style.background = '#f59e0b';
      seg.textContent = `PiP ${i + 1}`;
      seg.addEventListener('click', () => { curSec = s0 + 0.1; renderFrame(curSec, true, 0.033); });
      pipBar.appendChild(seg);
    });
  }
}


// ==============================================================================
// V16: TRUE STEP-BY-STEP GUIDED WIZARD CONTROLLER
// Only shows the active step's controls alongside the live preview (or fullscreen Preview & Export on Step 6!)
// ==============================================================================
const WIZARD_STEPS = [
  { key: 'route',  label: '1. Route',       showLeft: true,  leftPane: 'lp-route',    showRight: false, rightPane: null },
  { key: 'stops',  label: '2. Stops',       showLeft: true,  leftPane: 'lp-stops',    showRight: false, rightPane: null },
  { key: 'promo',  label: '3. Promo',       showLeft: true,  leftPane: 'lp-promo',    showRight: false, rightPane: null },
  { key: 'hook',   label: '4. Hook/Outro',  showLeft: false, leftPane: null,          showRight: true,  rightPane: 'rp-hook' },
  { key: 'cam',    label: '5. 3D & Clock',  showLeft: false, leftPane: null,          showRight: true,  rightPane: 'rp-vehicle' },
  { key: 'export', label: '6. Export',      showLeft: false, leftPane: null,          showRight: false, rightPane: null }
];
let curWizardIdx = 0;

let applyWizardStep = function(idx) {
  curWizardIdx = Math.max(0, Math.min(WIZARD_STEPS.length - 1, idx));
  const step = WIZARD_STEPS[curWizardIdx];
  const shell = $('studio-view');
  if (!shell) return;

  shell.dataset.wizardStep = step.key;

  // Toggle Left & Right Sidebars strictly for this step!
  const leftBar = shell.querySelector('.sidebar-left');
  const rightBar = shell.querySelector('.sidebar-right');
  const body = shell.querySelector('.studio-body-3col');

  if (leftBar) leftBar.classList.toggle('wiz-hidden', !step.showLeft);
  if (rightBar) rightBar.classList.toggle('wiz-hidden', !step.showRight);

  if (body) {
    if (step.showLeft && !step.showRight) {
      body.style.gridTemplateColumns = '340px 1fr';
    } else if (!step.showLeft && step.showRight) {
      body.style.gridTemplateColumns = '1fr 340px';
    } else {
      body.style.gridTemplateColumns = '1fr';
    }
  }

  // Activate the matching pane inside the visible sidebar
  if (step.showLeft && step.leftPane) {
    document.querySelectorAll('.ltab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== step.leftPane));
    document.querySelectorAll('[data-ltab]').forEach((b) => b.classList.toggle('active', `lp-${b.dataset.ltab}` === step.leftPane));
  }
  if (step.showRight && step.rightPane) {
    document.querySelectorAll('.rtab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== step.rightPane));
    document.querySelectorAll('[data-rtab]').forEach((b) => b.classList.toggle('active', `rp-${b.dataset.rtab}` === step.rightPane));
  }

  // Update Top Wizard Step Bar pills
  document.querySelectorAll('.wiz-pill').forEach((btn, i) => {
    btn.classList.toggle('active', i === curWizardIdx);
    btn.classList.toggle('done', i < curWizardIdx);
  });

  // Update Bottom Back / Next buttons
  const btnPrev = $('btn-wiz-prev');
  const btnNext = $('btn-wiz-next');
  const lblStep = $('lbl-wiz-step');
  if (btnPrev) btnPrev.disabled = (curWizardIdx === 0);
  if (btnNext) {
    if (curWizardIdx === WIZARD_STEPS.length - 1) {
      btnNext.textContent = '↓ Export MP4';
    } else {
      btnNext.textContent = `Next: ${WIZARD_STEPS[curWizardIdx + 1].label} →`;
    }
  }
  if (lblStep) lblStep.textContent = `Step ${curWizardIdx + 1} / ${WIZARD_STEPS.length}: ${step.label}`;

  // Smoothly jump preview to relevant phase when stepping into Hook/Outro/Export
  if (step.key === 'hook') { curSec = 0.8; }
  else if (step.key === 'cam') { curSec = Math.min(getTotalSec() * 0.5, getHookDur() + 2.5); }

  setTimeout(() => {
    resizeCanvas();
    if (state.routeTable) renderFrame(curSec, true, 0.033);
    renderMultiTrackTimeline();
  }, 55);
}

// Wire top wizard step pills
document.querySelectorAll('.wiz-pill').forEach((btn, i) => {
  btn.addEventListener('click', () => applyWizardStep(i));
});

$('btn-wiz-prev')?.addEventListener('click', () => applyWizardStep(curWizardIdx - 1));
$('btn-wiz-next')?.addEventListener('click', () => {
  if (curWizardIdx === WIZARD_STEPS.length - 1) {
    $('btn-export-mp4')?.click();
  } else {
    applyWizardStep(curWizardIdx + 1);
  }
});

// Initialize on Step 1 (Route) whenever studio boots or opens!
const _v16OrigOpenStudio = typeof openStudioView === 'function' ? openStudioView : null;
if (_v16OrigOpenStudio) {
  setTimeout(() => { applyWizardStep(0); }, 180);
}


// ==============================================================================
// V17: SINGLE-LEFT-SIDEBAR WIZARD + FULLSCREEN PREVIEW + PiP EDITOR LAYERS
// ==============================================================================
applyWizardStep = function(idx) {
  curWizardIdx = Math.max(0, Math.min(4, idx));
  const stepMap = [
    { key: 'route',  label: '1. Route',         pane: 'lp-route',   subnav: null },
    { key: 'stops',  label: '2. Stops',         pane: 'lp-stops',   subnav: null },
    { key: 'promo',  label: '3. Promo',         pane: 'lp-promo',   subnav: null },
    { key: 'hook',   label: '4. Hook & Outro',  pane: 'rp-hook',    subnav: 'subnav-step4' },
    { key: 'cam',    label: '5. 3D & Clock',    pane: 'rp-vehicle', subnav: 'subnav-step5' },
    { key: 'export', label: '6. Editor & Export', pane: 'lp-editor', subnav: null }
  ];
  const st = stepMap[curWizardIdx];
  const shell = $('studio-view');
  if (shell) shell.dataset.wizardStep = st.key;

  // Hide all panes in the single left sidebar, show ONLY the active step's pane!
  document.querySelectorAll('.ltab-pane, .rtab-pane').forEach((p) => p.classList.add('hidden'));
  $('subnav-step4')?.classList.toggle('hidden', st.subnav !== 'subnav-step4');
  $('subnav-step5')?.classList.toggle('hidden', st.subnav !== 'subnav-step5');
  $(st.pane)?.classList.remove('hidden');

  // Reset subnav active buttons
  if (st.subnav === 'subnav-step4') {
    document.querySelectorAll('[data-sub4]').forEach((b) => b.classList.toggle('active', b.dataset.sub4 === 'rp-hook'));
  }
  if (st.subnav === 'subnav-step5') {
    document.querySelectorAll('[data-sub5]').forEach((b) => b.classList.toggle('active', b.dataset.sub5 === 'rp-vehicle'));
  }

  document.querySelectorAll('.wiz-pill').forEach((btn, i) => {
    btn.classList.toggle('active', i === curWizardIdx);
    btn.classList.toggle('done', i < curWizardIdx);
  });

  const btnPrev = $('btn-wiz-prev'), btnNext = $('btn-wiz-next'), lblStep = $('lbl-wiz-step');
  if (btnPrev) btnPrev.disabled = (curWizardIdx === 0);
  if (btnNext) btnNext.textContent = curWizardIdx >= 4 ? 'Export MP4' : `Next: ${stepMap[curWizardIdx + 1].label} →`;
  if (lblStep) lblStep.textContent = `Step ${curWizardIdx + 1} / 6 — ${st.label}`;

  if (st.key === 'hook') curSec = 0.8;
  else if (st.key === 'cam') curSec = Math.min(getTotalSec() * 0.5, getHookDur() + 2.5);

  setTimeout(() => {
    resizeCanvas();
    if (state.routeTable) renderFrame(curSec, true, 0.033);
    renderMultiTrackTimeline();
  }, 50);
};

// Sub-nav click handlers for Step 4 (Hook | Outro) & Step 5 (3D/Cam | Clock)
document.querySelectorAll('[data-sub4]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-sub4]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    $('rp-hook')?.classList.toggle('hidden', btn.dataset.sub4 !== 'rp-hook');
    $('rp-outro')?.classList.toggle('hidden', btn.dataset.sub4 !== 'rp-outro');
    curSec = btn.dataset.sub4 === 'rp-outro' ? Math.max(0, getTotalSec() - 1.0) : 0.8;
    renderFrame(curSec, true, 0.033);
  });
});
document.querySelectorAll('[data-sub5]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-sub5]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    $('rp-vehicle')?.classList.toggle('hidden', btn.dataset.sub5 !== 'rp-vehicle');
    $('rp-clock')?.classList.toggle('hidden', btn.dataset.sub5 !== 'rp-clock');
  });
});

// ⛶ Fullscreen Preview Toggle + Dedicated exitFullscreenPreview() (Zero Swallow / Zero Pin Shift!)
function exitFullscreenPreview() {
  const pf = $('preview-frame');
  if (pf) pf.classList.remove('is-fullscreen');
  if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
    document.exitFullscreen().catch(() => {});
  }
  const ico = $('btn-fullscreen')?.querySelector('.ms-ico');
  if (ico) ico.textContent = 'fullscreen';
  $('btn-fs-exit')?.classList.add('hidden');
  $('fs-playback-bar')?.classList.add('hidden');
  const syncSize = () => {
    try { map?.resize(); } catch {}
    resizeCanvas();
    renderFrame(curSec, true, 0.033);
  };
  syncSize();
  setTimeout(syncSize, 80);
}
function setPreviewFullscreen(enable) {
  const pf = $('preview-frame');
  if (!pf) return;
  const wantFs = typeof enable === 'boolean' ? enable : !pf.classList.contains('is-fullscreen');
  if (!wantFs) { exitFullscreenPreview(); return; }
  pf.classList.add('is-fullscreen');
  const ico = $('btn-fullscreen')?.querySelector('.ms-ico');
  if (ico) ico.textContent = 'fullscreen_exit';
  $('btn-fs-exit')?.classList.remove('hidden');
  $('fs-playback-bar')?.classList.remove('hidden');
  const syncFsSize = () => {
    try { map?.resize(); } catch {}
    resizeCanvas();
    renderFrame(curSec, true, 0.033);
  };
  syncFsSize();
  setTimeout(syncFsSize, 80);
}
$('btn-fullscreen')?.addEventListener('click', () => setPreviewFullscreen());
$('btn-fs-exit')?.addEventListener('click', (e) => { e.stopPropagation(); exitFullscreenPreview(); });
$('btn-fs-play')?.addEventListener('click', (e) => { e.stopPropagation(); $('btn-play')?.click(); });
$('btn-fs-replay')?.addEventListener('click', (e) => { e.stopPropagation(); $('btn-replay')?.click(); });
$('fs-scrubber')?.addEventListener('input', (e) => {
  stopPlayback();
  curSec = (Number(e.target.value) / 1000) * getTotalSec();
  renderFrame(curSec, true, 0.033);
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ($('preview-frame')?.classList.contains('is-fullscreen') || document.fullscreenElement)) {
    exitFullscreenPreview();
  }
});

// PiP Image Layer Manager
function renderPipsList() {
  const el = $('pips-list');
  if (!el) return;
  el.innerHTML = '';
  if (!state.pips || !state.pips.length) {
    el.innerHTML = '<div class="hint" style="padding:6px;">Koi PiP photo layer nahi hai — upar se + Add PiP Photo dabayein.</div>';
    return;
  }
  state.pips.forEach((p, idx) => {
    const div = document.createElement('div');
    div.className = 'stop-card';
    div.innerHTML = `
      <div class="stop-head">
        <label class="row" style="font-size:11px;gap:5px"><input type="checkbox" ${p.enabled !== false ? 'checked' : ''} data-k="enabled" /> PiP Photo ${idx + 1}</label>
        <button type="button" class="btn-xs btn-danger" data-act="del">✕</button>
      </div>
      <div class="row" style="margin-top:4px;gap:4px">
        <input type="number" step="0.5" data-k="startSec" value="${p.startSec ?? 0}" title="Start (s)" placeholder="Start s" />
        <input type="number" step="0.5" data-k="endSec" value="${p.endSec ?? 20}" title="End (s)" placeholder="End s" />
      </div>
      <label class="slider-lbl" style="margin-top:4px">Size <strong>${p.sizePct || 36}%</strong><input type="range" data-k="sizePct" min="15" max="75" step="1" value="${p.sizePct || 36}" /></label>
    `;
    div.querySelector('[data-act="del"]').addEventListener('click', () => {
      state.pips.splice(idx, 1);
      renderPipsList(); renderMultiTrackTimeline(); renderFrame(curSec, true, 0.033);
    });
    div.querySelectorAll('[data-k]').forEach((inp) => {
      const k = inp.dataset.k;
      inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', (e) => {
        if (inp.type === 'checkbox') p[k] = e.target.checked;
        else {
          p[k] = parseFloat(e.target.value) || 0;
          if (k === 'sizePct') { const s = inp.parentElement.querySelector('strong'); if (s) s.textContent = `${p[k]}%`; }
        }
        renderMultiTrackTimeline(); renderFrame(curSec, true, 0.033);
      });
    });
    el.appendChild(div);
  });
}

$('inp-add-pip')?.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  const im = new Image();
  im.onload = () => {
    state.pips.push({
      id: `pip_${Date.now()}`,
      imgEl: im,
      enabled: true,
      startSec: Math.round(curSec * 10) / 10,
      endSec: Math.min(Math.round(getTotalSec()), Math.round(curSec) + 8),
      sizePct: 36,
      xPct: 70,
      yPct: 36,
      borderColor: '#f59e0b'
    });
    renderPipsList();
    renderMultiTrackTimeline();
    renderFrame(curSec, true, 0.033);
    toast('✓ PiP Photo added! Drag on video preview to position.');
  };
  im.src = url;
  e.target.value = '';
});

$('btn-ed-add-text')?.addEventListener('click', () => {
  document.querySelectorAll('.ltab-pane, .rtab-pane').forEach((p) => p.classList.add('hidden'));
  $('lp-overlays')?.classList.remove('hidden');
});
$('btn-ed-export')?.addEventListener('click', () => $('btn-export-mp4')?.click());


// ==============================================================================
// LOCAL SSD DISK TILE CACHE (sw.js) + ROUTE PRELOADER + CACHE MANAGER
// ==============================================================================
const TILE_CACHE_NAME = 'ms-tile-cache-v1';
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

async function refreshTileCacheCount() {
  const el = $('lbl-tile-cache-count');
  if (!el || typeof caches === 'undefined') return;
  try {
    const has = await caches.has(TILE_CACHE_NAME);
    if (!has) { el.textContent = '0 tiles'; return; }
    const cache = await caches.open(TILE_CACHE_NAME);
    const keys = await cache.keys();
    el.textContent = `${keys.length.toLocaleString()} tiles`;
  } catch {
    el.textContent = '0 tiles';
  }
}
refreshTileCacheCount();

$('btn-clear-tile-cache')?.addEventListener('click', async () => {
  if (!window.confirm('Clear all locally cached satellite map tiles from disk?')) return;
  try {
    if (typeof caches !== 'undefined') await caches.delete(TILE_CACHE_NAME);
    await refreshTileCacheCount();
    toast('✓ Local tile cache cleared');
  } catch {
    toast('⚠️ Could not clear tile cache');
  }
});

let preloadingTiles = false;
let cancelPreloadFlag = false;

function lngLatToTileXY(lng, lat, z) {
  const n = Math.pow(2, z);
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) };
}

function buildTileUrlForStyle(styleKey, z, x, y) {
  const tpl = MAP_TILES[styleKey] || MAP_TILES.clean_sat;
  return tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}

$('btn-preload-tiles')?.addEventListener('click', async () => {
  if (preloadingTiles) {
    cancelPreloadFlag = true;
    return;
  }
  if (!hasValidEnd() || !state.routeTable) {
    toast('Pehle Destination location set karein');
    return;
  }
  preloadingTiles = true;
  cancelPreloadFlag = false;
  const lbl = $('lbl-preload-tiles');
  const setLbl = (t) => { if (lbl) lbl.textContent = t; };
  setLbl('0%');

  try {
    const urlSet = new Set();
    const styleKey = state.mapStyle || 'clean_sat';
    const maxZ = styleKey === 'esri_hd' ? 17 : 19;
    const segs = state.legSegments || [];

    segs.forEach((sg) => {
      if (!Array.isArray(sg.coords) || sg.coords.length < 2) return;
      const baseZ = Math.max(5, Math.min(maxZ, Math.round(Number(sg.stageZoom) || 14)));
      const zooms = baseZ < maxZ ? [baseZ, baseZ + 1] : [baseZ];
      const stepStride = Math.max(1, Math.floor(sg.coords.length / 80));
      for (let i = 0; i < sg.coords.length; i += stepStride) {
        const [lng, lat] = sg.coords[i];
        for (const z of zooms) {
          const { x, y } = lngLatToTileXY(lng, lat, z);
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              urlSet.add(buildTileUrlForStyle(styleKey, z, x + dx, y + dy));
            }
          }
        }
      }
    });

    const urls = Array.from(urlSet).slice(0, 900);
    const total = urls.length;
    if (!total) {
      toast('No tiles to preload');
      return;
    }
    const batchSize = 6;
    let done = 0;
    for (let i = 0; i < total; i += batchSize) {
      if (cancelPreloadFlag) break;
      const slice = urls.slice(i, i + batchSize);
      await Promise.all(slice.map((u) => fetch(u, { mode: 'no-cors' }).catch(() => {})));
      done = Math.min(total, i + slice.length);
      setLbl(`${Math.round((done / total) * 100)}%`);
    }
    await refreshTileCacheCount();
    toast(cancelPreloadFlag ? `Preload stopped (${done}/${total} tiles cached)` : `✓ Preloaded ${done} route tiles to disk cache!`);
  } catch {
    toast('⚠️ Tile preload failed');
  } finally {
    preloadingTiles = false;
    cancelPreloadFlag = false;
    setLbl('Preload');
  }
});
