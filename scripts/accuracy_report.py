"""Print the extract's footprint area, height coverage and road length by provenance."""

import argparse
from collections import defaultdict
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def ring_area(ring):
    pairs = zip(ring, ring[1:] + ring[:1])
    return abs(math.fsum(x * next_z - next_x * z for (x, z), (next_x, next_z) in pairs)) / 2


def report(vectors):
    footprints = defaultdict(list)
    total = len(vectors["buildings"])
    for building in vectors["buildings"]:
        exterior, *holes = building["rings"]
        area = ring_area(exterior) - math.fsum(map(ring_area, holes))
        footprints[building["source"], building["heightSource"]].append(area)

    lengths = defaultdict(list)
    for road in vectors["roads"]:
        path = road["path"]
        lengths[road.get("widthSource", "unspecified")].extend(map(math.dist, path, path[1:]))

    rows = [
        "| Footprint source | Height provenance | Footprints | Share of footprints | Footprint area (m²) |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    for (source, height_source), areas in sorted(footprints.items()):
        count = len(areas)
        rows.append(f"| {source} | {height_source} | {count:,} | {count / total:.1%} | {math.fsum(areas):,.2f} |")

    rows += [
        "",
        "| Road source | Width provenance | Road length (m) |",
        "| --- | --- | ---: |",
    ]
    for width_source, segments in sorted(lengths.items()):
        rows.append(f"| OpenStreetMap | {width_source} | {math.fsum(segments):,.2f} |")
    return "\n".join(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vectors", type=Path, nargs="?", default=ROOT / "public/data/vectors.json")
    args = parser.parse_args()
    print(report(json.loads(args.vectors.read_text())))


if __name__ == "__main__":
    main()
