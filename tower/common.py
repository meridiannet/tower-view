"""Shared settings and the one coordinate system all steps use.

Local frame: origin at the eye, x = true east, y = true north, z = up, metres.
Earth curvature and refraction are already subtracted from z.
"""
import math
import tomllib
from pathlib import Path

HERE = Path(__file__).parent
CACHE = Path.home() / "tower-cache"
RAW, WORK, OUT = CACHE / "raw", CACHE / "work", CACHE / "out"
CFG = tomllib.loads((HERE / "scene.toml").read_text())
EYE = CFG["viewpoint"]["eye_m"]
EARTH_R = 6_371_000.0


def _tower():
    from pyproj import Transformer
    t = Transformer.from_crs(4326, 2056, always_xy=True)
    lon, lat = CFG["viewpoint"]["lon"], CFG["viewpoint"]["lat"]
    e, n = t.transform(lon, lat)
    e2, n2 = t.transform(lon, lat + 0.01)
    # Angle of true north in the Swiss grid. About 0.85 deg here, so it matters.
    return t, e, n, math.atan2(e2 - e, n2 - n)


TO_LV95, E0, N0, NORTH = _tower()
_c, _s = math.cos(NORTH), math.sin(NORTH)


def drop(d2):
    """Apparent drop in metres for a squared distance."""
    return CFG["terrain"]["refraction"] * d2 / (2 * EARTH_R)


def grid_to_local(e, n):
    de, dn = e - E0, n - N0
    return de * _c - dn * _s, de * _s + dn * _c


def local_to_grid(x, y):
    return E0 + x * _c + y * _s, N0 - x * _s + y * _c


def lonlat_to_local(lon, lat):
    return grid_to_local(*TO_LV95.transform(lon, lat))
