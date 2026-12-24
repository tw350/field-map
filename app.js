/* Field Ministry Map: publisher side. */
{
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = FM.esc;

/* send: goes to the territory servant. The others are the publisher's own reminders. */
const RESULTS = {
  nh: { label: 'Not home', status: 'Not Home', send: true },
  dnc: { label: 'Do not call', status: 'Do Not Call', send: true },
  nt: { label: 'No trespassing', status: 'Custom3', note: 'No trespassing', send: true },
  am: { label: 'Amish-PG', status: 'Custom1', send: true }, // an Amish home (brown dot); goes to the territory servant
  talk: { label: 'Talked', status: null },
  rv: { label: 'Return visit', status: null },
  lit: { label: 'Left literature', status: null }
};

/* ---------- saved data ---------- */
let territories = FM.load('fm.territories', {});   // key -> pack
let current = FM.load('fm.current', null);         // key
let notes = FM.load('fm.notes', {});               // "key:addrId" -> {personal, shared, sharedDate, visits:[{d,r}], addr, name, terr}
let newHouses = FM.load('fm.new', {});             // key -> [{id,num,st,lat,lon}]
let settings = FM.load('fm.settings', { name: '' });
const saveAll = () => {
  const ok = FM.save('fm.notes', notes) && FM.save('fm.new', newHouses) && FM.save('fm.territories', territories) && FM.save('fm.current', current);
  if (!ok) toast('Could not save. Your phone may be out of storage space.');
};

const pack = () => territories[current] || null;
/* Opens the phone's own maps app (Apple Maps on iPhone, Google Maps elsewhere) with directions to a spot. */
const dirUrl = (lat, lon) => /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent) && 'ontouchend' in document
  ? `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`
  : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
const houses = () => { const p = pack(); if (!p) return []; return p.addresses.concat((newHouses[current] || []).map(h => Object.assign({ isNew: true, city: '', zip: '', state: '', name: '', type: 'House', status: 'Available', notes: '' }, h))); };
const nkey = h => `${current}:${h.id}`;
const noteOf = h => notes[nkey(h)] || null;
const ensureNote = h => {
  const k = nkey(h);
  if (!notes[k]) notes[k] = { personal: '', shared: '', sharedDate: '', visits: [] };
  Object.assign(notes[k], { addr: `${h.num} ${h.st}`, name: h.name || '', terr: FM.packTitle(pack()), lat: h.lat, lon: h.lon });
  return notes[k];
};
// Amish home: marked in NW Scheduler, or tapped Amish-PG on this phone.
const isAm = h => { const n = noteOf(h); return FM.isAmish(h) || !!(n && n.visits.some(x => x.r === 'am')); };
const lastResult = h => {
  const n = noteOf(h), v = n ? n.visits.filter(x => x.r !== 'am') : [];
  const f = h.flag || FM.flagOf(h);
  if (f === 'dnc' || v.some(x => x.r === 'dnc')) return 'dnc';
  if (f === 'nt') return 'nt';
  if (v.some(x => x.r === 'nt')) return 'nt';
  if (v.length) return v[v.length - 1].r;
  return FM.flagOf(h);
};

/* ---------- toast ---------- */
let toastT;
function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms); }

/* ---------- tabs ---------- */
let tab = 'map';
function showTab(name) {
  tab = name;
  $$('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === name ? 'true' : 'false'));
  const noTerr = !pack();
  $('#welcomeView').classList.toggle('hidden', !(noTerr && (name === 'map' || name === 'list' || name === 'send')));
  $('#map').style.visibility = name === 'map' && !noTerr ? 'visible' : 'hidden';
  $('#mapBtns').classList.toggle('hidden', name !== 'map' || noTerr);
  $('#listView').classList.toggle('hidden', name !== 'list' || noTerr);
  $('#notesView').classList.toggle('hidden', name !== 'notes');
  $('#sendView').classList.toggle('hidden', name !== 'send' || noTerr);
  $('#moreView').classList.toggle('hidden', name !== 'more');
  if (name === 'list') renderList();
  if (name === 'notes') renderNotes();
  if (name === 'send') renderSend();
  if (name === 'more') renderMore();
  if (name === 'map' && map) map.resize();
}
$$('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

/* ---------- map ---------- */
let map = null, meMarker = null, watchId = null, selected = null, adding = false;
function initMap() {
  if (map) return;
  map = FM.makeMap('map'); window.__map = map;
  map.on('style.load', () => { FM.addBoundaryLayers(map); FM.addHouseLayers(map); drawTerritory(true); });
  map.once('idle', () => { map.resize(); fitTerritory(false); });
  map.on('click', e => {
    if (adding) return;
    const id = FM.houseAt(map, e.point);
    if (id) { const h = houses().find(x => String(x.id) === id); if (h) openHouse(h); }
  });
}
function drawTerritory(fit) {
  if (!map || !pack()) return;
  FM.setBoundary(map, pack().boundary);
  paintPin();
  if (fit) fitTerritory(false);
}
function paintPin() {
  if (!map) return;
  FM.setHouses(map, houses().map(h => { const r = lastResult(h); return { id: h.id, num: h.num, st: h.st, lat: h.lat, lon: h.lon, isNew: h.isNew, r, am: isAm(h), warn: r === 'dnc' || r === 'nt' ? r : '' }; }), selected && selected.id);
}
function fitTerritory(animate = true) {
  const b = FM.bounds(pack()); if (!b || !map) return;
  map.fitBounds(b, { padding: { top: 50, bottom: 50, left: 60, right: 60 }, maxZoom: 17, animate });
}
$('#btnFit').addEventListener('click', () => fitTerritory());
$('#btnLocate').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('This phone cannot share its location.');
  if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; meMarker && meMarker.remove(); meMarker = null; $('#btnLocate').textContent = 'My location'; return; }
  toast('Finding your location…');
  let first = true;
  watchId = navigator.geolocation.watchPosition(p => {
    const ll = [p.coords.longitude, p.coords.latitude];
    if (!meMarker) { const d = document.createElement('div'); d.style.cssText = 'width:22px;height:22px;border-radius:50%;background:#2563eb;border:4px solid #fff;box-shadow:0 0 0 2px #2563eb,0 2px 6px rgba(0,0,0,.4)'; meMarker = new maplibregl.Marker({ element: d }).setLngLat(ll).addTo(map); }
    else meMarker.setLngLat(ll);
    if (first) { map.easeTo({ center: ll, zoom: Math.max(map.getZoom(), 16.5) }); first = false; }
  }, () => { toast('Location is turned off. You can allow it in your phone settings.'); watchId = null; $('#btnLocate').textContent = 'My location'; }, { enableHighAccuracy: true, maximumAge: 5000 });
  $('#btnLocate').textContent = 'Hide my location';
});

/* ---------- house sheet ---------- */
function openHouse(h) {
  const prev = selected; selected = h;
  if (prev) paintPin(prev); paintPin(h);
  $('#hTitle').textContent = `${h.num} ${h.st}`;
  $('#hWho').textContent = [isAm(h) ? 'Amish home' : '', h.type && h.type !== 'House' && !/amish/i.test(h.type) ? h.type : '', h.name, h.isNew ? 'New house you added' : '', h.lat == null ? 'Not on the map yet' : ''].filter(Boolean).join(' · ');
  const n = noteOf(h) || { personal: '', shared: '', visits: [] };
  const warn = lastResult(h), fromTerr = (h.flag || FM.flagOf(h)) === warn;
  const fl = $('#hFlag');
  fl.className = 'flag ' + (warn === 'dnc' || warn === 'nt' ? warn : 'hidden');
  fl.innerHTML = warn === 'dnc' ? `DO NOT CALL<small>${fromTerr ? 'Marked by the territory servant. Do not visit.' : 'You marked this house.'}</small>` :
                 warn === 'nt' ? `NO TRESPASSING<small>${fromTerr ? 'Marked by the territory servant.' : 'You marked this house.'}</small>` : '';
  $('#hDir').classList.toggle('hidden', h.lat == null);
  if (h.lat != null) $('#hDir').href = dirUrl(h.lat, h.lon);
  $('#hPersonal').value = n.personal || '';
  $('#hShared').value = n.shared || '';
  renderVisits(h);
  $('#sheet').classList.remove('hidden'); $('#shade').classList.remove('hidden');
  $('#sheet').scrollTop = 0;
  if (tab === 'map' && h.lat != null) map.easeTo({ center: [h.lon, h.lat], offset: [0, -window.innerHeight * 0.22], zoom: Math.max(map.getZoom(), 17) });
}
function renderVisits(h) {
  const n = noteOf(h), last = lastResult(h);
  $$('#quick button, #quick2 button').forEach(b => b.classList.toggle('on', b.dataset.r === 'am' ? isAm(h) : b.dataset.r === last));
  const v = n ? n.visits.slice().reverse() : [];
  $('#hVisits').innerHTML = v.map((x, i) => `<li><span><span class="tag ${x.r}">${esc(RESULTS[x.r].label)}</span> ${esc(x.d)}</span>${i === 0 ? '<button class="btn" type="button" id="undo" style="min-height:40px;padding:4px 12px;font-size:16px">Undo</button>' : ''}</li>`).join('');
  const u = $('#undo'); if (u) u.addEventListener('click', () => { n.visits.pop(); saveAll(); renderVisits(h); paintPin(h); toast('Removed'); });
}
function closeHouse() {
  if (!selected) return;
  saveText(); const h = selected; selected = null; paintPin(h);
  $('#sheet').classList.add('hidden'); $('#shade').classList.add('hidden');
  if (tab === 'list') renderList();
  if (tab === 'notes') renderNotes();
  clearTimeout(window._as); window._as = setTimeout(() => cloudSync(), 2000);
}
function saveText() {
  const h = selected; if (!h) return;
  const p = $('#hPersonal').value.trim(), s = $('#hShared').value.trim();
  const n = noteOf(h);
  if (!n && !p && !s) return;
  const m = ensureNote(h);
  if (m.shared !== s) m.sharedDate = FM.today();
  m.personal = p; m.shared = s; saveAll();
}
$$('#quick button, #quick2 button').forEach(b => b.addEventListener('click', () => {
  const h = selected; if (!h) return;
  const n = ensureNote(h);
  if (b.dataset.r === 'am' && isAm(h)) return toast(FM.isAmish(h) ? 'Already marked as an Amish home.' : 'Already marked. Use Undo below to take it off.');
  n.visits.push({ d: FM.today(), r: b.dataset.r });
  saveText(); saveAll(); renderVisits(h); paintPin(h); openHouse(h);
  toast(`${RESULTS[b.dataset.r].label} – saved`);
}));
['#hPersonal', '#hShared'].forEach(s => $(s).addEventListener('input', () => { clearTimeout(window._st); window._st = setTimeout(saveText, 600); }));
$('#hClose').addEventListener('click', closeHouse);
$('#hDone').addEventListener('click', closeHouse);
$('#shade').addEventListener('click', () => { closeHouse(); $('#addSheet').classList.add('hidden'); $('#shade').classList.add('hidden'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveText(); });

/* ---------- add a house ---------- */
$('#btnAdd').addEventListener('click', () => { adding = true; ['#crosshair', '#addBanner'].forEach(s => $(s).classList.remove('hidden')); $('#mapBtns').classList.add('hidden'); });
const endAdd = () => { adding = false; ['#crosshair', '#addBanner'].forEach(s => $(s).classList.add('hidden')); $('#mapBtns').classList.remove('hidden'); };
$('#addCancel').addEventListener('click', endAdd);
// Move the red circle to where the phone is (standing at the new house).
$('#addMe').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('This phone cannot share its location.');
  toast('Finding your location…', 8000);
  navigator.geolocation.getCurrentPosition(p => {
    map.jumpTo({ center: [p.coords.longitude, p.coords.latitude], zoom: Math.max(map.getZoom(), 18) });
    toast(`Found you (within about ${Math.round(p.coords.accuracy * 3.28)} feet). Move the map if the circle isn't on the house, then tap It's here.`, 7000);
  }, () => toast('Location is turned off. You can allow it in your phone settings.', 6000), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});
let addAt = null;
const closeAdd = () => { $('#addSheet').classList.add('hidden'); $('#shade').classList.add('hidden'); };
$('#addHere').addEventListener('click', () => {
  addAt = map.getCenter(); endAdd();
  const streets = [...new Set(pack().addresses.map(a => a.st))].sort();
  $('#nSt').innerHTML = streets.map(s => `<option>${esc(s)}</option>`).join('') + '<option value="">Other street…</option>';
  $('#nNum').value = ''; $('#nStOther').value = ''; $('#nStOther').classList.add('hidden');
  $('#nWhere').textContent = `Spot: ${addAt.lat.toFixed(5)}, ${addAt.lng.toFixed(5)}`;
  $('#shade').classList.remove('hidden'); $('#addSheet').classList.remove('hidden');
  setTimeout(() => $('#nNum').focus(), 50);
});
$('#nSt').addEventListener('change', e => $('#nStOther').classList.toggle('hidden', e.target.value !== ''));
// Fill in the address from the state's 911 address points near the spot (needs signal).
const AP_URL = 'https://gisdata.in.gov/server/rest/services/Hosted/Address_Points_of_Indiana_Current/FeatureServer/0/query';
const tcase = x => String(x || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
const normSt = x => String(x || '').toUpperCase().replace(/\bCOUNTY\b/g, 'CO').replace(/\bROAD\b/g, 'RD').replace(/\bSTREET\b/g, 'ST').replace(/\bEAST\b/g, 'E').replace(/\bWEST\b/g, 'W').replace(/\bNORTH\b/g, 'N').replace(/\bSOUTH\b/g, 'S').replace(/[^A-Z0-9]/g, '');
function setStreet(st) {
  const opt = [...$('#nSt').options].find(o => o.value && normSt(o.value) === normSt(st));
  if (opt) { $('#nSt').value = opt.value; $('#nStOther').classList.add('hidden'); }
  else { $('#nSt').value = ''; $('#nStOther').classList.remove('hidden'); $('#nStOther').value = st; }
}
function nearestStreet() {
  let best = null, bd = Infinity;
  for (const a of pack().addresses) if (a.lat != null) { const d = (a.lat - addAt.lat) ** 2 + ((a.lon - addAt.lng) * Math.cos(addAt.lat * Math.PI / 180)) ** 2; if (d < bd) { bd = d; best = a; } }
  return best && best.st;
}
$('#nLookup').addEventListener('click', async () => {
  if (!addAt) return;
  const btn = $('#nLookup'); btn.disabled = true; btn.textContent = 'Looking up…';
  try {
    const q = new URLSearchParams({ geometry: `${addAt.lng},${addAt.lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', distance: '90', units: 'esriSRUnit_Meter',
      outFields: 'add_number,addnum_suf,geopredir,st_premod,st_pretyp,st_presep,st_name,st_postyp,geosufdir,st_posmod', returnGeometry: 'true', outSR: '4326', f: 'json' });
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    const j = await (await fetch(AP_URL + '?' + q, { signal: ctl.signal })).json(); clearTimeout(timer);
    const pts = (j.features || []).filter(f => f.attributes && f.attributes.add_number != null);
    if (!pts.length) throw new Error('none');
    const d = f => (f.geometry.y - addAt.lat) ** 2 + ((f.geometry.x - addAt.lng) * Math.cos(addAt.lat * Math.PI / 180)) ** 2;
    const a = pts.sort((x, y) => d(x) - d(y))[0].attributes;
    const st = [a.geopredir, tcase(a.st_premod), a.st_pretyp, a.st_presep, tcase(a.st_name), a.st_postyp, a.geosufdir, tcase(a.st_posmod)].map(x => (x == null ? '' : String(x).trim())).filter(Boolean).join(' ');
    $('#nNum').value = String(a.add_number) + (a.addnum_suf ? String(a.addnum_suf).trim() : ''); setStreet(st);
    toast('Filled in from the county address records. Check it against the mailbox.', 6000);
  } catch (e) {
    const st = nearestStreet();
    if (st) setStreet(st);
    toast(e.message === 'none' ? `No address on record at this spot (it may be a new house). ${st ? 'Street filled in from the nearest house. ' : ''}Type the number from the mailbox.`
                               : `Couldn't reach the address records (no signal?). ${st ? 'Street filled in from the nearest house. ' : ''}Type the number from the mailbox.`, 7000);
  } finally { btn.disabled = false; btn.textContent = 'Get the address at this spot'; }
});
$('#nCancel').addEventListener('click', closeAdd);
$('#nSave').addEventListener('click', () => {
  const num = $('#nNum').value.trim(), st = ($('#nSt').value || $('#nStOther').value).trim();
  if (!num || !st) return toast('Please enter the house number and street.');
  const h = { id: FM.uid(), num, st, lat: +addAt.lat.toFixed(6), lon: +addAt.lng.toFixed(6) };
  (newHouses[current] = newHouses[current] || []).push(h);
  saveAll(); closeAdd(); drawTerritory(false);
  $('#subtitle').textContent = `${houses().length} houses`;
  openHouse(houses().find(x => x.id === h.id));
});

/* ---------- houses list ---------- */
const byStreet = list => {
  const g = {};
  for (const h of list) (g[h.st] = g[h.st] || []).push(h);
  return Object.keys(g).sort().map(st => [st, g[st].sort((a, b) => (parseInt(a.num) || 0) - (parseInt(b.num) || 0))]);
};
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const list = houses().filter(h => !q || `${h.num} ${h.st} ${h.name}`.toLowerCase().includes(q));
  $('#list').innerHTML = list.length ? byStreet(list).map(([st, hs]) => `<div class="street">${esc(st)}</div>` + hs.map(h => {
    const r = lastResult(h), n = noteOf(h);
    return `<button class="item" type="button" data-id="${esc(h.id)}"><span class="n">${esc(h.num)}</span><span class="t">${esc(h.name || '')}<small>${n && n.personal ? esc(n.personal.slice(0, 70)) : ''}</small></span>${r ? `<span class="tag ${r}">${esc(r === 'dnc' || r === 'nt' ? FM.FLAG_LABEL[r] : RESULTS[r].label)}</span>` : ''}${isAm(h) ? '<span class="tag am">Amish</span>' : ''}${h.lat == null ? '<span class="tag off">Not on map</span>' : ''}</button>`;
  }).join('')).join('') : '<p class="empty">No houses match.</p>';
  $$('#list .item').forEach(b => b.addEventListener('click', () => openHouse(houses().find(h => h.id === b.dataset.id))));
}
$('#search').addEventListener('input', renderList);

/* ---------- my notes (all territories) ---------- */
function renderNotes() {
  const q = $('#noteSearch').value.trim().toLowerCase();
  const items = Object.entries(notes).filter(([, n]) => (n.personal || n.visits.length || n.shared) && (!q || `${n.addr} ${n.name} ${n.personal} ${n.terr}`.toLowerCase().includes(q)));
  items.sort((a, b) => (a[1].addr || '').localeCompare(b[1].addr || '', undefined, { numeric: true }));
  $('#noteList').innerHTML = items.length ? items.map(([k, n]) => {
    const last = n.visits[n.visits.length - 1];
    const here = k.startsWith(current + ':');
    if (n.lat == null && here) { const h = houses().find(x => `${current}:${x.id}` === k); if (h && h.lat != null) { n.lat = h.lat; n.lon = h.lon; } }
    return `<div class="card"${here ? ` data-k="${esc(k)}" role="button" tabindex="0"` : ''}><h3>${esc(n.addr)}</h3><p class="hint">${esc(n.terr || '')}${n.name ? ' · ' + esc(n.name) : ''}${last ? ` · <span class="tag ${last.r}">${esc(RESULTS[last.r].label)}</span> ${esc(last.d)}` : ''}</p>${n.personal ? `<p>${esc(n.personal)}</p>` : ''}${n.shared ? `<p class="hint">For territory servant: ${esc(n.shared)}</p>` : ''}${n.lat != null ? `<a class="btn" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;text-decoration:none;margin-top:6px" href="${esc(dirUrl(n.lat, n.lon))}">Directions</a>` : ''}</div>`;
  }).join('') : '<p class="empty">No notes yet. Tap a house on the map to add one.</p>';
  $$('#noteList a').forEach(a => a.addEventListener('click', e => e.stopPropagation()));
  $$('#noteList [data-k]').forEach(c => c.addEventListener('click', () => { const id = c.dataset.k.slice(current.length + 1); const h = houses().find(x => String(x.id) === id); if (h) openHouse(h); }));
}
$('#noteSearch').addEventListener('input', renderNotes);

/* ---------- send to territory servant ---------- */
function changes() {
  const p = pack(), out = [], who = (settings.name || '').trim();
  for (const h of houses()) {
    const n = noteOf(h), v = n ? n.visits : [];
    const sent = v.filter(x => x.r !== 'am' && RESULTS[x.r] && RESULTS[x.r].send && RESULTS[x.r].status);
    const amTap = v.some(x => x.r === 'am') && !FM.isAmish(h);
    const last = sent[sent.length - 1];
    // A house marked Do Not Call by the territory always goes back as Do Not Call, whatever was tapped.
    const terrDnc = (h.flag || FM.flagOf(h)) === 'dnc';
    // Amish (Custom1), No Letter (Custom2) and No Trespassing (Custom3) stay as they are when a publisher taps Not home.
    const cur = FM.cleanStatus(h.status || ''), keep = /^custom ?[123]$/i.test(cur), terrNt = (h.flag || FM.flagOf(h)) === 'nt';
    let status = terrDnc ? 'Do Not Call' : last && last.r === 'dnc' ? 'Do Not Call' : terrNt ? (keep ? cur : 'Custom3') : last ? (keep && last.r === 'nh' ? cur : RESULTS[last.r].status) : cur;
    if (amTap && status !== 'Do Not Call' && !/^custom ?3$/i.test(status)) status = 'Custom1'; // tapped Amish-PG: stays Amish whatever else was tapped
    const statusChanged = !terrDnc && status !== cur && (!!last || terrNt || amTap);
    const nt = (h.flag || FM.flagOf(h)) === 'nt' ? null : v.find(x => x.r === 'nt');
    if (!h.isNew && !statusChanged && !nt && !(n && n.shared)) continue;
    const adds = [];
    if (nt && (h.flag || FM.flagOf(h)) !== 'nt' && !/trespass/i.test(h.notes || '')) adds.push(`${nt.d}${who ? ' ' + who : ''}: No trespassing`);
    if (n && n.shared) adds.push(`${n.sharedDate || FM.today()}${who ? ' ' + who : ''}: ${n.shared}`);
    const add = adds.join(' | ');
    out.push({ h, n, status, row: {
      TerritoryID: p.tid, TerritoryNumber: p.num, CategoryCode: p.cat, Category: p.catName || p.cat,
      TerritoryAddressID: h.isNew || String(h.id).startsWith('c') ? '' : h.id, Type: h.type || 'House', Status: status || 'Available',
      Latitude: h.lat == null ? '' : h.lat, Longitude: h.lon == null ? '' : h.lon,
      Number: h.num, Street: h.st, Suburb: h.city || (p.addresses[0] || {}).city || '', PostalCode: h.zip || (p.addresses[0] || {}).zip || '',
      State: h.state || (p.addresses[0] || {}).state || '', Notes: [h.notes, add].filter(Boolean).join(' | ')
    } });
  }
  return out;
}
/* ---------- what's already been sent (so automatic sending only sends new or changed houses) ---------- */
let sentSig = FM.load('fm.sentSig', {});
const rowKey = r => r.TerritoryAddressID || (r.Number + '|' + r.Street).toUpperCase();
const sig = r => JSON.stringify([r.Status, r.Notes, r.Latitude, r.Longitude, r.Number, r.Street]);
function withTerritory(k, fn) { const prev = current; current = k; try { return fn(); } finally { current = prev; } }
const pendingFor = k => withTerritory(k, () => changes().filter(x => sentSig[k + ':' + rowKey(x.row)] !== sig(x.row)));

function renderSend() {
  const c = changes();
  if (cloudLinked()) return renderSendCloud(c);
  $('#sendSummary').textContent = c.length ? `${c.length} ${c.length === 1 ? 'house has' : 'houses have'} something to send.` : 'Nothing to send yet.';
  $('#btnSend').disabled = !c.length;
  const linked = cloudLinked();
  $('#btnSend').textContent = linked ? 'Send to territory servant' : 'Send file';
  $('#btnSendFile').classList.toggle('hidden', !linked || !c.length);
  const last = (FM.load('fm.lastSent', {}))[current];
  $('#sendHint').textContent = linked ? `You need signal to send. It goes straight to your territory servant.${last ? ' Last sent ' + last + '.' : ''}` : 'You need signal to send. Choose Messages or Mail and send it to your territory servant.';
  $('#sendList').innerHTML = c.map(x => `<div class="card"><h3>${esc(x.h.num)} ${esc(x.h.st)}${x.h.isNew ? ' <span class="tag">New house</span>' : ''}</h3><p>Status: ${esc(FM.statusLabel(x.status))}</p>${x.n && x.n.visits.some(v => v.r === 'nt') ? '<p><span class="tag nt">No trespassing</span></p>' : ''}${x.n && x.n.shared ? `<p>Note: ${esc(x.n.shared)}</p>` : ''}</div>`).join('');
}
function renderSendCloud(c) {
  const waiting = pendingFor(current), last = (FM.load('fm.lastSent', {}))[current];
  $('#sendSummary').innerHTML = !c.length ? 'Nothing to send yet.'
    : !waiting.length ? `<span class="tag talk">All sent</span> Your territory servant has everything.${last ? ' Last sent ' + esc(last) + '.' : ''}`
    : `<strong>${waiting.length}</strong> ${waiting.length === 1 ? 'house is' : 'houses are'} waiting to send.`;
  $('#btnSend').textContent = 'Send now'; $('#btnSend').disabled = !waiting.length;
  $('#btnSendFile').classList.toggle('hidden', !c.length);
  $('#sendHint').textContent = 'Your notes send by themselves whenever Field Map is open with signal. You don\'t need to do anything.';
  $('#sendList').innerHTML = waiting.map(x => `<div class="card"><h3>${esc(x.h.num)} ${esc(x.h.st)}${x.h.isNew ? ' <span class="tag">New house</span>' : ''}</h3><p>Status: ${esc(FM.statusLabel(x.status))}</p>${x.n && x.n.visits.some(v => v.r === 'nt') ? '<p><span class="tag nt">No trespassing</span></p>' : ''}${x.n && x.n.shared ? `<p>Note: ${esc(x.n.shared)}</p>` : ''}</div>`).join('');
}
$('#btnSend').addEventListener('click', () => cloudLinked() ? sendCloud(current, false) : sendFile());
$('#btnSendFile').addEventListener('click', () => sendFile());
async function sendFile() {
  const c = changes(); if (!c.length) return;
  const p = pack();
  const csv = FM.toCSV(FM.NWS_COLS, c.map(x => x.row));
  const r = await FM.shareOrDownload(`Territory ${p.cat}-${p.num} notes ${FM.isoDay()}.csv`, csv, 'text/csv', `Territory ${FM.packTitle(p)} notes`);
  if (r === 'downloaded') toast('The file was saved. Send it to your territory servant by email or text.', 5000);
  if (r === 'shared') toast('Sent. Thank you!');
}

/* ---------- more: territories, offline, name, install ---------- */
/* ---------- share a territory with a companion ---------- */
// Which assignment brought the open territory to this phone, and was it shared by a companion?
function myAssignment(k = current) {
  const got = FM.load('fm.assigned', {}), meta = FM.load('fm.asgMeta', {});
  const ids = Object.keys(got).filter(id => got[id] === k && meta[id]);
  const own = ids.find(id => !meta[id].by);
  return own ? { id: own, ...meta[own] } : ids.length ? { id: ids[0], ...meta[ids[0]] } : null;
}
let companions = null;
function renderShare() {
  const card = $('#shareCard'); if (!card) return;
  const a = device && device.paired ? myAssignment() : null;
  card.classList.toggle('hidden', !a);
  if (!a) return;
  const title = esc(FM.packTitle(territories[current]));
  if (a.by) { $('#shareBody').innerHTML = `<p><strong>${esc(a.by)}</strong> shared ${title} with you. Your own notes and calls stay on your phone. Not home, Do not call and No trespassing still go to the territory servant.</p>`; return; }
  const mine = (device.shares || []).filter(x => x.territory === a.territory);
  $('#shareBody').innerHTML = `<p class="hint">Give a companion working with you their own copy of ${title}. They keep their own notes. The territory servant sees who has it. Their phone must already be connected.</p>
    ${mine.length ? '<p class="lbl">Shared with</p>' + mine.map(x => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:6px 0"><strong>${esc(x.publisher || 'a companion')}</strong><button class="btn" type="button" data-unshare="${x.id}">Stop sharing</button></div>`).join('') : ''}
    <label class="lbl" for="compPick">Companion</label>
    <select id="compPick"><option value="">${companions ? 'Choose a companion…' : 'Loading names…'}</option>${(companions || []).filter(c => !mine.some(m => m.publisher === c.publisher)).map(c => `<option value="${esc(c.id)}">${esc(c.publisher)}</option>`).join('')}</select>
    <button class="btn primary big" type="button" id="btnShare">Share</button>`;
  $$('[data-unshare]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await FM.sb.rpc('fm_unshare', { p_id: device.id, p_secret: device.secret, p_assignment: +b.dataset.unshare }); device.shares = (device.shares || []).filter(x => String(x.id) !== b.dataset.unshare); FM.save('fm.device', device); renderShare(); toast("Stopped sharing. It leaves their phone the next time it has signal. Their own notes stay."); }
    catch (e) { b.disabled = false; toast('Could not stop sharing. You need signal.'); }
  }));
  $('#btnShare').addEventListener('click', shareNow);
  if (!companions && navigator.onLine) FM.sb.rpc('fm_companions', { p_id: device.id, p_secret: device.secret }).then(list => { companions = list || []; renderShare(); }).catch(() => { companions = []; renderShare(); });
}
async function shareNow() {
  const a = myAssignment(), c = (companions || []).find(x => x.id === $('#compPick').value);
  if (!a || a.by) return;
  if (!c) return toast('Choose a companion first.');
  const btn = $('#btnShare'); btn.disabled = true; btn.textContent = 'Sharing…';
  try {
    const sealed = await FM.keys.seal(await FM.keys.shared(device.priv, c.pubkey), await FM.encodePack(territories[current]));
    const id = await FM.sb.rpc('fm_share', { p_id: device.id, p_secret: device.secret, p_territory: a.territory, p_to: c.id, p_payload: sealed });
    device.shares = (device.shares || []).filter(x => !(x.territory === a.territory && x.publisher === c.publisher)).concat([{ id, territory: a.territory, publisher: c.publisher }]); FM.save('fm.device', device);
    renderShare(); toast(`Shared with ${c.publisher}. It shows up on their phone within a minute.`, 6000);
  } catch (e) { btn.disabled = false; btn.textContent = 'Share'; toast(/assigned to/.test(e.message || '') ? 'Only the publisher this territory is assigned to can share it.' : "Couldn't share. You need signal. If it keeps failing, ask your territory servant.", 6000); }
}

function renderMore() {
  renderShare();
  const keys = Object.keys(territories);
  $('#terrList').innerHTML = keys.length ? keys.map(k => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:8px 0"><strong>${esc(FM.packTitle(territories[k]))}${k === current ? ' (open)' : ''}</strong><span class="row">${k !== current ? `<button class="btn" type="button" data-use="${esc(k)}">Open</button>` : ''}<button class="btn danger" type="button" data-del="${esc(k)}">Turn in</button></span></div>`).join('') : '<p class="hint">None yet.</p>';
  $$('[data-use]').forEach(b => b.addEventListener('click', () => { current = b.dataset.use; saveAll(); startTerritory(); showTab('map'); }));
  $$('[data-del]').forEach(b => b.addEventListener('click', () => confirmBox(`Turn in ${FM.packTitle(territories[b.dataset.del])}? Send your notes to the territory servant first. Your own notes stay on this phone.`, 'Turn in', () => {
    delete territories[b.dataset.del]; delete newHouses[b.dataset.del];
    if (current === b.dataset.del) current = Object.keys(territories)[0] || null;
    saveAll(); startTerritory(); renderMore();
  })));
  $('#myName').value = settings.name || '';
  const p = pack();
  $('#offlineStatus').textContent = p && p.savedAt ? `Map saved on this phone ${p.savedAt}.` : 'The map for this territory is saved on your phone when you open it with signal.';
  $('#btnSaveMap').disabled = !p;
  $('#btnPrint').disabled = !p;
}
$('#myName').addEventListener('input', e => { settings.name = e.target.value; FM.save('fm.settings', settings); });
function confirmBox(text, yes, fn) {
  const d = document.createElement('div'); d.className = 'banner'; d.style.zIndex = 70; d.style.top = '30%';
  d.innerHTML = `<p>${esc(text)}</p><button class="btn primary" type="button">${esc(yes)}</button><button class="btn" type="button">Cancel</button>`;
  const [ok, no] = d.querySelectorAll('button'); ok.onclick = () => { d.remove(); fn(); }; no.onclick = () => d.remove();
  document.body.appendChild(d);
}
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function renderInstall() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const html = isStandalone() ? '' : `<h3>Put the app on your home screen</h3><p>${ios ? 'In Safari, tap the Share button (square with an arrow), then <strong>Add to Home Screen</strong>.' : 'In Chrome, tap the menu (three dots), then <strong>Install app</strong> or <strong>Add to Home screen</strong>.'}</p><p class="hint">Opened from the home screen, the app keeps your map and notes saved.</p>`;
  ['#installCard', '#installCard2'].forEach(s => { $(s).innerHTML = html; $(s).classList.toggle('hidden', !html); });
}

async function saveMapNow(quiet, which) {
  const p = which || pack(); if (!p) return;
  const b = FM.bounds(p); if (!b) return;
  if (!navigator.onLine) { if (!quiet) toast('You need signal to save the map.'); return; }
  const bar = $('#dlBar'); bar.classList.remove('hidden');
  try {
    const r = await FM.saveOffline(b, (d, t) => { bar.firstElementChild.style.width = Math.round(d / t * 100) + '%'; });
    p.savedAt = FM.today(); saveAll(); renderMore();
    toast(r.failed ? `Map saved, but ${r.failed} pieces were missing. Try again with better signal.` : 'Map saved. It will work without signal.', 4500);
  } catch (e) { toast('Could not save the map. Try again with better signal.'); }
  bar.classList.add('hidden');
}
$('#btnSaveMap').addEventListener('click', () => saveMapNow(false));

/* ---------- print ---------- */
$('#btnPrint').addEventListener('click', async () => {
  const p = pack(); if (!p || printing) return;
  printing = true; $('#btnPrint').disabled = true; $('#btnPrint').textContent = 'Making the PDF…';
  try { await makePdf(p); } catch (e) { toast('Could not make the printout. Try again.'); }
  printing = false; $('#btnPrint').disabled = false; $('#btnPrint').textContent = 'Print';
});
let printing = false;
/* Builds a letter-size PDF (map with house numbers + list with room to write), then opens the phone's
   share sheet (Print, Save to Files, Mail) or downloads it on a computer. Works in home-screen apps. */
async function makePdf(p) {
  showTab('map');
  // Page 1 is the map alone, filling a letter sheet. Turn the sheet sideways when the territory is wider than tall.
  const bb = FM.bounds(p), midLat = (bb[0][1] + bb[1][1]) / 2;
  const land = (bb[1][0] - bb[0][0]) * Math.cos(midLat * Math.PI / 180) > (bb[1][1] - bb[0][1]);
  const PW = land ? 792 : 612, PH = land ? 612 : 792, M = 30, TH = 30; // page, margin, title band (pt)
  const boxW = PW - 2 * M, boxH = PH - 2 * M - TH;
  const el = $('#map'), old = el.getAttribute('style') || '';
  const pxW = 1100, pxH = Math.round(pxW * boxH / boxW);
  el.style.bottom = 'auto'; el.style.width = pxW + 'px'; el.style.height = pxH + 'px'; map.resize();
  const HL = ['houses-hit', 'houses-sel', 'houses-dot', 'houses-label', 'st911-label'];
  HL.forEach(l => { try { map.setLayoutProperty(l, 'visibility', 'none'); } catch (e) {} });
  const undoLook = FM.printLook(map);
  const withNums = $('#printNums').checked;
  map.fitBounds(bb, { padding: 40, animate: false, maxZoom: 18 });
  await new Promise(r => { map.once('idle', r); map.triggerRepaint(); setTimeout(r, 6000); });
  const src = map.getCanvas(), dpr = src.width / src.clientWidth;
  const cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height;
  const g = cv.getContext('2d'); g.drawImage(src, 0, 0);
  g.font = `700 ${15 * dpr}px Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  // Do Not Call / No Trespassing houses are always marked on the printed map.
  for (const h of houses()) {
    const w = lastResult(h); if ((w !== 'dnc' && w !== 'nt') || h.lat == null) continue;
    const pt = map.project([h.lon, h.lat]), x = pt.x * dpr, y = pt.y * dpr, col = w === 'dnc' ? '#b91c1c' : '#111827';
    g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr;
    g.beginPath(); g.arc(x, y, 7 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 2.2 * dpr; g.beginPath(); g.moveTo(x - 3.5 * dpr, y - 3.5 * dpr); g.lineTo(x + 3.5 * dpr, y + 3.5 * dpr); g.moveTo(x + 3.5 * dpr, y - 3.5 * dpr); g.lineTo(x - 3.5 * dpr, y + 3.5 * dpr); g.stroke();
    g.font = `800 ${13 * dpr}px Helvetica, Arial, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
    const t = `${h.num} ${FM.FLAG_LABEL[w]}`; g.lineWidth = 4 * dpr; g.strokeText(t, x + 10 * dpr, y); g.fillStyle = col; g.fillText(t, x + 10 * dpr, y);
    g.textAlign = 'center';
  }
  for (const h of houses()) {
    if (!withNums || h.lat == null || ['dnc', 'nt'].includes(lastResult(h))) continue;
    const pt = map.project([h.lon, h.lat]), x = pt.x * dpr, y = pt.y * dpr;
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5 * dpr;
    g.beginPath(); g.arc(x, y, 4 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
    g.lineWidth = 4 * dpr; g.strokeStyle = '#fff'; g.lineJoin = 'round';
    g.strokeText(h.num, x, y - 12 * dpr); g.fillStyle = '#000'; g.fillText(h.num, x, y - 12 * dpr);
  }
  // Street names, drawn along each street with a white outline so they read over anything.
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = `700 ${15 * dpr}px Helvetica, Arial, sans-serif`;
  const placed = [];
  const boxOf = (x, y, w, a) => { const c = Math.abs(Math.cos(a)), s2 = Math.abs(Math.sin(a)), hw = (w * c + 14 * s2) / 2, hh = (w * s2 + 14 * c) / 2; return [x - hw, y - hh, x + hw, y + hh]; };
  const poly = (p.boundary || []).map(c => map.project(c));
  const inPoly = (x, y) => { if (poly.length < 3) return true; let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) r = !r; } return r; };
  const hits = b => placed.some(o => b[0] < o[2] + 4 && b[2] > o[0] - 4 && b[1] < o[3] + 4 && b[3] > o[1] - 4);
  // Longest streets first; a name that would overlap another slides along its street, or is left off.
  for (const l of FM.streetLabels(map, houses()).sort((a, b) => b.len - a.len)) {
    let spot = null, size = 15, w = 0;
    for (const fs of [15, 12, 10]) {
      g.font = `700 ${fs * dpr}px Helvetica, Arial, sans-serif`; w = g.measureText(l.name).width / dpr;
      spot = [0, 20, -20, 40, -40, 70, -70, 100, -100].map(d => [l.x + Math.cos(l.angle) * d, l.y + Math.sin(l.angle) * d])
        .find(([x, y], i) => !hits(boxOf(x, y, w, l.angle)) && (i === 0 || l.len > 0 || inPoly(x, y)));
      if (spot) { size = fs; break; }
    }
    if (!spot) continue;
    placed.push(boxOf(spot[0], spot[1], w, l.angle));
    g.save(); g.translate(spot[0] * dpr, spot[1] * dpr); g.rotate(l.angle);
    g.font = `700 ${size * dpr}px Helvetica, Arial, sans-serif`;
    g.lineWidth = (size / 3) * dpr; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.strokeText(l.name, 0, 0);
    g.fillStyle = '#1f2937'; g.fillText(l.name, 0, 0); g.restore();
  }
  undoLook();
  HL.forEach(l => { try { map.setLayoutProperty(l, 'visibility', 'visible'); } catch (e) {} });
  el.setAttribute('style', old); map.resize(); fitTerritory(false);

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: land ? 'landscape' : 'portrait' });
  const title = `Territory ${FM.packTitle(p)}`;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text(title, M, M + 16);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(`${houses().length} houses  ·  printed ${FM.today()}`, PW - M, M + 16, { align: 'right' });
  doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', M, M + TH, boxW, boxH);
  doc.setDrawColor(0); doc.rect(M, M + TH, boxW, boxH);

  // House list on letter portrait pages after the map.
  doc.addPage('letter', 'portrait');
  const LM = 36, title2 = `${title}: houses`;
  const withNotes = $('#printNotes').checked;
  const cols = withNotes ? [['No.', 44], ['Street', 150], ['My notes', 196], ['Date', 50], ['Date', 50], ['Date', 50]]
                         : [['No.', 50], ['Street', 220], ['Date', 90], ['Date', 90], ['Date', 90]];
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(title2, LM, LM + 10);
  let y = LM + 22;
  const header = () => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    let x = LM; for (const [t, w] of cols) { doc.rect(x, y, w, 18); doc.text(t, x + 4, y + 12); x += w; }
    y += 18; doc.setFont('helvetica', 'normal');
  };
  header();
  for (const [st, hs] of byStreet(houses())) for (const h of hs) {
    const n = noteOf(h);
    const noteLines = withNotes && n && n.personal ? doc.splitTextToSize(n.personal, cols[2][1] - 8).slice(0, 4) : [];
    const rh = Math.max(20, 8 + noteLines.length * 11);
    if (y + rh > 792 - LM) { doc.addPage('letter', 'portrait'); y = LM; header(); }
    let x = LM;
    cols.forEach(([t, w], i) => {
      doc.rect(x, y, w, rh);
      const wr = lastResult(h), warnTxt = wr === 'dnc' || wr === 'nt' ? FM.FLAG_LABEL[wr] : '';
      const v = i === 0 ? h.num : i === 1 ? (warnTxt ? `${st}  -  ${warnTxt}` : st) : (withNotes && i === 2) ? noteLines : '';
      if (i === 1 && warnTxt) { doc.setFont('helvetica', 'bold'); if (wr === 'dnc') doc.setTextColor(185, 28, 28); }
      if (i === 0) doc.setFont('helvetica', 'bold');
      if (v) doc.text(v, x + 4, y + 13, { maxWidth: w - 8 });
      if (i === 0 || i === 1) { doc.setFont('helvetica', 'normal'); doc.setTextColor(0, 0, 0); }
      x += w;
    });
    y += rh;
  }
  const file = new File([doc.output('blob')], `Territory ${p.cat}-${p.num}.pdf`, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  toast('The printout was saved as a PDF in your Downloads. Open it and print.', 6000);
}

/* ---------- loading territories ---------- */
function installPack(p, auto) {
  const k = FM.packKey(p);
  const had = !!territories[k];
  p.savedAt = had ? territories[k].savedAt : null;
  territories[k] = p;
  // A territory that arrives on its own opens only if nothing else is open (or it's the one open).
  const open = !auto || !current || current === k || !territories[current];
  if (open) current = k;
  saveAll();
  toast(auto ? `Territory ${FM.packTitle(p)} ${had ? 'was updated' : 'arrived'} from your territory servant.${open ? '' : ' Find it under More, My territories.'}` : `Territory ${FM.packTitle(p)} ${had ? 'updated' : 'added'}.`, auto ? 6000 : 3200);
  if (open) { startTerritory(); if (!auto || tab === 'map') showTab('map'); }
  else if (tab === 'more') renderMore();
  if (navigator.onLine) setTimeout(() => saveMapNow(true, territories[k]), 1500);
}
async function fromHash() {
  const m = location.hash.match(/^#t=(.+)$/); if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try { installPack(await FM.decodePack(m[1])); }
  catch (e) { toast('That territory link could not be opened. Ask your territory servant to send it again.', 6000); }
}
async function openPasted(text) {
  const m = String(text || '').match(/#t=([\w-]+)/) || String(text || '').trim().match(/^([zj][\w-]{20,})$/);
  if (!m) return toast('That doesn\'t look like a territory link. Copy the whole link from the email and try again.', 6000);
  try { installPack(await FM.decodePack(m[1])); $$('.pasteBox').forEach(b => b.value = ''); }
  catch (e) { toast('That territory link could not be opened. Copy the whole link and try again.', 6000); }
}
$$('[data-paste]').forEach(b => b.addEventListener('click', async () => {
  try { const t = await navigator.clipboard.readText(); if (t) return openPasted(t); } catch (e) {}
  const box = $('#' + b.dataset.paste); box.focus(); toast('Press and hold in the box below, then tap Paste.', 5000);
}));
$$('[data-open-paste]').forEach(b => b.addEventListener('click', () => openPasted($('#' + b.dataset.openPaste).value)));
$$('.pasteBox').forEach(b => b.addEventListener('input', () => { if (/#t=[\w-]{20,}/.test(b.value)) openPasted(b.value); }));
$$('[data-open-file]').forEach(b => b.addEventListener('click', () => $('#fileInput').click()));
$('#fileInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const t = (await f.text()).trim();
    let p;
    if (t.startsWith('{')) { const j = JSON.parse(t); p = j.a ? FM.packExpand(j) : j; }
    else { const m = t.match(/#t=([\w-]+)/) || t.match(/^([zj][\w-]+)$/); p = await FM.decodePack(m[1]); }
    if (!p || !p.addresses) throw new Error('bad');
    installPack(p);
  } catch (err) { toast('That file is not a territory file.'); }
});

function startTerritory() {
  const p = pack();
  $('#title').firstChild.textContent = p ? `Territory ${FM.packTitle(p)} ` : 'Field Ministry Map ';
  $('#subtitle').textContent = p ? `${houses().length} houses` : '';
  if (p) { initMap(); drawTerritory(true); }
  showTab(tab);
}

/* ---------- one-tap: territories arrive by themselves, notes go straight to the territory servant ---------- */
let device = FM.load('fm.device', null);
const cloudLinked = () => FM.cloudOn() && device && device.registered && device.paired;
async function ensureDevice() {
  if (!FM.cloudOn()) return;
  if (!device) { const k = await FM.keys.make(); device = { code: FM.randomCode(), secret: FM.randomSecret(), pub: k.pub, priv: k.priv, registered: false, paired: false }; FM.save('fm.device', device); }
  if (!device.registered && navigator.onLine) {
    for (let i = 0; i < 3 && !device.registered; i++) {
      try { device.id = await FM.sb.rpc('fm_register', { p_code: device.code.replace('-', ''), p_secret: device.secret, p_pubkey: device.pub }); device.registered = true; }
      catch (e) { if (/duplicate|unique/i.test(e.message)) device.code = FM.randomCode(); else break; }
    }
    FM.save('fm.device', device);
  }
  renderLink();
}
let syncing = false;
async function cloudSync() {
  if (!FM.cloudOn() || syncing || !navigator.onLine) return;
  syncing = true;
  try {
    await ensureDevice();
    if (!device || !device.registered) return;
    const st = await FM.sb.rpc('fm_status', { p_id: device.id, p_secret: device.secret });
    if (!st || !st.known) { device = null; localStorage.removeItem('fm.device'); await ensureDevice(); return; } // removed by the territory servant: start over with a new code
    const was = device.paired;
    device.paired = !!st.paired; device.publisher = st.publisher || ''; device.servantPub = st.servant_pubkey || device.servantPub; FM.save('fm.device', device);
    if (device.paired && !was) toast('Connected to your territory servant.');
    if (device.paired && device.servantPub) await autoSendAll();
    if (device.paired && device.servantPub) {
      const key = await FM.keys.shared(device.priv, device.servantPub);
      const got = FM.load('fm.assigned', {}); // assignment id -> territory key
      const prevMeta = FM.load('fm.asgMeta', {}), meta = {}; // assignment id -> { territory, by } (by = name of the publisher who shared it)
      const active = new Set();
      for (const a of st.assignments || []) {
        active.add(String(a.id)); meta[a.id] = { territory: a.territory, by: a.shared_by ? (a.shared_by_name || 'a companion') : null };
        if (got[a.id]) continue;
        try {
          const k2 = a.sender_pubkey ? await FM.keys.shared(device.priv, a.sender_pubkey) : key; // shared by a companion, or from the territory servant
          const p = await FM.decodePack(await FM.keys.open(k2, a.payload)); got[a.id] = FM.packKey(p); FM.save('fm.assigned', got); installPack(p, true);
          if (a.shared_by) toast(`${a.shared_by_name || 'A companion'} shared territory ${FM.packTitle(p)} with you.`, 6000);
        }
        catch (e) { /* could not read: the territory servant may need to assign it again */ }
      }
      // Territories the territory servant took back are removed from this phone. Your own notes stay.
      for (const [id, k] of Object.entries(got)) {
        if (active.has(id)) continue;
        delete got[id];
        if (!Object.values(got).includes(k) && territories[k]) {
          if (pendingFor(k).length) { got[id] = k; continue; } // keep it until its notes have gone
          const title = FM.packTitle(territories[k]);
          delete territories[k]; delete newHouses[k];
          if (current === k) current = Object.keys(territories)[0] || null;
          saveAll(); startTerritory();
          const by = prevMeta[id] && prevMeta[id].by;
          toast(by ? `${by}'s shared copy of territory ${title} has ended. Your own notes stay on this phone.` : `Territory ${title} was turned in to your territory servant.`, 6000);
        }
      }
      FM.save('fm.assigned', got);
      FM.save('fm.asgMeta', meta); device.shares = st.shares || []; FM.save('fm.device', device);
    }
    renderLink(); renderShare();
  } catch (e) { /* no signal or mailbox asleep: try again later */ }
  finally { syncing = false; }
}
/* Sends new or changed houses for one territory. Automatic sends are quiet unless something was sent. */
async function sendCloud(k = current, auto = false) {
  if (!k || !territories[k]) return false;
  const c = pendingFor(k);
  if (!c.length) { if (!auto) toast('Everything is already sent.'); return true; }
  if (!navigator.onLine) { if (!auto) toast('No signal right now. Your notes will send by themselves when you have signal.', 5000); return false; }
  const btn = $('#btnSend'); if (!auto) { btn.disabled = true; btn.textContent = 'Sending…'; }
  let ok = false;
  try {
    const key = await FM.keys.shared(device.priv, device.servantPub);
    const payload = await FM.keys.seal(key, JSON.stringify({ cols: FM.NWS_COLS, rows: c.map(x => x.row), who: settings.name || device.publisher || '', sent: new Date().toISOString() }));
    await FM.sb.rpc('fm_send', { p_id: device.id, p_secret: device.secret, p_territory: k, p_payload: payload });
    for (const x of c) sentSig[k + ':' + rowKey(x.row)] = sig(x.row);
    FM.save('fm.sentSig', sentSig);
    const ls = FM.load('fm.lastSent', {}); const d = new Date(); ls[k] = `${FM.today()} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; FM.save('fm.lastSent', ls);
    toast(auto ? `Notes for ${FM.packTitle(territories[k])} sent to your territory servant.` : 'Sent to your territory servant. Thank you!', 4500);
    ok = true;
  } catch (e) { if (!auto) toast('Could not send right now. It will try again by itself, or use "Send as a file instead".', 6000); }
  if (tab === 'send') renderSend();
  return ok;
}
async function autoSendAll() {
  if (!cloudLinked() || !device.servantPub || !navigator.onLine) return;
  for (const k of Object.keys(territories)) await sendCloud(k, true);
}
function renderLink() {
  const on = FM.cloudOn();
  $$('[data-linkcard]').forEach(c => {
    c.classList.toggle('hidden', !on || (cloudLinked() && c.closest('#welcomeView') && pack()));
    const body = c.querySelector('[data-linkbody]');
    if (!device) { body.innerHTML = '<p>Getting your code… (needs signal)</p>'; return; }
    body.innerHTML = cloudLinked()
      ? `<p><span class="tag talk">Connected</span>${device.publisher ? ' as <strong>' + esc(device.publisher) + '</strong>' : ''}</p><p>Territories your territory servant assigns appear here by themselves when you have signal. Notes you send go straight to them.</p>`
      : `<p>Give this code to your territory servant:</p><p style="font:900 42px/1.1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.12em;margin:6px 0;text-align:center">${esc(device.code)}</p><p class="hint">${device.registered ? 'Waiting for your territory servant to connect this phone…' : 'Needs signal to finish setting up.'}</p>`;
  });
}

/* ---------- online / offline ---------- */
const net = () => $('#offlineTag').classList.toggle('hidden', navigator.onLine);
addEventListener('online', () => { net(); cloudSync(); }); addEventListener('offline', net);
document.addEventListener('visibilitychange', () => { if (!document.hidden) cloudSync(); });
setInterval(() => { if (!document.hidden) cloudSync(); }, 60000);
addEventListener('hashchange', fromHash);

/* ---------- start ---------- */
FM.registerSW(); FM.askPersist(); net(); renderInstall();
startTerritory();
fromHash();
renderLink(); cloudSync();
}
