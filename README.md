# Wolf Map

Private field map for the Twisp wolf pack project. Pins, tracks, filters, a timeline and map
overlays, shared by a small team behind one password. Works offline: changes save on the device
and sync to Supabase when there's signal.

- `index.html`, `app.js`: the app (Leaflet + supabase-js, no build step)
- `config.js`: Supabase URL, publishable key and the team login email (public by design)
- `sw.js`, `manifest.webmanifest`, `icons/`: installable app + offline support
- `supabase/schema.sql`: tables, row-level security and live updates

Hosted with GitHub Pages. The data itself lives in Supabase and is only readable after signing in.
