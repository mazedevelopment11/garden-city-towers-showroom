import { FLOORS, PHOTO, TOWERS, elevation, unitsOn, floorKind, FEATURES, STATUS_LABEL } from './data.js';
import { FloorScene } from './floor3d.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const app = $('app');
const state = { view: 'attract', tower: 'A', floor: 24, filter: 'all', unit: null, walking: false, room: 0 };

const svgEl = (tag, attrs = {}, parent) => {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  parent?.appendChild(el);
  return el;
};
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// ───────────────────────── floor geometry on the photo ─────────────────────────
function floorPoly(tower, f) {
  const t0 = (f - 1) / FLOORS, t1 = f / FLOORS;
  const top = tower.edges.map(([tp, bt]) => lerp(bt, tp, t1));
  const bottom = tower.edges.map(([tp, bt]) => lerp(bt, tp, t0)).reverse();
  return [...top, ...bottom];
}
const ptsAttr = (pts) => pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
const towerById = (id) => TOWERS.find((t) => t.id === id);

// ───────────────────────── tower overlay ─────────────────────────
const overlay = $('overlay');
const bands = {}; // `${tower}-${floor}` -> polygon
let selGlow, selEdge, selClip, dimPath, leader, leaderDot;

function buildOverlay() {
  overlay.setAttribute('viewBox', `0 0 ${PHOTO.w} ${PHOTO.h}`);
  const defs = svgEl('defs', {}, overlay);
  defs.innerHTML = `
    <linearGradient id="selGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#ffcf7a" stop-opacity=".38"/>
      <stop offset=".5" stop-color="#ffe6b5" stop-opacity=".62"/>
      <stop offset="1" stop-color="#ffcf7a" stop-opacity=".38"/>
    </linearGradient>
    <linearGradient id="scanGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity="0"/>
      <stop offset=".5" stop-color="#fff" stop-opacity=".95"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <filter id="glow" x="-20%" y="-200%" width="140%" height="500%">
      <feGaussianBlur stdDeviation="3.2" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <clipPath id="selClip"><polygon id="selClipPoly" points=""/></clipPath>`;
  selClip = defs.querySelector('#selClipPoly');

  dimPath = svgEl('path', { class: 'dim', 'fill-rule': 'evenodd', d: '' }, overlay);
  const bandLayer = svgEl('g', {}, overlay);
  for (const t of TOWERS) {
    for (let f = 1; f <= FLOORS; f++) {
      const p = svgEl('polygon', { class: 'band', points: ptsAttr(floorPoly(t, f)), 'data-t': t.id, 'data-f': f }, bandLayer);
      bands[`${t.id}-${f}`] = p;
    }
  }
  selGlow = svgEl('polygon', { class: 'sel-glow', points: '' }, overlay);
  const scanG = svgEl('g', { 'clip-path': 'url(#selClip)', class: 'scan' }, overlay);
  const scan = svgEl('rect', { x: 0, y: 0, width: 140, height: PHOTO.h, fill: 'url(#scanGrad)' }, scanG);
  svgEl('animateTransform', { attributeName: 'transform', type: 'translate', from: '-160 0', to: `${PHOTO.w + 20} 0`, dur: '2.8s', repeatCount: 'indefinite' }, scan);
  selEdge = svgEl('polygon', { class: 'sel-edge', points: '' }, overlay);
  leader = svgEl('polyline', { class: 'leader', points: '' }, overlay);
  leaderDot = svgEl('circle', { class: 'leader-dot', r: 3.5 }, overlay);

  // Touch: tap a floor to pick it, drag along the tower to scrub floors.
  let dragging = false, downInfo = null;
  const bandAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    return el && el.classList?.contains('band') ? el : null;
  };
  overlay.addEventListener('pointerdown', (e) => {
    const b = bandAt(e.clientX, e.clientY);
    if (!b) return;
    dragging = true;
    downInfo = { x: e.clientX, y: e.clientY, wasSel: b.dataset.t === state.tower && +b.dataset.f === state.floor };
    overlay.setPointerCapture(e.pointerId);
    select(b.dataset.t, +b.dataset.f);
  });
  overlay.addEventListener('pointermove', (e) => {
    if (dragging) {
      const b = bandAt(e.clientX, e.clientY);
      if (b && b.dataset.t === state.tower) select(b.dataset.t, +b.dataset.f);
      return;
    }
    if (e.pointerType !== 'mouse') return;
    overlay.querySelectorAll('.band.hover').forEach((x) => x.classList.remove('hover'));
    const b = bandAt(e.clientX, e.clientY);
    b?.classList.add('hover');
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    if (downInfo?.wasSel && Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) < 6) explore();
  };
  overlay.addEventListener('pointerup', end);
  overlay.addEventListener('pointercancel', () => { dragging = false; });
  overlay.addEventListener('pointerleave', () => overlay.querySelectorAll('.band.hover').forEach((x) => x.classList.remove('hover')));
}

function renderSelection() {
  const t = towerById(state.tower);
  const poly = floorPoly(t, state.floor);
  const pts = ptsAttr(poly);
  selGlow.setAttribute('points', pts);
  selEdge.setAttribute('points', pts);
  selClip.setAttribute('points', pts);
  dimPath.setAttribute('d', `M0 0H${PHOTO.w}V${PHOTO.h}H0Z M${poly.map((p) => p.join(' ')).join(' L')}Z`);

  // Leader line + callout card on the open side of the tower.
  const n = t.edges.length;
  const right = t.side === 'right';
  const a = right ? [(poly[n - 1][0] + poly[n][0]) / 2, (poly[n - 1][1] + poly[n][1]) / 2]
                  : [(poly[0][0] + poly[poly.length - 1][0]) / 2, (poly[0][1] + poly[poly.length - 1][1]) / 2];
  const dir = right ? 1 : -1;
  const bx = a[0] + dir * 34;
  leader.setAttribute('points', `${a[0]},${a[1]} ${bx},${a[1]}`);
  leaderDot.setAttribute('cx', a[0]); leaderDot.setAttribute('cy', a[1]);

  const units = unitsOn(state.tower, state.floor);
  const avail = units.filter((u) => u.status === 'available').length;
  const beds = [...new Set(units.map((u) => u.beds))].sort();
  const call = $('callout');
  call.innerHTML = `
    <div class="fl"><small>FLOOR</small><b>${state.floor}</b></div>
    <div class="t">${floorTitle(state.floor)}</div>
    <div class="s">${units.length} residences · ${beds.join('–')} bed · ${Math.min(...units.map((u) => u.area))}–${Math.max(...units.map((u) => u.area))} m²</div>
    <div class="pill ${avail ? '' : 'none'}">${avail ? `${avail} available` : 'Fully sold'}</div>`;
  const yPct = Math.min(92, Math.max(8, (a[1] / PHOTO.h) * 100));
  call.style.left = `${(bx / PHOTO.w) * 100}%`;
  call.style.top = `${yPct}%`;
  call.style.transform = right ? 'translate(0, -50%)' : 'translate(-100%, -50%)';

  // Side panel
  $('floorNum').textContent = state.floor;
  $('floorElev').textContent = `${t.name} · ${elevation(state.floor)} m above street`;
  $('floorSummary').innerHTML = `
    <div><b>${units.length}</b><span>Homes</span></div>
    <div><b>${avail}</b><span>Available</span></div>
    <div><b>${Math.min(...units.map((u) => u.area))}</b><span>From m²</span></div>`;
  document.querySelectorAll('#towerTabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === state.tower));
  document.querySelectorAll('#rail .seg').forEach((s) => s.classList.toggle('on', +s.dataset.f === state.floor));
}

function floorTitle(f) {
  const k = floorKind(f);
  return k === 'penthouse' ? 'Penthouse Level' : k === 'sky' ? 'Sky Residences' : 'Signature Residences';
}

function select(tower, floor) {
  floor = Math.max(1, Math.min(FLOORS, floor));
  if (tower === state.tower && floor === state.floor) return;
  const towerChanged = tower !== state.tower;
  state.tower = tower; state.floor = floor;
  if (towerChanged) renderHeat();
  renderSelection();
}

// ───────────────────────── panel ─────────────────────────
const FILTERS = [
  { id: 'all', label: 'All floors' },
  { id: 'avail', label: 'Available', test: () => true },
  { id: '2', label: '2 Bed', test: (u) => u.beds === 2 },
  { id: '3', label: '3 Bed', test: (u) => u.beds === 3 },
  { id: 'ph', label: 'Penthouse', test: (u) => u.beds >= 4 },
];

function buildPanel() {
  $('towerTabs').innerHTML = TOWERS.map((t) => `<button data-t="${t.id}">${t.name}</button>`).join('');
  $('towerTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (b) select(b.dataset.t, state.floor);
  });
  $('floorUp').addEventListener('click', () => select(state.tower, state.floor + 1));
  $('floorDown').addEventListener('click', () => select(state.tower, state.floor - 1));
  holdRepeat($('floorUp'), () => select(state.tower, state.floor + 1));
  holdRepeat($('floorDown'), () => select(state.tower, state.floor - 1));

  const rail = $('rail');
  for (let f = 1; f <= FLOORS; f++) {
    const s = document.createElement('div');
    s.className = `seg${floorKind(f) === 'penthouse' ? ' ph' : ''}`;
    s.dataset.f = f;
    s.innerHTML = `<span class="n"${f === 1 || f % 5 === 0 || f === FLOORS ? '' : ' hidden'}>${f}</span>`;
    rail.appendChild(s);
  }
  const scrub = (e) => {
    const r = rail.getBoundingClientRect();
    const t = 1 - (e.clientY - r.top) / r.height;
    select(state.tower, Math.round(t * (FLOORS - 1)) + 1);
  };
  rail.addEventListener('pointerdown', (e) => { rail.setPointerCapture(e.pointerId); scrub(e); });
  rail.addEventListener('pointermove', (e) => { if (rail.hasPointerCapture(e.pointerId)) scrub(e); });

  $('filters').innerHTML = FILTERS.map((f) => `<button data-f="${f.id}">${f.label}</button>`).join('');
  $('filters').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.filter = b.dataset.f;
    renderHeat();
  });
  $('exploreBtn').addEventListener('click', explore);
  $('callout').addEventListener('click', explore);
}

function holdRepeat(btn, fn) {
  let timer;
  const stop = () => clearInterval(timer);
  btn.addEventListener('pointerdown', () => { stop(); timer = setTimeout(() => { timer = setInterval(fn, 90); }, 420); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
}

function renderHeat() {
  const f = FILTERS.find((x) => x.id === state.filter);
  document.querySelectorAll('#filters button').forEach((b) => b.classList.toggle('on', b.dataset.f === state.filter));
  for (const t of TOWERS) {
    for (let fl = 1; fl <= FLOORS; fl++) {
      const band = bands[`${t.id}-${fl}`];
      let a = 0;
      if (f.test) {
        const units = unitsOn(t.id, fl);
        const n = units.filter((u) => u.status === 'available' && f.test(u)).length;
        a = n / units.length;
      }
      band.classList.toggle('heat', a > 0);
      band.style.fill = a > 0 ? `rgba(26, 165, 143, ${0.18 + a * 0.42})` : '';
      if (t.id === state.tower) {
        const seg = document.querySelector(`#rail .seg[data-f="${fl}"]`);
        seg.classList.toggle('heat', a > 0);
        seg.style.setProperty('--a', (0.25 + a * 0.6).toFixed(2));
      }
    }
  }
}

// ───────────────────────── attract mode ─────────────────────────
let waveTimer, waveF = 0;
function startAttract() {
  state.view = 'attract';
  app.dataset.view = 'attract';
  clearInterval(waveTimer);
  waveTimer = setInterval(() => {
    waveF = (waveF % (FLOORS + 8)) + 1;
    for (const t of TOWERS) for (let f = 1; f <= FLOORS; f++) {
      const d = waveF - f;
      bands[`${t.id}-${f}`].style.fill = d >= 0 && d < 6 ? `rgba(255, 220, 160, ${0.42 - d * 0.07})` : '';
    }
  }, 70);
}
function endAttract() {
  clearInterval(waveTimer);
  for (const b of Object.values(bands)) b.style.fill = '';
  state.view = 'tower';
  app.dataset.view = 'tower';
  renderHeat();
  renderSelection();
  requestFullscreen();
}
$('attract').addEventListener('click', endAttract);

function requestFullscreen() {
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen && !/[?&]nofs\b/.test(location.search)) el.requestFullscreen().catch(() => {});
}

// ───────────────────────── 3D floor view ─────────────────────────
const fv = $('floorView');
const scene = new FloorScene($('floorCanvas'), $('labels'), {
  onSelect: (id) => openUnit(id),
  onRoom: (id, i) => walk(id, i),
});
scene.onInteract = () => { $('hint').classList.add('gone'); poke(); };

let shortlist = new Set();
try { shortlist = new Set(JSON.parse(localStorage.getItem('gct-shortlist') || '[]')); } catch {}
const saveShortlist = () => { try { localStorage.setItem('gct-shortlist', JSON.stringify([...shortlist])); } catch {} };

function explore() {
  if (state.view !== 'tower') return;
  const frame = $('frame'), stage = $('stage');
  const poly = floorPoly(towerById(state.tower), state.floor);
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  const fr = frame.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  const px = (cx / PHOTO.w) * fr.width, py = (cy / PHOTO.h) * fr.height;
  const dx = sr.left + sr.width / 2 - (fr.left + px), dy = sr.top + sr.height / 2 - (fr.top + py);
  frame.style.transformOrigin = `${px}px ${py}px`;
  frame.dataset.zoom = `translate(${dx}px, ${dy}px) scale(5.5)`;
  app.classList.add('zooming');
  requestAnimationFrame(() => { frame.style.transform = frame.dataset.zoom; });
  state.view = 'zooming';
  setTimeout(() => $('flash').classList.add('on'), 850);
  setTimeout(() => {
    enterFloor();
    $('flash').classList.remove('on');
  }, 1300);
}

function enterFloor() {
  state.view = 'floor';
  state.unit = null; state.walking = false;
  app.dataset.view = 'floor';
  scene.setFloor(state.tower, state.floor, elevation(state.floor), unitsOn(state.tower, state.floor));
  scene.setSideInset(sideInset());
  scene.start();
  scene.intro();
  $('hint').classList.remove('gone');
  $('hint').textContent = 'Drag to rotate · Pinch to zoom · Tap a residence';
  renderFloorUI();
}

function leaveFloor() {
  state.view = 'tower';
  app.dataset.view = 'tower';
  const frame = $('frame');
  setTimeout(() => {
    scene.stop();
    frame.style.transform = '';
    app.classList.remove('zooming');
  }, 250);
  renderSelection();
}

const sideInset = () => (window.innerWidth > window.innerHeight ? Math.min(380, window.innerWidth * 0.3) + 26 : 0);

function changeFloor(f) {
  f = Math.max(1, Math.min(FLOORS, f));
  if (f === state.floor) return;
  state.floor = f;
  state.unit = null; state.walking = false;
  scene.setFloor(state.tower, f, elevation(f), unitsOn(state.tower, f));
  scene.overview();
  fv.classList.remove('walking');
  renderFloorUI();
  renderSelection();
}

function openUnit(id) {
  state.unit = id; state.walking = false;
  fv.classList.remove('walking');
  scene.focusUnit(id);
  renderFloorUI();
}

function walk(id, i = 0) {
  state.unit = id; state.walking = true; state.room = i;
  fv.classList.add('walking');
  scene.walk(id, i);
  $('hint').classList.remove('gone');
  $('hint').textContent = 'Drag to look around · Tap a room to move';
  setTimeout(() => $('hint').classList.add('gone'), 4000);
  renderFloorUI();
}

function back() {
  if (state.walking) return openUnit(state.unit);
  if (state.unit) { state.unit = null; scene.overview(); return renderFloorUI(); }
  leaveFloor();
}
$('backBtn').addEventListener('click', back);

function renderFloorUI() {
  const t = towerById(state.tower);
  const units = unitsOn(state.tower, state.floor);
  const u = units.find((x) => x.id === state.unit);
  $('backLabel').textContent = state.walking ? 'Residence' : u ? 'Floor plan' : 'Towers';
  $('crumbs').innerHTML = `<span>${t.name}</span><span>Floor <b>${state.floor}</b></span>${u ? `<span><b>${u.label}</b></span>` : ''}${state.walking ? `<span>${scene.selected?.rooms[state.room]?.name || ''}</span>` : ''}`;
  $('shortlistCount').textContent = shortlist.size;

  // Mini tower
  const mt = $('miniTower');
  let lv = '';
  for (let f = 1; f <= FLOORS; f++) {
    const has = unitsOn(state.tower, f).some((x) => x.status === 'available');
    lv += `<div class="lvl${has ? ' has' : ''}${f === state.floor ? ' on' : ''}" data-f="${f}"></div>`;
  }
  mt.innerHTML = `<button data-step="-1" aria-label="Floor down"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>
    ${lv}
    <div class="cap">FLOOR<b>${state.floor}</b></div>
    <button data-step="1" aria-label="Floor up"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>`;

  const R = $('fvRight');
  if (state.walking && u) {
    const rooms = scene.selected?.rooms || [];
    R.innerHTML = `<div class="card">
      <span class="eyebrow">Walk-through · ${t.name} · Floor ${state.floor}</span>
      <h2>${u.label}</h2>
      <div class="unit-list">${rooms.map((r, i) => `<button class="unit-row${i === state.room ? ' sel' : ''}" data-room="${i}"><span class="code">${i + 1}</span><span><b>${r.name}</b></span><span></span></button>`).join('')}</div>
      <div class="actions"><button class="btn ghost" data-act="exit" style="grid-column:1/-1">Exit walk-through</button></div>
    </div>`;
  } else if (u) {
    const listed = shortlist.has(u.id);
    R.innerHTML = `<div class="card">
      <span class="eyebrow">${t.name} · Floor ${state.floor} · ${elevation(state.floor)} m</span>
      <h2>${u.label}</h2>
      <span class="st ${u.status}">${STATUS_LABEL[u.status]}</span>
      <div class="specs"><div><b>${u.beds}</b><span>Bedrooms</span></div><div><b>${u.baths}</b><span>Baths</span></div><div><b>${u.area}</b><span>m²</span></div></div>
      <div class="meta-row"><span>Position</span><b>${u.aspect}</b></div>
      <div class="meta-row"><span>Outlook</span><b>${u.view}</b></div>
      <div class="meta-row"><span>Unit no.</span><b>${t.id}-${u.code}</b></div>
      <div class="meta-row" style="margin-bottom:14px"><span>Price</span><b>On request</b></div>
      <ul class="feat">${FEATURES[floorKind(state.floor)].map((f) => `<li>${f}</li>`).join('')}</ul>
      <div class="actions">
        <button class="btn gold" data-act="walk"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><path d="M10 22l1.5-7L9 12l1-4h4l2 4h3M14 22l-2-6"/></svg>Walk inside</button>
        <button class="btn ghost${listed ? ' on' : ''}" data-act="save" aria-label="Shortlist"><svg viewBox="0 0 24 24"${listed ? ' style="fill:currentColor"' : ''}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg></button>
      </div>
      <button class="link" data-act="list"><svg viewBox="0 0 24 24" width="16" height="16" style="fill:none;stroke:currentColor;stroke-width:1.7"><path d="M15 6l-6 6 6 6"/></svg>All residences on this floor</button>
    </div>`;
  } else {
    const avail = units.filter((x) => x.status === 'available').length;
    R.innerHTML = `<div class="card">
      <span class="eyebrow">${t.name} · ${elevation(state.floor)} m above street</span>
      <h2>Floor ${state.floor}</h2>
      <div class="sub">${floorTitle(state.floor)} · ${avail} of ${units.length} available</div>
      <div class="unit-list">${units.map((x) => `
        <button class="unit-row" data-unit="${x.id}">
          <span class="code">${x.code}</span>
          <span><b>${x.label}</b><small>${x.beds} Bed · ${x.baths} Bath · ${x.area} m²</small></span>
          <span class="st ${x.status}">${STATUS_LABEL[x.status]}</span>
        </button>`).join('')}</div>
    </div>`;
  }
}

$('fvRight').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  poke();
  if (b.dataset.unit) return openUnit(b.dataset.unit);
  if (b.dataset.room) return walk(state.unit, +b.dataset.room);
  const act = b.dataset.act;
  if (act === 'walk') walk(state.unit, 0);
  if (act === 'exit') openUnit(state.unit);
  if (act === 'list') { state.unit = null; scene.overview(); renderFloorUI(); }
  if (act === 'save') {
    shortlist.has(state.unit) ? shortlist.delete(state.unit) : shortlist.add(state.unit);
    saveShortlist();
    const sb = $('shortlistBtn'); sb.classList.remove('bump'); void sb.offsetWidth; sb.classList.add('bump');
    renderFloorUI();
  }
});

// Mini tower: tap or drag to ride the lift.
{
  const mt = $('miniTower');
  const at = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY); return el?.dataset?.f ? +el.dataset.f : null; };
  mt.addEventListener('pointerdown', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) return changeFloor(state.floor + +step.dataset.step);
    const f = at(e); if (f) { mt.setPointerCapture(e.pointerId); changeFloor(f); }
  });
  mt.addEventListener('pointermove', (e) => { if (mt.hasPointerCapture(e.pointerId)) { const f = at(e); if (f) changeFloor(f); } });
}

$('fvTools').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const tool = b.dataset.tool;
  if (tool === 'status') { b.classList.toggle('on'); scene.setStatusVisible(b.classList.contains('on')); }
  if (tool === 'night') {
    b.classList.toggle('on');
    const on = b.classList.contains('on');
    scene.setNight(on);
    fv.classList.toggle('night', on);
  }
  if (tool === 'reset') {
    if (state.walking) walk(state.unit, state.room);
    else if (state.unit) scene.focusUnit(state.unit);
    else scene.overview();
  }
});

// Shortlist drawer
function renderDrawer() {
  const items = [...shortlist].map((id) => {
    const [tw, fl] = id.split('-');
    return unitsOn(tw, +fl).find((u) => u.id === id);
  }).filter(Boolean);
  $('drawerList').innerHTML = items.length ? `<div class="unit-list">${items.map((u) => `
    <button class="unit-row" data-go="${u.id}">
      <span class="code">${u.code}</span>
      <span><b>${u.label}</b><small>Tower ${u.tower} · Floor ${u.floor} · ${u.beds} Bed · ${u.area} m²</small></span>
      <span class="st ${u.status}">${STATUS_LABEL[u.status]}</span>
    </button>`).join('')}</div>
    <button class="btn ghost" data-clear style="width:100%;margin-top:16px">Clear shortlist</button>`
    : '<p class="empty">Tap the heart on any residence to save it here, then share the list with your sales consultant.</p>';
}
$('shortlistBtn').addEventListener('click', () => { renderDrawer(); $('drawer').classList.add('open'); });
$('drawerClose').addEventListener('click', () => $('drawer').classList.remove('open'));
$('drawer').addEventListener('click', (e) => {
  if (e.target.id === 'drawer') return $('drawer').classList.remove('open');
  if (e.target.closest('[data-clear]')) { shortlist.clear(); saveShortlist(); renderDrawer(); renderFloorUI(); return; }
  const go = e.target.closest('[data-go]'); if (!go) return;
  const [tw, fl] = go.dataset.go.split('-');
  $('drawer').classList.remove('open');
  if (tw !== state.tower) { state.tower = tw; state.floor = +fl; scene.setFloor(tw, +fl, elevation(+fl), unitsOn(tw, +fl)); }
  else changeFloor(+fl);
  openUnit(go.dataset.go);
});

// ───────────────────────── idle reset ─────────────────────────
const IDLE_MS = 90_000;
let idleTimer;
function poke() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    $('drawer').classList.remove('open');
    if (state.view === 'floor') leaveFloor();
    setTimeout(() => { state.tower = 'A'; state.floor = 24; state.filter = 'all'; startAttract(); }, 400);
  }, IDLE_MS);
}
['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, poke, { passive: true }));
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('resize', () => { if (state.view === 'floor') scene.setSideInset(sideInset()); });

// Keyboard (handy for demos with a remote / keyboard)
window.addEventListener('keydown', (e) => {
  if (state.view === 'tower') {
    if (e.key === 'ArrowUp') select(state.tower, state.floor + 1);
    if (e.key === 'ArrowDown') select(state.tower, state.floor - 1);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') select(state.tower === 'A' ? 'B' : 'A', state.floor);
    if (e.key === 'Enter') explore();
  } else if (state.view === 'floor') {
    if (e.key === 'Escape' || e.key === 'Backspace') back();
    if (e.key === 'ArrowUp' && !state.unit) changeFloor(state.floor + 1);
    if (e.key === 'ArrowDown' && !state.unit) changeFloor(state.floor - 1);
  } else if (state.view === 'attract') endAttract();
});

// ───────────────────────── boot ─────────────────────────
buildOverlay();
buildPanel();
renderHeat();
renderSelection();
startAttract();
if (/[?&]start\b/.test(location.search)) endAttract();
window.__gct = { state, scene, select, explore, openUnit, walk, back, changeFloor };
