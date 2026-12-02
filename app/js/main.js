import * as maplibregl from 'maplibre-gl';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { computeEnvelope } from './envelope.js';
import { makeFrame, open, centroidLL, distToSegment } from './geo.js';

// Sample plot near Sukhumvit, Bangkok, so the tool shows a result on first open.
const SAMPLE_PLOT = [
  [100.56905, 13.73020], [100.56990, 13.73028], [100.56998, 13.72962],
  [100.56950, 13.72950], [100.56935, 13.72985], [100.56900, 13.72982], [100.56905, 13.73020],
];

const state = { plot: SAMPLE_PLOT, roadEdge: 0, roadWidth: 12, type: 'condo', featureId: null };
const $ = id => document.getElementById(id);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: centroidLL(SAMPLE_PLOT), zoom: 17.2, pitch: 55, bearing: -20,
  attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

const empty = { type: 'FeatureCollection', features: [] };

const BASE_BUILDING_FILTER = ['!', ['has', 'hide_3d']];

// Existing buildings that sit inside the plot would hide the envelope; the
// envelope replaces them, so drop them from the context layer.
function hideBuildingsOnPlot() {
  if (!map.getLayer('building-3d')) return;
  const plot = { type: 'Polygon', coordinates: [state.plot] };
  map.setFilter('building-3d', ['all', BASE_BUILDING_FILTER, ['!', ['within', plot]]]);
}

map.on('load', () => {
  // Declutter: keep transit stops, drop shop/restaurant POIs.
  ['poi_r20', 'poi_r7', 'poi_r1'].forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'none'));
  map.setPaintProperty('building-3d', 'fill-extrusion-opacity', 0.9);

  map.addSource('envelope', { type: 'geojson', data: empty });
  map.addSource('road-edge', { type: 'geojson', data: empty });
  map.addLayer({
    id: 'envelope', type: 'fill-extrusion', source: 'envelope',
    paint: {
      'fill-extrusion-color': '#2f6bff',
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 0.6,
    },
  });
  map.addLayer({
    id: 'road-edge', type: 'line', source: 'road-edge',
    paint: { 'line-color': '#e5484d', 'line-width': 6 },
  });

  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawPolygonMode(),
      new TerraDrawSelectMode({
        flags: { polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } } },
      }),
    ],
  });
  draw.start();

  const loadPlot = coords => {
    draw.clear();
    state.featureId = crypto.randomUUID();
    draw.addFeatures([{ id: state.featureId, type: 'Feature', properties: { mode: 'polygon' }, geometry: { type: 'Polygon', coordinates: [coords] } }]);
  };
  draw.setMode('select');
  loadPlot(state.plot);

  const syncFromDraw = () => {
    const f = draw.getSnapshot().find(x => x.geometry.type === 'Polygon');
    if (!f) return;
    state.featureId = f.id;
    state.plot = f.geometry.coordinates[0];
    const n = open(state.plot).length;
    if (state.roadEdge >= n) state.roadEdge = 0;
    update();
  };
  draw.on('change', (ids, type) => { if (type !== 'styling') syncFromDraw(); });
  draw.on('finish', (id, ctx) => {
    if (ctx.mode === 'polygon') {
      // Keep only the newest polygon, then switch to editing it.
      const snap = draw.getSnapshot();
      snap.filter(f => f.id !== id).forEach(f => draw.removeFeatures([f.id]));
      draw.setMode('select');
      setPressed('edit');
      state.roadEdge = 0;
      syncFromDraw();
    }
  });

  // Click near a plot edge (when not drawing) to make it the road frontage.
  map.on('click', e => {
    if (draw.getMode() === 'polygon') return;
    const ring = open(state.plot);
    const frame = makeFrame(centroidLL(ring));
    const p = frame.toM([e.lngLat.lng, e.lngLat.lat]);
    const ringM = ring.map(frame.toM);
    let best = -1, bestD = Infinity;
    ringM.forEach((a, i) => { const d = distToSegment(p, a, ringM[(i + 1) % ringM.length]); if (d < bestD) { bestD = d; best = i; } });
    const metersPerPx = 156543.03 * Math.cos(e.lngLat.lat * Math.PI / 180) / 2 ** map.getZoom();
    if (bestD < 12 * metersPerPx) { state.roadEdge = best; update(); }
  });

  const setPressed = which => {
    $('btn-draw').setAttribute('aria-pressed', String(which === 'draw'));
    $('btn-edit').setAttribute('aria-pressed', String(which === 'edit'));
  };
  $('btn-draw').onclick = () => { draw.clear(); draw.setMode('polygon'); setPressed('draw'); $('draw-hint').textContent = 'Click to add corners. Double-click (or click the first corner) to finish.'; };
  $('btn-edit').onclick = () => { draw.setMode('select'); setPressed('edit'); $('draw-hint').textContent = 'Drag vertices to reshape. Click an edge to mark it as the road frontage.'; };
  setPressed('edit');

  const stepEdge = d => { const n = open(state.plot).length; state.roadEdge = (state.roadEdge + d + n) % n; update(); };
  $('edge-prev').onclick = () => stepEdge(-1);
  $('edge-next').onclick = () => stepEdge(1);
  $('road-width').oninput = e => { const v = parseFloat(e.target.value); if (v > 0) { state.roadWidth = v; update(); } };
  $('building-type').onchange = e => { state.type = e.target.value; update(); };

  update();
});

const fmt = (n, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

function update() {
  const ring = open(state.plot);
  const err = $('error');
  if (ring.length < 3) return;
  const r = computeEnvelope(state.plot, { roadEdge: state.roadEdge, roadWidth: state.roadWidth });

  err.hidden = r.simple;
  if (!r.simple) err.textContent = 'The plot outline crosses itself. Move a corner so the edges do not intersect.';

  map.getSource('envelope').setData({
    type: 'FeatureCollection',
    features: r.envelopeLL.map(poly => ({ type: 'Feature', properties: { height: r.maxHeight, base: 0 }, geometry: { type: 'Polygon', coordinates: poly } })),
  });
  const a = ring[state.roadEdge], b = ring[(state.roadEdge + 1) % ring.length];
  map.getSource('road-edge').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [a, b] } });
  hideBuildingsOnPlot();

  $('edge-label').textContent = `${state.roadEdge + 1} of ${ring.length} · ${fmt(r.edgeLengths[state.roadEdge], 1)} m`;
  const rows = [
    ['Plot area', `${fmt(r.plotArea)} m²`],
    ['Buildable footprint', `${fmt(r.footprintArea)} m²`],
    ['Max height', `${fmt(r.maxHeight, 1)} m`],
    ['Height set by', r.heightGoverned],
    ['Max floor area (FAR)', `${fmt(r.maxGFA)} m²`],
  ];
  $('results').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  window.__envelope = r; // for automated checks
}
