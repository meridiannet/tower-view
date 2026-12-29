"""Terrain: one height/colour/mask lookup and the round mesh centred on the tower."""
import json
import math
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from common import CFG, E0, EYE, N0, RAW, WORK, drop, local_to_grid

T = CFG["terrain"]
R = T["near_km"] * 1000 + 1000
STEP = 2
SIZE = 2 * R // STEP
WEST, NORTH_EDGE = round((E0 - R) / STEP) * STEP, round((N0 + R) / STEP) * STEP


def _mosaic(name, folder, bands, dtype, fill):
    path = WORK / f"{name}.npy"
    if path.exists():
        return
    import rasterio
    shape = (SIZE, SIZE, bands) if bands > 1 else (SIZE, SIZE)
    out = np.full(shape, fill, dtype)

    def one(f):
        e, n = (int(v) * 1000 for v in f.stem.split("-"))
        with rasterio.open(f) as d:
            a = d.read(list(range(1, bands + 1))) if bands > 1 else d.read(1)
        a = np.moveaxis(a, 0, -1) if bands > 1 else np.where(a < -100, np.nan, a)
        c, r = int(e - WEST) // STEP, int(NORTH_EDGE - n - 1000) // STEP
        r0, r1, c0, c1 = max(r, 0), min(r + 500, SIZE), max(c, 0), min(c + 500, SIZE)
        if r1 > r0 and c1 > c0:
            out[r0:r1, c0:c1] = a[r0 - r:r1 - r, c0 - c:c1 - c]
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(one, sorted((RAW / folder).glob("*.tif"))))
    np.save(path, out)


def polygons(name):
    """OpenStreetMap areas as shapely polygons in the Swiss grid, with their tags."""
    from shapely import Polygon, make_valid
    from shapely.ops import polygonize, unary_union
    from common import TO_LV95

    def line(geom):
        a = np.array([(p["lon"], p["lat"]) for p in geom])
        return np.column_stack(TO_LV95.transform(a[:, 0], a[:, 1]))
    out = []
    for el in json.loads((RAW / f"osm_{name}.json").read_text())["elements"]:
        if el["type"] == "way" and len(el.get("geometry", [])) > 3:
            g = make_valid(Polygon(line(el["geometry"])))
        elif el["type"] == "relation":
            rings = {"outer": [], "inner": []}
            for m in el.get("members", []):
                if len(m.get("geometry") or []) > 1:
                    rings["inner" if m.get("role") == "inner" else "outer"].append(line(m["geometry"]))
            from shapely import LineString
            area = {k: unary_union(list(polygonize(unary_union([LineString(l) for l in v])))) if v else Polygon()
                    for k, v in rings.items()}
            g = area["outer"].difference(area["inner"])
        else:
            continue
        if not g.is_empty:
            out.append((g, el.get("tags", {})))
    return out


def ways(name, step=2.0):
    """Points every few metres along roads or tracks, in the local frame."""
    from common import TO_LV95, grid_to_local
    out = []
    for w in json.loads((RAW / f"osm_{name}.json").read_text())["elements"]:
        if w.get("tags", {}).get("tunnel") == "yes":
            continue
        g = np.array([(q["lon"], q["lat"]) for q in w["geometry"]])
        a = np.column_stack(grid_to_local(*TO_LV95.transform(g[:, 0], g[:, 1])))
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]
        s = np.arange(0, cum[-1], step)
        out.append(np.column_stack([np.interp(s, cum, a[:, 0]), np.interp(s, cum, a[:, 1])]))
    return np.concatenate(out)


def summer(x, y, rgb, mask):
    """The aerial images show early spring: bare trees and ploughed fields. Make them summer."""
    from affine import Affine
    from rasterio.features import rasterize
    from scipy.spatial import cKDTree
    path = WORK / "fields.npy"
    if not path.exists():
        shapes = [(g, 1) for g, _ in polygons("fields")]
        np.save(path, rasterize(shapes, (SIZE, SIZE), transform=Affine(STEP, 0, WEST, 0, -STEP, NORTH_EDGE), dtype=np.uint8))
    e, n = local_to_grid(x, y)
    c, r = ((e - WEST) / STEP).astype(np.int32), ((NORTH_EDGE - n) / STEP).astype(np.int32)
    ok = (c >= 0) & (r >= 0) & (c < SIZE) & (r < SIZE)
    field = np.zeros(x.shape, bool)
    field[ok] = np.load(path, mmap_mode="r")[r[ok], c[ok]] == 1
    lum = rgb.mean(-1)
    # Bare soil has more red than green. Paved ground and roofs inside a field are greyer or rarer.
    soil = field & (mask == 0) & (rgb[..., 0] > rgb[..., 1] * 1.02)
    rgb[soil] = np.array([.085, .125, .035]) * np.clip(lum[soil] / .16, .7, 1.4)[:, None]
    d = np.hypot(x, y)
    far = (mask >= 2) & (d > CFG["forest"]["instanced_km"] * 1000)
    rgb[far] = np.array([.045, .068, .024]) * np.clip(lum[far] / .05, .6, 1.5)[:, None]
    # Where the raised canopy ends, the mesh drops to the ground like a wall. Real edges shade themselves,
    # so both ends of that wall are dark, uneven like single crowns, and not the pale colour of the field.
    def beside(m):
        b = np.roll(m, 1, 1) | np.roll(m, -1, 1)
        b[1:] |= m[:-1]
        b[:-1] |= m[1:]
        return b
    edge = (beside(far) & (mask == 0)) | (far & beside(~far))
    shade = np.random.default_rng(5).uniform(.2, .75, (int(edge.sum()), 1))
    rgb[edge] = np.array([.045, .068, .024]) * shade
    # Forest tracks: pale gravel between the trees.
    near = np.nonzero((d < CFG["forest"]["instanced_km"] * 1000).any(1))[0].max() + 1
    p = np.column_stack([x[:near].ravel(), y[:near].ravel()])
    gravel = np.zeros(x.shape, bool)
    gravel[:near] = (cKDTree(ways("tracks")).query(p, distance_upper_bound=2.2, workers=-1)[0] < 2.2).reshape(near, -1)
    gravel &= mask >= 2
    rgb[gravel] = (.20, .18, .14)
    print(f"  summer: {soil.sum()} points of bare soil, {far.sum()} of bare forest, {gravel.sum()} on forest tracks")
    return gravel


def _masks():
    if (WORK / "masks.npy").exists():
        return
    from affine import Affine
    from rasterio.features import rasterize
    tr = Affine(STEP, 0, WEST, 0, -STEP, NORTH_EDGE)
    draw = lambda shapes: rasterize(shapes, (SIZE, SIZE), transform=tr, dtype=np.uint8)
    alti = np.load(WORK / "alti.npy", mmap_mode="r+")
    water = polygons("water")
    mask = draw([(g, 1) for g, _ in water]) if water else np.zeros((SIZE, SIZE), np.uint8)
    # Lakes are made perfectly flat; rivers keep their slope.
    lakes = [g for g, _ in water if g.area > 20_000]
    ids = np.zeros((SIZE, SIZE), np.uint16)
    rasterize([(g, i + 1) for i, g in enumerate(lakes)], out=ids, transform=tr)
    from scipy.ndimage import find_objects
    for i, box in enumerate(find_objects(ids)):
        if box is None:
            continue
        inside = ids[box] == i + 1
        h = alti[box][inside]
        h = h[np.isfinite(h)]
        if len(h) and np.percentile(h, 95) - np.percentile(h, 5) < 1.0:
            part = alti[box]
            part[inside] = np.median(h)
            if lakes[i].area > 1e6:
                print(f"  lake {lakes[i].area / 1e6:.1f} km2 at {np.median(h):.1f} m")
    alti.flush()
    mask += 2 * draw([(g, 1) for g, _ in polygons("forest")])
    np.save(WORK / "masks.npy", mask)      # bit 1 = water, bit 2 = forest


def prepare():
    WORK.mkdir(parents=True, exist_ok=True)
    _mosaic("alti", "alti", 1, np.float32, np.nan)
    _mosaic("image", "image", 3, np.uint8, 0)
    _masks()


class Ground:
    """Heights, colours and masks at any position in the Swiss grid."""

    def __init__(self):
        self.alti = np.load(WORK / "alti.npy", mmap_mode="r")
        self.image = np.load(WORK / "image.npy", mmap_mode="r")
        self.masks = np.load(WORK / "masks.npy", mmap_mode="r")
        self.regio = [np.load(RAW / f"regio_{n}.npz") for n in ("mid", "far")]
        self.regio = [(z["h"], float(z["west"]), float(z["north"]), float(z["step"])) for z in self.regio]
        z = np.load(RAW / "far_colour.npz")
        self.far, self.fx, self.fy, self.fz = z["img"], int(z["x0"]), int(z["y0"]), int(z["z"])

    @staticmethod
    def _bilinear(a, west, north, step, e, n):
        c, r = (e - west) / step - 0.5, (north - n) / step - 0.5
        ok = (c >= 0) & (r >= 0) & (c < a.shape[1] - 1) & (r < a.shape[0] - 1)
        c, r = np.where(ok, c, 0), np.where(ok, r, 0)
        c0, r0 = c.astype(np.int32), r.astype(np.int32)
        fc, fr = (c - c0).astype(np.float32), (r - r0).astype(np.float32)
        h = ((a[r0, c0] * (1 - fc) + a[r0, c0 + 1] * fc) * (1 - fr)
             + (a[r0 + 1, c0] * (1 - fc) + a[r0 + 1, c0 + 1] * fc) * fr)
        return np.where(ok, h, np.nan)

    def height(self, e, n):
        h = self._bilinear(self.alti, WEST, NORTH_EDGE, STEP, e, n)
        for layer in self.regio:
            miss = np.isnan(h)
            if miss.any():
                h[miss] = self._bilinear(*layer, e[miss], n[miss])
        return h

    def _near(self, e, n):
        c, r = ((e - WEST) / STEP).astype(np.int32), ((NORTH_EDGE - n) / STEP).astype(np.int32)
        ok = (c >= 0) & (r >= 0) & (c < SIZE) & (r < SIZE)
        return np.where(ok, r, 0), np.where(ok, c, 0), ok

    def mask(self, e, n):
        r, c, ok = self._near(e, n)
        return np.where(ok, self.masks[r, c], 0).astype(np.uint8)

    def colour(self, e, n):
        """Aerial image as linear light, 0..1. Far tiles where the 2 m image ends."""
        r, c, ok = self._near(e, n)
        rgb = self.image[r, c] * ok[..., None]
        miss = rgb.sum(-1) == 0
        if miss.any():
            from pyproj import Transformer
            x, y = Transformer.from_crs(2056, 3857, always_xy=True).transform(e[miss], n[miss])
            k = 2 ** self.fz * 256 / (2 * math.pi * 6378137)
            half = math.pi * 6378137
            px = ((x + half) * k).astype(np.int64) - self.fx * 256
            py = ((half - y) * k).astype(np.int64) - self.fy * 256
            good = (px >= 0) & (py >= 0) & (px < self.far.shape[1]) & (py < self.far.shape[0])
            v = self.far[np.where(good, py, 0), np.where(good, px, 0)] * good[:, None]
            bad = (v.sum(1) == 0) | (v.min(1) > 250)     # no picture outside Switzerland
            v[bad] = (74, 88, 62)
            rgb[miss] = v
        return (rgb / 255.0).astype(np.float32) ** 2.2


def rings(count):
    """Ring distances: fine near the tower, 110 km at the edge."""
    return np.geomspace(4.0, T["far_km"] * 1000, count)


def polar_mesh(quality, ground):
    """Vertices on rays from the tower. Each one sits on the highest point of its stretch of
    the ray, so ridge lines are not cut off between two rings."""
    q = CFG["quality"][quality]
    F = CFG["forest"]
    n_az, n_r = q["mesh_az"], q["mesh_rings"]
    r = rings(n_r)
    ratio = r[1] / r[0]
    out = {"x": np.empty((n_r, n_az), np.float32), "y": None, "z": None}
    out["y"], out["z"] = np.empty_like(out["x"]), np.empty_like(out["x"])
    rgb, mask = np.empty((n_r, n_az, 3), np.float32), np.empty((n_r, n_az), np.uint8)
    az = np.arange(n_az) / n_az * 2 * math.pi
    sin, cos = np.sin(az), np.cos(az)
    subs = ratio ** np.linspace(-0.4, 0.4, 5)

    def block(rows):
        rr = r[rows][:, None]
        far = rr[:, 0] > 1500
        best_h = best_d = None
        for s in subs:
            d = rr * np.where(far[:, None], s, 1.0)
            e, n = local_to_grid(d * sin, d * cos)
            h = ground.height(e, n)
            if best_h is None:
                best_h, best_d = h, np.broadcast_to(d, h.shape).copy()
            else:
                up = h > best_h
                best_h, best_d = np.where(up, h, best_h), np.where(up, d, best_d)
        x, y = best_d * sin, best_d * cos
        e, n = local_to_grid(x, y)
        m = ground.mask(e, n)
        # Raised canopy beyond the single trees, uneven so that it does not look like a lid.
        noise = np.random.default_rng(int(rows[0])).normal(0, 1.2, x.shape)
        canopy = (m >= 2) & (best_d > F["instanced_km"] * 1000)
        best_h = best_h + np.where(canopy, F["canopy_height_m"] + noise, 0)
        out["x"][rows], out["y"][rows] = x, y
        out["z"][rows] = best_h - EYE - drop(best_d ** 2)
        rgb[rows], mask[rows] = ground.colour(e, n), m
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(block, np.array_split(np.arange(n_r), 64)))
    return out["x"], out["y"], out["z"], rgb, mask


def horizon(x, y, z):
    """Highest angle seen along each ray, and the distance where it occurs."""
    d = np.hypot(x, y)
    el = np.where(np.isnan(z), -90, np.degrees(np.arctan2(z, d)))
    i = el.argmax(0)
    k = np.arange(x.shape[1])
    return el[i, k], d[i, k], el
