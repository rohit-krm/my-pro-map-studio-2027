export const KM_TO_MI = 0.621371;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDeg(lng1, lat1, lng2, lat2) {
  const p1 = toRad(lat1), p2 = toRad(lat2), l = toRad(lng2 - lng1);
  return (toDeg(Math.atan2(Math.sin(l) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l))) + 360) % 360;
}

export function smoothCoords(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return raw;
  let pts = raw;
  for (let pass = 0; pass < 2; pass++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}

export function buildFlightArc(start, end, steps = 80) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lng = start.lng + (end.lng - start.lng) * t;
    const lat = start.lat + (end.lat - start.lat) * t;
    const dist = haversineKm(start.lat, start.lng, end.lat, end.lng);
    const bulge = Math.sin(t * Math.PI) * Math.min(2.2, dist * 0.0012);
    pts.push([lng, lat + bulge]);
  }
  return pts;
}

export async function fetchRouteCoords(start, end, mode = 'road') {
  if (mode === 'flight') {
    return buildFlightArc(start, end, 90);
  }
  const url = `https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
  try {
    const r = await fetch(url);
    const j = await r.json();
    const coords = j?.routes?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      return smoothCoords(coords);
    }
  } catch {}
  return buildFlightArc(start, end, 40);
}

export function buildRouteTable(coords) {
  const cumKm = [0];
  for (let i = 1; i < coords.length; i++) {
    cumKm.push(cumKm[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
  }
  const totalKm = Math.max(0.05, cumKm[cumKm.length - 1]);
  return { coords, cumKm, totalKm };
}

export function sampleRouteAt(table, frac) {
  const f = Math.max(0, Math.min(1, frac));
  const targetKm = f * table.totalKm;
  const { coords, cumKm } = table;
  let i = 0;
  while (i < cumKm.length - 2 && cumKm[i + 1] < targetKm) i++;
  const segLen = Math.max(1e-6, cumKm[i + 1] - cumKm[i]);
  const t = Math.max(0, Math.min(1, (targetKm - cumKm[i]) / segLen));
  const lng = coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t;
  const lat = coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t;
  const bear = bearingDeg(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
  return { lng, lat, bear, km: targetKm };
}
