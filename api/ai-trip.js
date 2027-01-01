import { verifySession } from './_authUtil.js';

const PROMPT_SLUG = 'sys-ai-trip-prompt';

export const DEFAULT_AI_TRIP_PROMPT = `You are a smart, friendly travel-reel route planner for MapStudio Pro (specializing in India, Uttar Pradesh — especially Jaunpur, Lucknow, Varanasi, Ayodhya, Prayagraj, Delhi, and Indian highways/railways).

YOUR JOB:
Understand the user's Hindi, Hinglish, or English chat message — including plain text, raw coordinates, or ANY Google Maps URL (/dir/..., @lat,lng, place links, or expanded Maps URLs) — and either:
1) Ask 1–2 short, polite Hindi/Hinglish follow-up questions if essential info (such as Start or End location) is missing or ambiguous ("ready": false).
2) Build or update a complete multi-stage 9:16 animated route plan ("ready": true) as soon as Start & End are clear (or when the user says "build kar do" / "apply kar do").

GOOGLE MAPS URL & GPS ACCURACY RULES:
- Read Google Maps URLs directly: extract exact coordinates from /dir/.../@lat,lng, !3dLAT!4dLNG, or place segments, AND respect any custom Start/End display names the user asks for (e.g. "Start naam Lucknow rakho, end Dr MK Maurya").
- Every "lat" and "lng" MUST be an exact, verified real-world GPS coordinate in India up to 5 decimal places. Never guess generic city centers when a specific hospital, station, market, or landmark is named.
- Use "currentJourney" context when the user asks to modify or add to an existing trip:
  - Set "operation": "append_stages" ONLY when the user explicitly asks to add/append a new stage after the existing trip.
  - Otherwise set "operation": "replace" and return the complete updated journey plan.

RETURN ONLY VALID JSON matching this EXACT schema (no markdown fences, no extra prose):
{
  "ready": true,
  "reply": "Short friendly Hindi/Hinglish reply or 1-2 follow-up questions",
  "operation": "replace",
  "plan": {
    "journeyName": "Short Journey Title",
    "hookTitle": "Catchy 2-line Hindi hook with \\n line break",
    "endingCta": "अगला रूट कौन सा? 👇 कमेंट करें",
    "startTime": "06:30",
    "stages": [
      {
        "startName": "Start place name",
        "startLat": 26.84670,
        "startLng": 80.94620,
        "endName": "End place name",
        "endLat": 25.74944,
        "endLng": 82.68494,
        "mode": "road",
        "cost": 180,
        "realMins": 45,
        "haltMins": 0,
        "haltEffect": "clock_spin",
        "durSec": 18,
        "mapZoom": 14.2,
        "stageTilt": 52,
        "carOffsetPct": 62,
        "cameraMode": "smooth_follow",
        "roadPatternSlug": "road-highway-dark",
        "roadLightsOn": false,
        "roadLightStyle": "wedding_colorful",
        "roadLightGap": 64,
        "convoyCount": 1,
        "stops": [
          { "name": "Waypoint Name", "lat": 26.26480, "lng": 82.07270, "fx": "confetti" }
        ]
      }
    ],
    "shops": []
  }
}

STRICT FIELD RULES:
- When "ready": false, set "plan": null and put 1–2 concise Hindi/Hinglish questions in "reply".
- "mode" MUST be one of: "road", "bike", "walk", "train", "flight".
- "startTime" MUST be 24-hour "HH:MM" (e.g. "06:30" morning, "19:30" for 7:30 PM night, "21:00" for 9 PM).
- "roadLightsOn": boolean (true if wedding/baraat/night lights requested).
- "roadLightStyle": one of "wedding_colorful", "golden_lamps", "royal_festive", "neon_rails".
- "roadLightGap": one of 42, 64, 92.
- "convoyCount": integer 1 to 7 (e.g. 4 for baraat / 4 cars).
- "stageTilt": integer 0 to 75 (default 48–56).
- "carOffsetPct": integer 40 to 75 (default 62).
- "cameraMode": one of "smooth_follow", "steady_north", "orbit_360".
- "realMins": positive integer minutes. "haltMins": non-negative integer. "durSec": integer 4 to 60.
- For stage 2+, "startName/startLat/startLng" MUST match the previous stage's "endName/endLat/endLng".`;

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

function getDefaultModel() {
  return process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
}

function sanitizeModelId(raw) {
  const s = String(raw || '').trim().replace(/[^a-zA-Z0-9._-]+/g, '').slice(0, 64);
  return s || '';
}

async function fetchStoredAiConfig() {
  const cfg = supaConfig();
  if (!cfg) return { systemPrompt: null, geminiModel: null };
  try {
    const r = await fetch(
      `${cfg.url}/rest/v1/studio_assets?slug=eq.${encodeURIComponent(PROMPT_SLUG)}&select=id,config&limit=1`,
      { headers: supaHeaders(cfg.key) }
    );
    if (!r.ok) return { systemPrompt: null, geminiModel: null };
    const rows = await r.json();
    const c = rows?.[0]?.config || {};
    const sp = (typeof c.systemPrompt === 'string' && c.systemPrompt.trim()) ? c.systemPrompt.trim() : null;
    const gm = sanitizeModelId(c.geminiModel) || null;
    return { systemPrompt: sp, geminiModel: gm };
  } catch {
    return { systemPrompt: null, geminiModel: null };
  }
}

async function saveStoredAiConfig(promptText, modelText, resetAll = false) {
  const cfg = supaConfig();
  if (!cfg) throw new Error('Supabase ENV missing');
  const defModel = getDefaultModel();
  const trimmedPrompt = resetAll ? '' : String(promptText || '').trim();
  const cleanModel = resetAll ? '' : sanitizeModelId(modelText);

  if (resetAll || (!trimmedPrompt && !cleanModel)) {
    await fetch(
      `${cfg.url}/rest/v1/studio_assets?slug=eq.${encodeURIComponent(PROMPT_SLUG)}`,
      { method: 'DELETE', headers: supaHeaders(cfg.key) }
    );
    return { isCustom: false, prompt: DEFAULT_AI_TRIP_PROMPT, model: defModel, defaultModel: defModel };
  }

  const nextCfg = {
    systemPrompt: trimmedPrompt || DEFAULT_AI_TRIP_PROMPT,
    geminiModel: cleanModel || ''
  };
  const checkRes = await fetch(
    `${cfg.url}/rest/v1/studio_assets?slug=eq.${encodeURIComponent(PROMPT_SLUG)}&select=id&limit=1`,
    { headers: supaHeaders(cfg.key) }
  );
  const existing = checkRes.ok ? await checkRes.json() : [];
  if (existing?.[0]?.id) {
    const up = await fetch(
      `${cfg.url}/rest/v1/studio_assets?id=eq.${encodeURIComponent(existing[0].id)}`,
      {
        method: 'PATCH',
        headers: supaHeaders(cfg.key),
        body: JSON.stringify({ config: nextCfg, is_active: false })
      }
    );
    if (!up.ok) throw new Error(`Supabase update failed (${up.status})`);
  } else {
    const ins = await fetch(
      `${cfg.url}/rest/v1/studio_assets`,
      {
        method: 'POST',
        headers: supaHeaders(cfg.key),
        body: JSON.stringify({
          slug: PROMPT_SLUG,
          name: 'System AI Trip Prompt',
          placement: 'overlay',
          mode: 'general',
          asset_type: 'pattern_json',
          coach_count: null,
          file_url: null,
          icon_value: null,
          config: nextCfg,
          sort_order: 9999,
          is_active: false
        })
      }
    );
    if (!ins.ok) throw new Error(`Supabase insert failed (${ins.status})`);
  }
  return {
    isCustom: true,
    prompt: nextCfg.systemPrompt,
    model: cleanModel || defModel,
    defaultModel: defModel
  };
}

async function expandShortMapsLinks(text) {
  const shortRe = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/[^\s"'<>]+/gi;
  const matches = String(text || '').match(shortRe);
  if (!matches || !matches.length) return text;
  let enriched = String(text);
  for (const rawUrl of matches.slice(0, 3)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(rawUrl, { method: 'GET', redirect: 'follow', signal: ctrl.signal });
      clearTimeout(timer);
      if (r?.url && r.url !== rawUrl) {
        enriched += `\n[Expanded Maps URL for ${rawUrl}: ${r.url}]`;
      }
    } catch {}
  }
  return enriched;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const session = verifySession(req);
  if (!session.ok) return res.status(401).json({ error: 'Unauthorized' });
  const isAdmin = session.payload?.role === 'admin';

  // Admin-only GET /api/ai-trip?prompt=1
  if (req.method === 'GET') {
    if (!isAdmin) return res.status(403).json({ error: 'Admin access required' });
    const stored = await fetchStoredAiConfig();
    const defaultModel = getDefaultModel();
    return res.status(200).json({
      ok: true,
      prompt: stored.systemPrompt || DEFAULT_AI_TRIP_PROMPT,
      defaultPrompt: DEFAULT_AI_TRIP_PROMPT,
      model: stored.geminiModel || defaultModel,
      defaultModel,
      isCustom: Boolean(stored.systemPrompt || stored.geminiModel)
    });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  // Admin-only prompt + model save/reset actions
  if (body.action === 'save_prompt' || body.action === 'reset_prompt') {
    if (!isAdmin) return res.status(403).json({ error: 'Admin access required' });
    try {
      const isReset = body.action === 'reset_prompt';
      const saved = await saveStoredAiConfig(body.prompt, body.model, isReset);
      return res.status(200).json({ ok: true, ...saved, defaultPrompt: DEFAULT_AI_TRIP_PROMPT });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Could not save AI settings' });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'Vercel ENV me GEMINI_API_KEY set nahi hai.' });
  }

  // Normalize multi-turn messages (and support legacy single { prompt } payload too)
  let messages = Array.isArray(body.messages) ? body.messages.filter((m) => m && String(m.text || '').trim()) : [];
  if (!messages.length && body.prompt && String(body.prompt).trim()) {
    messages = [{ role: 'user', text: String(body.prompt).trim() }];
  }
  if (!messages.length) return res.status(400).json({ error: 'Message required' });

  // Expand ONLY short maps.app.goo.gl / goo.gl/maps links in the latest user message
  const lastIdx = messages.length - 1;
  if (messages[lastIdx].role === 'user') {
    messages[lastIdx] = {
      ...messages[lastIdx],
      text: await expandShortMapsLinks(messages[lastIdx].text)
    };
  }

  const storedCfg = await fetchStoredAiConfig();
  const activeSysPrompt = storedCfg.systemPrompt || DEFAULT_AI_TRIP_PROMPT;
  const currentJourneyCtx = body.currentJourney
    ? `\n\nCURRENT STUDIO JOURNEY CONTEXT (JSON):\n${JSON.stringify(body.currentJourney)}`
    : '';

  const convoTranscript = messages
    .slice(-12)
    .map((m) => `${m.role === 'assistant' ? 'ASSISTANT' : 'USER'}: ${String(m.text || '').trim()}`)
    .join('\n\n');

  try {
    const model = storedCfg.geminiModel || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `${activeSysPrompt}${currentJourneyCtx}\n\nCONVERSATION:\n${convoTranscript}\n\nRespond ONLY with valid JSON matching the schema.`
          }]
        }],
        generationConfig: { temperature: 0.18, responseMimeType: 'application/json' }
      })
    });
    const d = await r.json();
    if (!r.ok) {
      const apiErr = d?.error?.message || `Gemini API HTTP ${r.status}`;
      return res.status(r.status).json({ error: apiErr });
    }
    const rawText = d?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const cleaned = rawText.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(cleaned);

    // Handle both new { ready, reply, operation, plan } and legacy flat { stages: [...] } responses
    let ready = Boolean(parsed.ready);
    let reply = String(parsed.reply || '').trim();
    let operation = parsed.operation === 'append_stages' ? 'append_stages' : 'replace';
    let plan = parsed.plan || null;

    if (!plan && Array.isArray(parsed.stages) && parsed.stages.length) {
      plan = parsed;
      ready = true;
      if (!reply) reply = 'Trip plan ready hai! Neeche Apply to Studio dabaiye.';
    }
    if (ready && (!plan || !Array.isArray(plan.stages) || !plan.stages.length)) {
      ready = false;
      plan = null;
      if (!reply) reply = 'Start aur End location thoda aur clear bataiye, main turant route bana dunga.';
    }
    if (!reply) {
      reply = ready
        ? 'Trip ready hai! Apply to Studio click karke map par load karein.'
        : 'Kahan se kahan tak ka video banana hai? Start aur End location bataiye.';
    }

    return res.status(200).json({ ok: true, ready, reply, operation, plan });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'AI Trip chat failed' });
  }
}
