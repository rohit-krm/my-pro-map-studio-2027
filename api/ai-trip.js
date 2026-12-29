import { verifySession } from './_authUtil.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const session = verifySession(req);
  if (!session.ok) return res.status(401).json({ error: 'Unauthorized' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'Vercel ENV me GEMINI_API_KEY set nahi hai.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const userPrompt = String(body?.prompt || '').trim();
  if (!userPrompt) return res.status(400).json({ error: 'Prompt required' });

  const sysPrompt = `You are a travel-reel route planner for Uttar Pradesh / India (especially Jaunpur district).
Convert the user's Hindi/Hinglish/English trip description into a strict JSON object for a multi-stage animated map video.
Return ONLY valid JSON matching this exact schema (no markdown, no explanation):
{
  "journeyName": "Short Journey Title in Hindi or English",
  "hookTitle": "Catchy 2-line Hook Title in Hindi with \\n line break",
  "startTime": "06:30",
  "stages": [
    {
      "startName": "Start place name",
      "startLat": 25.74944,
      "startLng": 82.68494,
      "endName": "End place name",
      "endLat": 25.7365,
      "endLng": 82.6889,
      "mode": "road",
      "cost": 50,
      "realTime": "15m",
      "haltMins": 0,
      "haltEffect": "clock_spin",
      "durSec": 14
    }
  ],
  "stops": [
    { "name": "Intermediate Stop or Station", "lat": 25.70, "lng": 82.50, "fx": "confetti" }
  ],
  "shops": [
    { "name": "Sponsor Shop Name if mentioned", "offer": "Offer text", "lat": 25.74, "lng": 82.68 }
  ]
}
Rules:
- "mode" MUST be one of: "road", "walk", "train", "flight".
- Use accurate real-world Indian latitude/longitude coordinates.
- For stage 2+, "startName/startLat/startLng" must equal previous stage's "endName/endLat/endLng", and set "haltMins" to any waiting time mentioned (e.g. 20, 90).
- If no promo/shop is mentioned, return "shops": [].
- Keep "durSec" between 4 and 30 seconds per stage (e.g. walk = 4-6s, road/train = 12-22s).`;

  try {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${sysPrompt}\n\nUser Trip Request:\n${userPrompt}` }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      })
    });
    const d = await r.json();
    const rawText = d?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const cleaned = rawText.replace(/```json|```/g, '').trim();
    const plan = JSON.parse(cleaned);
    if (!plan || !Array.isArray(plan.stages) || !plan.stages.length) {
      return res.status(422).json({ error: 'AI valid stages nahi bana paaya — thoda aur clear likhein.' });
    }
    return res.status(200).json({ ok: true, plan });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'AI Trip generation failed' });
  }
}
