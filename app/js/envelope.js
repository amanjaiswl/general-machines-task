// Plot + inputs -> allowed building envelope.
// RULE VALUES ARE PLACEHOLDERS until the zoning and building-control research
// is verified. They sit in one object so the real rule set can replace them
// without touching geometry or rendering.
import { makeFrame, open, signedArea, multiArea, setbackRegion, centroidLL, isSimple } from './geo.js';

export const PLACEHOLDER_RULES = {
  far: 7,               // floor area ratio
  osrPct: 4.5,          // open space as % of total floor area
  roadSetback: 6,       // m from the road-facing boundary
  sideSetback: 3,       // m from other boundaries
  maxHeight: 80,        // m absolute cap
  roadHeightFactor: 2,  // height <= factor x horizontal distance to far side of road
  floorHeight: 3.2,     // m per storey, for GFA estimates
};

export function computeEnvelope(plotLL, { roadEdge, roadWidth, rules = PLACEHOLDER_RULES }) {
  const ringLL = open(plotLL);
  const frame = makeFrame(centroidLL(ringLL));
  const ringM = ringLL.map(frame.toM);
  const plotArea = Math.abs(signedArea(ringM));
  const simple = isSimple(ringM);

  const dists = ringM.map((_, i) => (i === roadEdge ? rules.roadSetback : rules.sideSetback));
  const region = simple ? setbackRegion(ringM, dists) : [];
  const footprintArea = multiArea(region);

  // Simplified road rule: building face sits at the road setback, so the
  // horizontal distance to the far side of the road is roadWidth + roadSetback.
  const roadLimit = rules.roadHeightFactor * (roadWidth + rules.roadSetback);
  const maxHeight = Math.min(rules.maxHeight, roadLimit);

  const toLLMulti = mp => mp.map(poly => poly.map(ring => ring.map(frame.toLL)));
  return {
    plotArea, footprintArea, maxHeight, simple,
    maxGFA: rules.far * plotArea,
    heightGoverned: roadLimit < rules.maxHeight ? 'road width' : 'absolute cap',
    envelopeLL: toLLMulti(region),
    edgeLengths: ringM.map((p, i) => Math.hypot(ringM[(i + 1) % ringM.length][0] - p[0], ringM[(i + 1) % ringM.length][1] - p[1])),
    rules,
  };
}
