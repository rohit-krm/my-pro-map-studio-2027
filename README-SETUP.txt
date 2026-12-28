MAPSTUDIO PRO v4 — 2-MINUTE VERCEL + SUPABASE SETUP GUIDE
============================================================

1) SUPABASE (FREE) — 1 MINUTE:
   - supabase.com par jaayein -> Free Project banayein.
   - Left menu -> SQL Editor -> New Query -> "supabase-schema.sql" paste karein -> Run.
   - Settings -> API se copy karein:
     * Project URL        -> SUPABASE_URL
     * service_role key   -> SUPABASE_SERVICE_ROLE_KEY

2) VERCEL ENVIRONMENT VARIABLES — 1 MINUTE:
   - Apne Vercel project -> Settings -> Environment Variables me ye 4 keys add karein:
     * STUDIO_PASSWORD           = (aapka apna password)
     * SESSION_SECRET            = (koi bhi random 20+ character text)
     * SUPABASE_URL              = (Supabase Project URL)
     * SUPABASE_SERVICE_ROLE_KEY = (Supabase service_role key)
   - Save karke Redeploy dabayein.

3) USE:
   - Link kholte hi Password Gate aayega (ek baar daalte hi 90 din auto-login).
   - 4 Channels me se apna channel chunein (Jaunpur Ki Life, UP Ki Life, Bharat Ki Life, Route Math).
   - "🗺️ Layers" tab me apni GeoJSON files (India_AC.json, Tehsil, Rivers, Railways, Highways)
     ek baar upload karein — wo IndexedDB me hamesha save rahengi!
