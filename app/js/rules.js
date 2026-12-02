// Verified rule set for a condominium in Bangkok zone ย.10.
// See docs/research/zoning.md and docs/research/building-control.md.
// P = checked word for word in a primary text, S = secondary sources only.

export const ZONE = {
  code: 'ย.10',
  name: 'Very high-density residential (brown)',
  plan: 'Bangkok Comprehensive Plan B.E. 2556 (in force)',
  far: 8,                  // P: ข้อ 17 (1)
  osrPct: 4,               // P: ข้อ 17 (2), % of total floor area
  permeableShare: 0.5,     // P: ข้อ 17 (2), share of open space that must be permeable
};

export const BC = {
  highRise: 23,            // P: MR 33 ข้อ 1, m, ground to roof deck
  hrBoundary: 6,           // P: MR 33 ข้อ 4, m to neighbour land and public road
  fireLane: 6,             // P: MR 33 ข้อ 3, m unroofed road around the building
  frontageMin: 12,         // P: MR 33 ข้อ 2, m of plot side on a public road
  hrRoadMin: 10,           // P: MR 33 ข้อ 2, m right-of-way (≤ 30,000 m²)
  hrRoadMinBig: 18,        // P: MR 33 ข้อ 2, m right-of-way (> 30,000 m²)
  hrBigGFA: 30000,         // P: MR 33 ข้อ 2
  hrFarCap: 10,            // P: MR 33 ข้อ 5
  hrOpenLand: 0.30,        // P: MR 33 ข้อ 6 (1), share of land, residential high-rise
  lowOpenLand: 0.30,       // S: BMA ข้อ 52 / MR 55 ข้อ 33, residential
  skyFactor: 2,            // P: BMA ข้อ 49
  extraLarge: 10000,       // S: MR 33 ข้อ 1, m²
  eiaUnits: 80,            // S: NEQA / ONEP
  eiaArea: 4000,           // S: m² usable area
  parkingM2: 120,          // S: MR 7 as amended by MR 41, 1 space per m² of floor area (Bangkok)
};

// BMA ข้อ 50 (P): building line, measured from the road edge (property line).
// Road < 10 m: 6 m from the centreline, i.e. 6 − W/2 from the edge.
export function roadBuildingLine(W) {
  if (W < 10) return Math.max(0, 6 - W / 2);
  if (W <= 20) return W / 10;
  return 2;
}

// MR 55 ข้อ 50 / BMA ข้อ 54 (S): walls with openings, not high-rise.
export const lowSide = h => (h <= 9 ? 2 : 3);

export const ASSUME = {
  floorHeight: 3.2,        // m floor to floor
  netToGross: 0.75,        // sellable share of floor area
  avgUnit: 35,             // m² average unit, typical Bangkok city condo
  minFloor: 150,           // m², smallest floor worth building
};

export const SRC = {
  far: 'ย.10 ข้อ 17(1)', osr: 'ย.10 ข้อ 17(2)', hrOpen: 'MR 33 ข้อ 6', lowOpen: 'BMA ข้อ 52',
  road: 'BMA ข้อ 50', hrBoundary: 'MR 33 ข้อ 4', lowSide: 'MR 55 ข้อ 50', sky: 'BMA ข้อ 49',
  frontage: 'MR 33 ข้อ 2', fire: 'MR 33 ข้อ 3', hrFar: 'MR 33 ข้อ 5', parking: 'MR 7 / MR 41', eia: 'NEQA 2535',
};
