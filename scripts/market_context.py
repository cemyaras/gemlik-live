"""List buildings, lane roads and areas near the Balık Pazarı mosque / Kapalı Çarşı to art-direct the old market lanes.

Run: .venv/bin/python -I scripts/market_context.py [--radius 110] [--min-area 60] [--check X Z ...]

Centres: OSM ways w1378080523 (mosque) and w1378077445 (covered market). Prints only ids, areas, heights, centroids
relative to the mosque (dx east, dz south, metres), the long-edge bearing (degrees clockwise from east in scene axes,
grid not true north), distance, nearest road (name, kind, gap) and which of the named lanes is closest. Never prints
geometry. Deterministic. Output is for estimated art direction only: it does not claim any building is the one in a
photograph. `--check` prints clearances of scene points (building / road / area / sea).
"""

import argparse
import json
import math
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument("--radius", type=float, default=110)
ap.add_argument("--min-area", type=float, default=60, help="smaller footprints are skipped")
ap.add_argument("--map", type=float, nargs=4, metavar=("X0", "X1", "Z0", "Z1"), help="also print an ASCII plan (scene x/z)")
ap.add_argument("--cell", type=float, default=3, help="ASCII plan cell size in metres")
ap.add_argument("--check", type=float, nargs="*", metavar="X Z", help="print clearances for scene points x z [x z ...]")
args = ap.parse_args()

MOSQUE, MARKET = "w1378080523", "w1378077445"
LANES = ["Şht. İdris Büyükdönmez Cd.", "Avukat Özgür Aksoy Cd.", "Şerefiye Sk.", "Yalı Sk."]
vec = json.loads((ROOT / "public/data/vectors.json").read_text())


def poly_of(b):
    p = Polygon(b["rings"][0], b["rings"][1:])
    return p if p.is_valid else p.buffer(0)


def bearing(b):
    ring = b["rings"][0]
    best, ang = 0.0, 0.0
    for i in range(len(ring)):
        a, c = ring[i], ring[(i + 1) % len(ring)]
        d = math.hypot(c[0] - a[0], c[1] - a[1])
        if d > best:
            best, ang = d, math.degrees(math.atan2(c[1] - a[1], c[0] - a[0])) % 180
    return ang


byid = {b["id"].split("/")[0]: b for b in vec["buildings"]}
centres = {k: poly_of(byid[k]).centroid for k in (MOSQUE, MARKET)}
mx, mz = centres[MOSQUE].x, centres[MOSQUE].y
for k, c in centres.items():
    b = byid[k]
    print(f"{k} h={b['height']} area={poly_of(b).area:.0f} centroid=({c.x:.1f},{c.y:.1f}) bearing={bearing(b):.0f}")
print(f"market rel. to mosque: dx={centres[MARKET].x - mx:+.1f} dz={centres[MARKET].y - mz:+.1f}")


def near_any(poly):
    return min(poly.distance(c) for c in centres.values())


roads = []
for r in vec["roads"]:
    line = LineString(r["path"])
    ribbon = line.buffer(r["width"] / 2, cap_style="flat")
    if min(ribbon.distance(c) for c in centres.values()) <= args.radius:
        roads.append((r, ribbon))
print("-- roads --")
for r, ribbon in sorted(roads, key=lambda t: t[0].get("name", "~")):
    mark = "*" if r.get("name") in LANES else " "
    print(f"{mark}{r['id']:<14} {r['kind']:<12} w={r['width']:<5} {r.get('name', '-')}")

print("-- areas --")
for a in vec["areas"]:
    poly = Polygon(a["rings"][0]).buffer(0)
    if near_any(poly) <= args.radius and a.get("kind") in ("pedestrian", "park", "grass", "pier", "wood"):
        c = poly.centroid
        print(f"{a['id']:<16} {a['kind']:<10} area={poly.area:6.0f} centroid=({c.x - mx:+.0f},{c.y - mz:+.0f})")

print("-- buildings (id, h, area, d from mosque, bearing, lane, nearest road) --")
rows = []
for b in vec["buildings"]:
    poly = poly_of(b)
    if poly.area < args.min_area or near_any(poly) > args.radius:
        continue
    c = poly.centroid
    gaps = [(poly.distance(rb), r) for r, rb in roads]
    gap, road = min(gaps, key=lambda t: t[0], default=(None, None))
    lane = min(((poly.distance(rb), r.get("name")) for r, rb in roads if r.get("name") in LANES), default=(None, None))
    rows.append((math.hypot(c.x - mx, c.y - mz), b, poly.area, c.x - mx, c.y - mz, gap, road, lane))
for dist, b, area, dx, dz, gap, road, lane in sorted(rows, key=lambda t: t[0]):
    rd = f"{road['kind']}:{road.get('name', '-')} {gap:.1f}" if road else "-"
    ln = f"{lane[1]} {lane[0]:.1f}" if lane[1] and lane[0] < 15 else "-"
    print(
        f"{b['id']:<14} h={b['height']:<5} a={area:5.0f} d=({dx:+6.1f},{dz:+6.1f}) r={dist:5.1f} brg={bearing(b):3.0f} | {rd} | lane {ln}"
        f"{'  ' + b['name'] if b.get('name') else ''}"
    )
print(f"{len(rows)} buildings listed")

if args.check:
    sea = [Polygon(w["rings"][0], w["rings"][1:]).buffer(0) for w in vec["water"]]
    allb = [(b["id"], poly_of(b)) for b in vec["buildings"]]
    allr = [(r["id"], r["kind"], LineString(r["path"]).buffer(r["width"] / 2, cap_style="flat")) for r in vec["roads"]]
    alla = [(a["id"], a.get("kind"), Polygon(a["rings"][0]).buffer(0)) for a in vec["areas"]]
    for x, z in zip(args.check[0::2], args.check[1::2]):
        p = Point(x, z)
        bd, bid = min(((poly.distance(p), i) for i, poly in allb), key=lambda t: t[0])
        rd, rid, rk = min(((poly.distance(p), i, k) for i, k, poly in allr), key=lambda t: t[0])
        inn = [f"{k}:{i}" for i, k, poly in alla if poly.contains(p)]
        print(f"({x:7.1f},{z:7.1f}) bld {bd:5.1f} {bid:<14} road {rd:5.1f} {rk}:{rid:<14} sea {min(s.distance(p) for s in sea):5.1f} in={inn}")

if args.map:
    # B building, M mosque, C covered market, R carriageway, P path/footway, G park/grass, ~ sea. Planning aid only.
    from shapely.geometry import box
    from shapely.prepared import prep

    x0, x1, z0, z1 = args.map
    win = box(x0, z0, x1, z1)
    layers = []
    for a in vec["areas"]:
        k = {"park": "G", "grass": "G", "wood": "G", "pedestrian": "P"}.get(a.get("kind"))
        poly = Polygon(a["rings"][0]).buffer(0)
        if k and poly.intersects(win):
            layers.append((k, prep(poly)))
    for r in vec["roads"]:
        rb = LineString(r["path"]).buffer(r["width"] / 2, cap_style="flat")
        if rb.intersects(win):
            layers.append(("P" if r["kind"] in ("footway", "path", "steps", "cycleway", "pedestrian") else "R", prep(rb)))
    for b in vec["buildings"]:
        poly = poly_of(b)
        if poly.intersects(win):
            bid = b["id"].split("/")[0]
            layers.append(("M" if bid == MOSQUE else "C" if bid == MARKET else "B", prep(poly)))
    seas = [prep(Polygon(w["rings"][0], w["rings"][1:]).buffer(0)) for w in vec["water"]]
    print(f"-- map x {x0}..{x1}, z {z0}..{z1}, cell {args.cell} m --")
    z = z0
    while z < z1:
        line, x = "", x0
        while x < x1:
            p = Point(x + args.cell / 2, z + args.cell / 2)
            ch = "~" if any(s.contains(p) for s in seas) else "."
            for k, pp in layers:
                if pp.contains(p) and (k in "BMC" or ch in ".~" or (k == "R" and ch in "GP")):
                    ch = k
            line += ch
            x += args.cell
        print(f"{z:7.0f} {line}")
        z += args.cell
