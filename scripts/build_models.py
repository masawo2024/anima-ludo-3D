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
        # Matarou — Round-faced Scottish Fold Cat Ludo Pin!
        coat = mats["scottish_coat"]
        cream = mats["cream"]
        tabby = mats["scottish_tabby"]
        parts += create_ludo_pin_base("cat", coat, team, wood_base)

        # Cute cream tummy
        belly = add_sphere("cat_belly", 0.19, (0, -0.15, 0.44), scale=(0.90, 0.55, 1.15), mat=cream)
        parts.append(belly)

        # Red collar + golden bell
        collar = add_torus("cat_collar", 0.205, 0.036, (0, 0, 0.73), scale=(1, 1.02, 0.9), mat=red)
        bell = add_sphere("cat_bell", 0.068, (0, -0.24, 0.68), mat=gold)
        parts += [collar, bell]

        # Extra-ROUND adorable Scottish Fold head (wider & chubbier cheeks!)
        head = add_sphere("cat_head", 0.39, (0, 0, 1.04), scale=(1.12, 0.98, 0.93), mat=coat, segs=32, rings=22)
        parts.append(head)

        # Soft forehead tabby stripe accent
        for idx, x_o in enumerate((-0.075, 0.0, 0.075)):
            stripe = add_sphere(f"cat_stripe_{idx}", 0.045, (x_o, -0.22, 1.32), scale=(0.45, 1.4, 0.55), rot=(math.radians(32), 0, 0), mat=tabby)
            parts.append(stripe)

        # Plump round muzzle pads (omega cat mouth look!)
        for sgn in (-1, 1):
            pad = add_sphere(f"cat_pad_{sgn}", 0.092, (sgn * 0.075, -0.34, 0.955), scale=(1.15, 0.75, 0.85), mat=cream)
            parts.append(pad)

        # Signature Scottish Fold FOLDED EARS! (soft rounded pillowy folded ears hugging the round head)
        for sgn in (-1, 1):
            ear_base = add_sphere(
                f"cat_ear_base_{sgn}", 0.115,
                (sgn * 0.255, 0.00, 1.305),
                scale=(1.12, 0.88, 0.65),
                rot=(math.radians(16), sgn * math.radians(26), sgn * math.radians(-14)),
                mat=tabby
            )
            ear_flap = add_sphere(
                f"cat_ear_flap_{sgn}", 0.102,
                (sgn * 0.315, -0.095, 1.245),
                scale=(0.82, 0.48, 1.05),
                rot=(math.radians(48), sgn * math.radians(-38), sgn * math.radians(18)),
                mat=coat
            )
            parts += [ear_base, ear_flap]

        # Cute pink triangle nose
        nose = add_sphere("cat_nose", 0.040, (0, -0.405, 1.00), scale=(1.25, 0.7, 0.85), mat=pink)
        parts.append(nose)

        # Big round soulful Scottish Fold eyes
        parts += add_cute_eyes("cat", -0.355, 1.06, x_off=0.15, eye_r=0.066, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.085, cheek_x_off=0.25)

        # Whiskers (short cute toy pegs)
        for sgn in (-1, 1):
            for wi, (dz, ang) in enumerate(((0.015, 0.12), (-0.035, -0.10))):
                wh = add_cylinder(
                    f"cat_whisker_{sgn}_{wi}", 0.010, 0.16,
                    (sgn * 0.36, -0.25, 0.96 + dz),
                    rot=(0, math.radians(90) + sgn * ang, sgn * math.radians(16)),
                    mat=dark, verts=10
                )
                parts.append(wh)

        # Fluffy curved tail at back
        tail = add_sphere("cat_tail", 0.095, (0, 0.28, 0.36), scale=(0.85, 1.2, 1.7), rot=(math.radians(28), 0, 0), mat=tabby)
        parts.append(tail)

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

    elif char_id == "chick":
        # Piyo — Chubby Chick Ludo Pin
        yellow = mats["chick_yellow"]
        orange = mats["beak_orange"]
        parts += create_ludo_pin_base("chick", yellow, team, wood_base)

        # Egg-round chick head
        head = add_sphere("chick_head", 0.36, (0, 0, 1.02), scale=(1.02, 0.98, 1.02), mat=yellow)
        parts.append(head)

        # Tiny side wings on pin body
        for sgn in (-1, 1):
            wing = add_sphere(f"chick_wing_{sgn}", 0.11, (sgn * 0.28, 0.0, 0.56), scale=(0.55, 0.95, 1.25), rot=(0, sgn * math.radians(-18), 0), mat=yellow)
            parts.append(wing)

        # Cute cowlick tuft on top
        tuft1 = add_sphere("chick_tuft1", 0.055, (-0.02, 0.0, 1.40), scale=(0.65, 0.65, 1.45), rot=(0, math.radians(-18), 0), mat=yellow)
        tuft2 = add_sphere("chick_tuft2", 0.048, (0.04, 0.0, 1.39), scale=(0.65, 0.65, 1.35), rot=(0, math.radians(22), 0), mat=yellow)
        parts += [tuft1, tuft2]

        # Beak
        beak = add_cone("chick_beak", 0.072, 0.014, 0.14, (0, -0.39, 0.98), scale=(1.1, 0.85, 1.0), rot=(math.radians(-92), 0, 0), mat=orange)
        parts.append(beak)

        parts += add_cute_eyes("chick", -0.335, 1.06, x_off=0.145, eye_r=0.056, dark_mat=dark, white_mat=white, cheek_mat=cheek, cheek_z_off=-0.075, cheek_x_off=0.23)

    elif char_id == "panda":
        # Panda — Cute Bamboo Panda Ludo Pin
        black = mats["panda_black"]
        leaf_m = mats["leaf_green"]
        parts += create_ludo_pin_base("panda", white, team, wood_base)

        # Black shoulder strap / band around pawn body
        band = add_torus("panda_band", 0.225, 0.058, (0, 0, 0.60), scale=(1.0, 1.0, 1.25), mat=black)
        parts.append(band)

        # Round white head
        head = add_sphere("panda_head", 0.37, (0, 0, 1.04), scale=(1.08, 0.96, 0.94), mat=white)
        parts.append(head)

        # Round black ears
        for sgn in (-1, 1):
            ear = add_sphere(f"panda_ear_{sgn}", 0.125, (sgn * 0.27, 0.0, 1.32), scale=(1.0, 0.65, 1.0), mat=black)
            parts.append(ear)

        # Cute tilted black eye patches + bright eyes
        for sgn in (-1, 1):
            patch = add_sphere(f"panda_patch_{sgn}", 0.108, (sgn * 0.145, -0.315, 1.05), scale=(1.12, 0.42, 0.92), rot=(0, sgn * math.radians(-20), sgn * math.radians(18)), mat=black)
            parts.append(patch)
            eye = add_sphere(f"panda_eye_{sgn}", 0.044, (sgn * 0.145, -0.352, 1.06), scale=(1, 0.6, 1), mat=white)
            pupil = add_sphere(f"panda_pupil_{sgn}", 0.025, (sgn * 0.145, -0.372, 1.06), scale=(1, 0.6, 1), mat=dark)
            ch = add_sphere(f"panda_cheek_{sgn}", 0.068, (sgn * 0.25, -0.29, 0.96), scale=(1.1, 0.45, 0.65), rot=(0, 0, sgn * 0.35), mat=cheek)
            parts += [eye, pupil, ch]

        nose = add_sphere("panda_nose", 0.044, (0, -0.365, 0.99), scale=(1.2, 0.7, 0.82), mat=dark)
        leaf = add_sphere("panda_leaf", 0.09, (0.06, -0.02, 1.39), scale=(1.4, 0.65, 0.28), rot=(0, math.radians(-20), math.radians(20)), mat=leaf_m)
        parts += [nose, leaf]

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

    # Arrange 8 character pins in 2 tidy rows of 4 for crystal-clear inspection
    for i, obj in enumerate(objects[:8]):
        row = i // 4
        col = i % 4
        x = (col - 1.5) * 1.35
        y = row * 1.45 - 0.55
        obj.location = (x, y, 0)
        obj.rotation_euler = (0, 0, math.radians(-14 if col < 2 else 14))

    # Put die on front right
    if len(objects) > 8:
        objects[8].location = (2.75, -0.7, 0.5)
        objects[8].rotation_euler = (0, 0, math.radians(25))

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

    # Camera angled nicely to see all 8 pins + wooden die cleanly
    bpy.ops.object.camera_add(location=(0.25, -7.4, 3.65))
    cam = bpy.context.active_object
    cam.data.lens = 42
    direction = Vector((0.25, 0.05, 0.72)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLENDER_DIR, "ludo_pins.blend"))
    bpy.ops.render.render(write_still=True)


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
        "frog_green": make_mat("FrogGreen", "#70D696", roughness=0.36, coat=0.22),
        "frog_belly": make_mat("FrogBelly", "#D9F9E3", roughness=0.42, coat=0.12),
        "leaf_green": make_mat("LeafGreen", "#3EB85A", roughness=0.36, coat=0.18),
        "ghost_white": make_mat("GhostWhite", "#F4F2FF", roughness=0.26, coat=0.35),
        "wisp_purple": make_mat("WispPurple", "#B49BFF", roughness=0.25, coat=0.30, emission=0.35),
        "bear_fur": make_mat("BearFur", "#C98C56", roughness=0.46, coat=0.08),
        "chick_yellow": make_mat("ChickYellow", "#FFE060", roughness=0.38, coat=0.18),
        "beak_orange": make_mat("BeakOrange", "#FF9430", roughness=0.32, coat=0.25),
        "panda_black": make_mat("PandaBlack", "#3A3331", roughness=0.42, coat=0.12),
    }

    char_ids = ["dog", "cat", "rabbit", "frog", "ghost", "bear", "chick", "panda"]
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
