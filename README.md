# Wolf Map

Private field map for the Twisp wolf pack project: pins, tracks, camera stations with check-ins,
filters, a timeline and map overlays, shared by a small team behind one password. Works offline:
changes save on the device and sync to Supabase when there's signal.

- `index.html`, `app.js`: the app (Leaflet + supabase-js, no build step)
- `config.js`: Supabase URL, publishable key and the team login email (public by design)
- `sw.js`, `manifest.webmanifest`, `*.png`: installable app + offline support
- `.github/workflows/keepalive.yml`: pings the database daily so the free Supabase project doesn't pause

Hosted with GitHub Pages. The data itself lives in Supabase and is only readable after signing in;
the database setup (tables, row-level security, live updates) is kept outside this repo.
