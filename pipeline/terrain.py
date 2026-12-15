"""Download Copernicus GLO-30 COGs and prepare a metric Gemlik elevation grid."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import tempfile
import subprocess

import numpy as np
from pyproj import Transformer
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject

PROJECT = Path(__file__).resolve().parents[1]
DEFAULT_BBOX = (29.1481, 40.4195, 29.1755, 40.4355)
# Match the fixed WGS84 origin in vectors.py to preserve the terrain sample lattice.
ORIGIN = (29.154, 40.431)
CRS = "EPSG:32635"
BASE_URL = "https://copernicus-dem-30m.s3.amazonaws.com"
CREDIT = ("produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 "
          "provided under COPERNICUS by the European Union and ESA; all rights reserved.")


def get_tile(lat, lon, cache, *, allow_download=True):
    key = f"{'N' if lat >= 0 else 'S'}{abs(lat):02d}{'E' if lon >= 0 else 'W'}{abs(lon):03d}"
    name = f"Copernicus_DSM_COG_10_{key[:3]}_00_{key[3:]}_00_DEM"
    url = f"{BASE_URL}/{name}/{name}.tif"
    path = cache / f"{key}.tif"
    if not path.exists():
        if not allow_download:
            raise FileNotFoundError(f"Missing cached DEM input: {path}")
        cache.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as handle:
            download = Path(handle.name)
        try:
            subprocess.run(["curl", "--fail", "--location", "--silent", "--show-error",
                            "--retry", "3", "--connect-timeout", "20", "--max-time", "600",
                            "--output", str(download), url], check=True)
            with rasterio.open(download) as src:
                if src.count != 1 or not src.crs:
                    raise ValueError(f"Missing elevation raster in {url}")
            download.replace(path)
        finally:
            download.unlink(missing_ok=True)
    with path.open("rb") as handle:
        digest = hashlib.file_digest(handle, "sha256").hexdigest()
    return path, {"url": url, "sha256": digest}


def generate(bounds, spacing, cache, *, allow_download=True, record=None):
    west, south, east, north = bounds
    if not (west < east and south < north and spacing > 0):
        raise ValueError("Expected west,south,east,north and positive spacing")
    project = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
    origin_e, origin_n = project.transform(*ORIGIN)
    left, bottom, right, top = project.transform_bounds(*bounds, densify_pts=21)
    x0 = math.floor((left - origin_e) / spacing) * spacing
    z0 = math.floor((origin_n - top) / spacing) * spacing
    width = math.ceil((right - origin_e - x0) / spacing) + 1
    height = math.ceil((origin_n - bottom - z0) / spacing) + 1
    transform = from_origin(origin_e + x0 - spacing / 2, origin_n - z0 + spacing / 2,
                            spacing, spacing)
    data = np.full((height, width), np.nan, dtype=np.float32)
    tiles = []
    # Include all tiles touched by the padded grid, also for cross-tile study areas.
    geographic = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)
    tile_bounds = geographic.transform_bounds(
        *rasterio.transform.array_bounds(height, width, transform), densify_pts=21)
    for lat in range(math.floor(tile_bounds[1]), math.ceil(tile_bounds[3])):
        for lon in range(math.floor(tile_bounds[0]), math.ceil(tile_bounds[2])):
            path, info = get_tile(lat, lon, cache, allow_download=allow_download)
            if record is not None:
                record(path, digest=info["sha256"])
            with rasterio.open(path) as source:
                reproject(rasterio.band(source, 1), data, dst_transform=transform, dst_crs=CRS,
                          src_nodata=source.nodata, dst_nodata=np.nan, init_dest_nodata=False,
                          resampling=Resampling.bilinear)
                info["sourceSize"] = [source.width, source.height]
            tiles.append(info)
    valid = int(np.isfinite(data).sum())
    if valid != width * height:
        raise ValueError(f"DEM covers {valid}/{width * height} grid samples")
    return {
        "width": width, "height": height, "x0": x0, "z0": z0, "dx": spacing, "dz": spacing,
        "elevations": np.round(data.astype(float).ravel(), 2).tolist(),
        "bbox": bounds, "crs": CRS, "originUTM": [origin_e, origin_n],
        "source": "Copernicus DEM GLO-30 Public (2021 AWS release)",
        "verticalDatum": "EGM2008 orthometric height (metres)", "credit": CREDIT,
        "processing": "Bilinear resampling of a digital surface model; includes canopy and structures.",
        "tiles": tiles, "validSamples": valid, "rangeMetres": [float(data.min()), float(data.max())],
        "processedUTC": datetime.now(timezone.utc).isoformat()
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bbox", default=",".join(map(str, DEFAULT_BBOX)),
                        help="west,south,east,north in WGS84")
    parser.add_argument("--spacing", type=float, default=25, help="Output grid interval in metres")
    parser.add_argument("--cache", type=Path, default=PROJECT / "data/raw/dem")
    parser.add_argument("--out", type=Path, default=PROJECT / "public/data/terrain.json")
    args = parser.parse_args()
    result = generate(tuple(map(float, args.bbox.split(","))), args.spacing, args.cache)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=args.out.parent, delete=False) as output:
        json.dump(result, output, separators=(",", ":"), allow_nan=False)
    Path(output.name).chmod(0o644)
    Path(output.name).replace(args.out)
    print(f"{result['validSamples']} valid samples, range {result['rangeMetres']} m -> {args.out}")


if __name__ == "__main__":
    main()
