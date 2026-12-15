"""
Blender 5.3 script to generate 8 cute Ludo-pin style 3D character models + wooden die.
Exports individual .glb files into public/models/ and renders a studio preview sheet.
"""

import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

PROJECT_DIR = r"e:\AntiGravity\Ludo-app"
MODELS_DIR = os.path.join(PROJECT_DIR, "public", "models")
BLENDER_DIR = os.path.join(PROJECT_DIR, "assets", "blender")
RENDER_PATH = os.path.join(PROJECT_DIR, "assets", "blender", "pins_preview.png")

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(BLENDER_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(hex_str, alpha=1.0):
    hex_str = hex_str.lstrip("#")
    r = srgb_to_linear(int(hex_str[0:2], 16) / 255.0)
    g = srgb_to_linear(int(hex_str[2:4], 16) / 255.0)
    b = srgb_to_linear(int(hex_str[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def make_mat(name, hex_color, roughness=0.38, metallic=0.0, coat=0.18, alpha=1.0, emission=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    rgba = hex_to_rgba(hex_color, alpha)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = 0.2
    if alpha < 1.0 and "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if emission > 0.0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = rgba
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


def set_smooth(obj):
    if obj.type == "MESH" and obj.data:
        for p in obj.data.polygons:
            p.use_smooth = True


def add_sphere(name, radius, loc, scale=(1, 1, 1), rot=(0, 0, 0), mat=None, segs=28, rings=18):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_cone(name, r1, r2, depth, loc, scale=(1, 1, 1), rot=(0, 0, 0), mat=None, verts=28):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_cylinder(name, radius, depth, loc, scale=(1, 1, 1), rot=(0, 0, 0), mat=None, verts=28):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_torus(name, major_r, minor_r, loc, scale=(1, 1, 1), rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=32, minor_segments=14,
        major_radius=major_r, minor_radius=minor_r,
        location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_lathe_mesh(name, profile_rz, segments=36, mat=None):
    """Create a smooth revolved mesh (like a wooden turned Ludo pawn) from (radius, z) points."""
    mesh = bpy.data.meshes.new(name + "_mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()

    rings = []
    for r, z in profile_rz:
        if r <= 0.0005:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for i in range(segments):
                ang = (2.0 * math.pi * i) / segments
                ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
            rings.append(ring)

    for ri in range(len(rings) - 1):
        rA = rings[ri]
        rB = rings[ri + 1]
        if len(rA) == 1 and len(rB) > 1:
            for i in range(segments):
                bm.faces.new((rA[0], rB[(i + 1) % segments], rB[i]))
        elif len(rA) > 1 and len(rB) == 1:
            for i in range(segments):
                bm.faces.new((rA[i], rA[(i + 1) % segments], rB[0]))
        elif len(rA) > 1 and len(rB) > 1:
            for i in range(segments):
                ni = (i + 1) % segments
                bm.faces.new((rA[i], rA[ni], rB[ni], rB[i]))

    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def create_ludo_pin_base(prefix, body_mat, team_mat, wood_rim_mat, ghost_skirt=False):
    """
    Classic wooden/toy Ludo pawn silhouette:
    - Rounded pedestal base (z: 0.0 -> 0.17) with team-colored identification ring
    - Tapered cute pawn body (z: 0.16 -> 0.78)
    Head sits cleanly around z = 0.96 -> 1.48 so total height ~ 1.55 - 1.75 units, base diameter ~ 0.80.
    """
    parts = []

    # Bottom wooden pedestal foot (sits flush on z=0)
    pedestal_profile = [
        (0.0, 0.0),
        (0.36, 0.0),
        (0.40, 0.025),
        (0.41, 0.07),
        (0.38, 0.115),
        (0.33, 0.14),
        (0.0, 0.14),
    ]
    pedestal = add_lathe_mesh(f"{prefix}_pedestal", pedestal_profile, segments=36, mat=wood_rim_mat)
    parts.append(pedestal)

    # Team color ring (material name 'PlayerColorRing' is dynamically tinted per player in Three.js!)
    ring = add_torus(f"{prefix}_team_ring", 0.34, 0.055, (0, 0, 0.135), scale=(1, 1, 0.85), mat=team_mat)
    parts.append(ring)

    if ghost_skirt:
        # Wavy floating ghost pin body sitting above pedestal
        skirt_profile = [
            (0.0, 0.16),
            (0.30, 0.17),
            (0.33, 0.28),
            (0.31, 0.48),
            (0.27, 0.68),
            (0.24, 0.82),
            (0.0, 0.85),
        ]
        body = add_lathe_mesh(f"{prefix}_body", skirt_profile, segments=40, mat=body_mat)
        # Add gentle ghost wave around lower hem
        for v in body.data.vertices:
            if 0.15 < v.co.z < 0.42:
                ang = math.atan2(v.co.y, v.co.x)
                wave = math.sin(ang * 7.0) * 0.032 * (1.0 - (v.co.z - 0.16) / 0.28)
                v.co.z += wave
                v.co.x *= 1.0 + wave * 0.4
                v.co.y *= 1.0 + wave * 0.4
        body.data.update()
        parts.append(body)
    else:
        # Classic turned Ludo pawn waist + plump torso
        pawn_profile = [
            (0.0, 0.13),
            (0.31, 0.14),
            (0.33, 0.22),
            (0.28, 0.38),
            (0.22, 0.56),
            (0.18, 0.72),
            (0.21, 0.80),
            (0.0, 0.82),
        ]
        body = add_lathe_mesh(f"{prefix}_body", pawn_profile, segments=36, mat=body_mat)
        parts.append(body)

    return parts


def add_cute_eyes(prefix, y_front, z_eye, x_off=0.135, eye_r=0.058, dark_mat=None, white_mat=None, cheek_mat=None, cheek_z_off=-0.075, cheek_x_off=0.21):
    parts = []
    for side, sgn in (("L", -1), ("R", 1)):
        # Main glossy eye sphere
        e = add_sphere(
            f"{prefix}_eye_{side}", eye_r,
            (sgn * x_off, y_front, z_eye),
            scale=(0.95, 0.62, 1.08),
            mat=dark_mat, segs=20, rings=14
        )
        parts.append(e)
        # Cute bright specular highlight dot
        h = add_sphere(
            f"{prefix}_eye_hi_{side}", eye_r * 0.36,
            (sgn * x_off - 0.018, y_front - eye_r * 0.52, z_eye + eye_r * 0.34),
            scale=(1, 0.6, 1),
            mat=white_mat, segs=12, rings=10
        )
        parts.append(h)
        # Rosy blush cheek
        if cheek_mat:
            ch = add_sphere(
                f"{prefix}_cheek_{side}", 0.068,
                (sgn * cheek_x_off, y_front + 0.045, z_eye + cheek_z_off),
                scale=(1.1, 0.45, 0.68),
                rot=(0, 0, sgn * 0.35),
                mat=cheek_mat, segs=16, rings=10
            )
            parts.append(ch)
    return parts


def add_cute_smile(prefix, y_front, z_mouth, dark_mat, width=0.085):
    parts = []
    for sgn in (-1, 1):
        arc = add_torus(
            f"{prefix}_mouth_{'L' if sgn < 0 else 'R'}",
            width * 0.52, 0.014,
            (sgn * width * 0.46, y_front, z_mouth),
            scale=(1.0, 0.55, 0.78),
            rot=(math.radians(90), 0, 0),
            mat=dark_mat
        )
        # Keep only bottom half of torus visually by sinking upper half slightly inside muzzle
        parts.append(arc)
    return parts


def build_character(char_id, mats):
    """
    Build one character pin centered at (0, 0, 0), facing -Y (Three.js +Z after glTF export?
    Wait: glTF exporter converts Blender +Y forward / +Z up -> glTF +Z up->+Y up, -Y forward -> +Z forward!
    Let's face characters toward -Y in Blender so they face +Z in Three.js!).
    """
    parts = []
    dark = mats["dark"]
    white = mats["white"]
    cheek = mats["cheek"]
    pink = mats["pink"]
    gold = mats["gold"]
    red = mats["red"]
    team = mats["team"]
    wood_base = mats["wood_base"]

    if char_id == "dog":
        # Pochi — Cute Shiba Inu Ludo Pin
        fur = mats["shiba_fur"]
        cream = mats["cream"]
        parts += create_ludo_pin_base("dog", fur, team, wood_base)

        # Red bandana collar
        collar = add_torus("dog_collar", 0.205, 0.042, (0, 0, 0.73), scale=(1, 1.05, 0.9), mat=red)
        knot = add_cone("dog_bandana_front", 0.14, 0.015, 0.20, (0, -0.22, 0.64), scale=(1.1, 0.45, 1.0), rot=(math.radians(170), 0, 0), mat=red)
        parts += [collar, knot]

        # Belly patch
        belly = add_sphere("dog_belly", 0.19, (0, -0.15, 0.44), scale=(0.88, 0.55, 1.15), mat=cream)
        parts.append(belly)

        # Head (plump slightly wide Shiba head)
        head = add_sphere("dog_head", 0.37, (0, 0, 1.04), scale=(1.08, 0.96, 0.94), mat=fur)
        parts.append(head)

        # Cream lower cheeks & muzzle
        muzzle = add_sphere("dog_muzzle", 0.19, (0, -0.27, 0.96), scale=(1.22, 0.72, 0.78), mat=cream)
        cheek_fluff_l = add_sphere("dog_fluff_L", 0.17, (-0.21, -0.14, 0.95), scale=(1.0, 0.82, 0.80), mat=cream)
        cheek_fluff_r = add_sphere("dog_fluff_R", 0.17, (0.21, -0.14, 0.95), scale=(1.0, 0.82, 0.80), mat=cream)
        parts += [muzzle, cheek_fluff_l, cheek_fluff_r]

        # Iconic Shiba maro eyebrows
        for sgn in (-1, 1):
            brow = add_sphere(f"dog_brow_{sgn}", 0.045, (sgn * 0.125, -0.31, 1.16), scale=(1.2, 0.5, 0.72), rot=(0, sgn * 0.2, 0), mat=cream)
            parts.append(brow)

        # Pointy Shiba ears
        for sgn in (-1, 1):
            ear = add_cone(f"dog_ear_{sgn}", 0.125, 0.025, 0.25, (sgn * 0.24, -0.02, 1.37), scale=(0.9, 0.55, 1.0), rot=(math.radians(8), sgn * math.radians(-22), sgn * math.radians(-10)), mat=fur)
            ear_in = add_cone(f"dog_ear_in_{sgn}", 0.075, 0.015, 0.17, (sgn * 0.235, -0.055, 1.35), scale=(0.85, 0.45, 1.0), rot=(math.radians(8), sgn * math.radians(-22), sgn * math.radians(-10)), mat=pink)
            parts += [ear, ear_in]

        # Nose & eyes
        nose = add_sphere("dog_nose", 0.048, (0, -0.40, 1.00), scale=(1.2, 0.75, 0.85), mat=dark)
        parts.append(nose)
        parts += add_cute_eyes("dog", -0.345, 1.07, x_off=0.145, eye_r=0.054, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.08, cheek_x_off=0.24)
        # Curled Shiba tail
        tail = add_torus("dog_tail", 0.095, 0.048, (0, 0.27, 0.42), scale=(0.85, 1.0, 1.0), rot=(0, math.radians(90), 0), mat=fur)
        parts.append(tail)

    elif char_id == "cat":
        # Matarou — Fluffy Brown-Grey Tabby & White Hachiware Half-Folded Scottish Fold
        # Modeled closely after user's photo: warm brown-grey tabby hood & stripes, tall snow-white inverted-V blaze,
        # fluffy half-folded ears with dark tips & creamy ear tufts, luminous olive-hazel eyes with dark eyeliner,
        # coral-pink kitten nose, signature caramel-tan beauty spot beside the nose, and delicate whiskers!
        fur_white = mats["white"]
        fur_dark = mats["matarou_dark"]
        fur_warm = mats["matarou_warm"]
        fur_stripe = mats["matarou_stripe"]
        ear_tuft_mat = mats["matarou_ear_tuft"]
        eye_hazel = mats["matarou_eye_hazel"]
        nose_pink = mats["matarou_nose"]
        spot_tan = mats["matarou_spot"]
        whisker_mat = mats["matarou_whisker"]
        parts += create_ludo_pin_base("cat", fur_white, team, wood_base)

        # Warm brown-grey tabby saddle patch wrapping across the back & flanks of the fluffy white pin body
        saddle_back = add_sphere("cat_saddle_back", 0.245, (0, 0.085, 0.43), scale=(1.02, 0.88, 1.18), mat=fur_dark, segs=26, rings=18)
        saddle_l = add_sphere("cat_saddle_L", 0.175, (-0.13, 0.01, 0.39), scale=(0.82, 0.92, 1.15), mat=fur_dark, segs=20, rings=14)
        saddle_r = add_sphere("cat_saddle_R", 0.175, (0.13, 0.01, 0.39), scale=(0.82, 0.92, 1.15), mat=fur_dark, segs=20, rings=14)
        chest_fluff = add_sphere("cat_chest_fluff", 0.195, (0, -0.155, 0.49), scale=(0.95, 0.62, 1.05), mat=fur_white, segs=24, rings=16)
        parts += [saddle_back, saddle_l, saddle_r, chest_fluff]

        # Red collar + golden bell (Matarou's signature accessory!)
        collar = add_torus("cat_collar", 0.205, 0.036, (0, 0, 0.73), scale=(1, 1.02, 0.9), mat=red)
        bell = add_sphere("cat_bell", 0.066, (0, -0.245, 0.68), mat=gold)
        parts += [collar, bell]

        # Wide, soft, fluffy round kitten head (snow-white base for muzzle, chin, lower cheeks & center blaze!)
        head = add_sphere("cat_head", 0.392, (0, 0, 1.045), scale=(1.14, 0.98, 0.91), mat=fur_white, segs=36, rings=24)
        parts.append(head)

        # Brown-grey tabby cap & side temple fur framing a smooth snow-white inverted-V Hachiware blaze!
        cap_back = add_sphere("cat_cap_back", 0.386, (0, 0.045, 1.085), scale=(1.12, 0.96, 0.90), mat=fur_dark, segs=32, rings=20)
        parts.append(cap_back)
        for sgn in (-1, 1):
            lobe_top = add_sphere(
                f"cat_hachi_top_{sgn}", 0.262,
                (sgn * 0.205, -0.072, 1.195),
                scale=(1.04, 1.08, 0.80),
                rot=(math.radians(16), sgn * math.radians(24), sgn * math.radians(-26)),
                mat=fur_dark, segs=26, rings=18
            )
            lobe_eye = add_sphere(
                f"cat_hachi_eye_{sgn}", 0.220,
                (sgn * 0.250, -0.128, 1.082),
                scale=(0.88, 0.96, 0.76),
                rot=(math.radians(10), sgn * math.radians(16), sgn * math.radians(-28)),
                mat=fur_dark, segs=24, rings=16
            )
            # Soft warm sandy-taupe tabby highlights along temples & cheeks (smoothly blended into the brown-grey coat!)
            warm_brow = add_sphere(
                f"cat_warm_brow_{sgn}", 0.145,
                (sgn * 0.235, -0.185, 1.185),
                scale=(0.95, 0.60, 0.62),
                rot=(math.radians(18), sgn * math.radians(22), sgn * math.radians(-22)),
                mat=fur_warm, segs=18, rings=12
            )
            warm_cheek_fluff = add_sphere(
                f"cat_warm_cheek_{sgn}", 0.140,
                (sgn * 0.352, -0.068, 1.015),
                scale=(0.80, 0.84, 0.76),
                rot=(0, sgn * math.radians(14), 0),
                mat=fur_warm, segs=18, rings=12
            )
            # Smooth flush dark tabby temple stripes nestled cleanly on the brow curve!
            stripe1 = add_sphere(
                f"cat_tabby_s1_{sgn}", 0.068,
                (sgn * 0.210, -0.212, 1.242),
                scale=(0.38, 0.42, 1.22),
                rot=(math.radians(34), sgn * math.radians(-24), sgn * math.radians(-22)),
                mat=fur_stripe, segs=16, rings=10
            )
            stripe2 = add_sphere(
                f"cat_tabby_s2_{sgn}", 0.064,
                (sgn * 0.285, -0.175, 1.205),
                scale=(0.36, 0.42, 1.18),
                rot=(math.radians(26), sgn * math.radians(-36), sgn * math.radians(-26)),
                mat=fur_stripe, segs=16, rings=10
            )
            parts += [lobe_top, lobe_eye, warm_brow, warm_cheek_fluff, stripe1, stripe2]

        # Plump snow-white kitten muzzle pads & fluffy chin/cheeks
        for sgn in (-1, 1):
            pad = add_sphere(f"cat_pad_{sgn}", 0.098, (sgn * 0.076, -0.348, 0.952), scale=(1.18, 0.76, 0.84), mat=fur_white)
            cheek_fluff = add_sphere(f"cat_cheek_fluff_{sgn}", 0.172, (sgn * 0.235, -0.178, 0.942), scale=(1.10, 0.80, 0.74), mat=fur_white)
            parts += [pad, cheek_fluff]
        chin = add_sphere("cat_chin", 0.088, (0, -0.335, 0.895), scale=(1.35, 0.75, 0.72), mat=fur_white, segs=18, rings=12)
        parts.append(chin)

        # Signature HALF-FOLDED Scottish Fold ears (半折れ耳: clear upright base rising above skull + forward-folded upper half!)
        for sgn in (-1, 1):
            ear_base = add_cone(
                f"cat_ear_base_{sgn}", 0.132, 0.088, 0.185,
                (sgn * 0.258, -0.005, 1.385),
                scale=(1.04, 0.68, 1.0),
                rot=(math.radians(6), sgn * math.radians(22), sgn * math.radians(-10)),
                mat=fur_dark, verts=22
            )
            # Soft warm-cream fluffy ear tuft peeking from inside the lower upright ear opening!
            ear_tuft = add_sphere(
                f"cat_ear_tuft_{sgn}", 0.068,
                (sgn * 0.272, -0.056, 1.382),
                scale=(0.94, 0.42, 0.78),
                rot=(math.radians(14), sgn * math.radians(20), 0),
                mat=ear_tuft_mat, segs=16, rings=10
            )
            # Upper half bends & folds cleanly forward-downward halfway up (unmistakable 半折れ silhouette!)
            ear_fold = add_cone(
                f"cat_ear_fold_{sgn}", 0.104, 0.028, 0.172,
                (sgn * 0.308, -0.086, 1.442),
                scale=(1.06, 0.54, 1.0),
                rot=(math.radians(78), sgn * math.radians(28), sgn * math.radians(-20)),
                mat=fur_stripe, verts=20
            )
            ear_tip = add_sphere(
                f"cat_ear_tip_{sgn}", 0.045,
                (sgn * 0.338, -0.150, 1.404),
                scale=(0.96, 0.64, 0.76),
                mat=fur_warm, segs=14, rings=10
            )
            parts += [ear_base, ear_tuft, ear_fold, ear_tip]

        # Cute coral-pink triangular kitten nose + signature caramel-tan beauty spot flush beside the nose!
        nose = add_sphere("cat_nose", 0.042, (0, -0.415, 0.992), scale=(1.24, 0.64, 0.84), mat=nose_pink, segs=18, rings=12)
        beauty_spot = add_sphere("cat_beauty_spot", 0.032, (0.048, -0.416, 0.966), scale=(1.18, 0.30, 0.76), mat=spot_tan, segs=16, rings=10)
        mouth = add_sphere("cat_mouth", 0.022, (0, -0.405, 0.950), scale=(1.45, 0.45, 0.48), mat=nose_pink, segs=14, rings=10)
        parts += [nose, beauty_spot, mouth]

        # Big soulful luminous OLIVE-HAZEL Scottish Fold kitten eyes with dark eyeliner rim + glossy pupils + flush catchlights!
        for side, sgn in (("L", -1), ("R", 1)):
            eyeliner = add_sphere(
                f"cat_eyeliner_{side}", 0.078,
                (sgn * 0.152, -0.342, 1.052),
                scale=(1.02, 0.56, 1.06),
                mat=fur_stripe, segs=22, rings=14
            )
            iris = add_sphere(
                f"cat_iris_{side}", 0.070,
                (sgn * 0.152, -0.354, 1.052),
                scale=(0.98, 0.56, 1.03),
                mat=eye_hazel, segs=22, rings=14
            )
            pupil = add_sphere(
                f"cat_pupil_{side}", 0.045,
                (sgn * 0.152, -0.376, 1.052),
                scale=(0.92, 0.50, 1.04),
                mat=dark, segs=18, rings=12
            )
            hi1 = add_sphere(
                f"cat_eye_hi1_{side}", 0.019,
                (sgn * 0.152 - 0.017, -0.394, 1.074),
                scale=(0.95, 0.42, 0.95),
                mat=white, segs=12, rings=10
            )
            hi2 = add_sphere(
                f"cat_eye_hi2_{side}", 0.010,
                (sgn * 0.152 + 0.016, -0.393, 1.034),
                scale=(0.95, 0.42, 0.95),
                mat=white, segs=10, rings=8
            )
            parts += [eyeliner, iris, pupil, hi1, hi2]

        # Delicate sleek kitten whiskers (3 per cheek, sweeping cleanly out past the fluffy cheeks!)
        for sgn in (-1, 1):
            for wi, (dz, ang) in enumerate(((0.025, 0.14), (-0.005, 0.00), (-0.036, -0.14))):
                wh = add_cylinder(
                    f"cat_whisker_{sgn}_{wi}", 0.0085, 0.19,
                    (sgn * 0.352, -0.268, 0.956 + dz),
                    rot=(0, math.radians(90) + sgn * ang, sgn * math.radians(16)),
                    mat=whisker_mat, verts=12
                )
                parts.append(wh)

        # Fluffy warm brown-charcoal kitten tail peeking out behind!
        tail = add_cylinder(
            "cat_tail", 0.056, 0.32,
            (0, 0.30, 0.30),
            scale=(1.05, 1.05, 1.0),
            rot=(math.radians(-58), 0, 0),
            mat=fur_dark, verts=16
        )
        tail_tip = add_sphere("cat_tail_tip", 0.062, (0, 0.43, 0.39), mat=fur_stripe, segs=16, rings=12)
        parts += [tail, tail_tip]

    elif char_id == "rabbit":
        # Mochi — Cute Lop/Perky Bunny Ludo Pin
        fur = mats["white"]
        parts += create_ludo_pin_base("rabbit", fur, team, wood_base)

        # Pastel pink ribbon bow
        for sgn in (-1, 1):
            bow = add_sphere(f"rabbit_bow_{sgn}", 0.068, (sgn * 0.075, -0.21, 0.71), scale=(1.2, 0.55, 0.78), rot=(0, 0, sgn * -0.2), mat=pink)
            parts.append(bow)
        bow_c = add_sphere("rabbit_bow_c", 0.038, (0, -0.225, 0.71), mat=red)
        parts.append(bow_c)

        # Round fluffy head
        head = add_sphere("rabbit_head", 0.36, (0, 0, 1.03), scale=(1.04, 0.95, 0.94), mat=fur)
        parts.append(head)

        # Left ear tall & perky, right ear adorably tilted!
        ear_l = add_sphere("rabbit_ear_L", 0.105, (-0.15, 0.0, 1.54), scale=(0.85, 0.55, 2.35), rot=(math.radians(5), math.radians(-10), 0), mat=fur)
        ear_l_in = add_sphere("rabbit_ear_L_in", 0.065, (-0.15, -0.04, 1.53), scale=(0.75, 0.32, 1.95), rot=(math.radians(5), math.radians(-10), 0), mat=pink)

        ear_r = add_sphere("rabbit_ear_R", 0.105, (0.21, -0.02, 1.49), scale=(0.85, 0.55, 2.20), rot=(math.radians(15), math.radians(28), 0), mat=fur)
        ear_r_in = add_sphere("rabbit_ear_R_in", 0.065, (0.21, -0.055, 1.47), scale=(0.75, 0.32, 1.85), rot=(math.radians(15), math.radians(28), 0), mat=pink)
        parts += [ear_l, ear_l_in, ear_r, ear_r_in]

        # Cute pink nose + eyes
        nose = add_sphere("rabbit_nose", 0.038, (0, -0.355, 0.99), scale=(1.15, 0.7, 0.85), mat=pink)
        parts.append(nose)
        parts += add_cute_eyes("rabbit", -0.33, 1.05, x_off=0.14, eye_r=0.056, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.075, cheek_x_off=0.23)

        # Cotton ball tail
        tail = add_sphere("rabbit_tail", 0.115, (0, 0.29, 0.32), mat=fur)
        parts.append(tail)

    elif char_id == "frog":
        # Kero — Cute Frog Ludo Pin
        green = mats["frog_green"]
        belly_m = mats["frog_belly"]
        leaf_m = mats["leaf_green"]
        parts += create_ludo_pin_base("frog", green, team, wood_base)

        # Soft mint belly
        belly = add_sphere("frog_belly", 0.20, (0, -0.15, 0.44), scale=(0.94, 0.55, 1.15), mat=belly_m)
        parts.append(belly)

        # Wide cute frog head
        head = add_sphere("frog_head", 0.37, (0, 0, 1.00), scale=(1.14, 0.96, 0.82), mat=green)
        parts.append(head)

        # Pop-up round eye bumps on top!
        for sgn in (-1, 1):
            bump = add_sphere(f"frog_eyebump_{sgn}", 0.145, (sgn * 0.20, -0.06, 1.26), mat=green)
            parts.append(bump)
        parts += add_cute_eyes("frog", -0.185, 1.27, x_off=0.20, eye_r=0.068, dark_mat=dark, white_mat=white, cheek_mat=None)

        # Rosy frog cheeks on main face
        for sgn in (-1, 1):
            ch = add_sphere(f"frog_cheek_{sgn}", 0.075, (sgn * 0.27, -0.29, 0.98), scale=(1.1, 0.48, 0.65), rot=(0, 0, sgn * 0.4), mat=cheek)
            parts.append(ch)

        # Wide cheerful smile arc cleanly conforming to the front of the frog's face
        smile_pts = 15
        for si in range(smile_pts):
            t = -1.0 + 2.0 * (si / (smile_pts - 1))
            sx = t * 0.175
            sz = 0.945 + (t * t) * 0.052
            sy = -0.352 + (t * t) * 0.048
            dot = add_sphere(f"frog_smile_{si}", 0.019, (sx, sy, sz), scale=(1.15, 0.65, 0.9), mat=dark, segs=12, rings=8)
            parts.append(dot)

        # Tiny sprout leaf on top of head
        stem = add_cylinder("frog_stem", 0.016, 0.12, (0, 0, 1.34), mat=leaf_m)
        leaf = add_sphere("frog_leaf", 0.085, (0.06, -0.02, 1.42), scale=(1.35, 0.72, 0.32), rot=(0, math.radians(-25), math.radians(15)), mat=leaf_m)
        parts += [stem, leaf]

    elif char_id == "ghost":
        # Fuwari — Cute Playful Ghost Ludo Pin
        ghost_w = mats["ghost_white"]
        wisp_m = mats["wisp_purple"]
        parts += create_ludo_pin_base("ghost", ghost_w, team, wood_base, ghost_skirt=True)

        # Seamless rounded dome head merged with wavy ghost body
        head = add_sphere("ghost_head", 0.35, (0, 0, 0.98), scale=(1.02, 0.98, 1.05), mat=ghost_w)
        parts.append(head)

        # Tiny stubby arms
        for sgn in (-1, 1):
            arm = add_sphere(f"ghost_arm_{sgn}", 0.095, (sgn * 0.32, -0.06, 0.76), scale=(1.3, 0.75, 0.72), rot=(0, sgn * math.radians(-22), sgn * math.radians(18)), mat=ghost_w)
            parts.append(arm)

        # Cute eyes & cheeky pink tongue
        parts += add_cute_eyes("ghost", -0.325, 1.03, x_off=0.135, eye_r=0.058, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.075, cheek_x_off=0.22)
        tongue = add_sphere("ghost_tongue", 0.058, (0.04, -0.34, 0.92), scale=(0.88, 0.55, 1.15), rot=(math.radians(-18), 0, 0), mat=pink)
        parts.append(tongue)

        # Floating pastel ghost wisp beside head
        wisp_b = add_sphere("ghost_wisp", 0.085, (0.37, 0.02, 1.34), scale=(0.95, 0.95, 1.15), mat=wisp_m)
        wisp_tip = add_cone("ghost_wisp_tip", 0.072, 0.008, 0.14, (0.38, 0.02, 1.44), rot=(0, math.radians(-15), 0), mat=wisp_m)
        parts += [wisp_b, wisp_tip]

    elif char_id == "bear":
        # Kumao — Honey Bear Ludo Pin
        fur = mats["bear_fur"]
        cream = mats["cream"]
        leaf_m = mats["leaf_green"]
        parts += create_ludo_pin_base("bear", fur, team, wood_base)

        # Green bow tie
        for sgn in (-1, 1):
            bow = add_cone(f"bear_bow_{sgn}", 0.065, 0.015, 0.11, (sgn * 0.065, -0.21, 0.71), scale=(1.0, 0.5, 0.9), rot=(0, sgn * math.radians(90), 0), mat=leaf_m)
            parts.append(bow)
        bow_c = add_sphere("bear_bow_c", 0.036, (0, -0.215, 0.71), mat=leaf_m)
        parts.append(bow_c)

        # Round bear head
        head = add_sphere("bear_head", 0.37, (0, 0, 1.04), scale=(1.06, 0.97, 0.95), mat=fur)
        muzzle = add_sphere("bear_muzzle", 0.15, (0, -0.30, 0.97), scale=(1.18, 0.65, 0.82), mat=cream)
        nose = add_sphere("bear_nose", 0.048, (0, -0.39, 1.01), scale=(1.2, 0.75, 0.82), mat=dark)
        parts += [head, muzzle, nose]

        # Round teddy ears
        for sgn in (-1, 1):
            ear = add_sphere(f"bear_ear_{sgn}", 0.125, (sgn * 0.27, 0.0, 1.32), scale=(1.0, 0.65, 1.0), mat=fur)
            ear_in = add_sphere(f"bear_ear_in_{sgn}", 0.075, (sgn * 0.27, -0.045, 1.32), scale=(1.0, 0.45, 1.0), mat=cream)
            parts += [ear, ear_in]

        parts += add_cute_eyes("bear", -0.34, 1.08, x_off=0.14, eye_r=0.052, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.08, cheek_x_off=0.24)

    elif char_id == "shimaenaga":
        # Shimae — Hokkaido Shima-enaga ("Snow Fairy") Ludo Pin!
        # Iconic pure snow-white mochi head, glossy bead eyes & tiny black beak (• ▲ •),
        # dusty-rose & charcoal-black layered wings, and signature slender long tail!
        snow = mats["shima_white"]
        wing_dark = mats["shima_wing"]
        wing_rose = mats["shima_rose"]
        beak_dark = mats["shima_beak"]
        blush = mats["shima_cheek"]
        parts += create_ludo_pin_base("shima", snow, team, wood_base)

        # Plump fluffy snow-white round chest/belly
        belly = add_sphere("shima_belly", 0.30, (0, -0.02, 0.56), scale=(1.04, 0.98, 1.02), mat=snow, segs=28, rings=20)
        parts.append(belly)

        # Wide, soft mochi-snowball head (pure snowy white!)
        head = add_sphere("shima_head", 0.382, (0, 0, 1.04), scale=(1.10, 0.97, 0.94), mat=snow, segs=36, rings=24)
        parts.append(head)

        # Delicate fluffy crown snow-tuft
        tuft1 = add_sphere("shima_tuft1", 0.044, (-0.018, 0.01, 1.39), scale=(0.85, 0.78, 1.22), rot=(0, math.radians(-14), 0), mat=snow)
        tuft2 = add_sphere("shima_tuft2", 0.036, (0.032, 0.015, 1.38), scale=(0.82, 0.75, 1.15), rot=(0, math.radians(18), 0), mat=snow)
        parts += [tuft1, tuft2]

        # Back mantle subtle dusty-rose/charcoal patch (authentic Hokkaido Shima-enaga upper back!)
        mantle = add_sphere("shima_mantle", 0.24, (0, 0.14, 0.68), scale=(1.02, 0.68, 0.95), mat=wing_rose)
        parts.append(mantle)

        # Layered folded wings on both sides (dusty-rose shoulder + sleek charcoal primary + crisp white bar)
        for sgn in (-1, 1):
            shldr = add_sphere(
                f"shima_shldr_{sgn}", 0.115, (sgn * 0.28, 0.045, 0.65),
                scale=(0.54, 0.96, 1.08), rot=(math.radians(12), sgn * math.radians(-16), sgn * math.radians(10)),
                mat=wing_rose,
            )
            wing = add_sphere(
                f"shima_wing_{sgn}", 0.13, (sgn * 0.295, 0.095, 0.54),
                scale=(0.48, 1.05, 1.32), rot=(math.radians(24), sgn * math.radians(-14), sgn * math.radians(14)),
                mat=wing_dark,
            )
            wbar = add_sphere(
                f"shima_wbar_{sgn}", 0.058, (sgn * 0.322, 0.085, 0.585),
                scale=(0.42, 1.08, 0.58), rot=(math.radians(20), sgn * math.radians(-12), sgn * math.radians(14)),
                mat=snow,
            )
            parts += [shldr, wing, wbar]

        # Signature long slender dark tail with snow-white outer feather edges ("エナガ"!)
        tail_main = add_cone(
            "shima_tail_main", 0.052, 0.028, 0.54, (0, 0.41, 0.68),
            scale=(1.15, 0.48, 1.0), rot=(math.radians(52), 0, 0), mat=wing_dark,
        )
        parts.append(tail_main)
        for sgn in (-1, 1):
            tail_edge = add_cone(
                f"shima_tail_edge_{sgn}", 0.022, 0.013, 0.48, (sgn * 0.044, 0.395, 0.675),
                scale=(0.82, 0.46, 1.0), rot=(math.radians(52), sgn * math.radians(-4), 0), mat=snow,
            )
            parts.append(tail_edge)

        # Tiny petite glossy black triangular beak right between the eyes
        beak = add_cone(
            "shima_beak", 0.044, 0.005, 0.088, (0, -0.378, 1.005),
            scale=(1.08, 0.72, 0.88), rot=(math.radians(-86), 0, 0), mat=beak_dark,
        )
        parts.append(beak)

        # Wide-set shiny jet-black bead eyes + flush white catchlights + delicate snow-blush cheeks!
        for sgn in (-1, 1):
            eye = add_sphere(f"shima_eye_{sgn}", 0.050, (sgn * 0.146, -0.346, 1.032), scale=(0.98, 0.72, 1.04), mat=beak_dark, segs=20, rings=14)
            hl1 = add_sphere(f"shima_hl1_{sgn}", 0.017, (sgn * 0.146 - 0.015, -0.376, 1.049), scale=(0.95, 0.42, 0.95), mat=white, segs=12, rings=8)
            hl2 = add_sphere(f"shima_hl2_{sgn}", 0.009, (sgn * 0.146 + 0.014, -0.376, 1.017), scale=(0.95, 0.42, 0.95), mat=white, segs=10, rings=6)
            chk = add_sphere(f"shima_cheek_{sgn}", 0.056, (sgn * 0.228, -0.305, 0.952), scale=(1.18, 0.42, 0.78), mat=blush, segs=18, rings=12)
            parts += [eye, hl1, hl2, chk]

    elif char_id == "panda":
        # Panda — Warm Minimalist Kawaii Picture-Book Panda (modeled closely after user's reference!)
        ivory = mats["panda_ivory"]
        brown = mats["panda_brown"]
        eye_dark = mats["panda_eye_dark"]
        peach_cheek = mats["panda_cheek"]
        parts += create_ludo_pin_base("panda", ivory, team, wood_base)

        # Warm olive-brown shoulder band around pawn body
        band = add_torus("panda_band", 0.225, 0.058, (0, 0, 0.60), scale=(1.0, 1.0, 1.25), mat=brown)
        parts.append(band)

        # Smooth, wide, gentle chubby oval ivory head (clean illustration silhouette!)
        head = add_sphere("panda_head", 0.375, (0, 0, 1.04), scale=(1.13, 0.96, 0.92), mat=ivory, segs=36, rings=24)
        parts.append(head)

        # Generous big round warm olive-brown ears perched high on both sides
        for sgn in (-1, 1):
            ear = add_sphere(
                f"panda_ear_{sgn}", 0.148,
                (sgn * 0.285, 0.01, 1.325),
                scale=(1.0, 0.60, 1.0),
                mat=brown, segs=24, rings=16
            )
            parts.append(ear)

        # Signature tilted oval eye patches + gentle dark vertical-oval eyes + soft circular peach cheeks!
        # Eye patch & dark eye sit cleanly IN FRONT of the peach cheek so pink NEVER overlaps the eye!
        for side, sgn in (("L", -1), ("R", 1)):
            # Tilted oval eye patch: top leans inward toward nose bridge, bottom leans outward toward cheek!
            patch = add_sphere(
                f"panda_patch_{side}", 0.114,
                (sgn * 0.165, -0.324, 1.050),
                scale=(0.82, 0.38, 1.15),
                rot=(math.radians(6), -sgn * math.radians(32), sgn * math.radians(16)),
                mat=brown, segs=26, rings=18
            )
            # Calm, cozy vertical-oval dark eye nestled slightly inward inside the patch (no harsh white dots!)
            eye = add_sphere(
                f"panda_eye_{side}", 0.053,
                (sgn * 0.145, -0.356, 1.057),
                scale=(0.66, 0.45, 1.12),
                rot=(0, -sgn * math.radians(10), sgn * math.radians(14)),
                mat=eye_dark, segs=22, rings=14
            )
            # Soft circular pastel-peach blush cheek tucked cleanly BELOW & BEHIND the eye patch!
            ch = add_sphere(
                f"panda_cheek_{side}", 0.064,
                (sgn * 0.256, -0.264, 0.928),
                scale=(1.02, 0.24, 0.88),
                rot=(0, 0, sgn * math.radians(38)),
                mat=peach_cheek, segs=18, rings=12
            )
            parts += [patch, eye, ch]

        # Cute rounded inverted-triangle nose + short vertical stem + crisp "ω" smile!
        nose = add_sphere(
            "panda_nose", 0.048,
            (0, -0.364, 0.985),
            scale=(1.26, 0.56, 0.80),
            mat=brown, segs=20, rings=14
        )
        nose_stem = add_cylinder(
            "panda_nose_stem", 0.014, 0.062,
            (0, -0.364, 0.950),
            scale=(1.0, 0.65, 1.0),
            mat=brown, verts=14
        )
        parts += [nose, nose_stem]

        # Crisp silky-smooth "ω" smile curve conforming neatly to the front ivory face
        for sgn in (-1, 1):
            for si in range(15):
                u = si / 14.0
                # Dip gently from center (0, 0.922) down to bottom of U (0.046, 0.908) then curl up to (0.092, 0.934)
                mx = sgn * (u * 0.092)
                mz = 0.922 - math.sin(u * math.pi) * 0.016 + (u * u) * 0.014
                my = -0.364 + (mx * mx) * 1.15
                bead = add_sphere(
                    f"panda_mouth_{sgn}_{si}", 0.0155,
                    (mx, my, mz),
                    scale=(1.0, 0.58, 1.0),
                    mat=brown, segs=12, rings=8
                )
                parts.append(bead)

    elif char_id == "sheep":
        # Meeteru — Kawaii Cloud-Wool Sheep modeled after user's reference illustration!
        # Fluffy creamy-white cloud wool hood & body, sweet pale-ivory face framed by scalloped wool bangs,
        # big golden-butterscotch curled spiral horns, white+pastel-pink horizontal ears right under horns,
        # warm dark-brown eyes + rosy circular cheeks + tiny nose & "ω" smile, and cute dark-brown hooves waving!
        wool = mats["sheep_wool"]
        face_m = mats["sheep_face"]
        horn_m = mats["sheep_horn"]
        horn_groove = mats["sheep_horn_dark"]
        hoof_m = mats["sheep_hoof"]
        ear_pink = mats["sheep_ear_pink"]
        cheek_m = mats["sheep_cheek"]
        parts += create_ludo_pin_base("sheep", wool, team, wood_base)

        # Extra-plump fluffy cloud-wool body puffs ringing the pawn torso (2 lush tiers!)
        for tier_z, tier_r, tier_rad, count in ((0.40, 0.215, 0.165, 8), (0.62, 0.205, 0.160, 8)):
            for i in range(count):
                ang = (2.0 * math.pi * i) / count + (0.39 if tier_z > 0.5 else 0.0)
                puff = add_sphere(
                    f"sheep_bpuff_{int(tier_z*100)}_{i}", tier_rad,
                    (math.cos(ang) * tier_r, math.sin(ang) * tier_r, tier_z),
                    scale=(1.06, 1.04, 0.96), mat=wool, segs=18, rings=12
                )
                parts.append(puff)

        # Cute fluffy little sheep arms with dark-chocolate hooves (right arm adorably raised waving just like the illustration!)
        # Left arm resting cozy on tummy (clearly proud of the belly wool puffs!)
        arm_l = add_sphere("sheep_arm_L", 0.112, (-0.23, -0.26, 0.54), scale=(0.90, 0.84, 1.12), rot=(math.radians(16), math.radians(-18), 0), mat=wool, segs=18, rings=12)
        hoof_l = add_sphere("sheep_hoof_L", 0.072, (-0.185, -0.345, 0.455), scale=(1.05, 0.72, 0.90), rot=(math.radians(14), 0, math.radians(-18)), mat=hoof_m, segs=16, rings=10)
        # Right arm raised up happily waving!
        arm_r = add_sphere("sheep_arm_R", 0.115, (0.27, -0.13, 0.67), scale=(0.88, 0.82, 1.22), rot=(math.radians(-18), math.radians(-38), math.radians(24)), mat=wool, segs=18, rings=12)
        hoof_r = add_sphere("sheep_hoof_R", 0.074, (0.335, -0.185, 0.775), scale=(0.98, 0.72, 1.05), rot=(math.radians(-15), math.radians(-35), math.radians(18)), mat=hoof_m, segs=16, rings=10)
        parts += [arm_l, hoof_l, arm_r, hoof_r]

        # Sweet soft creamy-ivory round oval face peeking out from the fluffy wool cloud
        head = add_sphere("sheep_head", 0.345, (0, -0.04, 1.02), scale=(1.08, 0.94, 0.90), mat=face_m, segs=32, rings=22)
        parts.append(head)

        # Lush scalloped fluffy cloud-wool hood framing the entire head + cute wavy wool bangs on the forehead!
        wool_hood_pts = [
            # Scalloped wavy bangs right across the forehead (3 cute puffs!)
            (0.0, -0.265, 1.245, 0.125),
            (-0.145, -0.235, 1.225, 0.118),
            (0.145, -0.235, 1.225, 0.118),
            # Big fluffy top cloud crown
            (0.0, -0.08, 1.38, 0.195),
            (-0.18, -0.05, 1.34, 0.175),
            (0.18, -0.05, 1.34, 0.175),
            # Fluffy side cheek wool framing the face oval
            (-0.315, -0.05, 1.15, 0.155),
            (0.315, -0.05, 1.15, 0.155),
            (-0.335, -0.04, 0.98, 0.155),
            (0.335, -0.04, 0.98, 0.155),
            (-0.265, -0.08, 0.84, 0.145),
            (0.265, -0.08, 0.84, 0.145),
            # Full fluffy wool back of head
            (0.0, 0.18, 1.24, 0.245),
            (-0.18, 0.18, 1.06, 0.215),
            (0.18, 0.18, 1.06, 0.215),
            (0.0, 0.16, 0.90, 0.210),
        ]
        for ci, (cx, cy, cz, cr) in enumerate(wool_hood_pts):
            parts.append(add_sphere(f"sheep_hood_{ci}", cr, (cx, cy, cz), mat=wool, segs=18, rings=12))

        # Iconic GOLDEN-BUTTERSCOTCH CURLED SPIRAL RAM HORNS sitting right above the ears (well below the top wool crown!)
        for sgn in (-1, 1):
            n_seg = 18
            for hi in range(n_seg):
                u = hi / (n_seg - 1)
                ang = math.radians(118 - u * 330)
                rad_sp = 0.136 * (1.0 - 0.56 * u)
                hx = sgn * (0.352 + math.cos(ang) * rad_sp)
                hz = 1.180 + math.sin(ang) * rad_sp
                hy = -0.108 - u * 0.090
                tube_r = 0.068 * (1.0 - 0.58 * u)
                seg = add_sphere(f"sheep_horn_{sgn}_{hi}", tube_r, (hx, hy, hz), scale=(1.0, 0.84, 1.0), mat=horn_m, segs=14, rings=10)
                parts.append(seg)

            # Cute horizontal white sheep ears with soft pastel-pink inner ear tucked RIGHT UNDER the spiral horns!
            ear = add_sphere(
                f"sheep_ear_{sgn}", 0.132,
                (sgn * 0.438, -0.055, 1.022),
                scale=(1.22, 0.48, 0.54),
                rot=(0, sgn * math.radians(-10), sgn * math.radians(-10)),
                mat=wool, segs=18, rings=12
            )
            ear_in = add_sphere(
                f"sheep_ear_in_{sgn}", 0.090,
                (sgn * 0.438, -0.095, 1.019),
                scale=(1.12, 0.34, 0.42),
                rot=(0, sgn * math.radians(-10), sgn * math.radians(-10)),
                mat=ear_pink, segs=16, rings=10
            )
            parts += [ear, ear_in]

        # Sweet picture-book face: warm dark-chocolate glossy eyes + rosy round cheeks + tiny nose & "ω" smile!
        for side, sgn in (("L", -1), ("R", 1)):
            eye = add_sphere(f"sheep_eye_{side}", 0.052, (sgn * 0.145, -0.348, 1.025), scale=(0.98, 0.62, 1.06), mat=hoof_m, segs=20, rings=14)
            hl = add_sphere(f"sheep_hl_{side}", 0.017, (sgn * 0.145 - 0.015, -0.376, 1.044), scale=(0.95, 0.42, 0.95), mat=white, segs=12, rings=8)
            ch = add_sphere(f"sheep_cheek_{side}", 0.058, (sgn * 0.228, -0.305, 0.952), scale=(1.12, 0.34, 0.84), mat=cheek_m, segs=16, rings=10)
            parts += [eye, hl, ch]

        nose = add_sphere("sheep_nose", 0.028, (0, -0.368, 0.985), scale=(1.22, 0.55, 0.80), mat=hoof_m, segs=16, rings=10)
        nose_stem = add_cylinder("sheep_nose_stem", 0.009, 0.036, (0, -0.366, 0.964), mat=hoof_m, verts=12)
        parts += [nose, nose_stem]
        for sgn in (-1, 1):
            for si in range(11):
                u = si / 10.0
                mx = sgn * (u * 0.064)
                mz = 0.948 - math.sin(u * math.pi) * 0.014 + (u * u) * 0.012
                my = -0.366 + (mx * mx) * 1.15
                parts.append(add_sphere(f"sheep_mouth_{sgn}_{si}", 0.0115, (mx, my, mz), scale=(1.0, 0.55, 1.0), mat=hoof_m, segs=10, rings=6))

        # Cute fluffy cotton-puff tail on the back-right!
        parts.append(add_sphere("sheep_tail", 0.125, (0.04, 0.31, 0.40), mat=wool, segs=16, rings=12))

    elif char_id == "monkey":
        # Ukki — Cheeky Chestnut Monkey Ludo Pin!
        fur = mats["monkey_fur"]
        face_m = mats["monkey_face"]
        scarf_m = mats["chick_yellow"]
        parts += create_ludo_pin_base("monkey", fur, team, wood_base)

        # Warm cream-peach belly patch & cheerful yellow collar
        belly = add_sphere("monkey_belly", 0.19, (0, -0.15, 0.44), scale=(0.88, 0.54, 1.15), mat=face_m)
        collar = add_torus("monkey_collar", 0.205, 0.038, (0, 0, 0.73), mat=scarf_m)
        parts += [belly, collar]

        # Round chestnut-brown head
        head = add_sphere("monkey_head", 0.36, (0, 0, 1.05), scale=(1.04, 0.96, 0.96), mat=fur, segs=30, rings=20)
        parts.append(head)

        # Iconic heart-shaped light-peach monkey face mask (two eye lobes + wide chubby muzzle!)
        for sgn in (-1, 1):
            mask_eye = add_sphere(f"monkey_mask_{sgn}", 0.155, (sgn * 0.115, -0.245, 1.08), scale=(1.02, 0.66, 1.05), mat=face_m, segs=22, rings=16)
            parts.append(mask_eye)
        muzzle = add_sphere("monkey_muzzle", 0.225, (0, -0.275, 0.955), scale=(1.22, 0.72, 0.78), mat=face_m, segs=24, rings=16)
        parts.append(muzzle)

        # Big iconic round sticking-out monkey ears!
        for sgn in (-1, 1):
            ear = add_sphere(f"monkey_ear_{sgn}", 0.142, (sgn * 0.38, -0.01, 1.07), scale=(0.95, 0.45, 1.02), mat=fur, segs=22, rings=14)
            ear_in = add_sphere(f"monkey_ear_in_{sgn}", 0.095, (sgn * 0.38, -0.048, 1.07), scale=(0.88, 0.36, 0.94), mat=face_m, segs=18, rings=12)
            parts += [ear, ear_in]

        # Cheeky hair tuft on top of head!
        tuft1 = add_cone("monkey_tuft1", 0.075, 0.012, 0.20, (0.02, -0.02, 1.44), rot=(math.radians(16), math.radians(-18), 0), mat=fur, verts=16)
        tuft2 = add_cone("monkey_tuft2", 0.055, 0.010, 0.15, (-0.05, -0.01, 1.42), rot=(math.radians(12), math.radians(26), 0), mat=fur, verts=14)
        parts += [tuft1, tuft2]

        # Cute nostrils, playful smile & glossy eyes
        for sgn in (-1, 1):
            nostril = add_sphere(f"monkey_nostril_{sgn}", 0.018, (sgn * 0.028, -0.432, 0.995), scale=(1.0, 0.6, 0.8), mat=dark, segs=12, rings=8)
            parts.append(nostril)
        parts += add_cute_eyes("monkey", -0.345, 1.085, x_off=0.13, eye_r=0.055, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.09, cheek_x_off=0.23)
        parts += add_cute_smile("monkey", -0.415, 0.925, dark, width=0.105)

        # Playful curled monkey tail looping behind!
        tail = add_torus("monkey_tail", 0.145, 0.036, (0, 0.29, 0.48), scale=(0.85, 1.0, 1.15), rot=(0, math.radians(90), math.radians(12)), mat=fur)
        parts.append(tail)

    elif char_id == "mouse":
        # Chuta — Adorable Big-Eared Silver Mouse Ludo Pin!
        fur = mats["mouse_grey"]
        belly_m = mats["cream"]
        cheese_m = mats["chick_yellow"]
        parts += create_ludo_pin_base("mouse", fur, team, wood_base)

        # Soft cream tummy & cute golden bell/cheese collar
        belly = add_sphere("mouse_belly", 0.185, (0, -0.15, 0.44), scale=(0.88, 0.55, 1.15), mat=belly_m)
        collar = add_torus("mouse_collar", 0.20, 0.034, (0, 0, 0.73), mat=cheese_m)
        parts += [belly, collar]

        # Cute gently-pointed round mouse head & dainty snout
        head = add_sphere("mouse_head", 0.345, (0, 0.01, 1.035), scale=(1.04, 1.04, 0.92), mat=fur, segs=30, rings=20)
        snout = add_cone("mouse_snout", 0.185, 0.055, 0.28, (0, -0.30, 0.99), scale=(1.05, 0.85, 0.86), rot=(math.radians(94), 0, 0), mat=fur, verts=24)
        nose = add_sphere("mouse_nose", 0.050, (0, -0.445, 0.995), scale=(1.1, 0.95, 0.95), mat=pink, segs=18, rings=12)
        parts += [head, snout, nose]

        # Signature BIG ROUND pink-lined mouse ears!
        for sgn in (-1, 1):
            ear = add_sphere(
                f"mouse_ear_{sgn}", 0.205,
                (sgn * 0.295, 0.03, 1.335),
                scale=(1.02, 0.36, 1.02),
                rot=(math.radians(12), sgn * math.radians(-14), sgn * math.radians(-18)),
                mat=fur, segs=26, rings=16
            )
            ear_in = add_sphere(
                f"mouse_ear_in_{sgn}", 0.145,
                (sgn * 0.295, -0.018, 1.332),
                scale=(0.95, 0.28, 0.95),
                rot=(math.radians(12), sgn * math.radians(-14), sgn * math.radians(-18)),
                mat=pink, segs=22, rings=14
            )
            parts += [ear, ear_in]

        # Bright glossy button eyes, rosy cheeks & 3 cute whiskers per side!
        parts += add_cute_eyes("mouse", -0.315, 1.07, x_off=0.132, eye_r=0.054, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.075, cheek_x_off=0.225)
        for sgn in (-1, 1):
            for wi, (dz, ang) in enumerate(((0.025, 0.16), (0.0, 0.0), (-0.025, -0.14))):
                wh = add_cylinder(
                    f"mouse_whisker_{sgn}_{wi}", 0.008, 0.165,
                    (sgn * 0.28, -0.33, 0.985 + dz),
                    rot=(0, math.radians(90) + sgn * ang, sgn * math.radians(24)),
                    mat=dark, verts=8
                )
                parts.append(wh)

        # Slender curved cute pink mouse tail behind!
        tail = add_torus("mouse_tail", 0.135, 0.026, (0, 0.28, 0.36), scale=(0.8, 1.0, 1.05), rot=(0, math.radians(90), math.radians(-16)), mat=pink)
        parts.append(tail)

    elif char_id == "eel":
        # Nyoro — Adorable Spotted Garden Eel (Chin-anago) Ludo Pin peeking out of ocean sand!
        eel_white = mats["eel_white"]
        eel_spot = mats["eel_spot"]
        sand_m = mats["sand_mound"]
        eel_eye = mats["dark"]

        # Standard pedestal + PlayerColorRing so team ownership is crystal-clear!
        pedestal_profile = [
            (0.0, 0.0),
            (0.36, 0.0),
            (0.40, 0.025),
            (0.41, 0.07),
            (0.38, 0.115),
            (0.33, 0.14),
            (0.0, 0.14),
        ]
        parts.append(add_lathe_mesh("eel_pedestal", pedestal_profile, segments=36, mat=wood_base))
        parts.append(add_torus("eel_team_ring", 0.34, 0.055, (0, 0, 0.135), scale=(1, 1, 0.85), mat=team))

        # Cute sandy seabed mound right above the team ring that the garden eel peeks out from!
        sand_profile = [
            (0.0, 0.13),
            (0.32, 0.14),
            (0.33, 0.22),
            (0.28, 0.31),
            (0.20, 0.37),
            (0.0, 0.39),
        ]
        parts.append(add_lathe_mesh("eel_sand_mound", sand_profile, segments=32, mat=sand_m))

        # Tall graceful gently-curved spotted garden eel body rising from sand mound to z=1.54!
        eel_profile = [
            (0.0, 0.28),
            (0.175, 0.30),
            (0.172, 0.50),
            (0.168, 0.75),
            (0.166, 1.02),
            (0.174, 1.24),
            (0.188, 1.38),
            (0.170, 1.48),
            (0.115, 1.54),
            (0.0, 1.57),
        ]
        eel_body = add_lathe_mesh("eel_body", eel_profile, segments=36, mat=eel_white)
        # Apply iconic gentle S-curve / curious forward peek tilt!
        for v in eel_body.data.vertices:
            if v.co.z > 0.35:
                u = (v.co.z - 0.35) / 1.22
                # Slight backwards arch mid-neck, then adorable curious peek forward at head!
                y_curve = math.sin(u * math.pi) * 0.065 - (u * u) * 0.14
                v.co.y += y_curve
        eel_body.data.update()
        parts.append(eel_body)

        # Helper to follow the exact eel centerline curve at height z
        def eel_center_y(z_val):
            u = max(0.0, (z_val - 0.35) / 1.22)
            return math.sin(u * math.pi) * 0.065 - (u * u) * 0.14

        # Rounded cute snout extension peeking forward at the top!
        head_cy = eel_center_y(1.38)
        snout = add_sphere("eel_snout", 0.172, (0, head_cy - 0.085, 1.375), scale=(0.98, 1.18, 0.94), mat=eel_white, segs=28, rings=18)
        parts.append(snout)

        # Signature dark charcoal-black polka-dot spots scattered neatly along the white eel body!
        spot_rings = [
            (0.46, 0.172, [0.3, 1.5, 2.7, 3.9, 5.1], 0.028),
            (0.62, 0.170, [0.9, 2.1, 3.3, 4.5, 5.7], 0.030),
            (0.78, 0.168, [0.2, 1.4, 2.5, 3.8, 5.0], 0.029),
            (0.95, 0.167, [0.7, 1.9, 3.1, 4.3, 5.5], 0.030),
            (1.12, 0.170, [0.1, 1.2, 2.4, 3.6, 4.8], 0.027),
            (1.25, 0.176, [0.8, 2.2, 3.9, 5.4], 0.025),
        ]
        sp_idx = 0
        for sz, sr, angs, dot_r in spot_rings:
            cy = eel_center_y(sz)
            for ang in angs:
                sx = math.cos(ang) * (sr - 0.004)
                sy = cy + math.sin(ang) * (sr - 0.004)
                parts.append(add_sphere(f"eel_spot_{sp_idx}", dot_r, (sx, sy, sz), scale=(1.0, 1.0, 0.95), mat=eel_spot, segs=12, rings=8))
                sp_idx += 1

        # Iconic larger dark garden-eel side blotch patch on each flank!
        for sgn in (-1, 1):
            cy_mid = eel_center_y(0.84)
            blotch = add_sphere(
                f"eel_blotch_{sgn}", 0.068,
                (sgn * 0.145, cy_mid - 0.02, 0.84),
                scale=(0.55, 0.92, 1.18), mat=eel_spot, segs=16, rings=10
            )
            gill = add_sphere(
                f"eel_gill_{sgn}", 0.042,
                (sgn * 0.152, eel_center_y(1.18) - 0.015, 1.18),
                scale=(0.55, 0.85, 0.95), mat=eel_spot, segs=14, rings=10
            )
            parts += [blotch, gill]

        # Adorable wide-set round shiny garden-eel eyes + rosy cheeks + tiny surprised "o" mouth!
        for side, sgn in (("L", -1), ("R", 1)):
            eye = add_sphere(
                f"eel_eye_{side}", 0.046,
                (sgn * 0.118, head_cy - 0.195, 1.415),
                scale=(0.95, 0.78, 1.02), mat=eel_eye, segs=18, rings=12
            )
            hi = add_sphere(
                f"eel_eye_hi_{side}", 0.017,
                (sgn * 0.118 - 0.012, head_cy - 0.228, 1.430),
                mat=white, segs=10, rings=8
            )
            ch = add_sphere(
                f"eel_cheek_{side}", 0.044,
                (sgn * 0.148, head_cy - 0.145, 1.345),
                scale=(0.75, 0.55, 0.65), mat=cheek, segs=14, rings=10
            )
            parts += [eye, hi, ch]

        # Cute tiny open "o" surprised garden-eel mouth!
        mouth = add_sphere("eel_mouth", 0.032, (0, head_cy - 0.275, 1.340), scale=(1.05, 0.55, 0.95), mat=pink, segs=16, rings=10)
        mouth_in = add_sphere("eel_mouth_in", 0.020, (0, head_cy - 0.285, 1.340), scale=(0.95, 0.45, 0.85), mat=dark, segs=12, rings=8)
        parts += [mouth, mouth_in]

    elif char_id == "squid":
        # Ikamaru — Adorable Pastel Squid (Ika) Ludo Pin!
        body_m = mats["squid_body"]
        fin_m = mats["squid_fin"]
        parts += create_ludo_pin_base("squid", body_m, team, wood_base)

        # Cute ring of 8 plump wavy squid tentacles peeking around the lower pin skirt!
        for i in range(8):
            ang = (2.0 * math.pi * i) / 8.0
            tx = math.cos(ang) * 0.295
            ty = math.sin(ang) * 0.295
            tent = add_cone(
                f"squid_tent_{i}", 0.068, 0.026, 0.28,
                (tx, ty, 0.30),
                scale=(1.0, 1.0, 1.0),
                rot=(math.sin(ang) * math.radians(32), -math.cos(ang) * math.radians(32), 0),
                mat=fin_m if i % 2 == 0 else body_m, verts=14
            )
            tip = add_sphere(f"squid_tent_tip_{i}", 0.034, (math.cos(ang) * 0.36, math.sin(ang) * 0.36, 0.22), mat=fin_m, segs=10, rings=8)
            parts += [tent, tip]

        # Cute coral ribbon collar around squid neck
        parts.append(add_torus("squid_collar", 0.20, 0.035, (0, 0, 0.72), mat=fin_m))

        # Plump rounded squid head + taller pointed mantle hood!
        head = add_sphere("squid_head", 0.345, (0, 0, 1.04), scale=(1.02, 0.96, 1.08), mat=body_m, segs=30, rings=20)
        hood = add_cone("squid_hood", 0.30, 0.06, 0.42, (0, 0.02, 1.38), scale=(1.0, 0.90, 1.0), mat=body_m, verts=28)
        hood_tip = add_sphere("squid_hood_tip", 0.075, (0, 0.02, 1.56), scale=(1.0, 0.88, 0.85), mat=fin_m, segs=16, rings=12)
        parts += [head, hood, hood_tip]

        # Signature triangular cute squid side fins (enpera!) perched at the top of the mantle!
        for sgn in (-1, 1):
            fin = add_cone(
                f"squid_fin_{sgn}", 0.21, 0.02, 0.30,
                (sgn * 0.25, 0.02, 1.38),
                scale=(1.0, 0.32, 1.0),
                rot=(0, sgn * math.radians(-105), 0),
                mat=fin_m, verts=18
            )
            parts.append(fin)

        # Big sparkling eyes, rosy cheeks & cute round "o" squid mouth!
        parts += add_cute_eyes("squid", -0.33, 1.035, x_off=0.142, eye_r=0.062, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.085, cheek_x_off=0.235)
        mouth = add_sphere("squid_mouth", 0.036, (0, -0.345, 0.94), scale=(1.0, 0.55, 0.95), mat=pink, segs=16, rings=10)
        mouth_in = add_sphere("squid_mouth_in", 0.022, (0, -0.356, 0.94), scale=(0.95, 0.45, 0.85), mat=dark, segs=12, rings=8)
        parts += [mouth, mouth_in]

    elif char_id == "calico":
        # Mike — Adorable Japanese Calico Cat (Mikeneko) Ludo Pin!
        fur_w = mats["white"]
        fur_o = mats["calico_orange"]
        fur_b = mats["calico_black"]
        green_c = mats["leaf_green"]
        parts += create_ludo_pin_base("calico", fur_w, team, wood_base)

        # Classic tri-color body patches (ginger-orange left flank + charcoal-black right/back!)
        p_orange = add_sphere("calico_body_o", 0.19, (-0.12, 0.02, 0.43), scale=(0.88, 0.92, 1.15), mat=fur_o, segs=20, rings=14)
        p_black = add_sphere("calico_body_b", 0.20, (0.11, 0.09, 0.42), scale=(0.92, 0.88, 1.16), mat=fur_b, segs=20, rings=14)
        parts += [p_orange, p_black]

        # Cute leaf-green collar + golden bell!
        collar = add_torus("calico_collar", 0.205, 0.036, (0, 0, 0.73), mat=green_c)
        bell = add_sphere("calico_bell", 0.066, (0, -0.245, 0.68), mat=gold)
        parts += [collar, bell]

        # Round snow-white cat head with signature asymmetrical calico forehead patches!
        head = add_sphere("calico_head", 0.378, (0, 0, 1.045), scale=(1.10, 0.97, 0.94), mat=fur_w, segs=32, rings=22)
        patch_l = add_sphere("calico_patch_L", 0.245, (-0.175, -0.055, 1.195), scale=(1.02, 1.08, 0.82), rot=(math.radians(14), math.radians(-24), math.radians(18)), mat=fur_o, segs=24, rings=16)
        patch_r = add_sphere("calico_patch_R", 0.240, (0.185, -0.045, 1.185), scale=(1.02, 1.06, 0.84), rot=(math.radians(14), math.radians(24), math.radians(-18)), mat=fur_b, segs=24, rings=16)
        patch_back = add_sphere("calico_patch_back", 0.24, (0.04, 0.17, 1.12), scale=(1.05, 0.88, 0.92), mat=fur_o, segs=22, rings=14)
        parts += [head, patch_l, patch_r, patch_back]

        # Perky triangular cat ears (left ear ginger-orange, right ear charcoal-black!)
        for sgn, ear_mat in ((-1, fur_o), (1, fur_b)):
            ear = add_cone(f"calico_ear_{sgn}", 0.125, 0.024, 0.24, (sgn * 0.245, -0.01, 1.365), scale=(0.95, 0.56, 1.0), rot=(math.radians(10), sgn * math.radians(-22), sgn * math.radians(-10)), mat=ear_mat, verts=22)
            ear_in = add_cone(f"calico_ear_in_{sgn}", 0.075, 0.014, 0.16, (sgn * 0.24, -0.048, 1.345), scale=(0.88, 0.44, 1.0), rot=(math.radians(10), sgn * math.radians(-22), sgn * math.radians(-10)), mat=pink, verts=18)
            parts += [ear, ear_in]

        # Plump muzzle pads, pink nose, big eyes & whiskers
        for sgn in (-1, 1):
            parts.append(add_sphere(f"calico_pad_{sgn}", 0.088, (sgn * 0.072, -0.34, 0.955), scale=(1.15, 0.74, 0.84), mat=fur_w))
        parts.append(add_sphere("calico_nose", 0.038, (0, -0.402, 0.995), scale=(1.22, 0.68, 0.82), mat=pink))
        parts += add_cute_eyes("calico", -0.352, 1.06, x_off=0.148, eye_r=0.062, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.085, cheek_x_off=0.245)
        for sgn in (-1, 1):
            for wi, (dz, ang) in enumerate(((0.015, 0.12), (-0.032, -0.10))):
                parts.append(add_cylinder(f"calico_wh_{sgn}_{wi}", 0.0085, 0.155, (sgn * 0.35, -0.25, 0.96 + dz), rot=(0, math.radians(90) + sgn * ang, sgn * math.radians(16)), mat=dark, verts=10))

        # Cute tri-color tail behind
        tail = add_cylinder("calico_tail", 0.052, 0.30, (0, 0.29, 0.34), rot=(math.radians(-52), 0, 0), mat=fur_b, verts=14)
        tail_tip = add_sphere("calico_tail_tip", 0.058, (0, 0.40, 0.44), mat=fur_o, segs=14, rings=10)
        parts += [tail, tail_tip]

    elif char_id == "chihuahua":
        # Happy — Fluffy Pure White Chihuahua Ludo Pin!
        fur_w = mats["chihuahua_white"]
        ear_cream = mats["cream"]
        collar_m = mats["red"]
        parts += create_ludo_pin_base("chihuahua", fur_w, team, wood_base)

        # Fluffy snow-white chest tuft & cheerful red collar + gold heart charm
        chest = add_sphere("chi_chest", 0.19, (0, -0.155, 0.48), scale=(0.94, 0.62, 1.08), mat=fur_w)
        collar = add_torus("chi_collar", 0.198, 0.036, (0, 0, 0.73), mat=collar_m)
        charm = add_sphere("chi_charm", 0.058, (0, -0.238, 0.68), scale=(1.1, 0.6, 1.0), mat=gold)
        parts += [chest, collar, charm]

        # Signature Chihuahua apple-domed round white head + petite short snout!
        head = add_sphere("chi_head", 0.365, (0, 0.0, 1.055), scale=(1.04, 0.98, 0.98), mat=fur_w, segs=32, rings=22)
        muzzle = add_sphere("chi_muzzle", 0.145, (0, -0.325, 0.975), scale=(1.12, 0.85, 0.78), mat=fur_w, segs=22, rings=16)
        nose = add_sphere("chi_nose", 0.040, (0, -0.442, 0.998), scale=(1.18, 0.75, 0.85), mat=dark, segs=16, rings=12)
        parts += [head, muzzle, nose]

        # Iconic BIG WIDE-SET FLARED CHIHUAHUA EARS (pure white outer + baby-pink inner!)
        for sgn in (-1, 1):
            ear = add_cone(
                f"chi_ear_{sgn}", 0.165, 0.035, 0.38,
                (sgn * 0.34, -0.01, 1.32),
                scale=(1.0, 0.42, 1.0),
                rot=(math.radians(8), sgn * math.radians(-42), sgn * math.radians(-12)),
                mat=fur_w, verts=24
            )
            ear_in = add_cone(
                f"chi_ear_in_{sgn}", 0.112, 0.022, 0.27,
                (sgn * 0.332, -0.052, 1.305),
                scale=(0.92, 0.30, 1.0),
                rot=(math.radians(8), sgn * math.radians(-42), sgn * math.radians(-12)),
                mat=pink, verts=20
            )
            # Soft warm-cream fluffy ear-base fluff
            fluff = add_sphere(f"chi_ear_fluff_{sgn}", 0.088, (sgn * 0.27, -0.02, 1.17), scale=(1.0, 0.65, 0.85), mat=ear_cream, segs=14, rings=10)
            parts += [ear, ear_in, fluff]

        # Extra-BIG sparkling round Chihuahua puppy eyes + rosy cheeks + happy tiny smile!
        parts += add_cute_eyes("chi", -0.342, 1.068, x_off=0.146, eye_r=0.068, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.085, cheek_x_off=0.238)
        parts += add_cute_smile("chi", -0.412, 0.938, dark, width=0.078)

        # Fluffy curled white puppy tail peeking out behind!
        tail = add_torus("chi_tail", 0.10, 0.048, (0, 0.27, 0.43), scale=(0.82, 1.0, 1.05), rot=(0, math.radians(90), 0), mat=fur_w)
        parts.append(tail)

    elif char_id == "seal":
        # Gomatan — Adorable Spotted Seal (Goma-Azarashi) Ludo Pin!
        body_m = mats["seal_body"]
        back_m = mats["seal_back"]
        spot_m = mats["seal_spot"]
        scarf_m = mats["seal_scarf"]
        parts += create_ludo_pin_base("seal", body_m, team, wood_base)

        # Soft silver-grey dorsal coat along the seal's chubby back
        back_coat = add_sphere("seal_back_coat", 0.235, (0, 0.085, 0.45), scale=(0.98, 0.86, 1.18), mat=back_m, segs=24, rings=16)
        parts.append(back_coat)

        # Cute pastel aqua ocean neckerchief around neck!
        collar = add_torus("seal_collar", 0.205, 0.036, (0, 0, 0.73), scale=(1.0, 1.04, 0.88), mat=scarf_m)
        scarf_knot = add_sphere("seal_scarf_knot", 0.064, (0, -0.228, 0.695), scale=(1.18, 0.62, 0.88), mat=scarf_m, segs=16, rings=10)
        parts += [collar, scarf_knot]

        # Cute rounded seal side flippers tucked happily against flanks!
        for sgn in (-1, 1):
            flipper = add_sphere(
                f"seal_flipper_{sgn}", 0.125,
                (sgn * 0.29, -0.04, 0.50),
                scale=(0.56, 1.12, 1.32),
                rot=(math.radians(-18), sgn * math.radians(-26), sgn * math.radians(14)),
                mat=back_m, segs=18, rings=12
            )
            parts.append(flipper)

        # Cute twin tail flukes peeking out behind the lower base!
        for sgn in (-1, 1):
            fluke = add_sphere(
                f"seal_tail_{sgn}", 0.092,
                (sgn * 0.075, 0.34, 0.29),
                scale=(0.92, 1.35, 0.44),
                rot=(math.radians(-20), 0, sgn * math.radians(-24)),
                mat=back_m, segs=16, rings=10
            )
            parts.append(fluke)

        # Ultra-round, smooth earless baby spotted-seal head!
        head = add_sphere("seal_head", 0.378, (0, 0, 1.04), scale=(1.10, 0.99, 0.91), mat=body_m, segs=36, rings=24)
        crown_shade = add_sphere("seal_crown_shade", 0.355, (0, 0.055, 1.095), scale=(1.06, 0.94, 0.86), mat=back_m, segs=28, rings=18)
        parts += [head, crown_shade]

        # Signature Goma (sesame) charcoal spots scattered naturally across forehead, temples & back!
        goma_spots = [
            # Forehead & crown sesame dots (clearly visible from front & top!)
            (0.00, -0.215, 1.295, 0.036),
            (-0.125, -0.175, 1.285, 0.032),
            (0.135, -0.170, 1.280, 0.030),
            (-0.235, -0.075, 1.235, 0.034),
            (0.240, -0.065, 1.230, 0.033),
            (-0.065, -0.045, 1.370, 0.038),
            (0.085, 0.035, 1.365, 0.035),
            (-0.185, 0.105, 1.295, 0.036),
            (0.180, 0.115, 1.290, 0.034),
            (0.01, 0.245, 1.245, 0.040),
            (-0.295, 0.065, 1.120, 0.032),
            (0.295, 0.070, 1.115, 0.032),
            # Cheek-edge & body flank sesame dots
            (-0.165, 0.215, 0.56, 0.034),
            (0.165, 0.210, 0.54, 0.034),
            (0.00, 0.255, 0.44, 0.038),
            (-0.215, 0.130, 0.39, 0.030),
            (0.215, 0.135, 0.40, 0.030),
        ]
        for gi, (gx, gy, gz, gr) in enumerate(goma_spots):
            parts.append(add_sphere(f"seal_spot_{gi}", gr, (gx, gy, gz), scale=(1.08, 0.92, 0.85), mat=spot_m, segs=12, rings=8))

        # Plump adorable "ω" seal whisker pads, glossy little dark button nose, sweet smile & cute whiskers!
        for sgn in (-1, 1):
            parts.append(add_sphere(f"seal_pad_{sgn}", 0.098, (sgn * 0.078, -0.352, 0.955), scale=(1.18, 0.78, 0.86), mat=body_m, segs=20, rings=14))
            # Tiny cute whisker dots & whiskers
            for wi, (dz, ang) in enumerate(((0.016, 0.10), (-0.028, -0.10))):
                parts.append(add_cylinder(f"seal_wh_{sgn}_{wi}", 0.008, 0.135, (sgn * 0.335, -0.275, 0.955 + dz), rot=(0, math.radians(90) + sgn * ang, sgn * math.radians(18)), mat=spot_m, verts=10))
        parts.append(add_sphere("seal_nose", 0.044, (0, -0.415, 1.002), scale=(1.26, 0.70, 0.82), mat=dark, segs=18, rings=12))
        parts += add_cute_smile("seal", -0.388, 0.935, dark, width=0.092)

        # Big glossy soulful dark seal eyes with twin white sparkles + soft rosy cheeks!
        for side, sgn in (("L", -1), ("R", 1)):
            eye = add_sphere(f"seal_eye_{side}", 0.064, (sgn * 0.155, -0.345, 1.062), scale=(0.98, 0.62, 1.06), mat=dark, segs=22, rings=14)
            hi1 = add_sphere(f"seal_eye_hi1_{side}", 0.024, (sgn * 0.155 - 0.018, -0.382, 1.084), scale=(1.0, 0.55, 1.0), mat=white, segs=12, rings=10)
            hi2 = add_sphere(f"seal_eye_hi2_{side}", 0.011, (sgn * 0.155 + 0.016, -0.380, 1.044), scale=(1.0, 0.55, 1.0), mat=white, segs=10, rings=8)
            ch = add_sphere(f"seal_cheek_{side}", 0.072, (sgn * 0.258, -0.305, 0.968), scale=(1.12, 0.44, 0.66), rot=(0, 0, sgn * 0.36), mat=cheek, segs=16, rings=10)
            parts += [eye, hi1, hi2, ch]

    # Join all parts into a single clean mesh per character for super-fast WebGL rendering!
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = f"Pin_{char_id}"

    # Apply transforms and ensure origin at (0, 0, 0) on the ground plane
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return merged


def build_wooden_die(mats):
    """Build a crisp rounded wooden die with inset pips for all 6 faces."""
    parts = []
    # Base beveled cube
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0))
    cube = bpy.context.active_object
    cube.name = "WoodenDie"
    bev = cube.modifiers.new(name="Bevel", type="BEVEL")
    bev.width = 0.16
    bev.segments = 4
    bpy.ops.object.modifier_apply(modifier=bev.name)
    cube.data.materials.append(mats["die_wood"])
    set_smooth(cube)
    parts.append(cube)

    # Standard opposite-sum-7 die layout (Blender axes -> Three.js mapping):
    # +Z = 1 (red pip!), -Z = 6, +Y = 2, -Y = 5, +X = 3, -X = 4
    d = 0.22
    faces = {
        "top_1":    ((0, 0, 1),  [(0, 0)], True),
        "bot_6":    ((0, 0, -1), [(-d, -d), (-d, 0), (-d, d), (d, -d), (d, 0), (d, d)], False),
        "front_2":  ((0, -1, 0), [(-d, -d), (d, d)], False),
        "back_5":   ((0, 1, 0),  [(-d, -d), (-d, d), (0, 0), (d, -d), (d, d)], False),
        "right_3":  ((1, 0, 0),  [(-d, -d), (0, 0), (d, d)], False),
        "left_4":   ((-1, 0, 0), [(-d, -d), (-d, d), (d, -d), (d, d)], False),
    }

    for fname, (normal, coords, is_one) in faces.items():
        nx, ny, nz = normal
        mat = mats["red"] if is_one else mats["dark"]
        r = 0.12 if is_one else 0.082
        for idx, (u, v) in enumerate(coords):
            if nz != 0:
                loc = (u, v, nz * 0.498)
                sc = (1, 1, 0.28)
            elif ny != 0:
                loc = (u, ny * 0.498, v)
                sc = (1, 0.28, 1)
            else:
                loc = (nx * 0.498, u, v)
                sc = (0.28, 1, 1)
            pip = add_sphere(f"pip_{fname}_{idx}", r, loc, scale=sc, mat=mat, segs=16, rings=10)
            parts.append(pip)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    die = bpy.context.active_object
    die.name = "WoodenDie"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return die


def export_glb(obj, filepath):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    orig_loc = obj.location.copy()
    obj.location = (0, 0, 0)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_materials="EXPORT",
        export_yup=True,
    )
    obj.location = orig_loc


def render_preview(objects):
    scene = bpy.context.scene
    # Use Cycles CPU with fast low samples so background render works reliably without Vulkan GPU
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4

    scene.render.resolution_x = 1120
    scene.render.resolution_y = 560
    scene.render.filepath = RENDER_PATH

    # Warm studio world background
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = hex_to_rgba("#F7EFE2")
    bg.inputs["Strength"].default_value = 0.85

    # Wooden table plane
    bpy.ops.mesh.primitive_plane_add(size=24, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.data.materials.append(make_mat("StudioFloor", "#E5CCA8", roughness=0.55, coat=0.05))

    # Arrange 16 character pins in 4 tidy rows of 4 (putting Matarou & the 4 newest animals right in front!)
    char_count = len(objects) - 1
    for i, obj in enumerate(objects[:char_count]):
        row = i // 4
        col = i % 4
        x = (col - 1.5) * 1.34
        y = row * 1.36 - 1.80
        obj.location = (x, y, 0)
        obj.rotation_euler = (0, 0, math.radians(-14 if col < 2 else 14))

    # Put die on front right
    if len(objects) > char_count:
        objects[char_count].location = (2.95, -1.70, 0.5)
        objects[char_count].rotation_euler = (0, 0, math.radians(25))

    # Studio 3-point lighting
    bpy.ops.object.light_add(type="AREA", location=(-4.0, -5.5, 6.0))
    key = bpy.context.active_object
    key.data.energy = 650
    key.data.size = 4.0
    key.rotation_euler = (math.radians(48), 0, math.radians(-35))

    bpy.ops.object.light_add(type="AREA", location=(5.0, -4.0, 4.0))
    fill = bpy.context.active_object
    fill.data.energy = 280
    fill.data.size = 4.5
    fill.rotation_euler = (math.radians(55), 0, math.radians(45))

    bpy.ops.object.light_add(type="AREA", location=(0.0, 5.0, 4.5))
    rim = bpy.context.active_object
    rim.data.energy = 320
    rim.data.size = 5.0
    rim.rotation_euler = (math.radians(-50), 0, 0)

    # Camera angled nicely to see front-row new characters clearly + all 16 pins!
    bpy.ops.object.camera_add(location=(0.25, -8.8, 4.65))
    cam = bpy.context.active_object
    cam.data.lens = 38
    direction = Vector((0.25, -0.10, 0.68)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLENDER_DIR, "ludo_pins.blend"))
    bpy.ops.render.render(write_still=True)

    # Also refresh PWA app icons with the brand-new grey-charcoal Hachiware Matarou + wooden die!
    icons_dir = os.path.join(PROJECT_DIR, "public", "icons")
    os.makedirs(icons_dir, exist_ok=True)
    for obj in objects:
        obj.hide_render = True
    cat_obj = next((o for o in objects if o.name == "Pin_cat"), None)
    die_obj = objects[-1] if len(objects) > 0 else None
    if cat_obj and die_obj:
        cat_obj.hide_render = False
        die_obj.hide_render = False
        cat_obj.location = (-0.28, 0.0, 0.0)
        cat_obj.rotation_euler = (0, 0, math.radians(16))
        die_obj.location = (0.56, -0.18, 0.42)
        die_obj.scale = (0.78, 0.78, 0.78)
        die_obj.rotation_euler = (math.radians(16), math.radians(-14), math.radians(-28))

        scene.cycles.samples = 24
        for fname, res, cam_dist in (
            ("icon-512.png", 512, 3.35),
            ("icon-192.png", 192, 3.35),
            ("apple-touch-icon.png", 180, 3.35),
            ("icon-maskable-512.png", 512, 4.15),
        ):
            scene.render.resolution_x = res
            scene.render.resolution_y = res
            cam.location = (0.08, -cam_dist, 1.48)
            cam.data.lens = 46
            cam.rotation_euler = (Vector((0.08, 0.0, 0.76)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = os.path.join(icons_dir, fname)
            bpy.ops.render.render(write_still=True)
            print(f"Updated PWA icon {fname} ({res}x{res})")


def main():
    clear_scene()

    # Shared charming toy-wood / satin-vinyl materials
    mats = {
        "team": make_mat("PlayerColorRing", "#E05A47", roughness=0.30, coat=0.35),
        "wood_base": make_mat("WoodBase", "#DEB887", roughness=0.45, coat=0.12),
        "die_wood": make_mat("DieWood", "#F6E7CF", roughness=0.34, coat=0.22),
        "dark": make_mat("DarkEye", "#2E2019", roughness=0.12, coat=0.65),
        "white": make_mat("PureWhite", "#FFFDF9", roughness=0.34, coat=0.18),
        "cream": make_mat("CreamFur", "#FFF3DE", roughness=0.42, coat=0.10),
        "cheek": make_mat("RosyCheek", "#FF9EB5", roughness=0.45, coat=0.10),
        "pink": make_mat("CutePink", "#FF8FA8", roughness=0.38, coat=0.18),
        "red": make_mat("ToyRed", "#E85566", roughness=0.32, coat=0.25),
        "gold": make_mat("BellGold", "#F5C443", roughness=0.22, metallic=0.75, coat=0.35),
        "shiba_fur": make_mat("ShibaFur", "#E89F55", roughness=0.44, coat=0.10),
        "scottish_coat": make_mat("ScottishCoat", "#E8D5C0", roughness=0.44, coat=0.12),
        "scottish_tabby": make_mat("ScottishTabby", "#B89A7E", roughness=0.45, coat=0.10),
        "matarou_dark": make_mat("MatarouDark", "#5A5045", roughness=0.48, coat=0.07),
        "matarou_warm": make_mat("MatarouWarm", "#8F7E68", roughness=0.48, coat=0.07),
        "matarou_stripe": make_mat("MatarouStripe", "#342E28", roughness=0.46, coat=0.08),
        "matarou_ear_tuft": make_mat("MatarouEarTuft", "#EAE1D3", roughness=0.52, coat=0.05),
        "matarou_eye_hazel": make_mat("MatarouEyeHazel", "#B5A672", roughness=0.14, coat=0.68),
        "matarou_nose": make_mat("MatarouNose", "#E67B78", roughness=0.34, coat=0.22),
        "matarou_spot": make_mat("MatarouSpot", "#C6883E", roughness=0.46, coat=0.08),
        "matarou_whisker": make_mat("MatarouWhisker", "#665E55", roughness=0.40, coat=0.12),
        "kitten_eye_blue": make_mat("KittenEyeBlue", "#5B7087", roughness=0.14, coat=0.65),
        "frog_green": make_mat("FrogGreen", "#70D696", roughness=0.36, coat=0.22),
        "frog_belly": make_mat("FrogBelly", "#D9F9E3", roughness=0.42, coat=0.12),
        "leaf_green": make_mat("LeafGreen", "#3EB85A", roughness=0.36, coat=0.18),
        "ghost_white": make_mat("GhostWhite", "#F4F2FF", roughness=0.26, coat=0.35),
        "wisp_purple": make_mat("WispPurple", "#B49BFF", roughness=0.25, coat=0.30, emission=0.35),
        "bear_fur": make_mat("BearFur", "#C98C56", roughness=0.46, coat=0.08),
        "chick_yellow": make_mat("ChickYellow", "#FFE060", roughness=0.38, coat=0.18),
        "beak_orange": make_mat("BeakOrange", "#FF9430", roughness=0.32, coat=0.25),
        "panda_black": make_mat("PandaBlack", "#3A3331", roughness=0.42, coat=0.12),
        "panda_patch": make_mat("PandaPatch", "#4A423F", roughness=0.48, coat=0.08),
        "panda_ivory": make_mat("PandaIvory", "#FFFDF2", roughness=0.42, coat=0.10),
        "panda_brown": make_mat("PandaBrown", "#4E4A36", roughness=0.48, coat=0.06),
        "panda_eye_dark": make_mat("PandaEyeDark", "#211E14", roughness=0.34, coat=0.16),
        "panda_cheek": make_mat("PandaCheek", "#FFCBC4", roughness=0.52, coat=0.05),
        "sheep_wool": make_mat("SheepWool", "#FFFDF7", roughness=0.52, coat=0.05),
        "sheep_face": make_mat("SheepFace", "#FFF8EC", roughness=0.44, coat=0.10),
        "sheep_horn": make_mat("SheepHorn", "#F6C574", roughness=0.34, coat=0.18),
        "sheep_horn_dark": make_mat("SheepHornDark", "#7A4F2B", roughness=0.42, coat=0.10),
        "sheep_hoof": make_mat("SheepHoof", "#4B3022", roughness=0.38, coat=0.14),
        "sheep_ear_pink": make_mat("SheepEarPink", "#FFBCC5", roughness=0.46, coat=0.08),
        "sheep_cheek": make_mat("SheepCheek", "#FFABB8", roughness=0.50, coat=0.06),
        "sky_ribbon": make_mat("SkyRibbon", "#6BB8F2", roughness=0.34, coat=0.22),
        "monkey_fur": make_mat("MonkeyFur", "#9E5E35", roughness=0.45, coat=0.10),
        "monkey_face": make_mat("MonkeyFace", "#FADDC0", roughness=0.40, coat=0.12),
        "mouse_grey": make_mat("MouseGrey", "#B8B2BA", roughness=0.44, coat=0.12),
        "eel_white": make_mat("EelWhite", "#FAF8F2", roughness=0.28, coat=0.32),
        "eel_spot": make_mat("EelSpot", "#2D2928", roughness=0.30, coat=0.24),
        "sand_mound": make_mat("SandMound", "#EBD3A8", roughness=0.62, coat=0.04),
        "squid_body": make_mat("SquidBody", "#FFF2ED", roughness=0.30, coat=0.28),
        "squid_fin": make_mat("SquidFin", "#FFA39A", roughness=0.34, coat=0.22),
        "calico_orange": make_mat("CalicoOrange", "#E8883B", roughness=0.44, coat=0.10),
        "calico_black": make_mat("CalicoBlack", "#3E3A39", roughness=0.44, coat=0.10),
        "chihuahua_white": make_mat("ChihuahuaWhite", "#FFFDFB", roughness=0.38, coat=0.14),
        "seal_body": make_mat("SealBody", "#F7F6F1", roughness=0.36, coat=0.22),
        "seal_back": make_mat("SealBack", "#C8CED6", roughness=0.40, coat=0.16),
        "seal_spot": make_mat("SealSpot", "#4B515C", roughness=0.38, coat=0.14),
        "seal_scarf": make_mat("SealScarf", "#5EC2E6", roughness=0.34, coat=0.22),
        "shima_white": make_mat("ShimaWhite", "#FEFEFC", roughness=0.50, coat=0.06),
        "shima_wing": make_mat("ShimaWing", "#383434", roughness=0.44, coat=0.10),
        "shima_rose": make_mat("ShimaRose", "#D9A7A0", roughness=0.46, coat=0.08),
        "shima_beak": make_mat("ShimaBeak", "#1E1B1A", roughness=0.18, coat=0.50),
        "shima_cheek": make_mat("ShimaCheek", "#FFC2CE", roughness=0.50, coat=0.06),
    }

    if os.environ.get("ONLY_SHEEP") == "1":
        sheep_obj = build_character("sheep", mats)
        export_glb(sheep_obj, os.path.join(MODELS_DIR, "sheep.glb"))
        print(f"Exported sheep.glb ({len(sheep_obj.data.polygons)} polys)")
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 18
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 460
        scene.render.resolution_y = 460
        scene.render.filepath = os.path.join(BLENDER_DIR, "sheep_preview.png")
        world = bpy.data.worlds.new("SheepWorld")
        scene.world = world
        world.use_nodes = True
        bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
        bg.inputs["Color"].default_value = hex_to_rgba("#F4ECE0")
        bg.inputs["Strength"].default_value = 0.95
        bpy.ops.object.light_add(type="AREA", location=(-2.0, -3.6, 3.6))
        key = bpy.context.active_object
        key.data.energy = 340
        key.data.size = 3.0
        key.rotation_euler = (math.radians(52), 0, math.radians(-26))
        sheep_obj.rotation_euler = (0, 0, math.radians(-8))
        bpy.ops.object.camera_add(location=(0.0, -2.95, 1.15))
        cam = bpy.context.active_object
        cam.data.lens = 46
        cam.rotation_euler = (Vector((0, 0, 0.88)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        bpy.ops.render.render(write_still=True)
        print("Rendered sheep_preview.png")
        return

    if os.environ.get("ONLY_CAT_SHEEP") == "1":
        cat_obj = build_character("cat", mats)
        export_glb(cat_obj, os.path.join(MODELS_DIR, "cat.glb"))
        print(f"Exported cat.glb ({len(cat_obj.data.polygons)} polys)")
        sheep_obj = build_character("sheep", mats)
        export_glb(sheep_obj, os.path.join(MODELS_DIR, "sheep.glb"))
        print(f"Exported sheep.glb ({len(sheep_obj.data.polygons)} polys)")
        die_obj = build_wooden_die(mats)

        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 20
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 760
        scene.render.resolution_y = 440
        scene.render.filepath = os.path.join(BLENDER_DIR, "cat_sheep_preview.png")
        world = bpy.data.worlds.new("CatSheepWorld")
        scene.world = world
        world.use_nodes = True
        bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
        bg.inputs["Color"].default_value = hex_to_rgba("#F4ECE0")
        bg.inputs["Strength"].default_value = 0.95
        bpy.ops.object.light_add(type="AREA", location=(-2.0, -3.8, 3.8))
        key = bpy.context.active_object
        key.data.energy = 360
        key.data.size = 3.2
        key.rotation_euler = (math.radians(52), 0, math.radians(-26))
        cat_obj.location = (-0.68, 0, 0)
        cat_obj.rotation_euler = (0, 0, math.radians(10))
        sheep_obj.location = (0.68, 0, 0)
        sheep_obj.rotation_euler = (0, 0, math.radians(-10))
        die_obj.hide_render = True
        bpy.ops.object.camera_add(location=(0.0, -3.45, 1.18))
        cam = bpy.context.active_object
        cam.data.lens = 46
        cam.rotation_euler = (Vector((0, 0, 0.92)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        bpy.ops.render.render(write_still=True)
        print("Rendered cat_sheep_preview.png")

        # Refresh PWA icons with Matarou's restored half-folded ears!
        icons_dir = os.path.join(PROJECT_DIR, "public", "icons")
        os.makedirs(icons_dir, exist_ok=True)
        sheep_obj.hide_render = True
        die_obj.hide_render = False
        cat_obj.location = (-0.28, 0.0, 0.0)
        cat_obj.rotation_euler = (0, 0, math.radians(16))
        die_obj.location = (0.56, -0.18, 0.42)
        die_obj.scale = (0.78, 0.78, 0.78)
        die_obj.rotation_euler = (math.radians(16), math.radians(-14), math.radians(-28))
        for fname, res, cam_dist in (
            ("icon-512.png", 512, 3.35),
            ("icon-192.png", 192, 3.35),
            ("apple-touch-icon.png", 180, 3.35),
            ("icon-maskable-512.png", 512, 4.15),
        ):
            scene.render.resolution_x = res
            scene.render.resolution_y = res
            cam.location = (0.08, -cam_dist, 1.48)
            cam.data.lens = 46
            cam.rotation_euler = (Vector((0.08, 0.0, 0.76)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = os.path.join(icons_dir, fname)
            bpy.ops.render.render(write_still=True)
            print(f"Updated PWA icon {fname} ({res}x{res})")
        return

    if os.environ.get("ONLY_SHIMAENAGA") == "1":
        sh_obj = build_character("shimaenaga", mats)
        export_glb(sh_obj, os.path.join(MODELS_DIR, "shimaenaga.glb"))
        print(f"Exported shimaenaga.glb ({len(sh_obj.data.polygons)} polys)")

        # Duplicate for a side-by-side front & 3/4-side preview (shows snow face, layered wings & long tail!)
        sh_side = sh_obj.copy()
        sh_side.data = sh_obj.data.copy()
        bpy.context.collection.objects.link(sh_side)
        sh_obj.location = (-0.65, 0.0, 0.0)
        sh_obj.rotation_euler = (0, 0, math.radians(10))
        sh_side.location = (0.68, 0.0, 0.0)
        sh_side.rotation_euler = (0, 0, math.radians(-62))

        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 20
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 720
        scene.render.resolution_y = 420
        scene.render.filepath = os.path.join(BLENDER_DIR, "shimaenaga_preview.png")
        world = bpy.data.worlds.new("ShimaWorld")
        scene.world = world
        world.use_nodes = True
        bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
        bg.inputs["Color"].default_value = hex_to_rgba("#EBF3F9")
        bg.inputs["Strength"].default_value = 0.95
        bpy.ops.object.light_add(type="AREA", location=(-2.2, -3.6, 3.6))
        key = bpy.context.active_object
        key.data.energy = 320
        key.data.size = 3.2
        key.rotation_euler = (math.radians(52), 0, math.radians(-26))
        bpy.ops.object.light_add(type="AREA", location=(2.6, -2.0, 2.2))
        fill = bpy.context.active_object
        fill.data.energy = 140
        fill.data.size = 2.6
        bpy.ops.object.camera_add(location=(0.0, -3.4, 1.25))
        cam = bpy.context.active_object
        cam.data.lens = 48
        cam.rotation_euler = (Vector((0, 0, 0.85)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        bpy.ops.render.render(write_still=True)
        print("Rendered shimaenaga_preview.png")
        return

    if os.environ.get("ONLY_CAT_PANDA") == "1":
        cat_obj = build_character("cat", mats)
        export_glb(cat_obj, os.path.join(MODELS_DIR, "cat.glb"))
        print(f"Exported cat.glb ({len(cat_obj.data.polygons)} polys)")
        panda_obj = build_character("panda", mats)
        export_glb(panda_obj, os.path.join(MODELS_DIR, "panda.glb"))
        print(f"Exported panda.glb ({len(panda_obj.data.polygons)} polys)")
        die_obj = build_wooden_die(mats)

        # Render fast side-by-side close-up of Matarou (whiskers!) & Panda (clean eye/cheek!)
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 20
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 720
        scene.render.resolution_y = 420
        scene.render.filepath = os.path.join(BLENDER_DIR, "cat_panda_preview.png")
        world = bpy.data.worlds.new("PreviewWorld")
        scene.world = world
        world.use_nodes = True
        bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
        bg.inputs["Color"].default_value = hex_to_rgba("#F7EFE2")
        bg.inputs["Strength"].default_value = 0.95
        bpy.ops.object.light_add(type="AREA", location=(-2.0, -3.8, 3.8))
        key = bpy.context.active_object
        key.data.energy = 360
        key.data.size = 3.2
        key.rotation_euler = (math.radians(52), 0, math.radians(-26))
        cat_obj.location = (-0.65, 0, 0)
        cat_obj.rotation_euler = (0, 0, math.radians(10))
        panda_obj.location = (0.65, 0, 0)
        panda_obj.rotation_euler = (0, 0, math.radians(-10))
        die_obj.hide_render = True
        bpy.ops.object.camera_add(location=(0.0, -3.25, 1.18))
        cam = bpy.context.active_object
        cam.data.lens = 46
        cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        bpy.ops.render.render(write_still=True)
        print("Rendered cat_panda_preview.png")

        # Refresh PWA icons with Matarou's new cute whiskers!
        icons_dir = os.path.join(PROJECT_DIR, "public", "icons")
        os.makedirs(icons_dir, exist_ok=True)
        panda_obj.hide_render = True
        die_obj.hide_render = False
        cat_obj.location = (-0.28, 0.0, 0.0)
        cat_obj.rotation_euler = (0, 0, math.radians(16))
        die_obj.location = (0.56, -0.18, 0.42)
        die_obj.scale = (0.78, 0.78, 0.78)
        die_obj.rotation_euler = (math.radians(16), math.radians(-14), math.radians(-28))
        for fname, res, cam_dist in (
            ("icon-512.png", 512, 3.35),
            ("icon-192.png", 192, 3.35),
            ("apple-touch-icon.png", 180, 3.35),
            ("icon-maskable-512.png", 512, 4.15),
        ):
            scene.render.resolution_x = res
            scene.render.resolution_y = res
            cam.location = (0.08, -cam_dist, 1.48)
            cam.data.lens = 46
            cam.rotation_euler = (Vector((0.08, 0.0, 0.76)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = os.path.join(icons_dir, fname)
            bpy.ops.render.render(write_still=True)
            print(f"Updated PWA icon {fname} ({res}x{res})")
        return

    if os.environ.get("ONLY_PANDA") == "1":
        obj = build_character("panda", mats)
        export_glb(obj, os.path.join(MODELS_DIR, "panda.glb"))
        print(f"Exported panda.glb ({len(obj.data.polygons)} polys)")
        # Render fast close-up check of Panda!
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 20
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 480
        scene.render.resolution_y = 480
        scene.render.filepath = os.path.join(BLENDER_DIR, "panda_preview.png")
        world = bpy.data.worlds.new("PandaWorld")
        scene.world = world
        world.use_nodes = True
        bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
        bg.inputs["Color"].default_value = hex_to_rgba("#F7EFE2")
        bg.inputs["Strength"].default_value = 0.95
        bpy.ops.object.light_add(type="AREA", location=(-2.0, -3.5, 3.5))
        key = bpy.context.active_object
        key.data.energy = 320
        key.data.size = 3.0
        key.rotation_euler = (math.radians(52), 0, math.radians(-28))
        bpy.ops.object.camera_add(location=(0.0, -2.6, 1.15))
        cam = bpy.context.active_object
        cam.data.lens = 48
        cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        bpy.ops.render.render(write_still=True)
        print("Rendered panda_preview.png")
        return

    # Put updated Matarou, cute Panda & brand-new Gomatan right in the front row while exporting all 16 .glb files!
    char_ids = [
        "cat", "panda", "seal", "squid",
        "calico", "chihuahua", "sheep", "monkey",
        "mouse", "eel", "dog", "rabbit",
        "frog", "ghost", "bear", "shimaenaga",
    ]
    created = []
    for cid in char_ids:
        obj = build_character(cid, mats)
        export_glb(obj, os.path.join(MODELS_DIR, f"{cid}.glb"))
        created.append(obj)
        print(f"Exported {cid}.glb ({len(obj.data.polygons)} polys)")

    die = build_wooden_die(mats)
    export_glb(die, os.path.join(MODELS_DIR, "die.glb"))
    created.append(die)
    print(f"Exported die.glb ({len(die.data.polygons)} polys)")

    render_preview(created)
    print(f"Saved preview render to {RENDER_PATH}")


if __name__ == "__main__":
    main()
