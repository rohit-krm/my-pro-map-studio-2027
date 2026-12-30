import { verifySession } from './_authUtil.js';

const BUCKET = 'studio-assets';
const VALID_PLACEMENTS = ['header', 'on_road', 'overlay', 'road_pattern'];
const VALID_MODES = ['road', 'train', 'flight', 'walk', 'baraat', 'general'];
const VALID_TYPES = ['glb', 'svg', 'png', 'material_icon', 'pattern_json'];

function supaConfig() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return null;
  return { url, key };
}

function supaHeaders(key, extra = {}) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
    ...extra
  };
}

function sanitizeSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function sanitizeFilename(raw) {
  const clean = String(raw || 'asset.bin')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+/, '');
  return clean.slice(0, 96) || 'asset.bin';
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const session = verifySession(req);
  if (!session.ok) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const cfg = supaConfig();
  if (!cfg) {
    return res.status(503).json({ ok: false, error: 'Supabase not configured' });
  }

  const isAdmin = session.payload?.role === 'admin';
  const tableUrl = `${cfg.url}/rest/v1/studio_assets`;

  try {
    // GET /api/assets — active rows for any logged-in user; ?all=1 for admin only
    if (req.method === 'GET') {
      const includeAll = isAdmin && String(req.query?.all || '') === '1';
      const filter = includeAll ? '' : '&is_active=eq.true';
      const r = await fetch(
        `${tableUrl}?select=*&order=sort_order.asc,created_at.asc&limit=300${filter}`,
        { headers: supaHeaders(cfg.key) }
      );
      const data = await r.json();
      if (!r.ok) return res.status(r.status).json({ ok: false, error: data?.message || 'Failed to load assets' });
      return res.status(200).json({ ok: true, assets: Array.isArray(data) ? data : [] });
    }

    // All write operations require admin role
    if (!isAdmin) {
      return res.status(403).json({ ok: false, error: 'Admin access required' });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      const action = String(body?.action || 'create').toLowerCase();

      // 1. Direct Signed Upload URL for Supabase Storage (bypasses Vercel 4.5MB body limit)
      if (action === 'sign-upload') {
        const safeFolder = sanitizeSlug(body?.folder || 'uploads') || 'uploads';
        const safeFile = sanitizeFilename(body?.filename || 'file.bin');
        const objectPath = `${safeFolder}/${Date.now()}-${safeFile}`;
        const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');

        const signRes = await fetch(
          `${cfg.url}/storage/v1/object/upload/sign/${BUCKET}/${encodedPath}`,
          {
            method: 'POST',
            headers: {
              apikey: cfg.key,
              Authorization: `Bearer ${cfg.key}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({})
          }
        );
        const signData = await signRes.json().catch(() => ({}));
        if (!signRes.ok || !signData?.url) {
          return res.status(signRes.status || 500).json({
            ok: false,
            error: signData?.message || signData?.error || 'Could not generate signed upload URL'
          });
        }
        const rawUrl = String(signData.url);
        const signedUrl = rawUrl.startsWith('http')
          ? rawUrl
          : `${cfg.url}/storage/v1${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
        const publicUrl = `${cfg.url}/storage/v1/object/public/${BUCKET}/${encodedPath}`;
        return res.status(200).json({ ok: true, signedUrl, path: objectPath, publicUrl, token: signData.token || null });
      }

      // 2. Create DB row in public.studio_assets
      if (action === 'create') {
        const name = String(body?.name || '').trim().slice(0, 100);
        if (!name) return res.status(400).json({ ok: false, error: 'Asset name is required' });

        const placement = VALID_PLACEMENTS.includes(body?.placement) ? body.placement : 'on_road';
        const mode = VALID_MODES.includes(body?.mode) ? body.mode : 'general';
        const asset_type = VALID_TYPES.includes(body?.asset_type) ? body.asset_type : 'png';

        let slug = sanitizeSlug(body?.slug || name) || `asset-${Date.now()}`;
        // Ensure unique slug
        const chkR = await fetch(`${tableUrl}?select=id&slug=eq.${encodeURIComponent(slug)}&limit=1`, { headers: supaHeaders(cfg.key) });
        const existing = await chkR.json().catch(() => []);
        if (Array.isArray(existing) && existing.length > 0) {
          slug = `${slug.slice(0, 52)}-${String(Date.now()).slice(-5)}`;
        }

        let configObj = body?.config ?? {};
        if (asset_type === 'pattern_json') {
          if (typeof configObj === 'string') {
            try { configObj = JSON.parse(configObj); } catch {
              return res.status(400).json({ ok: false, error: 'Invalid JSON in Pattern config' });
            }
          }
          if (!configObj || typeof configObj !== 'object' || Array.isArray(configObj)) {
            return res.status(400).json({ ok: false, error: 'Pattern JSON must be a valid JSON object' });
          }
        } else if (typeof configObj === 'string') {
          try { configObj = JSON.parse(configObj); } catch { configObj = {}; }
        }

        const coachVal = (mode === 'train' && body?.coach_count !== '' && body?.coach_count !== null && body?.coach_count !== undefined)
          ? Math.max(1, Math.min(24, parseInt(body.coach_count, 10) || 0)) || null
          : null;

        const record = {
          slug,
          name,
          placement,
          mode,
          asset_type,
          coach_count: coachVal,
          file_url: body?.file_url ? String(body.file_url).trim() : null,
          icon_value: body?.icon_value ? String(body.icon_value).trim().slice(0, 64) : null,
          config: configObj || {},
          sort_order: Number.isFinite(Number(body?.sort_order)) ? Number(body.sort_order) : 100,
          is_active: body?.is_active !== false
        };

        const insR = await fetch(tableUrl, {
          method: 'POST',
          headers: supaHeaders(cfg.key),
          body: JSON.stringify(record)
        });
        const insData = await insR.json();
        if (!insR.ok) {
          return res.status(insR.status).json({ ok: false, error: insData?.message || 'Failed to create asset' });
        }
        return res.status(201).json({ ok: true, asset: Array.isArray(insData) ? insData[0] : insData });
      }

      return res.status(400).json({ ok: false, error: 'Unsupported action' });
    }

    if (req.method === 'PATCH') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      const id = String(body?.id || '').trim();
      if (!id) return res.status(400).json({ ok: false, error: 'Asset id required' });

      const patch = {};
      if (body?.name !== undefined) patch.name = String(body.name).trim().slice(0, 100);
      if (body?.placement !== undefined && VALID_PLACEMENTS.includes(body.placement)) patch.placement = body.placement;
      if (body?.mode !== undefined && VALID_MODES.includes(body.mode)) patch.mode = body.mode;
      if (body?.coach_count !== undefined) {
        patch.coach_count = (body.coach_count === null || body.coach_count === '') ? null : (parseInt(body.coach_count, 10) || null);
      }
      if (body?.icon_value !== undefined) patch.icon_value = body.icon_value ? String(body.icon_value).trim() : null;
      if (body?.config !== undefined) patch.config = body.config;
      if (body?.sort_order !== undefined && Number.isFinite(Number(body.sort_order))) patch.sort_order = Number(body.sort_order);
      if (body?.is_active !== undefined) patch.is_active = Boolean(body.is_active);

      if (!Object.keys(patch).length) {
        return res.status(400).json({ ok: false, error: 'No valid fields to update' });
      }

      const r = await fetch(`${tableUrl}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: supaHeaders(cfg.key),
        body: JSON.stringify(patch)
      });
      const data = await r.json();
      if (!r.ok) return res.status(r.status).json({ ok: false, error: data?.message || 'Update failed' });
      return res.status(200).json({ ok: true, asset: Array.isArray(data) ? data[0] : data });
    }

    if (req.method === 'DELETE') {
      const id = String(req.query?.id || '').trim();
      if (!id) return res.status(400).json({ ok: false, error: 'Asset id required' });

      // Fetch file_url before deleting so we can best-effort clean up Storage object
      let fileUrl = '';
      try {
        const g = await fetch(`${tableUrl}?select=file_url&id=eq.${encodeURIComponent(id)}&limit=1`, { headers: supaHeaders(cfg.key) });
        const rows = await g.json();
        fileUrl = (Array.isArray(rows) && rows[0]?.file_url) ? String(rows[0].file_url) : '';
      } catch {}

      const delR = await fetch(`${tableUrl}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: supaHeaders(cfg.key)
      });
      if (!delR.ok) {
        const errD = await delR.json().catch(() => ({}));
        return res.status(delR.status).json({ ok: false, error: errD?.message || 'Delete failed' });
      }

      // Best-effort storage removal if object belongs to studio-assets bucket
      const marker = `/storage/v1/object/public/${BUCKET}/`;
      const idx = fileUrl.indexOf(marker);
      if (idx !== -1) {
        const objPath = fileUrl.slice(idx + marker.length).split('?')[0];
        if (objPath) {
          try {
            await fetch(`${cfg.url}/storage/v1/object/${BUCKET}/${objPath}`, {
              method: 'DELETE',
              headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` }
            });
          } catch {}
        }
      }

      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Assets API error' });
  }
}
