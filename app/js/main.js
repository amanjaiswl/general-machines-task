import * as maplibregl from 'maplibre-gl';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { buildSite, envelopeTiers } from './envelope.js';
import { makeDesigns, fmt } from './designs.js';
import { makeFrame, open, centroidLL, distToSegment, pointInRing } from './geo.js';
import { ZONE, BC, TYPES, STATION_RADIUS } from './rules.js';
import { loadRoads, matchEdges, bestEdge, roadLabel, otherRoads } from './roads.js';

// Real sites in zone ย.10, outlines from OpenStreetMap (© OSM contributors).
const SITES = [
  { id: 'skv53', label: 'SKV53, Sukhumvit Rd (ย.10-4) · former school site', osm: 303716617,
    plot: [[100.5771814, 13.7253555], [100.5767599, 13.7260317], [100.5768192, 13.7262659], [100.5777663, 13.7260511], [100.5776086, 13.7250728], [100.5771814, 13.7253555]] },
  { id: 'polo', label: 'Polo Club car park, Soi Pluk Chit (ย.10-5) · narrow soi', osm: 1155177558,
    plot: [[100.550233, 13.7312477], [100.5505214, 13.7312555], [100.5507897, 13.7312621], [100.5507574, 13.7317027], [100.5505246, 13.7317053], [100.5505192, 13.7317956], [100.5502408, 13.7317864], [100.550233, 13.7312477]] },
  { id: 'phunsuk', label: 'Construction site, Soi Phun Suk (ย.10-9) · irregular shape', osm: 1337200787,
    plot: [[100.5468917, 13.7197903], [100.5468627, 13.7197648], [100.5467476, 13.7196635], [100.5466914, 13.719614], [100.5465907, 13.7195254], [100.5466158, 13.7194987], [100.5467443, 13.7193622], [100.5470751, 13.7190107], [100.5473494, 13.7193153], [100.5470875, 13.7195871], [100.546898, 13.7197838], [100.5468917, 13.7197903]] },
];
const SAMPLE_PLOT = SITES[0].plot;

// autoEdge: pick the frontage from real roads until the user picks an edge.
// widthOverride: the user typed a width, so stop applying the estimate.
const state = { plot: SAMPLE_PLOT, roadEdge: 0, roadWidth: 12, selected: 'A', showEnvelope: true, autoEdge: true, widthOverride: false, type: 'condo' };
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
  center: centroidLL(SAMPLE_PLOT), zoom: 17.1, pitch: 58, bearing: 160,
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
  map.setPaintProperty('building-3d', 'fill-extrusion-opacity', 0.85);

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
    paint: {
      'fill-extrusion-color': '#2f6bff', 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 0.22,
    },
  });
  map.addSource('matched-road', { type: 'geojson', data: empty });
  map.addLayer({ id: 'matched-road', type: 'line', source: 'matched-road', paint: { 'line-color': '#f5a623', 'line-width': 5, 'line-opacity': 0.85, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'road-edge', type: 'line', source: 'road-edge', paint: { 'line-color': '#e5484d', 'line-width': 6 } });
  loadRoads().then(() => schedule()).catch(() => { $('road-info').textContent = 'Road data failed to load. Set the road edge and width by hand.'; });

  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawPolygonMode(),
      new TerraDrawSelectMode({ flags: { polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } } } }),
    ],
  });
  draw.start();
  draw.setMode('select');
  draw.addFeatures([{ id: crypto.randomUUID(), type: 'Feature', properties: { mode: 'polygon' }, geometry: { type: 'Polygon', coordinates: [state.plot] } }]);

  const syncFromDraw = () => {
    const f = draw.getSnapshot().find(x => x.geometry.type === 'Polygon');
    if (!f) return;
    state.plot = f.geometry.coordinates[0];
    if (state.roadEdge >= open(state.plot).length) state.roadEdge = 0;
    schedule();
  };
  draw.on('change', (ids, type) => { if (type !== 'styling') syncFromDraw(); });
  draw.on('finish', (id, ctx) => {
    if (ctx.mode !== 'polygon') return;
    draw.getSnapshot().filter(f => f.id !== id).forEach(f => draw.removeFeatures([f.id]));
    draw.setMode('select');
    setPressed('edit');
    state.roadEdge = 0;
    state.autoEdge = true;
    state.widthOverride = false;
    syncFromDraw();
  });

  map.on('click', e => {
    if (draw.getMode() === 'polygon') return;
    const ring = open(state.plot);
    const frame = makeFrame(centroidLL(ring));
    const p = frame.toM([e.lngLat.lng, e.lngLat.lat]);
    const ringM = ring.map(frame.toM);
    let best = -1, bestD = Infinity;
    ringM.forEach((a, i) => { const d = distToSegment(p, a, ringM[(i + 1) % ringM.length]); if (d < bestD) { bestD = d; best = i; } });
    const mPerPx = 156543.03 * Math.cos(e.lngLat.lat * Math.PI / 180) / 2 ** map.getZoom();
    if (bestD < 14 * mPerPx) { state.roadEdge = best; state.autoEdge = false; state.widthOverride = false; schedule(); }
  });

  const setPressed = which => {
    $('btn-draw').setAttribute('aria-pressed', String(which === 'draw'));
    $('btn-edit').setAttribute('aria-pressed', String(which === 'edit'));
  };
  $('btn-draw').onclick = () => { draw.clear(); draw.setMode('polygon'); setPressed('draw'); $('draw-hint').textContent = 'Click to add corners. Click the first corner (or double-click) to finish.'; };
  $('btn-edit').onclick = () => { draw.setMode('select'); setPressed('edit'); $('draw-hint').textContent = 'Drag corners to reshape. Click an edge to set the road frontage.'; };
  setPressed('edit');

  // Frame the plot, leaving room for the side panel (or the bottom sheet on phones).
  const frameplot = () => {
    const ring = open(state.plot);
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    const phone = window.innerWidth <= 640;
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], {
      padding: phone ? { top: 60, bottom: window.innerHeight * 0.5, left: 30, right: 30 } : { top: 140, bottom: 140, left: 420, right: 120 },
      pitch: 58, bearing: 160, maxZoom: 18, duration: 0,
    });
  };
  frameplot();

  const pick = $('site-pick');
  pick.innerHTML = SITES.map(s => `<option value="${s.id}">${s.label}</option>`).join('') + '<option value="own">Your own plot (draw it)</option>';
  pick.onchange = () => {
    const s = SITES.find(x => x.id === pick.value);
    if (!s) { $('btn-draw').click(); return; }
    draw.clear();
    draw.setMode('select'); setPressed('edit');
    draw.addFeatures([{ id: crypto.randomUUID(), type: 'Feature', properties: { mode: 'polygon' }, geometry: { type: 'Polygon', coordinates: [s.plot] } }]);
    state.plot = s.plot; state.roadEdge = 0; state.autoEdge = true; state.widthOverride = false;
    frameplot();
    schedule();
  };

  const stepEdge = d => {
    const n = open(state.plot).length;
    state.roadEdge = (state.roadEdge + d + n) % n;
    state.autoEdge = false; state.widthOverride = false;
    schedule();
  };
  $('edge-prev').onclick = () => stepEdge(-1);
  $('edge-next').onclick = () => stepEdge(1);
  $('road-width').oninput = e => {
    const v = parseFloat(e.target.value);
    if (v >= 3 && v <= 80) { state.roadWidth = v; state.widthOverride = true; schedule(); }
  };
  $('road-reset').onclick = () => { state.widthOverride = false; schedule(); };
  $('show-envelope').onchange = e => { state.showEnvelope = e.target.checked; map.setLayoutProperty('envelope', 'visibility', e.target.checked ? 'visible' : 'none'); };

  update();
});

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

function update() {
  const ring = open(state.plot);
  if (ring.length < 3) return;
  const t0 = performance.now();

  // Real roads: pick the frontage edge and estimate the width unless the user chose.
  const matches = matchEdges(state.plot);
  window.__matches = matches?.map(m => m && { name: roadLabel(m.props), hw: m.props.highway, est: m.props.est, dist: +m.dist.toFixed(1) });
  if (matches) {
    if (state.autoEdge) { const bi = bestEdge(matches); if (bi >= 0) state.roadEdge = bi; }
    const m = matches[state.roadEdge];
    if (m && !state.widthOverride) { state.roadWidth = m.props.est; $('road-width').value = m.props.est; }
    const info = $('road-info');
    if (m) {
      const p = m.props;
      const service = p.highway === 'service' ? ' · service road, may be private (not a public road)' : '';
      info.innerHTML = `Faces <b>${roadLabel(p)}</b> · OSM ${p.highway}${service}<br>` + (state.widthOverride
        ? `Using your width ${state.roadWidth} m (estimate was ${p.est} m: ${p.src})`
        : `<span class="est">Estimated ${p.est} m</span> (${p.src}). Check the survey and type the real right-of-way.`)
        + (() => { const o = otherRoads(matches, state.roadEdge); return o.length ? `<br>Also faces ${o.join(', ')}. Use ◀ ▶ to switch.` : ''; })();
      map.getSource('matched-road')?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: m.coords } });
    } else {
      info.textContent = 'No public road found along this edge in OpenStreetMap. Pick the frontage edge and type the width.';
      map.getSource('matched-road')?.setData(empty);
    }
    $('road-reset').hidden = !(state.widthOverride && m);
  }

  const site = buildSite(state.plot, { roadEdge: state.roadEdge, roadWidth: state.roadWidth, type: state.type });
  const station = nearestStation(ring);
  const subzone = plotInZone(ring);
  const zs = $('zone-status');
  zs.className = 'zone ' + (subzone ? 'ok' : 'bad');
  zs.textContent = subzone ? `Plot is in ${subzone} · FAR ${ZONE.far} · open space ${ZONE.osrPct}% of floor area`
    : 'Plot is not fully inside zone ย.10 (dashed brown). Rules below are for ย.10.';

  const a = ring[state.roadEdge], b = ring[(state.roadEdge + 1) % ring.length];
  map.getSource('road-edge').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [a, b] } });
  hideBuildingsOnPlot();
  $('edge-label').textContent = `${state.roadEdge + 1} of ${ring.length} · ${site.frontage.toFixed(1)} m`;

  if (!site.simple) {
    $('site').innerHTML = '<dt class="fail">The plot outline crosses itself. Move a corner so edges do not intersect.</dt><dd></dd>';
    $('tabs').innerHTML = ''; $('design').innerHTML = '';
    map.getSource('envelope').setData(empty); map.getSource('design').setData(empty);
    return;
  }

  const designs = makeDesigns(site, { inZone: !!subzone, station });
  if (!designs.some(d => d.id === state.selected)) state.selected = 'A';
  const sel = designs.find(d => d.id === state.selected);
  const mode = site.modes[sel.mode];
  const top = Math.max(sel.height * 1.12, sel.height + 6, 24);
  const tiers = envelopeTiers(site, mode, mode.maxHeight === Infinity ? top : mode.maxHeight);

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

  const H = site.modes.high;
  $('site').innerHTML = [
    ['Plot area', `${fmt(site.area)} m²`],
    ['Max floor area, high-rise', H.gfaCap < ZONE.far * site.area - 1
      ? `${fmt(H.gfaCap)} m² <span class="fail">(road &lt; ${BC.hrRoadMinBig} m caps it; FAR 8 alone: ${fmt(ZONE.far * site.area)})</span>`
      : `${fmt(H.gfaCap)} m² (FAR ${ZONE.far})`],
    ['Max floor area, low-rise', `${fmt(site.modes.low.gfaCap)} m² (FAR ${ZONE.far})`],
    ['Road building line', `${site.buildingLine.toFixed(1)} m from road edge`],
    ['Sky plane starts at', `${fmt(site.skyFree(H), 1)} m (high-rise)`],
    ['High-rise allowed here', site.hrSite.ok ? '<span class="pass">yes</span>'
      : `<span class="fail">no</span> (${!site.hrSite.frontageOk ? `frontage ${site.frontage.toFixed(1)} < ${BC.frontageMin} m` : `road ${site.W} < ${BC.hrRoadMin} m`})`],
    ['Nearest transit station', stations === null ? 'station data unavailable'
      : station ? `${station.name}, ${fmt(station.dist)} m ${station.dist <= STATION_RADIUS ? '<span class="pass">(≤ 500 m)</span>' : '(> 500 m)'}` : 'none within 3 km'],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

  $('tabs').innerHTML = designs.map(d => `<button type="button" role="tab" aria-selected="${d.id === state.selected}" data-id="${d.id}">
    <span class="st">${d.id} · ${d.name}</span><span class="${d.pass ? 'pass' : 'fail'}">${d.pass ? 'PASS' : 'FAIL'}</span> · ${d.floorsCount} fl</button>`).join('');
  $('tabs').querySelectorAll('button').forEach(btn => btn.onclick = () => { state.selected = btn.dataset.id; update(); });

  const fails = sel.checks.filter(c => c.kind !== 'note' && !c.pass);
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
    <ul class="checks">${sel.checks.map(c => `<li class="${c.kind}">
      <span class="ic ${c.kind === 'note' ? '' : c.pass ? 'pass' : 'fail'}">${c.kind === 'note' ? 'i' : c.pass ? '✓' : '✗'}</span>
      <span>${c.label}</span><span class="val">${c.value}</span>
      <span class="lim">${c.limit} · ${c.src}</span></li>`).join('')}</ul>`;

  window.__state = { site: { area: site.area, frontage: site.frontage, hrOk: site.hrSite.ok }, designs: designs.map(d => ({ id: d.id, pass: d.pass, floors: d.floorsCount, height: d.height, gfa: d.gfa, ground: d.ground, checks: d.checks.map(c => [c.label, c.value, c.pass]) })), ms: performance.now() - t0 };
}
