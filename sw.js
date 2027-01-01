// MapStudio Pro — Local SSD Disk Tile Cache Service Worker (Zero RAM Bloat)
// STRICTLY intercepts ONLY Google & Esri satellite map tiles.
// NEVER caches or intercepts /api/*, Supabase, HTML/JS/CSS, or OSRM routing.

const TILE_CACHE = 'ms-tile-cache-v1';
const MAX_TILES = 2500;
let writesSinceTrim = 0;

function isSatelliteTileRequest(req) {
  if (!req || req.method !== 'GET') return false;
  let u;
  try { u = new URL(req.url); } catch { return false; }
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  if (/^mt[0-3]\.google\.com$/.test(host) && path.startsWith('/vt')) return true;
  if (host === 'server.arcgisonline.com' && path.includes('/World_Imagery')) return true;
  return false;
}

async function trimTileCacheIfNeeded(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_TILES) return;
    const excess = keys.length - MAX_TILES;
    for (let i = 0; i < excess; i++) {
      await cache.delete(keys[i]);
    }
  } catch {}
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n !== TILE_CACHE && n.startsWith('ms-tile-cache-')).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!isSatelliteTileRequest(req)) return; // Pass everything else straight to network!

  event.respondWith((async () => {
    const cache = await caches.open(TILE_CACHE);
    const cached = await cache.match(req);
    if (cached) return cached;

    try {
      const netRes = await fetch(req);
      if (netRes && (netRes.ok || netRes.type === 'opaque')) {
        cache.put(req, netRes.clone()).then(() => {
          writesSinceTrim++;
          if (writesSinceTrim >= 40) {
            writesSinceTrim = 0;
            trimTileCacheIfNeeded(cache);
          }
        }).catch(() => {});
      }
      return netRes;
    } catch (err) {
      if (cached) return cached;
      throw err;
    }
  })());
});
