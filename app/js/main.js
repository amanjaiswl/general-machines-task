import * as maplibregl from 'maplibre-gl';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { buildSite, envelopeTiers } from './envelope.js';
import { makeDesigns, fmt } from './designs.js';
import { makeFrame, open, centroidLL, distToSegment, pointInRing } from './geo.js';
import { ZONE, BC } from './rules.js';

// Sample plot in zone ย.10-7 (Sukhumvit), so the tool shows a result on first open.
const SAMPLE_PLOT = [
  [100.56905, 13.73020], [100.56990, 13.73028], [100.56998, 13.72962],
  [100.56950, 13.72950], [100.56935, 13.72985], [100.56900, 13.72982], [100.56905, 13.73020],
];

const state = { plot: SAMPLE_PLOT, roadEdge: 0, roadWidth: 12, selected: 'A', showEnvelope: true };
const $ = id => document.getElementById(id);
const empty = { type: 'FeatureCollection', features: [] };
let zones = empty;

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
  map.addLayer({ id: 'road-edge', type: 'line', source: 'road-edge', paint: { 'line-color': '#e5484d', 'line-width': 6 } });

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
    if (bestD < 14 * mPerPx) { state.roadEdge = best; schedule(); }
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

  const stepEdge = d => { const n = open(state.plot).length; state.roadEdge = (state.roadEdge + d + n) % n; schedule(); };
  $('edge-prev').onclick = () => stepEdge(-1);
  $('edge-next').onclick = () => stepEdge(1);
  $('road-width').oninput = e => { const v = parseFloat(e.target.value); if (v >= 3 && v <= 80) { state.roadWidth = v; schedule(); } };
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
  const site = buildSite(state.plot, { roadEdge: state.roadEdge, roadWidth: state.roadWidth });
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

  const designs = makeDesigns(site, { inZone: !!subzone });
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
      <dt>Floors × height</dt><dd>${sel.floorsCount} × 3.2 m = ${fmt(sel.height, 1)} m</dd>
      <dt>Ground footprint</dt><dd>${fmt(sel.ground)} m²</dd>
      <dt>Total floor area</dt><dd>${fmt(sel.gfa)} m² (FAR ${(sel.gfa / site.area).toFixed(2)})</dd>
      <dt>Units (est.)</dt><dd>~${fmt(sel.units)} at 35 m², 75% net</dd>
    </dl>
    <ul class="checks">${sel.checks.map(c => `<li class="${c.kind}">
      <span class="ic ${c.kind === 'note' ? '' : c.pass ? 'pass' : 'fail'}">${c.kind === 'note' ? 'i' : c.pass ? '✓' : '✗'}</span>
      <span>${c.label}</span><span class="val">${c.value}</span>
      <span class="lim">${c.limit} · ${c.src}</span></li>`).join('')}</ul>`;

  window.__state = { site: { area: site.area, frontage: site.frontage, hrOk: site.hrSite.ok }, designs: designs.map(d => ({ id: d.id, pass: d.pass, floors: d.floorsCount, height: d.height, gfa: d.gfa, ground: d.ground, checks: d.checks.map(c => [c.label, c.value, c.pass]) })), ms: performance.now() - t0 };
}
