"""
Builds Overline's people as skinned glTF models from MakeHuman's CC0 base mesh, skeleton and body targets, in headless
Blender (the `bpy` module): a pit-crew member in a race suit, helmet on, and garage staff in team shirts.

  python3 scripts/crew-models/build_crew.py <makehuman data dir> <out dir>

What it makes, per person:
- the body shaped by MakeHuman's macro targets (sex, age, muscle, weight, height, ethnic mix), in metres, +Y up, facing +Z
- MakeHuman's default skeleton (163 bones) and its skin weights, the mesh decimated for a game (about 9,000 triangles)
- a clothing texture baked in the mesh's UV space from 3-D rules (`paint`): which parts are suit, gloves, boots, skin;
  the suit's dark side panels, shoulders, belt and reflective stripes; the team's wordmark on the chest and back. Its
  channels are masks the game colours per team (R: the team's colour, G: dark trim, B: white), so one model serves
  every team. Skin and hair get their own baked colour texture
- a helmet (shell and visor) on the head bone for the crew

The base mesh, skeleton, weights and targets are CC0 (MakeHuman, released September 2020); everything here is made
from them and from code, so the models are Overline's to ship.
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

MH = sys.argv[1] if len(sys.argv) > 1 else "/tmp/mh/makehuman/data"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/crew-out"
os.makedirs(OUT, exist_ok=True)
TEX = 2048
SCALE = 0.1  # MakeHuman's units are decimetres


# ── The base mesh ──
def load_obj(path):
    V, VT, faces = [], [], []
    group = None
    for line in open(path):
        if line.startswith("v "):
            V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith("vt "):
            VT.append([float(x) for x in line.split()[1:3]])
        elif line.startswith("g "):
            group = line.split()[1]
        elif line.startswith("f "):
            vs, ts = [], []
            for tok in line.split()[1:]:
                p = tok.split("/")
                vs.append(int(p[0]) - 1)
                ts.append(int(p[1]) - 1 if len(p) > 1 and p[1] else -1)
            faces.append((group, vs, ts))
    return np.array(V), np.array(VT), faces


def load_target(path):
    idx, d = [], []
    for line in open(path):
        if not line.strip() or line.startswith("#"):
            continue
        p = line.split()
        idx.append(int(p[0]))
        d.append([float(p[1]), float(p[2]), float(p[3])])
    return np.array(idx, dtype=int), np.array(d)


def shaped(V, mix):
    """The base mesh with targets applied: `mix` is {target path under targets/macrodetails: weight}"""
    out = V.copy()
    for name, w in mix.items():
        if w == 0:
            continue
        i, d = load_target(os.path.join(MH, "targets", "macrodetails", name))
        if len(i):  # (a target at the base's own shape is empty)
            out[i] += d * w
    return out


# ── Painting the clothes in UV space ──
def rasterise(VT, tris_uv, tris_v, P, N, colour_fn, size):
    """For every texel each triangle covers: its 3-D point and normal (barycentric), coloured by `colour_fn`"""
    img = np.zeros((size, size, 4), dtype=np.float32)
    uv = VT * size
    for (ta, tb, tc), (va, vb, vc) in zip(tris_uv, tris_v):
        a, b, c = uv[ta], uv[tb], uv[tc]
        x0, x1 = int(max(0, math.floor(min(a[0], b[0], c[0])) - 1)), int(min(size - 1, math.ceil(max(a[0], b[0], c[0])) + 1))
        y0, y1 = int(max(0, math.floor(min(a[1], b[1], c[1])) - 1)), int(min(size - 1, math.ceil(max(a[1], b[1], c[1])) + 1))
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        w0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        w1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        w2 = 1 - w0 - w1
        # a little past the edges, so the seams bleed and no gap shows at mip levels
        inside = (w0 >= -0.04) & (w1 >= -0.04) & (w2 >= -0.04)
        if not inside.any():
            continue
        w0, w1, w2 = w0[inside], w1[inside], w2[inside]
        pts = w0[:, None] * P[va] + w1[:, None] * P[vb] + w2[:, None] * P[vc]
        nrm = w0[:, None] * N[va] + w1[:, None] * N[vb] + w2[:, None] * N[vc]
        nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9
        # each texel's own corner: the triangle's corner it is nearest (so a region's edge follows the mesh, not
        # the triangles' first corners)
        near = np.argmax(np.stack([w0, w1, w2], axis=1), axis=1)
        corners = np.array([va, vb, vc])[near]
        col = np.zeros((len(pts), 4), dtype=np.float32)
        for cv in np.unique(corners):
            sel = corners == cv
            col[sel] = colour_fn(pts[sel], nrm[sel], (cv, cv, cv))
        px = xs[inside].astype(int)
        py = (size - 1 - ys[inside]).astype(int)
        img[py, px] = col
    return img


def text_decal(text, font_path, w_px, h_px, bold=True):
    im = Image.new("L", (w_px, h_px), 0)
    dr = ImageDraw.Draw(im)
    size = h_px
    while size > 6:
        f = ImageFont.truetype(font_path, size)
        bb = dr.textbbox((0, 0), text, font=f)
        if bb[2] - bb[0] <= w_px * 0.96 and bb[3] - bb[1] <= h_px * 0.9:
            break
        size -= 2
    bb = dr.textbbox((0, 0), text, font=f)
    dr.text(((w_px - (bb[2] - bb[0])) / 2 - bb[0], (h_px - (bb[3] - bb[1])) / 2 - bb[1]), text, fill=255, font=f)
    return np.asarray(im, dtype=np.float32) / 255.0


def sample_decal(dec, u, v):
    """Decal value at (u, v) in 0..1 (outside: 0)"""
    h, w = dec.shape
    ok = (u >= 0) & (u < 1) & (v >= 0) & (v < 1)
    out = np.zeros(u.shape, dtype=np.float32)
    out[ok] = dec[(v[ok] * h).astype(int), (u[ok] * w).astype(int)]
    return out


def main():
    import bpy

    V0, VT, faces = load_obj(os.path.join(MH, "3dobjs", "base.obj"))
    skel = json.load(open(os.path.join(MH, "rigs", "default.mhskel")))
    weights = json.load(open(os.path.join(MH, "rigs", "default_weights.mhw")))["weights"]
    font = next(p for p in ["/usr/share/fonts/opentype/inter/Inter-ExtraBoldItalic.otf", "/usr/share/fonts/opentype/inter/InterDisplay-BlackItalic.otf", "/usr/share/fonts/opentype/inter/InterDisplay-MediumItalic.otf"] if os.path.exists(p))

    people = [
        # name, targets (male young, a little more muscle than average, the ethnic mix), clothes
        ("crew-a", {"universal-male-young-averagemuscle-averageweight.target": 0.55, "universal-male-young-maxmuscle-averageweight.target": 0.45, "african-male-young.target": 0.7, "caucasian-male-young.target": 0.3, "height/male-young-averagemuscle-averageweight-maxheight.target": 0.25}, "suit"),
        ("crew-b", {"universal-male-young-averagemuscle-averageweight.target": 0.7, "universal-male-young-averagemuscle-maxweight.target": 0.3, "caucasian-male-young.target": 0.6, "asian-male-young.target": 0.4}, "suit"),
        ("mech-a", {"universal-male-young-averagemuscle-averageweight.target": 0.6, "universal-male-young-maxmuscle-averageweight.target": 0.4, "caucasian-male-young.target": 0.5, "african-male-young.target": 0.5, "height/male-young-averagemuscle-averageweight-maxheight.target": 0.1}, "overalls"),
        ("staff-m", {"universal-male-young-averagemuscle-averageweight.target": 1.0, "african-male-young.target": 1.0, "height/male-young-averagemuscle-averageweight-maxheight.target": 0.15}, "shirt"),
        ("staff-f", {"universal-female-young-averagemuscle-averageweight.target": 1.0, "african-female-young.target": 0.6, "caucasian-female-young.target": 0.4}, "shirt"),
    ]
    only = os.environ.get("ONLY")
    for name, mix, clothes in people:
        if only and name not in only.split(","):
            continue
        build(bpy, name, shaped(V0, {k: v for k, v in mix.items()}), VT, faces, skel, weights, clothes, font)


def build(bpy, name, Vraw, VT, faces, skel, weights, clothes, font):
    print("building", name)
    V = Vraw * SCALE
    # feet on the ground: the model's origin is between its feet
    V = V - np.array([0.0, V[:, 1].min(), 0.0])
    # The body's faces only (not MakeHuman's helper geometry), triangulated; its vertices kept in their indices
    body = [(vs, ts) for g, vs, ts in faces if g == "body"]
    used = sorted({i for vs, _ in body for i in vs})
    remap = {old: new for new, old in enumerate(used)}
    P = V[used]
    tris_v, tris_uv = [], []
    for vs, ts in body:
        for k in range(1, len(vs) - 1):
            tris_v.append((remap[vs[0]], remap[vs[k]], remap[vs[k + 1]]))
            tris_uv.append((ts[0], ts[k], ts[k + 1]))
    tris_v = np.array(tris_v)
    tris_uv = np.array(tris_uv)
    # vertex normals
    N = np.zeros_like(P)
    fn = np.cross(P[tris_v[:, 1]] - P[tris_v[:, 0]], P[tris_v[:, 2]] - P[tris_v[:, 0]])
    for k in range(3):
        np.add.at(N, tris_v[:, k], fn)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9

    # Joints from their vertices; each vertex's strongest bone, for what it is (hand, foot, head, ...)
    def joint(jn):
        return V[skel["joints"][jn]].mean(axis=0)

    bones = skel["bones"]
    strongest = np.full(len(P), "", dtype=object)
    best = np.zeros(len(P))
    for bone, lst in weights.items():
        for vi, w in lst:
            if vi in remap and w > best[remap[vi]]:
                best[remap[vi]] = w
                strongest[remap[vi]] = bone
    region = np.array([regionof(b) for b in strongest])
    nbrs = neighbours(len(P), tris_v)
    if clothes in ("suit", "shirt", "overalls"):
        # boots and shoes: the toes smoothed away into one rounded shape, a little proud of the foot
        h0 = P[:, 1]
        foot = (region == "foot") | ((region == "shin") & (h0 < 0.11))
        P = relax(P, nbrs, foot, iterations=14)
        N = normals(P, tris_v)
        P[foot] += N[foot] * 0.011
        N = normals(P, tris_v)

    eyeY = (joint("eye.L____head")[1] + joint("eye.R____head")[1]) / 2
    eyeX = abs(joint("eye.L____head")[0])
    eyes3 = (joint("eye.L____head"), joint("eye.R____head"))
    male = not name.endswith("-f")
    # The clothes as cloth: off the body by their thickness, creased at the joints, with a step at every hem and cuff
    P0 = P.copy()
    P = cloth(P, N, region, clothes, eyeY, joint, nbrs, len(name))
    N = normals(P, tris_v)
    # paint on the body's own surface (its positions decide the rules), the cloth's shape carries the colours
    tex = paint(P0, normals(P0, tris_v), tris_v, tris_uv, VT, region, clothes, font, name, eyeY, eyeX, eyes3, male)
    # skin is where the three masks add to nothing; the alpha carries the skin's shading (0.5..1: never lower, as a
    # browser premultiplies a transparent texel's colour away)
    rgba = np.concatenate([np.clip(tex[:, :, :3], 0, 1), 0.5 + 0.5 * np.clip(tex[:, :, 3:4], 0, 1)], axis=2)
    Image.fromarray((rgba * 255).astype(np.uint8), "RGBA").save(os.path.join(OUT, f"{name}-mask.png"))
    hairmask = hair_mask(P0, normals(P0, tris_v), region, eyeY) if clothes in ("shirt", "overalls") else None

    # ── Blender: mesh, armature, weights, decimation, helmet, export ──
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new(name)
    # three.js and glTF are +Y up; Blender is +Z up: (x, y, z) -> (x, -z, y) in, the exporter converts back
    PB = np.stack([P[:, 0], -P[:, 2], P[:, 1]], axis=1)
    me.from_pydata(PB.tolist(), [], tris_v.tolist())
    me.update()
    uvl = me.uv_layers.new(name="UVMap")
    loops_uv = VT[tris_uv.reshape(-1)]
    uvl.data.foreach_set("uv", loops_uv.reshape(-1))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for poly in me.polygons:
        poly.use_smooth = True

    arm = bpy.data.armatures.new(name + "-skel")
    rig = bpy.data.objects.new(name + "-rig", arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    toB = lambda p: (p[0], -p[2], p[1])
    for bn, bd in bones.items():
        eb = arm.edit_bones.new(bn)
        eb.head = toB(joint(bd["head"]))
        eb.tail = toB(joint(bd["tail"]))
        if (np.array(eb.tail) - np.array(eb.head)).dot(np.array(eb.tail) - np.array(eb.head)) < 1e-8:
            eb.tail = (eb.head[0], eb.head[1], eb.head[2] + 0.01)
        pl = bd.get("rotation_plane")
        if pl and pl in skel["planes"]:
            a, b, c = (np.array(toB(joint(j))) for j in skel["planes"][pl])
            n = np.cross(b - a, c - b)
            if np.linalg.norm(n) > 1e-9:
                eb.align_roll(tuple(n / np.linalg.norm(n)))
    for bn, bd in bones.items():
        if bd["parent"]:
            arm.edit_bones[bn].parent = arm.edit_bones[bd["parent"]]
    bpy.ops.object.mode_set(mode="OBJECT")

    for bone, lst in weights.items():
        vg = ob.vertex_groups.new(name=bone)
        for vi, w in lst:
            if vi in remap:
                vg.add([remap[vi]], w, "REPLACE")
    ob.parent = rig
    mod = ob.modifiers.new("Armature", "ARMATURE")
    mod.object = rig

    # Decimate for the game, weights and UVs carried
    bpy.context.view_layer.objects.active = ob
    dec = ob.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.34
    dec.use_collapse_triangulate = True
    ob.modifiers.move(1, 0)
    bpy.ops.object.modifier_apply(modifier="Decimate")

    # The material: the mask texture (the game colours it per team), a fabric's roughness
    mat = bpy.data.materials.new(name + "-clothes")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    img = bpy.data.images.load(os.path.join(OUT, f"{name}-mask.png"))
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = img
    nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.72
    ob.data.materials.append(mat)

    if hairmask is not None:
        hair(bpy, rig, P, N, tris_v, hairmask, nbrs, bun=(not male), eyeY=eyeY)
    if clothes in ("shirt", "overalls"):
        eyes(bpy, rig, Vraw * SCALE - np.array([0.0, (Vraw * SCALE)[:, 1].min(), 0.0]), faces, joint)
    if clothes == "suit":
        helmet_from_head(bpy, rig, ob, P, tris_v, VT, tris_uv, region, nbrs, remap, weights, joint)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, f"{name}.glb"),
        export_format="GLB",
        use_selection=True,
        export_skins=True,
        export_animations=False,
        export_yup=True,
        # lossless: the masks are exact codes (a lossy format bleeds one channel into another along every edge)
        export_image_format="AUTO",
    )
    tri = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    print(name, "triangles", tri, "bones", len(bones))


def helmet(bpy, rig, arm, joint, toB):
    """A full-face helmet on the head bone: the shell (the team's colour, a material named for the game) and the visor"""
    head = np.array(toB(joint("head____head")))
    tail = np.array(toB(joint("head____tail")))
    c = head + (tail - head) * 0.55
    up = (tail - head) / (np.linalg.norm(tail - head) + 1e-9)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.135, location=tuple(c))
    shell = bpy.context.active_object
    shell.name = "helmet"
    shell.scale = (0.98, 1.16, 1.06)  # deeper front to back (Blender's -Y is the model's front... +Z here is up)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.shade_smooth()
    m = bpy.data.materials.new("helmet")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.18
    m.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.1
    shell.data.materials.append(m)
    # the visor: a band of a slightly larger sphere across the face (the model faces +Z, Blender's -Y)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.1385, location=tuple(c))
    vis = bpy.context.active_object
    vis.name = "visor"
    vis.scale = (0.98, 1.16, 1.06)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.mode_set(mode="EDIT")
    import bmesh

    bm = bmesh.from_edit_mesh(vis.data)
    kill = []
    for v in bm.verts:
        d = v.co - __import__("mathutils").Vector(tuple(c))
        # keep the front band: facing forward (-Y in Blender), between the brow and the mouth
        fwd = -d.y / (d.length + 1e-9)
        h = d.z
        if not (fwd > 0.55 and -0.035 < h < 0.045):
            kill.append(v)
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    bmesh.update_edit_mesh(vis.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth()
    mv = bpy.data.materials.new("visor")
    mv.use_nodes = True
    b = mv.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.01, 0.012, 0.016, 1)
    b.inputs["Roughness"].default_value = 0.04
    b.inputs["Metallic"].default_value = 0.9
    vis.data.materials.append(mv)
    for o in (shell, vis):
        mw = o.matrix_world.copy()
        o.parent = rig
        o.parent_type = "BONE"
        o.parent_bone = "head"
        o.matrix_world = mw


def eyes(bpy, rig, V, faces, joint):
    """The eyes: MakeHuman's eyeball helpers, a white with a dark iris toward the front, rigid on their eye bones"""
    import bmesh
    for side, grp, bone in (("L", "helper-l-eye", "eye.L"), ("R", "helper-r-eye", "eye.R")):
        fs = [vs for g, vs, ts in faces if g == grp]
        used = sorted({i for vs in fs for i in vs})
        loc = {v: k for k, v in enumerate(used)}
        P = V[used]
        tris = [(loc[vs[0]], loc[vs[k]], loc[vs[k + 1]]) for vs in fs for k in range(1, len(vs) - 1)]
        me = bpy.data.meshes.new("eye" + side)
        me.from_pydata(np.stack([P[:, 0], -P[:, 2], P[:, 1]], axis=1).tolist(), [], tris)
        me.update()
        c = P.mean(axis=0)
        white = bpy.data.materials.new("eye-white")
        white.use_nodes = True
        white.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.7, 0.67, 0.63, 1)
        white.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.15
        iris = bpy.data.materials.new("eye-iris")
        iris.use_nodes = True
        iris.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.03, 0.018, 0.01, 1)
        iris.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.08
        pupil = bpy.data.materials.new("eye-pupil")
        pupil.use_nodes = True
        pupil.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.004, 0.004, 0.004, 1)
        pupil.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.05
        me.materials.append(white)
        me.materials.append(iris)
        me.materials.append(pupil)
        r = np.linalg.norm(P - c, axis=1).max()
        for poly in me.polygons:
            f = np.array(poly.center)
            fwd = -(f[1] - (-c[2])) / (r + 1e-9)
            # a white, the iris a ring round the front (about 11 mm across on a 24 mm eye), the pupil at its centre
            poly.material_index = 2 if fwd > 0.965 else 1 if fwd > 0.86 else 0
            poly.use_smooth = True
        ob = bpy.data.objects.new("eye" + side, me)
        bpy.context.scene.collection.objects.link(ob)
        vg = ob.vertex_groups.new(name=bone)
        vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
        ob.parent = rig
        a = ob.modifiers.new("Armature", "ARMATURE")
        a.object = rig


def hair_mask(P, N, region, eyeY):
    """The scalp the hair grows on: the head above the forehead and round the back, to the nape"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    return (region == "head") & (((y > eyeY + 0.045) & ((N[:, 2] < 0.55) | (y > eyeY + 0.075))) | ((N[:, 2] < -0.2) & (y > eyeY - 0.03)))


def fold_field(P, seed):
    """A creasing field over the body: a few dozen plane waves at cloth's scale, -1..1"""
    rng = np.random.default_rng(seed)
    f = np.zeros(len(P))
    for _ in range(24):
        d = rng.normal(size=3)
        d /= np.linalg.norm(d)
        k = rng.uniform(25, 70)
        f += np.sin(P @ d * k + rng.uniform(0, 6.28)) * (30 / k)
    return f / np.abs(f).max()


def cloth(P, N, region, clothes, eyeY, joint, nbrs, seed):
    """
    The garments as cloth off the body: a race suit 8 mm thick (a little more over the belt), a shirt 13 mm loose over
    the torso and sleeves, trousers 10 mm; folds where a garment bunches (inside the elbows and knees, the waist, the
    armpits, the small of the back), a softer crease everywhere else. Where a garment ends (a cuff, a hem, the collar)
    the step down to the skin is left as it is: an edge with its own thickness.
    """
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    th = np.zeros(len(P))
    if clothes in ("suit", "overalls"):
        covered = ~np.isin(region, ["head", "hand", "foot"])
        if clothes == "overalls":
            covered &= ~((region == "neck") & (y > eyeY - 0.17))
        else:
            covered |= region == "head"  # (the balaclava, under the helmet: no lift)
            covered &= region != "head"
        th[covered] = 0.008
        th[covered & (y > joint("spine05____head")[1] - 0.02) & (y < joint("spine05____head")[1] + 0.03)] += 0.004
    else:
        shirt = np.isin(region, ["torso", "upperarm", "forearm", "neck"]) & (ax < 0.255) & (y < eyeY - 0.175) & (y >= eyeY - 0.62)
        trousers = (np.isin(region, ["thigh", "shin"]) | ((region == "torso") & (y < eyeY - 0.62))) & (y > 0.1)
        th[shirt] = 0.013
        th[trousers] = 0.01
    joints = []
    for j in ("lowerarm01.L____head", "lowerarm01.R____head", "lowerleg01.L____head", "lowerleg01.R____head", "spine05____head", "upperarm01.L____head", "upperarm01.R____head"):
        try:
            joints.append(joint(j))
        except KeyError:
            pass
    near = np.zeros(len(P))
    for j in joints:
        d2 = ((P - j) ** 2).sum(axis=1)
        near = np.maximum(near, np.exp(-d2 / (0.09 ** 2)))
    f = fold_field(P, seed)
    # rings round the limbs at the joints (the cloth bunching), softer creases elsewhere
    ring = np.sin(y * 95 + f * 2.5)
    disp = th + (th > 0) * (0.0055 * near * ring + 0.0018 * f)
    # the displacement smoothed a little across the surface, so creases are folds, not noise
    dd = disp.copy()
    for _ in range(2):
        dd = np.array([dd[nb].mean() * 0.5 + dd[i] * 0.5 if len(nb) else dd[i] for i, nb in enumerate(nbrs)])
    dd[th == 0] = 0
    return P + N * dd[:, None]


def hair(bpy, rig, P, N, tris_v, mask, nbrs, bun, eyeY):
    """
    Hair as a shell on the scalp, 6 mm off it with a little lift and fall (a short crop's texture), a bun at the back
    for a long-haired person, rigid on the head; a dark brown-black with a soft sheen
    """
    keep = np.array([mask[a] and mask[b] and mask[c] for a, b, c in tris_v])
    T = tris_v[keep]
    if len(T) == 0:
        return
    used = np.unique(T)
    loc = {v: i for i, v in enumerate(used)}
    rng = np.random.default_rng(3)
    lift = 0.006 + rng.uniform(0, 0.0025, len(used))
    H = P[used] + N[used] * lift[:, None]
    Tn = np.vectorize(loc.get)(T)
    verts = H
    tris = Tn.tolist()
    if bun:
        c = np.array([0.0, eyeY + 0.035, P[mask][:, 2].min() - 0.028])
        u, v = np.meshgrid(np.linspace(0, np.pi, 10), np.linspace(0, 2 * np.pi, 16))
        sph = np.stack([np.sin(u) * np.cos(v), np.cos(u), np.sin(u) * np.sin(v)], axis=-1).reshape(-1, 3) * np.array([0.05, 0.045, 0.045]) + c
        base = len(verts)
        verts = np.concatenate([verts, sph])
        R, C = 16, 10
        for i in range(R - 1):
            for j in range(C - 1):
                a = base + i * C + j
                tris += [[a, a + C, a + 1], [a + 1, a + C, a + C + 1]]
    me = bpy.data.meshes.new("hair")
    me.from_pydata(np.stack([verts[:, 0], -verts[:, 2], verts[:, 1]], axis=1).tolist(), [], tris)
    me.update()
    # UVs round the head: u the angle about the vertical through the head, v the height (strands run along v)
    cx, cz = 0.0, float(P[mask][:, 2].mean())
    ylo, yhi = float(verts[:, 1].min()), float(verts[:, 1].max())
    uvv = np.stack([np.arctan2(verts[:, 0] - cx, verts[:, 2] - cz) / (2 * np.pi) + 0.5, (verts[:, 1] - ylo) / max(1e-6, yhi - ylo)], axis=1)
    uvl = me.uv_layers.new(name="UVMap")
    tri_arr = np.array(tris)
    uvl.data.foreach_set("uv", uvv[tri_arr.reshape(-1)].reshape(-1))
    m = bpy.data.materials.new("hair")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.02, 0.015, 0.012, 1)
    b.inputs["Roughness"].default_value = 0.55
    me.materials.append(m)
    for poly in me.polygons:
        poly.use_smooth = True
    ob = bpy.data.objects.new("hair", me)
    bpy.context.scene.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name="head")
    vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
    ob.parent = rig
    a = ob.modifiers.new("Armature", "ARMATURE")
    a.object = rig


def neighbours(n, tris):
    nb = [set() for _ in range(n)]
    for a, b, c in tris:
        nb[a].update((b, c))
        nb[b].update((a, c))
        nb[c].update((a, b))
    return [np.array(sorted(x), dtype=int) for x in nb]


def relax(P, nbrs, mask, iterations=10, k=0.6):
    """Laplacian smoothing of the masked vertices (the rest hold still)"""
    P = P.copy()
    idx = np.nonzero(mask)[0]
    for _ in range(iterations):
        avg = np.array([P[nbrs[i]].mean(axis=0) if len(nbrs[i]) else P[i] for i in idx])
        P[idx] += (avg - P[idx]) * k
    return P


def normals(P, tris_v):
    N = np.zeros_like(P)
    fn = np.cross(P[tris_v[:, 1]] - P[tris_v[:, 0]], P[tris_v[:, 2]] - P[tris_v[:, 0]])
    for k in range(3):
        np.add.at(N, tris_v[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9)


def helmet_from_head(bpy, rig, body, P, tris_v, VT, tris_uv, region, nbrs, remap, weights, joint):
    """
    A full-face helmet sized on the person's own head: the convex hull of the head and upper neck, smoothed by
    subdivision and grown 2.5 cm, a shell with the visor the band of it across the eyes, rigid on the head bone
    """
    from scipy.spatial import ConvexHull
    import mathutils

    head = (region == "head") | ((region == "neck") & (P[:, 1] > joint("neck02____head")[1]))
    pts = P[head]
    hull = ConvexHull(pts)
    used = np.unique(hull.simplices)
    loc = {v: i for i, v in enumerate(used)}
    H = pts[used]
    T = np.vectorize(loc.get)(hull.simplices)
    # outward winding
    c = H.mean(axis=0)
    fc = (H[T[:, 0]] + H[T[:, 1]] + H[T[:, 2]]) / 3
    fn = np.cross(H[T[:, 1]] - H[T[:, 0]], H[T[:, 2]] - H[T[:, 0]])
    flip = (fn * (fc - c)).sum(axis=1) < 0
    T[flip] = T[flip][:, ::-1]
    me = bpy.data.meshes.new("helmet")
    HB = np.stack([H[:, 0], -H[:, 2], H[:, 1]], axis=1)
    me.from_pydata(HB.tolist(), [], T.tolist())
    me.update()
    ob = bpy.data.objects.new("helmet", me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    # remesh into an even surface, round it, then grow it off the head
    rm = ob.modifiers.new("Remesh", "REMESH")
    rm.mode = "SMOOTH"
    rm.octree_depth = 6
    sm = ob.modifiers.new("Smooth", "SMOOTH")
    sm.iterations = 8
    sm.factor = 0.8
    for m in ("Remesh", "Smooth"):
        bpy.ops.object.modifier_apply(modifier=m)
    sol = ob.modifiers.new("Grow", "DISPLACE")
    sol.strength = 0.025
    sol.direction = "NORMAL"
    bpy.ops.object.modifier_apply(modifier="Grow")
    shell = bpy.data.materials.new("helmet")
    shell.use_nodes = True
    shell.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.15
    vis = bpy.data.materials.new("visor")
    vis.use_nodes = True
    vb = vis.node_tree.nodes["Principled BSDF"]
    vb.inputs["Base Color"].default_value = (0.012, 0.014, 0.02, 1)
    vb.inputs["Roughness"].default_value = 0.03
    vb.inputs["Metallic"].default_value = 0.9
    me.materials.append(shell)
    for poly in me.polygons:
        poly.use_smooth = True
    # the visor: the shell's band across the eyes, lifted 4 mm off it, its own smooth piece (cut from the dense
    # surface, so its edge is clean)
    import bmesh
    eye = (joint("eye.L____head") + joint("eye.R____head")) / 2
    ctr = np.array([v.co[:] for v in me.vertices]).mean(axis=0)
    vme = me.copy()
    vme.materials.clear()
    vme.materials.append(vis)
    bm = bmesh.new()
    bm.from_mesh(vme)
    bm.normal_update()
    kill = []
    for f in bm.faces:
        c = np.array(f.calc_center_median())
        d = c - ctr
        fwd = -d[1] / (np.linalg.norm(d) + 1e-9)
        w = abs(d[0]) / (np.linalg.norm(d) + 1e-9)
        if not (fwd > 0.32 and eye[1] - 0.026 - 0.012 * w < c[2] < eye[1] + 0.03 - 0.01 * w):
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    for v in bm.verts:
        v.co += v.normal * 0.004
    bm.to_mesh(vme)
    bm.free()
    vob = bpy.data.objects.new("visor", vme)
    bpy.context.scene.collection.objects.link(vob)
    # a game's budget: the shell about 2,500 triangles, the visor its own few hundred
    for o, r in ((ob, 0.1), (vob, 0.35)):
        bpy.context.view_layer.objects.active = o
        dec = o.modifiers.new("Decimate", "DECIMATE")
        dec.ratio = r
        bpy.ops.object.modifier_apply(modifier="Decimate")
        vg = o.vertex_groups.new(name="head")
        vg.add(list(range(len(o.data.vertices))), 1.0, "REPLACE")
        o.parent = rig
        a = o.modifiers.new("Armature", "ARMATURE")
        a.object = rig
    print("helmet triangles", sum(len(p.vertices) - 2 for p in me.polygons))


def regionof(bone):
    if not bone:
        return "torso"
    b = bone
    if b.startswith(("finger", "metacarpal", "wrist")):
        return "hand"
    if b.startswith(("toe", "foot")):
        return "foot"
    if b.startswith(("head", "jaw", "eye", "levator", "oculi", "orbicularis", "oris", "risorius", "temporalis", "tongue", "special", "nose", "cheek")):
        return "head"
    if b.startswith("neck"):
        return "neck"
    if b.startswith("lowerleg"):
        return "shin"
    if b.startswith("upperleg"):
        return "thigh"
    if b.startswith("lowerarm"):
        return "forearm"
    if b.startswith(("upperarm", "shoulder", "clavicle")):
        return "upperarm"
    return "torso"


def skin_shade(pts, nrm, eyeY, eyes3, male, seed):
    """
    The skin's shading, 0..1 (1: the person's own tone): fine pores and a slow mottle, the eye sockets and lid creases a
    little deeper, the lips darker (the game warms the darker shades toward red), the nostrils, a stubble shadow on a
    man's jaw and upper lip
    """
    rng = np.random.default_rng(seed)
    x, y, z = pts[:, 0], pts[:, 1], pts[:, 2]
    s = np.ones(len(pts), np.float32)
    # pores and mottle: plane waves at two scales
    for k, a in ((900, 0.022), (420, 0.02), (60, 0.035)):
        for _ in range(3):
            d = rng.normal(size=3)
            d /= np.linalg.norm(d)
            s -= a * (0.5 + 0.5 * np.sin(pts @ d * k + rng.uniform(0, 6.28)))
    eL, eR = eyes3
    for e in (eL, eR):
        d = np.sqrt(((pts - e) ** 2).sum(axis=1))
        s -= 0.16 * np.exp(-((d / 0.024) ** 2))
    # the lash line: a dark margin along each upper lid, thinner toward the corners; a fainter one under the eye
    for e in (eL, eR):
        ex, ey = x - e[0], (y - e[1])
        r = np.sqrt(ex ** 2 + (ey / 0.62) ** 2)
        upper = smooth(-0.0015, 0.001, ey)
        corner = smooth(0.0135, 0.008, np.abs(ex))
        s -= 0.42 * np.exp(-(((r - 0.0108) / 0.0011) ** 2)) * upper * corner * (nrm[:, 2] > 0.3)
        s -= 0.12 * np.exp(-(((r - 0.0112) / 0.0014) ** 2)) * (1 - upper) * corner * (nrm[:, 2] > 0.3)
    mouthY = eyeY - 0.079
    front = nrm[:, 2] > 0.35
    lips = ((x / 0.027) ** 2 + ((y - mouthY) / 0.0095) ** 2 < 1) & front
    s[lips] -= 0.2
    nost = ((np.abs(np.abs(x) - 0.011) < 0.005) & (np.abs(y - (eyeY - 0.052)) < 0.004)) & (nrm[:, 1] < -0.2)
    s[nost] -= 0.3
    if male:
        jaw = (y < eyeY - 0.06) & (y > eyeY - 0.135) & (nrm[:, 2] > -0.3) & ~lips
        speck = 0.5 + 0.5 * np.sin(pts @ np.array([0.3, 0.9, 0.2]) * 1300) * np.sin(pts @ np.array([0.8, -0.2, 0.5]) * 1700)
        s[jaw] -= 0.07 + 0.05 * speck[jaw]
    return np.clip(s, 0, 1)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hair_and_brows(x, y, z, nrm, eyeY, eyeX):
    """
    How much hair covers each point of the head, 0..1: the scalp's crop with a soft, uneven hairline, the brows as
    short strands. The game reads it from the green channel as 0.5 + 0.45 × amount (below 0.97, so it is never taken for
    the kit's dark trim, which is a full 1) and draws the person's own hair colour there, never a team's
    """
    nz = nrm[:, 2]
    jitter = 0.0025 * np.sin(x * 900 + 1.3) * np.sin(x * 2300 + 0.4) + 0.0015 * np.sin(z * 1700)
    top = smooth(eyeY + 0.041, eyeY + 0.049, y + jitter) * np.maximum(smooth(0.62, 0.46, nz), smooth(eyeY + 0.068, eyeY + 0.08, y))
    back = smooth(-0.12, -0.24, nz) * smooth(eyeY - 0.036, eyeY - 0.026, y + jitter)
    scalp = np.maximum(top, back)
    # the crop's grain: fine strands running back over the head
    grain = 0.5 + 0.5 * np.sin(x * 2600 + np.sin(z * 300) * 3) * np.sin(y * 1900 + x * 400)
    scalp = scalp * (0.88 + 0.12 * grain)
    dx = np.abs(x) - eyeX - 0.003
    centre = eyeY + 0.0205 - 0.11 * np.abs(dx + 0.002) - 0.06 * np.maximum(0, dx - 0.008)
    thick = 0.0034 - 0.08 * np.maximum(0, np.abs(dx) - 0.006)
    dy = np.abs(y - centre)
    strands = 0.5 + 0.5 * np.sin((np.abs(x) * 0.8 + y * 0.6) * 5200 + np.sin(x * 700) * 2)
    brow = smooth(thick, thick * 0.35, dy) * smooth(0.0205, 0.014, np.abs(dx)) * smooth(0.45, 0.6, nz) * (0.6 + 0.4 * strands)
    brow = np.where(thick > 0.0008, brow, 0)
    return np.clip(np.maximum(scalp, brow * 0.85), 0, 1)


def hair_code(amount):
    return np.where(amount > 0.02, 0.5 + 0.45 * amount, 0.0)


def paint(P, N, tris_v, tris_uv, VT, region, clothes, font, name, eyeY=1.6, eyeX=0.03, eyes3=None, male=True):
    """The clothes' masks in UV space: R the team's colour, G dark trim, B white; for skin, a separate colour (A = 1)"""
    H = P[:, 1].max() - P[:, 1].min()
    y0 = P[:, 1].min()
    halfw = np.abs(P[:, 0]).max()
    word = text_decal("OVERLINE", font, 1024, 200)
    num = text_decal("01", font, 400, 300)
    rng = np.random.default_rng(len(name))

    def colour(pts, nrm, tri):
        va, vb, vc = tri
        reg = region[va]
        n = len(pts)
        out = np.zeros((n, 4), dtype=np.float32)
        x, y, z = pts[:, 0], pts[:, 1], pts[:, 2]
        h = (y - y0) / H  # 0 at the feet, 1 at the top of the head
        team = np.ones(n, np.float32)
        dark = np.zeros(n, np.float32)
        white = np.zeros(n, np.float32)
        if clothes in ("suit", "overalls"):
            if clothes == "overalls" and reg == "head":
                # the mechanic's own face: skin, hair cropped short, brows
                out[:, 1] = hair_code(hair_and_brows(x, y, z, nrm, eyeY, eyeX))
                return out
            if reg in ("hand", "head", "neck"):
                team[:] = 0
                dark[:] = 1  # gloves, the balaclava under the helmet
            elif reg == "foot" or h.mean() < 0.07:
                team[:] = 0
                dark[:] = 1  # boots
            else:
                # dark side panels down the torso and the outside of the legs; dark shoulders; a belt
                side = np.abs(nrm[:, 0]) > 0.72
                torso = reg == "torso"
                leg = reg in ("thigh", "shin")
                pan = side & (torso | leg)
                shoulder = (h > 0.79) & (reg in ("torso", "upperarm"))
                belt = (h > 0.555) & (h < 0.585) & torso
                dk = pan | shoulder | belt
                dark[dk] = 1
                team[dk] = 0
                # reflective stripes: round the forearm and the shin
                if reg == "forearm":
                    st = np.abs(nrm[:, 1]) < 2
                    band = (h > 0.555) & (h < 0.575)
                    white[band] = 1
                    team[band] = 0
                    dark[band] = 0
                if reg == "shin":
                    band = (h > 0.2) & (h < 0.22)
                    white[band] = 1
                    team[band] = 0
                    dark[band] = 0
                # the wordmark across the chest (front) and the shoulders (back); the number low on the back
                if torso:
                    front = nrm[:, 2] > 0.3
                    u = (x + 0.11) / 0.22
                    v = 1 - (h - 0.705) / 0.045
                    d = sample_decal(word, u, v) * front
                    back = nrm[:, 2] < -0.3
                    u2 = (-x + 0.15) / 0.3
                    v2 = 1 - (h - 0.735) / 0.055
                    d2 = sample_decal(word, u2, v2) * back
                    u3 = (-x + 0.08) / 0.16
                    v3 = 1 - (h - 0.62) / 0.09
                    d3 = sample_decal(num, u3, v3) * back
                    dd = np.maximum(np.maximum(d, d2), d3)
                    white = np.maximum(white, dd)
                    team *= 1 - dd
                    dark *= 1 - dd
            out[:, 0], out[:, 1], out[:, 2] = team, dark, white
        else:
            # Garage staff: a team shirt (team colour, dark shoulders, the wordmark), dark trousers, shoes, skin. The
            # garment edges are cut by smooth rules on each texel's own position (the sleeve's end by its distance out
            # from the body, the hem and collar by height), not by triangle, so they run clean
            ax = np.abs(x)
            sleeve_end = 0.255
            collar = (y > eyeY - 0.19) & (ax < 0.075 + (y - (eyeY - 0.19)) * 0.0) & (nrm[:, 2] > -0.2)
            if reg in ("torso", "upperarm", "forearm", "neck"):
                skin_t = (ax > sleeve_end) | (y > eyeY - 0.175) | collar & (y > eyeY - 0.205)
                hem = y < (eyeY - 0.62)
                team[:] = 1
                dark[:] = 0
                shoulder = (y > eyeY - 0.255) & (ax > 0.06)
                dark[shoulder] = 1
                team[shoulder] = 0
                front = nrm[:, 2] > 0.3
                u = (x - 0.025) / 0.11
                v = 1 - (y - (eyeY - 0.36)) / 0.028
                d = sample_decal(word, u, v) * front * (reg == "torso")
                white = np.maximum(white, d)
                team *= 1 - d
                dark *= 1 - d
                team[hem] = 0
                dark[hem] = 1
                white[hem] = 0
                for arr in (team, dark, white):
                    arr[skin_t] = 0
                out[:, 0], out[:, 1], out[:, 2] = team, dark, white
                return out
            if reg in ("head", "neck") or reg == "hand" or (reg == "forearm"):
                # skin (all masks empty); the hair cropped short over the scalp, the brows above the eyes
                if reg == "head":
                    out[:, 1] = hair_code(hair_and_brows(x, y, z, nrm, eyeY, eyeX))
            elif reg == "foot" or h.mean() < 0.06:
                dark[:] = 1
                team[:] = 0
                out[:, 0], out[:, 1], out[:, 2] = team, dark, white
            elif reg in ("thigh", "shin") or (reg == "torso" and h.mean() < 0.53):
                dark[:] = 1
                team[:] = 0
                out[:, 0], out[:, 1], out[:, 2] = team, dark, white
            else:
                # short sleeves end at the upper arm's lower half
                if reg == "upperarm" and h.mean() < 0.69:
                    out[:, 3] = 1
                else:
                    shoulder = (h > 0.8) & (reg in ("torso", "upperarm"))
                    dark[shoulder] = 1
                    team[shoulder] = 0
                    if reg == "torso":
                        front = nrm[:, 2] > 0.3
                        u = (x - 0.02) / 0.12
                        v = 1 - (h - 0.73) / 0.03
                        d = sample_decal(word, u, v) * front
                        white = np.maximum(white, d)
                        team *= 1 - d
                    out[:, 0], out[:, 1], out[:, 2] = team, dark, white
        return out

    def colour_and_skin(pts, nrm, tri):
        out = colour(pts, nrm, tri)
        out[:, 3] = 1.0
        if eyes3 is not None and clothes in ("shirt", "overalls"):
            # skin, and skin under hair (its green below the trim's full 1)
            bare = (out[:, 0] + out[:, 2] < 0.05) & (out[:, 1] < 0.97)
            if bare.any():
                out[bare, 3] = skin_shade(pts[bare], nrm[bare], eyeY, eyes3, male, len(name))
        return out

    img = rasterise(VT, tris_uv, tris_v, P, N, colour_and_skin, TEX)
    return dilate(img)


def dilate(img, rounds=12):
    """Bleeds each UV island's colours outward into the empty texels round it, so filtering and mipmaps at the
    islands' edges never pick up a neighbour's colour (a coloured line along every seam)"""
    filled = img[:, :, :3].sum(axis=2) + img[:, :, 3] > 0  # (every painted texel has its alpha set)
    out = img.copy()
    for _ in range(rounds):
        acc = np.zeros_like(out)
        cnt = np.zeros(filled.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh = np.roll(np.roll(out, dy, 0), dx, 1)
            f = np.roll(np.roll(filled, dy, 0), dx, 1)
            acc[f] += sh[f]
            cnt[f] += 1
        grow = (~filled) & (cnt > 0)
        out[grow] = acc[grow] / cnt[grow][:, None]
        filled = filled | grow
    return out


if __name__ == "__main__":
    main()
