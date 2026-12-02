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

test('building type changes floor height and open space', () => {
  const office = buildSite(RECT, { roadEdge: 0, roadWidth: 12, type: 'office' });
  assert.equal(office.modes.low.maxHeight, 20);            // 5 × 4.0 m < 23 m
  assert.equal(office.modes.high.openLand, 0.10);          // MR 33 ข้อ 6(2)
  const condo = buildSite(RECT, { roadEdge: 0, roadWidth: 12, type: 'condo' });
  assert.ok(Math.abs(condo.modes.low.maxHeight - 22.4) < 1e-9);   // 7 × 3.2 m
  assert.equal(condo.modes.high.openLand, 0.30);           // MR 33 ข้อ 6(1)
});

test('ย.10 hotel rule: > 80 rooms needs a 12 m road or a station within 500 m', () => {
  const site = buildSite(RECT, { roadEdge: 0, roadWidth: 8, type: 'hotel' });
  const rule = (ds, id) => ds.find(d => d.id === id).checks.find(c => c.label === 'Hotel size in ย.10');
  // No station nearby: the big designs fail, and C is capped to ≤ 80 rooms and passes.
  const far = makeDesigns(site, { inZone: true, station: { name: 'X', dist: 900 } });
  assert.equal(rule(far, 'A').pass, false);
  const c = far.find(d => d.id === 'C');
  assert.ok(c.units <= 80 && c.units > 60, `capped low-rise hotel has ${c.units} rooms`);
  assert.equal(rule(far, 'C').pass, true);
  assert.ok(c.pass, 'capped C passes every rule');
  // Station within 500 m: no cap, the large hotel is allowed.
  const near = makeDesigns(site, { inZone: true, station: { name: 'X', dist: 300 } });
  assert.ok(near.find(d => d.id === 'C').units > 80);
  assert.equal(rule(near, 'C').pass, true);
});

test('ย.10 office rule: > 10,000 m² needs a 12 m road or a station within 500 m', () => {
  const small = plot([[0, 0], [40, 0], [40, 40], [0, 40]]);   // low-rise office stays under 10,000 m²
  const ok = makeDesigns(buildSite(small, { roadEdge: 0, roadWidth: 8, type: 'office' }), { inZone: true, station: null });
  assert.equal(ok.find(d => d.id === 'C').checks.find(c => c.label === 'Office size in ย.10').pass, true);
  const big = makeDesigns(buildSite(RECT, { roadEdge: 0, roadWidth: 8, type: 'office' }), { inZone: true, station: null });
  const a = big.find(d => d.id === 'A'), c = big.find(d => d.id === 'C');
  assert.ok(a.gfa > 10000);
  assert.equal(a.checks.find(x => x.label === 'Office size in ย.10').pass, false);
  assert.ok(c.gfa <= 10000 && c.gfa > 8000, `capped office C is ${c.gfa.toFixed(0)} m²`);
  assert.ok(c.pass, 'capped office C passes');
});

test('corner plot: each road gets its own building line', () => {
  const roads = [{ edge: 0, width: 20 }, { edge: 1, width: 8 }];
  const s = buildSite(RECT, { roads });
  near(multiArea(s.base(s.modes.high)), 88 * 48, 88 * 48 * 0.003, 'high-rise 6 m all round');
  // low-rise: 2 m (20 m road, 1/10) + 2 m (8 m road, 6 − 8/2) + 3 m on the two other sides
  near(multiArea(s.base(s.modes.low)), 95 * 55, 95 * 55 * 0.003, 'low-rise per-road lines');
});

test('corner plot: one qualifying road is enough for a high-rise (MR 33 ข้อ 2)', () => {
  const s = buildSite(RECT, { roads: [{ edge: 0, width: 20 }, { edge: 1, width: 8 }] });
  assert.equal(s.hrSite.ok, true);
  assert.equal(s.primary.W, 20);
  assert.equal(buildSite(RECT, { roads: [{ edge: 0, width: 8 }, { edge: 1, width: 8 }] }).hrSite.ok, false);
});

test('corner plot: sky plane follows the road nearest the building (BMA ข้อ 49)', () => {
  const s = buildSite(RECT, { roads: [{ edge: 0, width: 20 }, { edge: 1, width: 8 }] });
  const ds = makeDesigns(s, { inZone: true, station: null });
  const a = ds.find(d => d.id === 'A');
  assert.equal(a.gov.W, 8, 'tie at 6 m goes to the narrower road');
  assert.ok(a.pass, JSON.stringify(a.checks.filter(c => !c.pass)));
  // a road-side check exists for each road
  assert.equal(a.checks.filter(c => c.label.startsWith('Distance to edge')).length, 2);
});

test('QA: a road side split into collinear pieces keeps its full frontage', () => {
  const split = plot([[0, 0], [15, 0], [32, 0], [50, 0], [68, 0], [85, 0], [100, 0], [100, 60], [0, 60]]);
  const roads = [0, 1, 2, 3, 4, 5].map(edge => ({ edge, width: 12 }));
  const s = buildSite(split, { roads });
  near(s.primary.frontageRun, 100, 0.5, 'frontage run');
  assert.equal(s.hrSite.ok, true);
});

test('QA: a plot too small for any floor fails with a reason, not silently', () => {
  const tiny = plot([[0, 0], [10, 0], [10, 10], [0, 10]]);
  for (const d of makeDesigns(buildSite(tiny, { roadEdge: 0, roadWidth: 12 }), { inZone: true, station: null })) {
    assert.equal(d.pass, false, d.id);
    const c = d.checks.find(x => x.label === 'A usable floor fits');
    assert.ok(c && c.pass === false, `${d.id} has the explicit failing check`);
  }
});

test('QA: a huge plot still gets a capped high-rise (bisection bound)', () => {
  const huge = plot([[0, 0], [500, 0], [500, 500], [0, 500]]);
  const a = makeDesigns(buildSite(huge, { roadEdge: 0, roadWidth: 12 }), { inZone: true, station: null }).find(d => d.id === 'A');
  assert.ok(a.floorsCount >= 8, `A has ${a.floorsCount} floors`);
  assert.ok(a.gfa <= 30000 + 1 && a.gfa > 25000, `A gfa ${a.gfa.toFixed(0)}`);
  assert.ok(a.pass, JSON.stringify(a.checks.filter(c => !c.pass)));
});

test('30,000 m² cap applies to high-rise when road < 18 m', () => {
  const big = plot([[0, 0], [120, 0], [120, 80], [0, 80]]);   // 9,600 m² → FAR 8 = 76,800
  assert.equal(buildSite(big, { roadEdge: 0, roadWidth: 12 }).modes.high.gfaCap, 30000);
  near(buildSite(big, { roadEdge: 0, roadWidth: 20 }).modes.high.gfaCap, 76800, 5, 'no cap on 20 m road');
});
