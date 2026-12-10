"""List the pier, mole, quay roads and waterfront buildings within ~60 m of the coast to art-direct the waterfront strip.

Run: .venv/bin/python -I scripts/waterfront_context.py [--coast 60] [--min-area 120] [--map X0 X1 Z0 Z1] [--cell 4]

Prints only ids, areas, heights, centroids (scene x/z, metres), distance to the coast, facing bearing (direction from the
building to the nearest coast point, scene axes, grid not true north), the nearest road (name, kind, gap) and, for the
pier, its end points, length and width. Never prints geometry. Deterministic. Output is for estimated art direction
only: it does not claim any building is the one in a photograph.
"""

import argparse
import json
import math
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument("--coast", type=float, default=60, help="max building distance to the coast, metres")
ap.add_argument("--min-area", type=float, default=120)
ap.add_argument("--map", type=float, nargs=4, metavar=("X0", "X1", "Z0", "Z1"), help="also print an ASCII plan")
ap.add_argument("--cell", type=int, default=4)
args = ap.parse_args()

vec = json.loads((ROOT / "public/data/vectors.json").read_text())
sea = [Polygon(w["rings"][0], w["rings"][1:]).buffer(0) for w in vec["water"]]
land_edge = None
for s in sea:
    land_edge = s.boundary if land_edge is None else land_edge.union(s.boundary)
SECTORS = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"]


def sector(dx, dz):
    return SECTORS[int(((math.degrees(math.atan2(dz, dx)) % 360) + 22.5) // 45) % 8]


print("-- pier / mole / quay areas --")
for a in vec["areas"]:
    if a.get("kind") in ("pier", "pedestrian", "sand"):
        poly = Polygon(a["rings"][0]).buffer(0)
        if poly.distance(land_edge) < 40:
            c = poly.centroid
            line = f"{a['id']:<14} {a['kind']:<10} area={poly.area:7.0f} centroid=({c.x:+.0f},{c.y:+.0f}) coast gap={poly.distance(land_edge):.1f}"
            if a["kind"] == "pier":
                r = poly.minimum_rotated_rectangle
                pts = list(r.exterior.coords)[:4]
                e = [math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(3)]
                long_i = 0 if e[0] >= e[1] else 1
                p, q = pts[long_i], pts[long_i + 1]
                bearing = math.degrees(math.atan2(q[1] - p[1], q[0] - p[0])) % 180
                line += f" | length={max(e[0], e[1]):.0f} width={min(e[0], e[1]):.0f} bearing={bearing:.0f}deg (0=east, +ve toward south)"
                line += f" | ends=({p[0]:+.0f},{p[1]:+.0f})..({q[0]:+.0f},{q[1]:+.0f}) vertices={len(a['rings'][0])}"
            print(line)

print("-- roads within 60 m of the coast --")
roads = []
for r in vec["roads"]:
    line = LineString(r["path"])
    ribbon = line.buffer(r["width"] / 2, cap_style="flat")
    d = ribbon.distance(land_edge)
    if d < 60:
        roads.append((r, ribbon))
        print(f"{r['id']:<16} {r['kind']:<12} w={r['width']:<5} {r.get('name', '-'):<28} coast gap={d:5.1f} length={line.length:5.0f}")

print("-- buildings (id, height, area, centroid, coast dist, facing sector, nearest road) --")
rows = []
for b in vec["buildings"]:
    poly = Polygon(b["rings"][0], b["rings"][1:]).buffer(0)
    if poly.area < args.min_area:
        continue
    d = poly.distance(land_edge)
    if d > args.coast:
        continue
    c = poly.centroid
    a, cp = nearest_points(poly, land_edge)
    near = min(((poly.distance(rb), r) for r, rb in roads), key=lambda t: t[0], default=(None, None))
    rows.append((c.x, c.y, b, poly.area, d, sector(cp.x - a.x, cp.y - a.y), near))
for x, z, b, area, d, fac, (rg, r) in sorted(rows, key=lambda t: t[0]):
    road = f"{r['kind']}:{r.get('name', '-')} gap={rg:.1f}" if r else "-"
    print(f"{b['id']:<14} h={b['height']:<5} area={area:6.0f} c=({x:+7.1f},{z:+7.1f}) coast={d:5.1f} faces {fac:<2} {b.get('name', '')} | {road}")
print(f"{len(rows)} buildings listed")

if args.map:
    from shapely.geometry import box
    from shapely.prepared import prep

    x0, x1, z0, z1 = args.map
    layers = []
    for b in vec["buildings"]:
        poly = Polygon(b["rings"][0], b["rings"][1:]).buffer(0)
        if poly.intersects(box(x0, z0, x1, z1)):
            layers.append(("B", prep(poly)))
    for r, rb in roads:
        if r["kind"] not in ("footway", "path", "steps", "cycleway"):
            layers.append(("R", prep(rb)))
    for a in vec["areas"]:
        k = {"pedestrian": "P", "pier": "#", "sand": "s"}.get(a.get("kind"))
        if k:
            poly = Polygon(a["rings"][0]).buffer(0)
            if poly.intersects(box(x0, z0, x1, z1)):
                layers.append((k, prep(poly)))
    seas = [prep(s) for s in sea]
    print(f"-- map x {x0}..{x1}, z {z0}..{z1}, cell {args.cell} m (B building, R carriageway, P pedestrian, # pier, s sand, ~ sea) --")
    for z in range(int(z0), int(z1), args.cell):
        line = ""
        for x in range(int(x0), int(x1), args.cell):
            p = Point(x + args.cell / 2, z + args.cell / 2)
            ch = "~" if any(s.contains(p) for s in seas) else "."
            for k, pp in layers:
                if pp.contains(p) and (k == "B" or ch in ".~" or (k == "R" and ch in "Ps")):
                    ch = k
            line += ch
        print(f"{z:5d} {line}")
