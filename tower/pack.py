"""Step 4: haze and colour, picture tiles, distance image, lamp list and manifest.json."""
import json
import math
from datetime import datetime

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

from common import CFG, OUT, WORK

P = CFG["picture"]
NIGHT_BLUE = np.array([.80, .92, 1.15])


def exr(path):
    """Position (if stored) or colour channels of an EXR file."""
    import OpenEXR
    ch = {k: v for part in OpenEXR.File(str(path), separate_channels=True).parts for k, v in part.channels.items()}
    pos = [n for n in ch if "Position" in n]
    keys = sorted(pos, key=lambda n: n[-1]) if pos else list("RGBA")
    return np.stack([ch[n].pixels for n in keys], -1).astype(np.float32)


def tone(x):
    """Linear light to 8 bit: soft shoulder, then sRGB."""
    y = np.clip(1 - np.exp(-np.maximum(x, 0)), 0, 1)
    y = np.where(y < .0031308, 12.92 * y, 1.055 * y ** (1 / 2.4) - .055)
    return (np.clip(y, 0, 1) * 255 + .5).astype(np.uint8)


def sky_at(sky, h, w, top, bottom):
    """Rendered sky (0-90 deg up) for the rows of a picture; below the horizon the lowest row."""
    el = top - (np.arange(h) + .5) / h * (top - bottom)
    rows = np.clip(((90 - el) / 90 * sky.shape[0]).astype(int), 0, sky.shape[0] - 1)
    cols = ((np.arange(w) + .5) / w * sky.shape[1]).astype(int)
    return sky[rows][:, cols, :3]


def distances(folder):
    """Position of each pixel and how far away it is, 0 for the sky."""
    pos = exr(folder / "distance.exr")[..., :3]
    dist = np.linalg.norm(pos, axis=-1)
    dist[dist < 1] = 0
    return pos, dist


def compose(kind, folder, quality, dist):
    """Landscape with haze (premultiplied, linear), its alpha, and the matching sky."""
    L = CFG["light"][kind]
    a = exr(folder / f"{kind}.exr")
    sky = exr(WORK / quality / "render" / f"sky_{kind}.exr")
    h, w = a.shape[:2]
    # Haze takes the colour of the sky just above the horizon, smoothed around the circle.
    n = sky.shape[0]
    hor = sky[int(n * .955):int(n * .985), :, :3].mean(0)
    f = np.fft.rfft(hor, axis=0)
    f[14:] = 0
    hor = np.maximum(np.fft.irfft(f, len(hor), axis=0), 0)
    hor = hor[((np.arange(w) + .5) / w * len(hor)).astype(int)]
    alpha = np.clip(a[..., 3:4], 0, 1)
    # Half-transparent ridge pixels often have distance 0 (sky): for the haze, use the nearest land pixel.
    near = distance_transform_edt(dist == 0, return_distances=False, return_indices=True)
    dist = np.where((alpha[..., 0] > 0) & (dist == 0), dist[tuple(near)], dist)
    k = np.exp(-dist / (L["haze_km"] * 1000))[..., None]
    sky_e = L["sky_exposure"] * (NIGHT_BLUE if kind == "night" else 1)
    land = a[..., :3] * k * L["exposure"] + hor[None] * (1 - k) * alpha * sky_e * np.array(L["haze_light"])
    return land, alpha, sky_at(sky, h, w, P["top_deg"], P["bottom_deg"]) * sky_e


def lamps(quality, dist):
    """Lamps that are not hidden: azimuth, elevation, distance, brightness, colour, real/invented."""
    a = np.load(WORK / quality / "lamps.npy")
    h, w = dist.shape
    d = np.linalg.norm(a[:, :3], axis=1)
    az = np.degrees(np.arctan2(a[:, 0], a[:, 1])) % 360
    el = np.degrees(np.arcsin(a[:, 2] / d))
    x, y = (az / 360 * w).astype(int), ((P["top_deg"] - el) / (P["top_deg"] - P["bottom_deg"]) * h).astype(int)
    ok = (y > 1) & (y < h - 2)
    seen = np.zeros(len(a), bool)
    for dy in (-1, 0):                     # the pixel itself or the one above
        seen[ok] |= dist[y[ok] + dy, x[ok]] > d[ok] * .985 - 12
    a, d, az, el = a[seen], d[seen], az[seen], el[seen]
    # Most city lamps are LED by now; a quarter stay warm yellow.
    warm = np.random.default_rng(4).uniform(0, 1, len(a)) < .25
    kelvin = np.where(warm, 2100, 3000)
    rows = [[round(float(p), 3), round(float(q), 3), round(float(r)), round(float(c)), int(k), int(t)]
            for p, q, r, c, k, t in zip(az, el, d, a[:, 3], kelvin, a[:, 4])]
    return {"fields": ["azimuth_deg", "elevation_deg", "distance_m", "candela", "kelvin", "real"],
            "note": "real 1 = position from the City of Zurich, 0 = invented along a road. Brightness and colour are invented.",
            "lamps": rows}


def run(quality, folder=None):
    folder = folder or WORK / quality / "render"
    pos, dist = distances(folder)
    h, w = dist.shape
    name = datetime.now().strftime("%Y-%m-%d-%H%M") + "-" + quality
    dest = OUT / name
    dest.mkdir(parents=True, exist_ok=True)
    preview = dest / "preview"             # only for looking at, not for the page
    preview.mkdir(exist_ok=True)

    tw = w // P["tiles"]
    files = {}
    for kind in ("day", "dusk", "night"):
        if not (folder / f"{kind}.exr").exists():
            continue
        land, alpha, sky = compose(kind, folder, quality, dist)
        flat = np.where(alpha > 1e-3, land / np.maximum(alpha, 1e-3), 0)
        rgba = np.dstack([tone(flat), (alpha[..., 0] * 255 + .5).astype(np.uint8)])
        files[kind] = []
        for i in range(P["tiles"]):
            f = f"{kind}-{i}.webp"
            Image.fromarray(rgba[:, i * tw:(i + 1) * tw]).save(dest / f, quality=84, method=5)
            files[kind].append(f"{name}/{f}")
        full = tone(land + sky * (1 - alpha))
        Image.fromarray(full).save(preview / f"{kind}.jpg", quality=92)

    # Distance: 16 bit on a logarithmic scale in red and green, water in blue, half size.
    masks = np.load(WORK / "masks.npy", mmap_mode="r")
    from terrain import NORTH_EDGE, SIZE, STEP, WEST
    from common import EYE, drop, local_to_grid
    e, n = local_to_grid(pos[..., 0].astype(float), pos[..., 1].astype(float))
    c, r = ((e - WEST) / STEP).astype(int), ((NORTH_EDGE - n) / STEP).astype(int)
    ok = (dist > 0) & (c >= 0) & (r >= 0) & (c < SIZE) & (r < SIZE)
    water = np.zeros((h, w), bool)
    water[ok] = (masks[r[ok], c[ok]] & 1) == 1
    alti = np.load(WORK / "alti.npy", mmap_mode="r")
    level = np.zeros((h, w), np.float32)
    level[water] = alti[r[water], c[water]]
    water &= abs(pos[..., 2] + EYE + drop(pos[..., 0] ** 2 + pos[..., 1] ** 2) - level) < 2.5
    half, hw = dist[::2, ::2], water[::2, ::2]
    v = np.where(half > 0, np.clip(np.log(np.maximum(half, 1)) / math.log(200000) * 65534 + 1, 1, 65535), 0).astype(np.uint16)
    Image.fromarray(np.dstack([v >> 8, v & 255, hw * 255]).astype(np.uint8)).save(
        dest / "distance.webp", lossless=True, method=6)
    lst = lamps(quality, np.where(dist > 0, dist, 1e9))
    (dest / "lamps.json").write_text(json.dumps(lst, separators=(",", ":")))

    manifest = {
        "version": 1, "folder": name, "quality": quality, "viewpoint": CFG["viewpoint"],
        "picture": {"width": w, "height": h, "top_deg": P["top_deg"], "bottom_deg": P["bottom_deg"],
                    "left_edge_azimuth_deg": 0, "tile_width": tw, "haze": "included"},
        "day": files.get("day"), "dusk": files.get("dusk"), "night": files.get("night"),
        "distance": {"file": f"{name}/distance.webp", "width": w // 2, "height": h // 2,
                     "decode": "v = red*256+green; v = 0 is sky, else metres = 200000 ** ((v-1)/65534); blue = 255 is water"},
        "lamps": f"{name}/lamps.json",
        "credits": ["swisstopo", "OpenStreetMap contributors (ODbL)", "City of Zurich"]}
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1))
    size = lambda pat: sum(p.stat().st_size for p in dest.glob(pat)) / 1e6
    real = sum(l[5] for l in lst["lamps"])
    print(f"  {dest}\n  day {size('day-*'):.2f} MB, dusk {size('dusk-*'):.2f} MB, night {size('night-*'):.2f} MB, distance {size('distance*'):.2f} MB, "
          f"lamps {size('lamps*'):.2f} MB ({real} real, {len(lst['lamps']) - real} invented visible)")
    print(f"  sky covers {np.mean(dist == 0):.0%}, water {water.mean():.2%} of the picture")
    return dest
