"""Builds src/lib/places-data.json from public-domain US Census files, so finding a ZIP or town needs no outside service.

usage: python3 scripts/build-places.py <folder holding the unzipped 2024 Gazetteer zcta and place files and sub-est2024.csv>
"""
import csv, glob, json, os, re, sys

src = sys.argv[1]
def rows(pattern):
    with open(glob.glob(os.path.join(src, pattern))[0], encoding="utf-8-sig") as f:
        for r in csv.DictReader(f, delimiter="\t"): yield {k.strip(): (v or "").strip() for k, v in r.items() if k}

pop = {}
with open(os.path.join(src, "sub-est2024.csv"), encoding="latin-1") as f:
    for r in csv.DictReader(f):
        if r["SUMLEV"] == "162": pop[r["STATE"].zfill(2) + r["PLACE"].zfill(5)] = int(r["POPESTIMATE2024"])

RENAME = {"Nashville-Davidson": "Nashville", "Louisville/Jefferson County": "Louisville", "Boise City": "Boise", "Urban Honolulu": "Honolulu", "Lexington-Fayette": "Lexington",
          "Athens-Clarke County": "Athens", "Augusta-Richmond County": "Augusta", "Macon-Bibb County": "Macon", "San Buenaventura (Ventura)": "Ventura", "El Paso de Robles (Paso Robles)": "Paso Robles", "Butte-Silver Bow": "Butte"}
# Its Census centre is pulled out to sea by the Farallon Islands.
MOVED = {("San Francisco", "CA"): (37.774, -122.419)}
# Whole boroughs people search for, which the Census counts only as part of New York.
EXTRA = [("Brooklyn", "NY", 40.65, -73.95, 2600000), ("Queens", "NY", 40.72, -73.80, 2250000), ("Manhattan", "NY", 40.78, -73.97, 1600000), ("Bronx", "NY", 40.85, -73.87, 1350000), ("Staten Island", "NY", 40.58, -74.15, 490000)]
def clean(name):
    name = re.sub(r" \(balance\)$", "", name)
    name = re.sub(r" (city and borough|consolidated government|metropolitan government|metro government|unified government|urban county|metro township|municipality|corporation|borough|village|city|town|CDP|comunidad|zona urbana)$", "", name)
    return re.sub(r" \([^)]*\)$", "", RENAME.get(name, name))

best = {}
for r in rows("*place_national.txt"):
    p = (clean(r["NAME"]), r["USPS"], round(float(r["INTPTLAT"]), 3), round(float(r["INTPTLONG"]), 3), pop.get(r["GEOID"], 0))
    if p[1] == "PR": continue
    if (p[0], p[1]) in MOVED: p = (p[0], p[1], *MOVED[(p[0], p[1])], p[4])
    if (k := (p[0].lower(), p[1])) not in best or best[k][4] < p[4]: best[k] = p
for p in EXTRA: best[(p[0].lower(), p[1])] = p
places = sorted(best.values(), key=lambda p: (-p[4], p[0], p[1]))
zips = sorted((r["GEOID"], round(float(r["INTPTLAT"]), 3), round(float(r["INTPTLONG"]), 3)) for r in rows("*zcta_national.txt"))
out = {"places": "\n".join("|".join(map(str, p[:4])) for p in places), "zips": "\n".join("|".join(map(str, z)) for z in zips)}
json.dump(out, open(os.path.join(os.path.dirname(__file__), "../src/lib/places-data.json"), "w"), ensure_ascii=False)
print(len(places), "places,", len(zips), "ZIPs")
