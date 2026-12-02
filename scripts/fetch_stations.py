#!/usr/bin/env python3
"""Pre-extract Bangkok mass-transit stations (BTS, MRT, ARL, SRT Red) from OSM.

Usage: python3 -I scripts/fetch_stations.py [app/data/stations.geojson]

Used for the ย.10 "within 500 m of a mass-transit station" exceptions
(hotels over 80 rooms, offices over 10,000 m², large commerce).
"""
import json, sys, time, urllib.parse, urllib.request

OUT = sys.argv[1] if len(sys.argv) > 1 else "app/data/stations.geojson"
BBOX = "13.60,100.40,13.95,100.75"  # greater central Bangkok (S,W,N,E)
MIRRORS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
           "https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
Q = f"""[out:json][timeout:90];
(node["railway"="station"]({BBOX}); node["public_transport"="station"]["train"="yes"]({BBOX});
 node["public_transport"="station"]["subway"="yes"]({BBOX}); node["public_transport"="station"]["light_rail"="yes"]({BBOX});
 node["public_transport"="station"]["monorail"="yes"]({BBOX}););
out body;"""

data = None
for url in MIRRORS:
    try:
        req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": Q}).encode(),
                                     headers={"User-Agent": "zoning-envelope-prototype/1.0"})
        data = json.load(urllib.request.urlopen(req, timeout=120))
        print("fetched from", url)
        break
    except Exception as e:
        print(url, e)
if data is None:
    sys.exit("all Overpass mirrors failed")

seen, feats = set(), []
for el in data["elements"]:
    t = el.get("tags", {})
    if t.get("railway") in ("construction", "proposed") or "construction" in t.get("station", "") or t.get("disused") == "yes":
        continue
    # ย.10 means electric mass-transit stations (สถานีรถไฟฟ้าขนส่งมวลชน): BTS, MRT,
    # ARL, Red Line, monorails. Ordinary State Railway stops do not count.
    net = t.get("network", "")
    electric = t.get("station") in ("subway", "light_rail", "monorail") or any(
        k in net for k in ("BTS", "MRT", "Metropolitan Rapid Transit", "ARL", "Airport Rail", "Sukhumvit Line", "Silom Line", "สายสีแดง", "Red Line"))
    if not electric:
        continue
    name = t.get("name:en") or t.get("name") or ""
    key = (name, round(el["lat"], 3), round(el["lon"], 3))
    if not name or key in seen:
        continue
    seen.add(key)
    feats.append({"type": "Feature", "properties": {"name": name, "name_th": t.get("name", ""),
                  "network": t.get("network", ""), "station": t.get("station", "")},
                  "geometry": {"type": "Point", "coordinates": [round(el["lon"], 6), round(el["lat"], 6)]}})
json.dump({"type": "FeatureCollection", "source": "© OpenStreetMap contributors (ODbL), via Overpass API",
           "fetched": time.strftime("%Y-%m-%d"), "features": feats}, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(feats), "stations")
