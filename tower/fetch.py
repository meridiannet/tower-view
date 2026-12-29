"""Step 1: download the map data into ~/tower-cache/raw. Existing files are kept."""
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
from pyproj import Transformer

from common import CFG, E0, N0, RAW

STAC = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo."
REGIO = ("/vsicurl/https://data.geo.admin.ch/ch.swisstopo.swissaltiregio/"
         "swissaltiregio/swissaltiregio_2056_5728.tif")
WMTS = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg"
LAMPS = ("https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentliche_Beleuchtung_der_Stadt_Zuerich"
         "?SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=ewz_brennstelle_p&outputFormat=GeoJSON")
OVERPASS = "https://overpass-api.de/api/interpreter"
S = requests.Session()
S.headers["User-Agent"] = "tower-panorama/0.1"
S.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=16, max_retries=3))


def save(url, path, **kw):
    if path.exists():
        return
    r = S.get(url, timeout=180, **kw)
    r.raise_for_status()
    tmp = path.with_name(path.name + ".part")
    tmp.write_bytes(r.content)
    tmp.rename(path)


def stac(collection, radius):
    t = Transformer.from_crs(2056, 4326, always_xy=True)
    a, b = t.transform(E0 - radius, N0 - radius), t.transform(E0 + radius, N0 + radius)
    url = f"{STAC}{collection}/items?bbox={a[0]:.4f},{a[1]:.4f},{b[0]:.4f},{b[1]:.4f}&limit=100"
    while url:
        d = S.get(url, timeout=60).json()
        yield from d["features"]
        url = next((l["href"] for l in d["links"] if l["rel"] == "next"), None)


def newest(collection, suffix, radius):
    """Newest file per map tile. The list is kept, delete raw/list_*.json to look for updates."""
    known = RAW / f"list_{collection}_{radius}.json"
    if known.exists():
        return json.loads(known.read_text())
    best = {}
    for f in stac(collection, radius):
        head, tile = f["id"].rsplit("_", 1)
        for a in f["assets"].values():
            if a["href"].endswith(suffix) and head > best.get(tile, ("",))[0]:
                best[tile] = (head, a["href"])
    found = {k: v[1] for k, v in best.items()}
    known.write_text(json.dumps(found))
    return found


def tiles(collection, suffix, folder):
    r = CFG["terrain"]["near_km"] * 1000
    out = RAW / folder
    out.mkdir(parents=True, exist_ok=True)
    jobs = []
    for tile, url in newest(collection, suffix, r).items():
        e, n = (int(v) * 1000 + 500 for v in tile.split("-"))
        if math.hypot(e - E0, n - N0) < r + 750:
            jobs.append((url, out / f"{tile}.tif"))
    with ThreadPoolExecutor(12) as ex:
        list(ex.map(lambda j: save(*j), jobs))
    print(f"{folder}: {len(jobs)} tiles", flush=True)


def buildings():
    out = RAW / "buildings"
    out.mkdir(parents=True, exist_ok=True)
    got = newest("swissbuildings3d_2", ".dxf.zip", CFG["terrain"]["buildings_km"] * 1000)
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda kv: save(kv[1], out / f"{kv[0]}.dxf.zip"), got.items()))
    print(f"buildings: {len(got)} sheets", flush=True)


def regio():
    """Read only the needed windows of the 10 GB file, never the whole file."""
    import rasterio
    from rasterio.windows import from_bounds
    for name, km, step in (("mid", CFG["terrain"]["mid_km"], 10), ("far", CFG["terrain"]["far_km"], 40)):
        path = RAW / f"regio_{name}.npz"
        if path.exists():
            continue
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_NUM_THREADS="ALL_CPUS",
                          GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES"):
            kw = {} if step == 10 else {"overview_level": 0}
            with rasterio.open(REGIO, **kw) as d:
                r = km * 1000
                e, n = round((E0 - r) / step) * step, round((N0 + r) / step) * step
                size = 2 * r // step
                w = from_bounds(e, n - size * step, e + size * step, n, d.transform)
                a = d.read(1, window=w, boundless=True, fill_value=d.nodata, out_shape=(size, size))
                a[a > 9000] = np.nan
                np.savez(path, h=a, west=e, north=n, step=step)
        print(f"regio {name}: {a.shape}, {np.isnan(a).mean():.0%} without data", flush=True)


def far_colour():
    """Small aerial-image tiles (about 26 m per pixel) for the hills beyond the 2 m images."""
    import io
    from PIL import Image
    path = RAW / "far_colour.npz"
    if path.exists():
        return
    z, r = 12, CFG["terrain"]["far_km"] * 1000
    lat, lon = CFG["viewpoint"]["lat"], CFG["viewpoint"]["lon"]
    dlat, dlon = r / 111200, r / (111200 * math.cos(math.radians(lat)))
    tx = lambda lo: int((lo + 180) / 360 * 2**z)
    ty = lambda la: int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * 2**z)
    x0, x1, y0, y1 = tx(lon - dlon), tx(lon + dlon), ty(lat + dlat), ty(lat - dlat)
    img = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256, 3), np.uint8)

    def one(xy):
        x, y = xy
        q = S.get(WMTS.format(z=z, x=x, y=y), timeout=60)
        if q.ok:
            a = np.asarray(Image.open(io.BytesIO(q.content)).convert("RGB"))
            img[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a
    with ThreadPoolExecutor(12) as ex:
        list(ex.map(one, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]))
    np.savez_compressed(path, img=img, x0=x0, y0=y0, z=z)
    print(f"far colour: {img.shape}, {(img.sum(2) == 0).mean():.0%} empty", flush=True)


def osm():
    v = CFG["viewpoint"]
    near = f"(around:{CFG['terrain']['near_km'] * 1000 + 1000},{v['lat']},{v['lon']})"
    roads = "motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street"
    queries = {
        "water": f'(way["natural"="water"]{near};relation["natural"="water"]{near};);out geom;',
        "forest": f'(way["landuse"="forest"]{near};way["natural"="wood"]{near};'
                  f'relation["landuse"="forest"]{near};relation["natural"="wood"]{near};);out geom;',
        "roads": f'way["highway"~"^({roads})$"]{near};out geom;',
        "tracks": f'way["highway"~"^(track|service)$"](around:{CFG["forest"]["instanced_km"] * 1000 + 500},{v["lat"]},{v["lon"]});out geom;',
        "fields": f'(way["landuse"~"^(farmland|meadow|orchard)$"]{near};'
                  f'relation["landuse"~"^(farmland|meadow|orchard)$"]{near};);out geom;',
    }
    for name, q in queries.items():
        path = RAW / f"osm_{name}.json"
        for attempt in range(3):
            if path.exists():
                break
            r = S.post(OVERPASS, data={"data": f"[out:json][timeout:170];{q}"}, timeout=200)
            if r.ok and not r.json().get("remark"):
                path.write_bytes(r.content)
            else:
                time.sleep(20)
        print(f"osm {name}: {len(json.loads(path.read_text())['elements'])} objects", flush=True)


def lamps():
    save(LAMPS, RAW / "lamps_zurich.json")
    print("lamps:", len(json.loads((RAW / "lamps_zurich.json").read_text())["features"]), flush=True)


def run():
    RAW.mkdir(parents=True, exist_ok=True)
    parts = [lambda: tiles("swissalti3d", "_2_2056_5728.tif", "alti"),
             lambda: tiles("swissimage-dop10", "_2_2056.tif", "image"),
             buildings, regio, far_colour, osm, lamps]
    with ThreadPoolExecutor(len(parts)) as ex:
        for f in [ex.submit(p) for p in parts]:
            f.result()
    total = sum(p.stat().st_size for p in RAW.rglob("*") if p.is_file())
    print(f"fetch done, {total / 1e9:.2f} GB in {RAW}", flush=True)
