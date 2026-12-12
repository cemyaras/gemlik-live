"""Measure footprint cleanup candidates without modifying the vector dataset."""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path

from shapely.geometry import Polygon


def report(vectors, boundary_tolerance, small_area, narrow_width, sample_size):
    boundary = Polygon(vectors["outline"]).boundary
    counts = defaultdict(Counter)
    candidates = []
    for building in vectors["buildings"]:
        exterior, *holes = building["rings"]
        footprint = Polygon(exterior, holes)
        distance = footprint.distance(boundary)
        rectangle = footprint.minimum_rotated_rectangle.exterior
        corners = list(rectangle.coords)
        width = min(
            ((ax - bx) ** 2 + (az - bz) ** 2) ** 0.5
            for (ax, az), (bx, bz) in zip(corners, corners[1:])
        )
        near_boundary = distance <= boundary_tolerance
        small = footprint.area < small_area
        narrow = width < narrow_width
        no_interior = footprint.buffer(-narrow_width / 2).is_empty
        flags = {
            "boundaryContact": near_boundary,
            "small": small,
            "narrowRectangle": narrow,
            "noInwardBuffer": no_interior,
            "boundaryAndSmall": near_boundary and small,
            "boundaryAndThin": near_boundary and (narrow or no_interior),
            "interiorAndSmall": not near_boundary and small,
        }
        source = building["source"]
        counts[source]["buildings"] += 1
        for label, flagged in flags.items():
            counts[source][label] += int(flagged)
        if near_boundary or small or narrow or no_interior:
            candidates.append({
                "id": building["id"],
                "source": source,
                "areaM2": round(footprint.area, 4),
                "boundaryDistanceM": round(distance, 4),
                "rectangleWidthM": round(width, 4),
                **flags,
            })
    # Keep separate examples so small interior features cannot hide boundary cases.
    samples = {}
    for label in ("boundaryAndThin", "boundaryAndSmall", "boundaryContact", "interiorAndSmall"):
        matching = (candidate for candidate in candidates if candidate[label])
        samples[label] = sorted(matching, key=lambda item: (item["areaM2"], item["id"]))[:sample_size]
    return {"countsBySource": dict(counts), "samples": samples}


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vectors", type=Path, default=root / "public/data/vectors.json")
    parser.add_argument("--boundary-tolerance", type=float, default=0.02, help="metres")
    parser.add_argument("--small-area", type=float, default=4, help="square metres")
    parser.add_argument("--narrow-width", type=float, default=1, help="metres")
    parser.add_argument("--sample-size", type=int, default=5)
    args = parser.parse_args()
    if min(args.boundary_tolerance, args.small_area, args.narrow_width, args.sample_size) < 0:
        parser.error("thresholds and sample size must be nonnegative")
    vectors = json.loads(args.vectors.read_text(encoding="utf-8"))
    result = report(vectors, args.boundary_tolerance, args.small_area, args.narrow_width,
                    args.sample_size)
    print(json.dumps(result, indent=2, sort_keys=True))
