"""Runs inside Blender: one source file in, one clean glTF 2 file out.

Body axes while working: x forward, y right, z up, metres. Origin on the fuselage axis, 45% of the length
behind the nose, as for the simple shapes in tower.html. Materials only name the part: body, wing, fin, engine, dark, window.
"""
import json
import re
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

A = json.loads(sys.argv[sys.argv.index("--") + 1])
SKIP = re.compile(r"gear|wheel|strut|tyre|tire|interior|int$|flash|beacon0|cabinlight|cockpitframe$|pilot|seat|shadow|contrail|light_?cone|refuel"
                  r"|well|^axle|brake\.disc|pushback|chock|^a-light", re.I)
KEEP = re.compile(r"door|cover|dr\d|intake", re.I)          # gear doors are part of the closed belly
DARK_OBJECT = re.compile(r"fan(?!case)|blade|intakeint|inlet", re.I)
DARK_MATERIAL = re.compile(r"transparent|black|nospec|^dark", re.I)
GLASS = re.compile(r"glass|window|windshield", re.I)
PARTS = ["body", "wing", "fin", "engine", "dark", "window"]


def collect():
    """Triangles of all useful objects: corners (n, 3, 3), corner normals, 1 for dark and 2 for glass, number of the object."""
    P, N, D, O, seen = [], [], [], [], set()
    deps = bpy.context.evaluated_depsgraph_get()
    for o in bpy.data.objects:
        if o.type != "MESH" or not o.data.polygons or (SKIP.search(o.name) and not KEEP.search(o.name)):
            continue
        if len(o.data.polygons) <= 12 and o.name.startswith("Cube"):
            continue
        me = o.evaluated_get(deps).data if o.name in bpy.context.view_layer.objects else o.data
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        if not nt:
            continue
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co)
        m = np.array(o.matrix_world)
        co = co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
        if len(me.polygons) == 1 and re.search("beacon|flash", o.name, re.I):
            continue
        key = (nt, *np.round(co.min(0) / 0.06), *np.round(co.max(0) / 0.06))   # some files hold everything twice
        if key in seen:
            continue
        seen.add(key)
        v = np.empty(nt * 3, int); me.loop_triangles.foreach_get("vertices", v)
        lo = np.empty(nt * 3, int); me.loop_triangles.foreach_get("loops", lo)
        cn = np.empty(len(me.loops) * 3); me.corner_normals.foreach_get("vector", cn)
        cn = cn.reshape(-1, 3) @ np.linalg.inv(m[:3, :3])
        mi = np.empty(nt, int); me.loop_triangles.foreach_get("material_index", mi)
        names = [x.name if x else "" for x in me.materials] or [""]
        dark = np.array([bool(DARK_MATERIAL.search(n)) for n in names])[np.clip(mi, 0, len(names) - 1)] | bool(DARK_OBJECT.search(o.name))
        glass = np.array([bool(GLASS.search(n)) for n in names])[np.clip(mi, 0, len(names) - 1)] | bool(GLASS.search(o.name))
        dark = np.where(glass & (not re.search("metal", o.name, re.I)), 2, dark.astype(int))
        P.append(co[v].reshape(-1, 3, 3)); N.append(cn[lo].reshape(-1, 3, 3)); D.append(dark); O.append(np.full(nt, len(O)))
    P, N, D, O = np.concatenate(P), np.concatenate(N), np.concatenate(D), np.concatenate(O)
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    area = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1)
    ok = area > 1e-7
    return P[ok], N[ok], D[ok], O[ok]


def components(P):
    """Number of the connected piece each triangle belongs to."""
    _, idx = np.unique(np.round(P.reshape(-1, 3) / 0.002).astype(np.int64), axis=0, return_inverse=True)
    T = idx.reshape(-1, 3)
    label = np.arange(T.max() + 1)
    while True:
        low = label[T].min(1)
        new = label.copy()
        for k in range(3):
            np.minimum.at(new, T[:, k], low)
        new = new[new]
        if (new == label).all():
            return np.unique(label[T[:, 0]], return_inverse=True)[1]
        label = new


def to_body(P, N):
    V = P.reshape(-1, 3)
    # The top of the fin is over the centre line and near the tail: that tells the direction of flight
    top = V[V[:, 2] > V[:, 2].max() - 0.3].mean(0)
    lo, hi = V.min(0), V.max(0)
    off = np.abs((top - (lo + hi) / 2) / (hi - lo))[:2]
    ax = int(np.argmax(off))
    s = 1 if top[ax] < (lo[ax] + hi[ax]) / 2 else -1
    f = np.zeros(3); f[ax] = s
    R = np.array([f, np.cross(f, [0, 0, 1]), [0, 0, 1]])
    P, N = P @ R.T, N @ R.T
    V = P.reshape(-1, 3)
    lo, hi = V.min(0), V.max(0)
    # Some models are a few percent too long for their span, so length and width are scaled on their own
    kx, ky = A["length"] / (hi[0] - lo[0]), A["span"] / (hi[1] - lo[1])
    k = np.array([kx, ky, ky])
    P, N = P * k, N / k
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    V = P.reshape(-1, 3)
    P[..., 0] -= V[:, 0].max() - 0.45 * A["length"]
    P[..., 1] -= (V[:, 1].max() + V[:, 1].min()) / 2
    # Axis and radius of the tube, from a cut ahead of the wing
    tube = cut(P, 0, 0.27 * A["length"]); tube = tube[np.abs(tube[:, 1]) < 1.3 * A["radius"]]
    half = np.abs(tube[:, 1]).max()
    side = tube[np.abs(tube[:, 1]) > 0.985 * half]
    P[..., 2] -= (side[:, 2].max() + side[:, 2].min()) / 2
    return P, N, [float(kx), float(ky)], float(half)


def stretch_wing(P, to):
    """Lengthen the wing outside 45% of the half span, which is beyond the engines and the tailplane. Sweep and dihedral go on as before."""
    H = np.abs(P[..., 1]).max(); y0 = 0.45 * H; y = np.abs(P[..., 1])
    more = np.maximum(y - y0, 0) * (to / 2 - H) / (H - y0)
    lead = [V[V[:, 0].argmax()] for V in (cut(P, 1, q * H) for q in (0.6, 0.9))]
    slope = (lead[1] - lead[0]) / (0.3 * H)
    P[..., 0] += slope[0] * more; P[..., 1] += np.sign(P[..., 1]) * more; P[..., 2] += slope[2] * more


def cut(P, axis, at):
    """Points where the triangles cross the plane axis = at."""
    out = []
    for i in range(3):
        a, b = P[:, i], P[:, (i + 1) % 3]
        da, db = a[:, axis] - at, b[:, axis] - at
        s = (da * db < 0)
        out.append(a[s] + (b[s] - a[s]) * (da[s] / (da[s] - db[s]))[:, None])
    return np.concatenate(out)


def openness(P, pick, eng, light, comp):
    """Share of the sky each picked triangle sees on its freer side, at its most open spot: 1 outside, near 0 in a wheel bay or an engine."""
    tree = BVHTree.FromPolygons(P.reshape(-1, 3).tolist(), np.arange(len(P) * 3).reshape(-1, 3).tolist())
    k = np.arange(20) + 0.5; z = np.sqrt(k / 20); a = k * 2.39996           # even spread, denser towards the normal
    rays = np.stack([np.cos(a) * np.sqrt(1 - z * z), np.sin(a) * np.sqrt(1 - z * z), z], 1)
    out, lining = np.ones(len(P)), np.zeros(len(P), bool)
    for i in np.flatnonzero(pick):
        n = np.cross(P[i, 1] - P[i, 0], P[i, 2] - P[i, 0]); l = np.linalg.norm(n)
        if l < 1e-9:
            continue
        n /= l; u = np.cross(n, [1, 0, 0] if abs(n[0]) < 0.8 else [0, 1, 0]); u /= np.linalg.norm(u)
        d = rays @ np.stack([u, np.cross(n, u), n]); m = P[i].mean(0); best = 0
        for p in (m, *(m + 0.97 * (P[i] - m))):      # long panels often start under the wing: the most open spot counts
            if best and np.ptp(P[i], axis=0).max() < 1.5:
                break
            for s in (1, -1):
                best = max(best, sum(tree.ray_cast(Vector(p + s * 0.02 * n), Vector(s * v), 40)[0] is None for v in d) / 20)
            if best > 0.55:
                break
        out[i] = best
        if eng[i]:                                   # an inner skin directly under the light outer one must not shine through
            lining[i] = any(light[j] and comp[j] != comp[i] for _, _, j, _ in tree.find_nearest_range(Vector(m), 0.05))
    return out, lining


def cockpit_lining(P, L, rz):
    """A dark tube just inside the nose: some models have holes for cockpit windows, one would see through to the sky."""
    a = np.linspace(-np.pi, np.pi, 17)[:-1]; rings = []
    for x in np.linspace(0.45 * L - 2.9 * rz, 0.45 * L - 0.45 * rz, 9):
        V = cut(P, 0, x); V = V[np.abs(V[:, 1]) < 1.1 * rz]; zc = (V[:, 2].max() + V[:, 2].min()) / 2
        ang, rho = np.arctan2(V[:, 2] - zc, V[:, 1]), np.hypot(V[:, 1], V[:, 2] - zc)
        out = [rho[np.abs(np.angle(np.exp(1j * (ang - q)))) < 0.2].max(initial=0) for q in a]
        out = np.array(out); ok = out > 0.6 * np.median(out)
        out = np.interp(a, a[ok], out[ok], period=2 * np.pi) * 0.93
        rings.append(np.stack([np.full(16, x), np.cos(a) * out, zc + np.sin(a) * out], 1))
    R, T = np.array(rings), []
    for i in range(8):
        for j in range(16):
            k = (j + 1) % 16
            T += [[R[i, j], R[i, k], R[i + 1, k]], [R[i, j], R[i + 1, k], R[i + 1, j]]]
    for e in (0, 8):
        T += [[R[e].mean(0), R[e, j], R[e, (j + 1) % 16]] for j in range(16)]
    return np.array(T)


def main():
    P, N, kind, obj = collect()
    P, N, scale, r = to_body(P, N)
    if A["stretch"]:
        stretch_wing(P, A["stretch"])
    L, c = A["length"], P.mean(1)
    span = float(np.abs(P[..., 1]).max() * 2)
    part = np.ones(len(P), int)
    dark, glass = kind == 1, kind == 2
    rz = A["radius"]
    part[(np.abs(c[:, 1]) < r * 1.04) & (c[:, 2] < rz * 1.12) & (c[:, 2] > -1.75 * rz)] = 0
    # Fin: thin, on the centre line, above the tail
    fin = (np.abs(P[..., 1]).max(1) < 0.09 * rz + 0.55) & (c[:, 0] < -0.55 * L + 0.27 * L) & (c[:, 2] > rz * 0.86)
    part[fin] = 2
    comp = components(P)
    size = np.array([[np.ptp(P[comp == i][..., k]) for k in range(3)] for i in range(comp.max() + 1)])
    # Belly fairings: one colour, even where they are wider than the tube
    wide = np.array([np.abs(P[comp == i][..., 1]).max() for i in range(comp.max() + 1)])
    part[(part == 1) & ((size[:, 0] > 2 * r) & (wide < 1.7 * r))[comp] & (c[:, 0] > -0.3 * L)] = 0
    # Cabin windows modelled one by one; a long strip only carried a picture of windows and counts as skin
    cockpit = c[:, 0] > 0.45 * L - 2.9 * rz
    window = glass & ~cockpit & (size[comp, 0] < 0.9) & (np.abs(c[:, 1]) > 0.6 * r) & (c[:, 2] > -0.3 * rz)
    if len(np.unique(comp[window])) < 40 or np.ptp(c[window, 0]) < 0.4 * L:   # too few: the page draws its own row
        window[:] = False
    dark |= glass & cockpit
    # Cockpit windows are objects of their own, whatever their name
    for i in np.unique(obj):
        V = P[obj == i].reshape(-1, 3); lo, hi = V.min(0), V.max(0)
        if lo[0] > 0.45 * L - 2.6 * rz and hi[0] < 0.45 * L - 0.25 * rz and lo[2] > 0 and hi[2] < rz and hi[0] - lo[0] > 0.2 * rz and hi[1] - lo[1] > 0.6 * rz:
            dark[obj == i] = True
    pods, eng, fan = [], np.zeros(len(P), bool), np.zeros(len(P), bool)
    facing = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); facing = np.abs(facing[:, 0]) / np.maximum(np.linalg.norm(facing, axis=1), 1e-9)
    for ye in A["engines"]:
        er, found = A["engine_r"], []
        for i in np.unique(comp):
            t = comp == i; y = np.abs(P[t][..., 1])
            if y.min() > max(ye - 1.45 * er, 0.6 * r) and y.max() < ye + 1.45 * er and P[t][..., 0].max() < 0.3 * L and P[t][..., 2].max() < rz * 1.5 and np.ptp(P[t][..., 2]) > 0.25 * er:
                found.append(i)
        t = np.isin(comp, found)
        if t.any():
            part[t] = 3
            # The widest piece on the right is the nacelle: middle, front, length, radius
            best = max((i for i in found if P[comp == i][..., 1].mean() > 0), key=lambda i: round(np.ptp(P[comp == i][..., 1]) / er, 1) + min(np.ptp(P[comp == i][..., 0]) / er, 5) / 50)
            V = P[comp == best].reshape(-1, 3); lo, hi = V.min(0), V.max(0)
            front = P[t & (c[:, 1] > 0)][..., 0].max()
            back = P[t & (c[:, 1] > 0)][..., 0].min(); eng |= t
            yc, zc = (lo[1] + hi[1]) / 2, min((lo[2] + hi[2]) / 2, lo[2] + 1.1 * er)
            eng |= (np.abs(np.abs(c[:, 1]) - yc) < 1.3 * er) & (c[:, 0] < front + 0.1) & (c[:, 0] > front - 6 * er) & (np.abs(c[:, 2] - zc) < 1.4 * er)
            if er > 0.7:                              # what looks forward inside the intake is the fan; propeller hubs are smaller
                fan |= (facing > 0.5) & (np.hypot(np.abs(c[:, 1]) - yc, c[:, 2] - zc) < 0.85 * er) & (c[:, 0] < front - 0.1) & (c[:, 0] > front - 2 * er)
            pods.append([float(x) for x in ((lo[1] + hi[1]) / 2, min((lo[2] + hi[2]) / 2, lo[2] + 1.1 * er), front, min(front - back, 4.2 * er), er)])
    # Open wheel bays and the inside of engines are dark, the outside of a cowling never is
    free, lining = openness(P, ((part == 0) | (part == 1)) & (c[:, 2] < 0) & (c[:, 0] < 0.4 * L) | eng, eng, ~dark, comp)
    cowl = eng & ((dark & (free > 0.42)) | lining) & ~fan
    dark[cowl] = False; part[cowl] = 3
    bay = (np.abs(c[:, 1]) < 0.7 * r) & (np.abs(c[:, 0]) < 0.15 * L) & (c[:, 2] < -0.3 * rz)
    dark |= (free > 0) & (free < np.where(bay, 0.5, 0.3)) & ~window & ~cowl | fan
    part[dark] = 4
    part[window] = 5
    F = P[part == 2]
    z0, z1 = rz, float(F[..., 2].max())
    root, tip = cut(F, 2, z0 + 0.12 * (z1 - z0))[:, 0], cut(F, 2, z0 + 0.96 * (z1 - z0))[:, 0]
    # Leading and trailing edge of the right wing at several distances from the centre line
    H, edge = span / 2, []
    right = P[(part == 1) & (c[:, 1] > 0) & (c[:, 0] > -0.36 * L)]
    for q in (0.12, 0.2, 0.3, 0.45, 0.6, 0.75, 0.9, 0.94, 0.97, 0.99):
        V = cut(right, 1, q * H)
        if len(V):
            i = V[:, 0].argmax()
            edge.append([round(float(x), 2) for x in (q * H, V[i, 0], V[:, 0].min(), V[i, 2], V[:, 2].min(), V[:, 2].max())])
    amid = cut(P[part == 0], 0, 0.04 * L)
    # Lamps on this very shape: forward, right, up. Copied into settings/aircraft.json
    def lead(y):
        V = cut(right, 1, y); i = V[:, 0].argmax()
        return [round(float(V[i, 0]), 2), round(float(y), 2), round(float(V[i, 2]), 2)], float(V[:, 0].min())
    winglet = lead(0.99 * H)[0][2] - lead(0.94 * H)[0][2] > 0.6
    wingtip, back = lead((0.94 if winglet else 0.975) * H)
    landing = lead(1.25 * r)[0]
    flip = lambda p: [p[0], -p[1], p[2]]
    mid = np.abs(P[..., 1]).max(1) < 0.45 * r
    cone = P[mid & (part != 2) & (c[:, 2] < rz * 1.1)].reshape(-1, 3)
    end = cone[cone[:, 0] < cone[:, 0].min() + 0.25]
    xb = round(0.03 * L, 2)
    tube = cut(P, 0, xb); tube = tube[np.abs(tube[:, 1]) < 0.35]
    # The gear is left out, so its lamps sit under the nose
    xn = round(0.45 * L - 2.6 * r, 2); under = cut(P, 0, xn); under = under[np.abs(under[:, 1]) < 0.35]
    lamps = {"wingLeft": flip(wingtip), "wingRight": wingtip, "tail": [round(float(end[:, 0].min()), 2), 0, round(float(end[:, 2].mean()), 2)],
             "beaconTop": [xb, 0, round(float(tube[:, 2].max()) + 0.1, 2)], "beaconBottom": [xb, 0, round(float(tube[:, 2].min()) - 0.1, 2)],
             "rearLeft": [round(back, 2), -wingtip[1], wingtip[2]], "rearRight": [round(back, 2), wingtip[1], wingtip[2]],
             "landingLeft": flip([landing[0] + 0.1, *landing[1:]]), "landingRight": [landing[0] + 0.1, *landing[1:]],
             "nose": [xn, 0, round(float(under[:, 2].min()) - 0.1, 2)]}
    info = {"lamps": lamps, "length": float(np.ptp(P[..., 0])), "span": span, "radius": r, "half_height": rz, "scale": scale,
            "fin": {"x": float(root.max()), "c": float(np.ptp(root)), "z": z0, "tipX": float(tip.max()), "tipC": float(np.ptp(tip)), "tipZ": z1},
            "pods": pods, "belly": float(amid[:, 2].min()), "top": float(amid[:, 2].max()),
            "z": [float(P[..., 2].min()), z1], "windows": int((part == 5).any()), "parts": {n: int((part == i).sum()) for i, n in enumerate(PARTS)}, "edge": edge}

    T = cockpit_lining(P[part == 0], L, rz) if A["engines"] else np.empty((0, 3, 3))      # the PA-28 has a glazed cabin of its own
    n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    P, N, part = np.concatenate([P, T]), np.concatenate([N, np.repeat(n[:, None], 3, 1)]), np.concatenate([part, np.full(len(T), 4)])
    # One mesh. Blender's glTF export turns -y into forward, so: right = -x, forward = -y
    bpy.ops.wm.read_factory_settings(use_empty=True)
    flat = P.reshape(-1, 3); Q = np.stack([-flat[:, 1], -flat[:, 0], flat[:, 2]], 1)
    nn = N.reshape(-1, 3); M = np.stack([-nn[:, 1], -nn[:, 0], nn[:, 2]], 1)
    uniq, idx = np.unique(np.round(np.concatenate([Q / 0.001, M / 0.02], 1)).astype(np.int64), axis=0, return_index=True, return_inverse=True)[1:]
    me = bpy.data.meshes.new(A["name"])
    faces = idx.reshape(-1, 3)
    good = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    faces, part = faces[good], part[good]
    me.from_pydata(Q[uniq].tolist(), [], faces.tolist())
    for n in PARTS:
        me.materials.append(bpy.data.materials.new(n))
    me.polygons.foreach_set("material_index", part)
    me.shade_smooth()
    o = bpy.data.objects.new(A["name"], me); bpy.context.scene.collection.objects.link(o)
    if len(faces) > A["max_triangles"]:
        d = o.modifiers.new("d", "DECIMATE"); d.ratio = A["max_triangles"] / len(faces) * 0.98
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="d")
    else:
        me.normals_split_custom_set_from_vertices(M[uniq].tolist())
    info["triangles"] = len(o.data.polygons); info["source_triangles"] = len(P)
    for k in ("length", "span", "radius", "half_height", "fin", "pods", "belly", "top", "windows"):
        o[k] = json.dumps(info[k])
    bpy.context.scene["credit"] = "Flightradar24/fr24-3d-models, GPL 2.0, from FlightGear models"
    bpy.ops.export_scene.gltf(filepath=A["out"], export_format="GLB", export_yup=True, export_texcoords=False, export_materials="EXPORT",
                              export_extras=True, export_animations=False, export_normals=True)
    print("[model] " + json.dumps(info), flush=True)


main()
