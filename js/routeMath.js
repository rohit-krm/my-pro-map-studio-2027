// Pure Geographic, Curve Smoothing & Old-App Driving Physics Engine
export const toRad = (d) => (d * Math.PI) / 180;
export const toDeg = (r) => (r * 180) / Math.PI;

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDeg(lng1, lat1, lng2, lat2) {
  const p1 = toRad(lat1), p2 = toRad(lat2), l = toRad(lng2 - lng1);
  return (toDeg(Math.atan2(Math.sin(l) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l))) + 360) % 360;
}

export function angleDiff(a, b) {
  return Math.abs(((b - a + 540) % 360) - 180);
}

export function lerpAngle(a, b, t) {
  return (a + (((b - a + 540) % 360) - 180) * t + 360) % 360;
}

export function parseGoogleCoords(str) {
  const m = String(str || '').trim().match(/(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

// Exact Old-App 65m Resample + 3-Pass Chaikin Corner-Cutting (silky sweeping turns, zero sharp cuts)
function simplifyDouglasPeucker(pts, tol = 0.0018) {
  if (!Array.isArray(pts) || pts.length <= 2) return pts;
  const sqTol = tol * tol;
  const sqSegDist = (p, a, b) => {
    let x = a[0], y = a[1];
    let dx = b[0] - x, dy = b[1] - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) { x = b[0]; y = b[1]; }
      else if (t > 0) { x += dx * t; y += dy * t; }
    }
    dx = p[0] - x; dy = p[1] - y;
    return dx * dx + dy * dy;
  };
  const simplifyStep = (arr, first, last, out) => {
    let maxSq = sqTol;
    let idx = -1;
    for (let i = first + 1; i < last; i++) {
      const sq = sqSegDist(arr[i], arr[first], arr[last]);
      if (sq > maxSq) { maxSq = sq; idx = i; }
    }
    if (idx !== -1) {
      if (idx - first > 1) simplifyStep(arr, first, idx, out);
      out.push(arr[idx]);
      if (last - idx > 1) simplifyStep(arr, idx, last, out);
    }
  };
  const out = [pts[0]];
  simplifyStep(pts, 0, pts.length - 1, out);
  out.push(pts[pts.length - 1]);
  return out;
}

function uniformResamplePolyline(pts, stepKm = 0.40) {
  if (!Array.isArray(pts) || pts.length < 2) return pts;
  const out = [[pts[0][0], pts[0][1]]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    let ax = pts[i - 1][0], ay = pts[i - 1][1];
    const bx = pts[i][0], by = pts[i][1];
    let segKm = haversineKm(ay, ax, by, bx);
    if (segKm < 1e-6) continue;
    let remaining = segKm;
    let curX = ax, curY = ay;
    while (carry + remaining >= stepKm) {
      const need = stepKm - carry;
      const t = need / remaining;
      curX = curX + (bx - curX) * t;
      curY = curY + (by - curY) * t;
      out.push([curX, curY]);
      remaining -= need;
      carry = 0;
    }
    carry += remaining;
  }
  const lastRaw = pts[pts.length - 1];
  const lastOut = out[out.length - 1];
  if (haversineKm(lastOut[1], lastOut[0], lastRaw[1], lastRaw[0]) > 0.001) {
    out.push([lastRaw[0], lastRaw[1]]);
  } else {
    out[out.length - 1] = [lastRaw[0], lastRaw[1]];
  }
  return out;
}

export function smoothRoadCoords(raw, mode = 'road') {
  if (!Array.isArray(raw) || raw.length < 3) return raw;
  const isTrain = mode === 'train';
  const startLock = [raw[0][0], raw[0][1]];
  const endLock = [raw[raw.length - 1][0], raw[raw.length - 1][1]];

  if (!isTrain) {
    // Exact Road-Hugging Geometry for Car/Bike: preserve real OSRM highway vertices (only drop <8m micro-duplicates)
    const exact = [startLock];
    let last = startLock;
    for (let i = 1; i < raw.length - 1; i++) {
      if (haversineKm(last[1], last[0], raw[i][1], raw[i][0]) >= 0.008) {
        exact.push([raw[i][0], raw[i][1]]);
        last = raw[i];
      }
    }
    exact.push(endLock);
    return exact;
  }

  // Ultra-Smooth Railway Track: Douglas-Peucker (0.0042 deg) + 400m uniform resample + 6-pass Chaikin
  const simplified = simplifyDouglasPeucker(raw, 0.0042);
  let pts = uniformResamplePolyline(simplified, 0.40);

  const passes = 6;
  const maxPts = 9600;
  for (let pass = 0; pass < passes; pass++) {
    const next = [startLock];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(endLock);
    pts = next;
    if (pts.length > maxPts) break;
  }
  if (isTrain && pts.length > 3200) {
    const stride = (pts.length - 1) / 3199;
    const dec = [];
    for (let i = 0; i < 3199; i++) dec.push(pts[Math.round(i * stride)]);
    dec.push(endLock);
    pts = dec;
  }
  pts[0] = startLock;
  pts[pts.length - 1] = endLock;
  return pts;
}


export function shapeRoadCoords(rawCoords, { turnCurvePct = 25, roadSmoothPct = 0 } = {}) {
  if (!Array.isArray(rawCoords) || rawCoords.length < 3) {
    return Array.isArray(rawCoords) ? rawCoords.map((p) => [p[0], p[1]]) : rawCoords;
  }
  const startLock = [rawCoords[0][0], rawCoords[0][1]];
  const endLock = [rawCoords[rawCoords.length - 1][0], rawCoords[rawCoords.length - 1][1]];
  const smoothPct = Math.max(0, Math.min(100, Number(roadSmoothPct) || 0));
  const curvePct = Math.max(0, Math.min(100, Number(turnCurvePct) || 0));

  let pts = rawCoords.map((p) => [p[0], p[1]]);

  // 1. Optional gentle Douglas-Peucker simplification (0.00003 -> 0.0014 deg)
  if (smoothPct > 0 && pts.length > 2) {
    const t = smoothPct / 100;
    const tol = 0.00003 + (0.0014 - 0.00003) * (t * t * 0.65 + t * 0.35);
    pts = simplifyDouglasPeucker(pts, tol);
  }

  // 2. Round ONLY sharp turns (bearing change >= 18 deg), keeping straight highway segments untouched
  if (curvePct > 0 && pts.length >= 3) {
    const cut = Math.max(0.10, Math.min(0.34, 0.10 + (0.34 - 0.10) * (curvePct / 100)));
    const passes = curvePct <= 35 ? 1 : (curvePct <= 70 ? 2 : 3);
    const maxPts = 8500;
    for (let pass = 0; pass < passes; pass++) {
      const next = [startLock];
      for (let i = 1; i < pts.length - 1; i++) {
        const a = pts[i - 1], b = pts[i], c = pts[i + 1];
        const b1 = bearingDeg(a[0], a[1], b[0], b[1]);
        const b2 = bearingDeg(b[0], b[1], c[0], c[1]);
        if (angleDiff(b1, b2) >= 18) {
          const q1 = [b[0] + (a[0] - b[0]) * cut, b[1] + (a[1] - b[1]) * cut];
          const q2 = [b[0] + (c[0] - b[0]) * cut, b[1] + (c[1] - b[1]) * cut];
          const mid = [
            0.25 * q1[0] + 0.5 * b[0] + 0.25 * q2[0],
            0.25 * q1[1] + 0.5 * b[1] + 0.25 * q2[1]
          ];
          next.push(q1, mid, q2);
        } else {
          next.push(b);
        }
      }
      next.push(endLock);
      pts = next;
      if (pts.length > maxPts) break;
    }
  }

  pts[0] = startLock;
  pts[pts.length - 1] = endLock;
  return pts;
}

export function buildFlightArc(start, end, steps = 110) {
  const pts = [];
  const dLat = end.lat - start.lat, dLng = end.lng - start.lng;
  const dist = Math.hypot(dLat, dLng) || 0.01;
  const perpLng = -dLat / dist, perpLat = dLng / dist;
  const arcAmp = Math.min(dist * 0.14, 3.5);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arch = Math.sin(t * Math.PI) * arcAmp;
    pts.push([start.lng + dLng * t + perpLng * arch, start.lat + dLat * t + perpLat * arch]);
  }
  return pts;
}

export function buildWalkPath(start, end, steps = 40) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([start.lng + (end.lng - start.lng) * t, start.lat + (end.lat - start.lat) * t]);
  }
  return pts;
}

const routeCoordsCache = new Map();

export async function fetchRouteCoords(start, end, mode = 'road') {
  const key = `${mode}|${Number(start?.lat || 0).toFixed(5)},${Number(start?.lng || 0).toFixed(5)}|${Number(end?.lat || 0).toFixed(5)},${Number(end?.lng || 0).toFixed(5)}`;
  if (routeCoordsCache.has(key)) {
    return routeCoordsCache.get(key).map((pt) => [pt[0], pt[1]]);
  }
  let result;
  if (mode === 'flight' || mode === 'heli') {
    result = buildFlightArc(start, end, 110);
  } else {
    try {
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`);
      const j = await r.json();
      const coords = j?.routes?.[0]?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) result = smoothRoadCoords(coords, mode);
    } catch {}
    if (!result) result = buildFlightArc(start, end, 60);
  }
  routeCoordsCache.set(key, result);
  if (routeCoordsCache.size > 120) {
    const firstKey = routeCoordsCache.keys().next().value;
    routeCoordsCache.delete(firstKey);
  }
  return result.map((pt) => [pt[0], pt[1]]);
}

export function buildRouteTable(coords) {
  const cumKm = [0];
  for (let i = 1; i < coords.length; i++) {
    cumKm.push(cumKm[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
  }
  const bearings = coords.map((_, i) =>
    i < coords.length - 1 ? bearingDeg(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]) : 0
  );
  bearings[coords.length - 1] = bearings[coords.length - 2] || 0;
  const totalKm = Math.max(0.05, cumKm[cumKm.length - 1]);

  // Detect turns >= 24 deg for automatic realistic turn-braking & dynamic zoom!
  const turns = [];
  const step = Math.max(1, Math.floor(coords.length / 200));
  for (let i = step; i < coords.length - step; i += step) {
    const b1 = bearingDeg(coords[i - step][0], coords[i - step][1], coords[i][0], coords[i][1]);
    const b2 = bearingDeg(coords[i][0], coords[i][1], coords[i + step][0], coords[i + step][1]);
    const diff = angleDiff(b1, b2);
    if (diff >= 24) turns.push({ km: cumKm[i], sev: Math.min(1, (diff - 24) / 60) });
  }
  return { coords, cumKm, bearings, totalKm, turns, speedProfile: null };
}

// Exact Old-App Physics Speed Curve (Slow Pickup + Turn Braking + Smooth Arrival)
export function buildSpeedCurve(table, durationSec = 22, { slowStart = true, pickupSec = 1.5, turnSlow = true } = {}) {
  const N = 320;
  const weights = new Float64Array(N + 1);
  const pickupFrac = slowStart ? Math.min(0.24, pickupSec / Math.max(1, durationSec)) : 0;

  for (let i = 0; i <= N; i++) {
    const u = i / N;
    let spd = 1.0;

    if (pickupFrac > 0.01 && u < pickupFrac) {
      const p = u / pickupFrac;
      spd *= 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(p * Math.PI));
    }
    if (turnSlow && u > 0.92) {
      const p = (1 - u) / 0.08;
      spd *= 0.14 + 0.86 * Math.sin(p * (Math.PI / 2));
    }
    if (turnSlow && table && table.turns.length) {
      const approxKm = u * table.totalKm;
      for (const t of table.turns) {
        const d = approxKm - t.km;
        if (d >= -0.65 && d <= 0) {
          const p = 1 - Math.abs(d) / 0.65;
          spd *= Math.max(0.42, 1 - Math.sin(p * Math.PI * 0.5) * (0.24 + 0.28 * t.sev));
          break;
        } else if (d > 0 && d <= 0.22) {
          const p = d / 0.22;
          spd *= Math.max(0.42, 1 - (1 - p) * (0.24 + 0.28 * t.sev));
          break;
        }
      }
    }
    weights[i] = Math.max(0.08, spd);
  }

  const cum = new Float64Array(N + 1);
  cum[0] = 0;
  for (let i = 1; i <= N; i++) cum[i] = cum[i - 1] + (weights[i - 1] + weights[i]) * 0.5;
  const sum = cum[N] || 1;
  for (let i = 0; i <= N; i++) cum[i] /= sum;
  return { cum, weights };
}

export function mapTimeToDistAndSpeed(table, u) {
  if (!table || !table.speedProfile) return { distFrac: Math.min(1, Math.max(0, u)), speedFactor: 1.0 };
  const { cum, weights } = table.speedProfile;
  const n = cum.length - 1;
  const clamped = Math.min(1, Math.max(0, u));
  const f = clamped * n;
  const lo = Math.floor(f);
  const hi = Math.min(n, lo + 1);
  const t = f - lo;
  return {
    distFrac: cum[lo] + (cum[hi] - cum[lo]) * t,
    speedFactor: weights[lo] + (weights[hi] - weights[lo]) * t
  };
}

export function sampleAtKm(table, km) {
  const { coords, cumKm, bearings, totalKm } = table;
  if (km <= 0) return { lng: coords[0][0], lat: coords[0][1], bearing: bearings[0], km: 0, idx: 0 };
  if (km >= totalKm) {
    const n = coords.length - 1;
    return { lng: coords[n][0], lat: coords[n][1], bearing: bearings[n], km: totalKm, idx: n };
  }
  let lo = 0, hi = cumKm.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cumKm[mid] <= km) lo = mid; else hi = mid;
  }
  const t = (km - cumKm[lo]) / Math.max(1e-8, cumKm[hi] - cumKm[lo]);
  return {
    lng: coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t,
    lat: coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t,
    bearing: lerpAngle(bearings[lo], bearings[hi], t),
    km,
    idx: lo
  };
}

export function sampleRouteAt(table, frac) {
  const f = Math.max(0, Math.min(1, frac));
  return sampleAtKm(table, f * table.totalKm);
}

// Exact Old-App Look-Ahead Bearing (0.24 - 0.65 km ahead for butter-smooth camera flow)
export function getLookAheadBearing(table, km) {
  const lookKm = Math.min(1.1, Math.max(0.45, table.totalKm * 0.055));
  const pNow = sampleAtKm(table, km);
  const samples = [
    { dist: lookKm * 0.45, w: 0.25 },
    { dist: lookKm * 0.85, w: 0.45 },
    { dist: lookKm * 1.25, w: 0.30 }
  ];
  let sumSin = 0;
  let sumCos = 0;
  let totalW = 0;
  for (const sp of samples) {
    const pTarget = sampleAtKm(table, Math.min(table.totalKm, km + sp.dist));
    const d = haversineKm(pNow.lat, pNow.lng, pTarget.lat, pTarget.lng);
    const b = d < 0.01 ? pNow.bearing : bearingDeg(pNow.lng, pNow.lat, pTarget.lng, pTarget.lat);
    const rad = (b * Math.PI) / 180;
    sumSin += Math.sin(rad) * sp.w;
    sumCos += Math.cos(rad) * sp.w;
    totalW += sp.w;
  }
  if (totalW <= 0) return pNow.bearing;
  return ((Math.atan2(sumSin, sumCos) * 180) / Math.PI + 360) % 360;
}

export function computeFitZoom(start, end, viewportW = 340, viewportH = 600) {
  const dLng = Math.max(0.015, Math.abs(start.lng - end.lng));
  const dLat = Math.max(0.015, Math.abs(start.lat - end.lat));
  const midLatRad = toRad((start.lat + end.lat) / 2);
  const zLng = Math.log2((viewportW * 0.56 * 360) / (dLng * 512));
  const zLat = Math.log2((viewportH * 0.52 * 360 * Math.cos(midLatRad)) / (dLat * 512));
  return Math.max(5.5, Math.min(13.2, Number(Math.min(zLng, zLat).toFixed(1))));
}

export function findNearestKmOnRoute(table, lat, lng) {
  if (!table || !table.coords.length) return 0;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < table.coords.length; i++) {
    const c = table.coords[i];
    const d = (c[1] - lat) ** 2 + (c[0] - lng) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return table.cumKm[best];
}
