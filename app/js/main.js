import * as maplibregl from 'maplibre-gl';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { buildSite, envelopeTiers } from './envelope.js';
import { makeDesigns, fmt } from './designs.js';
import { makeFrame, open, centroidLL, distToSegment, pointInRing } from './geo.js';
import { ZONE, BC, TYPES, STATION_RADIUS } from './rules.js';
import { loadRoads, matchEdges, bestEdge, roadLabel, adjoins } from './roads.js';

// Real sites in zone ย.10, outlines from OpenStreetMap (© OSM contributors).
const SITES = [
  { id: 'skv53', label: 'SKV53, Sukhumvit Rd (ย.10-4) · former school site', osm: 303716617,
    plot: [[100.5771814, 13.7253555], [100.5767599, 13.7260317], [100.5768192, 13.7262659], [100.5777663, 13.7260511], [100.5776086, 13.7250728], [100.5771814, 13.7253555]] },
  { id: 'polo', label: 'Polo Club car park, Soi Pluk Chit (ย.10-5) · narrow soi', osm: 1155177558,
    plot: [[100.550233, 13.7312477], [100.5505214, 13.7312555], [100.5507897, 13.7312621], [100.5507574, 13.7317027], [100.5505246, 13.7317053], [100.5505192, 13.7317956], [100.5502408, 13.7317864], [100.550233, 13.7312477]] },
  { id: 'phunsuk', label: 'Construction site, Soi Phun Suk (ย.10-9) · irregular shape', osm: 1337200787,
    plot: [[100.5468917, 13.7197903], [100.5468627, 13.7197648], [100.5467476, 13.7196635], [100.5466914, 13.719614], [100.5465907, 13.7195254], [100.5466158, 13.7194987], [100.5467443, 13.7193622], [100.5470751, 13.7190107], [100.5473494, 13.7193153], [100.5470875, 13.7195871], [100.546898, 13.7197838], [100.5468917, 13.7197903]] },
];

// edgeUser[i]: what the user set for edge i: { on?: bool, width?: number, override?: bool }.
// Edges the user has not touched follow the road data.
const state = {
  plot: SITES[0].plot, edgeUser: {}, activeEdge: null, nEdges: 0,
  selected: 'A', showEnvelope: true, type: 'condo',
};
// activeEdge follows the main road until the user picks an edge (activePicked).
const resetRoads = () => { state.edgeUser = {}; state.activeEdge = null; state.activePicked = false; };
const $ = id => document.getElementById(id);
const empty = { type: 'FeatureCollection', features: [] };
let zones = empty;
let stations = null;   // null = not loaded / unavailable

// Nearest mass-transit station to the plot (0 m if inside), in metres.
function nearestStation(ringLL) {
  if (!stations?.features.length) return null;
  const frame = makeFrame(centroidLL(ringLL));
  const ringM = ringLL.map(frame.toM);
  let best = null;
  for (const f of stations.features) {
    const p = frame.toM(f.geometry.coordinates);
    if (Math.hypot(p[0], p[1]) > 3000) continue;
    let d = pointInRing(f.geometry.coordinates, ringLL) ? 0 : Infinity;
    for (let i = 0; i < ringM.length; i++) d = Math.min(d, distToSegment(p, ringM[i], ringM[(i + 1) % ringM.length]));
    if (!best || d < best.dist) best = { name: f.properties.name, network: f.properties.network, dist: d };
  }
  return best;
}

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: centroidLL(state.plot), zoom: 17.1, pitch: 58, bearing: 160,
  attributionControl: { compact: true, customAttribution: 'Zoning © BMA City Planning Office' },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

const BASE_BUILDING_FILTER = ['!', ['has', 'hide_3d']];
function hideBuildingsOnPlot() {
  if (!map.getLayer('building-3d')) return;
  map.setFilter('building-3d', ['all', BASE_BUILDING_FILTER, ['!', ['within', { type: 'Polygon', coordinates: [state.plot] }]]]);
}

map.on('load', async () => {
  ['poi_r20', 'poi_r7', 'poi_r1'].forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'none'));
  // Context stays visible but see-through, so the plot is never hidden behind towers.
  map.setPaintProperty('building-3d', 'fill-extrusion-opacity', 0.6);

  try { zones = await (await fetch('data/y10.geojson')).json(); } catch { zones = empty; }
  fetch('data/stations.geojson').then(r => (r.ok ? r.json() : null)).then(j => { stations = j; schedule(); }).catch(() => {});

  const typeSel = $('building-type');
  typeSel.innerHTML = Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('');
  typeSel.value = state.type;
  typeSel.onchange = e => { state.type = e.target.value; schedule(); };

  map.addSource('zones', { type: 'geojson', data: zones });
  const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': '#8b5a2b', 'fill-opacity': 0.08 } }, firstSymbol);
  map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': '#8b5a2b', 'line-width': 2, 'line-dasharray': [2, 1] } }, firstSymbol);

  map.addSource('envelope', { type: 'geojson', data: empty });
  map.addSource('design', { type: 'geojson', data: empty });
  map.addSource('road-edge', { type: 'geojson', data: empty });
  map.addSource('active-edge', { type: 'geojson', data: empty });
  map.addSource('matched-road', { type: 'geojson', data: empty });
  map.addLayer({
    id: 'design', type: 'fill-extrusion', source: 'design',
    paint: {
      'fill-extrusion-color': ['case', ['get', 'pass'],
        ['case', ['==', ['%', ['get', 'i'], 2], 0], '#f08a3c', '#e57a2e'],
        ['case', ['==', ['%', ['get', 'i'], 2], 0], '#e5484d', '#cf3b40']],
      'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-opacity': 0.95,
    },
  });
  map.addLayer({
    id: 'envelope', type: 'fill-extrusion', source: 'envelope',
    paint: { 'fill-extrusion-color': '#2f6bff', 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-opacity': 0.22 },
  });
  map.addLayer({ id: 'matched-road', type: 'line', source: 'matched-road', paint: { 'line-color': '#f5a623', 'line-width': 5, 'line-opacity': 0.85, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'active-edge', type: 'line', source: 'active-edge', paint: { 'line-color': '#ffffff', 'line-width': 11, 'line-opacity': 0.9 } });
  map.addLayer({ id: 'road-edge', type: 'line', source: 'road-edge', paint: { 'line-color': '#e5484d', 'line-width': 6 } });
  loadRoads().then(() => schedule()).catch(() => { $('road-info').textContent = 'Road data failed to load. Mark road edges and widths by hand.'; });

  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawPolygonMode(),
      new TerraDrawSelectMode({ flags: { polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } } } }),
    ],
  });
  draw.start();
  draw.setMode('select');
  const loadIntoDraw = coords => draw.addFeatures([{ id: crypto.randomUUID(), type: 'Feature', properties: { mode: 'polygon' }, geometry: { type: 'Polygon', coordinates: [coords] } }]);
  loadIntoDraw(state.plot);

  // While a new polygon is being drawn it is incomplete: keep showing the last
  // complete plot and only take the new one when drawing finishes.
  const syncFromDraw = () => {
    if (draw.getMode() === 'polygon') return;
    const f = draw.getSnapshot().find(x => x.geometry.type === 'Polygon');
    if (!f) return;
    state.plot = f.geometry.coordinates[0];
    schedule();
  };
  draw.on('change', (ids, type) => { if (type !== 'styling') syncFromDraw(); });
  draw.on('finish', (id, ctx) => {
    if (ctx.mode !== 'polygon') return;
    draw.getSnapshot().filter(f => f.id !== id).forEach(f => draw.removeFeatures([f.id]));
    draw.setMode('select');
    setPressed('edit');
    resetRoads();
    syncFromDraw();
  });

  // Click near a plot edge to select it for editing.
  map.on('click', e => {
    if (draw.getMode() === 'polygon') return;
    const ring = open(state.plot);
    const frame = makeFrame(centroidLL(ring));
    const p = frame.toM([e.lngLat.lng, e.lngLat.lat]);
    const ringM = ring.map(frame.toM);
    let best = -1, bestD = Infinity;
    ringM.forEach((a, i) => { const d = distToSegment(p, a, ringM[(i + 1) % ringM.length]); if (d < bestD) { bestD = d; best = i; } });
    const mPerPx = 156543.03 * Math.cos(e.lngLat.lat * Math.PI / 180) / 2 ** map.getZoom();
    if (bestD < 14 * mPerPx) { state.activeEdge = best; state.activePicked = true; schedule(); }
  });

  const setPressed = which => {
    $('btn-draw').setAttribute('aria-pressed', String(which === 'draw'));
    $('btn-edit').setAttribute('aria-pressed', String(which === 'edit'));
  };
  $('btn-draw').onclick = () => { draw.clear(); draw.setMode('polygon'); setPressed('draw'); $('draw-hint').textContent = 'Click to add corners. Click the first corner (or double-click) to finish.'; };
  $('btn-edit').onclick = () => {
    draw.setMode('select'); setPressed('edit');
    // Drawing abandoned (Escape, or switched back early): bring the last plot back.
    if (!draw.getSnapshot().some(x => x.geometry.type === 'Polygon')) loadIntoDraw(state.plot);
    $('draw-hint').textContent = 'Drag corners to reshape. Click an edge to edit its road.';
  };
  setPressed('edit');

  frameplot(160, 0);
  state.frameNext = true;   // re-frame from the street once roads are known

  // Panel toggle (phones) and the how-to, remembered per viewer.
  const panel = $('panel'), toggle = $('panel-toggle'), legend = $('legend');
  const setCollapsed = c => {
    panel.classList.toggle('collapsed', c);
    toggle.textContent = c ? 'Show panel' : 'Hide panel';
    toggle.setAttribute('aria-expanded', String(!c));
    legend.classList.toggle('hide-sm', !c);
  };
  setCollapsed(false);
  toggle.onclick = () => { setCollapsed(!panel.classList.contains('collapsed')); frameplot(map.getBearing(), 400); };
  const howto = $('howto');
  let seen = false;
  try { seen = localStorage.getItem('howto-closed') === '1'; } catch { /* storage blocked */ }
  howto.open = !seen && window.innerWidth > 640;
  howto.ontoggle = () => { try { localStorage.setItem('howto-closed', howto.open ? '0' : '1'); } catch { /* ignore */ } };

  const pick = $('site-pick');
  pick.innerHTML = SITES.map(s => `<option value="${s.id}">${s.label}</option>`).join('') + '<option value="own">Your own plot (draw it)</option>';
  pick.onchange = () => {
    const s = SITES.find(x => x.id === pick.value);
    if (!s) { $('btn-draw').click(); return; }
    draw.clear();
    draw.setMode('select'); setPressed('edit');
    loadIntoDraw(s.plot);
    state.plot = s.plot;
    resetRoads();
    frameplot(map.getBearing(), 0);
    state.frameNext = true;
    schedule();
  };

  const user = i => (state.edgeUser[i] ||= {});
  const stepEdge = d => { const n = open(state.plot).length; state.activeEdge = ((state.activeEdge ?? 0) + d + n) % n; state.activePicked = true; schedule(); };
  $('edge-prev').onclick = () => stepEdge(-1);
  $('edge-next').onclick = () => stepEdge(1);
  $('edge-is-road').onchange = e => { state.activePicked = true; user(state.activeEdge).on = e.target.checked; schedule(); };
  // Width: apply only valid values (3–80 m); show the problem instead of ignoring it.
  const wInput = $('road-width'), wMsg = $('width-msg');
  const widthValid = v => Number.isFinite(v) && v >= 3 && v <= 80;
  wInput.oninput = () => {
    const v = Number(wInput.value);
    const ok = wInput.value.trim() !== '' && widthValid(v);
    wInput.classList.toggle('invalid', !ok);
    wMsg.hidden = ok;
    if (!ok) return;
    state.activePicked = true;
    Object.assign(user(state.activeEdge), { width: v, override: true, on: true });
    schedule();
  };
  wInput.onchange = () => {   // on blur/enter, an invalid entry snaps back to the width in use
    if (!wInput.classList.contains('invalid')) return;
    wInput.classList.remove('invalid'); wMsg.hidden = true;
    schedule();
  };
  $('road-reset').onclick = () => { const u = user(state.activeEdge); u.override = false; delete u.width; schedule(); };
  $('show-envelope').onchange = e => { state.showEnvelope = e.target.checked; map.setLayoutProperty('envelope', 'visibility', e.target.checked ? 'visible' : 'none'); };

  update();
});

// Frame the plot, leaving room for the side panel (or the bottom sheet on phones).
function frameplot(bearing, duration = 800) {
  const ring = open(state.plot);
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  const phone = window.innerWidth <= 640;
  const collapsed = document.getElementById('panel').classList.contains('collapsed');
  map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], {
    padding: phone ? { top: 170, bottom: collapsed ? 90 : window.innerHeight * 0.55, left: 30, right: 30 } : { top: 160, bottom: 160, left: 430, right: 200 },
    pitch: 52, bearing, maxZoom: 17.6, duration,
  });
}

// Camera bearing that looks from the main road into the plot, turned 30° so
// the view is diagonal (towers across the street block a straight-on view).
const bearingFrom = site => {
  const [ix, iy] = site.primary.inward;
  return (Math.atan2(ix, iy) * 180) / Math.PI + 30;
};

// Coalesce rapid edits (vertex drags) into one recompute per frame.
let queued = false;
function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; update(); });
}

function plotInZone(ring) {
  const hits = zones.features.filter(f => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    return polys.some(poly => ring.every(p => pointInRing(p, poly[0])));
  });
  return hits[0]?.properties.subzone || null;
}

// Which edges are roads, and how wide: road data unless the user said otherwise.
// src: 'est' (OSM estimate), 'user' (typed), 'assumed' (no data: default 10 m).
// If no edge adjoins a mapped road, the most likely edge is assumed to be the
// access road (labelled as such). If the user switches every road off, the
// result is empty: no road access, which the UI reports instead of inventing one.
const ASSUMED_W = 10;
function resolveRoads(ring, matches) {
  const n = ring.length;
  const autoOn = new Set();
  matches?.forEach((m, i) => { if (adjoins(m)) autoOn.add(i); });
  if (!autoOn.size) { const bi = matches ? bestEdge(matches) : -1; autoOn.add(bi >= 0 ? bi : 0); }
  const roads = [];
  for (let i = 0; i < n; i++) {
    const u = state.edgeUser[i] || {};
    if (!(u.on ?? autoOn.has(i))) continue;
    const m = matches?.[i];
    const src = u.override ? 'user' : m ? 'est' : 'assumed';
    roads.push({ edge: i, width: src === 'user' ? u.width : src === 'est' ? m.props.est : ASSUMED_W, name: m ? roadLabel(m.props) : '', src });
  }
  return roads;
}

// Drop repeated (or < 5 cm apart) consecutive corners: they make zero-length edges.
function cleanRing(ringLL) {
  const out = [];
  const close = (a, b) => Math.abs(a[0] - b[0]) < 5e-7 && Math.abs(a[1] - b[1]) < 5e-7;
  for (const p of ringLL) if (!out.length || !close(out.at(-1), p)) out.push(p);
  while (out.length > 1 && close(out[0], out.at(-1))) out.pop();
  return out;
}

function floorTable(sel, siteArea) {
  const groups = [];
  let cum = 0;
  sel.floors.forEach((f, i) => {
    cum += f.area;
    const g = groups.at(-1);
    if (g && Math.abs(g.area - f.area) < 0.5 && g.cut === f.cut) { g.to = i + 1; g.top = f.top; g.cum = cum; }
    else groups.push({ from: i + 1, to: i + 1, base: f.base, top: f.top, area: f.area, cut: f.cut, cum });
  });
  const total = sel.floors.reduce((s, f) => s + f.area, 0);
  const rows = groups.map(g => `<tr class="${g.cut ? 'cut' : ''}">
    <td>${g.from === g.to ? g.from : `${g.from}–${g.to}`}</td><td>${fmt(g.base, 1)}–${fmt(g.top, 1)}</td>
    <td>${fmt(g.area)}${g.to > g.from ? ' each' : ''}${g.cut ? ' ✂' : ''}</td><td>${fmt(g.cum)}</td></tr>`).join('');
  return `<details class="floors"><summary>Floor-by-floor areas: ${sel.floors.length} floors add up to ${fmt(total)} m²</summary>
    <table><thead><tr><th>Floor</th><th>Level (m)</th><th>Area (m²)</th><th>Running total</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="2">Total</td><td colspan="2">${fmt(total)} m² ÷ ${fmt(siteArea)} m² plot = FAR ${(total / siteArea).toFixed(2)}</td></tr></tfoot></table>
    ${groups.some(g => g.cut) ? '<p class="hint">✂ floor cut back by the road sky plane (BMA ข้อ 49).</p>' : ''}</details>`;
}

// Clear the result panes and 3D layers with a message (bad outline, no road, …).
function showProblem(html) {
  $('site').innerHTML = `<dt class="fail">${html}</dt><dd></dd>`;
  $('tabs').innerHTML = '';
  $('design').innerHTML = `<p class="verdict fail">${html}</p>`;
  map.getSource('envelope')?.setData(empty);
  map.getSource('design')?.setData(empty);
}

const SRC_LABEL = { est: ' (est.)', user: ' (your width)', assumed: ' (assumed: no road data)' };

function update() {
  const ring = cleanRing(open(state.plot));
  if (ring.length < 3) { showProblem('The plot needs at least 3 distinct corners.'); return; }
  const plotLL = [...ring, ring[0]];
  const t0 = performance.now();
  if (state.nEdges !== ring.length) { resetRoads(); state.nEdges = ring.length; }   // corners added/removed

  const matches = matchEdges(plotLL);
  window.__matches = matches?.map(m => m && { name: roadLabel(m.props), hw: m.props.highway, est: m.props.est, dist: +m.dist.toFixed(1) });
  const roadsIn = resolveRoads(ring, matches);

  const site = roadsIn.length ? buildSite(plotLL, { roads: roadsIn, type: state.type }) : null;
  if (!state.activePicked || state.activeEdge == null || state.activeEdge >= ring.length) state.activeEdge = site ? site.primary.edge : 0;
  if (site && state.frameNext && matches) { state.frameNext = false; frameplot(bearingFrom(site)); }
  $('loading').classList.add('done');
  const station = nearestStation(ring);
  const subzone = plotInZone(ring);
  const zs = $('zone-status');
  zs.className = 'zone ' + (subzone ? 'ok' : 'bad');
  zs.textContent = subzone ? `Plot is in ${subzone} · FAR ${ZONE.far} · open space ${ZONE.osrPct}% of floor area`
    : 'Plot is not fully inside zone ย.10 (dashed brown). Rules below are for ย.10.';

  // Road panel: the edge being edited.
  const ae = state.activeEdge;
  const aRoad = roadsIn.find(r => r.edge === ae);
  const am = matches?.[ae];
  const u = state.edgeUser[ae] || {};
  const fr = makeFrame(centroidLL(ring)), ea = fr.toM(ring[ae]), eb = fr.toM(ring[(ae + 1) % ring.length]);
  $('edge-label').textContent = `Edge ${ae + 1} of ${ring.length} · ${Math.hypot(eb[0] - ea[0], eb[1] - ea[1]).toFixed(1)} m`;
  $('edge-is-road').checked = !!aRoad;
  const wInput = $('road-width');
  if (document.activeElement !== wInput && !wInput.classList.contains('invalid')) wInput.value = aRoad ? aRoad.width : (am ? am.props.est : '');
  wInput.disabled = !aRoad;
  const info = $('road-info');
  if (!matches) info.textContent = 'Looking up roads…';
  else if (am) {
    const p = am.props;
    const service = p.highway === 'service' ? ' · service road, may be private' : '';
    info.innerHTML = `<b>${roadLabel(p)}</b> · OSM ${p.highway}${service}<br>` + (u.override
      ? `Using your width ${u.width} m (estimate was ${p.est} m: ${p.src})`
      : `<span class="est">Estimated ${p.est} m</span> (${p.src}). Check the survey and type the real right-of-way.`);
  } else if (aRoad?.src === 'assumed') {
    info.innerHTML = `<span class="est">No mapped road here; assuming a ${ASSUMED_W} m public road.</span> Type the real right-of-way, or untick if this edge is not a road.`;
  } else info.textContent = aRoad ? 'No road found here in OpenStreetMap; using the width you set.' : 'Not a road: treated as a neighbour boundary.';
  $('road-reset').hidden = !(u.override && am);
  map.getSource('matched-road')?.setData({ type: 'FeatureCollection', features: roadsIn.map(r => matches?.[r.edge]).filter(Boolean)
    .map(m => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: m.coords } })) });
  const seg = i => [ring[i], ring[(i + 1) % ring.length]];
  map.getSource('road-edge').setData({ type: 'FeatureCollection', features: roadsIn.map(r => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: seg(r.edge) } })) });
  map.getSource('active-edge').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: seg(ae) } });
  hideBuildingsOnPlot();

  if (!site) {
    $('roads-summary').innerHTML = '<span class="fail">No road marked.</span>';
    showProblem('No public road access: a building permit needs the plot to reach a public road. Pick the edge that faces the road and tick “Public road along this edge”.');
    return;
  }
  if (!site.simple) {
    $('roads-summary').textContent = '';
    showProblem('The plot outline crosses itself. Move a corner so the edges do not intersect.');
    return;
  }

  const designs = makeDesigns(site, { inZone: !!subzone, station });
  if (!designs.some(d => d.id === state.selected)) state.selected = 'A';
  const sel = designs.find(d => d.id === state.selected);
  const mode = site.modes[sel.mode];
  const top = Math.max(sel.height * 1.12, sel.height + 6, 24);
  const tiers = envelopeTiers(site, mode, mode.maxHeight === Infinity ? top : mode.maxHeight, sel.gov);

  $('roads-summary').innerHTML = `Roads used: ${site.roads.map(r => `<b>${r.name || `edge ${r.edge + 1}`}</b> ${r.W} m${SRC_LABEL[roadsIn.find(x => x.edge === r.edge)?.src] || ''}`).join(', ')}.`
    + (site.roads.length > 1 ? `<br>Height is measured from the road nearest the building (BMA ข้อ 49): for design ${sel.id}, ${sel.govName}.` : '');

  map.getSource('envelope').setData({
    type: 'FeatureCollection',
    features: tiers.flatMap(t => site.toLLMulti(t.mp).map(poly => ({ type: 'Feature', properties: { base: t.base, top: t.top }, geometry: { type: 'Polygon', coordinates: poly } }))),
  });
  map.getSource('design').setData({
    type: 'FeatureCollection',
    features: sel.floors.flatMap((f, i) => site.toLLMulti(f.mp).map(poly => ({
      type: 'Feature', properties: { base: f.base, top: f.top - 0.25, i, pass: sel.pass }, geometry: { type: 'Polygon', coordinates: poly },
    }))),
  });

  const H = site.modes.high, P = site.primary;
  $('site').innerHTML = [
    ['Plot area', `${fmt(site.area)} m²`],
    ['Max floor area, high-rise', H.gfaCap < ZONE.far * site.area - 1
      ? `${fmt(H.gfaCap)} m² <span class="fail">(no road ≥ ${BC.hrRoadMinBig} m caps it; FAR 8 alone: ${fmt(ZONE.far * site.area)})</span>`
      : `${fmt(H.gfaCap)} m² (FAR ${ZONE.far})`],
    ['Max floor area, low-rise', `${fmt(site.modes.low.gfaCap)} m² (FAR ${ZONE.far})`],
    ['Road building line', site.roads.map(r => `${r.buildingLine.toFixed(1)} m (${r.W} m road)`).join(', ')],
    ['Sky plane starts at', `${fmt(site.skyFree(H, sel.gov), 1)} m (high-rise, ${sel.govName})`],
    ['High-rise allowed here', site.hrSite.ok ? `<span class="pass">yes</span> (via ${P.name || `edge ${P.edge + 1}`})`
      : `<span class="fail">no</span> (no side ≥ ${BC.frontageMin} m on a road ≥ ${BC.hrRoadMin} m)`],
    ['Nearest transit station', stations === null ? 'station data unavailable'
      : station ? `${station.name}, ${fmt(station.dist)} m ${station.dist <= STATION_RADIUS ? '<span class="pass">(≤ 500 m)</span>' : '(> 500 m)'}` : 'none within 3 km'],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

  $('tabs').innerHTML = designs.map(d => `<button type="button" role="tab" aria-selected="${d.id === state.selected}" data-id="${d.id}">
    <span class="st">${d.id} · ${d.name}</span><span class="${d.pass ? 'pass' : 'fail'}">${d.pass ? 'PASS' : 'FAIL'}</span> · ${d.floorsCount} fl</button>`).join('');
  $('tabs').querySelectorAll('button').forEach(btn => btn.onclick = () => { state.selected = btn.dataset.id; update(); });

  const fails = sel.checks.filter(c => c.kind !== 'note' && !c.pass);
  const wasOpen = document.querySelector('#design details.floors')?.open;
  $('design').innerHTML = `
    <p class="blurb">${sel.blurb}</p>
    <p class="verdict ${sel.pass ? 'pass' : 'fail'}">${sel.pass ? 'Fits every rule checked' : `Fails ${fails.length} rule${fails.length > 1 ? 's' : ''}: ${fails.map(c => c.label).join(', ')}`}</p>
    <dl>
      <dt>Class</dt><dd>${sel.klass}</dd>
      <dt>Floors × height</dt><dd>${sel.floorsCount} × ${sel.fh} m = ${fmt(sel.height, 1)} m</dd>
      <dt>Ground footprint</dt><dd>${fmt(sel.ground)} m²</dd>
      <dt>Total floor area</dt><dd>${fmt(sel.gfa)} m² (FAR ${(sel.gfa / site.area).toFixed(2)})</dd>
      <dt>Yield (est.)</dt><dd>${sel.yieldText}</dd>
    </dl>
    ${floorTable(sel, site.area)}
    <ul class="checks">${sel.checks.map(c => `<li class="${c.kind}">
      <span class="ic ${c.kind === 'note' ? '' : c.pass ? 'pass' : 'fail'}">${c.kind === 'note' ? 'i' : c.pass ? '✓' : '✗'}</span>
      <span>${c.label}</span><span class="val">${c.value}</span>
      <span class="lim">${c.limit} · ${c.src}</span></li>`).join('')}</ul>`;
  if (wasOpen) document.querySelector('#design details.floors').open = true;

  window.__state = {
    site: { area: site.area, frontage: site.frontage, hrOk: site.hrSite.ok, roads: site.roads.map(r => ({ edge: r.edge, W: r.W, name: r.name })) },
    designs: designs.map(d => ({ id: d.id, pass: d.pass, floors: d.floorsCount, height: d.height, gfa: d.gfa, ground: d.ground, gov: d.govName,
      sum: d.floors.reduce((s, f) => s + f.area, 0), checks: d.checks.map(c => [c.label, c.value, c.pass]) })),
    ms: performance.now() - t0,
  };
}
