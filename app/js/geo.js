// Geometry in a local metric frame. A plot is small (< 1 km), so an
// equirectangular projection around its centroid is accurate to well under 0.1%.
import polygonClipping from 'polygon-clipping';

const R = 6378137;
const D2R = Math.PI / 180;

export function makeFrame([lon0, lat0]) {
  const k = Math.cos(lat0 * D2R);
  return {
    toM: ([lon, lat]) => [(lon - lon0) * D2R * R * k, (lat - lat0) * D2R * R],
    toLL: ([x, y]) => [lon0 + x / (R * k) / D2R, lat0 + y / R / D2R],
  };
}

// Rings are handled "open" (no repeated closing point) internally.
export const open = ring => (ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ? ring.slice(0, -1) : ring.slice();
export const close = ring => [...ring, ring[0]];

export function signedArea(ring) {
  const r = open(ring);
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

// Area of a MultiPolygon (outer rings minus holes).
export function multiArea(mp) {
  let a = 0;
  for (const poly of mp) poly.forEach((ring, i) => { a += (i === 0 ? 1 : -1) * Math.abs(signedArea(ring)); });
  return a;
}

export function centroidLL(ringLL) {
  const r = open(ringLL);
  return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
}

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const len = v => Math.hypot(v[0], v[1]);

// Capsule: every point within distance d of segment ab, as a closed ring.
// Straight sides are exact. Each end cap is a circumscribed polygon: its edges
// are tangent to the true circle (vertices at radius d / cos(step/2), offset by
// half a step), so the polygon always contains the true capsule and setbacks
// never come out short. Excess is confined to the rounded corners.
export function capsule(a, b, d, arcSteps = 10) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const step = Math.PI / arcSteps, rOut = d / Math.cos(step / 2);
  const cap = (c, t0) => {
    const pts = [[c[0] + d * Math.cos(t0), c[1] + d * Math.sin(t0)]];
    for (let i = 0; i < arcSteps; i++) {
      const t = t0 + step / 2 + i * step;
      pts.push([c[0] + rOut * Math.cos(t), c[1] + rOut * Math.sin(t)]);
    }
    pts.push([c[0] + d * Math.cos(t0 + Math.PI), c[1] + d * Math.sin(t0 + Math.PI)]);
    return pts;
  };
  return close([...cap(b, ang - Math.PI / 2), ...cap(a, ang + Math.PI / 2)]);
}

// Segment ab extended by L at both ends (used to cut with an infinite line).
export function extend(a, b, L = 2000) {
  const d = sub(b, a), n = len(d) || 1, u = [d[0] / n, d[1] / n];
  return [[a[0] - u[0] * L, a[1] - u[1] * L], [b[0] + u[0] * L, b[1] + u[1] * L]];
}

export const difference = (a, ...b) => (b.length ? polygonClipping.difference(a, ...b) : a);
export const intersection = (a, b) => polygonClipping.intersection(a, b);

// Plot (open ring, metres) minus a strip of width dists[i] along each edge i,
// minus any extra cut regions. Correct for concave plots. Returns a MultiPolygon.
export function setbackRegion(ringM, dists, extraCuts = []) {
  const r = open(ringM);
  const cuts = [];
  r.forEach((a, i) => {
    const d = dists[i] ?? 0;
    if (d > 0) cuts.push([capsule(a, r[(i + 1) % r.length], d)]);
  });
  return difference([[close(r)]], ...cuts, ...extraCuts);
}

// Keep the part of a MultiPolygon where dot(p − origin, normal) ≥ offset
// (normal is a unit vector). Sutherland–Hodgman per ring: linear time and
// exact for concave rings too (it may leave zero-width slivers along the
// cut line, which do not change area and lie inside the allowed side).
export function clipHalfPlane(mp, origin, normal, offset) {
  const s = p => (p[0] - origin[0]) * normal[0] + (p[1] - origin[1]) * normal[1] - offset;
  const out = [];
  for (const poly of mp) {
    const rings = [];
    for (const ring of poly) {
      const r = open(ring), res = [];
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length], sp = s(p), sq = s(q);
        if (sp >= 0) res.push(p);
        if ((sp >= 0) !== (sq >= 0)) {
          const t = sp / (sp - sq);
          res.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
      if (res.length >= 3) rings.push(close(res));
      else if (rings.length === 0) break;   // outer ring gone: drop the polygon
    }
    if (rings.length) out.push(rings);
  }
  return out;
}

export function isSimple(ringM) {
  const r = open(ringM), n = r.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j - i <= 1 || (i === 0 && j === n - 1)) continue;
    if (segIntersect(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return false;
  }
  return true;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function segIntersect(p1, p2, p3, p4) {
  const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

export function distToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Perpendicular distance from p to the infinite line through a and b.
export function distToLine(p, a, b) {
  const d = sub(b, a);
  return Math.abs(cross(a, b, p)) / (len(d) || 1);
}

export function segSegDist(a, b, c, d) {
  if (segIntersect(a, b, c, d)) return 0;
  return Math.min(distToSegment(a, c, d), distToSegment(b, c, d), distToSegment(c, a, b), distToSegment(d, a, b));
}

// Smallest distance between any edge of a MultiPolygon and segment ab.
export function mpDistToSegment(mp, a, b) {
  let m = Infinity;
  for (const poly of mp) for (const ring of poly) {
    const r = open(ring);
    for (let i = 0; i < r.length; i++) m = Math.min(m, segSegDist(r[i], r[(i + 1) % r.length], a, b));
  }
  return m;
}

export function mpVertices(mp) {
  const out = [];
  for (const poly of mp) for (const ring of poly) out.push(...open(ring));
  return out;
}

export function pointInRing(p, ring) {
  const r = open(ring);
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function pointInMP(p, mp) {
  return mp.some(poly => pointInRing(p, poly[0]) && !poly.slice(1).some(h => pointInRing(p, h)));
}

// Approximate pole of inaccessibility: the interior point farthest from the boundary.
export function interiorPoint(mp, steps = 24) {
  const v = mpVertices(mp);
  if (!v.length) return null;
  const xs = v.map(p => p[0]), ys = v.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = null, bestD = -1;
  for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
    const p = [x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * j) / steps];
    if (!pointInMP(p, mp)) continue;
    let d = Infinity;
    for (const poly of mp) for (const ring of poly) {
      const r = open(ring);
      for (let k = 0; k < r.length; k++) d = Math.min(d, distToSegment(p, r[k], r[(k + 1) % r.length]));
    }
    if (d > bestD) { bestD = d; best = p; }
  }
  return best && { point: best, clearance: bestD };
}
