// The site model: plot geometry in metres plus the legal "allowed space" for
// a high-rise (≥ 23 m) and a low-rise (< 23 m) condo in zone ย.10.
import { makeFrame, open, signedArea, multiArea, setbackRegion, centroidLL, isSimple, capsule, extend, len, sub } from './geo.js';
import { ZONE, BC, ASSUME, roadBuildingLine, lowSide } from './rules.js';

export function buildSite(plotLL, { roadEdge, roadWidth }) {
  const ringLL = open(plotLL);
  const frame = makeFrame(centroidLL(ringLL));
  const ringM = ringLL.map(frame.toM);
  const n = ringM.length;
  const area = Math.abs(signedArea(ringM));
  const simple = isSimple(ringM);
  const W = roadWidth;
  const roadA = ringM[roadEdge], roadB = ringM[(roadEdge + 1) % n];
  const frontage = len(sub(roadB, roadA));
  const buildingLine = roadBuildingLine(W);

  const hrSite = { frontageOk: frontage >= BC.frontageMin, roadOk: W >= BC.hrRoadMin, bigRoadOk: W >= BC.hrRoadMinBig };
  hrSite.ok = hrSite.frontageOk && hrSite.roadOk;

  const modes = {
    high: {
      key: 'high', label: 'High-rise (≥ 23 m)',
      roadSetback: Math.max(BC.hrBoundary, buildingLine), sideSetback: BC.hrBoundary,
      maxHeight: Infinity, openLand: BC.hrOpenLand,
      gfaCap: Math.min(ZONE.far, BC.hrFarCap) * area * 1 > BC.hrBigGFA && !hrSite.bigRoadOk
        ? Math.min(BC.hrBigGFA, ZONE.far * area) : Math.min(ZONE.far, BC.hrFarCap) * area,
    },
    low: {
      key: 'low', label: 'Low-rise (< 23 m)',
      roadSetback: buildingLine, sideSetback: lowSide(BC.highRise - 0.01),
      maxHeight: Math.floor((BC.highRise - 0.01) / ASSUME.floorHeight) * ASSUME.floorHeight,
      openLand: BC.lowOpenLand, gfaCap: ZONE.far * area,
    },
  };

  const dists = m => ringM.map((_, i) => (i === roadEdge ? m.roadSetback : m.sideSetback));
  const [lineA, lineB] = extend(roadA, roadB);

  // Allowed region at height h: setbacks, plus the BMA ข้อ 49 sky plane
  // h ≤ 2 × (W + d)  ⇔  d ≥ h/2 − W, where d is distance from the road edge.
  // Cut with a strip around the (extended) road line; the strip's far half
  // lies outside the plot, so only the plot side is affected.
  const cache = new Map();
  function region(mode, h, extra = 0) {
    const key = `${mode.key}|${h.toFixed(2)}|${extra.toFixed(3)}`;
    if (cache.has(key)) return cache.get(key);
    const sky = h / BC.skyFactor - W;
    const cuts = sky > mode.roadSetback + extra ? [[capsule(lineA, lineB, sky, 2)]] : [];
    const r = simple ? setbackRegion(ringM, dists(mode).map(d => d + extra), cuts) : [];
    cache.set(key, r);
    return r;
  }

  // Height below which the sky plane does not bite (the face sits at the road setback).
  const skyFree = mode => BC.skyFactor * (W + mode.roadSetback);

  return {
    frame, ringM, ringLL, n, area, simple, W, roadEdge, roadA, roadB, frontage, buildingLine,
    hrSite, modes, region, skyFree,
    toLLMulti: mp => mp.map(poly => poly.map(ring => ring.map(frame.toLL))),
  };
}

// Stepped envelope for display: one slab below the sky plane, then one per floor.
export function envelopeTiers(site, mode, topHeight) {
  const fh = ASSUME.floorHeight;
  const tiers = [];
  const h0 = Math.min(site.skyFree(mode), mode.maxHeight, topHeight);
  const base = site.region(mode, h0);
  if (base.length) tiers.push({ base: 0, top: h0, mp: base, area: multiArea(base) });
  for (let b = h0; b < Math.min(mode.maxHeight, topHeight) - 0.01; b += fh) {
    const top = Math.min(b + fh, mode.maxHeight, topHeight);
    const mp = site.region(mode, top);
    if (!mp.length) break;
    tiers.push({ base: b, top, mp, area: multiArea(mp) });
  }
  return tiers;
}
