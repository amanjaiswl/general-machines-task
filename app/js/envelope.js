// The site model: plot geometry in metres plus the legal "allowed space" for
// a high-rise (≥ 23 m) and a low-rise (< 23 m) building in zone ย.10.
// A plot can face several public roads (corner plots).
import { makeFrame, open, signedArea, multiArea, setbackRegion, centroidLL, isSimple, clipHalfPlane, len, sub, mpDistToSegment } from './geo.js';
import { ZONE, BC, TYPES, OPEN_LAND, roadBuildingLine, lowSide } from './rules.js';

// opts: { roads: [{ edge, width, name? }], type }  or the single-road form { roadEdge, roadWidth, type }.
export function buildSite(plotLL, opts) {
  const type = opts.type || 'condo';
  const T = TYPES[type] || TYPES.condo;
  const fh = T.floorHeight;
  const openKey = T.residential ? 'residential' : 'other';
  const ringLL = open(plotLL);
  const frame = makeFrame(centroidLL(ringLL));
  const ringM = ringLL.map(frame.toM);
  const n = ringM.length;
  const area = Math.abs(signedArea(ringM));
  const simple = isSimple(ringM);
  const ccw = signedArea(ringM) > 0;

  const input = opts.roads?.length ? opts.roads : [{ edge: opts.roadEdge ?? 0, width: opts.roadWidth ?? 10 }];
  const roads = input.filter(r => r.edge >= 0 && r.edge < n).map(r => {
    const A = ringM[r.edge], B = ringM[(r.edge + 1) % n];
    const e = sub(B, A), el = len(e) || 1;
    return {
      edge: r.edge, W: r.width, name: r.name || '', A, B, frontage: el,
      inward: ccw ? [-e[1] / el, e[0] / el] : [e[1] / el, -e[0] / el],   // unit normal into the plot
      buildingLine: roadBuildingLine(r.width),                            // BMA ข้อ 50
    };
  });
  const roadEdges = new Set(roads.map(r => r.edge));

  // A "side" of the plot can be drawn as several nearly collinear edges (or a
  // gentle curve). For the frontage rule, sum each run of consecutive road edges
  // that turn < 20° and
  // carry the same width, and give every edge in the run the run's length.
  const dirOf = r => Math.atan2(r.B[1] - r.A[1], r.B[0] - r.A[0]);
  const byEdge = new Map(roads.map(r => [r.edge, r]));
  for (const r of roads) {
    let run = r.frontage;
    const same = (a, b) => b && Math.abs(a.W - b.W) < 1e-9
      && Math.abs(Math.atan2(Math.sin(dirOf(a) - dirOf(b)), Math.cos(dirOf(a) - dirOf(b)))) < (20 * Math.PI) / 180;
    for (let k = 1, prev = r; k < n; k++) { const nx = byEdge.get((r.edge + k) % n); if (!same(prev, nx)) break; run += nx.frontage; prev = nx; }
    for (let k = 1, prev = r; k < n; k++) { const pv = byEdge.get((r.edge - k + n) % n); if (!same(prev, pv)) break; run += pv.frontage; prev = pv; }
    r.frontageRun = Math.min(run, roads.filter(x => Math.abs(x.W - r.W) < 1e-9).reduce((s, x) => s + x.frontage, 0));
  }

  // MR 33 ข้อ 2: one side ≥ 12 m on a public road ≥ 10 m (≥ 18 m above 30,000 m²). Any road may qualify.
  const qualifies = (r, minW) => r.frontageRun >= BC.frontageMin && r.W >= minW;
  const hrSite = {
    ok: roads.some(r => qualifies(r, BC.hrRoadMin)),
    bigRoadOk: roads.some(r => qualifies(r, BC.hrRoadMinBig)),
    frontageOk: roads.some(r => r.frontageRun >= BC.frontageMin),
    roadOk: roads.some(r => r.W >= BC.hrRoadMin),
  };
  // Primary road: the one that best satisfies MR 33 ข้อ 2, else the widest.
  const primary = [...roads].sort((a, b) =>
    (qualifies(b, BC.hrRoadMin) - qualifies(a, BC.hrRoadMin)) || (b.W - a.W) || (b.frontageRun - a.frontageRun))[0];

  const farHigh = Math.min(ZONE.far, BC.hrFarCap) * area;
  const modes = {
    high: {
      key: 'high', label: 'High-rise (≥ 23 m)', sideSetback: BC.hrBoundary,
      setbackOf: r => Math.max(BC.hrBoundary, r.buildingLine),            // MR 33 ข้อ 4 and BMA ข้อ 50
      maxHeight: Infinity, openLand: OPEN_LAND.high[openKey], openSrc: OPEN_LAND.high.src,
      gfaCap: farHigh > BC.hrBigGFA && !hrSite.bigRoadOk ? BC.hrBigGFA : farHigh,
    },
    low: {
      key: 'low', label: 'Low-rise (< 23 m)', sideSetback: lowSide(BC.highRise - 0.01),
      setbackOf: r => r.buildingLine,
      maxHeight: Math.floor((BC.highRise - 0.01) / fh) * fh,
      openLand: OPEN_LAND.low[openKey], openSrc: OPEN_LAND.low.src, gfaCap: ZONE.far * area,
    },
  };
  for (const m of Object.values(modes)) m.roadSetback = m.setbackOf(primary);   // for display

  const dists = mode => ringM.map((_, i) => {
    const r = roads.find(x => x.edge === i);
    return r ? mode.setbackOf(r) : mode.sideSetback;
  });

  // Setback region: the expensive boolean op, done once per (mode, extra).
  const baseCache = new Map();
  function base(mode, extra = 0) {
    const key = `${mode.key}|${extra.toFixed(4)}`;
    if (!baseCache.has(key)) baseCache.set(key, simple ? setbackRegion(ringM, dists(mode).map(d => d + extra)) : []);
    return baseCache.get(key);
  }

  // BMA ข้อ 49 sky plane for road r: h ≤ 2 × (W + d) ⇔ d ≥ h/2 − W, with d the
  // distance from the road line into the plot: a half-plane parallel to r.
  const skyOffset = (h, r = primary) => h / BC.skyFactor - r.W;
  const clipAt = (mp, h, r = primary) => clipHalfPlane(mp, r.A, r.inward, skyOffset(h, r));
  function region(mode, h, extra = 0, r = primary) {
    const b = base(mode, extra);
    return skyOffset(h, r) > 0 ? clipAt(b, h, r) : b;
  }
  const skyFree = (mode, r = primary) => BC.skyFactor * (r.W + mode.setbackOf(r));

  // BMA ข้อ 49 measures from "the public road nearest the building". Ties go to
  // the narrower road (stricter).
  function nearestRoad(mp) {
    let best = null;
    for (const r of roads) {
      const d = mpDistToSegment(mp, r.A, r.B);
      if (!best || d < best.d - 0.5 || (Math.abs(d - best.d) <= 0.5 && r.W < best.r.W)) best = { r, d };
    }
    return best?.r || primary;
  }

  return {
    frame, ringM, ringLL, n, area, simple, type, T, fh, roads, roadEdges, primary, hrSite, modes,
    // single-road aliases (primary road), used for display
    W: Math.max(...roads.map(r => r.W)), roadEdge: primary.edge, roadA: primary.A, roadB: primary.B,
    frontage: primary.frontageRun, buildingLine: primary.buildingLine,
    region, base, skyFree, clipAt, skyOffset, nearestRoad,
    toLLMulti: mp => mp.map(poly => poly.map(ring => ring.map(frame.toLL))),
  };
}

// Stepped envelope for display: one slab below the sky plane, then one per floor,
// using the governing (nearest) road r.
export function envelopeTiers(site, mode, topHeight, r = site.primary) {
  const fh = site.fh;
  const tiers = [];
  const h0 = Math.min(site.skyFree(mode, r), mode.maxHeight, topHeight);
  const base = site.region(mode, h0, 0, r);
  if (base.length) tiers.push({ base: 0, top: h0, mp: base, area: multiArea(base) });
  for (let b = h0; b < Math.min(mode.maxHeight, topHeight) - 0.01; b += fh) {
    const top = Math.min(b + fh, mode.maxHeight, topHeight);
    const mp = site.region(mode, top, 0, r);
    if (!mp.length) break;
    tiers.push({ base: b, top, mp, area: multiArea(mp) });
  }
  return tiers;
}
