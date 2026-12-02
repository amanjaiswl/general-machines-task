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

// Area of a polygon-clipping MultiPolygon (outer rings minus holes).
export function multiArea(mp) {
  let a = 0;
  for (const poly of mp) poly.forEach((ring, i) => { a += (i === 0 ? 1 : -1) * Math.abs(signedArea(ring)); });
  return a;
}

export function centroidLL(ringLL) {
  const r = open(ringLL);
  return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
}

// Capsule: every point within distance d of segment ab, as a closed ring.
export function capsule(a, b, d, arcSteps = 10) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const pts = [];
  for (let i = 0; i <= arcSteps; i++) {
    const t = ang - Math.PI / 2 + (Math.PI * i) / arcSteps;
    pts.push([b[0] + d * Math.cos(t), b[1] + d * Math.sin(t)]);
  }
  for (let i = 0; i <= arcSteps; i++) {
    const t = ang + Math.PI / 2 + (Math.PI * i) / arcSteps;
    pts.push([a[0] + d * Math.cos(t), a[1] + d * Math.sin(t)]);
  }
  return close(pts);
}

// Area inside the plot that is at least dists[i] from boundary edge i
// (edge i runs from vertex i to vertex i+1). Correct for concave plots,
// unlike intersecting per-edge half-planes. Returns a MultiPolygon.
export function setbackRegion(ringM, dists) {
  const r = open(ringM);
  const plot = [close(r)];
  const cuts = [];
  r.forEach((a, i) => {
    const d = dists[i] ?? 0;
    if (d > 0) cuts.push([capsule(a, r[(i + 1) % r.length], d)]);
  });
  return cuts.length ? polygonClipping.difference(plot, ...cuts) : [plot];
}

export function isSimple(ringM) {
  const r = open(ringM), n = r.length;
  if (n < 3) return false;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const hit = (p1, p2, p3, p4) => {
    const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j - i <= 1 || (i === 0 && j === n - 1)) continue;
    if (hit(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return false;
  }
  return true;
}

export function distToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
