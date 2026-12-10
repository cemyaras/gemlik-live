"""List buildings, roads and areas within ~100 m of the clock tower (src/clock-tower.json) to art-direct the square.

Run: .venv/bin/python -I scripts/square_context.py [--radius 100] [--min-area 150]

Prints only ids, areas, centroids relative to the tower (dx east, dz south, metres), distance, compass sector (scene
axes, grid not true north) and the nearest road (name, kind, gap). Never prints geometry. Deterministic. Output is for
estimated art direction only: it does not claim any building is the one in a photograph.
"""

import argparse
import json
import math
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument("--radius", type=float, default=100)
ap.add_argument("--min-area", type=float, default=150, help="small footprints inside 45 m are always listed")
ap.add_argument("--map", type=float, nargs=4, metavar=("X0", "X1", "Z0", "Z1"), help="also print an ASCII plan")
ap.add_argument("--cell", type=int, default=4, help="ASCII plan cell size in metres")
ap.add_argument("--check", type=float, nargs="*", metavar="X Z", help="print clearances for scene points x z [x z ...]")
args = ap.parse_args()

tower = json.loads((ROOT / "src/clock-tower.json").read_text())
vec = json.loads((ROOT / "public/data/vectors.json").read_text())
tx, tz = tower["x"], tower["z"]
SECTORS = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"]


def sector(dx, dz):
    # scene axes: +x east, +z south; angle measured clockwise from east when viewed from above
    return SECTORS[int(((math.degrees(math.atan2(dz, dx)) % 360) + 22.5) // 45) % 8]


roads = []
for r in vec["roads"]:
    line = LineString(r["path"])
    ribbon = line.buffer(r["width"] / 2, cap_style="flat")
    gap = ribbon.distance(Point(tx, tz))
    if gap <= args.radius:
        roads.append((gap, r, line, ribbon))

print(f"tower {tower['id']} at ({tx}, {tz})")
print("-- roads (gap to ribbon from tower) --")
for gap, r, _, _ in sorted(roads, key=lambda t: t[0]):
    print(f"{r['id']:<16} {r['kind']:<12} w={r['width']:<5} {r.get('name', '-'):<28} gap={gap:6.1f}")

print("-- areas --")
for a in vec["areas"]:
    poly = Polygon(a["rings"][0])
    d = poly.distance(Point(tx, tz))
    if d <= args.radius and a.get("kind") in ("park", "grass", "pedestrian", "pier", "wood", "sand"):
        c = poly.centroid
        print(f"{a['id']:<16} {a['kind']:<10} area={poly.area:7.0f} d={d:6.1f} centroid=({c.x - tx:+.0f},{c.y - tz:+.0f})")

print("-- sea / pier --")
sea = [Polygon(w["rings"][0], w["rings"][1:]).buffer(0) for w in vec["water"]]
for s in sea:
    # nearest sea point to the tower (the clipped study-area bounds also count as "water" edges; read with care)
    p = s.exterior.interpolate(s.exterior.project(Point(tx, tz)))
    print(f"nearest sea-polygon edge point: dx={p.x - tx:+.0f} dz={p.y - tz:+.0f} dist={s.exterior.distance(Point(tx, tz)):.0f}")
for a in vec["areas"]:
    if a.get("kind") == "pier":
        c = Polygon(a["rings"][0]).centroid
        print(f"pier {a['id']} centroid dx={c.x - tx:+.0f} dz={c.y - tz:+.0f}")

print("-- buildings (id, height, area, centroid dx/dz, dist, sector, nearest road) --")
rows = []
for b in vec["buildings"]:
    ext, *holes = b["rings"]
    poly = Polygon(ext, holes)
    if not poly.is_valid:
        poly = poly.buffer(0)
    c = poly.centroid
    dx, dz = c.x - tx, c.y - tz
    dist = math.hypot(dx, dz)
    if dist > args.radius or (poly.area < args.min_area and dist > 45):
        continue
    near = min(((poly.distance(rb), r) for _, r, _, rb in roads), key=lambda t: t[0], default=(None, None))
    rows.append((dist, b, poly.area, dx, dz, near))
for dist, b, area, dx, dz, (rg, r) in sorted(rows, key=lambda t: t[0]):
    road = f"{r['kind']}:{r.get('name', '-')} gap={rg:.1f}" if r else "-"
    print(
        f"{b['id']:<14} h={b['height']:<5} area={area:6.0f} d=({dx:+6.1f},{dz:+6.1f}) r={dist:5.1f} {sector(dx, dz):<2} "
        f"{b.get('name', '')}  | {road}"
    )
print(f"{len(rows)} buildings listed")

if args.map:
    # ASCII plan of the square: B building, o mall (largest), R road ribbon, P pedestrian/pier, G park/grass, ~ sea,
    # T tower. 4 m cells; rows are scene z (south down), columns scene x (east right). Estimated planning aid only.
    from shapely.geometry import box
    from shapely.prepared import prep

    x0, x1, z0, z1 = args.map
    cell = args.cell
    layers = []
    for b in vec["buildings"]:
        poly = Polygon(b["rings"][0], b["rings"][1:]).buffer(0)
        if poly.intersects(box(x0, z0, x1, z1)):
            layers.append(("o" if b["id"] == "w1378079330" else "B", prep(poly)))
    for r in vec["roads"]:
        if r["kind"] in ("footway", "path", "steps", "cycleway"):
            continue
        rb = LineString(r["path"]).buffer(r["width"] / 2, cap_style="flat")
        if rb.intersects(box(x0, z0, x1, z1)):
            layers.append(("R", prep(rb)))
    for a in vec["areas"]:
        k = {"park": "G", "grass": "G", "wood": "G", "pedestrian": "P", "pier": "P"}.get(a.get("kind"))
        if k:
            poly = Polygon(a["rings"][0]).buffer(0)
            if poly.intersects(box(x0, z0, x1, z1)):
                layers.append((k, prep(poly)))
    seas = [prep(s) for s in sea]
    print(f"-- map x {x0}..{x1}, z {z0}..{z1}, cell {cell} m (tower at x={tx:.0f}, z={tz:.0f}) --")
    for z in range(int(z0), int(z1), cell):
        line = ""
        for x in range(int(x0), int(x1), cell):
            p = Point(x + cell / 2, z + cell / 2)
            ch = "."
            if any(s.contains(p) for s in seas):
                ch = "~"
            for k, pp in layers:
                if pp.contains(p):
                    if k in "Bo" or ch in ".~" or (k == "R" and ch in "GP"):
                        ch = k
            if abs(p.x - tx) < cell / 2 and abs(p.y - tz) < cell / 2:
                ch = "T"
            line += ch
        print(f"{z:5d} {line}")

if args.check:
    # Clearance of candidate prop positions (scene x z pairs): nearest building / road ribbon / area it lies in.
    allb = [(b["id"], Polygon(b["rings"][0], b["rings"][1:]).buffer(0)) for b in vec["buildings"]]
    allr = [(r["id"], r["kind"], LineString(r["path"]).buffer(r["width"] / 2, cap_style="flat")) for r in vec["roads"]]
    alla = [(a["id"], a.get("kind"), Polygon(a["rings"][0]).buffer(0)) for a in vec["areas"]]
    pts = list(zip(args.check[0::2], args.check[1::2]))
    for x, z in pts:
        p = Point(x, z)
        bd, bid = min(((poly.distance(p), i) for i, poly in allb), key=lambda t: t[0])
        rd, rid, rk = min(((poly.distance(p), i, k) for i, k, poly in allr), key=lambda t: t[0])
        inn = [f"{k}:{i}" for i, k, poly in alla if poly.contains(p)]
        sea_d = min(s.distance(p) for s in sea)
        print(f"({x:7.1f},{z:7.1f}) bld {bd:5.1f} {bid:<14} road {rd:5.1f} {rk}:{rid:<14} sea {sea_d:5.1f} in={inn}")
