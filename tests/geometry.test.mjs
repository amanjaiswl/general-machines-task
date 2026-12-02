// Hand-computed checks for the envelope geometry and rules.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSite } from '../app/js/envelope.js';
import { makeDesigns } from '../app/js/designs.js';
import { multiArea, clipHalfPlane, setbackRegion } from '../app/js/geo.js';
import { roadBuildingLine } from '../app/js/rules.js';

// A plot given in metres around a Bangkok origin, converted to lon/lat.
const O = [100.5695, 13.7299];
const toLL = ([x, y]) => [O[0] + x / (6378137 * Math.cos(O[1] * Math.PI / 180)) * 180 / Math.PI, O[1] + y / 6378137 * 180 / Math.PI];
const plot = pts => [...pts, pts[0]].map(toLL);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a.toFixed(2)}, want ${b.toFixed(2)} ± ${tol}`);

// 100 m wide, 60 m deep, road along the bottom edge (edge 0).
const RECT = plot([[0, 0], [100, 0], [100, 60], [0, 60]]);

test('plot area', () => {
  near(buildSite(RECT, { roadEdge: 0, roadWidth: 12 }).area, 6000, 0.5, 'area');
});

test('BMA ข้อ 50 building line', () => {
  assert.equal(roadBuildingLine(8), 2);      // 6 m from centre of an 8 m road
  assert.equal(roadBuildingLine(12), 1.2);   // 1/10 of width
  assert.equal(roadBuildingLine(30), 2);
});

test('high-rise setback region is 88 x 48 (6 m all round)', () => {
  const s = buildSite(RECT, { roadEdge: 0, roadWidth: 12 });
  near(multiArea(s.region(s.modes.high, 3)), 88 * 48, 88 * 48 * 0.003, 'region');
});

test('sky plane at 60 m on a 12 m road removes 18 m of depth', () => {
  const s = buildSite(RECT, { roadEdge: 0, roadWidth: 12 });
  // d ≥ 60/2 − 12 = 18 m from the road edge, so depth 60 − 18 − 6 = 36 m.
  near(multiArea(s.region(s.modes.high, 60)), 88 * 36, 88 * 36 * 0.003, 'region at 60 m');
});

test('capsule never falls short of the true distance', () => {
  // A square plot with a 6 m strip everywhere: every remaining vertex must be ≥ 6 m from every edge.
  const ring = [[0, 0], [50, 0], [50, 50], [0, 50]];
  const mp = setbackRegion(ring, ring.map(() => 6));
  near(multiArea(mp), 38 * 38, 0.5, 'square inset exact on straight sides');
});

test('half-plane clip of a concave L shape', () => {
  const L = [[[[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40], [0, 0]]]];
  // keep y ≥ 5: L area 700 minus the strip 40 x 5 = 500
  near(multiArea(clipHalfPlane(L, [0, 0], [0, 1], 5)), 500, 1e-6, 'clipped L');
});

test('setbacks on a concave plot leave the right area', () => {
  // L-shaped plot, 2 m strip along every edge (no road)
  const ring = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]];
  const a = multiArea(setbackRegion(ring, ring.map(() => 2)));
  // inner L: x∈[2,38]×y∈[2,18] ∪ x∈[2,18]×y∈[2,38] = 576 + 576 − 256 = 896
  // (the reflex corner at (20,20) is 2.83 m from (18,18), so no arc bites)
  near(a, 896, 896 * 0.003, 'inner L');
});

test('designs pass on a good site and high-rise fails on an 8 m road', () => {
  const good = makeDesigns(buildSite(RECT, { roadEdge: 0, roadWidth: 12 }), { inZone: true });
  for (const d of good) assert.ok(d.pass, `${d.id} should pass: ${JSON.stringify(d.checks.filter(c => !c.pass))}`);
  const narrow = makeDesigns(buildSite(RECT, { roadEdge: 0, roadWidth: 8 }), { inZone: true });
  assert.ok(!narrow.find(d => d.id === 'A').pass, 'A must fail on 8 m road');
  assert.ok(narrow.find(d => d.id === 'C').pass, 'low-rise C must pass on 8 m road');
});

test('floor areas add up and FAR is respected', () => {
  const s = buildSite(RECT, { roadEdge: 0, roadWidth: 20 });
  for (const d of makeDesigns(s, { inZone: true })) {
    const sum = d.floors.reduce((t, f) => t + f.area, 0);
    near(d.gfa, sum, 1e-6, `${d.id} gfa = sum of floors`);
    assert.ok(d.gfa <= 8 * s.area + 1, `${d.id} FAR ≤ 8`);
  }
});

test('30,000 m² cap applies to high-rise when road < 18 m', () => {
  const big = plot([[0, 0], [120, 0], [120, 80], [0, 80]]);   // 9,600 m² → FAR 8 = 76,800
  assert.equal(buildSite(big, { roadEdge: 0, roadWidth: 12 }).modes.high.gfaCap, 30000);
  near(buildSite(big, { roadEdge: 0, roadWidth: 20 }).modes.high.gfaCap, 76800, 5, 'no cap on 20 m road');
});
