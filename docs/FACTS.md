# Facts sheet for the one-pager

Raw material only. The brief says the write-up must be the candidate's own, so this is a list of facts and numbers, grouped under the four headings, to write from. Details: `docs/DECISIONS.md`, `docs/research/*.md`.

## 1. What you understood (the domain)
- The developer's question is "how big, how tall, what could it look like" before paying an architect. The answer is the intersection of two legal layers:
  - **City plan (zoning):** Bangkok Comprehensive Plan B.E. 2556, still in force. The 4th revision is a draft, expected late 2027, and renumbers the zones.
  - **Building control:** Building Control Act B.E. 2522 → Ministerial Regulation 33 (high-rise), and the BMA Building Control Ordinance 2544.
- ย.10 (brown) is very-high-density residential: FAR 8, open space ≥ 4% of floor area, ≥ 50% of open space permeable. Condos have no zone-level road condition. Hotels over 80 rooms and offices over 10,000 m² need a ≥ 12 m road or a mass-transit station within 500 m.
- The high-rise threshold (23 m) changes everything:
  - 6 m from every boundary, including the road (MR 33 ข้อ 4);
  - a 6 m fire lane (ข้อ 3);
  - one side ≥ 12 m on a road ≥ 10 m (ข้อ 2), and ≥ 18 m roads above 30,000 m²;
  - FAR cap 10 (ข้อ 5);
  - open space 30% of land if residential, 10% otherwise (ข้อ 6).
- Height is limited by road width: height ≤ 2 × the distance to the far side of the road nearest the building (BMA ข้อ 49). The building line is 6 m from the centreline for roads < 10 m, W/10 for 10–20 m roads, and 2 m for roads > 20 m (BMA ข้อ 50).
- **Road width is the hidden variable.** It decides whether a high-rise is allowed at all, and whether a 30,000 m² cap applies. On SKV53 (8,341 m²), FAR 8 would allow 66,728 m², but the road is under 18 m, so a high-rise is capped at 30,000 m².

## 2. What you did, and why
- Three parallel AI researchers (zoning, building control, site data), then read the primary Thai texts to check them.
- Chose ย.10 (condo-native, 13 official polygons, rule text read in full). Always show something buildable (low-rise fallback, capped variants).
- Built: any-shape plot on a real 3D map → roads detected → rules → allowed space → 3 designs with measured pass/fail checklists and floor tables. Condo, hotel and office. Three real OSM sites.
- Tested: 16 hand-computed geometry tests run before every deploy; browser probes on every site × type; a QA agent tries to break it.

## 3. Technical decisions, and why
- **Stack:** static site on GitHub Pages, no backend. MapLibre GL 6.19 with OpenFreeMap tiles (keyless) for the 3D context. terra-draw for drawing. polygon-clipping for booleans. ES modules from jsDelivr, no build step.
- **Allowed space:**
  - In a local metric frame, plot minus a strip around each edge, with the strip width set per edge: road edges get max(6, building line), neighbours get 6 m (high-rise) or 3 m (low-rise). This works for concave plots, where per-edge half-planes don't.
  - The sky plane is a half-plane parallel to the governing road, d ≥ h/2 − W, so each floor is a linear-time clip of the once-computed setback region.
  - Strip end caps are circumscribed, so setbacks are never short.
- **Designs:**
  - A: max floor area, at least 23 m.
  - B: point tower.
  - C: low-rise under 23 m, capped when the zone limits that type.
  - The footprint is found by bisection on an extra uniform setback until the open-space rule is met. The checklist re-measures the final geometry rather than trusting the construction.
- **Site data:**
  - BMA City Planning GIS for the ย.10 polygons.
  - OSM via Overpass, pre-extracted into static files: 7,266 roads and 225 electric mass-transit stations. Overpass went down several times during the build, so nothing depends on it at runtime.
  - OSM buildings in the basemap for context.
- **Road width:** tagged width (2% of roads), else lanes × 3.25 m + footpaths (11%), else a class default (87%). Always labelled "estimated" with its source, and overridable. Frontage is the widest adjoining public road.
- **Smoothness:** 80–430 ms per edit → ~50 ms median after the half-plane change. Edits are coalesced to one recompute per animation frame. Static data loads once.

## 4. What's still wrong, and what you'd do next
- **Road widths:** OSM estimates understate main roads (Sukhumvit shows 15.8 m). Next: a BMA road-width dataset or survey input.
- **Context heights:** OSM heights are partial. Next: Google Open Buildings 2.5D heights, or photogrammetric tiles.
- **Not modelled:** road-widening lines, the 80 m-road height relief in BMA ข้อ 49, aviation limits, FAR bonuses (ข้อ 53+), basements, parking area in the floor area, unit mix, structure.
- **Interpretations that need an official's view:**
  - ข้อ 49 "nearest road" read per building, not per point;
  - a hotel treated as non-residential for open space;
  - station distance measured to the station node rather than the station area.
- **Only one zone.** The rule engine is data-driven (`rules.js`), so other zones are mostly data entry.
- **Designs are massing, not architecture.** Next: unit layouts, cores, a parking podium, and diffusion-rendered concept images.

## For the transcript note: where the AI was wrong, and how it was caught
1. A researcher called the 6 m high-rise boundary rule "industry practice, clause unknown". **Caught by** reading MR 33 in Thai: it is ข้อ 4, and it applies to road boundaries too.
2. A researcher said condos in ย.8–ย.10 need a 10 m road. **Caught by** downloading the ย.10 rule PDF from the BMA GIS layer: there is no condo condition.
3. Conflicting open-space bases (largest floor vs land area). **Settled by** MR 33 ข้อ 6: 30% of land for residential high-rise.
4. My own geometry: the setback corners were 7 cm short, and a later fix made the sky-plane cut 41% too strict. **Caught by** measured checklists and hand-computed unit tests. The tests also caught my own wrong hand calculation (1040 m² vs the correct 896 m²).
5. The invented sample plot faced no public road. **Caught by** road detection. Replaced with real OSM sites.
6. "Nearest road" as frontage wrongly failed every high-rise on SKV53. **Caught by** testing real sites. Changed to the widest adjoining public road.
7. The first station list included ordinary diesel State Railway stops. **Caught by** reading the ย.10 wording (electric mass transit).
8. The stack researcher suggested a 5-day-old MapLibre release. **Caught by** the pinning rule (≥ 2 weeks old).
