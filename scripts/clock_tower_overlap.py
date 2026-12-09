"""Check that the clock-tower footprint (src/clock-tower.json, planter radius 3.6 m) avoids building footprints and roads.

Run: .venv/bin/python -I scripts/clock_tower_overlap.py

Prints only counts and ids (never the data). A road is its centreline buffered by width/2 (flat caps).
Also prints the smallest gap to a building and to a road ribbon.
"""

import json
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parent.parent
RADIUS = 3.6  # planter radius in src/landmarks.ts clockTower()

tower = json.loads((ROOT / "src/clock-tower.json").read_text())
vec = json.loads((ROOT / "public/data/vectors.json").read_text())
disc = Point(tower["x"], tower["z"]).buffer(RADIUS)

hit_b, near_b = [], float("inf")
for b in vec["buildings"]:
    ext, *holes = b["rings"]
    poly = Polygon(ext, holes)
    if not poly.is_valid:
        poly = poly.buffer(0)
    near_b = min(near_b, poly.distance(disc))
    if poly.intersects(disc):
        hit_b.append(b["id"])

hit_r, near_r = [], float("inf")
for r in vec["roads"]:
    ribbon = LineString(r["path"]).buffer(r["width"] / 2, cap_style="flat")
    near_r = min(near_r, ribbon.distance(disc))
    if ribbon.intersects(disc):
        hit_r.append(r["id"])

print(json.dumps({
    "tower": tower["id"],
    "buildings": len(vec["buildings"]),
    "roads": len(vec["roads"]),
    "buildingOverlaps": len(hit_b),
    "buildingOverlapIds": hit_b[:10],
    "roadOverlaps": len(hit_r),
    "roadOverlapIds": hit_r[:10],
    "nearestBuildingGapM": round(near_b, 2),
    "nearestRoadGapM": round(near_r, 2),
}, indent=2))
