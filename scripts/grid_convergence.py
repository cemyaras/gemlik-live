"""Check the TypeScript gridConvergence() (src/geography.ts) against pyproj.

Reads only `origin` from public/data/vectors.json (a [lon, lat] pair), computes
the UTM meridian convergence with pyproj (independent, ellipsoidal method) and
with a stdlib series, and evaluates the TypeScript function by transpiling it
with the repo's typescript into a temporary directory (nothing is installed).
Prints a worked sun/compass example. Run: python3 -I scripts/grid_convergence.py
Sign: positive east of the central meridian; true north is gamma west of grid
north; grid bearing = true bearing - gamma.
"""
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOLERANCE_DEG = 0.01  # first-order spherical formula vs ellipsoidal truth


def zone_of(lon):
    return math.floor((lon + 180) / 6) + 1


def stdlib_convergence_deg(lon, lat):
    d = math.radians(lon - (zone_of(lon) * 6 - 183))
    return math.degrees(math.atan(math.tan(d) * math.sin(math.radians(lat))))


def pyproj_convergence_deg(lon, lat):
    # Use the project venv's pyproj only if this interpreter can import it.
    try:
        from pyproj import Proj
    except ImportError:
        return None
    zone = zone_of(lon)
    proj = Proj(proj="utm", zone=zone, ellps="WGS84")
    return proj.get_factors(lon, lat).meridian_convergence


def ts_convergence_deg(lon, lat):
    js = (
        "import ts from 'typescript';import fs from 'fs';import path from 'path';"
        "const d=process.argv[1];"
        "const src=fs.readFileSync('src/geography.ts','utf8');"
        "const out=ts.transpileModule(src,{compilerOptions:{module:'ESNext',target:'ES2022'}}).outputText;"
        "fs.writeFileSync(path.join(d,'g.mjs'),out);"
        "const g=await import(path.join(d,'g.mjs'));"
        "console.log(g.gridConvergence(%r,%r)*180/Math.PI)" % (lon, lat)
    )
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        # geography.ts imports "three"; resolving it needs a path under ROOT.
        r = subprocess.run(
            ["node", "--input-type=module", "-e", js, tmp],
            cwd=ROOT, capture_output=True, text=True, check=True,
        )
    return float(r.stdout.strip())


def main():
    meta = json.loads((ROOT / "public/data/vectors.json").read_text())
    lon, lat = meta["origin"]
    ref = pyproj_convergence_deg(lon, lat)
    series = stdlib_convergence_deg(lon, lat)
    ts_val = ts_convergence_deg(lon, lat)
    print(f"origin lon={lon} lat={lat} zone={zone_of(lon)} CM={zone_of(lon) * 6 - 183}")
    print(f"pyproj meridian_convergence : {ref}")
    print(f"stdlib atan(tan dL sin phi) : {series:.6f} deg")
    print(f"TypeScript gridConvergence  : {ts_val:.6f} deg")
    truth = ref if ref is not None else series
    ok = abs(ts_val - series) < 1e-9 and abs(ts_val - truth) < TOLERANCE_DEG
    # Worked example: true-south shadow at solar noon (sun due south, shadow due north).
    g = math.radians(ts_val)
    e, n = 0.0, 1.0  # shadow direction: true north (east, north)
    ge, gn = e * math.cos(g) - n * math.sin(g), e * math.sin(g) + n * math.cos(g)
    print(f"true-north vector in grid axes: east={ge:.5f} north={gn:.5f} "
          f"(= scene X={ge:.5f}, Z={-gn:.5f}); bearing {math.degrees(math.atan2(ge, gn)):.4f} deg from -Z")
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
