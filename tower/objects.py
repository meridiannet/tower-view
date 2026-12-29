"""Houses, single trees and street lamps as plain arrays in the local frame."""
import io
import json
import math
import zipfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from common import CFG, EYE, RAW, TO_LV95, WORK, drop, grid_to_local, local_to_grid
from terrain import ways


# ---------- Houses ----------

def _sheet(path):
    """Triangles (n, 3, 3) and house number per triangle from one DXF sheet of face meshes."""
    tris, ids = [], []
    verts, faces, house = [], [], 0
    rec, kind = {}, None

    def close():
        if kind == "VERTEX":
            if int(rec.get("70", 0)) & 64:
                verts.append((float(rec["10"]), float(rec["20"]), float(rec["30"])))
            else:
                faces.append([abs(int(rec.get(k, 0))) for k in ("71", "72", "73", "74")])
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".dxf"))
        with z.open(name) as raw:
            f = io.TextIOWrapper(raw, "latin-1")
            for line in f:                      # skip to the entities
                if line.strip() == "ENTITIES":
                    break
            for code in f:
                code, value = code.strip(), next(f, "").strip()
                if code != "0":
                    rec[code] = value
                    continue
                close()
                if value == "SEQEND" and faces:
                    v = np.array(verts)
                    fc = np.array(faces) - 1
                    t = np.concatenate([fc[:, :3], fc[fc[:, 3] >= 0][:, [0, 2, 3]]])
                    tris.append(v[t])
                    ids.append(np.full(len(t), house))
                if value == "POLYLINE":
                    verts, faces, house = [], [], house + 1
                kind, rec = value, {}
                if value == "ENDSEC":
                    break
    if not tris:
        return None
    t, i = np.concatenate(tris), np.concatenate(ids)
    x, y = grid_to_local(t[..., 0], t[..., 1])
    z_ = t[..., 2] - EYE - drop(x * x + y * y)
    return np.stack([x, y, z_], -1).astype(np.float32), i.astype(np.int32)


def houses():
    path = WORK / "houses.npz"
    if path.exists():
        return
    with ProcessPoolExecutor(8) as ex:
        got = [g for g in ex.map(_sheet, sorted((RAW / "buildings").glob("*.zip"),
                                                key=lambda p: -p.stat().st_size)) if g]
    offs = np.cumsum([0] + [g[1].max() + 1 for g in got])
    tri = np.concatenate([g[0] for g in got])
    ids = np.concatenate([g[1] + o for g, o in zip(got, offs)])
    near = np.hypot(tri[:, 0, 0], tri[:, 0, 1]) < CFG["terrain"]["buildings_km"] * 1000
    # The map contains the lookout tower itself; the eye would be inside it.
    own = np.unique(ids[np.hypot(tri[..., 0], tri[..., 1]).min(1) < 12])
    near &= ~np.isin(ids, own)
    tri, ids = tri[near], ids[near]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    roof = abs(n[:, 2]) > 0.35 * np.linalg.norm(n, axis=1)
    rng = np.random.default_rng(1)
    walls = np.array([(.62, .58, .50), (.70, .68, .63), (.55, .47, .36), (.66, .60, .46), (.48, .46, .43)])
    roofs = np.array([(.20, .09, .055), (.24, .12, .08), (.13, .09, .07), (.17, .16, .15), (.27, .26, .25)])
    k = ids.max() + 1
    shade = rng.uniform(.75, 1.1, (k, 1))
    rgb = np.where(roof[:, None], (.7 * roofs[rng.integers(0, 5, k)] * shade)[ids], (.45 * walls[rng.integers(0, 5, k)] * shade)[ids])
    np.savez(path, tri=tri, rgb=rgb.astype(np.float32))
    print(f"  houses: {len(np.unique(ids))}, {len(tri)} triangles, {len(own)} removed at the tower")


# ---------- Trees ----------

def trees(ground):
    """x, y, z, height, kind (0 beech, 1 pine, 2 spruce), turn. Forest plus trees in gardens."""
    F = CFG["forest"]
    rng = np.random.default_rng(2)
    s, r = F["spacing_m"], F["instanced_km"] * 1000

    def grid(step, radius):
        a = np.arange(-radius, radius, step)
        x, y = (v.ravel() + rng.uniform(-.45, .45, v.size) * step for v in np.meshgrid(a, a))
        d = np.hypot(x, y)
        k = (d < radius) & (d > F["clear_m"])
        return x[k], y[k]
    x, y = grid(s, r)
    e, n = local_to_grid(x, y)
    # Thin spots here and there, as in a managed forest.
    from scipy.ndimage import gaussian_filter
    thin = gaussian_filter(rng.normal(0, 1, (2 * r // 10 + 1,) * 2), 2.5)
    thin = thin[((x + r) / 10).astype(int), ((y + r) / 10).astype(int)] / thin.std()
    k = (ground.mask(e, n) >= 2) & (rng.uniform(0, 1, len(x)) > np.clip((thin - .6) * .6, 0, .75))
    x, y, e, n = x[k], y[k], e[k], n[k]
    # Patches of conifers rather than an even mix.
    cell = lambda q: np.floor(q / 60).astype(int) + 100
    patch = rng.uniform(0, 1, (220, 220))[cell(x), cell(y)]
    u = rng.uniform(0, 1, len(x)) * .5 + patch * .5
    kind = np.where(u < .62, 0, np.where(u < .72, 1, 2))
    h = rng.triangular(F["min_height_m"], F["max_height_m"] - 1.5, F["max_height_m"], len(x))
    forest = [x, y, e, n, h, kind]
    # Gardens: dark green spots in the aerial image, away from forest and water.
    x, y = grid(9, F["garden_trees_km"] * 1000)
    e, n = local_to_grid(x, y)
    c = ground.colour(e, n) ** (1 / 2.2)
    k = ((ground.mask(e, n) == 0) & (c[:, 1] > c[:, 0] * 1.01) & (c[:, 1] > c[:, 2] * 1.01)
         & (c.sum(1) < 1.12) & (c.sum(1) > .3))
    x, y, e, n = x[k], y[k], e[k], n[k]
    garden = [x, y, e, n, rng.uniform(5, 13, len(x)), np.where(rng.uniform(0, 1, len(x)) < .85, 0, 2)]
    x, y, e, n, h, kind = (np.concatenate(p) for p in zip(forest, garden))
    # Nothing grows on roads, on forest tracks or inside houses.
    from scipy.spatial import cKDTree
    p = np.column_stack([x, y])
    tri = np.load(WORK / "houses.npz")["tri"][..., :2]
    tri = tri[np.hypot(tri[:, 0, 0], tri[:, 0, 1]) < F["garden_trees_km"] * 1000 + 100]
    house = np.concatenate([tri[:, 0], tri.mean(1)])
    clear = lambda pts, gap: cKDTree(pts).query(p, distance_upper_bound=gap, workers=-1)[0] >= gap
    k = clear(ways("roads"), 4.5) & clear(ways("tracks"), 3.5) & clear(house, 3.5)
    x, y, e, n, h, kind = (v[k] for v in (x, y, e, n, h, kind))
    print(f"  trees: {k[:len(forest[0])].sum()} in the forest, {k[len(forest[0]):].sum()} elsewhere, {(~k).sum()} removed from roads and houses")
    z = ground.height(e, n) - EYE - drop(x * x + y * y)
    return np.column_stack([x, y, z, h, kind, rng.uniform(0, 2 * math.pi, len(x))]).astype(np.float32)


# ---------- Lamps ----------

def lamps(ground):
    """x, y, z, candela, real (1) or invented (0). City: real positions. Elsewhere: along roads."""
    from shapely import contains_xy
    from shapely.geometry import MultiPoint
    fs = json.loads((RAW / "lamps_zurich.json").read_text())["features"]
    p = np.array([f["geometry"]["coordinates"][:2] for f in fs if f.get("geometry")])
    x, y = grid_to_local(*TO_LV95.transform(p[:, 0], p[:, 1]))
    real = np.column_stack([x, y])
    city = MultiPoint(real[::4]).buffer(120)
    gap = {"motorway": 0, "trunk": 60, "primary": 38, "secondary": 38, "tertiary": 42}
    pts = []
    for w in json.loads((RAW / "osm_roads.json").read_text())["elements"]:
        t = w.get("tags", {})
        step = gap.get(t.get("highway"), 45)
        if not step or t.get("tunnel") == "yes" or t.get("lit") == "no":
            continue
        g = np.array([(q["lon"], q["lat"]) for q in w["geometry"]])
        a = np.column_stack(grid_to_local(*TO_LV95.transform(g[:, 0], g[:, 1])))
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(a, axis=0).T))]
        s = np.arange(step / 2, cum[-1], step)
        pts.append(np.column_stack([np.interp(s, cum, a[:, 0]), np.interp(s, cum, a[:, 1])]))
    inv = np.concatenate(pts)
    e, n = local_to_grid(inv[:, 0], inv[:, 1])
    inv = inv[(ground.mask(e, n) == 0) & ~contains_xy(city, inv[:, 0], inv[:, 1])]
    # Outside towns most country roads have no lamps: keep those near houses.
    from scipy.spatial import cKDTree
    tri = np.load(WORK / "houses.npz")["tri"][::12, 0, :2]
    far = np.hypot(inv[:, 0], inv[:, 1]) > CFG["terrain"]["buildings_km"] * 1000 - 200
    img = ground.colour(*local_to_grid(inv[:, 0], inv[:, 1]))
    inv = inv[(cKDTree(tri).query(inv)[0] < 60) | (far & (img.max(1) - img.min(1) < .06))]
    xy = np.concatenate([real, inv])
    is_real = np.r_[np.ones(len(real)), np.zeros(len(inv))]
    e, n = local_to_grid(xy[:, 0], xy[:, 1])
    d2 = (xy ** 2).sum(1)
    z = ground.height(e, n) + 8 - EYE - drop(d2)
    cd = np.random.default_rng(3).lognormal(math.log(900), .4, len(xy))
    k = np.isfinite(z) & (d2 < (CFG["terrain"]["near_km"] * 1000) ** 2)
    print(f"  lamps: {int(is_real[k].sum())} real, {int((1 - is_real[k]).sum())} invented")
    return np.column_stack([xy, z, cd, is_real])[k].astype(np.float32)
