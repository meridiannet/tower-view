"""Runs inside Blender (started by render.py). Builds the scene from arrays and renders it."""
import json
import math
import sys
import time

import bpy
import numpy as np

A = json.loads(sys.argv[sys.argv.index("--") + 1])
WORK, OUT, CFG = A["work"], A["out"], A["cfg"]
T0 = time.time()


def log(*a):
    print(f"[tower {time.time() - T0:5.0f}s]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene


# ---------- Helpers ----------

def mesh(name, verts, faces, k, colour=None, domain="POINT", collection=None):
    """Mesh from arrays: verts (n, 3), faces (m, k)."""
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", np.ascontiguousarray(verts, np.float32).ravel())
    me.loops.add(faces.size)
    me.loops.foreach_set("vertex_index", faces.astype(np.int32).ravel())
    me.polygons.add(len(faces))
    me.polygons.foreach_set("loop_start", np.arange(0, faces.size, k, dtype=np.int32))
    if colour is not None:
        if colour.shape[1] == 3:
            colour = np.column_stack([colour, np.ones(len(colour), np.float32)])
        me.attributes.new("rgb", "FLOAT_COLOR", domain).data.foreach_set("color", colour.astype(np.float32).ravel())
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    (collection or S.collection).objects.link(ob)
    return ob


def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree
    n.nodes.clear()
    out = n.nodes.new("ShaderNodeOutputMaterial")
    add = lambda kind, **kw: _node(n, kind, kw)
    return m, add, n.links.new, out


def _node(tree, kind, kw):
    x = tree.nodes.new(kind)
    for k, v in kw.items():
        setattr(x, k, v)
    return x


# ---------- Terrain ----------

def terrain():
    d = np.load(WORK + "/terrain.npz")
    x, y, z, rgb, mask = d["x"], d["y"], d["z"], d["rgb"], d["mask"]
    nr, na = x.shape
    dist = np.hypot(x, y)
    rgb = rgb * np.array([.78, .92, .70], np.float32)      # aerial images are a little pink
    floor = (mask >= 2) & ~d["gravel"] & (dist < CFG["forest"]["instanced_km"] * 1000)
    rgb[floor] = rgb[floor] * 0.3 + np.array([.012, .011, .006])
    water = ((mask & 1) == 1).astype(np.float32)
    col = np.concatenate([rgb.reshape(-1, 3), water.reshape(-1, 1)], 1)
    i = np.arange(nr - 1)[:, None] * na + np.arange(na)
    j = np.arange(nr - 1)[:, None] * na + (np.arange(na) + 1) % na
    faces = np.stack([i, j, j + na, i + na], -1).reshape(-1, 4)
    # In pieces that share their border ring: as one mesh of 18 million faces, the ground close to the
    # tower was missing in the picture, without any error.
    pieces, step = [], 750
    for a in range(0, nr - 1, step):
        b = min(a + step, nr - 1)
        v = np.stack([x[a:b + 1], y[a:b + 1], z[a:b + 1]], -1).reshape(-1, 3)
        pieces.append(mesh(f"terrain{a}", v, faces[:(b - a) * na], 4, col[a * na:(b + 1) * na]))
    m, add, link, out = material("terrain")
    at = add("ShaderNodeAttribute", attribute_name="rgb")
    land = add("ShaderNodeBsdfDiffuse")
    link(at.outputs["Color"], land.inputs["Color"])
    wet = add("ShaderNodeBsdfPrincipled")
    wet.inputs["Base Color"].default_value = (.010, .022, .026, 1)
    wet.inputs["Roughness"].default_value = .12
    wet.inputs["IOR"].default_value = 1.33
    mix = add("ShaderNodeMixShader")
    link(at.outputs["Alpha"], mix.inputs[0])
    link(land.outputs[0], mix.inputs[1])
    link(wet.outputs[0], mix.inputs[2])
    link(mix.outputs[0], out.inputs[0])
    for ob in pieces:
        ob.data.materials.append(m)


def houses():
    d = np.load(WORK + "/../houses.npz")
    tri, rgb = d["tri"], d["rgb"]
    ob = mesh("houses", tri.reshape(-1, 3), np.arange(len(tri) * 3).reshape(-1, 3), 3, rgb, "FACE")
    m, add, link, out = material("houses")
    at, b = add("ShaderNodeAttribute", attribute_name="rgb"), add("ShaderNodeBsdfDiffuse")
    link(at.outputs["Color"], b.inputs["Color"])
    link(b.outputs[0], out.inputs[0])
    ob.data.materials.append(m)


# ---------- Trees: height 1, standing at the origin ----------

def cards(rng, pos, normal, size, col):
    """Leaf cards: one small square per position, roughly facing along the normal."""
    n = normal + rng.normal(0, .55, pos.shape)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    u = np.cross(n, rng.normal(0, 1, pos.shape))
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    v = np.cross(n, u)
    s = (size * rng.uniform(.6, 1.3, len(pos)))[:, None]
    q = np.stack([pos - u * s, pos - v * s * .55, pos + u * s, pos + v * s * .55], 1)
    return q.reshape(-1, 3), np.arange(len(pos) * 4).reshape(-1, 4), col


def stem(rng, top, r0, r1, col, lean=.02):
    a = np.arange(7) / 7 * 2 * math.pi
    lv = np.linspace(-.03, top, 6)
    off = np.cumsum(rng.normal(0, lean, (6, 2)), 0) * (lv[:, None] > .1)
    v = [np.column_stack([np.cos(a) * r + o[0], np.sin(a) * r + o[1], np.full(7, h)])
         for h, o, r in zip(lv, off, np.linspace(r0, r1, 6))]
    f = [[i * 7 + k, i * 7 + (k + 1) % 7, i * 7 + 7 + (k + 1) % 7, i * 7 + 7 + k] for i in range(5) for k in range(7)]
    return np.concatenate(v), np.array(f), np.tile(col, (35, 1))


def tree(kind, seed, count, size):
    rng = np.random.default_rng(seed)
    if kind == 2:                                    # spruce: drooping tiers on a cone
        h = 1 - np.sqrt(rng.uniform(0, 1, count)) * .9
        tier = (h * 17) % 1
        a = rng.uniform(0, 2 * math.pi, count)
        r = (1 - h) * .24 * (.55 + .45 * (1 - tier)) * rng.uniform(.35, 1, count) ** .5 * (1 + .18 * np.sin(a * 5 + h * 40))
        pos = np.column_stack([np.cos(a) * r, np.sin(a) * r, h - r * .25])
        nrm = np.column_stack([np.cos(a), np.sin(a), np.full(count, .9)])
        base, bark = np.array([.040, .062, .034]), (.05, .035, .025)
        parts = [stem(rng, .95, .016, .003, bark, .002)]
        light = .55 + .75 * (r / ((1 - h) * .24 + .01))
    else:                                            # beech / pine: crown of overlapping puffs
        n_puff = 60 if kind == 0 else 22
        low, high, wide = (.28, .93, .215) if kind == 0 else (.58, .95, .16)
        c = rng.normal(0, 1, (n_puff, 3))
        c /= np.linalg.norm(c, axis=1, keepdims=True)
        c *= rng.uniform(.35, 1, (n_puff, 1)) ** .5
        mid = (low + high) / 2
        cen = np.column_stack([c[:, 0] * wide, c[:, 1] * wide, mid + c[:, 2] * (high - low) / 2])
        cen[:, :2] *= (1.15 - .75 * np.clip((cen[:, 2] - low) / (high - low), 0, 1) ** 2)[:, None]
        rad = rng.triangular(.035, .06, .13, n_puff)
        k = rng.choice(n_puff, count, p=rad ** 2 / (rad ** 2).sum())
        nrm = rng.normal(0, 1, (count, 3))
        nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
        pos = cen[k] + nrm * (rad[k] * rng.triangular(.4, .95, 1.35, count))[:, None] * [1, 1, .8 if kind == 0 else .55]
        pos[:, 2] = np.minimum(pos[:, 2], 1.0)
        nrm = nrm + [0, 0, .4]
        base = np.array([.105, .145, .045]) if kind == 0 else np.array([.060, .085, .050])
        bark = (.075, .065, .05) if kind == 0 else (.14, .065, .035)
        parts = [stem(rng, .8, .018, .006, bark, .008)]
        light = rng.uniform(.75, 1.25, n_puff)[k]
    col = base * (light * rng.uniform(.75, 1.25, count))[:, None]
    parts.append(cards(rng, pos, nrm, size, col))
    v, f, c, o = [], [], [], 0
    for pv, pf, pc in parts:
        v.append(pv), f.append(pf + o), c.append(pc)
        o += len(pv)
    return np.concatenate(v), np.concatenate(f), np.concatenate(c)


def leaf_material():
    m, add, link, out = material("leaves")
    at, info = add("ShaderNodeAttribute", attribute_name="rgb"), add("ShaderNodeObjectInfo")
    vary = add("ShaderNodeHueSaturation")
    for sock, lo, hi in (("Hue", .475, .515), ("Value", .65, 1.3)):
        r = add("ShaderNodeMapRange")
        r.inputs["To Min"].default_value, r.inputs["To Max"].default_value = lo, hi
        link(info.outputs["Random"], r.inputs["Value"])
        link(r.outputs[0], vary.inputs[sock])
    link(at.outputs["Color"], vary.inputs["Color"])
    dif, tra, mix = add("ShaderNodeBsdfDiffuse"), add("ShaderNodeBsdfTranslucent"), add("ShaderNodeMixShader")
    mix.inputs[0].default_value = .35
    link(vary.outputs[0], dif.inputs["Color"])
    link(vary.outputs[0], tra.inputs["Color"])
    link(dif.outputs[0], mix.inputs[1])
    link(tra.outputs[0], mix.inputs[2])
    link(mix.outputs[0], out.inputs[0])
    return m


def trees():
    t = np.load(WORK + "/trees.npy")
    leaf = leaf_material()
    dist = np.hypot(t[:, 0], t[:, 1])
    # Fine leaves close to the tower, coarser ones further out.
    for level, (lo, hi, count, size) in enumerate(((0, 130, 80000, .0055), (130, 700, 14000, .013), (700, 1e9, 2500, .030))):
        k = (dist >= lo) & (dist < hi)
        p, col = t[k], bpy.data.collections.new(f"trees{level}")
        for kind in range(3):
            for v in range(3):
                vs, fs, cs = tree(kind, 10 * kind + v, count, size)
                mesh(f"t{level}_{kind}{v}", vs, fs, 4, cs, "FACE", col).data.materials.append(leaf)
        me = bpy.data.meshes.new(f"points{level}")
        me.vertices.add(len(p))
        me.vertices.foreach_set("co", p[:, :3].astype(np.float32).ravel())
        pick = p[:, 4].astype(np.int32) * 3 + np.arange(len(p)) % 3
        for name, kind, val in (("size", "FLOAT", p[:, 3]), ("turn", "FLOAT", p[:, 5]), ("pick", "INT", pick)):
            me.attributes.new(name, kind, "POINT").data.foreach_set("value", val)
        ob = bpy.data.objects.new(f"forest{level}", me)
        S.collection.objects.link(ob)
        g = bpy.data.node_groups.new(f"scatter{level}", "GeometryNodeTree")
        g.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
        g.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
        add = lambda kind, **kw: _node(g, kind, kw)
        attr = {}
        for name, typ in (("size", "FLOAT"), ("turn", "FLOAT"), ("pick", "INT")):
            attr[name] = add("GeometryNodeInputNamedAttribute", data_type=typ)
            attr[name].inputs["Name"].default_value = name
        src = add("GeometryNodeCollectionInfo")
        src.inputs["Collection"].default_value = col
        src.inputs["Separate Children"].default_value = True
        src.inputs["Reset Children"].default_value = True
        rot, inst = add("ShaderNodeCombineXYZ"), add("GeometryNodeInstanceOnPoints")
        inst.inputs["Pick Instance"].default_value = True
        a, b = add("NodeGroupInput"), add("NodeGroupOutput")
        val = lambda n: next(o for o in n.outputs if o.enabled and o.name == "Attribute")
        link = g.links.new
        link(a.outputs[0], inst.inputs["Points"])
        link(src.outputs[0], inst.inputs["Instance"])
        link(val(attr["pick"]), inst.inputs["Instance Index"])
        link(val(attr["turn"]), rot.inputs["Z"])
        link(rot.outputs[0], inst.inputs["Rotation"])
        link(val(attr["size"]), inst.inputs["Scale"])
        link(inst.outputs[0], b.inputs[0])
        ob.modifiers.new("scatter", "NODES").node_group = g
        log(f"trees {lo}-{hi:.0f} m: {len(p)}")


# ---------- Light ----------

def world(kind):
    w = bpy.data.worlds.new(kind)
    w.use_nodes = True
    n = w.node_tree
    n.nodes.clear()
    add, link = lambda k, **kw: _node(n, k, kw), n.links.new
    out, bg = add("ShaderNodeOutputWorld"), add("ShaderNodeBackground")
    link(bg.outputs[0], out.inputs[0])
    if kind != "night":
        L = CFG["light"][kind]
        sky = add("ShaderNodeTexSky")
        kinds = [i.identifier for i in sky.bl_rna.properties["sky_type"].enum_items]
        sky.sky_type = next(k for k in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING") if k in kinds)
        sky.sun_elevation = math.radians(L["sun_elevation"])
        sky.sun_rotation = math.radians(L["sun_azimuth"])
        sky.altitude = 700
        sky.sun_disc = not A.get("sky_only", False)
        link(sky.outputs[0], bg.inputs[0])
        bg.inputs[1].default_value = .1
    else:                                            # faint blue sky, warm glow above the city
        geo, sep = add("ShaderNodeTexCoord"), add("ShaderNodeSeparateXYZ")
        link(geo.outputs["Generated"], sep.inputs[0])

        def math_(op, a, b):
            m = add("ShaderNodeMath", operation=op)
            for i, v in enumerate((a, b)):
                if isinstance(v, (int, float)):
                    m.inputs[i].default_value = v
                else:
                    link(v, m.inputs[i])
            return m.outputs[0]
        low = math_("EXPONENT", math_("MULTIPLY", math_("ABSOLUTE", sep.outputs["Z"], 0), -5.0), 0)
        az = math.radians(265)                       # middle of the city
        side = math_("ADD", math_("MULTIPLY", sep.outputs["X"], math.sin(az)), math_("MULTIPLY", sep.outputs["Y"], math.cos(az)))
        side = math_("ADD", math_("MULTIPLY", side, .4), .6)
        mix = add("ShaderNodeMix", data_type="RGBA")
        cols = [s for s in mix.inputs if s.type == "RGBA"]
        cols[0].default_value, cols[1].default_value = (.10, .15, .28, 1), (.62, .46, .33, 1)
        link(math_("MULTIPLY", low, side), mix.inputs[0])
        link(next(o for o in mix.outputs if o.type == "RGBA"), bg.inputs[0])
        bg.inputs[1].default_value = .2
    return w


# ---------- Camera and render ----------

def setup():
    S.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    S.cycles.device = "GPU"
    S.cycles.use_denoising = True
    S.cycles.denoiser = "OPENIMAGEDENOISE"
    S.cycles.max_bounces, S.cycles.diffuse_bounces = 5, 3
    S.cycles.sample_clamp_indirect = 5
    S.cycles.caustics_reflective = S.cycles.caustics_refractive = False
    S.render.use_persistent_data = True
    S.view_settings.view_transform = "Raw"
    c = bpy.data.cameras.new("eye")
    o = bpy.data.objects.new("eye", c)
    S.collection.objects.link(o)
    S.camera = o
    o.rotation_euler = (math.pi / 2, 0, math.pi)     # looks south: left edge of the picture = north
    c.type = "PANO"
    c.panorama_type = "EQUIRECTANGULAR"
    c.longitude_min, c.longitude_max = (math.radians(v) for v in A.get("strip", (-180, 180)))   # 0 = south
    c.clip_start, c.clip_end = .5, 200000
    return c


def shot(cam, name, w, h, top, bottom, samples, light, transparent, position=False):
    cam.latitude_max, cam.latitude_min = math.radians(top), math.radians(bottom)
    S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = w, h, 100
    S.cycles.samples = samples
    S.cycles.use_denoising = samples > 1
    S.render.film_transparent = transparent
    S.world = light
    S.view_layers[0].use_pass_position = position
    im = S.render.image_settings
    if position:
        im.media_type = "MULTI_LAYER_IMAGE"
        im.file_format = "OPEN_EXR_MULTILAYER"
    else:
        im.media_type = "IMAGE"
        im.file_format = "OPEN_EXR"
        im.color_mode = "RGBA"
    im.color_depth = "32"
    S.render.filepath = f"{OUT}/{name}.exr"
    t = time.time()
    bpy.ops.render.render(write_still=True)
    log(f"rendered {name}: {time.time() - t:.0f} s")


cam = setup()
if A.get("sky_only"):
    for k in (k for k in A["shots"] if k != "distance"):
        shot(cam, f"sky_{k}", 1024, 256, 90, 0, 16, world(k), False)
else:
    terrain()
    log("terrain ready")
    if "houses" in A["parts"]:
        houses()
        log("houses ready")
    if "trees" in A["parts"]:
        trees()
    P = CFG["picture"]
    for k in A["shots"]:
        far = k == "distance"
        shot(cam, k, A["width"], A["height"], P["top_deg"], P["bottom_deg"], 1 if far else A["samples"],
             world("night" if far else k), True, far)
