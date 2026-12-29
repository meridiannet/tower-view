# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pyproj", "rasterio", "requests", "shapely", "pillow", "OpenEXR"]
# ///
"""Builds the tower panorama: uv run tower/build.py all --quality draft"""
import argparse
import importlib
import time

STEPS = ["fetch", "scene", "render", "pack"]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["all", *STEPS])
    p.add_argument("--quality", choices=["draft", "final"], default="draft")
    p.add_argument("--only", nargs="+", help="render: just these, e.g. day")
    a = p.parse_args()
    for step in STEPS if a.step == "all" else [a.step]:
        t = time.time()
        mod = importlib.import_module(step)
        if step == "fetch":
            mod.run()
        elif step == "render":
            mod.run(a.quality, a.only)
        else:
            mod.run(a.quality)
        print(f"== {step}: {time.time() - t:.0f} s", flush=True)


if __name__ == "__main__":
    main()
