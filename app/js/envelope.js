// The site model: plot geometry in metres plus the legal "allowed space" for
// a high-rise (≥ 23 m) and a low-rise (< 23 m) condo in zone ย.10.
import { makeFrame, open, signedArea, multiArea, setbackRegion, centroidLL, isSimple, clipHalfPlane, len, sub } from './geo.js';
import { ZONE, BC, TYPES, OPEN_LAND, roadBuildingLine, lowSide } from './rules.js';

export function buildSite(plotLL, { roadEdge, roadWidth, type = 'condo' }) {
  const T = TYPES[type] || TYPES.condo;
  const fh = T.floorHeight;
  const openKey = T.residential ? 'residential' : 'other';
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
      maxHeight: Infinity, openLand: OPEN_LAND.high[openKey], openSrc: OPEN_LAND.high.src,
      gfaCap: Math.min(ZONE.far, BC.hrFarCap) * area * 1 > BC.hrBigGFA && !hrSite.bigRoadOk
        ? Math.min(BC.hrBigGFA, ZONE.far * area) : Math.min(ZONE.far, BC.hrFarCap) * area,
    },
    low: {
      key: 'low', label: 'Low-rise (< 23 m)',
      roadSetback: buildingLine, sideSetback: lowSide(BC.highRise - 0.01),
      maxHeight: Math.floor((BC.highRise - 0.01) / fh) * fh,
      openLand: OPEN_LAND.low[openKey], openSrc: OPEN_LAND.low.src, gfaCap: ZONE.far * area,
    },
  };

  const dists = m => ringM.map((_, i) => (i === roadEdge ? m.roadSetback : m.sideSetback));

  // Unit normal of the road edge pointing into the plot (ring orientation decides the side).
  const ccw = signedArea(ringM) > 0;
  const e = sub(roadB, roadA), el = len(e) || 1;
  const inward = ccw ? [-e[1] / el, e[0] / el] : [e[1] / el, -e[0] / el];

  // Setback region: the expensive boolean op, done once per (mode, extra).
  const baseCache = new Map();
  function base(mode, extra = 0) {
    const key = `${mode.key}|${extra.toFixed(4)}`;
    if (!baseCache.has(key)) baseCache.set(key, simple ? setbackRegion(ringM, dists(mode).map(d => d + extra)) : []);
    return baseCache.get(key);
  }

  // BMA ข้อ 49 sky plane: h ≤ 2 × (W + d)  ⇔  d ≥ h/2 − W, with d the distance
  // from the road line into the plot. That is a half-plane parallel to the road,
  // so the region at height h is the setback region clipped by it.
  const skyOffset = h => h / BC.skyFactor - W;
  const clipAt = (mp, h) => clipHalfPlane(mp, roadA, inward, skyOffset(h));
  function region(mode, h, extra = 0) {
    const b = base(mode, extra);
    return skyOffset(h) > 0 ? clipAt(b, h) : b;
  }

  // Height below which the sky plane does not bite (the face sits at the road setback).
  const skyFree = mode => BC.skyFactor * (W + mode.roadSetback);

  return {
    frame, ringM, ringLL, n, area, simple, W, roadEdge, roadA, roadB, frontage, buildingLine, type, T, fh,
    hrSite, modes, region, skyFree, clipAt, skyOffset,
    toLLMulti: mp => mp.map(poly => poly.map(ring => ring.map(frame.toLL))),
  };
}

// Stepped envelope for display: one slab below the sky plane, then one per floor.
export function envelopeTiers(site, mode, topHeight) {
  const fh = site.fh;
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
