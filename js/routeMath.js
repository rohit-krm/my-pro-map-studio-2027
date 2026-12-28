const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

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

export function smoothRoadCoords(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return raw;
  const resampled = [raw[0]];
  let last = raw[0];
  for (let i = 1; i < raw.length - 1; i++) {
    if (haversineKm(last[1], last[0], raw[i][1], raw[i][0]) >= 0.045) {
      resampled.push(raw[i]);
      last = raw[i];
    }
  }
  resampled.push(raw[raw.length - 1]);
  let pts = resampled;
  for (let pass = 0; pass < 4; pass++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
    if (pts.length > 4200) break;
  }
  return pts;
}

export function buildFlightArc(start, end, steps = 90) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lng = start.lng + (end.lng - start.lng) * t;
    const lat = start.lat + (end.lat - start.lat) * t;
    const bulge = Math.sin(t * Math.PI) * Math.min(1.5, haversineKm(start.lat, start.lng, end.lat, end.lng) * 0.0012);
    pts.push([lng, lat + bulge]);
  }
  return pts;
}

export async function fetchRouteCoords(start, end, mode = 'road') {
  if (mode === 'flight' || mode === 'heli') return buildFlightArc(start, end, 90);
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`);
    const j = await r.json();
    const coords = j?.routes?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length >= 2) return smoothRoadCoords(coords);
  } catch {}
  return buildFlightArc(start, end, 60);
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
  return { coords, cumKm, bearings, totalKm: Math.max(0.05, cumKm[cumKm.length - 1]) };
}

export function sampleRouteAt(table, frac) {
  const f = Math.max(0, Math.min(1, frac));
  const targetKm = f * table.totalKm;
  const { coords, cumKm, bearings } = table;
  let i = 0;
  while (i < cumKm.length - 2 && cumKm[i + 1] < targetKm) i++;
  const segLen = Math.max(1e-6, cumKm[i + 1] - cumKm[i]);
  const t = Math.max(0, Math.min(1, (targetKm - cumKm[i]) / segLen));
  const lng = coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t;
  const lat = coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t;

  const vehBear = lerpAngle(bearings[i], bearings[Math.min(bearings.length - 1, i + 1)], t);
  const camAheadIdx = Math.min(coords.length - 1, i + 14);
  const camBear = bearingDeg(coords[i][0], coords[i][1], coords[camAheadIdx][0], coords[camAheadIdx][1]);

  return { lng, lat, vehBear, camBear, bear: camBear, km: targetKm, idx: i };
}

// True 9:16 portrait bounding-box zoom so BOTH Start & End pins fit comfortably inside frame!
export function computeFitZoom(start, end, viewportW = 340, viewportH = 600) {
  const dLng = Math.max(0.015, Math.abs(start.lng - end.lng));
  const dLat = Math.max(0.015, Math.abs(start.lat - end.lat));
  const midLatRad = toRad((start.lat + end.lat) / 2);
  // MapLibre 512px world tile size at zoom 0 -> usable width with generous 45% padding for pin labels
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
