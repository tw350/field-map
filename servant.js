/* Field Ministry Map: territory servant tools. */
{
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = FM.esc;
let toastT;
const toast = (m, ms = 3500) => { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms); };

/* state: {current, terr: {key: {meta, rows, coords:{id:[lat,lon]}, boundary:[[lon,lat]]}}} */
let S = FM.load('fs.state', { current: null, terr: {} });
const save = () => { if (!FM.save('fs.state', S)) toast('Could not save. Storage is full.'); };
const T = () => S.terr[S.current] || null;

/* ---------- map ---------- */
const map = FM.makeMap('smap');
let markers = {}, mode = null, placing = null;
map.on('style.load', () => {
  FM.addBoundaryLayers(map);
  map.addSource('vertices', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'vertices', type: 'circle', source: 'vertices', paint: { 'circle-radius': 7, 'circle-color': '#fff', 'circle-stroke-color': '#1d4ed8', 'circle-stroke-width': 3 } });
  render(true);
});
function render(fit) {
  const t = T();
  $('#sTitle').textContent = t ? `· ${t.meta.catName} ${t.meta.num}` : '';
  $('#nwsInfo').innerHTML = t ? `<span class="ok">${t.rows.length} addresses loaded</span> for territory ${esc(t.meta.catName)} ${esc(t.meta.num)}.` : '';
  $('#censusBox').classList.toggle('hidden', !t);
  Object.values(markers).forEach(m => m.remove()); markers = {};
  if (!t) return;
  const unplaced = [];
  for (const r of t.rows) {
    const c = t.coords[r.id];
    if (!c) { unplaced.push(r); continue; }
    const el = document.createElement('div'); el.className = 'pin drag'; el.textContent = r.num; el.title = `${r.num} ${r.st}`;
    const m = new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: true }).setLngLat([c[1], c[0]]).addTo(map);
    m.on('dragend', () => { const ll = m.getLngLat(); t.coords[r.id] = [+ll.lat.toFixed(6), +ll.lng.toFixed(6)]; save(); toast(`${r.num} ${r.st} moved`); });
    markers[r.id] = m;
  }
  const placed = t.rows.length - unplaced.length;
  $('#placeInfo').innerHTML = `${placed} of ${t.rows.length} houses are on the map.` + (unplaced.length ? ` <span class="warn">${unplaced.length} still need a spot:</span>` : ' <span class="ok">All placed.</span>');
  $('#unplaced').innerHTML = unplaced.map(r => `<button class="btn${placing === r.id ? ' on' : ''}" type="button" data-id="${esc(r.id)}">${esc(r.num)} ${esc(r.st)}</button>`).join('');
  $$('#unplaced button').forEach(b => b.addEventListener('click', () => startPlace(b.dataset.id)));
  drawBoundary();
  if (fit) { const b = FM.bounds({ addresses: t.rows.map(r => ({ lat: t.coords[r.id] ? t.coords[r.id][0] : null, lon: t.coords[r.id] ? t.coords[r.id][1] : null })), boundary: t.boundary }); if (b) map.fitBounds(b, { padding: 60, maxZoom: 17, animate: false }); }
}
function drawBoundary() {
  const t = T(), b = t ? t.boundary || [] : [];
  try {
  map.getSource('boundary') && map.getSource('boundary').setData(FM.boundaryGeoJSON(b));
  map.getSource('vertices') && map.getSource('vertices').setData({ type: 'FeatureCollection', features: mode === 'draw' ? b.map(p => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } })) : [] });
  } catch (e) {}
  $('#bInfo').innerHTML = b.length > 2 ? `<span class="ok">Boundary set</span> (${b.length} corners).` : 'No boundary yet.';
}

/* ---------- modes (place a house / draw boundary) ---------- */
function setMode(m, text, buttons) {
  mode = m;
  $('#modebar').classList.toggle('hidden', !m);
  $('#modeText').textContent = text || '';
  $('#modeBtns').innerHTML = (buttons || []).map((b, i) => `<button class="btn${i === 0 ? ' primary' : ''}" type="button" data-i="${i}">${esc(b[0])}</button>`).join(' ');
  $$('#modeBtns button').forEach(b => b.addEventListener('click', () => buttons[b.dataset.i][1]()));
  map.getCanvas().style.cursor = m ? 'crosshair' : '';
  drawBoundary();
}
function startPlace(id) {
  const r = T().rows.find(x => x.id === id); placing = id;
  setMode('place', `Tap ${r.num} ${r.st} on the map.`, [['Cancel', () => { placing = null; setMode(null); render(); }]]);
  render();
}
$('#drawB').addEventListener('click', () => {
  if (!T()) return toast('Load addresses first.');
  T().boundary = T().boundary || [];
  setMode('draw', 'Tap each corner of the territory, going around it in order.', [
    ['Finish', () => { save(); setMode(null); }],
    ['Undo corner', () => { T().boundary.pop(); save(); drawBoundary(); }]
  ]);
});
$('#clearB').addEventListener('click', () => { if (!T()) return; T().boundary = []; save(); drawBoundary(); });
map.on('click', e => {
  const t = T(); if (!t) return;
  if (mode === 'draw') { t.boundary.push([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]); save(); drawBoundary(); }
  else if (mode === 'place' && placing) {
    t.coords[placing] = [+e.lngLat.lat.toFixed(6), +e.lngLat.lng.toFixed(6)]; save();
    placing = null; setMode(null); render();
    const next = t.rows.find(r => !t.coords[r.id]); if (next) startPlace(next.id);
  }
});

/* ---------- step 1: NW Scheduler CSV ---------- */
$('#pickNws').addEventListener('click', () => $('#fNws').click());
let pendingRows = null;
$('#fNws').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const rows = FM.csvObjects(await f.text());
  if (!rows.length || !('TerritoryAddressID' in rows[0]) || !('Street' in rows[0])) return toast('That does not look like a NW Scheduler territory address export.', 5000);
  const groups = {};
  for (const r of rows) { if (!r.TerritoryAddressID) continue; const k = `${r.CategoryCode}-${r.TerritoryNumber}`; (groups[k] = groups[k] || []).push(r); }
  const keys = Object.keys(groups);
  if (keys.length === 1) return loadGroup(keys[0], groups[keys[0]]);
  pendingRows = groups;
  $('#terrPick').innerHTML = '<option value="">Choose a territory…</option>' + keys.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(k => `<option value="${esc(k)}">${esc(groups[k][0].Category || groups[k][0].CategoryCode)} ${esc(groups[k][0].TerritoryNumber)} (${groups[k].length} addresses)</option>`).join('');
  $('#terrPick').classList.remove('hidden');
});
$('#terrPick').addEventListener('change', e => { if (e.target.value) { loadGroup(e.target.value, pendingRows[e.target.value]); $('#terrPick').classList.add('hidden'); } });
function loadGroup(key, rows) {
  const old = S.terr[key];
  const r0 = rows[0];
  const t = {
    meta: { tid: r0.TerritoryID, num: r0.TerritoryNumber, cat: r0.CategoryCode, catName: r0.Category || r0.CategoryCode },
    rows: rows.map(r => ({ id: r.TerritoryAddressID, num: r.Number, st: (r.Street || '').replace(/\bSteet\b/, 'Street'), city: r.Suburb || r.City || '', zip: r.PostalCode, state: r.State, name: r.Name, type: r.Type || 'House', status: FM.cleanStatus(r.Status || ''), notes: r.Notes || '' })),
    coords: old ? old.coords : {}, boundary: old ? old.boundary : []
  };
  for (const r of rows) { const la = parseFloat(r.Latitude), lo = parseFloat(r.Longitude); if (la && lo) t.coords[r.TerritoryAddressID] = [la, lo]; }
  S.terr[key] = t; S.current = key; save(); render(true);
  toast(`Loaded ${t.rows.length} addresses${old ? '. Your saved pins and boundary were kept.' : '.'}`);
}

/* ---------- step 2: Census ---------- */
$('#mkCensus').addEventListener('click', () => {
  const t = T(); if (!t) return;
  const cell = v => /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  const csv = t.rows.filter(r => !t.coords[r.id]).map(r => [r.id, `${r.num} ${r.st}`, r.city, r.state, r.zip].map(v => cell(String(v || ''))).join(',')).join('\r\n') + '\r\n';
  FM.shareOrDownload(`${t.meta.cat}-${t.meta.num} Census lookup.csv`, csv, 'text/csv', 'Census lookup');
});
$('#pickCensus').addEventListener('click', () => $('#fCensus').click());
$('#fCensus').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; const t = T(); if (!f || !t) return;
  const byId = Object.fromEntries(t.rows.map(r => [r.id, r])); let n = 0, miss = 0, odd = 0;
  const SKIP = new Set('N S E W NE NW SE SW ST STREET AVE AV AVENUE RD ROAD CIR CIRCLE LN LANE DR DRIVE CT COURT ALY ALLEY BLVD WAY PL PLACE HWY'.split(' '));
  const core = s => s.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !SKIP.has(w) && !/^\d+$/.test(w));
  for (const row of FM.parseCSV(await f.text())) {
    const r = byId[row[0]]; if (!r) continue;
    if (row[2] !== 'Match' || !row[5]) { miss++; continue; }
    // A "Non_Exact" match on a different street (e.g. College Ave matched to College Hill St) is left for you to place by hand.
    const mine = new Set(core(r.st)), theirs = core((row[4] || '').split(',')[0]);
    if (row[3] === 'Non_Exact' && theirs.some(w => !mine.has(w))) { odd++; continue; }
    const [lo, la] = row[5].split(',').map(Number);
    if (!t.coords[row[0]]) { t.coords[row[0]] = [+la.toFixed(6), +lo.toFixed(6)]; n++; }
  }
  save(); render(true);
  toast(`${n} houses placed from the Census file.${miss + odd ? ` ${miss + odd} need placing by hand${odd ? ` (${odd} were matched to a different street)` : ''}.` : ''}`, 6000);
});

/* ---------- step 3: KML ---------- */
$('#pickKml').addEventListener('click', () => { if (!T()) return toast('Load addresses first.'); $('#fKml').click(); });
$('#fKml').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const doc = new DOMParser().parseFromString(await f.text(), 'application/xml');
  const t = T(), want = String(t.meta.num);
  const pms = [...doc.getElementsByTagName('Placemark')].filter(p => p.getElementsByTagName('coordinates').length);
  const pm = pms.find(p => { const n = p.getElementsByTagName('name')[0]; return n && (n.textContent.match(/\d+/) || [])[0] === want; }) || (pms.length === 1 ? pms[0] : null);
  if (!pm) return toast(`No boundary for territory ${want} found in that file.`, 5000);
  const pts = pm.getElementsByTagName('coordinates')[0].textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(p => p.length >= 2 && !isNaN(p[0]));
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  t.boundary = pts.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]); save(); render(true);
  toast('Boundary loaded.');
});

/* ---------- step 4: share ---------- */
function buildPack() {
  const t = T(); const names = $('#withNames').checked;
  return Object.assign({ v: 1 }, t.meta, {
    boundary: t.boundary && t.boundary.length > 2 ? t.boundary : null,
    addresses: t.rows.map(r => Object.assign({}, r, { name: names ? r.name : '', lat: t.coords[r.id] ? t.coords[r.id][0] : null, lon: t.coords[r.id] ? t.coords[r.id][1] : null }))
  });
}
async function link() {
  if (!T()) { toast('Load addresses first.'); return null; }
  const code = await FM.encodePack(buildPack());
  const url = new URL('index.html', location.href).href + '#t=' + code;
  $('#linkBox').value = url; $('#linkBox').classList.remove('hidden');
  return url;
}
$('#shareLink').addEventListener('click', async () => {
  const url = await link(); if (!url) return; const t = T();
  if (navigator.share) { try { await navigator.share({ title: `Territory ${t.meta.catName} ${t.meta.num}`, text: `Your territory ${t.meta.catName} ${t.meta.num}. Tap to open it in Field Map:`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it into a text or email.'); } catch (e) { toast('Copy the link from the box below.'); }
});
$('#copyLink').addEventListener('click', async () => { const url = await link(); if (!url) return; try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch (e) { $('#linkBox').select(); toast('Select the link in the box and copy it.'); } });
$('#saveFile').addEventListener('click', () => { if (!T()) return; const p = buildPack(); FM.shareOrDownload(`Territory ${p.cat}-${p.num}.json`, JSON.stringify(FM.packCompact(p)), 'application/json', 'Territory file'); });

/* ---------- step 5: pins for NW Scheduler ---------- */
$('#mkPins').addEventListener('click', () => {
  const t = T(); if (!t) return;
  const rows = t.rows.filter(r => t.coords[r.id]).map(r => ({
    TerritoryID: t.meta.tid, TerritoryNumber: t.meta.num, CategoryCode: t.meta.cat, Category: t.meta.catName, TerritoryAddressID: r.id,
    Type: r.type, Status: r.status || 'Available', Latitude: t.coords[r.id][0], Longitude: t.coords[r.id][1], Number: r.num, Street: r.st,
    Suburb: r.city, PostalCode: r.zip, State: r.state, Name: r.name, Notes: r.notes
  }));
  FM.shareOrDownload(`${t.meta.cat}-${t.meta.num} pins for NW Scheduler.csv`, FM.toCSV(FM.NWS_COLS, rows), 'text/csv', 'Pins for NW Scheduler');
});

FM.registerSW(); FM.askPersist();
render(true);
}
