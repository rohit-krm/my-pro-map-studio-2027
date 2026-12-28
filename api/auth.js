import crypto from 'node:crypto';
import { verifySession, signSession, buildSetCookie, buildClearCookie } from './_authUtil.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const check = verifySession(req);
    return res.status(200).json({
      authenticated: check.ok,
      configured: Boolean(process.env.STUDIO_PASSWORD),
      supabaseConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
      reason: check.ok ? null : check.reason
    });
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', buildClearCookie());
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'POST') {
    const configuredPass = process.env.STUDIO_PASSWORD;
    if (!configuredPass) {
      return res.status(503).json({
        ok: false,
        error: 'Vercel Environment Variable STUDIO_PASSWORD is not set yet.'
      });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const inputPass = String(body?.password || '');

    const a = Buffer.from(crypto.createHash('sha256').update(inputPass).digest());
    const b = Buffer.from(crypto.createHash('sha256').update(configuredPass).digest());
    if (!crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ ok: false, error: 'Galat password — kripya sahi passcode daalein.' });
    }

    const token = signSession({
      role: 'owner',
      iat: Date.now(),
      exp: Date.now() + 1000 * 60 * 60 * 24 * 90
    });
    res.setHeader('Set-Cookie', buildSetCookie(token));
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
