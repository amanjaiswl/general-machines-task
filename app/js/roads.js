// Matches plot edges to real roads from the pre-extracted OSM file.
import { makeFrame, open, centroidLL, distToSegment, sub, len } from './geo.js';

let roads = [];

export async function loadRoads(url = 'data/roads.geojson') {
  const gj = await (await fetch(url)).json();
  roads = gj.features.map(f => {
    const c = f.geometry.coordinates;
    const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
    return { p: f.properties, c, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  return roads.length;
}

const MAX_DIST = 35;      // m from the plot edge midpoint to the road centreline
const MAX_ANGLE = 30;     // degrees between plot edge and road segment

// For each plot edge, the best roughly-parallel road within MAX_DIST, or null.
export function matchEdges(plotLL) {
  if (!roads.length) return null;
  const ring = open(plotLL);
  const frame = makeFrame(centroidLL(ring));
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  const pad = 0.0006;   // ~65 m
  const box = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  const near = roads.filter(r => r.bbox[0] <= box[2] && r.bbox[2] >= box[0] && r.bbox[1] <= box[3] && r.bbox[3] >= box[1])
    .map(r => ({ ...r, m: r.c.map(frame.toM) }));
  const ringM = ring.map(frame.toM);

  return ringM.map((a, i) => {
    const b = ringM[(i + 1) % ringM.length];
    const e = sub(b, a), el = len(e);
    if (el < 1) return null;
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let best = null;
    for (const r of near) {
      for (let k = 0; k < r.m.length - 1; k++) {
        const s0 = r.m[k], s1 = r.m[k + 1], sd = sub(s1, s0), sl = len(sd);
        if (sl < 0.5) continue;
        const cos = Math.abs(e[0] * sd[0] + e[1] * sd[1]) / (el * sl);
        if (cos < Math.cos(MAX_ANGLE * Math.PI / 180)) continue;
        const d = distToSegment(mid, s0, s1);
        if (d > MAX_DIST) continue;
        // Prefer public, named roads: a service way (driveway, car-park aisle) is
        // usually private, so it only wins when nothing else is close.
        const score = d + (r.p.highway === 'service' ? 25 : 0) + (r.p.name || r.p.name_en ? 0 : 5);
        if (!best || score < best.score) best = { dist: d, score, props: r.p, coords: r.c };
      }
    }
    return best;
  });
}

// A road adjoins an edge if its centreline is within half its width plus a
// 12 m allowance (footpath, verge, mapping error) of the edge midpoint.
export const adjoins = m => !!m && m.props.highway !== 'service' && m.dist <= m.props.est / 2 + 12;

// Frontage edge: the widest public road that adjoins the plot (MR 33 ข้อ 2
// needs only one side on a wide enough road, and a developer fronts the main
// road). Ties go to the closer road. If nothing adjoins, the best-scored match.
export function bestEdge(matches) {
  let bi = -1, best = null;
  matches?.forEach((m, i) => {
    if (!adjoins(m)) return;
    if (!best || m.props.est > best.props.est || (m.props.est === best.props.est && m.dist < best.dist)) { best = m; bi = i; }
  });
  if (bi >= 0) return bi;
  let bd = Infinity;
  matches?.forEach((m, i) => { if (m && m.score < bd) { bd = m.score; bi = i; } });
  return bi;
}

// Other named roads the plot adjoins, for the "also faces" note.
export function otherRoads(matches, edge) {
  const names = new Set();
  matches?.forEach((m, i) => { if (i !== edge && adjoins(m)) names.add(roadLabel(m.props)); });
  if (matches?.[edge]) names.delete(roadLabel(matches[edge].props));
  return [...names];
}

export function roadLabel(p) {
  const nm = p.name_en && p.name ? `${p.name_en} (${p.name})` : p.name || p.name_en || 'Unnamed road';
  return nm;
}
