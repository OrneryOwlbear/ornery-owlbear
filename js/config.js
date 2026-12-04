/* =====================================================================
   Hearthsheet settings.
   Leave the Supabase values empty to run without accounts (everything
   stays on each device). Fill them in to switch on accounts, campaigns,
   Inspiration and live combat. See SETUP.md.

   On Netlify you can instead set environment variables SUPABASE_URL and
   SUPABASE_ANON_KEY (and optionally CONTENT_URLS) — the build writes
   this file for you.
   ===================================================================== */
window.HS_CONFIG = {
  // Supabase → Connect (or Project Settings → API Keys) → Project URL, e.g. 'https://abcdefgh.supabase.co'
  supabaseUrl: '',
  // The publishable key (sb_publishable_…) or legacy anon key — safe to publish. Never the secret key.
  supabaseAnonKey: '',
  // Extra content files to load after data/content.json, e.g. from a GitHub repo:
  // 'https://raw.githubusercontent.com/YOU/hearthsheet-content/main/content.json'
  contentUrls: [],
};
