/* Wolf Map: Twisp wolf pack field map.
   Data lives in Supabase (pins, outings, settings). Every change is saved on the
   device first (outbox) and synced when there's signal, so the app works offline. */
(() => {
  'use strict';
  const APP_VERSION = '1.2.0';
  const CFG = window.WOLF_CONFIG || {};
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  if (typeof L === 'undefined' || !window.supabase) {
    $('app').hidden = true; $('nolib').hidden = false; return;
  }

  // ------------------------------------------------------------ constants --
  const TWISP = [48.3635, -120.1220];
  const TYPES = [
    ['SI', 'Sighting', '#d93a2b'], ['TR', 'Tracks', '#1f6fb5'], ['SC', 'Scat', '#8b5a2b'], ['KL', 'Kill / carcass', '#18262b'],
    ['HW', 'Howl', '#6a4bd1'], ['BD', 'Bed', '#2b8a3e'], ['MK', 'Scent mark', '#b99400'], ['HR', 'Hair', '#c9366a'],
    ['CD', 'Camera detection', '#0b8193'], ['CAM', 'Camera station', '#18262b'], ['FAV', 'Favorite spot', '#f0b429'], ['OT', 'Other', '#8a979c'],
  ];
  const LABEL = Object.fromEntries(TYPES.map(t => [t[0], t[1]]));
  const TYPE_COLOR = Object.fromEntries(TYPES.map(t => [t[0], t[2]]));
  const SIGN_ORDER = ['SI', 'TR', 'SC', 'KL', 'HW', 'BD', 'MK', 'HR', 'CD', 'OT'];
  const PLACES = new Set(['CAM', 'FAV']);
  const CONF_ORDER = [['C1', 'Confirmed'], ['C2', 'Probable'], ['C3', 'Possible'], ['NONE', 'Not rated']];
  const CONF_NAME = Object.fromEntries(CONF_ORDER);
  const AGE = [
    { max: 7, color: '#d93a2b', label: 'Last 7 days' }, { max: 30, color: '#ee7a22', label: '8 to 30 days' },
    { max: 90, color: '#e3ad12', label: '1 to 3 months' }, { max: 365, color: '#2f8f9d', label: '3 to 12 months' },
    { max: Infinity, color: '#7b8a90', label: 'Over a year' },
  ];
  const NODATE = { color: '#a9b4b8', label: 'No date' };
  const LAND = [['#ccebc5', 'Forest Service'], ['#b3e3ee', 'State'], ['#ffffff', 'Private or unknown'], ['#fee679', 'BLM'],
    ['#8fb5be', 'Local government'], ['#cabddc', 'National Park'], ['#7fcca7', 'Fish and Wildlife'], ['#fdb46c', 'Tribal (BIA)'],
    ['#ffffb3', 'Reclamation'], ['#fbb4ce', 'Defense'], ['#e4c49f', 'Other federal']];
  const CHECK = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2.5 6.2 2.3 2.3 4.7-5"/></svg>';

  // ------------------------------------------------------------ helpers --
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayDate = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const todayIso = () => iso(new Date());
  const nowTime = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const toDate = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const ageDays = s => { const d = toDate(s); return d ? Math.round((todayDate() - d) / 864e5) : null; };
  const bucket = s => { const a = ageDays(s); return a === null ? NODATE : AGE.find(b => a <= b.max); };
  const ageText = s => { const a = ageDays(s); if (a === null) return 'no date'; if (a < 0) return 'future date?'; return a === 0 ? 'today' : a === 1 ? 'yesterday' : a + ' days ago'; };
  const fmtDate = (s, o) => toDate(s).toLocaleDateString('en-US', o || { month: 'short', day: 'numeric', year: 'numeric' });
  const fmtTime = t => { if (!t) return ''; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + pad(m) + ' ' + ap; };
  const ink = hex => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) > 150 ? '#18262b' : '#fff'; };
  const badge = (code, bg) => '<span class="badge" style="background:' + bg + ';color:' + ink(bg) + '">' + esc(code) + '</span>';
  const haversine = (a, b) => {
    const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
  };
  const routeKm = pts => { let m = 0; for (let i = 1; i < pts.length; i++) m += haversine(pts[i - 1], pts[i]); return m / 1000; };
  function circlePoly(lat, lon, km, n = 96) {
    const R = 6371.0088, d = km / R, la = lat * Math.PI / 180, lo = lon * Math.PI / 180, out = [];
    for (let i = 0; i < n; i++) {
      const b = 2 * Math.PI * i / n;
      const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
      const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
      out.push([la2 * 180 / Math.PI, lo2 * 180 / Math.PI]);
    }
    return out;
  }
  function inside(poly, lat, lon) {
    if (!poly) return true;
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [yi, xi] = poly[i], [yj, xj] = poly[j];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  // ------------------------------------------------------------ toasts --
  function toast(msg, action, fn, ms = 4500) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button>' + esc(action) + '</button>' : '');
    if (action) t.querySelector('button').onclick = () => { fn(); t.remove(); };
    $('toasts').appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  // ------------------------------------------------------------ data layer --
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const db = Object.assign({ pins: [], outings: [], camera_checks: [], settings: {} }, store.get('wolfmap.cache', {}));
  if (!Array.isArray(db.camera_checks)) db.camera_checks = [];   // cache from before v1.2
  let outbox = store.get('wolfmap.outbox', []);
  let session = null, syncing = false, lastError = '', channel = null, checkChannel = null;
  let checksReady = true;   // false when the database doesn't have the v1.2 camera_checks table yet
  let observer = store.get('wolfmap.observer', '');
  const COLS = {
    pins: ['client_id', 'type', 'date', 'time', 'lat', 'lon', 'count', 'conf', 'name', 'notes', 'observer', 'source', 'station', 'updated_at', 'deleted_at'],
    outings: ['client_id', 'date', 'start_time', 'end_time', 'km', 'km_source', 'route', 'name', 'notes', 'observer', 'source', 'updated_at', 'deleted_at'],
    camera_checks: ['client_id', 'station', 'date', 'time', 'status', 'last_good', 'issue', 'left_running', 'notes', 'observer', 'source', 'updated_at', 'deleted_at'],
  };
  const saveCache = () => store.set('wolfmap.cache', db);
  const saveOutbox = () => store.set('wolfmap.outbox', outbox);
  const pending = key => outbox.some(j => j.row.client_id === key);

  function applyLocal(table, row) {
    const arr = db[table], i = arr.findIndex(r => r.client_id === row.client_id);
    if (i >= 0) arr[i] = Object.assign({}, arr[i], row); else arr.push(Object.assign({}, row));
  }
  function save(table, row, msg) {
    row.updated_at = new Date().toISOString();
    applyLocal(table, row);
    const full = db[table].find(r => r.client_id === row.client_id);
    const clean = {};
    COLS[table].forEach(c => { if (c in full) clean[c] = full[c]; });
    const j = outbox.findIndex(x => x.table === table && x.row.client_id === row.client_id);
    if (j >= 0) outbox[j].row = clean; else outbox.push({ table, row: clean });
    saveOutbox(); saveCache(); render();
    if (msg) toast(navigator.onLine ? msg : msg + '. Saved on this device; it syncs when you have signal.');
    flush();
  }
  async function flush() {
    if (syncing || !navigator.onLine || !session || !outbox.length) { renderSync(); return; }
    syncing = true; renderSync();
    let failed = null;
    try {
      const tried = new Set();   // a row that fails waits for the next sync instead of blocking the rest
      for (;;) {
        const job = outbox.find(j => !tried.has(j)); if (!job) break;
        tried.add(job);
        const sent = job.row;
        const res = await sb.from(job.table).upsert(sent, { onConflict: 'client_id' }).select('id, client_id').single();
        if (res.error) { failed = res.error; continue; }
        const local = (db[job.table] || []).find(r => r.client_id === sent.client_id);
        if (local) local.id = res.data.id;
        if (job.row === sent) outbox.splice(outbox.indexOf(job), 1);   // edited while uploading: keep it queued
        else tried.delete(job);                                         // ...and send the newer version now
        saveOutbox(); saveCache();
      }
      lastError = failed ? failed.message || String(failed) : '';
      if (failed && /camera_checks/.test(lastError)) lastError = 'Camera checks need the v1.2 database update. ' + lastError;
    } catch (e) {
      lastError = (e && e.message) || String(e);
    } finally {
      syncing = false; renderSync(); render();
    }
  }
  let pulledOnce = false;
  async function pull() {
    if (!navigator.onLine || !session) { renderSync(); return; }
    const [p, o, s, c] = await Promise.all([
      sb.from('pins').select('*').order('id'),
      sb.from('outings').select('*').order('id'),
      sb.from('settings').select('*'),
      sb.from('camera_checks').select('*').order('id'),
    ]);
    const err = p.error || o.error || s.error;
    if (err) { lastError = err.message; renderSync(); return; }
    db.pins = p.data; db.outings = o.data;
    db.settings = Object.fromEntries(s.data.map(r => [r.key, r.value]));
    checksReady = !c.error;   // a missing v1.2 table must not stop pins and tracks from loading
    if (checksReady) db.camera_checks = c.data;
    outbox.forEach(j => applyLocal(j.table, j.row));   // unsynced local changes stay on top
    lastError = checksReady ? '' : 'Camera checks need the v1.2 database update (' + c.error.message + ')';
    saveCache(); areaCache = null; render(); renderSync();
    if (!pulledOnce) { pulledOnce = true; backupNag(); }
  }
  let pullTimer = 0;
  const pullSoon = () => { clearTimeout(pullTimer); pullTimer = setTimeout(pull, 400); };
  function subscribe() {
    if (channel || !sb.channel) return;
    const onChange = payload => {
      const row = payload.new;
      if (!row || !row.client_id || pending(row.client_id) || !db[payload.table]) return;
      applyLocal(payload.table, row); saveCache(); render();
    };
    channel = sb.channel('wolfmap')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pins' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'outings' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, pullSoon)
      .subscribe();
    // Its own channel, so a database without the v1.2 table can't break live updates for pins and tracks
    checkChannel = sb.channel('wolfmap-checks')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'camera_checks' }, onChange)
      .subscribe();
  }

  // ------------------------------------------------------------ view models --
  let areaCache = null;
  function area() {
    const a = db.settings && db.settings.study_area;
    if (!a) return null;
    const key = JSON.stringify(a);
    if (areaCache && areaCache.key === key) return areaCache;
    let poly = null, label = '';
    if (a.type === 'circle' && a.center) { poly = circlePoly(a.center[0], a.center[1], a.radius_km); label = a.radius_km + ' km circle'; }
    else if (Array.isArray(a.points)) { poly = a.points; label = 'box'; }
    areaCache = { key, poly, label, raw: a };
    return areaCache;
  }
  function points() {
    const poly = area() && area().poly;
    const out = db.pins.filter(r => !r.deleted_at).map(r => ({
      key: r.client_id, num: r.id, type: LABEL[r.type] ? r.type : 'OT', label: LABEL[r.type] || 'Other',
      lat: r.lat, lon: r.lon, date: r.date || '', time: r.time || '', count: r.count, conf: r.conf || '',
      name: r.name || '', notes: r.notes || '', observer: r.observer || '', src: r.source || '',
      station: r.station || null, at: null,
      inArea: inside(poly, r.lat, r.lon), pending: pending(r.client_id),
    }));
    // A detection logged at a camera station is drawn on (and counted at) its station
    const cams = new Map(out.filter(p => p.type === 'CAM').map(p => [p.key, p]));
    out.forEach(p => { if (p.station && cams.has(p.station)) p.at = cams.get(p.station); });
    return out;
  }
  const stationName = s => s.name || 'Camera station';

  /* -- camera-days (pure: tested on their own) ------------------------------------
     A station counts as running from its set-up date. Each check-in says whether the
     camera was working when you got there and whether it was running when you left.
     Found down: it ran through the date of its last good photo (if that's blank, the
     midpoint since the last visit, flagged as estimated). Left not running: nothing
     counts until a later check leaves it running. No check since: running until today. */
  const dayDiff = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  function cameraSpans(setup, checks, today) {
    if (!setup) return { spans: [], running: false, estimated: false, endedOn: null };
    const list = checks.filter(c => c.date && c.date >= setup && !c.deleted_at)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const spans = []; let cur = setup, running = true, estimated = false, endedOn = null;
    for (const c of list) {
      if (c.date > today) break;
      if (running) {
        let end = c.date;
        if (c.status === 'down') {
          if (c.last_good) end = c.last_good < cur ? cur : c.last_good > c.date ? c.date : c.last_good;
          else { end = iso(addDays(toDate(cur), Math.floor(dayDiff(cur, c.date) / 2))); estimated = true; }
        }
        spans.push([cur, end]);
      }
      running = c.left_running !== false;
      if (!running) endedOn = c.date;
      cur = c.date;
    }
    if (running && cur <= today) spans.push([cur, today]);
    const merged = [];   // spans touch on check days: merge so no day counts twice
    for (const s of spans) {
      const last = merged[merged.length - 1];
      if (last && s[0] <= last[1]) { if (s[1] > last[1]) last[1] = s[1]; } else merged.push([s[0], s[1]]);
    }
    return { spans: merged, running, estimated, endedOn: running ? null : endedOn };
  }
  function spanDays(spans, from, to) {   // days inside [from, to]; either can be '' for open-ended
    let n = 0;
    for (const [a, b] of spans) {
      const s = from && from > a ? from : a, e = to && to < b ? to : b;
      if (e >= s) n += dayDiff(s, e) + 1;
    }
    return n;
  }
  /* -- end camera-days -- */

  const checksAt = key => db.camera_checks.filter(c => c.station === key && !c.deleted_at);
  function stationInfo(s) {
    const all = P.filter(p => p.at === s).sort((a, b) => ((b.date || '') + (b.time || '')).localeCompare((a.date || '') + (a.time || '')));
    const checks = checksAt(s.key).sort((a, b) => ((b.date || '') + (b.time || '')).localeCompare((a.date || '') + (a.time || '')));
    const today = todayIso(), cs = cameraSpans(s.date, checks, today);
    const days = spanDays(cs.spans, '', today);
    const outTo = cs.running ? today : cs.endedOn;   // days it was out in the field
    const elapsed = s.date && outTo && outTo >= s.date ? dayDiff(s.date, outTo) + 1 : 0;
    return { all, shown: all.filter(d => passes(d)), checks, days, down: Math.max(0, elapsed - days), running: cs.running,
      estimated: cs.estimated, endedOn: cs.endedOn, spans: cs.spans, lastCheck: checks[0] || null };
  }
  function tracks() {
    const poly = area() && area().poly;
    return db.outings.filter(r => !r.deleted_at).map(r => {
      const route = Array.isArray(r.route) ? r.route : [];
      let share = 1;
      if (poly && route.length > 1) {
        let tot = 0, ins = 0;
        for (let i = 1; i < route.length; i++) {
          const d = haversine(route[i - 1], route[i]); tot += d;
          if (inside(poly, (route[i - 1][0] + route[i][0]) / 2, (route[i - 1][1] + route[i][1]) / 2)) ins += d;
        }
        share = tot ? ins / tot : 1;
      }
      const km = r.km || 0;
      return { key: r.client_id, num: r.id, name: r.name || 'Track', date: r.date || '', start: r.start_time || '', end: r.end_time || '',
        km, kmIn: km * share, kmSource: r.km_source || '', notes: r.notes || '', observer: r.observer || '',
        segments: route.length > 1 ? [route] : [], src: r.source || '', pending: pending(r.client_id) };
    });
  }

  // ------------------------------------------------------------ prefs + state --
  const prefs = Object.assign({ base: 'USGS Topo', shade: false, contours: false, roads: false, land: false, shadeOp: 0.45, landOp: 0.5 }, store.get('wolfmap.prefs', {}));
  const savePrefs = () => store.set('wolfmap.prefs', prefs);
  const state = {
    mode: 'age', view: 'hide', q: '', from: '', to: '', areaOnly: true,
    types: Object.fromEntries(SIGN_ORDER.map(c => [c, true])),
    conf: Object.fromEntries(CONF_ORDER.map(c => [c[0], true])),
    tracks: true, sign: true, places: true,
  };
  const allDates = () => !state.from && !state.to;
  const inRange = d => d ? (!state.from || d >= state.from) && (!state.to || d <= state.to) : allDates();
  const confKey = p => p.conf || 'NONE';
  const inAreaOk = p => !state.areaOnly || !area() || p.inArea !== false;
  const textHit = p => {
    if (!state.q) return true;
    const hay = [p.name, p.notes, p.label, p.type, p.observer, p.num ? '#' + p.num : '', p.at ? stationName(p.at) : ''].join(' ').toLowerCase();
    return state.q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
  };
  const passes = (p, skip) => (skip === 'type' || state.types[p.type]) && (skip === 'conf' || state.conf[confKey(p)]) &&
    (skip === 'date' || inRange(p.date)) && inAreaOk(p) && textHit(p);

  // ------------------------------------------------------------ map --
  const map = L.map('map', { zoomControl: false, tap: true });
  L.control.zoom({ position: 'topright' }).addTo(map);
  const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const usgs = 'https://basemap.nationalmap.gov/arcgis/rest/services/';
  const tz = 12, tn = 2 ** tz, tr = TWISP[0] * Math.PI / 180;
  const tx = Math.floor((TWISP[1] + 180) / 360 * tn), ty = Math.floor((1 - Math.log(Math.tan(tr) + 1 / Math.cos(tr)) / Math.PI) / 2 * tn);
  const cors = { crossOrigin: 'anonymous' };
  const bases = {
    'USGS Topo': { layer: L.tileLayer(usgs + 'USGSTopo/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16, maxZoom: 19, attribution: 'USGS The National Map' }, cors)), thumb: usgs + 'USGSTopo/MapServer/tile/' + tz + '/' + ty + '/' + tx },
    'Satellite': { layer: L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 19, maxZoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' }, cors)), thumb: esri + 'World_Imagery/MapServer/tile/' + tz + '/' + ty + '/' + tx },
    'USGS Satellite': { layer: L.tileLayer(usgs + 'USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16, maxZoom: 19, attribution: 'USGS The National Map' }, cors)), thumb: usgs + 'USGSImageryOnly/MapServer/tile/' + tz + '/' + ty + '/' + tx },
    'OpenTopoMap': { layer: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19, attribution: '&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap (CC-BY-SA)' }), thumb: 'https://a.tile.opentopomap.org/' + tz + '/' + tx + '/' + ty + '.png' },
  };
  Object.values(bases).forEach(b => b.layer.setZIndex(1));
  const R = 20037508.342789244;
  const ContourLayer = L.TileLayer.extend({
    getTileUrl(c) {
      const s = 2 * R / 2 ** c.z, bbox = [-R + c.x * s, R - (c.y + 1) * s, -R + (c.x + 1) * s, R - c.y * s].join(',');
      return 'https://carto.nationalmap.gov/arcgis/rest/services/contours/MapServer/export?bbox=' + bbox + '&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&dpi=96&f=image';
    },
  });
  const overlays = {
    shade: L.tileLayer(esri + 'Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16, maxZoom: 19, zIndex: 2, opacity: prefs.shadeOp, className: 'ov-shade', attribution: 'Hillshade: Esri, USGS' }, cors)),
    contours: new ContourLayer('', { minZoom: 11, maxZoom: 19, zIndex: 4, attribution: 'Contours: USGS' }),
    roads: L.layerGroup([
      L.tileLayer(esri + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxZoom: 19, zIndex: 5 }, cors)),
      L.tileLayer(esri + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxZoom: 19, zIndex: 6, attribution: 'Labels: Esri' }, cors)),
    ]),
    land: L.tileLayer('https://gis.blm.gov/natl/rest/services/lands/BLM_Natl_SMA_Cached_with_PriUnk/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 14, maxZoom: 19, zIndex: 3, opacity: prefs.landOp, attribution: 'Land: BLM SMA' }),
  };
  let currentBase = bases[prefs.base] ? prefs.base : 'USGS Topo';
  bases[currentBase].layer.addTo(map);
  $('basemaps').innerHTML = Object.keys(bases).map(n => '<button class="basemap" data-base="' + esc(n) + '" aria-pressed="' + (n === currentBase) + '"><div class="thumb"><img alt="" loading="lazy" src="' + bases[n].thumb + '" onerror="this.remove()"></div><span>' + esc(n) + '</span></button>').join('');
  $('basemaps').addEventListener('click', e => {
    const b = e.target.closest('[data-base]'); if (!b || b.dataset.base === currentBase) return;
    map.removeLayer(bases[currentBase].layer); currentBase = b.dataset.base; bases[currentBase].layer.addTo(map);
    document.querySelectorAll('.basemap').forEach(x => x.setAttribute('aria-pressed', x === b));
    prefs.base = currentBase; savePrefs();
  });
  $('landLegend').innerHTML = LAND.map(l => '<span><i style="background:' + l[0] + '"></i>' + esc(l[1]) + '</span>').join('');
  function setOverlay(key, on) {
    if (on) overlays[key].addTo(map); else map.removeLayer(overlays[key]);
    const box = $('box-' + key); if (box) box.hidden = !on;
    prefs[key] = on; savePrefs();
  }
  document.querySelectorAll('[data-ov]').forEach(cb => {
    cb.checked = !!prefs[cb.dataset.ov]; if (cb.checked) setOverlay(cb.dataset.ov, true);
    cb.addEventListener('change', () => setOverlay(cb.dataset.ov, cb.checked));
  });
  document.querySelectorAll('[data-op]').forEach(sl => {
    const key = sl.dataset.op; sl.value = prefs[key + 'Op'];
    sl.addEventListener('input', () => { overlays[key].setOpacity(+sl.value); prefs[key + 'Op'] = +sl.value; savePrefs(); });
  });
  L.control.scale({ imperial: true, metric: true, position: 'bottomleft' }).addTo(map);
  const Coords = L.Control.extend({ options: { position: 'bottomright' }, onAdd() { const d = L.DomUtil.create('div', 'coords'); d.textContent = 'Tap or hover for coordinates'; return d; } });
  const coordBox = new Coords().addTo(map).getContainer();
  map.on('mousemove', e => { coordBox.textContent = e.latlng.lat.toFixed(5) + ', ' + e.latlng.lng.toFixed(5); });
  const Locate = L.Control.extend({ options: { position: 'topright' }, onAdd() {
    const d = L.DomUtil.create('div', 'leaflet-bar');
    d.innerHTML = '<a href="#" title="Show my location" role="button" aria-label="Show my location"><svg width="18" height="18" viewBox="0 0 18 18" style="margin:10px" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="9" r="4"/><path d="M9 1v3M9 14v3M1 9h3M14 9h3"/></svg></a>';
    L.DomEvent.on(d, 'click', ev => { L.DomEvent.preventDefault(ev); L.DomEvent.stopPropagation(ev); locate(true); });
    return d;
  } });
  new Locate().addTo(map);

  const areaLayer = L.layerGroup().addTo(map);
  const trackLayer = L.layerGroup().addTo(map);
  const signLayer = L.layerGroup().addTo(map);
  const placeLayer = L.layerGroup().addTo(map);
  const toolLayer = L.layerGroup().addTo(map);   // drawing / recording / my location
  let meMarker = null;

  function locate(center, cb) {
    if (!navigator.geolocation) { toast("This device can't share its location."); return; }
    navigator.geolocation.getCurrentPosition(pos => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      if (meMarker) toolLayer.removeLayer(meMarker);
      meMarker = L.marker(ll, { icon: L.divIcon({ className: 'wm-icon', html: '<div class="me"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }), interactive: false, zIndexOffset: 30000 }).addTo(toolLayer);
      if (center) map.setView(ll, Math.max(map.getZoom(), 15));
      if (cb) cb(ll, pos.coords.accuracy);
    }, err => toast(err.code === 1 ? 'Location is turned off for this app. Allow it in your browser or phone settings.' : "Couldn't get your location: " + err.message),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  }

  // ------------------------------------------------------------ popups + icons --
  const dl = rows => '<dl>' + rows.filter(Boolean).map(r => '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>').join('') + '</dl>';
  const whenCell = (d, t) => !d ? '<span class="muted">No date</span>' : esc(fmtDate(d)) + (t ? ', ' + esc(fmtTime(t)) : '') + ' <span class="muted">(' + ageText(d) + ')</span>';
  const pinColor = p => state.mode === 'age' ? bucket(p.date).color : (TYPE_COLOR[p.type] || '#8a979c');
  const srcText = s => !s || s === 'app' ? 'Added in the app' : s === 'chat' ? 'Logged in chat' : s.startsWith('import:') ? 'Imported from ' + s.slice(7) : s;
  const idPill = (p, prefix) => '<span class="pid" title="Use this ID in chat to edit or delete">' + (p.num ? prefix + p.num : 'Not synced yet') + '</span>';
  const ISSUES = [['battery', 'Dead batteries'], ['card', 'Card full'], ['lens', 'Snow or fog on lens'], ['moved', 'Knocked or moved'], ['damaged', 'Damaged or stolen'], ['other', 'Other']];
  const ISSUE_NAME = Object.fromEntries(ISSUES);
  const checkWhat = c => c.status === 'down'
    ? '<span class="warn">Found down</span>' + (c.issue ? ' (' + esc((ISSUE_NAME[c.issue] || c.issue).toLowerCase()) + ')' : '')
    : 'Working';
  function stationPopup(s) {
    const info = stationInfo(s), { all, shown, checks, days } = info;
    const last = all.find(d => d.date), k = esc(s.key), lc = info.lastCheck;
    const rate = days && all.length ? (all.length / days * 100).toFixed(1) : '';
    const wolves = d => d.count != null ? d.count + (d.count === 1 ? ' wolf' : ' wolves') : '? wolves';
    const when = (d, t) => '<span class="d-when">' + (d ? esc(fmtDate(d)) : 'No date') + (t ? ', ' + esc(fmtTime(t)) : '') + '</span>';
    const rows = all.map(d => ({ at: (d.date || '') + (d.time || ''), html: '<li' + (passes(d) ? '' : ' class="dim"') + '>' + when(d.date, d.time) +
      '<span class="d-what">' + wolves(d) + (d.conf ? ' · ' + esc(d.conf) : '') + (d.pending ? ' · <span class="warn">not synced</span>' : '') +
      '</span><button class="lnk" data-act="edit-pin" data-key="' + esc(d.key) + '">Edit</button></li>' }))
      .concat(checks.map(c => ({ at: (c.date || '') + (c.time || ''), html: '<li class="chk">' + when(c.date, c.time) +
        '<span class="d-what"><b>Check:</b> ' + checkWhat(c) + (c.left_running === false ? ' · left not running' : '') + (pending(c.client_id) ? ' · <span class="warn">not synced</span>' : '') +
        '</span><button class="lnk" data-act="edit-check" data-key="' + esc(c.client_id) + '">Edit</button></li>' })))
      .sort((a, b) => b.at.localeCompare(a.at)).map(r => r.html).join('');
    const status = !s.date ? null : !info.running
      ? ['Status', '<span class="warn">Not running</span> since ' + esc(fmtDate(info.endedOn))]
      : lc ? ['Last check', whenCell(lc.date) + '<br>' + checkWhat(lc)]
        : ['Last check', '<span class="muted">Never checked</span>'];
    return '<div class="pop"><div class="pop-head">' + badge('CAM', '#18262b') + '<h3>' + esc(stationName(s)) + '</h3>' + idPill(s, '#') + '</div>' +
      '<div class="pop-name">Camera station</div>' + dl([
        ['Set up', s.date ? whenCell(s.date) : '<span class="muted">Date not set</span>'],
        status,
        s.date ? ['Camera-days', days + (info.down ? ' <span class="muted">(' + info.down + ' day' + (info.down === 1 ? '' : 's') + ' down)</span>' : '') +
          (info.estimated ? ' <span class="muted">· partly estimated</span>' : '')] : null,
        ['Detections', all.length ? all.length + (shown.length !== all.length ? ' <span class="muted">(' + shown.length + ' match your filters)</span>' : '') : '<span class="muted">None yet</span>'],
        last ? ['Last wolves', whenCell(last.date, last.time)] : null,
        rate ? ['Rate', rate + ' per 100 camera-days'] : null,
        s.notes ? ['Notes', esc(s.notes)] : null,
        ['Location', s.lat.toFixed(5) + ', ' + s.lon.toFixed(5)],
        s.inArea === false && area() ? ['Area', '<span class="warn">Outside the study area</span>'] : null,
      ]) + (rows ? '<ul class="dets">' + rows + '</ul>' : '') +
      '<div class="pop-actions"><button class="btn primary" data-act="log-det" data-key="' + k + '">Log detection</button><button class="btn" data-act="log-check" data-key="' + k + '">Log check</button></div>' +
      '<div class="pop-actions"><button class="btn" data-act="edit-pin" data-key="' + k + '">Edit</button><button class="btn" data-act="move-pin" data-key="' + k + '">Move</button><button class="btn danger" data-act="del-pin" data-key="' + k + '">Delete</button></div></div>';
  }
  function pointPopup(p) {
    if (p.type === 'CAM') return stationPopup(p);
    const place = PLACES.has(p.type);
    const head = place ? (p.type === 'FAV' ? badge('★', '#f0b429') : badge('CAM', '#18262b')) : badge(p.type, pinColor(p));
    const showName = p.name && p.name !== p.type && p.name !== p.label;
    return '<div class="pop"><div class="pop-head">' + head + '<h3>' + esc(p.label) + '</h3>' + idPill(p, '#') + '</div>' +
      '<div class="pop-name">' + (showName ? esc(p.name) : '&nbsp;') + '</div>' + dl([
        [place ? 'Added' : 'Seen', whenCell(p.date, p.time)],
        p.count != null ? ['Count', esc(p.count)] : null,
        p.conf ? ['Confidence', esc(p.conf) + ' ' + esc(CONF_NAME[p.conf] || '')] : null,
        p.notes ? ['Notes', esc(p.notes)] : null,
        p.observer ? ['Logged by', esc(p.observer)] : null,
        ['Location', p.lat.toFixed(5) + ', ' + p.lon.toFixed(5)],
        p.inArea === false && area() ? ['Area', '<span class="warn">Outside the study area</span>'] : null,
        ['Source', esc(srcText(p.src))],
      ]) + '<div class="pop-actions"><button class="btn" data-act="edit-pin" data-key="' + esc(p.key) + '">Edit</button><button class="btn" data-act="move-pin" data-key="' + esc(p.key) + '">Move</button><button class="btn danger" data-act="del-pin" data-key="' + esc(p.key) + '">Delete</button></div></div>';
  }
  const KM_NOTE = { stated: 'as entered', route: 'straight lines between the points', gps: 'from GPS recording' };
  function trackPopup(t) {
    const when = whenCell(t.date) + (t.start || t.end ? '<br>' + esc(fmtTime(t.start)) + (t.end ? ' to ' + esc(fmtTime(t.end)) : '') : '');
    return '<div class="pop"><div class="pop-head"><h3>' + esc(t.name) + '</h3>' + idPill(t, 'O') + '</div><div class="pop-name">Track</div>' + dl([
      ['Walked', when],
      ['Length', t.km ? t.km.toFixed(2) + ' km (' + (t.km * 0.621371).toFixed(2) + ' mi)' + (KM_NOTE[t.kmSource] ? '<br><span class="muted">' + KM_NOTE[t.kmSource] + '</span>' : '') : '<span class="muted">Not logged</span>'],
      t.notes ? ['Notes', esc(t.notes)] : null,
      t.observer ? ['Logged by', esc(t.observer)] : null,
      ['Source', esc(srcText(t.src))],
    ]) + '<div class="pop-actions"><button class="btn" data-act="edit-track" data-key="' + esc(t.key) + '">Edit</button><button class="btn danger" data-act="del-track" data-key="' + esc(t.key) + '">Delete</button></div></div>';
  }
  function icon(p, faded, n, nColor) {
    const f = faded ? ' faded' : '';
    if (p.type === 'FAV') return L.divIcon({ className: 'wm-icon', html: '<div class="place fav' + f + '">&#9733;</div>', iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -14] });
    if (p.type === 'CAM') return L.divIcon({ className: 'wm-icon', html: '<div class="place cam' + f + '">CAM' + (n ? '<span class="cnt" style="background:' + nColor + ';color:' + ink(nColor) + '">' + n + '</span>' : '') + '</div>', iconSize: [32, 20], iconAnchor: [16, 10], popupAnchor: [0, -11] });
    const bg = pinColor(p);
    return L.divIcon({ className: 'wm-icon', html: '<div class="pin' + (p.pending ? ' pending' : p.date ? '' : ' nodate') + f + '" style="background:' + bg + ';color:' + ink(bg) + '">' + esc(p.type) + '</div>', iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -14] });
  }

  // ------------------------------------------------------------ render --
  let P = [], T = [], signPts = [];
  const fade = () => state.view === 'fade';
  let lastAreaKey = '';
  function drawArea() {
    const a = area(), key = a ? a.key : '';
    if (key === lastAreaKey) return;
    lastAreaKey = key; areaLayer.clearLayers();
    if (a && a.poly) L.polygon(a.poly, { color: '#2f6f64', weight: 2, opacity: 0.9, fillColor: '#3f9c8c', fillOpacity: 0.18, interactive: false }).addTo(areaLayer);
    $('areaRow').hidden = !a;
  }
  function drawTracks() {
    trackLayer.clearLayers();
    const shown = T.filter(t => inRange(t.date));
    if (!state.tracks) return shown;
    for (const t of T) {
      if (!t.segments.length) continue;
      const m = inRange(t.date);
      if (!m && !fade()) continue;
      const dash = !t.date ? '7 6' : t.kmSource === 'gps' ? null : '2 7';
      if (!m) { L.polyline(t.segments, { color: '#8a979c', weight: 2.5, opacity: 0.35, dashArray: dash }).bindPopup(() => trackPopup(t)).addTo(trackLayer); continue; }
      const color = state.mode === 'age' ? bucket(t.date).color : '#3b4a50';
      L.polyline(t.segments, { color: '#fff', weight: 7, opacity: 0.7, interactive: false }).addTo(trackLayer);
      L.polyline(t.segments, { color, weight: 3.5, opacity: 0.95, dashArray: dash, lineCap: 'round' }).bindPopup(() => trackPopup(t)).addTo(trackLayer);
    }
    return shown;
  }
  function drawPoints() {
    signLayer.clearLayers(); placeLayer.clearLayers();
    const shown = [], atCam = new Map(); let places = 0;
    for (const p of P) {
      if (PLACES.has(p.type)) continue;
      const m = passes(p);
      if (m) shown.push(p);
      if (p.at) { if (m) atCam.set(p.at.key, (atCam.get(p.at.key) || []).concat(p)); continue; }   // shown as a count on its station
      if (!state.sign || (!m && !fade())) continue;
      const a = ageDays(p.date);
      L.marker([p.lat, p.lon], { icon: icon(p, !m), title: p.name || p.label, riseOnHover: true,
        zIndexOffset: !m ? -8000 : a === null ? 0 : 20000 - Math.min(Math.max(a, 0), 19999) }).bindPopup(() => pointPopup(p)).addTo(signLayer);
    }
    for (const p of P) {
      if (!PLACES.has(p.type)) continue;
      places++;
      const dets = state.sign ? (atCam.get(p.key) || []) : [];
      const m = textHit(p) || dets.length > 0;
      if (!(state.places || dets.length) || (!m && !fade())) continue;
      let color = '';
      if (dets.length) { const newest = dets.reduce((a, b) => (b.date || '') > (a.date || '') ? b : a); color = state.mode === 'age' ? bucket(newest.date).color : TYPE_COLOR.CD; }
      L.marker([p.lat, p.lon], { icon: icon(p, !m, dets.length, color), title: p.name || p.label, zIndexOffset: dets.length ? 21000 : m ? -1000 : -9000 })
        .bindPopup(() => pointPopup(p), { maxWidth: 330 }).addTo(placeLayer);
    }
    $('placeCount').textContent = places || '';
    return shown;
  }
  function renderTypes() {
    const counts = {};
    signPts.forEach(p => { if (passes(p, 'type')) counts[p.type] = (counts[p.type] || 0) + 1; });
    $('types').innerHTML = SIGN_ORDER.map(c => {
      const bg = state.mode === 'type' ? TYPE_COLOR[c] : '#e4e9eb';
      return '<button class="type-row" data-type="' + c + '" aria-pressed="' + state.types[c] + '">' + badge(c, bg) + '<span class="name">' + esc(LABEL[c]) +
        '</span><span class="n">' + (counts[c] || 0) + '</span><span class="tick">' + (state.types[c] ? CHECK : '') + '</span></button>';
    }).join('');
  }
  function renderConf() {
    const counts = {};
    signPts.forEach(p => { if (passes(p, 'conf')) counts[confKey(p)] = (counts[confKey(p)] || 0) + 1; });
    $('conf').innerHTML = CONF_ORDER.map(([k, lab]) => '<button class="chip" data-conf="' + k + '" aria-pressed="' + state.conf[k] + '">' + (k === 'NONE' ? '' : k + ' ') + lab + ' <span class="n">' + (counts[k] || 0) + '</span></button>').join('');
  }
  function renderQuick() {
    const t = todayIso();
    const match = b => b.dataset.days === 'all' ? allDates() : state.to === t && state.from === iso(addDays(todayDate(), -Number(b.dataset.days)));
    document.querySelectorAll('#quick .chip').forEach(b => b.setAttribute('aria-pressed', match(b)));
    $('from').value = state.from; $('to').value = state.to;
  }
  function renderStats(sign, trks) {
    const km = trks.reduce((a, t) => a + (state.areaOnly && area() ? t.kmIn : t.km), 0);
    $('stSign').textContent = sign.length;
    $('stKm').textContent = km.toFixed(1);
    $('stMi').textContent = 'km walked (' + (km * 0.621371).toFixed(1) + ' mi)';
    $('stOut').textContent = new Set(trks.map(t => t.date || t.key)).size;
    const walkSign = sign.filter(p => p.type !== 'CD').length, camDets = sign.filter(p => p.at).length;
    $('stRate').textContent = km > 0 ? (walkSign / km * 10).toFixed(1) : '\u2013';
    $('stCam').textContent = sign.filter(p => p.type === 'CD').length;
    let camDays = 0;   // days each station was actually running, inside the chosen dates
    const today = todayIso();
    P.forEach(s => {
      if (s.type !== 'CAM' || !s.date || !inAreaOk(s)) return;
      camDays += spanDays(cameraSpans(s.date, checksAt(s.key), today).spans, state.from, state.to);
    });
    $('stCamRate').textContent = camDays ? (camDets / camDays * 100).toFixed(1) : '\u2013';
    $('trkCount').textContent = trks.length || '';
  }
  function renderStatus(sign) {
    const pool = signPts.filter(inAreaOk), where = state.areaOnly && area() ? ' in the study area' : '';
    const active = [];
    if (state.q) active.push('search');
    if (!allDates()) active.push('dates');
    if (SIGN_ORDER.some(c => !state.types[c])) active.push('sign type');
    if (CONF_ORDER.some(c => !state.conf[c[0]])) active.push('confidence');
    const list = active.length > 1 ? active.slice(0, -1).join(', ') + ' and ' + active[active.length - 1] : active[0];
    $('status').classList.toggle('on', active.length > 0);
    $('status').textContent = !signPts.length ? 'No sign pins yet.' : active.length
      ? 'Showing ' + sign.length + ' of ' + pool.length + ' sign pins' + where + ', filtered by ' + list + '.'
      : 'Showing all ' + pool.length + ' sign pins' + where + '.';
    const a = area(), out = signPts.filter(p => p.inArea === false).length;
    if (a) $('areaNote').textContent = (out ? out + ' sign pin' + (out === 1 ? ' is' : 's are') + ' outside the ' : 'Every sign pin is inside the ') + a.label;
  }
  // timeline
  const tl = { bins: [], unit: 'day', drag: null };
  function buildBins() {
    tl.bins = [];
    const dates = [...signPts.map(p => p.date), ...T.map(t => t.date)].filter(Boolean).sort();
    if (!dates.length) return;
    const end = new Date(Math.max(toDate(dates[dates.length - 1]), todayDate()));
    const start = new Date(Math.min(toDate(dates[0]), addDays(end, -29)));   // at least 30 days wide, so one day of data isn't one giant bar
    const span = (end - start) / 864e5;
    tl.unit = span <= 45 ? 'day' : span <= 400 ? 'week' : 'month';
    let cur = new Date(start);
    if (tl.unit === 'week') cur = addDays(cur, -((cur.getDay() + 6) % 7));
    if (tl.unit === 'month') cur.setDate(1);
    while (cur <= end) {
      const next = tl.unit === 'day' ? addDays(cur, 1) : tl.unit === 'week' ? addDays(cur, 7) : new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      tl.bins.push({ from: iso(cur), to: iso(addDays(next, -1)) });
      cur = next;
    }
  }
  $('ageKey').innerHTML = AGE.map(b => '<span><i style="background:' + b.color + '"></i>' + b.label + '</span>').join('');
  function renderTimeline() {
    const svg = $('tl'), W = svg.clientWidth || 300, H = svg.clientHeight || 80, axis = 16, top = 4;
    if (!tl.bins.length) { svg.innerHTML = '<text x="0" y="' + (H / 2) + '">Dated sign pins will show here as a timeline.</text>'; $('tlFoot').textContent = ''; return; }
    const counts = tl.bins.map(() => 0); let undated = 0;
    signPts.forEach(p => {
      if (!passes(p, 'date')) return;
      if (!p.date) { undated++; return; }
      const i = tl.bins.findIndex(b => p.date >= b.from && p.date <= b.to); if (i >= 0) counts[i]++;
    });
    const max = Math.max(1, ...counts), n = tl.bins.length, bw = W / n, gap = bw > 8 ? 2 : bw > 3 ? 1 : 0, chartH = H - axis - top;
    const sel = b => (!state.from || b.to >= state.from) && (!state.to || b.from <= state.to);
    let out = '';
    const idx = tl.bins.map((b, i) => sel(b) ? i : -1).filter(i => i >= 0);
    if (idx.length && idx.length < n) out += '<rect x="' + idx[0] * bw + '" y="0" width="' + (idx[idx.length - 1] + 1 - idx[0]) * bw + '" height="' + (H - axis + 2) + '" rx="4" fill="#e4efea"/>';
    out += '<line x1="0" x2="' + W + '" y1="' + (H - axis) + '" y2="' + (H - axis) + '" stroke="#dde4e6"/>';
    tl.bins.forEach((b, i) => {
      const c = counts[i]; if (!c) return;
      const h = Math.max(3, c / max * chartH), x = i * bw + gap / 2, w = Math.max(1, bw - gap);
      out += '<rect x="' + x + '" y="' + (H - axis - h) + '" width="' + w + '" height="' + h + '" rx="' + Math.min(3, w / 3) + '" fill="' + bucket(b.to).color + '" opacity="' + (sel(b) ? 1 : 0.28) + '"><title>' +
        esc(fmtDate(b.from, { month: 'short', day: 'numeric' }) + (b.from !== b.to ? ' to ' + fmtDate(b.to, { month: 'short', day: 'numeric' }) : '')) + ': ' + c + ' sign pin' + (c === 1 ? '' : 's') + '</title></rect>';
    });
    const every = Math.max(1, Math.round(90 / bw)), fmt = tl.unit === 'month' ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' };
    for (let i = 0; i < n; i += every) { if (i * bw > W - 40) break; out += '<text x="' + i * bw + '" y="' + (H - 3) + '">' + esc(fmtDate(tl.bins[i].from, fmt)) + '</text>'; }
    svg.innerHTML = out;
    $('tlFoot').textContent = (allDates() ? 'All dates' : (state.from ? fmtDate(state.from) : 'start') + ' to ' + (state.to ? fmtDate(state.to) : 'today')) +
      '. Drag across the bars to pick dates, double-click to show all' + (undated ? '. ' + undated + ' undated pin' + (undated === 1 ? ' is' : 's are') + ' not shown.' : '.');
  }
  const binAt = e => { const r = $('tl').getBoundingClientRect(); return Math.min(tl.bins.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / (r.width / tl.bins.length)))); };
  let raf = 0;
  const queueRender = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
  const applyDrag = () => { const a = Math.min(tl.drag.a, tl.drag.b), b = Math.max(tl.drag.a, tl.drag.b); state.from = tl.bins[a].from; state.to = tl.bins[b].to > todayIso() ? todayIso() : tl.bins[b].to; };
  $('tl').addEventListener('pointerdown', e => { if (!tl.bins.length) return; $('tl').setPointerCapture(e.pointerId); tl.drag = { a: binAt(e) }; tl.drag.b = tl.drag.a; applyDrag(); queueRender(); });
  $('tl').addEventListener('pointermove', e => { if (!tl.drag) return; tl.drag.b = binAt(e); applyDrag(); queueRender(); });
  $('tl').addEventListener('pointerup', () => { tl.drag = null; });
  $('tl').addEventListener('dblclick', () => { state.from = ''; state.to = ''; render(); });

  let fitted = false;
  function render() {
    P = points(); T = tracks(); signPts = P.filter(p => !PLACES.has(p.type));
    drawArea();
    const trks = drawTracks(), sign = drawPoints();
    buildBins();
    renderTypes(); renderConf(); renderQuick(); renderStats(sign, trks); renderStatus(sign); renderTimeline();
    $('empty').hidden = !!(P.length || T.length) || emptyClosed || mode !== '';
  }
  function fitAll() {
    const ll = [];
    P.forEach(p => ll.push([p.lat, p.lon]));
    T.forEach(t => t.segments.forEach(s => s.forEach(c => ll.push(c))));
    if (!ll.length && area()) area().poly.forEach(c => ll.push(c));
    if (ll.length) map.fitBounds(L.latLngBounds(ll).pad(0.08), { maxZoom: 15 }); else map.setView(TWISP, 11);
  }
  function renderSync() {
    const el = $('sync'), n = outbox.length;
    el.className = 'sync' + (syncing ? ' busy wait' : !navigator.onLine ? ' off' : lastError ? ' err' : n ? ' wait' : '');
    $('syncText').textContent = syncing ? 'Syncing' : !navigator.onLine ? (n ? 'Offline, ' + n + ' waiting' : 'Offline') : lastError ? 'Sync problem' : n ? n + ' waiting' : 'Synced';
    el.title = lastError ? 'Last error: ' + lastError + '. Tap to try again.' : 'Tap to sync now';
  }

  // ------------------------------------------------------------ sheets --
  let sheetOnClose = null;
  function openSheet(html, onOpen, onClose) {
    sheetOnClose = onClose || null;
    $('sheet').innerHTML = html; $('backdrop').hidden = false;
    if (onOpen) onOpen($('sheet'));
  }
  function closeSheet(dismissed) {   // dismissed: the person backed out (Cancel, tap outside, Escape)
    const cb = sheetOnClose; sheetOnClose = null;
    $('backdrop').hidden = true; $('sheet').innerHTML = '';
    if (dismissed && cb) cb();
  }
  $('backdrop').addEventListener('click', e => { if (e.target === $('backdrop')) closeSheet(true); });
  addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('backdrop').hidden) closeSheet(true); else if (mode && mode !== 'record') cancelMode(); } });

  // pin form
  function pinForm(row) {
    const isNew = !row.client_id;
    let type = row.type || 'TR', conf = row.conf || '';
    const a = area(), inA = inside(a && a.poly, row.lat, row.lon);
    const st = row.station ? db.pins.find(r => r.client_id === row.station && !r.deleted_at) : null;   // logging at a camera station
    const title = st ? (isNew ? 'Log detection' : 'Edit detection' + (row.id ? ' #' + row.id : '')) : isNew ? 'New pin' : 'Edit pin' + (row.id ? ' #' + row.id : '');
    openSheet(
      '<h2>' + title + '</h2>' +
      '<div class="sub">' + (st ? 'At ' + esc(st.name || 'camera station') : row.lat.toFixed(5) + ', ' + row.lon.toFixed(5) + (a ? (inA ? ' · inside the study area' : ' · outside the study area') : '')) + '</div>' +
      '<div' + (st ? ' hidden' : '') + '><span class="label">What did you find?</span></div><div class="tgrid" id="f-type"' + (st ? ' hidden' : '') + '>' + TYPES.map(t => '<button type="button" class="tbtn" data-t="' + t[0] + '" aria-pressed="' + (t[0] === type) + '">' + badge(t[0] === 'FAV' ? '★' : t[0], t[2]) + esc(t[1]) + '</button>').join('') + '</div>' +
      '<div id="f-countwrap"><span class="label">How many wolves?</span><div class="stepper"><button type="button" id="f-minus" aria-label="Fewer">−</button><input id="f-count" inputmode="numeric" type="number" min="0" value="' + (row.count != null ? row.count : '') + '" placeholder="?"><button type="button" id="f-plus" aria-label="More">+</button></div></div>' +
      '<div id="f-confwrap"><span class="label">Confidence</span><div class="chips" id="f-conf">' + [['C1', 'C1 Confirmed'], ['C2', 'C2 Probable'], ['C3', 'C3 Possible'], ['', 'Not rated']].map(c => '<button type="button" class="chip" data-c="' + c[0] + '" aria-pressed="' + (c[0] === conf) + '">' + c[1] + '</button>').join('') + '</div></div>' +
      '<div class="two"><div><label class="label" for="f-date" id="f-datelab">Date</label><input type="date" id="f-date" value="' + esc(row.date || todayIso()) + '"></div><div><label class="label" for="f-time">Time</label><input type="time" id="f-time" value="' + esc(row.time != null ? row.time : isNew ? nowTime() : '') + '"></div></div>' +
      '<div' + (st ? ' hidden' : '') + '><label class="label" for="f-name">Name <span style="color:var(--muted)">(optional, like CAM03 or "glassing knob")</span></label><input type="text" id="f-name" value="' + esc(row.name || '') + '"></div>' +
      '<label class="label" for="f-notes">Notes</label><textarea id="f-notes" placeholder="' + (st ? 'Photo or video file, direction of travel, coat colors…' : 'Direction, track width, prey, coat colors…') + '">' + esc(row.notes || '') + '</textarea>' +
      '<label class="label" for="f-obs">Logged by</label><input type="text" id="f-obs" value="' + esc(row.observer || observer) + '">' +
      '<div class="actions">' + (st && !isNew ? '<button type="button" class="btn danger" id="f-del">Delete</button>' : '') + '<button type="button" class="btn" id="f-cancel">Cancel</button>' + (st && isNew ? '<button type="button" class="btn" id="f-again">Save, log another</button>' : '') +
        '<button type="button" class="btn primary" id="f-save">' + (!isNew ? 'Save changes' : st ? 'Save' : 'Save pin') + '</button></div>',
      s => {
        const syncType = () => {
          s.querySelectorAll('#f-type .tbtn').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === type));
          $('f-countwrap').hidden = PLACES.has(type); $('f-confwrap').hidden = PLACES.has(type);
          $('f-datelab').textContent = type === 'CAM' ? 'Date set up' : 'Date';
          $('f-name').placeholder = type === 'CAM' ? 'CAM01' : '';
        };
        syncType();
        $('f-type').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { type = b.dataset.t; syncType(); } });
        $('f-conf').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; conf = b.dataset.c; s.querySelectorAll('#f-conf .chip').forEach(x => x.setAttribute('aria-pressed', x === b)); });
        $('f-minus').onclick = () => { const v = parseInt($('f-count').value, 10); $('f-count').value = isNaN(v) || v <= 1 ? '' : v - 1; };
        $('f-plus').onclick = () => { const v = parseInt($('f-count').value, 10); $('f-count').value = isNaN(v) ? 1 : v + 1; };
        $('f-cancel').onclick = () => closeSheet(true);
        const submit = again => {
          const cnt = parseInt($('f-count').value, 10), obs = $('f-obs').value.trim();
          if (obs) { observer = obs; store.set('wolfmap.observer', obs); }
          const out = {
            client_id: row.client_id || uuid(), type, lat: st ? st.lat : row.lat, lon: st ? st.lon : row.lon,
            count: PLACES.has(type) || isNaN(cnt) ? null : cnt, conf: PLACES.has(type) ? '' : conf,
            date: $('f-date').value || null, time: $('f-time').value || null,
            name: st ? null : $('f-name').value.trim() || null, notes: $('f-notes').value.trim() || null,
            observer: obs || null, source: row.source || 'app', station: st ? st.client_id : null, deleted_at: null,
          };
          closeSheet(false);
          if (mode === 'pin' || mode === 'move') cancelMode(true);
          save('pins', out, st ? (isNew ? 'Detection logged at ' + (st.name || 'the station') : 'Detection updated') : isNew ? (LABEL[type] || 'Pin') + ' pin saved' : 'Pin updated');
          if (st) nearbyVisitCheck(out);
          if (again) pinForm({ type: 'CD', station: st.client_id, lat: st.lat, lon: st.lon, conf: out.conf, date: out.date, time: '' });
        };
        $('f-save').onclick = () => submit(false);
        if ($('f-again')) $('f-again').onclick = () => submit(true);
        if ($('f-del')) $('f-del').onclick = () => { closeSheet(false); deletePin(row.client_id); };
      },
      () => { if (mode === 'pin') cancelMode(); });   // backed out of a new pin: leave pin mode (a recording keeps going)
  }

  // camera check form
  function checkForm(row) {
    const st = db.pins.find(r => r.client_id === row.station && !r.deleted_at);
    if (!st) return;
    const isNew = !row.client_id;
    let status = row.status || 'working', left = row.left_running !== false, issue = row.issue || '';
    const prev = checksAt(st.client_id).filter(c => c.client_id !== row.client_id && c.date && c.date <= (row.date || todayIso()))
      .sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')))[0];
    const since = prev ? 'your last check on ' + fmtDate(prev.date) : st.date ? 'set-up on ' + fmtDate(st.date) : 'the last visit';
    const chip = (grp, val, on, text) => '<button type="button" class="chip" data-' + grp + '="' + val + '" aria-pressed="' + on + '">' + text + '</button>';
    openSheet(
      '<h2>' + (isNew ? 'Camera check' : 'Edit check' + (row.id ? ' K' + row.id : '')) + '</h2>' +
      '<div class="sub">At ' + esc(st.name || 'camera station') + '. Log every visit, even when nothing is wrong: it keeps the camera-days honest.</div>' +
      '<div class="two"><div><label class="label" for="k-date">Date</label><input type="date" id="k-date" value="' + esc(row.date || todayIso()) + '"></div>' +
        '<div><label class="label" for="k-time">Time</label><input type="time" id="k-time" value="' + esc(row.time != null ? row.time : isNew ? nowTime() : '') + '"></div></div>' +
      '<span class="label">How was the camera when you got there?</span><div class="chips" id="k-status">' +
        chip('s', 'working', status === 'working', 'Working') + chip('s', 'down', status === 'down', 'Not working') + '</div>' +
      '<div id="k-downwrap">' +
        '<label class="label" for="k-lastgood">Date of the last good photo</label><input type="date" id="k-lastgood" value="' + esc(row.last_good || '') + '">' +
        '<div class="note">Check the timestamp on the last usable photo. No photos since ' + esc(since) + '? Use that date. Leave it blank only if you can\'t tell; the app then estimates.</div>' +
        '<span class="label">What went wrong?</span><div class="chips" id="k-issue">' + ISSUES.map(i => chip('i', i[0], i[0] === issue, esc(i[1]))).join('') + '</div>' +
      '</div>' +
      '<span class="label">When you left</span><div class="chips" id="k-left">' +
        chip('l', '1', left, 'Running') + chip('l', '0', !left, 'Not running (pulled or still broken)') + '</div>' +
      '<label class="label" for="k-notes">Notes</label><textarea id="k-notes" placeholder="Battery %, card swapped, photos on the card, aim changed…">' + esc(row.notes || '') + '</textarea>' +
      '<label class="label" for="k-obs">Logged by</label><input type="text" id="k-obs" value="' + esc(row.observer || observer) + '">' +
      '<div class="actions">' + (!isNew ? '<button type="button" class="btn danger" id="k-del">Delete</button>' : '') + '<button type="button" class="btn" id="k-cancel">Cancel</button>' +
        '<button type="button" class="btn primary" id="k-save">' + (isNew ? 'Save check' : 'Save changes') + '</button></div>',
      s => {
        const sync = () => {
          s.querySelectorAll('#k-status .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === status));
          s.querySelectorAll('#k-issue .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.i === issue));
          s.querySelectorAll('#k-left .chip').forEach(b => b.setAttribute('aria-pressed', (b.dataset.l === '1') === left));
          $('k-downwrap').hidden = status !== 'down';
        };
        sync();
        $('k-status').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { status = b.dataset.s; sync(); } });
        $('k-issue').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { issue = issue === b.dataset.i ? '' : b.dataset.i; sync(); } });
        $('k-left').addEventListener('click', e => { const b = e.target.closest('[data-l]'); if (b) { left = b.dataset.l === '1'; sync(); } });
        $('k-cancel').onclick = () => closeSheet(true);
        if ($('k-del')) $('k-del').onclick = () => { closeSheet(false); deleteCheck(row.client_id); };
        $('k-save').onclick = () => {
          const date = $('k-date').value, lastGood = status === 'down' ? $('k-lastgood').value : '', obs = $('k-obs').value.trim();
          if (!date) { toast('Add the date of the check.'); return; }
          if (st.date && date < st.date) { toast('That date is before the station was set up (' + fmtDate(st.date) + ').'); return; }
          if (lastGood && lastGood > date) { toast('The last good photo can\'t be after the check.'); return; }
          if (obs) { observer = obs; store.set('wolfmap.observer', obs); }
          const out = {
            client_id: row.client_id || uuid(), station: st.client_id, date, time: $('k-time').value || null,
            status, last_good: lastGood || null, issue: status === 'down' ? issue || null : null, left_running: left,
            notes: $('k-notes').value.trim() || null, observer: obs || null, source: row.source || 'app', deleted_at: null,
          };
          closeSheet(false);
          save('camera_checks', out, isNew ? 'Check logged at ' + (st.name || 'the station') : 'Check updated');
        };
      });
  }

  // track form
  function trackForm(row, origin) {   // origin: 'rec' | 'draw' | 'edit'
    const isNew = !row.client_id, km0 = row.km != null ? +(+row.km).toFixed(2) : '';
    openSheet(
      '<h2>' + (isNew ? 'Save track' : 'Edit track' + (row.id ? ' O' + row.id : '')) + '</h2>' +
      '<div class="sub">' + ((row.route || []).length) + ' points' + (row.km_source === 'gps' ? ', recorded with GPS' : row.km_source === 'route' ? ', drawn on the map' : '') + '</div>' +
      '<label class="label" for="t-name">Name</label><input type="text" id="t-name" value="' + esc(row.name || '') + '" placeholder="Lookout Rd walk">' +
      '<div class="two"><div><label class="label" for="t-date">Date</label><input type="date" id="t-date" value="' + esc(row.date || todayIso()) + '"></div><div><label class="label" for="t-km">Distance (km)</label><input type="number" step="0.01" min="0" inputmode="decimal" id="t-km" value="' + km0 + '"></div></div>' +
      '<div class="two"><div><label class="label" for="t-start">Start</label><input type="time" id="t-start" value="' + esc(row.start_time || '') + '"></div><div><label class="label" for="t-end">End</label><input type="time" id="t-end" value="' + esc(row.end_time || '') + '"></div></div>' +
      '<label class="label" for="t-notes">Notes</label><textarea id="t-notes" placeholder="Snow conditions, days since snowfall, what you checked…">' + esc(row.notes || '') + '</textarea>' +
      '<label class="label" for="t-obs">Logged by</label><input type="text" id="t-obs" value="' + esc(row.observer || observer) + '">' +
      '<div class="actions"><button type="button" class="btn" id="t-cancel">' + (isNew ? 'Discard' : 'Cancel') + '</button><button type="button" class="btn primary" id="t-save">Save track</button></div>',
      () => {
        $('t-cancel').onclick = () => {
          if (!isNew) { closeSheet(true); return; }
          if (row.route && row.route.length > 1 && !confirmDiscard()) return;
          closeSheet(false);
          if (origin === 'rec') clearRecording();
          cancelMode();
        };
        $('t-save').onclick = () => {
          const kmVal = parseFloat($('t-km').value), obs = $('t-obs').value.trim();
          if (obs) { observer = obs; store.set('wolfmap.observer', obs); }
          const changedKm = !isNaN(kmVal) && km0 !== '' && Math.abs(kmVal - km0) > 0.005;
          const out = {
            client_id: row.client_id || uuid(), route: row.route || [], date: $('t-date').value || null,
            start_time: $('t-start').value || null, end_time: $('t-end').value || null,
            km: isNaN(kmVal) ? null : kmVal, km_source: isNaN(kmVal) ? null : (changedKm || km0 === '' ? 'stated' : (row.km_source || 'stated')),
            name: $('t-name').value.trim() || 'Track ' + fmtDate($('t-date').value || todayIso(), { month: 'short', day: 'numeric' }),
            notes: $('t-notes').value.trim() || null, observer: obs || null, source: row.source || 'app', deleted_at: null,
          };
          closeSheet(false);
          if (origin === 'rec') clearRecording();
          if (origin === 'rec' || origin === 'draw') cancelMode(true);
          save('outings', out, isNew ? 'Track saved' : 'Track updated');
        };
      },
      () => { if (origin === 'rec' && rec) { startWatch(); renderModeCard(); } });   // backed out of saving: keep recording
  }
  let discardArmed = 0;
  function confirmDiscard() {   // no confirm() in some browsers: tap twice instead
    if (Date.now() - discardArmed < 4000) return true;
    discardArmed = Date.now(); toast('Tap Discard again to throw this track away.'); return false;
  }

  // ------------------------------------------------------------ modes --
  let mode = '', modeKey = null, emptyClosed = false;
  const drawPts = [];
  let drawLine = null;
  function setMode(m, key) {
    mode = m; modeKey = key || null;
    $('crosshair').hidden = !(m === 'pin' || m === 'move');
    $('empty').hidden = true;
    closePanel();
    renderModeCard();
  }
  function cancelMode(silent) {
    if (mode === 'draw') { drawPts.length = 0; if (drawLine) { toolLayer.removeLayer(drawLine); drawLine = null; } }
    mode = ''; modeKey = null;
    $('crosshair').hidden = true; $('modecard').hidden = true;
    if (!silent) render();
  }
  function renderModeCard() {   // rebuilds buttons only when the layout changes, so taps aren't lost mid-update
    const c = $('modecard');
    if (!mode) { c.hidden = true; c.dataset.sig = ''; return; }
    c.hidden = false;
    const put = (sig, html) => { if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = html; } };
    if (mode === 'pin' || mode === 'move') {
      put(mode, '<p>' + (mode === 'pin' ? 'Put the crosshair on the spot by moving the map, or tap the map where it goes.' : 'Move the map so the crosshair is on the new spot, or tap the map there.') + '</p>' +
        '<div class="row"><button class="btn" data-act="gps-here">Use my GPS</button><button class="btn" data-act="cancel-mode">Cancel</button><button class="btn primary" data-act="place-here">' + (mode === 'pin' ? 'Place pin here' : 'Move here') + '</button></div>');
    } else if (mode === 'draw') {
      put('draw', '<p><span class="big" id="drawKm"></span> &nbsp;<span id="drawN"></span></p><p>Tap the map along your route.</p>' +
        '<div class="row"><button class="btn" data-act="draw-undo" id="drawUndo">Undo point</button><button class="btn" data-act="cancel-mode">Cancel</button><button class="btn primary" data-act="draw-finish" id="drawFinish">Finish</button></div>');
      $('drawKm').textContent = routeKm(drawPts).toFixed(2) + ' km';
      $('drawN').textContent = drawPts.length + ' point' + (drawPts.length === 1 ? '' : 's');
      $('drawUndo').disabled = !drawPts.length; $('drawFinish').disabled = drawPts.length < 2;
    } else if (mode === 'record') {
      const r = rec || { points: [] }, paused = !!r.paused;
      put('record:' + paused, '<p><span class="rec-dot"' + (paused ? ' style="animation:none;background:#8a979c"' : '') + '></span><b>' + (paused ? 'Paused' : 'Recording') + '</b> &nbsp;<span class="big" id="recKm"></span> &nbsp;<span id="recTime"></span></p>' +
        '<p style="font-size:13px"><span id="recGps"></span> Keep this screen on; iPhones stop sharing GPS with web apps when the screen locks.</p>' +
        '<div class="row"><button class="btn" data-act="rec-pause">' + (paused ? 'Resume' : 'Pause') + '</button><button class="btn" data-act="rec-pin">Add pin here</button><button class="btn primary" data-act="rec-stop">Stop and save</button></div>');
      const secs = r.startedAt ? Math.max(0, Math.floor(((paused ? r.pausedAt : Date.now()) - r.startedAt - (r.pausedMs || 0)) / 1000)) : 0;
      $('recKm').textContent = routeKm(r.points).toFixed(2) + ' km';
      $('recTime').textContent = Math.floor(secs / 3600) + ':' + pad(Math.floor(secs % 3600 / 60)) + ':' + pad(secs % 60);
      $('recGps').textContent = recAccuracy ? 'GPS accuracy ±' + Math.round(recAccuracy) + ' m.' : 'Waiting for GPS…';
    }
  }
  function placeAt(ll) {
    if (mode === 'pin') { pinForm({ lat: ll.lat, lon: ll.lng }); }
    else if (mode === 'move') {
      const row = db.pins.find(r => r.client_id === modeKey); cancelMode(true);
      if (!row) return;
      const dets = row.type === 'CAM' ? db.pins.filter(r => r.station === row.client_id && !r.deleted_at) : [];
      dets.forEach(r => save('pins', { client_id: r.client_id, lat: ll.lat, lon: ll.lng }));
      save('pins', { client_id: row.client_id, lat: ll.lat, lon: ll.lng }, dets.length ? 'Station and its ' + dets.length + ' detection' + (dets.length === 1 ? '' : 's') + ' moved' : 'Pin moved');
    }
  }
  map.on('click', e => {
    if (mode === 'pin' || mode === 'move') placeAt(e.latlng);
    else if (mode === 'draw') { drawPts.push([e.latlng.lat, e.latlng.lng]); updateDraw(); }
    else if (window.innerWidth <= 860) coordBox.textContent = e.latlng.lat.toFixed(5) + ', ' + e.latlng.lng.toFixed(5);
  });
  map.on('contextmenu', e => {
    const txt = e.latlng.lat.toFixed(6) + ', ' + e.latlng.lng.toFixed(6);
    L.popup().setLatLng(e.latlng).setContent('<div class="pop"><div class="pop-head"><h3>' + txt + '</h3></div><div class="pop-name">Latitude, longitude</div><div class="pop-actions"><button class="btn" data-act="copy" data-text="' + txt + '">Copy</button><button class="btn primary" data-act="pin-at" data-lat="' + e.latlng.lat + '" data-lon="' + e.latlng.lng + '">Add pin here</button></div></div>').openOn(map);
  });
  function updateDraw() {
    if (!drawLine) drawLine = L.polyline([], { color: '#d93a2b', weight: 3.5, dashArray: '2 7', lineCap: 'round' }).addTo(toolLayer);
    drawLine.setLatLngs(drawPts); renderModeCard();
  }

  // GPS recording (kept in storage so a reload or crash doesn't lose it)
  let rec = store.get('wolfmap.recording', null), watchId = null, recAccuracy = 0, recLine = null, wakeLock = null, tick = 0;
  const persistRec = () => store.set('wolfmap.recording', rec);
  async function keepAwake() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* not allowed */ } }
  function startWatch() {
    if (!navigator.geolocation) { toast("This device can't share its location."); return; }
    watchId = navigator.geolocation.watchPosition(onPos, err => { recAccuracy = 0; if (err.code === 1) toast('Location is off for this app. Allow it in Settings to record.'); renderModeCard(); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    keepAwake();
    clearInterval(tick); tick = setInterval(() => { if (mode === 'record') renderModeCard(); }, 1000);
  }
  function onPos(pos) {
    recAccuracy = pos.coords.accuracy;
    if (!rec || rec.paused) { renderModeCard(); return; }
    const pt = [+pos.coords.latitude.toFixed(6), +pos.coords.longitude.toFixed(6)];
    const last = rec.points[rec.points.length - 1];
    if (pos.coords.accuracy <= 60 && (!last || haversine(last, pt) >= 5)) {
      rec.points.push(pt); persistRec();
      if (!recLine) recLine = L.polyline([], { color: '#d93a2b', weight: 4, lineCap: 'round' }).addTo(toolLayer);
      recLine.setLatLngs(rec.points);
      if (rec.points.length === 1) map.setView(pt, Math.max(map.getZoom(), 15));
    }
    renderModeCard();
  }
  function startRecording() {
    rec = { client_id: uuid(), startedAt: Date.now(), startTime: nowTime(), date: todayIso(), points: [], paused: false, pausedMs: 0 };
    persistRec(); setMode('record'); startWatch();
  }
  function stopWatch() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; clearInterval(tick); if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
  function clearRecording() { stopWatch(); rec = null; store.del('wolfmap.recording'); if (recLine) { toolLayer.removeLayer(recLine); recLine = null; } }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (mode === 'record') keepAwake(); if (session) { flush(); pullSoon(); } } });

  // ------------------------------------------------------------ actions --
  function trackChooser() {
    openSheet('<h2>Add a track</h2><div class="sub">Log the route you walked. Zero-sign walks count too.</div>' +
      '<div style="display:grid;gap:10px;margin-top:14px">' +
      '<button class="btn primary wide" style="height:52px" data-act="rec-start">Record my walk with GPS</button>' +
      '<button class="btn wide" style="height:52px" data-act="draw-start">Draw it on the map</button>' +
      '<button class="btn wide" style="height:44px" data-act="close-sheet">Cancel</button></div>' +
      '<p class="note">Recording needs the screen to stay on. Drawing is best for walks you already did.</p>');
  }
  function deletePin(key) {
    const row = db.pins.find(r => r.client_id === key); if (!row) return;
    map.closePopup();
    const keys = [key].concat(row.type === 'CAM' ? db.pins.filter(r => r.station === key && !r.deleted_at).map(r => r.client_id) : []);
    const chk = row.type === 'CAM' ? checksAt(key).map(c => c.client_id) : [];
    const now = new Date().toISOString();
    keys.forEach(k => save('pins', { client_id: k, deleted_at: now }));
    chk.forEach(k => save('camera_checks', { client_id: k, deleted_at: now }));
    const nd = keys.length - 1, parts = [];
    if (nd) parts.push(nd + ' detection' + (nd === 1 ? '' : 's'));
    if (chk.length) parts.push(chk.length + ' check' + (chk.length === 1 ? '' : 's'));
    const what = parts.length ? 'Station and its ' + parts.join(' and ') + ' deleted' : row.station ? 'Detection deleted' : 'Pin deleted';
    toast(what, 'Undo', () => {
      keys.forEach(k => save('pins', { client_id: k, deleted_at: null }));
      chk.forEach(k => save('camera_checks', { client_id: k, deleted_at: null }));
      toast('Restored');
    }, 9000);
  }
  function deleteCheck(key) {
    map.closePopup();
    save('camera_checks', { client_id: key, deleted_at: new Date().toISOString() });
    toast('Check deleted', 'Undo', () => save('camera_checks', { client_id: key, deleted_at: null }, 'Check restored'), 7000);
  }
  // Camera studies usually treat photos less than 30 minutes apart as one visit
  function nearbyVisitCheck(d) {
    if (!d.date || !d.time) return;
    const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const close = db.pins.some(r => r.station === d.station && r.client_id !== d.client_id && !r.deleted_at && r.date === d.date && r.time && Math.abs(mins(r.time) - mins(d.time)) < 30);
    if (close) toast('Another detection here is less than 30 minutes apart. Camera studies usually count that as the same visit.', null, null, 8000);
  }
  function deleteTrack(key) {
    map.closePopup();
    save('outings', { client_id: key, deleted_at: new Date().toISOString() });
    toast('Track deleted', 'Undo', () => save('outings', { client_id: key, deleted_at: null }, 'Track restored'), 7000);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const k = b.dataset.key, act = b.dataset.act;
    if (act === 'edit-pin') { map.closePopup(); const r = db.pins.find(x => x.client_id === k); if (r) pinForm(r); }
    else if (act === 'move-pin') { map.closePopup(); const r = db.pins.find(x => x.client_id === k); if (r) { map.panTo([r.lat, r.lon]); setMode('move', k); } }
    else if (act === 'del-pin') deletePin(k);
    else if (act === 'log-det') { map.closePopup(); const s = db.pins.find(x => x.client_id === k); if (s) pinForm({ type: 'CD', station: k, lat: s.lat, lon: s.lon, conf: 'C1', time: '' }); }
    else if (act === 'log-check') {
      if (!checksReady) { toast('Camera checks need the v1.2 database update first. Andrew: run the v1.2 SQL in Supabase.', null, null, 8000); return; }
      map.closePopup(); checkForm({ station: k });
    }
    else if (act === 'edit-check') { map.closePopup(); const c = db.camera_checks.find(x => x.client_id === k); if (c) checkForm(c); }
    else if (act === 'exp-backup') exportBackup();
    else if (act === 'exp-geojson') exportGeojson();
    else if (act === 'exp-csv') exportCsv();
    else if (act === 'edit-track') { map.closePopup(); const r = db.outings.find(x => x.client_id === k); if (r) trackForm(r, 'edit'); }
    else if (act === 'del-track') deleteTrack(k);
    else if (act === 'place-here') placeAt(map.getCenter());
    else if (act === 'gps-here') locate(true);
    else if (act === 'cancel-mode') cancelMode();
    else if (act === 'draw-start') { closeSheet(false); drawPts.length = 0; setMode('draw'); updateDraw(); }
    else if (act === 'draw-undo') { drawPts.pop(); updateDraw(); }
    else if (act === 'draw-finish') trackForm({ route: drawPts.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]), km: +routeKm(drawPts).toFixed(2), km_source: 'route', date: todayIso() }, 'draw');
    else if (act === 'rec-start') { closeSheet(false); startRecording(); }
    else if (act === 'rec-pause') {
      if (!rec) return;
      if (rec.paused) { rec.pausedMs += Date.now() - rec.pausedAt; rec.paused = false; } else { rec.paused = true; rec.pausedAt = Date.now(); }
      persistRec(); renderModeCard();
    }
    else if (act === 'rec-pin') { locate(false, ll => pinForm({ lat: ll[0], lon: ll[1] })); }
    else if (act === 'rec-stop') {
      if (!rec) return;
      stopWatch();
      const pts = rec.points;
      if (rec.paused) { rec.pausedMs += Date.now() - rec.pausedAt; rec.paused = false; }
      trackForm({ route: pts, km: +routeKm(pts).toFixed(2), km_source: 'gps', date: rec.date, start_time: rec.startTime, end_time: nowTime() }, 'rec');
    }
    else if (act === 'rec-resume') { setMode('record'); startWatch(); }
    else if (act === 'rec-discard') { clearRecording(); cancelMode(); }
    else if (act === 'pin-at') { map.closePopup(); pinForm({ lat: +b.dataset.lat, lon: +b.dataset.lon }); }
    else if (act === 'copy') { const t = b.dataset.text; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = t; }); }
    else if (act === 'close-sheet') closeSheet(true);
    else if (act === 'sign-out') { closeSheet(false); signOut(); }
    else if (act === 'sync-now') { closeSheet(false); flush(); pull(); }
  });
  const startPin = () => { emptyClosed = true; setMode('pin'); };
  $('addPinTop').onclick = startPin; $('addPinBar').onclick = startPin; $('emptyAdd').onclick = startPin;
  $('trackTop').onclick = trackChooser; $('trackBar').onclick = trackChooser;
  $('emptyClose').onclick = () => { emptyClosed = true; $('empty').hidden = true; };
  $('fit').onclick = fitAll;
  $('sync').onclick = () => { flush(); pull(); };

  // ------------------------------------------------------------ export + backup --
  /* -- file helpers (pure: tested on their own) -- */
  function csvCell(v) {
    if (v == null) return '';
    let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (typeof v === 'string' && /^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s;   // keep spreadsheets from running it as a formula
    return /[",\r\n]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  const toCsv = (cols, rows) => '\uFEFF' + [cols.join(',')].concat(rows.map(r => cols.map(c => csvCell(r[c])).join(','))).join('\r\n') + '\r\n';
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zipFiles(files, when) {   // [{ name, text }] → Blob of an uncompressed .zip
    const enc = new TextEncoder(), parts = [], central = [], d = when || new Date(); let off = 0;
    const tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, tm, 2], [12, dt, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
        .forEach(([o, v, n]) => n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, tm, 2], [14, dt, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4],
        [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]]
        .forEach(([o, v, n]) => n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
      parts.push(new Uint8Array(h.buffer), name, data); central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const size = central.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, off, 4], [20, 0, 2]]
      .forEach(([o, v, n]) => n === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  }
  /* -- end file helpers -- */

  async function saveFile(name, blob) {   // phones: the share sheet (Save to Files, AirDrop…); computers: a download
    const file = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : null;
    if (file && matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; }
      catch (e) { if (e && e.name === 'AbortError') return false; }   // anything else: fall back to a download
    }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  const stamp = () => todayIso();
  const live = arr => arr.filter(r => !r.deleted_at);
  function stationRows() {
    const pts = points(), today = todayIso();
    return pts.filter(p => p.type === 'CAM').map(s => {
      const cs = cameraSpans(s.date, checksAt(s.key), today), days = spanDays(cs.spans, '', today);
      const outTo = cs.running ? today : cs.endedOn, elapsed = s.date && outTo && outTo >= s.date ? dayDiff(s.date, outTo) + 1 : 0;
      const dets = pts.filter(p => p.station === s.key).length;
      const lc = checksAt(s.key).sort((a, b) => ((b.date || '') + (b.time || '')).localeCompare((a.date || '') + (a.time || '')))[0];
      return { id: s.num, name: s.name, set_up: s.date || null, lat: s.lat, lon: s.lon, in_study_area: s.inArea, detections: dets,
        camera_days: days, days_down: Math.max(0, elapsed - days), detections_per_100_camera_days: days ? +(dets / days * 100).toFixed(2) : null,
        running: s.date ? cs.running : null, not_running_since: cs.endedOn, camera_days_estimated: cs.estimated,
        last_check: lc ? lc.date : null, last_check_status: lc ? lc.status : null, notes: s.notes || null, client_id: s.key };
    });
  }
  function pinRows() {
    const pts = points(), byKey = new Map(pts.map(p => [p.key, p]));
    return pts.map(p => {
      const raw = db.pins.find(r => r.client_id === p.key) || {}, st = p.station ? byKey.get(p.station) : null;
      return { id: p.num, type: p.type, type_name: p.label, date: p.date || null, time: p.time || null, lat: p.lat, lon: p.lon, count: p.count,
        conf: p.conf || null, name: p.name || null, notes: p.notes || null, observer: p.observer || null, source: p.src || null,
        station_id: st ? st.num : null, station_name: st ? st.name || null : null, in_study_area: p.inArea, client_id: p.key,
        station_client_id: p.station, created_at: raw.created_at || null, updated_at: raw.updated_at || null };
    });
  }
  function trackRows() {
    return tracks().map(t => {
      const raw = db.outings.find(r => r.client_id === t.key) || {};
      return { id: t.num, name: t.name, date: t.date || null, start_time: t.start || null, end_time: t.end || null, km: t.km || null,
        km_source: t.kmSource || null, km_in_study_area: area() ? +t.kmIn.toFixed(3) : null, points: (raw.route || []).length,
        notes: t.notes || null, observer: t.observer || null, source: t.src || null, client_id: t.key, created_at: raw.created_at || null, updated_at: raw.updated_at || null };
    });
  }
  function checkRows() {
    const byKey = new Map(db.pins.map(r => [r.client_id, r]));
    return live(db.camera_checks).map(c => {
      const st = byKey.get(c.station) || {};
      return { id: c.id || null, station_id: st.id || null, station_name: st.name || null, date: c.date, time: c.time || null, status: c.status,
        last_good: c.last_good || null, issue: c.issue || null, left_running: c.left_running !== false, notes: c.notes || null,
        observer: c.observer || null, source: c.source || null, client_id: c.client_id, station_client_id: c.station };
    });
  }
  const exportNote = () => toast(outbox.length ? 'Saved. It includes ' + outbox.length + ' change' + (outbox.length === 1 ? '' : 's') + ' that haven\'t uploaded yet.' : 'Saved.');
  async function exportBackup() {
    const body = JSON.stringify({
      app: 'Wolf Map', format: 'wolfmap-backup-1', version: APP_VERSION, exported_at: new Date().toISOString(), exported_by: observer || null,
      unsynced_changes: outbox.length, note: 'Everything in the app, deleted rows included. Exact locations: keep this file private.',
      tables: { pins: db.pins, outings: db.outings, camera_checks: db.camera_checks, settings: db.settings },
    });
    closeSheet(false);
    if (!(await saveFile('wolfmap-backup-' + stamp() + '.json', new Blob([body], { type: 'application/json' })))) return;
    exportNote(); markBackedUp();
  }
  async function exportGeojson() {
    const f = (geometry, props) => ({ type: 'Feature', geometry, properties: props });
    const pt = r => ({ type: 'Point', coordinates: [r.lon, r.lat] });
    const stations = new Map(stationRows().map(s => [s.client_id, s]));
    const camStats = s => s ? { detections: s.detections, camera_days: s.camera_days, days_down: s.days_down,
      detections_per_100_camera_days: s.detections_per_100_camera_days, running: s.running, last_check: s.last_check } : {};
    const layerOf = p => p.type === 'CAM' ? 'camera_station' : p.type === 'FAV' ? 'place' : p.station_client_id ? 'camera_detection' : 'sign';
    const features = pinRows().map(p => f(pt(p), Object.assign({ layer: layerOf(p) }, p, p.type === 'CAM' ? camStats(stations.get(p.client_id)) : {})));
    trackRows().forEach(t => {
      const raw = db.outings.find(r => r.client_id === t.client_id) || {}, route = Array.isArray(raw.route) ? raw.route : [];
      features.push(f(route.length > 1 ? { type: 'LineString', coordinates: route.map(c => [c[1], c[0]]) } : null, Object.assign({ layer: 'track' }, t)));
    });
    checkRows().forEach(c => { const s = stations.get(c.station_client_id); features.push(f(s ? pt(s) : null, Object.assign({ layer: 'camera_check' }, c))); });
    const a = area();
    if (a && a.poly) features.push(f({ type: 'Polygon', coordinates: [a.poly.map(c => [c[1], c[0]]).concat([[a.poly[0][1], a.poly[0][0]]])] }, { layer: 'study_area', label: a.label }));
    const body = JSON.stringify({ type: 'FeatureCollection', name: 'Wolf Map ' + stamp(), features });
    closeSheet(false);
    if (await saveFile('wolfmap-' + stamp() + '.geojson', new Blob([body], { type: 'application/geo+json' }))) exportNote();
  }
  async function exportCsv() {
    const cols = rows => rows.length ? Object.keys(rows[0]) : ['id'];
    const P1 = pinRows(), T1 = trackRows(), K1 = checkRows(), S1 = stationRows();
    const blob = zipFiles([
      { name: 'pins.csv', text: toCsv(cols(P1), P1) },
      { name: 'tracks.csv', text: toCsv(cols(T1), T1) },
      { name: 'camera_checks.csv', text: toCsv(cols(K1), K1) },
      { name: 'camera_stations.csv', text: toCsv(cols(S1), S1) },
      { name: 'README.txt', text: 'Wolf Map export, ' + new Date().toLocaleString() + ', version ' + APP_VERSION + '.\r\n\r\n' +
        'pins.csv: every sign pin, camera station, detection and favorite spot (deleted ones left out).\r\n' +
        'tracks.csv: every outing. The routes themselves are in the GeoJSON export.\r\n' +
        'camera_checks.csv: every camera check-in.\r\n' +
        'camera_stations.csv: one row per station with camera-days, days down and the detection rate.\r\n\r\n' +
        'Exact locations: keep these files private.\r\n' },
    ]);
    closeSheet(false);
    if (await saveFile('wolfmap-csv-' + stamp() + '.zip', blob)) exportNote();
  }
  function lastBackup() {   // the newest of this device's note and the team's shared note
    const a = db.settings && db.settings.last_backup, b = store.get('wolfmap.lastBackup', null);
    return [a, b].filter(x => x && x.at).sort((x, y) => y.at.localeCompare(x.at))[0] || null;
  }
  async function markBackedUp() {
    const v = { at: new Date().toISOString(), by: observer || null };
    store.set('wolfmap.lastBackup', v);
    db.settings = Object.assign({}, db.settings, { last_backup: v }); saveCache();
    if (navigator.onLine && session) { try { await sb.from('settings').upsert({ key: 'last_backup', value: v }); } catch (e) { /* this device still remembers it */ } }
  }
  function backupNag() {   // once a day at most, and only when there's real data
    if (!live(db.pins).length && !live(db.outings).length) return;
    if (store.get('wolfmap.backupNag', '') === todayIso()) return;
    const lb = lastBackup(), days = lb ? Math.floor((Date.now() - Date.parse(lb.at)) / 864e5) : null;
    if (days !== null && days < 7) return;
    store.set('wolfmap.backupNag', todayIso());
    toast(days === null ? 'The field data has never been backed up.' : 'Last backup was ' + days + ' days ago.', 'Back up now', exportBackup, 12000);
  }
  const backupText = () => {
    const lb = lastBackup();
    if (!lb) return '<span style="color:var(--red)">Never backed up.</span>';
    const d = Math.floor((Date.now() - Date.parse(lb.at)) / 864e5);
    return 'Last backup ' + (d === 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago') + (lb.by ? ' by ' + esc(lb.by) : '') + '.' + (d >= 7 ? ' <span style="color:var(--red)">Time for a new one.</span>' : '');
  };

  // menu
  $('menuBtn').onclick = () => {
    const a = area(), raw = a && a.raw;
    openSheet('<h2>Wolf Map</h2><div class="sub">Version ' + APP_VERSION + '. Signed in with the team login.</div>' +
      '<label class="label" for="m-obs">Your name on this device</label><input type="text" id="m-obs" value="' + esc(observer) + '" placeholder="Andrew">' +
      '<span class="label">Study area</span><div>' + (raw && raw.type === 'circle' ? esc(raw.radius_km + ' km circle around ' + raw.center[0].toFixed(5) + ', ' + raw.center[1].toFixed(5)) : raw ? 'Custom outline' : 'Not set') + '</div>' +
      '<span class="label">Sync</span><div>' + (outbox.length ? outbox.length + ' change' + (outbox.length === 1 ? '' : 's') + ' waiting to upload.' : 'Everything is uploaded.') + (lastError ? '<br><span style="color:var(--red)">Last problem: ' + esc(lastError) + '</span>' : '') + '</div>' +
      '<span class="label">Back up and export</span><div>' + backupText() + '</div>' +
      '<div class="exp"><button class="btn primary" data-act="exp-backup">Full backup</button><button class="btn" data-act="exp-geojson">GeoJSON</button><button class="btn" data-act="exp-csv">CSV</button></div>' +
      '<div class="note">Full backup: everything, once a week; keep it in the project folder. GeoJSON: maps and GIS. CSV: spreadsheets (a .zip of tables). ' +
        'Every file has exact locations: never post, upload or share it publicly.</div>' +
      '<span class="label">Install the app</span><div class="note" style="margin-top:0">iPhone: open this page in Safari, tap Share, then <b>Add to Home Screen</b>. Computer: in Chrome, use the install icon in the address bar.</div>' +
      '<div class="actions"><button class="btn" data-act="sign-out">Sign out</button><button class="btn" data-act="sync-now">Sync now</button><button class="btn primary" data-act="close-sheet">Done</button></div>',
      () => { $('m-obs').addEventListener('change', e => { observer = e.target.value.trim(); store.set('wolfmap.observer', observer); }); });
  };

  // ------------------------------------------------------------ panel + filters --
  const closePanel = () => { $('panel').classList.remove('open'); $('filtersBtn').setAttribute('aria-expanded', 'false'); };
  $('filtersBtn').onclick = () => { const o = $('panel').classList.toggle('open'); $('filtersBtn').setAttribute('aria-expanded', o); };
  map.on('movestart', () => { if (window.innerWidth <= 860) closePanel(); });
  document.querySelectorAll('[role=tab]').forEach(t => t.addEventListener('click', () => {
    document.querySelectorAll('[role=tab]').forEach(x => { x.setAttribute('aria-selected', x === t); $(x.getAttribute('aria-controls')).hidden = x !== t; });
    if (t.id === 'tab-stats') renderTimeline();
  }));
  const mq = matchMedia('(max-width: 860px)');
  function placeInsight() {
    const ins = $('insight');
    if (mq.matches) { $('pane-stats').appendChild(ins); }
    else {
      document.querySelector('.main').appendChild(ins);
      if ($('tab-stats').getAttribute('aria-selected') === 'true') $('tab-filters').click();
    }
    renderTimeline(); map.invalidateSize();
  }
  mq.addEventListener ? mq.addEventListener('change', placeInsight) : mq.addListener(placeInsight);
  function segment(id, key) {
    $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state[key] = b.dataset[key]; $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); render(); });
  }
  segment('modeSeg', 'mode'); segment('viewSeg', 'view');
  $('q').addEventListener('input', e => { state.q = e.target.value.trim(); render(); });
  $('quick').addEventListener('click', e => {
    const b = e.target.closest('[data-days]'); if (!b) return;
    if (b.dataset.days === 'all') { state.from = ''; state.to = ''; } else { state.from = iso(addDays(todayDate(), -Number(b.dataset.days))); state.to = todayIso(); }
    render();
  });
  $('from').addEventListener('change', e => { state.from = e.target.value; render(); });
  $('to').addEventListener('change', e => { state.to = e.target.value; render(); });
  $('types').addEventListener('click', e => { const b = e.target.closest('[data-type]'); if (b) { state.types[b.dataset.type] = !state.types[b.dataset.type]; render(); } });
  $('conf').addEventListener('click', e => { const b = e.target.closest('[data-conf]'); if (b) { state.conf[b.dataset.conf] = !state.conf[b.dataset.conf]; render(); } });
  $('typesAll').onclick = () => { SIGN_ORDER.forEach(c => state.types[c] = true); render(); };
  $('typesNone').onclick = () => { SIGN_ORDER.forEach(c => state.types[c] = false); render(); };
  $('resetAll').onclick = () => {
    SIGN_ORDER.forEach(c => state.types[c] = true); CONF_ORDER.forEach(c => state.conf[c[0]] = true);
    state.q = ''; $('q').value = ''; state.from = ''; state.to = ''; render();
  };
  $('areaOnly').checked = state.areaOnly;
  $('areaOnly').addEventListener('change', e => { state.areaOnly = e.target.checked; render(); });
  $('showTracks').addEventListener('change', e => { state.tracks = e.target.checked; render(); });
  $('showSign').addEventListener('change', e => { state.sign = e.target.checked; render(); });
  $('showPlaces').addEventListener('change', e => { state.places = e.target.checked; render(); });
  addEventListener('resize', () => renderTimeline());
  addEventListener('online', () => { flush(); pull(); });
  addEventListener('offline', renderSync);

  // ------------------------------------------------------------ auth + start --
  async function signOut() {
    if (outbox.length && !confirmSignOut()) return;
    try { await sb.auth.signOut(); } catch (e) { /* offline */ }
    session = null; store.del('wolfmap.cache'); store.del('wolfmap.outbox'); store.del('wolfmap.signedin');
    location.reload();
  }
  let signOutArmed = 0;
  function confirmSignOut() {
    if (Date.now() - signOutArmed < 5000) return true;
    signOutArmed = Date.now(); toast(outbox.length + ' change(s) haven\'t uploaded yet. Signing out would lose them. Tap Sign out again to do it anyway.', null, null, 6000);
    return false;
  }
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const pass = $('loginPass').value, name = $('loginName').value.trim();
    $('loginErr').textContent = ''; $('loginBtn').disabled = true; $('loginBtn').textContent = 'Signing in…';
    const { data, error } = await sb.auth.signInWithPassword({ email: CFG.loginEmail, password: pass });
    $('loginBtn').disabled = false; $('loginBtn').textContent = 'Sign in';
    if (error) {
      const m = (error.message || '').toLowerCase();
      $('loginErr').textContent = !navigator.onLine ? 'You need signal to sign in the first time.'
        : m.includes('not confirmed') ? 'The team login isn\'t confirmed yet in Supabase. Andrew needs to confirm it.'
        : m.includes('rate') || error.status === 429 ? 'Too many tries. Wait a minute, then try again.'
        : m.includes('invalid') ? 'That password didn\'t work. Check with Andrew for the current one.'
        : 'Couldn\'t sign in: ' + error.message;
      return;
    }
    if (name) { observer = name; store.set('wolfmap.observer', name); }
    session = data.session; store.set('wolfmap.signedin', true);
    $('login').hidden = true; boot();
  });
  let booted = false;
  function boot() {
    if (booted) return; booted = true;
    render(); fitAll(); renderSync();
    if (rec && rec.points) {   // a recording was interrupted
      mode = 'record'; $('modecard').hidden = false; $('modecard').dataset.sig = 'resume';
      $('modecard').innerHTML = '<p><b>A GPS recording was interrupted</b> (' + routeKm(rec.points).toFixed(2) + ' km so far).</p><div class="row"><button class="btn" data-act="rec-discard">Discard</button><button class="btn primary" data-act="rec-resume">Resume recording</button></div>';
      if (rec.points.length) { recLine = L.polyline(rec.points, { color: '#d93a2b', weight: 4 }).addTo(toolLayer); }
    }
    flush(); pull(); subscribe();
  }
  (async () => {
    placeInsight();
    $('loginUser').value = CFG.loginEmail || '';
    $('loginName').value = observer;
    let s = null;
    try { s = (await sb.auth.getSession()).data.session; } catch (e) { /* offline */ }
    session = s;
    if (s || (!navigator.onLine && store.get('wolfmap.signedin', false))) {
      sb.auth.onAuthStateChange((_ev, ns) => { session = ns; if (ns) { flush(); pullSoon(); } });
      boot();
    } else {
      sb.auth.onAuthStateChange((_ev, ns) => { session = ns; });
      $('login').hidden = false;
      map.setView(TWISP, 11);
    }
  })();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline support unavailable */ });
  }
})();
