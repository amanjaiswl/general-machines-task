#!/usr/bin/env python3
"""Pre-extract OSM roads around every ย.10 polygon into app/data/roads.geojson.

Usage: python3 -I scripts/fetch_roads.py [app/data/y10.geojson] [app/data/roads.geojson]

Each road carries its name, OSM class, any width/lanes tags, and an estimated
right-of-way width with the source of the estimate. Legal road width in Thai
building law is the right-of-way (เขตทาง), which includes footpaths, so
carriageway-only figures understate it; the app always lets the user override.
"""
import json, sys, time, urllib.parse, urllib.request

SRC = sys.argv[1] if len(sys.argv) > 1 else "app/data/y10.geojson"
OUT = sys.argv[2] if len(sys.argv) > 2 else "app/data/roads.geojson"
PAD = 0.0025  # ~270 m around each zone polygon
MIRRORS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
           "https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]

# Default right-of-way by OSM class when nothing is tagged (Bangkok, metres).
CLASS_DEFAULT = {
    "motorway": 40, "trunk": 40, "primary": 30, "secondary": 20, "tertiary": 16,
    "unclassified": 10, "residential": 8, "living_street": 6, "service": 6,
    "motorway_link": 10, "trunk_link": 10, "primary_link": 10, "secondary_link": 10, "tertiary_link": 8,
}
LANE_W = 3.25        # m per traffic lane
FOOTPATH = {"primary": 3, "trunk": 3, "secondary": 2.5, "tertiary": 2}  # m per side, added to lane-based estimates


def bboxes(gj):
    for f in gj["features"]:
        polys = [f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon" else f["geometry"]["coordinates"]
        pts = [p for poly in polys for p in poly[0]]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        yield (min(ys) - PAD, min(xs) - PAD, max(ys) + PAD, max(xs) + PAD)


def estimate(tags):
    hw = tags.get("highway", "")
    w = tags.get("width", "").replace("m", "").strip()
    try:
        wf = float(w)
        if 2 <= wf <= 120:
            return round(wf, 1), "OSM width tag"
    except ValueError:
        pass
    try:
        lanes = int(tags.get("lanes", ""))
        if 1 <= lanes <= 16:
            base = lanes * LANE_W + 2 * FOOTPATH.get(hw.replace("_link", ""), 1.5)
            return round(base, 1), f"{lanes} lanes × {LANE_W} m + footpaths"
    except ValueError:
        pass
    return CLASS_DEFAULT.get(hw, 8), f"default for OSM '{hw}'"


def main():
    gj = json.load(open(SRC))
    parts = "".join(
        f'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"]({s:.5f},{w:.5f},{n:.5f},{e:.5f});'
        for s, w, n, e in bboxes(gj))
    q = f"[out:json][timeout:120];({parts});out tags geom;"
    t0 = time.time()
    data = None
    for url in MIRRORS:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(),
                                         headers={"User-Agent": "zoning-envelope-prototype/1.0"})
            data = json.load(urllib.request.urlopen(req, timeout=180))
            print(f"fetched from {url}")
            break
        except Exception as e:  # busy mirror: try the next one
            print(f"{url}: {e}")
    if data is None:
        sys.exit("all Overpass mirrors failed")
    feats, stats = [], {"width": 0, "lanes": 0, "default": 0}
    for el in data.get("elements", []):
        if el.get("type") != "way" or "geometry" not in el:
            continue
        t = el.get("tags", {})
        if t.get("access") == "private" or t.get("area") == "yes":
            continue
        est, src = estimate(t)
        stats["width" if src.startswith("OSM width") else "lanes" if "lanes" in src else "default"] += 1
        feats.append({"type": "Feature", "properties": {
            "id": el["id"], "name": t.get("name", ""), "name_en": t.get("name:en", ""), "highway": t.get("highway"),
            "lanes": t.get("lanes"), "width_tag": t.get("width"), "est": est, "src": src},
            "geometry": {"type": "LineString", "coordinates": [[round(p["lon"], 6), round(p["lat"], 6)] for p in el["geometry"]]}})
    json.dump({"type": "FeatureCollection",
               "source": "© OpenStreetMap contributors (ODbL), via Overpass API",
               "fetched": time.strftime("%Y-%m-%d"), "features": feats},
              open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"{len(feats)} roads in {time.time() - t0:.1f}s; width source counts: {stats}")


main()
