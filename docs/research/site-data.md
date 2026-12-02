# Site data

## Surrounding buildings
- OpenFreeMap vector tiles (OpenMapTiles schema, OpenStreetMap data), `building-3d` layer: footprint plus `render_height`.
- Heights come from OSM `height` / `building:levels` where tagged, otherwise a default. Coverage of heights in Bangkok is partial (Biljecki 2020; a 2025 Bangkok study had to estimate heights with ML). Treat context heights as indicative.
- Buildings that lie entirely inside the plot are hidden, because the design replaces them.

## Zone boundaries
- BMA City Planning Office ArcGIS service (`cpudgiapp.bangkok.go.th`, layer 1, 2556 plan). The 13 ย.10 polygons are saved to `app/data/y10.geojson`, built by a script from the official query.

## Roads (`scripts/fetch_roads.py` → `app/data/roads.geojson`)
- OSM ways (`highway` = motorway…service) within ~270 m of every ย.10 polygon, fetched through the Overpass API on 2026-12-02. 7,266 ways.
- **Width is rarely tagged.** 158 ways (2%) have `width`, 817 (11%) only `lanes`, and 6,291 (87%) have neither.
- How the estimate is made, in order:
  1. The `width` tag.
  2. Lanes × 3.25 m plus footpaths (3 m per side on primary/trunk, 2.5 m on secondary, 2 m on tertiary, 1.5 m elsewhere).
  3. A default per class (primary 30, secondary 20, tertiary 16, unclassified 10, residential 8, service 6).
- **Known bias:** lane-based estimates understate main roads. OSM puts Sukhumvit Road at 15.8 m (3 lanes), while its right-of-way is clearly wider. The legal figure is the right-of-way (เขตทาง) from the survey, so the UI labels every width "estimated" with its source and makes typing the real value easy.

## Road matching (`app/js/roads.js`)
- For each plot edge: the nearest road segment within 35 m of the edge midpoint and within 30° of parallel.
- Service ways are penalised (often private). Unnamed roads are penalised slightly.
- Frontage = the widest public road that adjoins the plot (centreline within width/2 + 12 m); ties go to the closer one. Other adjoining roads are listed as "also faces".

## Example sites (real outlines from OSM)
| Site | OSM way | Zone | Why it's included |
|---|---|---|---|
| SKV53, Sukhumvit Rd, former Bangkok Prep primary campus | 303716617 | ย.10-4 | Real redevelopment site on a main road. High-rise allowed, 30,000 m² cap (road < 18 m) |
| Polo Club car park, Soi Pluk Chit | 1155177558 | ย.10-5 | Narrow soi (< 10 m): high-rise fails, low-rise fallback passes |
| Construction site, Soi Phun Suk | 1337200787 | ย.10-9 | Irregular 11-corner shape on a 3 m soi (tagged width) |
