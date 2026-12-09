"""Measure road-building overlap and road width statistics in public/data/vectors.json.

Run: .venv/bin/python -I scripts/road_building_overlap.py [--vectors PATH] [--json PATH]

Assumption (mirrors src/mobility.ts): a road is its centreline buffered by width/2 on each side
with flat caps and mitred joins (the renderer offsets vertices along mitred normals).
Shoulders are drawn by the renderer on every non-path-class road, outside the carriageway;
"road+shoulder" adds the shoulder the renderer draws now (`shoulder()`, 10 % of width, max 0.62 m;
`--shoulder fixed` gives the pre-P1.2 0.62 m for baselines; keep in sync with mobility.ts).
Overlap is the intersection area of each road ribbon with each building footprint (holes honoured),
counted per road-building pair; the total uses the union of all roads and all buildings so
overlapping pairs are not double counted. Output is printed as JSON only in aggregate.
"""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import statistics

from shapely import STRtree
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

# Classes without shoulders in src/mobility.ts (the `paths` set).
PATHS = {"footway", "pedestrian", "path", "steps", "bridleway", "cycleway", "corridor", "track"}
MITRE_LIMIT = 1 / 0.55  # renderer clamps the miter scale at 0.55


def shoulder(width):
    """Shoulder width per side as drawn by src/mobility.ts."""
    return min(0.62, width * 0.1)


def ribbon(road, half):
    return LineString(road["path"]).buffer(half, cap_style="flat", join_style="mitre", mitre_limit=MITRE_LIMIT)


def footprint(b):
    exterior, *holes = b["rings"]
    return Polygon(exterior, holes).buffer(0)


def measure(vectors, with_shoulder, shoulder_fn=shoulder):
    roads = vectors["roads"]
    buildings = [footprint(b) for b in vectors["buildings"]]
    tree = STRtree(buildings)
    pairs = 0
    per_class = defaultdict(lambda: {"areaM2": 0.0, "pairs": 0})
    hit_roads, hit_buildings, shapes = set(), set(), []
    for i, road in enumerate(roads):
        half = road["width"] / 2
        if with_shoulder and road["kind"] not in PATHS:
            half += shoulder_fn(road["width"])
        shape = ribbon(road, half)
        shapes.append(shape)
        for j in tree.query(shape):
            area = shape.intersection(buildings[j]).area
            if area > 0.01:
                pairs += 1
                hit_roads.add(i)
                hit_buildings.add(int(j))
                per_class[road["kind"]]["areaM2"] += area
                per_class[road["kind"]]["pairs"] += 1
    union_area = unary_union(shapes).intersection(unary_union(buildings)).area
    return {
        "totalOverlapAreaM2": round(union_area, 1),
        "sumPairAreaM2": round(sum(c["areaM2"] for c in per_class.values()), 1),
        "pairs": pairs,
        "overlappingRoads": len(hit_roads),
        "overlappingBuildings": len(hit_buildings),
        "byClass": {
            k: {"areaM2": round(v["areaM2"], 1), "pairs": v["pairs"]}
            for k, v in sorted(per_class.items(), key=lambda kv: -kv[1]["areaM2"])
        },
    }


def width_stats(roads):
    groups = defaultdict(list)
    for r in roads:
        groups[r["kind"]].append(r)
    out = {}
    for kind, items in sorted(groups.items()):
        widths = [r["width"] for r in items]
        out[kind] = {
            "count": len(items),
            "lengthM": round(sum(LineString(r["path"]).length for r in items)),
            "min": round(min(widths), 2),
            "median": round(statistics.median(widths), 2),
            "max": round(max(widths), 2),
            "sources": dict(Counter(r["widthSource"] for r in items)),
        }
    return out


def report(vectors, shoulder_fn=shoulder):
    stats = width_stats(vectors["roads"])
    return {
        "roads": len(vectors["roads"]),
        "buildings": len(vectors["buildings"]),
        "roadOnly": measure(vectors, False),
        "roadPlusShoulder": measure(vectors, True, shoulder_fn),
        "widthByClass": stats,
        "hierarchyMedianWidth": {k: v["median"] for k, v in sorted(stats.items(), key=lambda kv: -kv[1]["median"])},
    }


def clearance_report(vectors):
    """Residential centreline clearance (same ~2 m sampling as pipeline calibrate_widths) and the
    footway/pedestrian road-building overlap pairs, for characterising residual overlap."""
    import math

    buildings = [footprint(b) for b in vectors["buildings"]]
    tree = STRtree(buildings)

    def nearest(line):
        count = max(2, math.ceil(line.length / 2) + 1)
        pts = [line.interpolate(i / (count - 1), normalized=True) for i in range(count)]
        _, dist = tree.query_nearest(pts, return_distance=True, all_matches=False)
        return float(min(dist))

    edges = [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 6.0, float("inf")]
    residential = [r for r in vectors["roads"] if r["kind"] == "residential"]
    mins = [nearest(LineString(r["path"])) for r in residential]
    hist = {}
    for lo, hi in zip(edges, edges[1:]):
        key = f"{lo}-{hi if hi != float('inf') else 'inf'}"
        hist[key] = sum(lo <= m < hi for m in mins)
    floor = min(r["width"] for r in residential)
    pairs = []
    for r in vectors["roads"]:
        if r["kind"] not in ("footway", "pedestrian"):
            continue
        line = LineString(r["path"])
        shape = ribbon(r, r["width"] / 2)
        for j in tree.query(shape):
            area = shape.intersection(buildings[j]).area
            if area > 0.01:
                pairs.append({
                    "road": r["id"], "kind": r["kind"], "width": r["width"],
                    "roadLengthM": round(line.length, 1),
                    "building": vectors["buildings"][int(j)]["id"],
                    "overlapAreaM2": round(area, 1),
                    "buildingAreaM2": round(buildings[j].area, 1),
                    "minCentrelineDistM": round(nearest(line), 2),
                })
    return {
        "residentialSegments": len(residential),
        "residentialMinClearanceHistogramM": hist,
        "residentialMedianMinClearanceM": round(statistics.median(mins), 2),
        "residentialFloorWidthM": floor,
        "residentialAtFloor": sum(r["width"] == floor for r in residential),
        "residentialAtDefault": sum(r["width"] == 4.5 for r in residential),
        "footwayPedestrianOverlapPairs": sorted(pairs, key=lambda p: (p["road"], p["building"])),
    }


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--vectors", type=Path, default=root / "public/data/vectors.json")
    cli.add_argument("--json", type=Path, help="write the report to this path")
    cli.add_argument("--clearance-json", type=Path, help="write residential clearance histogram and footway overlap pairs")
    cli.add_argument("--shoulder", choices=("scaled", "fixed"), default="scaled",
                     help="shoulder model: scaled = current renderer, fixed = old 0.62 m per side")
    args = cli.parse_args()
    data = json.loads(args.vectors.read_text())
    if args.clearance_json:
        args.clearance_json.write_text(json.dumps(clearance_report(data), indent=2) + "\n")
    fn = shoulder if args.shoulder == "scaled" else (lambda width: 0.62)
    result = report(data, fn)
    result["shoulderModel"] = args.shoulder
    text = json.dumps(result, indent=2)
    print(text)
    if args.json:
        args.json.write_text(text + "\n")
