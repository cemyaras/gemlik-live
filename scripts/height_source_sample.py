"""Count local building height attributes and sample nearby DSM grid variability."""

from collections import Counter
import json
from math import isfinite
from pathlib import Path
from statistics import median
from xml.etree import ElementTree


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public/data"
RAW = ROOT / "data/raw/vectors"
OVERTURE_RELEASE = "2026-11-18.0"
OSM_HEIGHT_TAGS = ("height", "building:levels", "num_floors")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def presence(attributes, key):
    if key not in attributes:
        return "missing"
    value = attributes[key]
    if value is None:
        return "null"
    try:
        number = float(value)
    except (TypeError, ValueError):
        return "other"
    if not isfinite(number):
        return "other"
    if number == 0:
        return "zero"
    return "positive" if number > 0 else "negative"


def coverage(records, keys):
    return {key: dict(Counter(presence(record, key) for record in records)) for key in keys}


def osm_buildings(path):
    records = {"way": [], "relation": []}
    for _, item in ElementTree.iterparse(path, events=("end",)):
        if item.tag in records:
            tags = {tag.get("k"): tag.get("v") for tag in item.findall("tag")}
            if "building" in tags and tags["building"] != "no":
                records[item.tag].append(tags)
        if item.tag in ("node", "way", "relation"):
            item.clear()
    return records


def terrain_sample(buildings, terrain):
    width, height = terrain["width"], terrain["height"]
    dx, dz = terrain["dx"], terrain["dz"]
    elevations = terrain["elevations"]
    samples = []
    for building in buildings:
        # The ring bounding-box centre is sufficient for choosing nearby grid cells.
        x, z = zip(*building["rings"][0])
        i = round(((min(x) + max(x)) / 2 - terrain["x0"]) / dx)
        j = round(((min(z) + max(z)) / 2 - terrain["z0"]) / dz)
        nearby = [
            elevations[y * width + x]
            for y in range(max(0, j - 1), min(height, j + 2))
            for x in range(max(0, i - 1), min(width, i + 2))
        ]
        samples.append({"id": building["id"], "source": building["source"],
                        "nearbyDsmRangeM": round(max(nearby) - min(nearby), 2)})
    return samples


def main():
    vectors = read_json(DATA / "vectors.json")
    bbox = ",".join(str(value) for value in vectors["bbox"])
    osm_file = RAW / f"{bbox}.osm"
    overture_file = RAW / f"buildings-{OVERTURE_RELEASE}-{bbox}.geojson"
    osm = osm_buildings(osm_file)
    supplemental_relations = [
        record for path in sorted(RAW.glob("relation-*.osm"))
        for record in osm_buildings(path)["relation"]
    ]
    overture = [item["properties"] for item in read_json(overture_file)["features"]]
    buildings = vectors["buildings"]
    by_source = {}
    sample = []
    for source in sorted({item["source"] for item in buildings}):
        features = sorted((item for item in buildings if item["source"] == source), key=lambda item: item["id"])
        by_source[source] = {
            "count": len(features),
            "heightSource": Counter(item["heightSource"] for item in features),
            "heightM": Counter(item["height"] for item in features),
            "heightProvider": Counter(item.get("heightProvider", "missing") for item in features),
        }
        # Six evenly spaced IDs per source, chosen without using their heights.
        sample.extend(features[round(i * (len(features) - 1) / 5)] for i in range(6))
    nearby = terrain_sample(sample, read_json(DATA / "terrain.json"))
    print(json.dumps({
        "publishedBySource": by_source,
        "osmSnapshot": osm_file.name,
        "osmBuildings": {
            kind: {"count": len(records), "attributes": coverage(records, OSM_HEIGHT_TAGS)}
            for kind, records in osm.items()
        },
        "osmSupplementalRelations": {
            "count": len(supplemental_relations),
            "attributes": coverage(supplemental_relations, OSM_HEIGHT_TAGS),
        },
        "overtureSnapshot": overture_file.name,
        "overtureCandidates": len(overture),
        "overtureAttributes": coverage(overture, ("height", "num_floors")),
        "nearbyDsmSample": nearby,
        "nearbyDsmMedianRangeM": median(item["nearbyDsmRangeM"] for item in nearby),
    }, indent=2))


if __name__ == "__main__":
    main()
