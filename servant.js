/* Field Ministry Map: territory servant tools.
   Draw a boundary, fill in houses from Indiana's county 911 address points,
   link them to NW Scheduler addresses, and send the territory to publishers. */
{
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = FM.esc;
let toastT;
const toast = (m, ms = 3800) => { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms); };

const AP_URL = 'https://gisdata.in.gov/server/rest/services/Hosted/Address_Points_of_Indiana_Current/FeatureServer/0/query';

/* ---------- saved state ----------
   terr[key] = { meta:{tid,num,cat,catName}, boundary:[[lon,lat]], county:[row], nws:[row], link:{countyId:nwsId}, coords:{id:[lat,lon]} } */
let S = FM.load('fs.state', { current: null, terr: {} });
// Earlier version kept NW Scheduler rows in "rows": move them to "nws".
for (const t of Object.values(S.terr)) if (t.rows) { t.nws = t.rows; delete t.rows; t.oldCoords = t.coords || {}; t.coords = {}; t.county = t.county || []; t.link = {}; }
const save = () => { if (!FM.save('fs.state', S)) toast('Could not save. Storage is full.'); };
const T = () => S.terr[S.current] || null;
const keyOf = (cat, num) => `${String(cat).trim().toUpperCase()}-${String(num).trim()}`;

/* ---------- street matching ---------- */
const SKIP = new Set('N S E W NE NW SE SW NORTH SOUTH EAST WEST NORTHEAST NORTHWEST SOUTHEAST SOUTHWEST COUNTY CR CO STATE SR US USHWY RTE ROUTE OLD ST STREET AVE AV AVENUE RD ROAD CIR CIRCLE LN LANE DR DRIVE CT COURT ALY ALLEY BLVD BOULEVARD WAY PL PLACE HWY HIGHWAY TRL PIKE PKWY TER TERRACE STEET'.split(' '));
const ALIAS = { SAINT: 'ST', MOUNT: 'MT', FORT: 'FT', FIRST: '1ST', SECOND: '2ND', THIRD: '3RD', FOURTH: '4TH', FIFTH: '5TH', SIXTH: '6TH', SEVENTH: '7TH', EIGHTH: '8TH', NINTH: '9TH', TENTH: '10TH' };
const core = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).map(w => ALIAS[w] || w).filter(w => w && !SKIP.has(w));
/* Small spelling slips count as the same word (Gassaway / Gasaway). */
const lev = (a, b) => { if (Math.abs(a.length - b.length) > 2) return 9; const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const sameWord = (a, b) => a === b || (/^\d/.test(a) || /^\d/.test(b) ? parseInt(a) === parseInt(b) && parseInt(a) > 0 : a.length >= 4 && b.length >= 4 && lev(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : 1));
const looseSame = (x, y) => { const a = core(x), b = core(y); if (!a.length || !b.length) return false; if (a.length !== b.length && sameWord(a.join(''), b.join(''))) return true; const [s1, s2] = a.length <= b.length ? [a, b] : [b, a]; return s1.every(w => s2.some(v => sameWord(w, v))); };
const subset = (a, b) => a.every(w => b.includes(w));
function relink(t) {
  t.link = {};
  const taken = new Set(), nwsIds = new Set((t.nws || []).map(n => n.id)), countyIds = new Set((t.county || []).map(c => c.id));
  // Links you made by hand always win.
  for (const [cid, nid] of Object.entries(t.manual || {})) if (countyIds.has(cid) && nwsIds.has(nid)) { t.link[cid] = nid; taken.add(cid); }
  const handN = new Set(Object.values(t.link));
  for (const n of t.nws || []) {
    if (handN.has(n.id)) continue;
    const num = String(n.num).trim().toUpperCase(), nc = core(n.st);
    let cands = (t.county || []).filter(c => !taken.has(c.id) && c.base === num && (subset(nc, core(c.st)) || subset(core(c.st), nc)));
    if (!cands.length) cands = (t.county || []).filter(c => !taken.has(c.id) && c.base === num && looseSame(n.st, c.st));
    const exact = cands.filter(c => core(c.st).join() === nc.join());
    const plain = l => l.filter(c => String(c.num).toUpperCase() === c.base); // prefer the main address over "#A" units
    const pick = exact.length === 1 ? exact[0] : plain(exact).length === 1 ? plain(exact)[0] : cands.length === 1 ? cands[0] : plain(cands).length === 1 ? plain(cands)[0] : null;
    if (pick) { t.link[pick.id] = n.id; taken.add(pick.id); }
  }
  // Second pass: street names that don't line up (e.g. "College Avenue" vs "College Hill Street").
  // Link to a county house with the same number close to where the address was placed before.
  const linkedN = new Set(Object.values(t.link));
  for (const n of t.nws || []) {
    if (linkedN.has(n.id)) continue;
    const o = (t.oldCoords || {})[n.id] || t.coords[n.id]; if (!o) continue;
    const num = String(n.num).trim().toUpperCase();
    const near = (t.county || []).filter(c => !taken.has(c.id) && c.base === num && dist(o, [c.lat, c.lon]) < 150);
    if (near.length) { near.sort((a, b) => dist(o, [a.lat, a.lon]) - dist(o, [b.lat, b.lon])); t.link[near[0].id] = n.id; taken.add(near[0].id); linkedN.add(n.id); }
  }
  // Last pass: a house number that appears only once in the territory on both sides is the same house.
  const countN = l => l.reduce((m, x) => (m[x] = (m[x] || 0) + 1, m), {});
  const cNum = countN((t.county || []).map(c => c.base)), nNum = countN((t.nws || []).map(n => String(n.num).trim().toUpperCase()));
  for (const n of t.nws || []) {
    if (linkedN.has(n.id)) continue;
    const num = String(n.num).trim().toUpperCase();
    if (cNum[num] !== 1 || nNum[num] !== 1) continue;
    const c = (t.county || []).find(c => c.base === num && !taken.has(c.id));
    if (c) { t.link[c.id] = n.id; taken.add(c.id); linkedN.add(n.id); }
  }
}
const dist = (a, b) => { const k = 111320, dx = (a[1] - b[1]) * k * Math.cos(a[0] * Math.PI / 180), dy = (a[0] - b[0]) * k; return Math.sqrt(dx * dx + dy * dy); };
/* NW Scheduler addresses with no match, and an unmatched county house with the same number in this territory. */
function maybePairs(t = T()) {
  if (!t) return [];
  const linkedC = new Set(Object.keys(t.link || {})), linkedN = new Set(Object.values(t.link || {})), no = t.notSame || {};
  const gone = new Set(t.removed || []), out = [], usedC = new Set();
  for (const n of t.nws || []) {
    if (linkedN.has(n.id) || gone.has(n.id)) continue;
    const num = String(n.num).trim().toUpperCase();
    const c = (t.county || []).find(c => c.base === num && !linkedC.has(c.id) && !usedC.has(c.id) && !gone.has(c.id) && !(no[n.id] || []).includes(c.id));
    if (c) { out.push({ n, c }); usedC.add(c.id); }
  }
  return out;
}
/* All houses of the territory: county houses (with their NW Scheduler record when linked) plus NW Scheduler addresses the county list lacks. */
function rows(t = T()) {
  if (!t) return [];
  const byId = Object.fromEntries((t.nws || []).map(n => [n.id, n]));
  const used = new Set(), out = [];
  for (const c of t.county || []) {
    const n = byId[t.link[c.id]];
    if (n) { used.add(n.id); out.push(Object.assign({}, n, { lat: c.lat, lon: c.lon, type: n.type || c.type, nwsId: n.id, county: c.id, cst: c.st, cnum: c.num })); }
    else out.push(Object.assign({}, c));
  }
  for (const n of t.nws || []) if (!used.has(n.id)) { const o = (t.oldCoords || {})[n.id]; out.push(Object.assign({}, n, { nwsId: n.id, lat: o ? o[0] : null, lon: o ? o[1] : null })); }
  for (const r of out) {
    const m = t.coords[r.id]; if (m) { r.lat = m[0]; r.lon = m[1]; }
    const mk = (t.marks || {})[r.id];
    r.flag = mk === 'none' ? '' : mk || FM.flagOf(r);
    const am = (t.amish || {})[r.id]; // marked or cleared AMISH-PG by hand on this page (or tapped by a publisher)
    if (am === true) r.status = 'Custom1'; else if (am === false && /^custom ?1$/i.test(String(r.status || ''))) r.status = 'Available';
  }
  const gone = new Set(t.removed || []);
  return out.filter(r => !gone.has(r.id) && !(r.county && gone.has(r.county)));
}

/* ---------- map ---------- */
const map = FM.makeMap('smap');
let mode = null, placing = null, dragging = null;
map.on('style.load', () => {
  FM.addBoundaryLayers(map);
  FM.addHouseLayers(map);
  map.addSource('vertices', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'vertices', type: 'circle', source: 'vertices', paint: {
    'circle-radius': ['case', ['get', 'mid'], 5, 8], 'circle-color': ['case', ['get', 'mid'], '#bfdbfe', '#fff'],
    'circle-stroke-color': '#1d4ed8', 'circle-stroke-width': ['case', ['get', 'mid'], 1.5, 3], 'circle-opacity': ['case', ['get', 'mid'], 0.85, 1] } });
  render(true);
});
function fit() {
  const t = T(); if (!t) return;
  const b = FM.bounds({ addresses: rows(), boundary: t.boundary }); if (b) map.fitBounds(b, { padding: 60, maxZoom: 17, animate: false });
}
function drawHouses() { FM.setHouses(map, rows().map(r => ({ id: r.id, num: r.num, st: r.cst || r.st, lat: r.lat, lon: r.lon, r: r.flag, am: FM.isAmish(r), warn: r.flag })), dragging); }
function drawBoundary() {
  const t = T(), b = t ? t.boundary || [] : [];
  FM.setBoundary(map, b);
  // Corners (drag to move, right-click to remove) and, between them, small dots that add a corner when dragged.
  const feats = [];
  if (mode === 'draw') {
    b.forEach((p, i) => feats.push({ type: 'Feature', properties: { i, mid: false }, geometry: { type: 'Point', coordinates: p } }));
    if (b.length > 2) b.forEach((p, i) => { const q = b[(i + 1) % b.length]; feats.push({ type: 'Feature', properties: { i, mid: true }, geometry: { type: 'Point', coordinates: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] } }); });
  }
  try { map.getSource('vertices') && map.getSource('vertices').setData({ type: 'FeatureCollection', features: feats }); } catch (e) {}
  $('#bInfo').innerHTML = b.length > 2 ? `<span class="ok">Boundary set</span> (${b.length} corners).` : 'No boundary yet.';
}
function render(doFit) {
  const t = T();
  // territory picker
  const keys = Object.keys(S.terr).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  $('#terrPick').innerHTML = keys.map(k => `<option value="${esc(k)}"${k === S.current ? ' selected' : ''}>${esc(S.terr[k].meta.catName)} ${esc(S.terr[k].meta.num)}</option>`).join('') + `<option value=""${t ? '' : ' selected'}>New territory…</option>`;
  $('#newTerr').classList.toggle('hidden', !!t);
  $('#tDelete').classList.toggle('hidden', !t);
  $('#sTitle').textContent = t ? `· ${t.meta.catName} ${t.meta.num}` : '';
  ['#s2', '#s3', '#s4', '#s5', '#s6', '#s7'].forEach(s => $(s).classList.toggle('off', !t));
  drawBoundary(); drawHouses();
  if (!t) { $('#hInfo').textContent = 'Choose or start a territory first.'; $('#unplaced').innerHTML = ''; $('#nwsInfo').textContent = ''; return; }
  const all = rows(), unplaced = all.filter(r => r.lat == null);
  const hasB = (t.boundary || []).length > 2;
  $('#getHouses').disabled = !hasB;
  $('#hInfo').innerHTML = !hasB ? 'Draw the boundary first.' : !all.length ? 'No houses yet.' :
    `<span class="ok">${all.length - unplaced.length} houses on the map.</span>` + (unplaced.length ? (t.county && t.county.length ? ` <span class="warn">${unplaced.length} from NW Scheduler weren't matched to a house.</span> Click a name, then click its dot on the map to link them (or an empty spot to place it). Ignore any that are outside the territory:` : ' Click "Get houses inside the boundary" to place the rest.') : '');
  const nRemoved = (t.removed || []).length;
  $('#restore').classList.toggle('hidden', !nRemoved);
  $('#dropUnmatched').classList.toggle('hidden', !unplaced.length || !(t.county && t.county.length));
  $('#dropUnmatched').textContent = `Leave out the ${unplaced.length} unmatched ${unplaced.length === 1 ? 'address' : 'addresses'}`;
  $('#unplaced').innerHTML = unplaced.map(r => `<button class="btn${placing === r.id ? ' on' : ''}" type="button" data-id="${esc(r.id)}">${esc(r.num)} ${esc(r.st)}</button>`).join('');
  $$('#unplaced button').forEach(b => b.addEventListener('click', () => startPlace(b.dataset.id)));
  const mp = maybePairs(t);
  $('#maybeBox').classList.toggle('hidden', !mp.length);
  $('#maybeList').innerHTML = mp.map((x, i) => `<div style="border-bottom:1px solid var(--line);padding:8px 0"><div><strong>${esc(x.n.num)} ${esc(x.n.st)}</strong> <span class="hint">NW Scheduler</span></div><div><strong>${esc(x.c.num)} ${esc(x.c.st)}</strong> <span class="hint">county 911</span></div><button class="btn" type="button" data-same="${i}" style="min-height:40px">Same house</button> <button class="btn" type="button" data-diff="${i}" style="min-height:40px">Different</button></div>`).join('');
  $$('[data-same]').forEach(b => b.addEventListener('click', () => { const x = mp[+b.dataset.same]; t.manual = t.manual || {}; t.manual[x.c.id] = x.n.id; relink(t); save(); render(); }));
  $$('[data-diff]').forEach(b => b.addEventListener('click', () => { const x = mp[+b.dataset.diff]; t.notSame = t.notSame || {}; (t.notSame[x.n.id] = t.notSame[x.n.id] || []).push(x.c.id); save(); render(); }));
  const nn = Object.keys(t.names || {}).length;
  // The letter buttons show once the territory has houses, so a blank list can be made to type names into.
  $('#namesRow').classList.toggle('hidden', !nn && !((t.county || []).length || (t.nws || []).length));
  if (render.last !== S.current) { $('#handPages').innerHTML = ''; render.last = S.current; }
  if (!nn && !t.namesFrom) $('#ownerInfo').innerHTML = (t.county || []).length || (t.nws || []).length ? 'No owner names loaded. You can still make Letter list (Excel) with All houses, type names into it, and load it back here.' : ''; else if (!$('#ownerInfo').textContent) $('#ownerInfo').innerHTML = `<span class="ok">${nn} owner names loaded.</span>`;
  const linked = Object.keys(t.link || {}).length, nws = (t.nws || []).length;
  $('#nwsInfo').innerHTML = nws ? `<span class="ok">${linked} of ${nws} NW Scheduler addresses matched</span> to houses on the map.` : 'Not linked yet.';
  if (doFit) fit();
}

$('#dropUnmatched').addEventListener('click', () => {
  const t = T(); if (!t) return;
  const left = rows().filter(r => r.lat == null);
  if (!left.length || !window.confirm(`Leave out ${left.length} NW Scheduler ${left.length === 1 ? 'address' : 'addresses'} that didn't match a house inside the boundary? Publishers won't see them. "Bring back removed houses" undoes this.`)) return;
  t.removed = (t.removed || []).concat(left.map(r => r.id)); save(); render();
  toast(`${left.length} left out.`);
});
$('#maybeAll').addEventListener('click', () => {
  const t = T(), mp = maybePairs(t); if (!mp.length) return;
  t.manual = t.manual || {}; for (const x of mp) t.manual[x.c.id] = x.n.id;
  relink(t); save(); render(); toast(`${mp.length} linked as the same house.`);
});
$('#resetHouses').addEventListener('click', () => {
  const t = T(); if (!t) return;
  if (!window.confirm(`Clear all houses from ${t.meta.catName} ${t.meta.num}? The boundary, the NW Scheduler link and Do Not Call / No Trespassing marks are kept. Then click "Get houses inside the boundary" to fill it in fresh.`)) return;
  t.county = []; t.coords = {}; t.removed = []; t.oldCoords = {}; t.link = {}; t.manual = {}; t.notSame = {};
  save(); render(true);
  toast('Houses cleared. Click "Get houses inside the boundary" to fill them in again.', 6000);
});
$('#restore').addEventListener('click', () => { const t = T(); if (!t) return; t.removed = []; save(); render(); toast('Removed houses are back.'); });

/* ---------- step 1: territory ---------- */
$('#terrPick').addEventListener('change', e => { S.current = e.target.value || null; save(); setMode(null); render(true); loadHolders(); loadInbox(); });
$('#tStart').addEventListener('click', () => {
  const cat = $('#tCat').value.trim().toUpperCase(), num = $('#tNum').value.trim();
  if (!cat || !num) return toast('Enter the category and number, like MR and 86.');
  const k = keyOf(cat, num);
  if (!S.terr[k]) S.terr[k] = { meta: { tid: '', num, cat, catName: cat }, boundary: [], county: [], nws: [], link: {}, coords: {} };
  S.current = k; save(); render(true);
  toast(`Territory ${cat} ${num} started. Now draw its boundary.`);
});
$('#tDelete').addEventListener('click', () => {
  const t = T(); if (!t) return;
  const d = document.createElement('div'); d.className = 'banner'; d.style.zIndex = 70; d.style.top = '30%';
  d.innerHTML = `<p>Delete ${esc(t.meta.catName)} ${esc(t.meta.num)} from this computer? Its boundary and pins will be removed.</p><button class="btn danger" type="button">Delete</button><button class="btn" type="button">Cancel</button>`;
  const [ok, no] = d.querySelectorAll('button');
  ok.onclick = () => { delete S.terr[S.current]; S.current = null; save(); d.remove(); render(); };
  no.onclick = () => d.remove();
  document.body.appendChild(d);
});

/* ---------- modes ---------- */
function setMode(m, text, buttons) {
  mode = m;
  $('#modebar').classList.toggle('hidden', !m);
  $('#modeText').textContent = text || '';
  $('#modeBtns').innerHTML = (buttons || []).map((b, i) => `<button class="btn${i === 0 ? ' primary' : ''}" type="button" data-i="${i}">${esc(b[0])}</button>`).join(' ');
  $$('#modeBtns button').forEach(b => b.addEventListener('click', () => buttons[b.dataset.i][1]()));
  
  drawBoundary();
}
function startPlace(id) {
  const r = rows().find(x => x.id === id); if (!r) return; placing = id;
  setMode('place', `Click the dot for ${r.num} ${r.st} to link it, or an empty spot to place it there.`, [['Done', () => { placing = null; setMode(null); render(); }], ['Skip', () => { const all = rows().filter(x => x.lat == null), i = all.findIndex(x => x.id === id); placing = null; setMode(null); render(); const nx = all[i + 1]; if (nx) startPlace(nx.id); }]]);
  render();
}
$('#drawB').addEventListener('click', () => {
  const t = T(); if (!t) return;
  t.boundary = t.boundary || [];
  setMode('draw', t.boundary.length > 2 ? 'Drag a corner to move it. Drag a small dot between corners to add a corner. Right-click a corner to remove it.' : 'Click each corner of the territory, going around it in order. You can drag corners afterwards.', [
    ['Finish', () => { save(); setMode(null); render(); if (t.boundary.length > 2) toast('Boundary saved. Now click "Get houses inside the boundary".'); }],
    ['Undo corner', () => { t.boundary.pop(); save(); drawBoundary(); }],
    ['Start over', () => { if (window.confirm('Erase this boundary and draw it again?')) { t.boundary = []; save(); drawBoundary(); } }]
  ]);
});
$('#clearB').addEventListener('click', () => { const t = T(); if (!t) return; t.boundary = []; save(); render(); });
map.on('click', e => {
  const t = T(); if (!t) return;
  if (mode === 'draw') { if (Date.now() - vtxDragEnd < 400 || map.queryRenderedFeatures(box(e.point, 9), { layers: ['vertices'] }).length) return; t.boundary.push([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]); save(); drawBoundary(); }
  else if (mode === 'place' && placing) {
    const hit = FM.houseAt(map, e.point), target = hit && rows().find(r => r.id === hit);
    if (target && !target.nwsId && String(target.id).startsWith('c')) {
      // Clicked a county house: link it to this NW Scheduler address instead of adding a second dot.
      t.manual = t.manual || {}; t.manual[target.id] = placing; relink(t); save();
      const n = (t.nws || []).find(x => x.id === placing);
      toast(`${n ? n.num + ' ' + n.st : 'Address'} linked to the house on the map.`);
    } else {
      t.coords[placing] = [+e.lngLat.lat.toFixed(6), +e.lngLat.lng.toFixed(6)]; save();
    }
    placing = null; setMode(null); render();
    const next = rows().find(r => r.lat == null); if (next) startPlace(next.id);
  }
});

/* drag a dot to move it */
function startDrag(e) {
  if (mode || !T()) return;
  if (e.points && e.points.length !== 1) return;
  const id = FM.houseAt(map, e.point); if (!id) return;
  e.preventDefault(); dragging = id; drawHouses();
  
  let moved = false; const start = e.point;
  const move = ev => { if (!moved && Math.hypot(ev.point.x - start.x, ev.point.y - start.y) < 6) return; moved = true; T().coords[dragging] = [+ev.lngLat.lat.toFixed(6), +ev.lngLat.lng.toFixed(6)]; drawHouses(); };
  const up = () => {
    map.off('mousemove', move); map.off('touchmove', move);
    const r = rows().find(x => x.id === dragging); dragging = null; save(); drawHouses();
    
    if (r && moved) toast(`${r.num} ${r.st} moved. Moved by mistake? Click it and choose Move back to its original spot.`, 6000);
    else if (r) houseMenu(r);
  };
  map.on('mousemove', move); map.on('touchmove', move);
  map.once(e.type === 'touchstart' ? 'touchend' : 'mouseup', up);
}
let popup = null;
// Right-click on an empty spot: place a house that has no location yet, or add a new house (new construction).
function spotMenu(ll) {
  const t = T(); if (!t) return;
  if (popup) popup.remove();
  const unplaced = rows().filter(r => r.lat == null);
  const streets = [...new Set(rows().map(r => r.cst || r.st).filter(Boolean))].sort();
  const el = document.createElement('div'); el.style.minWidth = '250px';
  el.innerHTML = `${unplaced.length ? `<p style="margin:0 0 6px;font-weight:800">Put a house with no location here</p><div style="max-height:180px;overflow:auto">${unplaced.map(r => `<button class="btn" type="button" data-put="${esc(r.id)}" style="min-height:40px;width:100%;margin-bottom:4px">${esc(r.num + ' ' + r.st)}</button>`).join('')}</div><hr style="border:0;border-top:1px solid var(--line);margin:8px 0">` : ''}
    <p style="margin:0 0 6px;font-weight:800">Add a new house here</p>
    <button class="btn" type="button" data-look style="min-height:40px;width:100%">Get the address at this spot</button>
    <label class="lbl">House number</label><input type="text" data-num style="width:100%">
    <label class="lbl">Street</label><input type="text" data-st list="spotStreets" style="width:100%"><datalist id="spotStreets">${streets.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <button class="btn primary" type="button" data-add style="min-height:42px;width:100%;margin-top:8px">Add house</button>`;
  popup = new maplibregl.Popup({ closeOnClick: true, maxWidth: '300px' }).setLngLat(ll).setDOMContent(el).addTo(map);
  el.querySelectorAll('[data-put]').forEach(b => b.onclick = () => {
    const r = rows().find(x => String(x.id) === b.dataset.put); t.coords[b.dataset.put] = [+ll.lat.toFixed(6), +ll.lng.toFixed(6)]; save(); popup.remove(); render();
    toast(`${r ? r.num + ' ' + r.st : 'The house'} is placed. Assign the territory again so phones get it.`, 6000);
  });
  el.querySelector('[data-look]').onclick = async e => {
    const b = e.target; b.disabled = true; b.textContent = 'Looking up…';
    try {
      const q = new URLSearchParams({ geometry: `${ll.lng},${ll.lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', distance: '90', units: 'esriSRUnit_Meter', outFields: '*', returnGeometry: 'true', outSR: '4326', f: 'json' });
      const j = await (await fetch(AP_URL + '?' + q)).json();
      const pts = (j.features || []).filter(f => f.attributes && f.attributes.add_number != null);
      if (!pts.length) throw new Error('none');
      const d = f => (f.geometry.y - ll.lat) ** 2 + (f.geometry.x - ll.lng) ** 2, best = pts.sort((x, y) => d(x) - d(y))[0], c = countyRow(best.attributes, best.geometry);
      el.querySelector('[data-num]').value = c.num; el.querySelector('[data-st]').value = c.st;
      toast('Filled in from the county records. A new house may not be there yet, so check the number.', 6000);
    } catch (err) {
      // nearest house's street
      let bst = null, bd = Infinity; for (const r of rows()) if (r.lat != null) { const dd = (r.lat - ll.lat) ** 2 + (r.lon - ll.lng) ** 2; if (dd < bd) { bd = dd; bst = r.cst || r.st; } }
      if (bst) el.querySelector('[data-st]').value = bst;
      toast(err.message === 'none' ? 'No address on record here yet (new construction). Street filled in from the nearest house; type the number.' : "Couldn't reach the county records. Street filled in from the nearest house; type the number.", 7000);
    } finally { b.disabled = false; b.textContent = 'Get the address at this spot'; }
  };
  el.querySelector('[data-add]').onclick = () => {
    const num = el.querySelector('[data-num]').value.trim(), st = el.querySelector('[data-st]').value.trim();
    if (!num || !st) return toast('Type the house number and street.');
    const near = rows().find(r => String(r.num).toUpperCase() === num.toUpperCase() && looseSame(r.st, st));
    if (near && !window.confirm(`${near.num} ${near.st} is already in this territory${near.lat == null ? ' (without a location)' : ''}. Add another one anyway?`)) return;
    const ref = rows().find(r => r.lat != null && looseSame(r.st, st)) || rows().find(r => r.lat != null) || {};
    t.county = t.county || [];
    t.county.push({ id: 'cnew' + Date.now(), added: true, base: num.toUpperCase(), num, st, city: ref.city || '', zip: ref.zip || '', state: 'IN', type: 'House', status: 'Available', notes: '', lat: +ll.lat.toFixed(6), lon: +ll.lng.toFixed(6) });
    relink(t); save(); popup.remove(); render();
    toast(`${num} ${st} added. It goes into NW Scheduler with step 6's Make NW Scheduler file; assign the territory again so phones get it.`, 8000);
  };
}
// Where a house was before it was dragged: its county 911 point, or where NW Scheduler had it.
function origSpot(r) {
  const t = T(); if (r.county) { const c = (t.county || []).find(x => x.id === r.county); if (c && c.lat != null) return [c.lat, c.lon]; }
  if (/^c/.test(String(r.id))) { const c = (t.county || []).find(x => x.id === r.id); if (c && c.lat != null) return [c.lat, c.lon]; }
  return (t.oldCoords || {})[r.nwsId || r.id] || null;
}
function houseMenu(r) {
  popup && popup.remove();
  const el = document.createElement('div'); el.style.cssText = 'font-size:16px;min-width:200px';
  const f = r.flag;
  el.innerHTML = `<strong style="font-size:18px">${esc(r.num)} ${esc(r.st)}</strong><br><span class="hint">${r.nwsId ? 'Linked to NW Scheduler' : 'From county records only'}${r.type && r.type !== 'House' ? ' · ' + esc(r.type) : ''}</span>
    ${f ? `<p style="margin:6px 0;font-weight:800;color:${f === 'dnc' ? '#b91c1c' : '#111827'}">${FM.FLAG_LABEL[f]}</p>` : ''}
    ${FM.isAmish(r) ? '<p style="margin:6px 0;font-weight:800;color:#8b5e34">AMISH-PG</p>' : ''}
    <div style="display:grid;gap:6px;margin-top:8px">
      ${f !== 'dnc' ? '<button class="btn" type="button" data-m="dnc" style="min-height:42px;border-color:#b91c1c;color:#b91c1c">Mark Do Not Call</button>' : ''}
      ${f !== 'nt' ? '<button class="btn" type="button" data-m="nt" style="min-height:42px;border-color:#111827;color:#111827">Mark No Trespassing</button>' : ''}
      ${f ? '<button class="btn" type="button" data-m="none" style="min-height:42px">Clear mark</button>' : ''}
      ${(T().coords || {})[r.id] && origSpot(r) ? '<button class="btn" type="button" data-back="1" style="min-height:42px">Move back to its original spot</button>' : ''}
      ${FM.isAmish(r) ? '<button class="btn" type="button" data-am="0" style="min-height:42px">Clear AMISH-PG</button>' : '<button class="btn" type="button" data-am="1" style="min-height:42px;border-color:#8b5e34;color:#8b5e34">Mark AMISH-PG</button>'}
      <button class="btn danger" type="button" data-rm="1" style="min-height:42px">Remove this house</button>
    </div>`;
  el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
    const t = T(); t.marks = t.marks || {}; t.marks[r.id] = b.dataset.m; save(); popup.remove(); render();
    toast(b.dataset.m === 'none' ? `Mark cleared on ${r.num} ${r.st}.` : `${r.num} ${r.st} marked ${FM.FLAG_LABEL[b.dataset.m]}. Send the territory again so publishers see it.`, 6000);
  });
  const mb = el.querySelector('[data-back]'); if (mb) mb.onclick = () => { const t = T(); delete t.coords[r.id]; save(); popup.remove(); render(); toast(`${r.num} ${r.st} is back in its original spot.`); };
  el.querySelector('[data-am]').onclick = e => {
    const t = T(), on = e.target.dataset.am === '1'; t.amish = t.amish || {}; t.amish[r.id] = on; save(); popup.remove(); render();
    toast(on ? `${r.num} ${r.st} marked AMISH-PG. Make the NW Scheduler file in step 6 to update NW Scheduler, and send the territory again so publishers see it.` : `AMISH-PG cleared on ${r.num} ${r.st}.`, 7000);
  };
  el.querySelector('[data-rm]').onclick = () => {
    const t = T(); t.removed = t.removed || []; t.removed.push(r.id); if (r.county) t.removed.push(r.county);
    save(); popup.remove(); render(); toast(`${r.num} ${r.st} removed. You can bring it back in step 3.`);
  };
  popup = new maplibregl.Popup({ closeButton: true, maxWidth: '300px', offset: 14 }).setLngLat([r.lon, r.lat]).setDOMContent(el).addTo(map);
}
/* ---------- boundary line strength ---------- */
$('#bStrength').value = S.bStrength == null ? 100 : S.bStrength;
const applyStrength = () => FM.setBoundaryStrength(map, (+$('#bStrength').value) / 100);
$('#bStrength').addEventListener('input', () => { S.bStrength = +$('#bStrength').value; applyStrength(); });
$('#bStrength').addEventListener('change', save);
map.on('style.load', () => setTimeout(applyStrength, 50)); map.on('load', () => setTimeout(applyStrength, 50));

/* ---------- print the territory map with the roads around it ---------- */
$('#printMap').addEventListener('click', async () => {
  const t = T(); if (!t) return; const b = t.boundary || [];
  if (b.length < 3) return toast('Draw the boundary first.');
  if (!window.jspdf) return toast('Still loading. Try again in a moment.');
  const btn = $('#printMap'); btn.disabled = true; btn.textContent = 'Making the PDF…';
  try {
    const lons = b.map(p => p[0]), lats = b.map(p => p[1]), bb = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
    const midLat = (bb[0][1] + bb[1][1]) / 2, land = (bb[1][0] - bb[0][0]) * Math.cos(midLat * Math.PI / 180) > (bb[1][1] - bb[0][1]);
    const PW = land ? 792 : 612, PH = land ? 612 : 792, M = 30, TH = 30, LH = 84; // page, margin, title band, roads band (pt)
    const boxW = PW - 2 * M, boxH = PH - 2 * M - TH - LH;
    const el = $('#smap'), old = el.getAttribute('style') || '', view = { center: map.getCenter(), zoom: map.getZoom() };
    const pxW = 1100, pxH = Math.round(pxW * boxH / boxW);
    el.style.width = pxW + 'px'; el.style.height = pxH + 'px'; el.style.flex = 'none'; map.resize();
    const HL = ['houses-hit', 'houses-sel', 'houses-dot', 'houses-label', 'vertices', 'st911-label'];
    const showH = $('#pmHouses').checked;
    HL.forEach(l => { try { if (!showH || l === 'vertices' || l === 'houses-label' || l === 'st911-label') map.setLayoutProperty(l, 'visibility', 'none'); } catch (e) {} });
    FM.setBoundaryStrength(map, 1);
    const undoLook = FM.printLook(map);
    map.fitBounds(bb, { padding: 40, animate: false, maxZoom: 18 });
    await new Promise(r => { map.once('idle', r); map.triggerRepaint(); setTimeout(r, 6000); });
    const roads = FM.boundaryRoads(map, b, rows());
    const src = map.getCanvas(), dpr = src.width / src.clientWidth;
    const cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height;
    const g = cv.getContext('2d'); g.drawImage(src, 0, 0);
    // Street names drawn along each street, longest first, skipping any that would overlap.
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const placed = [], boxOf = (x, y, w, a) => { const c = Math.abs(Math.cos(a)), s2 = Math.abs(Math.sin(a)), hw = (w * c + 14 * s2) / 2, hh = (w * s2 + 14 * c) / 2; return [x - hw, y - hh, x + hw, y + hh]; };
    const hits = q => placed.some(o => q[0] < o[2] + 4 && q[2] > o[0] - 4 && q[1] < o[3] + 4 && q[3] > o[1] - 4);
    for (const l of FM.streetLabels(map, rows()).sort((a, c) => c.len - a.len)) {
      let spot = null, size = 15, w = 0;
      for (const fs of [15, 12, 10]) {
        g.font = `700 ${fs * dpr}px Helvetica, Arial, sans-serif`; w = g.measureText(l.name).width / dpr;
        spot = [0, 20, -20, 40, -40, 70, -70].map(d => [l.x + Math.cos(l.angle) * d, l.y + Math.sin(l.angle) * d]).find(([x, y]) => !hits(boxOf(x, y, w, l.angle)));
        if (spot) { size = fs; break; }
      }
      if (!spot) continue;
      placed.push(boxOf(spot[0], spot[1], w, l.angle));
      g.save(); g.translate(spot[0] * dpr, spot[1] * dpr); g.rotate(l.angle); g.font = `700 ${size * dpr}px Helvetica, Arial, sans-serif`;
      g.lineWidth = (size / 3) * dpr; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.strokeText(l.name, 0, 0); g.fillStyle = '#1f2937'; g.fillText(l.name, 0, 0); g.restore();
    }
    undoLook();
    HL.forEach(l => { try { map.setLayoutProperty(l, 'visibility', 'visible'); } catch (e) {} });
    el.setAttribute('style', old); map.resize(); map.jumpTo(view); applyStrength(); drawBoundary();

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: land ? 'landscape' : 'portrait' });
    const title = `Territory ${t.meta.catName || ''} ${t.meta.num || ''}`.replace(/\s+/g, ' ').trim();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text(title, M, M + 16);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(`${rows().length} houses  ·  printed ${FM.today()}`, PW - M, M + 16, { align: 'right' });
    doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', M, M + TH, boxW, boxH); doc.setDrawColor(0); doc.rect(M, M + TH, boxW, boxH);
    let y = M + TH + boxH + 18;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Boundary roads', M, y); y += 15;
    doc.setFontSize(10.5);
    if (!roads.length) { doc.setFont('helvetica', 'normal'); doc.text('No road names were found along the boundary (the map may not have loaded fully). Try again with signal.', M, y); }
    else {
      const line = roads.map(r => `${r.side}: ${r.names.join(', ')}`).join('   ·   ');
      doc.setFont('helvetica', 'normal'); doc.splitTextToSize(line, boxW).slice(0, 4).forEach(ln => { doc.text(ln, M, y); y += 13; });
    }
    FM.shareOrDownload(`${title} map.pdf`, doc.output('blob'), 'application/pdf', title);
    $('#pmInfo').textContent = roads.length ? 'Boundary roads: ' + roads.map(r => `${r.side}: ${r.names.join(', ')}`).join(' · ') : 'No road names found along the boundary.';
  } catch (e) { console.error('printMap', e); toast("Couldn't make the map PDF. Try again.", 5000); }
  finally { btn.disabled = false; btn.textContent = 'Print map with boundary roads (PDF)'; }
});

/* ---------- drag boundary corners ---------- */
let vtxDragEnd = 0;
const box = (p, r) => [[p.x - r, p.y - r], [p.x + r, p.y + r]];
function startVtxDrag(e) {
  if (mode !== 'draw' || (e.points && e.points.length !== 1)) return;
  const t = T(); if (!t) return;
  const f = map.queryRenderedFeatures(box(e.point, 9), { layers: ['vertices'] }).sort((a, b) => a.properties.mid - b.properties.mid)[0]; if (!f) return;
  e.preventDefault();
  let i = f.properties.i, moved = false; const isMid = f.properties.mid === true || f.properties.mid === 'true', start = e.point;
  map.getCanvas().style.cursor = 'grabbing';
  const move = ev => {
    if (!moved && Math.hypot(ev.point.x - start.x, ev.point.y - start.y) < 4) return;
    if (!moved && isMid) { t.boundary.splice(i + 1, 0, null); i = i + 1; }
    moved = true; t.boundary[i] = [+ev.lngLat.lng.toFixed(6), +ev.lngLat.lat.toFixed(6)]; drawBoundary();
  };
  const up = () => { map.off('mousemove', move); map.off('touchmove', move); map.getCanvas().style.cursor = ''; if (moved) { vtxDragEnd = Date.now(); save(); drawBoundary(); } };
  map.on('mousemove', move); map.on('touchmove', move);
  map.once(e.type === 'touchstart' ? 'touchend' : 'mouseup', up);
}
map.on('mousedown', 'vertices', startVtxDrag);
map.on('touchstart', 'vertices', startVtxDrag);
map.on('mouseenter', 'vertices', () => { if (mode === 'draw') map.getCanvas().style.cursor = 'grab'; });
map.on('mouseleave', 'vertices', () => { map.getCanvas().style.cursor = ''; });
map.getCanvasContainer().addEventListener('contextmenu', e => {
  if (mode !== 'draw') { // right-click a house dot: open its menu (mark DNC, No Trespassing, AMISH-PG …)
    if (mode) return; const rc = map.getCanvas().getBoundingClientRect(), p = { x: e.clientX - rc.left, y: e.clientY - rc.top };
    const f = map.queryRenderedFeatures(box(p, 8), { layers: ['houses-hit'] })[0];
    if (!f) { e.preventDefault(); spotMenu(map.unproject([p.x, p.y])); return; }
    const r = rows().find(x => String(x.id) === String(f.properties.id)); if (!r) return;
    e.preventDefault(); houseMenu(r); return;
  }
  const t = T(); if (!t) return;
  const r = map.getCanvas().getBoundingClientRect(), pt = { x: e.clientX - r.left, y: e.clientY - r.top };
  const f = map.queryRenderedFeatures(box(pt, 9), { layers: ['vertices'] }).find(x => !(x.properties.mid === true || x.properties.mid === 'true')); if (!f) return;
  e.preventDefault(); if (t.boundary.length <= 3) return toast('A boundary needs at least 3 corners.');
  t.boundary.splice(f.properties.i, 1); save(); drawBoundary();
});

map.on('mousedown', 'houses-hit', startDrag);
map.on('touchstart', 'houses-hit', startDrag);

/* ---------- KML boundary ---------- */
$('#pickKml').addEventListener('click', () => $('#fKml').click());
$('#fKml').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; const t = T(); if (!f || !t) return;
  const doc = new DOMParser().parseFromString(await f.text(), 'application/xml');
  const want = String(t.meta.num);
  const pms = [...doc.getElementsByTagName('Placemark')].filter(p => p.getElementsByTagName('coordinates').length);
  const pm = pms.find(p => { const n = p.getElementsByTagName('name')[0]; return n && (n.textContent.match(/\d+/) || [])[0] === want; }) || (pms.length === 1 ? pms[0] : null);
  if (!pm) return toast(`No boundary for territory ${want} found in that file.`, 5000);
  const pts = pm.getElementsByTagName('coordinates')[0].textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(p => p.length >= 2 && !isNaN(p[0]));
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  t.boundary = pts.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]); save(); render(true);
  toast('Boundary loaded.');
});

/* ---------- step 3: county 911 address points ---------- */
const title = s => String(s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
function countyRow(a, g) {
  const code = String(a.dlgf_prop_class_code || '');
  const type = /^40[0-3]/.test(code) ? 'Apartment' : /^[34]/.test(code) ? 'Business' : /^6/.test(code) ? 'Other' : 'House';
  const base = String(a.add_number != null ? a.add_number : a.geohousenum || '').trim() + (a.addnum_suf ? String(a.addnum_suf).trim() : '');
  const unit = a.geounit ? String(a.geounit).trim() : '';
  // e.g. "E" + "County Road" + "400" + "N" = "E County Road 400 N"; "SE" + "Main" + "Street" = "SE Main Street"
  const st = [a.geopredir, title(a.st_premod), a.st_pretyp, a.st_presep, title(a.st_name || a.geostreetname), a.st_postyp || title(a.geostreettype), a.geosufdir, title(a.st_posmod)]
    .map(x => (x == null ? '' : String(x).trim())).filter(Boolean).join(' ');
  return { id: 'c' + a.objectid, base: base.toUpperCase(), num: base + (unit ? ' #' + unit : ''), st, city: title(a.post_comm || a.geocity || ''), zip: a.geozip || a.esri_zip || '', state: 'IN', type, status: 'Available', notes: '', lat: +g.y.toFixed(6), lon: +g.x.toFixed(6) };
}
$('#getHouses').addEventListener('click', async () => {
  const t = T(); if (!t || (t.boundary || []).length < 3) return;
  const btn = $('#getHouses'); btn.disabled = true; btn.textContent = 'Getting houses…';
  try {
    const ring = [...t.boundary, t.boundary[0]];
    const geometry = JSON.stringify({ rings: [ring], spatialReference: { wkid: 4326 } });
    const fields = 'objectid,add_number,addnum_suf,geohousenum,geounit,geopredir,st_premod,st_pretyp,st_presep,st_name,geostreetname,st_postyp,geostreettype,geosufdir,st_posmod,post_comm,geocity,geozip,esri_zip,dlgf_prop_class_code';
    let offset = 0, got = [];
    for (;;) {
      const body = new URLSearchParams({ where: '1=1', geometry, geometryType: 'esriGeometryPolygon', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: fields, outSR: '4326', returnGeometry: 'true', f: 'json', resultOffset: String(offset), resultRecordCount: '1000' });
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 45000);
      let r; try { r = await fetch(AP_URL, { method: 'POST', body, signal: ctl.signal }); } finally { clearTimeout(tm); }
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || 'error');
      got = got.concat(j.features || []);
      if (!j.exceededTransferLimit || !(j.features || []).length) break;
      offset += j.features.length;
    }
    const withBiz = $('#withBiz').checked, seen = new Set(), list = [];
    for (const f of got) {
      const row = countyRow(f.attributes, f.geometry);
      if (!row.base || !row.st) continue;
      if (!withBiz && row.type !== 'House') continue;
      const k = (row.num + ' ' + row.st).toUpperCase(); if (seen.has(k)) continue; seen.add(k);
      list.push(row);
    }
    t.county = list.concat((t.county || []).filter(c => c.added && !list.some(x => x.base === c.base && looseSame(x.st, c.st)))); relink(t); save(); render(true);
    toast(`${list.length} houses found inside the boundary.`, 5000);
  } catch (err) {
    toast(navigator.onLine
      ? "Indiana's address server (gisdata.in.gov) isn't responding right now. This is on the state's end, not yours. Your boundary is saved. Try again later."
      : 'Your computer is offline. Connect to the internet and try again.', 9000);
  }
  btn.disabled = false; btn.textContent = 'Get houses inside the boundary';
});

/* ---------- step 4: NW Scheduler ---------- */
$('#pickNws').addEventListener('click', () => $('#fNws').click());
$('#fNws').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; const t = T(); if (!f || !t) return;
  const all = FM.csvObjects(await f.text());
  if (!all.length || !('TerritoryAddressID' in all[0]) || !('Street' in all[0])) return toast('That does not look like a NW Scheduler territory address export.', 5000);
  let mine = all.filter(r => r.TerritoryAddressID && keyOf(r.CategoryCode, r.TerritoryNumber) === S.current);
  if (!mine.length) {
    const keys = [...new Set(all.map(r => keyOf(r.CategoryCode, r.TerritoryNumber)))];
    if (keys.length === 1 && confirm) mine = all.filter(r => r.TerritoryAddressID);
    if (!mine.length) return toast(`That file has no addresses for ${t.meta.catName} ${t.meta.num}.`, 5000);
    toast(`Note: that file is for ${keys[0]}, not ${S.current}. Using it anyway.`, 6000);
  }
  const r0 = mine[0];
  Object.assign(t.meta, { tid: r0.TerritoryID || t.meta.tid, catName: r0.Category || t.meta.catName });
  t.nws = mine.map(r => ({ id: r.TerritoryAddressID, name: r.Name || '', num: r.Number, st: (r.Street || '').replace(/\bSteet\b/, 'Street'), city: r.Suburb || r.City || '', zip: r.PostalCode, state: r.State, type: r.Type || 'House', lang: r.Language || '', status: FM.cleanStatus(r.Status || ''), notes: r.Notes || '' }));
  relink(t); save(); render(true);
});

/* ---------- notes back from a publisher: apply Do Not Call / No Trespassing to the territory ---------- */
$('#pickPub').addEventListener('click', () => $('#fPub').click());
function applyNoteRows(t, list) {
  const all = rows(t), key = (n, st) => String(n).trim().toUpperCase() + '|' + core(st).join(' ');
  let dnc = 0, nt = 0, am = 0, miss = 0; t.marks = t.marks || {};
  for (const x of list) {
    const isD = /do ?not ?call|^dnc$/i.test(x.Status || ''), isT = /trespass/i.test(x.Notes || '') || /^(custom ?3|no ?trespassing)$/i.test(x.Status || '');
    const isA = /^(custom ?1|amish)/i.test(String(x.Status || '').trim()); // a publisher tapped Amish-PG
    if (!isD && !isT && !isA) continue;
    const r = all.find(r => x.TerritoryAddressID && r.nwsId === x.TerritoryAddressID) || all.find(r => key(r.num, r.st) === key(x.Number, x.Street));
    if (!r) { miss++; continue; }
    if (isA) { t.amish = t.amish || {}; if (!FM.isAmish(r)) am++; t.amish[r.id] = true; }
    if (isD) { t.marks[r.id] = 'dnc'; dnc++; } else if (isT && r.flag !== 'dnc') { t.marks[r.id] = 'nt'; nt++; }
  }
  return { dnc, nt, am, miss };
}
$('#fPub').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; const t = T(); if (!f || !t) return;
  const list = FM.csvObjects(await f.text());
  if (!list.length || !('Street' in list[0])) return toast('That does not look like a notes file from Field Map.', 5000);
  const r = applyNoteRows(t, list);
  save(); render();
  toast(`${r.dnc} Do Not Call, ${r.nt} No Trespassing and ${r.am} AMISH-PG marks added to ${t.meta.catName} ${t.meta.num}.${r.miss ? ` ${r.miss} houses weren't found.` : ''} Also import the file into NW Scheduler.`, 8000);
});

/* ---------- one-tap: sign in, connect phones, assign, notes inbox ---------- */
let session = FM.load('fs.session', null), phones = [];
const signedIn = () => FM.cloudOn() && session && session.access_token;
async function token() {
  if (!session) throw new Error('signed out');
  if (Date.now() > (session.expires_at || 0) - 60000) {
    try { const r = await FM.sb.refresh(session.refresh_token); session = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Date.now() + r.expires_in * 1000, email: session.email }; FM.save('fs.session', session); }
    catch (e) { session = null; localStorage.removeItem('fs.session'); renderCloud(); throw e; }
  }
  return session.access_token;
}
async function ensureServantKey() {
  if (!S.keys) { S.keys = await FM.keys.make(); save(); }
  const tk = await token();
  const cur = await FM.sb.select('servant_key', 'id=eq.1&select=pubkey', tk);
  if (!cur.length || cur[0].pubkey !== S.keys.pub) await FM.sb.upsert('servant_key', [{ id: 1, pubkey: S.keys.pub }], tk);
}
$('#cSignIn').addEventListener('click', async () => {
  const email = $('#cEmail').value.trim(), pw = $('#cPass').value;
  if (!email || !pw) return toast('Enter your email and password.');
  try {
    const r = await FM.sb.signIn(email, pw);
    session = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Date.now() + r.expires_in * 1000, email };
    FM.save('fs.session', session); $('#cPass').value = '';
    await ensureServantKey(); await loadCloud(); toast('Signed in.');
  } catch (e) { toast(/invalid/i.test(e.message) ? 'Email or password is not right.' : 'Could not sign in: ' + e.message, 6000); }
});
$('#cSignOut').addEventListener('click', () => { session = null; localStorage.removeItem('fs.session'); renderCloud(); });
async function loadCloud() {
  if (!signedIn()) return renderCloud();
  try {
    const tk = await token();
    phones = await FM.sb.select('devices', 'paired=eq.true&select=id,publisher,pubkey,last_seen&order=publisher', tk);
    renderCloud(); await loadHolders(); await loadInbox();
  } catch (e) { renderCloud(); }
}
function renderCloud() {
  const on = FM.cloudOn();
  $('#cloudBox').classList.toggle('hidden', !on);
  $('#cloudOut').classList.toggle('hidden', !!signedIn());
  $('#cloudIn').classList.toggle('hidden', !signedIn());
  $('#assignBox').classList.toggle('hidden', !signedIn());
  $('#notesBox').classList.toggle('hidden', !signedIn());
  if (!signedIn()) return;
  $('#cWho').textContent = `Signed in as ${session.email}.`;
  const ago = d => { if (!d) return 'not yet'; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' hr ago' : Math.round(m / 1440) + ' days ago'; };
  $('#phones').innerHTML = phones.length ? phones.map(p => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:6px 0"><span><strong>${esc(p.publisher || 'Unnamed')}</strong><br><span class="hint">Last checked in ${esc(ago(p.last_seen))}</span></span><button class="btn danger" type="button" data-unpair="${esc(p.id)}" style="min-height:40px">Remove</button></div>`).join('') : '<p class="hint">No phones connected yet.</p>';
  $$('[data-unpair]').forEach(b => b.addEventListener('click', async () => {
    const ph = phones.find(x => x.id === b.dataset.unpair);
    if (!confirmIt(`Remove ${ph.publisher}'s phone? Territories assigned to it are taken back. Their own notes stay on their phone.`)) return;
    try { await FM.sb.remove('devices', 'id=eq.' + ph.id, await token()); await loadCloud(); toast('Phone removed.'); } catch (e) { toast('Could not remove: ' + e.message); }
  }));
  $('#aWho').innerHTML = phones.length ? phones.map(p => `<option value="${esc(p.id)}">${esc(p.publisher || 'Unnamed')}</option>`).join('') : '<option value="">Connect a phone first</option>';
}
const confirmIt = msg => window.confirm(msg);
// A ready-to-send message with the publisher app's link (never the servant page).
const APP_MSG = () => `Here's the link for our territory map app, Field Map: ${new URL('./', location.href).href}\n\nOpen it on your phone, then add it to your Home Screen (iPhone: Share > Add to Home Screen. Android: menu > Add to Home screen). Open Field Map from the new icon and send me the code it shows, and I'll connect it.`;
$('#pLink').addEventListener('click', async () => {
  const text = APP_MSG();
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into a text or an email.', 5000); }
  catch (e) {
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e2) { if (e2.name === 'AbortError') return; } }
    window.prompt('Copy this message:', text);
  }
});
$('#pConnect').addEventListener('click', async () => {
  const code = $('#pCode').value.toUpperCase().replace(/[^A-Z0-9]/g, ''), name = $('#pName').value.trim();
  if (code.length !== 6 || !name) return toast("Enter the phone's 6-character code and the publisher's name.");
  try {
    const tk = await token();
    const found = await FM.sb.select('devices', `code=eq.${code}&select=id,paired`, tk);
    if (!found.length) return toast("No phone with that code. Check the code, and make sure the publisher's phone has signal.", 6000);
    await FM.sb.update('devices', 'id=eq.' + found[0].id, { paired: true, publisher: name }, tk);
    $('#pCode').value = ''; $('#pName').value = '';
    await loadCloud(); toast(`${name}'s phone is connected. It will show "Connected" within a minute.`, 6000);
  } catch (e) { toast('Could not connect: ' + e.message, 6000); }
});
$('#pCode').addEventListener('input', e => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); e.target.value = v.length > 3 ? v.slice(0, 3) + '-' + v.slice(3) : v; });

$('#aGo').addEventListener('click', async () => {
  const t = T(), ph = phones.find(p => p.id === $('#aWho').value);
  if (!t || !rows().length) return toast('Fill in the houses first.');
  if (!ph) return toast('Connect a phone first.');
  const btn = $('#aGo'); btn.disabled = true; btn.textContent = 'Assigning…';
  try {
    const tk = await token(), k = S.current;
    const key = await FM.keys.shared(S.keys.priv, ph.pubkey);
    const payload = await FM.keys.seal(key, await FM.encodePack(buildPack()));
    // Replace an earlier copy on the same phone, so it updates instead of doubling.
    await FM.sb.update('assignments', `device_id=eq.${ph.id}&territory=eq.${encodeURIComponent(k)}&returned_at=is.null`, { returned_at: new Date().toISOString() }, tk);
    await FM.sb.insert('assignments', [{ device_id: ph.id, territory: k, payload }], tk);
    await loadHolders();
    toast(`${t.meta.catName} ${t.meta.num} assigned to ${ph.publisher}. It appears on their phone the next time it has signal.`, 7000);
  } catch (e) { toast('Could not assign: ' + e.message, 6000); }
  btn.disabled = false; btn.textContent = 'Assign territory';
});
async function loadHolders() {
  const t = T(); if (!signedIn() || !t) { $('#holders').innerHTML = ''; return; }
  try {
    let list;
    try { list = await FM.sb.select('assignments', `territory=eq.${encodeURIComponent(S.current)}&returned_at=is.null&select=id,device_id,created_at,shared_by&order=created_at`, await token()); }
    catch (e) { list = await FM.sb.select('assignments', `territory=eq.${encodeURIComponent(S.current)}&returned_at=is.null&select=id,device_id,created_at&order=created_at`, await token()); } // before the sharing setup
    // The first copy you assigned is the responsible publisher; everyone else is helping (shared copies show who shared them).
    list.sort((a, b) => (!!a.shared_by - !!b.shared_by) || String(a.created_at).localeCompare(String(b.created_at)));
    const lead = list.find(a => !a.shared_by), nm = id => { const p = phones.find(x => x.id === id); return p ? p.publisher : 'a removed phone'; };
    $('#holders').innerHTML = list.length ? '<p class="lbl">Checked out to</p>' + list.map(a => { const role = list.length > 1 ? (a === lead ? ' <span class="ok">· responsible</span>' : ` <span class="hint">· helping${a.shared_by ? ', shared by ' + esc(nm(a.shared_by)) : ''}</span>`) : ''; return `<div class="row" style="justify-content:space-between;padding:4px 0"><span>${esc(nm(a.device_id))}${role} <span class="hint">since ${esc(new Date(a.created_at).toLocaleDateString())}</span></span><button class="btn" type="button" data-ret="${a.id}" style="min-height:40px">Turn in</button></div>`; }).join('') : '<p class="hint">Not checked out to anyone.</p>';
    $$('[data-ret]').forEach(b => b.addEventListener('click', async () => {
      try {
        const tk = await token(), now = new Date().toISOString(), a = list.find(x => String(x.id) === b.dataset.ret);
        await FM.sb.update('assignments', 'id=eq.' + b.dataset.ret, { returned_at: now }, tk);
        // Copies this publisher shared end with theirs.
        if (a && !a.shared_by) { try { await FM.sb.update('assignments', `shared_by=eq.${a.device_id}&territory=eq.${encodeURIComponent(S.current)}&returned_at=is.null`, { returned_at: now }, tk); } catch (e) {} }
        await loadHolders(); toast("Turned in. It's removed from their phone the next time it has signal. Their own notes stay."); } catch (e) { toast('Could not turn in: ' + e.message); }
    }));
  } catch (e) { $('#holders').innerHTML = ''; }
}
let waiting = [];
async function loadInbox() {
  if (!signedIn()) return;
  try {
    const all = await FM.sb.select('notes', 'processed_at=is.null&select=id,device_id,territory,payload,created_at&order=created_at', await token());
    waiting = all;
    const by = {}; for (const n of all) by[n.territory] = (by[n.territory] || 0) + 1;
    $('#inbox').innerHTML = all.length ? 'Notes waiting: ' + Object.entries(by).map(([k, c]) => `<strong>${esc(k)}</strong> (${c})`).join(', ') : 'No notes waiting.';
    const mine = all.filter(n => n.territory === S.current);
    const names = [...new Set(mine.map(n => (phones.find(p => p.id === n.device_id) || {}).publisher || 'a publisher'))];
    $('#notesInfo').innerHTML = mine.length ? `<strong>${mine.length}</strong> ${mine.length === 1 ? 'send' : 'sends'} waiting from ${esc(names.join(', '))}.` : 'No notes waiting for this territory.';
    $('#nDownload').disabled = !mine.length;
  } catch (e) { $('#notesInfo').textContent = 'Could not check for notes.'; }
}
$('#nDownload').addEventListener('click', async () => {
  const t = T(), mine = waiting.filter(n => n.territory === S.current); if (!t || !mine.length) return;
  try {
    const merged = new Map(), extra = new Map(); let cols = FM.NWS_COLS, bad = 0;
    for (const n of mine) {
      const ph = phones.find(p => p.id === n.device_id);
      const dev = ph || (await FM.sb.select('devices', 'id=eq.' + n.device_id + '&select=pubkey', await token()))[0];
      let body; try { body = JSON.parse(await FM.keys.open(await FM.keys.shared(S.keys.priv, dev.pubkey), n.payload)); } catch (e) { bad++; continue; }
      cols = body.cols || cols;
      for (const r of body.rows) {
        const k = r.TerritoryAddressID || (r.Number + '|' + r.Street).toUpperCase();
        // Later sends win for status; every publisher's added notes are kept.
        const prev = merged.get(k);
        const parts = new Set([...(prev ? String(prev.Notes || '').split(' | ') : []), ...String(r.Notes || '').split(' | ')].filter(Boolean));
        merged.set(k, Object.assign({}, prev || {}, r, { Notes: [...parts].join(' | ') }));
      }
    }
    const list = [...merged.values()];
    if (!list.length) return toast(bad ? "Those notes couldn't be read. The publisher may need to send again." : 'Nothing to download.', 6000);
    FM.shareOrDownload(`${t.meta.cat}-${t.meta.num} notes for NW Scheduler ${FM.isoDay()}.csv`, FM.toCSV(cols, list), 'text/csv', 'Notes for NW Scheduler');
    const r = applyNoteRows(t, list); save(); render();
    const tk = await token();
    await FM.sb.update('notes', 'id=in.(' + mine.map(n => n.id).join(',') + ')', { processed_at: new Date().toISOString() }, tk);
    await loadInbox();
    toast(`Saved to Downloads (${list.length} houses). Import it into NW Scheduler.${r.dnc + r.nt + r.am ? ` ${r.dnc} Do Not Call, ${r.nt} No Trespassing and ${r.am} AMISH-PG marked here.` : ''}${bad ? ` ${bad} sends couldn't be read.` : ''}`, 8000);
  } catch (e) { toast('Could not download the notes: ' + e.message, 6000); }
});
setInterval(() => { if (!document.hidden && signedIn()) loadInbox(); }, 120000);

/* ---------- owner names from the county's property export ---------- */
const ENTITY = /\b(LLC|L\.L\.C|INC|CORP|CORPORATION|COMPANY|CO\b|HOLDINGS|PROPERTIES|PROPERTY|RENTALS?|REAL ESTATE|REALTY|INVESTMENTS?|ENTERPRISES|PARTNERS|PARTNERSHIP|LP|LLP|BANK|CHURCH|MINISTRIES|ASSOCIATION|HABITAT|HOUSING|AUTHORITY|COUNTY|CITY|TOWN|STATE OF|SCHOOL|ESTATE OF|HEIRS|BROTHERS|FARMS?|LAND)\b/i;
function cleanName(raw) {
  let n = String(raw || '').trim();
  if (!n || /owner information is missing|^null$/i.test(n)) return '';
  // County files without commas: "Last  First   Second Person" (2 spaces after the last name, 3 between people).
  if (!n.includes(',') && /\S {2}\S/.test(n)) { const ppl = n.split(/ {3,}/); const [last, ...first] = ppl[0].split(/ {2,}/); n = `${last}, ${first.join(' ')}${ppl.length > 1 ? ' & ' + ppl.slice(1).join(' & ') : ''}`; }
  n = n.replace(/\s*\((h ?[&+] ?wf?|jtrs|jtfrs|jtwros|l\/e)\)/ig, '').replace(/;/g, ' &')
       .replace(/,?\s*\b(TICWR|TIC|JTRS|JTWROS|JTROS|JTFRS|TBE|H&W|H\+W)\b\.?/ig, '').replace(/\s+TOD\b.*$/i, '')
       .replace(/\s+(co[- ]?)?trustees?\b.*$/i, '').replace(/\s+(the\s+)?(revocable|irrevocable|amended|rev|irrev)\b.*$/i, '')
       .replace(/\s+(living|liv)\s+(trust|tr)\b.*$/i, '').replace(/\s+(trust|tr)$/i, '').replace(/\s+(etals?|et al|l\/e.*|and ca.*)$/i, '')
       .replace(/^the\s+/i, '').replace(/\s{2,}/g, ' ').replace(/[ ,&]+$/, '').trim();
  return n;
}
// Same owner even when the county spells it differently ("Miles, Walter E Jr." / "Miles, Walter Jr").
const ownerKey = nm => { const [last, rest = ''] = nm.toUpperCase().replace(/[.']/g, '').split(','); return last.trim() + '|' + (rest.trim().split(/\s+/)[0] || ''); };
const splitAddr = a => { const m = String(a || '').trim().replace(/\s+/g, ' ').match(/^(\d+[A-Z]?)((?: \d+)*) (.+)$/i); return m ? { nums: [m[1], ...m[2].split(' ').filter(Boolean)], st: m[3] } : null; };
$('#pickOwners').addEventListener('click', () => { if (!T()) return; if (!(T().county || []).length && !(T().nws || []).length) return toast('Fill in the houses first.'); $('#fOwners').click(); });
$('#fOwners').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; const t = T(); if (!f || !t) return;
  let table;
  try { table = /\.xlsx$/i.test(f.name) ? await FM.readXlsx(f) : FM.parseCSV(await f.text()); }
  catch (err) { return toast("That file couldn't be read. Use the Excel or CSV file downloaded from the county site.", 6000); }
  table = table.filter(r => r.some(c => String(c).trim()));
  if (!table.length) return toast('That file is empty.');
  // Find the columns (with or without a header row).
  const head = table[0].map(h => String(h).toLowerCase());
  const has = re => head.findIndex(h => re.test(h));
  // Field Map's own Letter list (Excel) with names typed in by hand (for example after looking owners up one by one).
  const iFirst = has(/^\s*first name\s*$/), iLast = has(/^\s*last name\s*$/), iHNum = has(/^\s*house number\s*$/), iHSt = has(/^\s*street\s*$/);
  if (iFirst >= 0 && iLast >= 0 && iHNum >= 0 && iHSt >= 0) {
    const all = rows(t), had = Object.keys(t.names || {}).length;
    const adding = had > 0 && window.confirm(`${had} owner names are already loaded for this territory.\n\nOK = add the names from this list to them.\nCancel = replace them with this list.`);
    const names = adding ? Object.assign({}, t.names) : {}; let filled = 0, missing = 0, blank = 0;
    for (const r of table.slice(1)) {
      const first = String(r[iFirst] || '').trim(), last = String(r[iLast] || '').trim(), num = String(r[iHNum] || '').trim(), st = String(r[iHSt] || '').trim();
      if (!num || !st) continue;
      if (!first && !last) { blank++; continue; }
      const h = all.find(x => String(x.num).toUpperCase() === num.toUpperCase() && (looseSame(x.st, st) || (x.cst && looseSame(x.cst, st))));
      if (!h) { missing++; continue; }
      names[h.id] = last && first ? `${last}, ${first}` : (last || first); filled++;
    }
    t.names = names; t.namesFrom = 'typed'; save();
    $('#namesRow').classList.remove('hidden');
    $('#ownerInfo').innerHTML = `<span class="ok">${filled} names loaded from your list</span>${adding ? `, ${Object.keys(names).length} in all` : ''}. ${blank} houses left blank (Resident).${missing ? ` ${missing} addresses in the list weren't found in this territory.` : ''}`;
    render(); return;
  }
  let iName = has(/owner name|^owner$|^name$|owner_name|deeded owner/), iProp = has(/property (street|address)|site address|prop.*addr|location address|parcel address|situs/), iMail = has(/mail|owner (street|address)|owner_addr/), iPCity = has(/property city|site city|situs city|location city/), iMCity = has(/owner city|mail.*city/);
  let body = table;
  if (iName >= 0 && (iProp >= 0 || iMail >= 0)) body = table.slice(1);
  else { iName = 0; iProp = 1; iMail = -1; iPCity = 2; iMCity = -1; } // no header: name, address, city
  const all = rows(t), key = (n, st) => String(n).toUpperCase() + '|' + core(st).join(' ');
  const findHouse = (num, st) => all.find(r => String(r.num).toUpperCase() === String(num).toUpperCase() && (key(r.num, r.st) === key(num, st) || looseSame(r.st, st)))
                              || all.find(r => r.cnum && String(r.cnum).toUpperCase() === String(num).toUpperCase() && looseSame(r.cst, st))
                              || numOnly(num);
  // Country roads often go by two names (Williams Rd / State Road 450). A house number of 3+ digits that appears
  // only once in this territory and only once in the county file is taken as the same house.
  const fileNums = {};
  for (const r of body) { const a = splitAddr(r[iProp]); if (a) for (const n of a.nums) { const k = String(n).toUpperCase(); (fileNums[k] = fileNums[k] || new Set()).add(core(a.st).join('')); } }
  const terrNums = {}; for (const r of all) { const k = String(r.num).toUpperCase(); terrNums[k] = (terrNums[k] || 0) + 1; }
  let byNum = 0;
  function numOnly(num) { const k = String(num).toUpperCase(); if (!/^\d{3,}/.test(k) || terrNums[k] !== 1 || (fileNums[k] || new Set()).size !== 1) return null; const h = all.find(r => String(r.num).toUpperCase() === k); if (h) byNum++; return h; }
  const town = v => String(v || '').toUpperCase().replace(/\s+IN\b.*$/, '').replace(/[^A-Z]/g, '');
  // Owners of two or more houses are likely landlords (used when the file has no mailing address).
  const houseCount = {};
  for (const r of body) { const a = splitAddr(r[iProp]); const nm = ownerKey(cleanName(r[iName])); if (a && cleanName(r[iName])) for (const n of a.nums) (houseCount[nm] = houseCount[nm] || new Set()).add(n + '|' + core(a.st).join(' ')); }
  // A big area may need two or more exports (the county site stops at 500 rows). Offer to add to what's loaded.
  const had = Object.keys(t.names || {}).length;
  const adding = had > 0 && window.confirm(`${had} owner names are already loaded for this territory.\n\nOK = add the names from this file to them (use this for a second part of the same area).\nCancel = replace them with this file.`);
  const names = adding ? Object.assign({}, t.names) : {}; let filled = 0, renter = 0, biz = 0, multi = 0, nohouse = 0, boxed = 0;
  for (const r of body) {
    const a = splitAddr(r[iProp]); if (!a) continue;
    const raw = String(r[iName] || ''), nm = cleanName(raw);
    for (const num of a.nums) {
      const h = findHouse(num, a.st); if (!h) { nohouse++; continue; }
      if (!nm || ENTITY.test(nm)) { biz++; continue; }
      if (iMail >= 0) {
        const mailRaw = String(r[iMail] || ''), m = splitAddr(mailRaw);
        // A post office box in the same town counts as living there, unless the owner has several houses.
        const box = /\b(P\.? ?O\.?|POST OFFICE)?\s*BOX\b|^RR\b|^R ?R \d/i.test(mailRaw) && iPCity >= 0 && iMCity >= 0 && town(r[iPCity]) && sameWord(town(r[iPCity]), town(r[iMCity])) && (houseCount[ownerKey(nm)] || new Set()).size <= 1;
        if (box) boxed++;
        else if (!m || !m.nums.includes(num) || !looseSame(m.st, a.st)) { renter++; continue; }
      }
      else if ((houseCount[ownerKey(nm)] || new Set()).size > 1) { multi++; continue; }
      if (!names[h.id]) { names[h.id] = nm; filled++; }
    }
  }
  // Someone whose mailing address is a house in this territory lives there, even if that house's parcel
  // has no number in the county file (Richardson owns lots on Chase Riffle and gets mail at 181).
  let viaMail = 0;
  if (iMail >= 0) for (const r of body) {
    const raw = String(r[iName] || ''), nm = cleanName(raw), m = splitAddr(r[iMail]);
    if (!nm || ENTITY.test(nm) || !m) continue;
    if (iMCity >= 0 && iPCity >= 0 && town(r[iMCity]) && town(r[iPCity]) && !sameWord(town(r[iMCity]), town(r[iPCity]))) continue;
    for (const num of m.nums) {
      const h = all.find(x => String(x.num).toUpperCase() === String(num).toUpperCase() && (looseSame(x.st, m.st) || (x.cst && looseSame(x.cst, m.st))));
      if (h && !names[h.id]) { names[h.id] = nm; filled++; viaMail++; }
    }
  }
  t.names = names; t.namesFrom = iMail >= 0 ? 'mailing' : 'property'; save();
  $('#namesRow').classList.remove('hidden');
  $('#ownerInfo').innerHTML = `${adding ? `<span class="ok">${filled} names added, ${Object.keys(names).length} in all.</span> ` : ''}${body.length >= 500 ? '<strong>This file has 500 rows, which is where the county site stops, so some parcels may be missing. Export the rest of the area as a second file and load it too (choose OK to add).</strong> ' : ''}<span class="ok">${adding ? Object.keys(names).length : filled} owner names matched</span> of ${all.length} houses. Left blank: ${biz} businesses or missing names${iMail >= 0 ? `, ${renter} owners who live elsewhere` : `, ${multi} owners of several houses (likely landlords)`}${nohouse ? `; ${nohouse} parcels not in this territory` : ''}.${boxed ? ` ${boxed} owners with a post office box in the same town were counted as living there.` : ''}${viaMail ? ` ${viaMail} more were found from the owner's mailing address.` : ''}${byNum ? ` ${byNum} houses were matched by house number only (the road has two names).` : ''}${iMail < 0 ? ' This file has no mailing address, so the app can\'t confirm who lives there. If the county site offers a mailing address column, include it for better results.' : ''}`;
  render();
});

// "Clark, Gary W Jr & Clark, Kimberly D" -> ["Gary W Jr & Kimberly D", "Clark"]; "Dyal, Deborah & Tolbert, Jesse" -> ["Deborah & Jesse Tolbert", "Dyal"]
// "Bowers, Ronald L. & Susan R. Reynolds" -> last "Bowers", people [Ronald L.], [Susan R., Reynolds]
function parseName(n) {
  n = String(n || '').trim(); const i = n.indexOf(',');
  if (i < 0) { const w = n.split(/\s+/); return w.length > 1 && !ENTITY.test(n) ? { last: w[w.length - 1], people: [{ first: w.slice(0, -1).join(' ') }] } : { last: n, people: [] }; }
  const last = n.slice(0, i).trim();
  const parts = [];
  for (const x of n.slice(i + 1).split(/\s*&\s*|\s+and\s+/i).map(x => x.trim().replace(/,\s*$/, '')).filter(Boolean)) {
    const c = x.indexOf(','), before = c > 0 ? x.slice(0, c).trim() : '', after = c > 0 ? x.slice(c + 1).trim() : '';
    if (c > 0 && /^(jr|sr|ii|iii|iv)\.?$/i.test(before)) parts.push(`${after} ${before}`);          // "Jr., Chester Phillip"
    else if (c > 0 && /^(jr|sr|ii|iii|iv)\.?$/i.test(after)) parts.push(`${before} ${after}`);      // "Walter E, Jr"
    else if (c > 0 && (/\s/.test(before) || /\.$/.test(before))) parts.push(before, after);           // "Jerry J., Susie D." = two people
    else parts.push(x);
  }
  const people = parts.filter(Boolean).map((x, k) => {
    const c = x.indexOf(',');
    if (c > 0) return { first: x.slice(c + 1).trim(), last2: x.slice(0, c).trim() };
    const w = x.split(/\s+/), lw = w[w.length - 1];
    if (k > 0 && w.length >= 2 && (lw.toUpperCase() === last.toUpperCase() || (lw.length >= 3 && last.toUpperCase().startsWith(lw.toUpperCase())))) return { first: w.slice(0, -1).join(' ') };   // "Rachel Hays"
    if (k > 0 && w.length >= 3 && lw.replace(/\./g, '').length > 2) return { first: w.slice(0, -1).join(' '), last2: lw }; // "Susan R. Reynolds"
    return { first: x };
  }).filter(p => p.first);
  people.forEach(p => { if (p.last2 && p.last2.toUpperCase() === last.toUpperCase()) delete p.last2; });
  return { last, people };
}
// For the Excel columns: "Clark, Gary W Jr & Clark, Kimberly D" -> ["Gary W Jr & Kimberly D", "Clark"]
function splitName(n) {
  if (!String(n || '').trim()) return ['', ''];
  const { last, people } = parseName(n);
  return [people.map(p => p.last2 ? `${p.first} ${p.last2}` : p.first).join(' & '), last];
}
// For envelopes: "Dyal, Deborah & Tolbert, Jesse" -> "Deborah Dyal & Jesse Tolbert"; "Jones, Michael G & Nancy L" -> "Michael G & Nancy L Jones"
function displayName(n) {
  if (!String(n || '').trim()) return '';
  const { last, people } = parseName(n); if (!people.length) return last;
  return people.some(p => p.last2) ? people.map(p => `${p.first} ${p.last2 || last}`).join(' & ') : `${people.map(p => p.first).join(' & ')} ${last}`;
}
if (!S.letterSet) S.letterSet = S.namedOnly ? 'named' : 'all';
$$('input[name=letterSet]').forEach(r => { r.checked = r.value === S.letterSet; r.addEventListener('change', () => { S.letterSet = r.value; save(); $('#handPages').innerHTML = ''; }); });
if (!S.skipStatus) S.skipStatus = ['Custom1', 'Custom2'];
if (!S.skipV2) { if (!S.skipStatus.includes('Custom2')) S.skipStatus.push('Custom2'); S.skipV2 = 1; }
$$('.skipSt').forEach(c => { c.checked = S.skipStatus.includes(c.value); c.addEventListener('change', () => { S.skipStatus = $$('.skipSt').filter(x => x.checked).map(x => x.value); save(); $('#handPages').innerHTML = ''; }); });
// Added to titles and file names so the Resident pages are easy to tell apart.
const setTag = () => S.letterSet === 'resident' ? ' Resident' : '';
function letterRows(t) {
  const L = { dnc: 'Do Not Call', nt: 'No Trespassing' };
  return rows(t).map(r => ({ amish: /amish/i.test([r.lang, r.type, r.status].join(' ')) || (S.skipStatus || []).includes(String(r.status).replace(/\s+/g, '')), num: r.num, st: r.st, town: r.city || '', state: r.state || '', zip: r.zip || '', city: [r.city, r.state].filter(Boolean).join(', ') + (r.zip ? ' ' + r.zip : ''), name: r.flag === 'dnc' ? '' : (t.names || {})[r.id] || '', note: L[r.flag] || '' }))
    .filter(r => !r.amish)
    .filter(r => S.letterSet === 'named' ? r.name : S.letterSet === 'resident' ? !r.name : true)
    .sort((a, b) => a.st.localeCompare(b.st) || String(a.num).localeCompare(String(b.num), undefined, { numeric: true }));
}
$('#letterXls').addEventListener('click', () => {
  const t = T(); if (!t) return;
  const csv = FM.toCSV(['First name', 'Last name', 'House number', 'Street', 'Town', 'State', 'Zip', 'Note'], letterRows(t).map(r => { const [first, last] = splitName(r.name); return { 'First name': first, 'Last name': last, 'House number': r.num, Street: r.st, Town: r.town, State: r.state, Zip: r.zip, Note: r.note }; }));
  FM.shareOrDownload(`${t.meta.catName || ''} ${t.meta.num || ''}${setTag()} letter list.csv`.trim(), csv, 'text/csv', 'Letter list');
});
$('#letterPdf').addEventListener('click', () => {
  const t = T(); if (!t || !window.jspdf) return toast('Still loading. Try again in a moment.');
  const doc = new jspdf.jsPDF({ unit: 'pt', format: 'letter' }), W = 612, H = 792, M = 40, list = letterRows(t);
  const title = `${t.meta.catName || 'Territory'} ${t.meta.num || ''}${setTag()}`.trim();
  const col = [M, M + 175, M + 285, W - M - 80], head = y => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(title + '  -  Letter writing', M, y);
    doc.setFontSize(10); y += 22; ['Address', 'City', 'Name', 'Note'].forEach((h, i) => doc.text(h, col[i], y));
    doc.setLineWidth(0.8); doc.line(M, y + 5, W - M, y + 5); doc.setFont('helvetica', 'normal'); return y + 20;
  };
  let y = head(M + 10), shown = 0;
  for (const r of list) {
    if (y > H - M) { doc.addPage(); y = head(M + 10); }
    doc.setFontSize(11); doc.setTextColor(0);
    const nm = doc.splitTextToSize(r.name, col[3] - col[2] - 8).slice(0, 2), extra = (nm.length - 1) * 13;
    if (y + extra > H - M) { doc.addPage(); y = head(M + 10); }
    doc.text(doc.splitTextToSize(`${r.num} ${r.st}`, 170)[0], col[0], y);
    doc.text(doc.splitTextToSize(r.city, 105)[0], col[1], y);
    doc.text(nm, col[2], y);
    if (r.note) { doc.setTextColor(190, 0, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(r.note, col[3], y); doc.setFont('helvetica', 'normal'); }
    y += extra; doc.setDrawColor(215); doc.setLineWidth(0.4); doc.line(M, y + 6, W - M, y + 6); y += 19; if (r.name) shown++;
  }
  doc.setTextColor(110); doc.setFontSize(9); doc.text(`${list.length} addresses, ${shown} with owner names. Blank names: renter, landlord, business or no match.`, M, H - 20);
  FM.shareOrDownload(`${t.meta.catName || ''} ${t.meta.num || ''}${setTag()} letter list.pdf`.trim(), doc.output('blob'), 'application/pdf', 'Letter list');
});

// Save single pages: into a folder named for the territory (Chrome / Edge on a computer), otherwise one zip file.
async function saveHandPages(list) {
  const t = T(); if (!t) return; if (!list.length) return toast('Tick at least one page.');
  const files = list.map(i => { const h = handDoc(t, i); return { name: `${h.title} page ${i + 1} of ${h.pages}.pdf`, blob: h.doc.output('blob'), title: h.title }; });
  const folderName = `${files[0].title} letter pages`;
  if (window.showDirectoryPicker) {
    let parent;
    try { parent = await window.showDirectoryPicker({ id: 'fm-letters', mode: 'readwrite' }); }
    catch (e) { return; } // cancelled
    try {
      const dir = await parent.getDirectoryHandle(folderName, { create: true });
      for (const f of files) { const w = await (await dir.getFileHandle(f.name, { create: true })).createWritable(); await w.write(f.blob); await w.close(); }
      return toast(`Saved ${files.length} page${files.length > 1 ? 's' : ''} in the folder "${folderName}".`, 6000);
    } catch (e) { toast("Couldn't save there. Saving a zip file instead.", 5000); }
  }
  const zip = await FM.makeZip(await Promise.all(files.map(async f => ({ name: `${folderName}/${f.name}`, data: new Uint8Array(await f.blob.arrayBuffer()) }))));
  FM.shareOrDownload(`${folderName}.zip`, zip, 'application/zip', folderName);
}
// Large print, 10 addresses per page, envelope style, for handing a page or two to each publisher.
function handDoc(t, only) {
  const list = letterRows(t).filter(r => r.note !== 'Do Not Call'), PER = 10;
  const pages = Math.ceil(list.length / PER);
  if (!list.length) return { pages: 0 };
  const doc = new jspdf.jsPDF({ unit: 'pt', format: 'letter' }), W = 612, H = 792, M = 46;
  const title = `${t.meta.catName || 'Territory'} ${t.meta.num || ''}${setTag()}`.trim(), top = 92, rowH = (H - top - 44) / PER;
  const which = only == null ? [...Array(pages).keys()] : [only];
  which.forEach((pg, n) => {
    if (n) doc.addPage();
    doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text(`${title}  -  Letter writing`, M, 52);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(13); doc.text(`Page ${pg + 1} of ${pages}`, W - M, 52, { align: 'right' });
    doc.setFontSize(11); doc.setTextColor(90); doc.text('Tick the box when the letter is written. Let your group overseer know when the letters have been sent.', M, 72);
    doc.setDrawColor(0); doc.setLineWidth(1); doc.line(M, 82, W - M, 82);
    list.slice(pg * PER, pg * PER + PER).forEach((r, i) => {
      const y = top + i * rowH, x = M + 40;
      doc.setDrawColor(60); doc.setLineWidth(1.2); doc.rect(M, y + 4, 20, 20);
      const who = r.name ? displayName(r.name) : 'Resident';
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(r.name ? 0 : 120);
      doc.text(doc.splitTextToSize(who, W - x - M)[0], x, y + 18);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(14); doc.setTextColor(0);
      doc.text(`${r.num} ${r.st}`, x, y + 37);
      doc.text(`${r.town}${r.town && (r.state || r.zip) ? ', ' : ''}${r.state} ${r.zip}`.trim(), x, y + 55);
      if (r.note) { doc.setFontSize(11); doc.setTextColor(150, 0, 0); doc.text('No Trespassing - letter only', W - M, y + 18, { align: 'right' }); doc.setTextColor(0); }
      if (i < PER - 1) { doc.setDrawColor(200); doc.setLineWidth(0.5); doc.line(M, y + rowH - 4, W - M, y + rowH - 4); }
    });
  });
  return { doc, pages, title };
}
// Large print, 10 addresses per page, envelope style. Also one button per page, so a single page can be emailed.
$('#letterHand').addEventListener('click', () => {
  const t = T(); if (!t || !window.jspdf) return toast('Still loading. Try again in a moment.');
  const { doc, pages, title } = handDoc(t); if (!pages) return toast('No addresses to print.');
  FM.shareOrDownload(`${title} hand-out pages.pdf`, doc.output('blob'), 'application/pdf', 'Hand-out pages');
  const box = $('#handPages');
  box.innerHTML = `<p class="hint" style="width:100%;margin:6px 0 0">Single pages, to email one to each publisher. Tick the pages you want, then save them.</p>
    <label class="row" style="gap:8px;font-size:17px;width:100%"><input type="checkbox" id="hpAll" style="width:24px;height:24px"> <strong>Select all</strong></label>
    <div class="row" id="hpList" style="gap:14px;flex-wrap:wrap;width:100%"></div>
    <button class="btn" type="button" id="hpSave">Save ticked pages to a folder</button>`;
  for (let i = 0; i < pages; i++) box.querySelector('#hpList').insertAdjacentHTML('beforeend', `<label class="row" style="gap:6px;font-size:17px"><input type="checkbox" class="hpPg" value="${i}" style="width:24px;height:24px"> Page ${i + 1}</label>`);
  const boxes = () => [...box.querySelectorAll('.hpPg')];
  box.querySelector('#hpAll').addEventListener('change', e => boxes().forEach(c => c.checked = e.target.checked));
  box.onchange = e => { if (e.target.classList.contains('hpPg')) box.querySelector('#hpAll').checked = boxes().every(c => c.checked); };
  box.querySelector('#hpSave').addEventListener('click', () => saveHandPages(boxes().filter(c => c.checked).map(c => +c.value)));
});

/* ---------- step 5: share ---------- */
function buildPack() {
  const t = T();
  return Object.assign({ v: 1 }, t.meta, {
    boundary: t.boundary && t.boundary.length > 2 ? t.boundary : null,
    addresses: rows().map(r => ({ id: r.id, num: r.num, st: r.st, city: r.city, zip: r.zip, state: r.state, name: '', type: r.type, status: r.status, notes: r.notes, lat: r.lat, lon: r.lon, flag: r.flag }))
  });
}
async function link() {
  const t = T(); if (!t || !rows().length) { toast('Fill in the houses first.'); return null; }
  const code = await FM.encodePack(buildPack());
  const url = new URL('index.html', location.href).href + '#t=' + code;
  $('#linkBox').value = url; $('#linkBox').classList.remove('hidden');
  return url;
}
$('#shareLink').addEventListener('click', async () => {
  const url = await link(); if (!url) return; const t = T();
  if (navigator.share) { try { await navigator.share({ title: `Territory ${t.meta.catName} ${t.meta.num}`, text: `Your territory ${t.meta.catName} ${t.meta.num}. Tap to open it in Field Map:`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it into a text or email to the publisher.'); } catch (e) { toast('Copy the link from the box below.'); }
});
$('#copyLink').addEventListener('click', async () => { const url = await link(); if (!url) return; try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it into a text or email.'); } catch (e) { $('#linkBox').select(); toast('Select the link in the box and copy it.'); } });
$('#saveFile').addEventListener('click', () => { if (!T() || !rows().length) return; const p = buildPack(); FM.shareOrDownload(`Territory ${p.cat}-${p.num}.json`, JSON.stringify(FM.packCompact(p)), 'application/json', 'Territory file'); });

/* ---------- step 6: NW Scheduler file ---------- */
$('#mkPins').addEventListener('click', () => {
  const t = T(); if (!t) return;
  const addMissing = $('#addMissing').checked, official = $('#official').checked;
  if (addMissing && (t.nws || []).length === 0 && !window.confirm("This territory isn't linked to NW Scheduler yet (step 4). If NW Scheduler already has addresses for it, adding houses now can make duplicates. Add them anyway?")) return;
  const mp = maybePairs(t);
  if (addMissing && mp.length && !window.confirm(`${mp.length} possible matches in step 4 haven't been checked (same house number, different street name). Adding houses now may duplicate them. Add anyway?`)) return;
  const COLS = ['TerritoryID', 'TerritoryNumber', 'CategoryCode', 'Category', 'TerritoryAddressID', 'Type', 'Status', 'Latitude', 'Longitude', 'Number', 'Street', 'Suburb', 'PostalCode', 'State', 'Notes'];
  const out = rows().filter(r => r.lat != null && (r.nwsId || addMissing || r.added)).map(r => ({
    TerritoryID: t.meta.tid, TerritoryNumber: t.meta.num, CategoryCode: t.meta.cat, Category: t.meta.catName,
    TerritoryAddressID: r.nwsId || '', Type: r.type || 'House', Status: r.status || 'Available', Latitude: r.lat, Longitude: r.lon,
    Number: official && r.cnum ? r.cnum : r.num, Street: official && r.cst ? r.cst : r.st, Suburb: r.city, PostalCode: r.zip, State: r.state, Notes: r.notes || ''
  }));
  if (!out.length) return toast((t.nws || []).length ? 'Nothing to send yet.' : 'Link to NW Scheduler in step 4 first, or tick "Also add houses".', 5000);
  FM.shareOrDownload(`${t.meta.cat}-${t.meta.num} for NW Scheduler.csv`, FM.toCSV(COLS, out), 'text/csv', 'For NW Scheduler');
  toast(`Saved "${t.meta.cat}-${t.meta.num} for NW Scheduler.csv" (${out.length} addresses) to Downloads. Import it into NW Scheduler.`, 7000);
});

/* ---------- mark Amish homes from a county file ---------- */
$('#pickAmish').addEventListener('click', () => { if (!T()) return; if (!rows().length) return toast('Fill in the houses first.'); $('#fAmish').click(); });
$('#fAmish').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; const t = T(); if (!f || !t) return;
  let table;
  try { table = /\.xlsx$/i.test(f.name) ? await FM.readXlsx(f) : FM.parseCSV(await f.text()); }
  catch (err) { return toast("That file couldn't be read. Use the Excel or CSV file downloaded from the county site.", 6000); }
  table = table.filter(r => r.some(c => String(c).trim())); if (table.length < 2) return toast('That file is empty.');
  const head = table[0].map(h => String(h).toLowerCase()), has = re => head.findIndex(h => re.test(h));
  const iName = has(/owner name|^owner$|^name$/), iProp = has(/property (street|address)|site address|location address|situs/), iMail = has(/mail|owner (street|address)/);
  if (iProp < 0 && iMail < 0) return toast("Couldn't find the address columns in that file.", 6000);
  const all = rows();
  const find = (num, st) => all.find(r => String(r.num).toUpperCase() === String(num).toUpperCase() && (looseSame(r.st, st) || (r.cst && looseSame(r.cst, st))))
                         || all.find(r => r.cnum && String(r.cnum).toUpperCase() === String(num).toUpperCase() && looseSame(r.cst, st));
  const found = {};
  for (const r of table.slice(1)) {
    const who = cleanName(iName >= 0 ? r[iName] : '');
    // The parcel's own house, and the house the owner gets mail at (where the family lives).
    for (const [col, why] of [[iProp, 'parcel'], [iMail, 'owner lives here']]) {
      if (col < 0) continue; const a = splitAddr(r[col]); if (!a) continue;
      for (const n of a.nums) { const h = find(n, a.st); if (h && !found[h.id]) found[h.id] = { h, who, why }; }
    }
  }
  const list = Object.values(found).sort((a, b) => a.h.st.localeCompare(b.h.st) || String(a.h.num).localeCompare(String(b.h.num), undefined, { numeric: true }));
  const label = x => { const h = x.h, dnc = (h.flag || FM.flagOf(h)) === 'dnc', already = /^custom ?1$/i.test(String(h.status || '')), linked = !!h.nwsId;
    return { dnc, already, linked, note: dnc ? ' (Do Not Call, left alone)' : already ? ' (already AMISH-PG)' : !linked ? ' (not in NW Scheduler for this territory. Tick it to add it there as a new AMISH-PG address, but first check step 4 that it isn\'t there under another street name.)' : '' }; };
  $('#amishList').innerHTML = list.map((x, i) => { const L = label(x), can = !L.dnc && !L.already, on = can && L.linked;
    return `<label class="row" style="gap:8px;font-size:16px;align-items:flex-start"><input type="checkbox" class="amPick" value="${i}" ${on ? 'checked' : ''} ${can ? '' : 'disabled'} style="width:22px;height:22px;flex:none"> <span><b>${esc(x.h.num + ' ' + x.h.st)}</b> ${esc(x.who || '')}<span class="hint">${L.note}</span></span></label>`; }).join('');
  const n = list.filter(x => { const L = label(x); return !L.dnc && !L.already; }).length, nNew = list.filter(x => { const L = label(x); return !L.dnc && !L.already && !L.linked; }).length;
  $('#amishInfo').innerHTML = list.length ? `<span class="ok">${list.length} houses in this territory match the Amish list.</span> ${n} can be marked${nNew ? ` (${nNew} not in NW Scheduler yet, unticked)` : ''}. Untick any that aren't Amish homes.` : 'No houses in this territory match that file.';
  $('#mkAmish').classList.toggle('hidden', !n);
  $('#mkAmish').onclick = () => {
    const pick = $$('.amPick').filter(c => c.checked && !c.disabled).map(c => list[+c.value].h);
    if (!pick.length) return toast('Tick at least one house.');
    const adds = pick.filter(r => !r.nwsId).length;
    if (adds && !window.confirm(`${adds} of these will be ADDED to NW Scheduler as new addresses, because it doesn't have them for this territory. If NW Scheduler has them under a different street name, that would make a duplicate. Continue?`)) return;
    const COLS = ['TerritoryID', 'TerritoryNumber', 'CategoryCode', 'Category', 'TerritoryAddressID', 'Type', 'Status', 'Latitude', 'Longitude', 'Number', 'Street', 'Suburb', 'PostalCode', 'State', 'Notes'];
    const out = pick.map(r => ({ TerritoryID: t.meta.tid, TerritoryNumber: t.meta.num, CategoryCode: t.meta.cat, Category: t.meta.catName,
      TerritoryAddressID: r.nwsId || '', Type: r.type || 'House', Status: 'Custom1', Latitude: r.lat ?? '', Longitude: r.lon ?? '',
      Number: r.num, Street: r.st, Suburb: r.city, PostalCode: r.zip, State: r.state, Notes: r.notes || '' }));
    const name = `${t.meta.cat}-${t.meta.num} Amish for NW Scheduler.csv`;
    FM.shareOrDownload(name, FM.toCSV(COLS, out), 'text/csv', 'For NW Scheduler');
    toast(`Saved "${name}" (${out.length} houses). Import it into NW Scheduler, then load the NW Scheduler export again in step 4.`, 8000);
  };
});

/* ---------- backup ---------- */
$('#backup').addEventListener('click', () => {
  FM.shareOrDownload(`Field Map territory servant backup ${FM.isoDay()}.json`, JSON.stringify({ fieldMapBackup: 1, saved: FM.isoDay(), state: S }), 'application/json', 'Field Map backup');
  toast('Backup saved to your Downloads folder. Copy it to your flash drive.', 5000);
});
$('#restoreBk').addEventListener('click', () => $('#fBackup').click());
$('#fBackup').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j.fieldMapBackup || !j.state || !j.state.terr) throw new Error('bad');
    const n = Object.keys(j.state.terr).length;
    // Territories in the backup replace the same territories here; others here are kept.
    Object.assign(S.terr, j.state.terr); S.current = S.current || j.state.current;
    if (j.state.keys && (!S.keys || !signedIn())) S.keys = j.state.keys; // your scrambling key, so notes keep opening on this computer
    save(); render(true);
    toast(`Backup from ${j.saved || 'earlier'} restored (${n} ${n === 1 ? 'territory' : 'territories'}).`, 5000);
  } catch (err) { toast('That file is not a Field Map backup.'); }
});

for (const t of Object.values(S.terr)) if ((t.county || []).length && (t.nws || []).length) relink(t);
save();
FM.registerSW(); FM.askPersist();
render(true);
renderCloud(); if (signedIn()) loadCloud();
}
