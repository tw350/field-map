/* Shared helpers for the Field Ministry Map app (publisher + territory servant pages). */
'use strict';

const FM = {};

FM.STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';
FM.TILE_CACHE = 'fm-mapdata-v1';
FM.BLANK_STYLE = { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eeeae2' } }] };

/* ---------- storage ---------- */
FM.load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
FM.save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
FM.askPersist = () => { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {} };

/* ---------- text ---------- */
FM.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
FM.today = () => { const d = new Date(); return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`; };
FM.isoDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
FM.uid = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- CSV ---------- */
FM.parseCSV = text => {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); if (row.length > 1 || row[0] !== '') rows.push(row); }
  return rows;
};
FM.csvObjects = text => {
  const rows = FM.parseCSV(text); if (!rows.length) return [];
  const h = rows[0].map(s => s.trim());
  return rows.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
};
FM.toCSV = (cols, rows) => {
  const cell = v => { v = v == null ? '' : String(v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '﻿' + [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\r\n') + '\r\n';
};

/* ---------- territory pack <-> link ---------- */
/* A pack: {v, tid, num, cat, catName, boundary:[[lon,lat],...]|null, addresses:[{id,num,st,city,zip,state,name,type,status,notes,lat,lon}]} */
const AF = ['id', 'num', 'st', 'city', 'zip', 'state', 'name', 'type', 'status', 'notes', 'lat', 'lon', 'flag']; // flag: 'dnc' | 'nt' | ''
FM.packCompact = p => ({ v: 1, tid: p.tid, num: p.num, cat: p.cat, cn: p.catName, b: p.boundary, a: p.addresses.map(a => AF.map(k => a[k] == null ? '' : a[k])) });
FM.packExpand = c => ({
  v: 1, tid: c.tid, num: c.num, cat: c.cat, catName: c.cn || c.cat, boundary: c.b || null,
  addresses: c.a.map(r => { const o = {}; AF.forEach((k, i) => o[k] = r[i] == null ? '' : r[i]); o.lat = o.lat === '' ? null : +o.lat; o.lon = o.lon === '' ? null : +o.lon; if (!o.flag) o.flag = FM.flagOf(o); return o; })
});
const b64u = bytes => { let s = ''; bytes.forEach(b => s += String.fromCharCode(b)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); return Uint8Array.from(bin, c => c.charCodeAt(0)); };
async function streamBytes(stream) { return new Uint8Array(await new Response(stream).arrayBuffer()); }
FM.encodePack = async p => {
  const json = new TextEncoder().encode(JSON.stringify(FM.packCompact(p)));
  if (typeof CompressionStream !== 'undefined') {
    const z = await streamBytes(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw')));
    return 'z' + b64u(z);
  }
  return 'j' + b64u(json);
};
FM.decodePack = async s => {
  const kind = s[0], bytes = unb64u(s.slice(1));
  let json = bytes;
  if (kind === 'z') json = await streamBytes(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
  return FM.packExpand(JSON.parse(new TextDecoder().decode(json)));
};
/* A house is marked Do Not Call / No Trespassing by the territory itself (status or note from NW Scheduler, or the territory servant's mark). */
// In this congregation's NW Scheduler: Custom1 = AMISH-PG, Custom2 = No Letter At This Time, Custom3 = No Trespassing.
FM.STATUS_LABEL = { Custom1: 'AMISH-PG', Custom2: 'No Letter At This Time', Custom3: 'No Trespassing' };
FM.statusLabel = st => FM.STATUS_LABEL[String(st || '').replace(/\s+/g, '')] || st;
FM.flagOf = a => /^(dnc|do ?not ?call)$/i.test(String(a.status || '').trim()) ? 'dnc' : (/trespass/i.test(a.notes || '') || /^(custom ?3|no ?trespassing)$/i.test(String(a.status || '').trim())) ? 'nt' : '';
FM.FLAG_LABEL = { dnc: 'DO NOT CALL', nt: 'NO TRESPASSING' };
FM.packKey = p => `${p.cat}-${p.num}`;
FM.packTitle = p => `${p.catName || p.cat} ${p.num}`;

/* ---------- map ---------- */
/* Make labels bigger and easier to read for older eyes. */
FM.scaleText = (map, k) => {
  const scale = v => {
    if (typeof v === 'number') return v * k;
    if (Array.isArray(v) && (v[0] === 'interpolate' || v[0] === 'interpolate-hcl')) { const o = v.slice(); for (let i = 4; i < o.length; i += 2) if (typeof o[i] === 'number') o[i] *= k; return o; }
    if (Array.isArray(v) && v[0] === 'step') { const o = v.slice(); for (let i = 2; i < o.length; i += 2) if (typeof o[i] === 'number') o[i] *= k; return o; }
    if (v && typeof v === 'object' && v.stops) return Object.assign({}, v, { stops: v.stops.map(s => [s[0], typeof s[1] === 'number' ? s[1] * k : s[1]]) });
    return v;
  };
  for (const l of map.getStyle().layers) {
    if (l.type !== 'symbol') continue;
    const ts = map.getLayoutProperty(l.id, 'text-size');
    if (ts != null) try { map.setLayoutProperty(l.id, 'text-size', scale(ts)); } catch (e) {}
  }
};
FM.makeMap = (el, opts = {}) => {
  const map = new maplibregl.Map(Object.assign({
    container: el, style: FM.STYLE_URL, center: [-86.455, 38.552], zoom: 15, maxZoom: 19,
    attributionControl: { compact: true }, canvasContextAttributes: { preserveDrawingBuffer: true },
    dragRotate: false, pitchWithRotate: false, touchPitch: false
  }, opts));
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  let styled = false;
  const fallback = () => { if (styled) return; styled = true; map.setStyle(FM.BLANK_STYLE); };
  map.on('style.load', () => { styled = true; FM.scaleText(map, 1.3); });
  // If the map style can't be reached (no signal, map not saved yet), show a plain background so the house pins still work.
  map.on('error', () => { if (!styled) fallback(); });
  setTimeout(() => { if (!styled) fallback(); }, 12000);
  return map;
};
FM.bounds = (pack, extra = []) => {
  const pts = pack.addresses.filter(a => a.lat != null).map(a => [a.lon, a.lat]).concat(pack.boundary || [], extra);
  if (!pts.length) return null;
  let w = 180, s = 90, e = -180, n = -90;
  for (const [x, y] of pts) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [[w, s], [e, n]];
};
FM.boundaryGeoJSON = b => ({ type: 'FeatureCollection', features: b && b.length > 1 ? [{ type: 'Feature', properties: {}, geometry: b.length > 2 ? { type: 'Polygon', coordinates: [[...b, b[0]]] } : { type: 'LineString', coordinates: b } }] : [] });
/* Gray veil over everything outside the territory, so the territory stands out. */
FM.maskGeoJSON = b => ({ type: 'FeatureCollection', features: b && b.length > 2 ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-179, -85], [179, -85], [179, 85], [-179, 85], [-179, -85]], [...b, b[0]].slice().reverse()] } }] : [] });
FM.addBoundaryLayers = map => {
  if (map.getSource('boundary')) return;
  map.addSource('mask', { type: 'geojson', data: FM.maskGeoJSON(null) });
  map.addSource('boundary', { type: 'geojson', data: FM.boundaryGeoJSON(null) });
  // Drawn under the map's street names, so the boundary never hides a name.
  let before; try { const ls = map.getStyle().layers; let i = ls.length - 1; while (i >= 0 && ls[i].type === 'symbol') i--; before = ls[i + 1] && ls[i + 1].id; } catch (e) {}
  map.addLayer({ id: 'outside-mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#1f2937', 'fill-opacity': 0.28 } }, before);
  map.addLayer({ id: 'boundary-halo', type: 'line', source: 'boundary', paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 } }, before);
  map.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#1d4ed8', 'line-width': 5 } }, before);
};
// How strong the boundary line and the grey outside are, 0 to 1 (so the roads under the line can be read).
FM.setBoundaryStrength = (map, k) => {
  try { map.setPaintProperty('boundary-line', 'line-opacity', 0.15 + 0.85 * k); map.setPaintProperty('boundary-halo', 'line-opacity', 0.9 * k); map.setPaintProperty('outside-mask', 'fill-opacity', 0.28 * k); } catch (e) {}
};
FM.setBoundary = (map, b) => {
  try { map.getSource('boundary') && map.getSource('boundary').setData(FM.boundaryGeoJSON(b)); map.getSource('mask') && map.getSource('mask').setData(FM.maskGeoJSON(b)); } catch (e) {}
};

/* ---------- print look: wider streets, bigger names, a light dashed boundary ---------- */
FM.printLook = map => {
  const saved = [];
  const set = (id, kind, prop, val) => { try { const old = kind === 'p' ? map.getPaintProperty(id, prop) : map.getLayoutProperty(id, prop); saved.push([id, kind, prop, old]); kind === 'p' ? map.setPaintProperty(id, prop, val) : map.setLayoutProperty(id, prop, val); } catch (e) {} };
  const mul = (v, k) => {
    if (typeof v === 'number') return v * k;
    if (Array.isArray(v) && /^interpolate/.test(v[0])) { const o = v.slice(); for (let i = 4; i < o.length; i += 2) if (typeof o[i] === 'number') o[i] *= k; return o; }
    if (v && v.stops) return Object.assign({}, v, { stops: v.stops.map(x => [x[0], typeof x[1] === 'number' ? x[1] * k : x[1]]) });
    return null;
  };
  let layers = []; try { layers = map.getStyle().layers; } catch (e) {}
  for (const l of layers) {
    if (l.type === 'line' && /road|street|highway|transportation|tunnel|bridge/i.test(l.id)) {
      const w = mul(map.getPaintProperty(l.id, 'line-width'), 1.7); if (w != null) set(l.id, 'p', 'line-width', w);
    }
    // The map's own road names are hidden for printing; the printout draws every street name itself.
    if (l.type === 'symbol' && /road|street|highway|transportation/i.test(l.id) && !/shield/i.test(l.id)) set(l.id, 'l', 'visibility', 'none');
  }
  set('boundary-halo', 'p', 'line-opacity', 0);
  set('boundary-line', 'p', 'line-width', 3);
  set('boundary-line', 'p', 'line-dasharray', [3, 1.5]);
  set('outside-mask', 'p', 'fill-opacity', 0.18);
  return () => { for (const [id, kind, prop, old] of saved.reverse()) try { kind === 'p' ? map.setPaintProperty(id, prop, old) : map.setLayoutProperty(id, prop, old); } catch (e) {} };
};

/* ---------- roads along the boundary ----------
   Walks the boundary line and names the road beside each stretch, from the map's road data.
   Returns [{side:'North', names:['State Rd 58', …]}] going clockwise from the north. Needs the map on screen around the boundary. */
FM.boundaryRoads = (map, b, houses) => {
  if (!b || b.length < 3) return [];
  let src; try { const ss = map.getStyle().sources; src = Object.keys(ss).find(k => ss[k].type === 'vector'); } catch (e) {}
  let feats = []; try { if (src) feats = map.querySourceFeatures(src, { sourceLayer: 'transportation_name' }); } catch (e) {}
  const segs = [];
  for (const f of feats) {
    // Route numbers: network US:US = a US highway, US:IN (or another state) = a state road.
    const p = f.properties || {};
    const net = String(p.network || ''), refName = p.ref ? `${/^US:US/i.test(net) ? 'US' : /^US:[A-Z]{2}\b/i.test(net) || /state/i.test(net) ? 'State Rd' : ''} ${p.ref}`.trim() : '';
    const name = p.name || p['name:en'] || p['name:latin'] || refName;
    if (!name) continue;
    const g = f.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const line of lines) { const pts = line.map(c => map.project(c)); for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i], name]); }
  }
  const reach = 16; // within about 16 screen px of the boundary line
  // Country roads the map has no name for: use the territory's own address streets. A street counts for a
  // stretch of the line when its houses lie close to the line and the street runs the same way as the line.
  const streets = {};
  for (const h of houses || []) if (h.lat != null && h.st) { const q = map.project([h.lon, h.lat]); (streets[h.st] = streets[h.st] || []).push(q); }
  const stDir = {};
  for (const [st, ps] of Object.entries(streets)) {
    if (ps.length < 2) continue;
    const mx = ps.reduce((a, q) => a + q.x, 0) / ps.length, my = ps.reduce((a, q) => a + q.y, 0) / ps.length;
    let sxx = 0, syy = 0, sxy = 0; for (const q of ps) { sxx += (q.x - mx) ** 2; syy += (q.y - my) ** 2; sxy += (q.x - mx) * (q.y - my); }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); stDir[st] = [Math.cos(ang), Math.sin(ang)];
  }
  if (!segs.length && !Object.keys(stDir).length) return [];
  const dSeg = (p, a, c) => { const dx = c.x - a.x, dy = c.y - a.y, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  const ring = b.map(c => map.project(c)); ring.push(ring[0]);
  const cx = ring.reduce((s, p) => s + p.x, 0) / ring.length, cy = ring.reduce((s, p) => s + p.y, 0) / ring.length;
  const SIDES = ['North', 'East', 'South', 'West'];
  const samples = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], c = ring[i], n = Math.max(1, Math.round(Math.hypot(c.x - a.x, c.y - a.y) / 12));
    for (let k = 0; k < n; k++) {
      const p = { x: a.x + (c.x - a.x) * k / n, y: a.y + (c.y - a.y) * k / n };
      let best = null, bd = reach;
      const ex = c.x - a.x, ey = c.y - a.y, el = Math.hypot(ex, ey) || 1;
      for (const [s1, s2, name] of segs) {
        const d = dSeg(p, s1, s2); if (d >= bd) continue;
        // Only a road that runs along this stretch of the line counts, not one that just meets or crosses it.
        const sx = s2.x - s1.x, sy = s2.y - s1.y, sl = Math.hypot(sx, sy);
        if (sl > 0 && Math.abs((ex * sx + ey * sy) / (el * sl)) < 0.8) continue;
        bd = d; best = name;
      }
      if (!best) { // nothing named on the map here: the nearest address street that runs along the line
        let hd = 45;
        for (const [st, dir] of Object.entries(stDir)) {
          if (Math.abs((ex * dir[0] + ey * dir[1]) / el) < 0.8) continue;
          for (const q of streets[st]) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < hd) { hd = d; best = st; } }
        }
      }
      const ang = (Math.atan2(cx - p.x, p.y - cy) * 180 / Math.PI + 360 + 180) % 360; // 0 = north, clockwise
      samples.push({ side: SIDES[Math.round(ang / 90) % 4], name: best });
    }
  }
  // Each road is listed once, on the side it runs along the most; brief touches (a crossing road) are left out.
  const counts = {}; samples.forEach(x => { if (x.name) { const c = counts[x.name] = counts[x.name] || {}; c[x.side] = (c[x.side] || 0) + 1; } });
  const home = {}; for (const [name, c] of Object.entries(counts)) { const [side, n] = Object.entries(c).sort((a, z) => z[1] - a[1])[0]; if (n >= 4) home[name] = side; }
  const out = [];
  for (const side of SIDES) {
    const names = []; samples.forEach(x => { if (x.name && home[x.name] === side && !names.includes(x.name)) names.push(x.name); });
    if (names.length) out.push({ side, names });
  }
  return out;
};

/* ---------- street names for the printout ----------
   One label per street, along the street. Names come from the map data; streets it has no name for
   are labelled from the territory's own addresses, centred among their houses. Returns [{name,x,y,angle}] in screen px. */
FM.streetLabels = (map, houses) => {
  const W = map.getCanvas().clientWidth, H = map.getCanvas().clientHeight, inside = p => p.x > 10 && p.y > 10 && p.x < W - 10 && p.y < H - 10;
  const key = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(N|S|E|W|NE|NW|SE|SW|ST|STREET|AVE|AVENUE|RD|ROAD|LN|LANE|DR|DRIVE|CIR|CIRCLE|CT|COURT|ALY|ALLEY|WAY|PL|BLVD|HWY|PIKE)$/.test(w)).join(' ');
  const best = {};
  let src; try { const ss = map.getStyle().sources; src = Object.keys(ss).find(k => ss[k].type === 'vector'); } catch (e) {}
  let feats = []; try { if (src) feats = map.querySourceFeatures(src, { sourceLayer: 'transportation_name' }); } catch (e) {}
  for (const f of feats) {
    const name = f.properties && (f.properties.name || f.properties['name:en'] || f.properties['name:latin']); if (!name) continue;
    const g = f.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const line of lines) {
      const pts = line.map(c => map.project(c)).filter(inside); if (pts.length < 2) continue;
      let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (!best[name] || len > best[name].len) best[name] = { len, pts };
    }
  }
  const out = [], named = new Set();
  for (const [name, b] of Object.entries(best)) {
    if (b.len < 40) continue;
    let half = b.len / 2, i = 1;
    for (; i < b.pts.length; i++) { const d = Math.hypot(b.pts[i].x - b.pts[i - 1].x, b.pts[i].y - b.pts[i - 1].y); if (half <= d) break; half -= d; }
    i = Math.min(i, b.pts.length - 1);
    const a = b.pts[i - 1], c = b.pts[i], d = Math.hypot(c.x - a.x, c.y - a.y) || 1, t = Math.min(1, half / d);
    out.push({ name, x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t, angle: Math.atan2(c.y - a.y, c.x - a.x), len: b.len });
    named.add(key(name));
  }
  // Streets the map has no name for: use the houses on them.
  const byStreet = {};
  for (const h of houses) if (h.lat != null && h.st) (byStreet[h.st] = byStreet[h.st] || []).push(map.project([h.lon, h.lat]));
  for (const [st, pts] of Object.entries(byStreet)) {
    if (named.has(key(st)) || !key(st)) continue;
    const ps = pts.filter(inside); if (!ps.length) continue;
    const mx = ps.reduce((s, p) => s + p.x, 0) / ps.length, my = ps.reduce((s, p) => s + p.y, 0) / ps.length;
    let sxx = 0, syy = 0, sxy = 0; for (const p of ps) { sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; sxy += (p.x - mx) * (p.y - my); }
    const angle = ps.length > 1 ? 0.5 * Math.atan2(2 * sxy, sxx - syy) : 0;
    out.push({ name: st, x: mx, y: my, angle, len: 0 });
    named.add(key(st));
  }
  for (const l of out) { if (l.angle > Math.PI / 2) l.angle -= Math.PI; if (l.angle < -Math.PI / 2) l.angle += Math.PI; }
  return out;
};

/* ---------- house dots with numbers ---------- */
FM.COLORS = { '': '#ffffff', nh: '#f59e0b', talk: '#15803d', rv: '#7e22ce', lit: '#0e7490', dnc: '#b91c1c', nt: '#111827', am: '#8b5e34' };
// Amish homes: NW Scheduler status Custom1 (AMISH-PG), or Amish in the type or language.
FM.isAmish = h => /^custom ?1$/i.test(String(h.status || '').trim()) || /amish/i.test([h.type, h.lang, h.status].join(' '));
FM.labelFont = map => {
  try {
    for (const l of map.getStyle().layers) { const f = l.layout && l.layout['text-font']; if (Array.isArray(f) && f.every(x => typeof x === 'string') && /bold/i.test(f[0])) return f; }
  } catch (e) {}
  return ['Noto Sans Bold'];
};
FM.addHouseLayers = map => {
  if (map.getSource('houses')) return;
  map.addSource('houses', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  // Amish homes are brown until visited; after a visit they keep a thick brown ring.
  const color = ['case', ['all', ['==', ['get', 'am'], 1], ['==', ['get', 'r'], '']], FM.COLORS.am,
    ['match', ['get', 'r'], 'am', FM.COLORS.am, 'nh', FM.COLORS.nh, 'talk', FM.COLORS.talk, 'rv', FM.COLORS.rv, 'lit', FM.COLORS.lit, 'dnc', FM.COLORS.dnc, 'nt', FM.COLORS.nt, '#ffffff']];
  // The map keeps its own street names. Where the map's name for a street disagrees with the territory's
  // addresses (county 911), say Glenview Dr for Leatherwood Creek Est, the map's name is hidden there and
  // the address name is drawn along the street instead.
  map.addSource('st911', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'st911-label', type: 'symbol', source: 'st911', filter: ['==', ['get', 'show'], 1], layout: {
    'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FM.labelFont(map), 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 16, 14, 18, 16],
    'symbol-spacing': 400, 'text-max-angle': 40, 'text-padding': 4 },
    paint: { 'text-color': '#1f2937', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 2 } });
  map.__wrongNames = map.__wrongNames || new Set(); map.__nameFilters = {};
  try { for (const l of map.getStyle().layers) if (l.type === 'symbol' && l['source-layer'] === 'transportation_name' && /name/.test(JSON.stringify(l.layout && l.layout['text-field'] || ''))) map.__nameFilters[l.id] = (l.paint && l.paint['text-opacity']) ?? 1; } catch (e) {}
  if (map.__wrongNames.size) FM.hideWrongNames(map);
  if (!map.__fixHooked) { map.__fixHooked = true; let tm; map.on('idle', () => { clearTimeout(tm); tm = setTimeout(() => FM.fixStreetNames(map), 300); }); }
  // invisible, finger-sized target around each dot
  map.addLayer({ id: 'houses-hit', type: 'circle', source: 'houses', paint: { 'circle-radius': 20, 'circle-opacity': 0, 'circle-stroke-width': 0 } });
  map.addLayer({ id: 'houses-sel', type: 'circle', source: 'houses', filter: ['==', ['get', 'sel'], 1], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 11, 17, 16, 19, 20], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1d4ed8', 'circle-stroke-width': 4 } });
  map.addLayer({ id: 'houses-dot', type: 'circle', source: 'houses', paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, ['case', ['==', ['get', 'warnp'], 1], 6, 4], 15, ['case', ['==', ['get', 'warnp'], 1], 9, 6], 17, ['case', ['==', ['get', 'warnp'], 1], 12, 9], 19, ['case', ['==', ['get', 'warnp'], 1], 15, 12]], 'circle-color': color,
    'circle-stroke-color': ['case', ['==', ['get', 'isNew'], 1], '#1d4ed8', ['all', ['==', ['get', 'am'], 1], ['!=', ['get', 'r'], '']], FM.COLORS.am, '#111827'],
    'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 14, ['case', ['all', ['==', ['get', 'am'], 1], ['!=', ['get', 'r'], '']], 3, 1.5], 17, ['case', ['all', ['==', ['get', 'am'], 1], ['!=', ['get', 'r'], '']], 5, 2.5]] } });
  map.addLayer({ id: 'houses-label', type: 'symbol', source: 'houses', minzoom: 14, layout: {
    'text-field': ['get', 'label'], 'text-font': FM.labelFont(map), 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 12, 16, 15, 18, 19],
    'text-variable-anchor': ['bottom', 'right', 'left', 'top'], 'text-radial-offset': 0.85, 'text-padding': 1, 'symbol-sort-key': ['get', 'order'], 'text-allow-overlap': ['!=', ['get', 'warnp'], 0] },
    paint: { 'text-color': ['match', ['get', 'r'], 'dnc', '#b91c1c', '#111827'], 'text-halo-color': '#ffffff', 'text-halo-width': 2.5 } });
};
/* list: [{id,num,lat,lon,r,isNew}] */
// One line per street (per stretch of it), through its houses in order along the street, for the name label.
FM.streetLines = list => {
  const by = {};
  for (const h of list) if (h.lat != null && h.st) (by[h.st] = by[h.st] || []).push(h);
  const feats = [];
  for (const [st, hs] of Object.entries(by)) {
    if (hs.length < 2) continue;
    const k = Math.cos(hs[0].lat * Math.PI / 180), P = hs.map(h => [h.lon * k, h.lat]);
    const mx = P.reduce((a, p) => a + p[0], 0) / P.length, my = P.reduce((a, p) => a + p[1], 0) / P.length;
    let sxx = 0, syy = 0, sxy = 0; for (const p of P) { sxx += (p[0] - mx) ** 2; syy += (p[1] - my) ** 2; sxy += (p[0] - mx) * (p[1] - my); }
    const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(a), uy = Math.sin(a);
    const order = hs.map((h, i) => ({ h, t: (P[i][0] - mx) * ux + (P[i][1] - my) * uy })).sort((x, y) => x.t - y.t);
    // a gap of more than about 800 m starts a new stretch (the same name in two places)
    let run = [order[0]];
    const flush = () => { if (run.length >= 2) feats.push({ type: 'Feature', properties: { name: st }, geometry: { type: 'LineString', coordinates: run.map(o => [o.h.lon, o.h.lat]) } }); };
    for (let i = 1; i < order.length; i++) { if (order[i].t - order[i - 1].t > 0.0072) { flush(); run = []; } run.push(order[i]); }
    flush();
  }
  return { type: 'FeatureCollection', features: feats };
};
// Street names compared loosely: "N Co Rd 500 W" = "North County Road 500 West".
FM.normSt = x => {
  const W = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW', COUNTY: 'CO', ROAD: 'RD', STREET: 'ST', AVENUE: 'AVE', DRIVE: 'DR', LANE: 'LN', COURT: 'CT', CIRCLE: 'CIR', BOULEVARD: 'BLVD', HIGHWAY: 'HWY', PLACE: 'PL', TRAIL: 'TRL', PARKWAY: 'PKWY', TERRACE: 'TER', ESTATES: 'EST', ESTATE: 'EST', SAINT: 'ST', MOUNT: 'MT', STATE: 'ST', UNITED: '', STATES: '' };
  const SKIP = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'RD', 'ST', 'AVE', 'DR', 'LN', 'CT', 'CIR', 'BLVD', 'HWY', 'PL', 'TRL', 'PKWY', 'TER', 'WAY', 'CO', 'SR', 'US', 'IN', 'OLD']);
  return String(x || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map(w => W[w] !== undefined ? W[w] : w).filter(w => w && !SKIP.has(w));
};
FM.sameStreet = (a, b) => { const x = FM.normSt(a), y = FM.normSt(b); if (!x.length || !y.length) return true; const xs = x.join(' '), ys = y.join(' '); return xs === ys || x.every(w => y.includes(w)) || y.every(w => x.includes(w)); };
// Find streets where the map's name disagrees with the addresses; hide that map name and draw the address name.
FM.fixStreetNames = map => {
  const sl = map.getSource && map.getSource('st911'); if (!sl || !map.__streets) return;
  let src; try { const ss = map.getStyle().sources; src = Object.keys(ss).find(k => ss[k].type === 'vector'); } catch (e) {}
  if (!src) return;
  let feats = []; try { feats = map.querySourceFeatures(src, { sourceLayer: 'transportation_name' }); } catch (e) {}
  const segs = [];
  for (const f of feats) { const n = f.properties && f.properties.name; if (!n) continue; const g = f.geometry, ls = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []; for (const l of ls) for (let i = 1; i < l.length; i++) segs.push([l[i - 1], l[i], n]); }
  if (!segs.length) return;
  const show = new Set(); let changed = false;
  for (const [st, hs] of Object.entries(map.__streets)) {
    const k = Math.cos(hs[0].lat * Math.PI / 180), votes = {};
    for (const h of hs) {
      let best = null, bd = 0.0008; // about 80 m
      for (const [a, b, n] of segs) {
        const ax = a[0] * k, ay = a[1], bx = b[0] * k, by = b[1], px = h.lon * k, py = h.lat, dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-12;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)), d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
        if (d < bd) { bd = d; best = n; }
      }
      if (best) votes[best] = (votes[best] || 0) + 1;
    }
    const top = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= Math.max(2, hs.length * 0.5) && !FM.sameStreet(top[0], st)) { show.add(st); if (!map.__wrongNames.has(top[0])) { map.__wrongNames.add(top[0]); changed = true; } }
  }
  const key = [...show].sort().join('|');
  if (key !== map.__shownKey) { map.__shownKey = key; const d = FM.streetLines(Object.values(map.__streets).flat()); d.features.forEach(f => { f.properties.show = show.has(f.properties.name) ? 1 : 0; }); sl.setData(d); }
  if (changed) FM.hideWrongNames(map);
};
// Fades out the map's own label wherever its name is one the addresses disagree with (works whatever the style's filters look like).
FM.hideWrongNames = map => {
  const cond = ['in', ['get', 'name'], ['literal', [...map.__wrongNames]]];
  for (const [id, orig] of Object.entries(map.__nameFilters || {})) {
    let v;
    if (typeof orig === 'number') v = ['case', cond, 0, orig];
    else if (Array.isArray(orig) && orig[0] === 'interpolate') { v = orig.slice(0, 3); for (let i = 3; i < orig.length; i += 2) v.push(orig[i], ['case', cond, 0, orig[i + 1]]); }
    else if (Array.isArray(orig) && orig[0] === 'step') { v = orig.slice(0, 2).concat([['case', cond, 0, orig[2]]]); for (let i = 3; i < orig.length; i += 2) v.push(orig[i], ['case', cond, 0, orig[i + 1]]); }
    else if (orig && orig.stops) { v = ['interpolate', ['linear'], ['zoom']]; for (const [z, o] of orig.stops) v.push(z, ['case', cond, 0, o]); }
    else v = ['case', cond, 0, 1];
    try { map.setPaintProperty(id, 'text-opacity', v); } catch (e) {}
  }
};
FM.setHouses = (map, list, selId) => {
  const src = map.getSource && map.getSource('houses'); if (!src) return;
  if (map.getSource('st911') && list.some(h => h.st)) {
    const by = {}; for (const h of list) if (h.lat != null && h.st) (by[h.st] = by[h.st] || []).push({ lat: h.lat, lon: h.lon, st: h.st });
    const sig = Object.keys(by).sort().join('|') + list.length;
    if (sig !== map.__streetSig) { map.__streetSig = sig; map.__streets = by; map.__shownKey = null; FM.fixStreetNames(map); }
  }
  src.setData({ type: 'FeatureCollection', features: list.filter(h => h.lat != null).map((h, i) => ({ type: 'Feature', id: i,
    properties: { id: String(h.id), num: String(h.num), label: h.warn ? `${h.num}\n${FM.FLAG_LABEL[h.warn]}` : String(h.num), r: h.r || '', am: h.am ? 1 : 0, isNew: h.isNew ? 1 : 0, sel: String(h.id) === String(selId) ? 1 : 0, order: h.warn ? -1 : i, warnp: h.warn ? 1 : 0 }, geometry: { type: 'Point', coordinates: [h.lon, h.lat] } })) });
};
/* The house nearest a tap, allowing for a fingertip's size. */
FM.houseAt = (map, point) => {
  const f = map.queryRenderedFeatures([[point.x - 22, point.y - 22], [point.x + 22, point.y + 22]], { layers: ['houses-hit'] });
  let best = null, bd = Infinity;
  for (const x of f) { const p = map.project(x.geometry.coordinates), d = (p.x - point.x) ** 2 + (p.y - point.y) ** 2; if (d < bd) { bd = d; best = x.properties.id; } }
  return best;
};

/* ---------- offline map download ---------- */
const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
FM.saveOffline = async (bbox, onProgress) => {
  const pad = 0.006; // about 600 m around the territory
  const [[w, s], [e, n]] = [[bbox[0][0] - pad, bbox[0][1] - pad], [bbox[1][0] + pad, bbox[1][1] + pad]];
  const cache = await caches.open(FM.TILE_CACHE);
  const getJSON = async url => { const r = await fetch(url, { cache: 'reload' }); if (!r.ok) throw new Error('HTTP ' + r.status); await cache.put(url, r.clone()); return r.json(); };
  const style = await getJSON(FM.STYLE_URL);
  const urls = new Set();
  for (const src of Object.values(style.sources)) {
    let tj = src;
    if (src.url) tj = await getJSON(src.url);
    if (!tj.tiles) continue;
    const maxz = Math.min(tj.maxzoom == null ? 14 : tj.maxzoom, 16);
    for (let z = 0; z <= maxz; z++) {
      for (let x = lon2x(w, z); x <= lon2x(e, z); x++)
        for (let y = lat2y(n, z); y <= lat2y(s, z); y++)
          urls.add(tj.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
  }
  const sprites = Array.isArray(style.sprite) ? style.sprite.map(s => s.url) : style.sprite ? [style.sprite] : [];
  for (const sp of sprites) for (const sfx of ['.json', '.png', '@2x.json', '@2x.png']) urls.add(sp + sfx);
  if (style.glyphs) {
    const stacks = new Set();
    const collect = v => { if (Array.isArray(v) && v.every(x => typeof x === 'string') && v.length) stacks.add(v.join(',')); else if (Array.isArray(v)) v.forEach(collect); else if (v && v.stops) v.stops.forEach(s => collect(s[1])); };
    for (const l of style.layers) if (l.layout && l.layout['text-font']) collect(l.layout['text-font']);
    stacks.add('Noto Sans Bold');
    for (const st of stacks) for (const r of ['0-255', '256-511', '8192-8447'])
      urls.add(style.glyphs.replace('{fontstack}', encodeURIComponent(st).replace(/%2C/g, ',')).replace('{range}', r));
  }
  const list = [...urls]; let done = 0, failed = 0;
  const worker = async () => {
    while (list.length) {
      const u = list.pop();
      try { const r = await fetch(u); if (r.ok) await cache.put(u, r); else failed++; } catch (e) { failed++; }
      done++; onProgress && onProgress(done, urls.size);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { total: urls.size, failed };
};

/* ---------- file share / download ---------- */
FM.shareOrDownload = async (filename, text, mime, title) => {
  const file = new File([text], filename, { type: mime });
  // Phones and tablets get their share menu; computers (mouse) save straight to Downloads.
  const computer = matchMedia('(pointer: fine)').matches && !matchMedia('(pointer: coarse)').matches;
  if (!computer && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return 'downloaded';
};

/* ---------- NW Scheduler export ---------- */
FM.NWS_COLS = ['TerritoryID', 'TerritoryNumber', 'CategoryCode', 'Category', 'TerritoryAddressID', 'Type', 'Status', 'Latitude', 'Longitude', 'Number', 'Street', 'Suburb', 'PostalCode', 'State', 'Notes'];
FM.NWS_STATUS = { 'NotHome': 'Not Home', 'DoNotCall': 'Do Not Call', 'Home': 'At Home', 'NewFromPublisher': 'Available', '': 'Available' };
FM.cleanStatus = s => FM.NWS_STATUS[s] !== undefined ? FM.NWS_STATUS[s] : s;

/* ---------- service worker ---------- */
/* Keeps the app up to date: checks for a new version whenever the app comes back on screen (an iPhone often
   resumes a paused copy instead of starting fresh), and offers a one-tap update. Notes and territories are untouched. */
FM.registerSW = () => {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const hadController = !!navigator.serviceWorker.controller;
  let shown = false;
  const offer = () => {
    if (shown || !hadController) return; shown = true;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'updateBanner';
    b.textContent = 'A new version of Field Map is ready. Tap here to update.';
    b.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top));z-index:9999;padding:14px 16px;border:0;border-radius:12px;background:#15803d;color:#fff;font:600 17px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3);text-align:left;cursor:pointer';
    b.addEventListener('click', () => location.reload());
    document.body.appendChild(b);
  };
  navigator.serviceWorker.addEventListener('controllerchange', offer);
  navigator.serviceWorker.register('sw.js').then(reg => {
    const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    window.addEventListener('online', check);
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});
};

window.FM = FM;

/* ---------- one-tap mailbox (Supabase) ---------- */
/* Settings come from config.js (project address + publishable key). Both are public by design:
   the database's own rules decide who can read what. */
FM.cloudOn = () => !!(FM.SUPABASE_URL && FM.SUPABASE_KEY);
FM.sb = {
  headers(token, extra) {
    const h = Object.assign({ apikey: FM.SUPABASE_KEY, 'Content-Type': 'application/json' }, extra || {});
    if (token) h.Authorization = 'Bearer ' + token;
    else if (/^eyJ/.test(FM.SUPABASE_KEY)) h.Authorization = 'Bearer ' + FM.SUPABASE_KEY; // older "anon" keys
    return h;
  },
  async call(path, opts, token) {
    const r = await fetch(FM.SUPABASE_URL.replace(/\/$/, '') + path, Object.assign({}, opts, { headers: FM.sb.headers(token, opts && opts.headers) }));
    const text = await r.text(); let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
    if (!r.ok) { const err = new Error((body && (body.message || body.msg || body.error_description || body.error)) || ('HTTP ' + r.status)); err.status = r.status; err.body = body; throw err; }
    return body;
  },
  rpc: (name, args, token) => FM.sb.call('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(args) }, token),
  signIn: (email, password) => FM.sb.call('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }),
  refresh: rt => FM.sb.call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: rt }) }),
  select: (table, query, token) => FM.sb.call(`/rest/v1/${table}?${query}`, { method: 'GET' }, token),
  insert: (table, rows, token) => FM.sb.call(`/rest/v1/${table}`, { method: 'POST', body: JSON.stringify(rows), headers: { Prefer: 'return=representation' } }, token),
  upsert: (table, rows, token) => FM.sb.call(`/rest/v1/${table}`, { method: 'POST', body: JSON.stringify(rows), headers: { Prefer: 'resolution=merge-duplicates,return=representation' } }, token),
  update: (table, query, patch, token) => FM.sb.call(`/rest/v1/${table}?${query}`, { method: 'PATCH', body: JSON.stringify(patch), headers: { Prefer: 'return=representation' } }, token),
  remove: (table, query, token) => FM.sb.call(`/rest/v1/${table}?${query}`, { method: 'DELETE' }, token)
};

/* ---------- scrambling (end-to-end): only the paired phone and the territory servant's page can read ---------- */
const b64 = buf => { let s = ''; new Uint8Array(buf).forEach(b => s += String.fromCharCode(b)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
FM.keys = {
  async make() {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
    return { pub: b64(await crypto.subtle.exportKey('raw', kp.publicKey)), priv: await crypto.subtle.exportKey('jwk', kp.privateKey) };
  },
  async shared(privJwk, pubB64) {
    const priv = await crypto.subtle.importKey('jwk', privJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
    const pub = await crypto.subtle.importKey('raw', unb64(pubB64), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  },
  async seal(key, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
    const out = new Uint8Array(12 + ct.byteLength); out.set(iv); out.set(new Uint8Array(ct), 12); return b64(out);
  },
  async open(key, sealed) {
    const all = unb64(sealed);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12)));
  }
};
/* Pairing codes leave out look-alikes: 0/O, 1/I/L, 2/Z, 5/S, 6/G, 8/B */
FM.randomCode = () => { const A = 'ACDEFHJKMNPRTUVWXY3479', r = crypto.getRandomValues(new Uint8Array(6)); const c = [...r].map(x => A[x % A.length]).join(''); return c.slice(0, 3) + '-' + c.slice(3); };
FM.randomSecret = () => [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- read an Excel (.xlsx) file's first sheet, without any library ---------- */
FM.readXlsx = async file => {
  const buf = new Uint8Array(await file.arrayBuffer()), dv = new DataView(buf.buffer);
  let eocd = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not an Excel file');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true); const files = {};
  for (let k = 0; k < count; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    files[new TextDecoder().decode(buf.slice(p + 46, p + 46 + nlen))] = { method, csize, off }; p += 46 + nlen + xlen + clen;
  }
  const read = async name => {
    const f = files[name]; if (!f) return null;
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), data = buf.slice(start, start + f.csize);
    const raw = f.method === 0 ? data : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    return new DOMParser().parseFromString(new TextDecoder().decode(raw), 'application/xml');
  };
  const ssDoc = await read('xl/sharedStrings.xml');
  const ss = ssDoc ? [...ssDoc.getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const sheetName = Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  const sh = await read(sheetName); if (!sh) throw new Error('no sheet');
  const col = r => { let n = 0; for (const ch of r.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  return [...sh.getElementsByTagName('row')].map(row => {
    const out = [];
    for (const c of row.getElementsByTagName('c')) {
      const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0];
      out[col(c.getAttribute('r') || 'A1')] = t === 's' ? (ss[+(v && v.textContent)] || '') : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : (v ? v.textContent : '');
    }
    return Array.from(out, x => x == null ? '' : String(x));
  });
};

/* ---------- make a simple .zip (files stored, not compressed) ---------- */
FM.makeZip = async files => {
  const crcT = FM._crcT || (FM._crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }));
  const crc = d => { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = crcT[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), d = f.data, c = crc(d), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, c, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, d);
    const ce = new DataView(new ArrayBuffer(46));
    ce.setUint32(0, 0x02014b50, true); ce.setUint16(4, 20, true); ce.setUint16(6, 20, true); ce.setUint16(8, 0x0800, true); ce.setUint32(16, c, true); ce.setUint32(20, d.length, true); ce.setUint32(24, d.length, true); ce.setUint16(28, name.length, true); ce.setUint32(42, off, true);
    central.push(new Uint8Array(ce.buffer), name);
    off += 30 + name.length + d.length;
  }
  const csize = central.reduce((n, p) => n + p.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
};
