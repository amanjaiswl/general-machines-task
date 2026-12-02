// Concept designs that fit the allowed space, each with a checklist that
// re-measures the generated geometry instead of trusting how it was built.
import { multiArea, intersection, interiorPoint, mpDistToSegment, mpVertices, distToLine, open, close, sub, len } from './geo.js';
import { ZONE, BC, ASSUME, SRC, STATION_RADIUS } from './rules.js';

function requiredOpen(site, mode, gfa) {
  return Math.max((ZONE.osrPct / 100) * gfa, mode.openLand * site.area);
}

// Stack floors inside the allowed space until the floor-area cap is reached.
function stack(site, mode, footprint, { maxFloors = 120 } = {}) {
  const fh = site.fh;
  const floors = [];
  let gfa = 0;
  for (let i = 0; i < maxFloors; i++) {
    const base = i * fh, top = base + fh;
    if (top > mode.maxHeight + 1e-6) break;
    // The footprint already lies inside the setback region, so the floor is
    // just the footprint clipped by the sky-plane half-plane at this height.
    const mp = site.skyOffset(top) > 0 ? site.clipAt(footprint, top) : footprint;
    const area = multiArea(mp);
    if (area < ASSUME.minFloor) break;
    if (gfa + area > mode.gfaCap + 1e-6) break;
    floors.push({ base, top, mp, area });
    gfa += area;
  }
  return { floors, gfa };
}

// Ground footprint shrunk with an extra uniform setback until the ground
// coverage leaves the required open space (bisection on the extra distance).
// coverCap optionally limits the footprint further (e.g. to force more floors).
function coverageLimited(site, mode, targetGFA, coverCap = Infinity) {
  const fh = site.fh;
  const maxCover = Math.min(site.area - requiredOpen(site, mode, targetGFA), coverCap);
  let lo = 0, hi = 60;
  if (multiArea(site.region(mode, fh)) <= maxCover) return site.region(mode, fh);
  for (let k = 0; k < 14; k++) {          // 60 m / 2^14 ≈ 4 mm resolution
    const mid = (lo + hi) / 2;
    if (multiArea(site.region(mode, fh, mid)) > maxCover) lo = mid; else hi = mid;
  }
  return site.region(mode, fh, hi);
}

function rectAround(c, u, halfU, halfV) {
  const v = [-u[1], u[0]];
  const p = (s, t) => [c[0] + u[0] * s + v[0] * t, c[1] + u[1] * s + v[1] * t];
  return [[close([p(-halfU, -halfV), p(halfU, -halfV), p(halfU, halfV), p(-halfU, halfV)])]];
}

export function makeDesigns(site, opts) {
  const out = [];
  const H = site.modes.high, L = site.modes.low;

  // A: maximum floor area, high-rise. The footprint is sized so the floor-area
  // cap needs enough floors to reach 23 m, otherwise it would not be a high-rise.
  {
    const minFloors = Math.ceil(BC.highRise / site.fh);
    const fp = coverageLimited(site, H, H.gfaCap, H.gfaCap / minFloors);
    out.push(finish(site, H, {
      id: 'A', name: 'Max-area slab', blurb: 'Fills the allowed space to reach the full FAR with the fewest floors.',
      ...stack(site, H, fp),
    }, opts));
  }

  // B: slim point tower set back from the road, more open space.
  {
    const ground = coverageLimited(site, H, H.gfaCap);
    const ip = interiorPoint(ground);
    let res = { floors: [], gfa: 0 };
    if (ip) {
      const d = sub(site.roadB, site.roadA), u = [d[0] / (len(d) || 1), d[1] / (len(d) || 1)];
      const target = Math.min(900, 0.6 * multiArea(ground));
      const halfU = Math.sqrt(target * 1.5) / 2, halfV = Math.sqrt(target / 1.5) / 2;
      const fp = intersection(rectAround(ip.point, u, halfU, halfV), ground);
      res = stack(site, H, fp);
    }
    out.push(finish(site, H, {
      id: 'B', name: 'Point tower', blurb: 'A slimmer tower: more open space and views, taller to reach the floor area.', ...res,
    }, opts));
  }

  // C: low-rise under 23 m, works where a high-rise is not allowed. If the
  // zone limits this building type's size here, C is also capped to fit, so
  // there is always one design that passes when any can.
  {
    const stationOk = !!opts.station && opts.station.dist <= STATION_RADIUS;
    const cap = site.T.zoneCap ? site.T.zoneCap(site.W, stationOk) : Infinity;
    const Lc = cap < L.gfaCap ? { ...L, gfaCap: cap } : L;
    // When capped, spread the capped area over every low-rise floor.
    const floorsMax = Math.round(L.maxHeight / site.fh);
    const fp = coverageLimited(site, Lc, Lc.gfaCap, cap < L.gfaCap ? cap / floorsMax : Infinity);
    out.push(finish(site, Lc, {
      id: 'C', name: 'Low-rise block',
      blurb: cap < L.gfaCap
        ? `Under 23 m, and capped at ${fmt(cap)} m² so this ${site.type} meets the ย.10 size limit for this road.`
        : 'Under 23 m, so the high-rise site rules do not apply.',
      ...stack(site, Lc, fp),
    }, opts));
  }
  return out;
}

// opts: { inZone, station: { name, dist } | null }
function finish(site, mode, d, { inZone, station }) {
  const T = site.T;
  const fl = d.floors;
  const height = fl.length ? fl.at(-1).top : 0;
  const ground = fl.length ? fl[0].area : 0;
  const gfa = fl.reduce((s, f) => s + f.area, 0);   // recomputed, not trusted
  const yld = T.yieldOf(gfa);
  const units = yld.n;
  const park = T.parking(gfa, units);
  const parking = park.n;
  const eia = T.eia(gfa, units);
  const stationOk = !!station && station.dist <= STATION_RADIUS;
  const open = site.area - ground;
  const reqOpen = requiredOpen(site, mode, gfa);
  const isHigh = height >= BC.highRise;

  // Measured distances, taken over every floor.
  let roadMin = Infinity, sideMin = Infinity, skyWorst = Infinity;
  const r = site.ringM, n = site.n;
  for (const f of fl) {
    roadMin = Math.min(roadMin, mpDistToSegment(f.mp, site.roadA, site.roadB));
    for (let i = 0; i < n; i++) if (i !== site.roadEdge) sideMin = Math.min(sideMin, mpDistToSegment(f.mp, r[i], r[(i + 1) % n]));
    for (const p of mpVertices(f.mp)) {
      const allowed = BC.skyFactor * (site.W + distToLine(p, site.roadA, site.roadB));
      skyWorst = Math.min(skyWorst, allowed - f.top);
    }
  }
  const tol = 0.05;
  const checks = [];
  const add = (label, value, limit, pass, src, kind = 'rule') => checks.push({ label, value, limit, pass, src, kind });

  add('Inside zone ย.10', inZone ? 'yes' : 'no', 'plot in ย.10', inZone, 'BMA GIS', 'site');
  add('Floor area ratio', (gfa / site.area).toFixed(2), `≤ ${ZONE.far}`, gfa <= ZONE.far * site.area + 1, SRC.far);
  if (isHigh) {
    add('High-rise site: frontage', `${site.frontage.toFixed(1)} m`, `≥ ${BC.frontageMin} m`, site.hrSite.frontageOk, SRC.frontage);
    add('High-rise site: road width', `${site.W} m`, gfa > BC.hrBigGFA ? `≥ ${BC.hrRoadMinBig} m (> 30,000 m²)` : `≥ ${BC.hrRoadMin} m`,
      gfa > BC.hrBigGFA ? site.hrSite.bigRoadOk : site.hrSite.roadOk, SRC.frontage);
  }
  if (T.zoneUse) {
    const z = T.zoneUse(gfa, units, site.W, stationOk);
    add(z.label, z.value, z.limit + (station ? ` · nearest station ${station.name}, ${fmt(station.dist)} m` : ''), z.pass, z.src);
  }
  add('Open space', `${fmt(open)} m²`, `≥ ${fmt(reqOpen)} m² (${ZONE.osrPct}% of floor area or ${mode.openLand * 100}% of land)`,
    open >= reqOpen - 1, `${SRC.osr}, ${mode.openSrc}`);
  add('Distance to road edge', fl.length ? `${roadMin.toFixed(1)} m` : '–', `≥ ${mode.roadSetback.toFixed(1)} m`, roadMin >= mode.roadSetback - tol,
    isHigh ? `${SRC.road}, ${SRC.hrBoundary}` : SRC.road);
  add(isHigh ? 'Distance to neighbours (all sides)' : 'Distance to neighbours', fl.length ? `${sideMin === Infinity ? '–' : sideMin.toFixed(1) + ' m'}` : '–',
    `≥ ${mode.sideSetback} m`, sideMin >= mode.sideSetback - tol, isHigh ? SRC.hrBoundary : SRC.lowSide);
  add('Height vs road (sky plane)', fl.length ? `${Math.max(0, skyWorst).toFixed(1)} m spare` : '–', '≤ 2 × distance to far side of road', skyWorst >= -tol, SRC.sky);
  if (isHigh) add('Fire lane around building', `${Math.min(roadMin, sideMin).toFixed(1)} m clear`, `≥ ${BC.fireLane} m`, Math.min(roadMin, sideMin) >= BC.fireLane - tol, SRC.fire);
  add('Permeable planting area', `${fmt(open * ZONE.permeableShare)} m² needed`, `≥ ${ZONE.permeableShare * 100}% of open space`, true, SRC.osr, 'note');
  add('Car parking', `${fmt(parking)} spaces`, `${park.rule} · secondary source, verify`, true, SRC.parking, 'note');
  add('Environmental impact assessment', eia.required ? 'required' : 'not required', eia.rule, true, SRC.eia, 'note');

  const hard = checks.filter(c => c.kind !== 'note');
  return {
    ...d, mode: mode.key, height, ground, gfa, units, yieldText: yld.text(units), parking, open, reqOpen, isHigh, floorsCount: fl.length, fh: site.fh,
    typicalFloor: fl.length ? fl[Math.floor(fl.length / 2)].area : 0,
    klass: isHigh ? (gfa >= BC.extraLarge ? 'High-rise, extra-large' : 'High-rise') : (gfa > 2000 ? 'Large building' : 'Building'),
    checks, pass: fl.length > 0 && hard.every(c => c.pass),
  };
}

export const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
