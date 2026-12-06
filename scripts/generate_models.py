"""
Blender 5.x headless procedural asset generator for Squad Surge.
Creates beveled, smooth-shaded, vertex-colored stylized .glb models in assets/models/.

Coordinate convention (Blender Z-up -> glTF/Three.js Y-up via export_yup=True):
  Blender (x, y, z) -> Three.js (x, z, -y)
  - +Z in Blender = +Y (UP) in Three.js
  - +Y in Blender = -Z (away from camera; Trooper faces +Y)
  - -Y in Blender = +Z (toward camera; Knight, Boss, proj_rocket face -Y)
  - -X in Blender = -X (weapon barrels point -X)
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "assets", "models"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_vertex_color(obj, rgba):
    mesh = obj.data
    if not mesh.color_attributes:
        mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    col_attr = mesh.color_attributes.active_color
    r, g, b = rgba[0], rgba[1], rgba[2]
    a = rgba[3] if len(rgba) > 3 else 1.0
    for loop in mesh.loops:
        col_attr.data[loop.index].color = (r, g, b, a)


def apply_bevel(obj, width=0.02, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def apply_subsurf(obj, levels=1):
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def shade_smooth(obj):
    mesh = obj.data
    for p in mesh.polygons:
        p.use_smooth = True


def create_mesh_obj(name, bm, color, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), bevel=0.0, subsurf=0, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = rot
    obj.scale = scale
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        apply_bevel(obj, width=bevel, segments=2)
    if subsurf > 0:
        apply_subsurf(obj, levels=subsurf)
    if smooth:
        shade_smooth(obj)
    set_vertex_color(obj, color)
    obj.select_set(False)
    return obj


def add_box(parts, name, size, pos, color, rot=(0, 0, 0), bevel=0.015, subsurf=0, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    parts.append(create_mesh_obj(name, bm, color, pos=pos, rot=rot, bevel=bevel, subsurf=subsurf, smooth=smooth))


def add_cyl(parts, name, r1, r2, depth, segs, pos, color, rot=(0, 0, 0), bevel=0.0, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    parts.append(create_mesh_obj(name, bm, color, pos=pos, rot=rot, bevel=bevel, smooth=smooth))


def add_sphere(parts, name, radius, segs, rings, pos, color, scale=(1, 1, 1), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    parts.append(create_mesh_obj(name, bm, color, pos=pos, rot=rot, scale=scale, smooth=True))


def add_kite_shield(parts, name, width, height, depth, pos, rot, fill_col, rim_col, boss_col=None):
    """Sculpted curved heater/kite shield with raised beveled border."""
    # Main shield body
    bm = bmesh.new()
    hw = width * 0.5
    # 7-point heater shield silhouette in XZ plane
    profile = [
        (-hw * 0.96, height * 0.46),
        (0.0, height * 0.50),
        (hw * 0.96, height * 0.46),
        (hw, height * 0.08),
        (hw * 0.72, -height * 0.24),
        (0.0, -height * 0.50),
        (-hw * 0.72, -height * 0.24),
        (-hw, height * 0.08),
    ]
    front_verts = []
    back_verts = []
    for x, z in profile:
        # Curve shield outward along -Y (toward viewer) in center
        curve = (1.0 - (x / max(hw, 0.001)) ** 2) * (width * 0.16)
        front_verts.append(bm.verts.new((x, -depth * 0.5 - curve, z)))
        back_verts.append(bm.verts.new((x, depth * 0.5 - curve, z)))
    bm.verts.ensure_lookup_table()
    # Center ridge vertex on front for sculpted convexity
    center_f = bm.verts.new((0.0, -depth * 0.78 - width * 0.18, height * 0.04))
    center_b = bm.verts.new((0.0, depth * 0.5 - width * 0.14, height * 0.04))
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front_verts[i], front_verts[j], center_f))
        bm.faces.new((back_verts[j], back_verts[i], center_b))
        bm.faces.new((front_verts[i], back_verts[i], back_verts[j], front_verts[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts.append(create_mesh_obj(name, bm, fill_col, pos=pos, rot=rot, bevel=depth * 0.25, smooth=True))

    # Raised metallic rim frame slightly larger & behind front face
    bm_r = bmesh.new()
    rim_scale = 1.07
    rf, rb = [], []
    for x, z in profile:
        sx, sz = x * rim_scale, z * rim_scale
        curve = (1.0 - (x / max(hw, 0.001)) ** 2) * (width * 0.15)
        rf.append(bm_r.verts.new((sx, -depth * 0.35 - curve, sz)))
        rb.append(bm_r.verts.new((sx, depth * 0.55 - curve, sz)))
    for i in range(n):
        j = (i + 1) % n
        bm_r.faces.new((rf[i], rb[i], rb[j], rf[j]))
    bm_r.faces.new(rf)
    bm_r.faces.new(list(reversed(rb)))
    bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
    parts.append(create_mesh_obj(name + "_rim", bm_r, rim_col, pos=pos, rot=rot, smooth=True))

    if boss_col:
        # Center metallic boss stud
        add_sphere(parts, name + "_boss", width * 0.16, 8, 6,
                   Vector(pos) + Euler(rot).to_matrix() @ Vector((0, -depth * 0.9 - width * 0.16, height * 0.06)),
                   boss_col, scale=(1.0, 0.55, 1.0), rot=rot)


def export_model(parts, filename, normalize_height=None, center_xy=True, ground_z=True):
    # Join all parts into one clean single-draw-call mesh
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = os.path.splitext(filename)[0]

    # Bake transforms into vertices
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Compute bounding box and normalize
    verts = [v.co for v in obj.data.vertices]
    min_x = min(v.x for v in verts)
    max_x = max(v.x for v in verts)
    min_y = min(v.y for v in verts)
    max_y = max(v.y for v in verts)
    min_z = min(v.z for v in verts)
    max_z = max(v.z for v in verts)

    cx = (min_x + max_x) * 0.5 if center_xy else 0.0
    cy = (min_y + max_y) * 0.5 if center_xy else 0.0
    cz = min_z if ground_z else (min_z + max_z) * 0.5
    h = max(0.0001, max_z - min_z)
    s = (normalize_height / h) if normalize_height else 1.0

    for v in obj.data.vertices:
        v.co.x = (v.co.x - cx) * s
        v.co.y = (v.co.y - cy) * s
        v.co.z = (v.co.z - cz) * s
    obj.data.update()

    # Apply 42-degree EDGE_SPLIT so armor bevels, sword edges & gun receivers catch crisp planar light breaks
    es = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
    es.use_edge_angle = True
    es.split_angle = math.radians(42)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=es.name)

    # Bake 3-Tone Vertical Value Ramp (dark boots -> mid torso -> bright helmet/pauldrons) on character models
    if normalize_height is not None and obj.data.color_attributes:
        col_attr = obj.data.color_attributes.active_color
        verts_co = obj.data.vertices
        for loop in obj.data.loops:
            z = verts_co[loop.vertex_index].co.z
            t = max(0.0, min(1.0, z / normalize_height))
            ramp = 0.68 + 0.44 * (t ** 0.85)  # 0.68 at boots -> 1.12 at helmet/crest
            c = col_attr.data[loop.index].color
            col_attr.data[loop.index].color = (
                min(1.0, c[0] * ramp),
                min(1.0, c[1] * ramp),
                min(1.0, c[2] * ramp),
                c[3],
            )
        obj.data.update()

    # Assign a single neutral Principled BSDF material driven by COLOR_0 vertex colors
    mat = bpy.data.materials.new(name="VertexMat")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    vcol = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color"
    mat.node_tree.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.45
    obj.data.materials.clear()
    obj.data.materials.append(mat)

    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_materials="EXPORT",
    )
    tri_count = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f"Exported {filename} ({tri_count} tris, {os.path.getsize(out_path)} bytes)")


# ============================================================================
# 1. Player Armored Trooper (faces +Y in Blender -> -Z in Three.js)
# ============================================================================
def build_trooper():
    clear_scene()
    parts = []
    # Alpha = 1.0 -> team-tinted armor; Alpha = 0.0 -> preserved true steel/dark/cyan accents!
    armor = (1.0, 1.0, 1.0, 1.0)
    trim = (0.82, 0.88, 0.96, 0.0)
    dark = (0.20, 0.23, 0.28, 0.0)
    visor = (0.12, 0.16, 0.24, 0.0)
    accent = (0.35, 0.96, 1.0, 0.0)

    # Armored boots + shin greaves + knee pads
    for sx, sy in [(-0.15, -0.02), (0.15, 0.02)]:
        add_box(parts, "boot", (0.17, 0.24, 0.11), (sx, sy + 0.03, 0.055), dark, bevel=0.025)
        add_cyl(parts, "leg", 0.085, 0.10, 0.30, 8, (sx, sy, 0.24), armor)
        add_sphere(parts, "knee", 0.075, 8, 6, (sx, sy + 0.08, 0.24), trim, scale=(0.9, 0.65, 1.0))

    # Belt & pelvis armor
    add_box(parts, "belt", (0.42, 0.28, 0.10), (0, 0, 0.40), dark, bevel=0.02)
    add_box(parts, "buckle", (0.12, 0.06, 0.08), (0, 0.14, 0.40), trim, bevel=0.015)

    # Tapered hero breastplate + sternum crest
    add_cyl(parts, "torso", 0.21, 0.28, 0.34, 10, (0, 0, 0.58), armor)
    add_box(parts, "chest_plate", (0.44, 0.16, 0.26), (0, 0.12, 0.60), armor, bevel=0.035)
    add_box(parts, "chest_core", (0.10, 0.06, 0.10), (0, 0.20, 0.62), accent, bevel=0.015)

    # Rear-facing Tactical Thruster Jetpack (-Y back — primary 46-deg camera view!)
    add_box(parts, "pack", (0.36, 0.20, 0.32), (0, -0.21, 0.61), trim, bevel=0.03)
    add_box(parts, "pack_core", (0.14, 0.06, 0.18), (0, -0.32, 0.63), accent, bevel=0.015)
    for sx in [-0.11, 0.11]:
        add_cyl(parts, "thruster", 0.065, 0.045, 0.16, 8, (sx, -0.28, 0.46), dark, rot=(0.28, 0, 0))
        add_cyl(parts, "nozzle_glow", 0.045, 0.035, 0.04, 8, (sx, -0.31, 0.39), accent, rot=(0.28, 0, 0))

    # Oversized angular shoulder pauldrons + upper arms + gauntlets
    for sx in [-1, 1]:
        add_sphere(parts, "pauldron", 0.19, 10, 8, (sx * 0.35, 0, 0.69), armor, scale=(1.12, 1.0, 0.92))
        add_cyl(parts, "pauldron_rim", 0.195, 0.195, 0.045, 10, (sx * 0.35, 0, 0.62), trim)
        add_cyl(parts, "arm", 0.07, 0.08, 0.24, 8, (sx * 0.31, 0.08, 0.52), dark, rot=(-0.55, 0, sx * -0.18))
        add_sphere(parts, "gauntlet", 0.075, 8, 6, (sx * 0.26, 0.18, 0.47), armor)

    # Domed tactical helmet + brow ridge + recessed visor + bright rear crest stripe
    add_sphere(parts, "helm", 0.22, 12, 10, (0, 0.01, 0.91), armor, scale=(0.98, 1.04, 0.94))
    add_box(parts, "visor", (0.28, 0.12, 0.10), (0, 0.17, 0.90), visor, bevel=0.025)
    add_box(parts, "brow", (0.30, 0.10, 0.05), (0, 0.17, 0.97), trim, bevel=0.015)
    add_box(parts, "crest", (0.07, 0.30, 0.08), (0, -0.02, 1.09), accent, bevel=0.015)
    for sx in [-1, 1]:
        add_cyl(parts, "ear", 0.058, 0.058, 0.065, 8, (sx * 0.22, 0, 0.90), dark, rot=(0, math.pi * 0.5, 0))

    export_model(parts, "trooper.glb", normalize_height=1.0)


# ============================================================================
# 2. Horde Armored Shield Knight (faces -Y in Blender -> +Z in Three.js)
# ============================================================================
def build_knight():
    clear_scene()
    parts = []
    armor = (1.0, 1.0, 1.0, 1.0)
    trim = (0.72, 0.68, 0.64, 0.0)
    dark = (0.20, 0.18, 0.20, 0.0)
    steel = (0.86, 0.90, 0.95, 0.0)

    # Marching armored legs & boots
    add_cyl(parts, "leg_l", 0.08, 0.095, 0.34, 6, (-0.13, -0.05, 0.18), dark, rot=(-0.22, 0, 0))
    add_cyl(parts, "leg_r", 0.08, 0.095, 0.34, 6, (0.13, 0.05, 0.18), dark, rot=(0.22, 0, 0))
    add_box(parts, "boot_l", (0.14, 0.20, 0.09), (-0.13, -0.09, 0.045), dark, bevel=0.015)
    add_box(parts, "boot_r", (0.14, 0.20, 0.09), (0.13, 0.02, 0.045), dark, bevel=0.015)

    # Flared tasset skirt + breastplate
    add_cyl(parts, "skirt", 0.25, 0.19, 0.18, 8, (0, 0, 0.36), dark)
    add_cyl(parts, "torso", 0.20, 0.26, 0.34, 8, (0, 0, 0.56), armor)
    add_box(parts, "chest", (0.38, 0.16, 0.24), (0, -0.10, 0.58), armor, bevel=0.025)

    # Broad shoulder pauldrons
    for sx in [-1, 1]:
        add_sphere(parts, "pauldron", 0.165, 8, 6, (sx * 0.31, 0, 0.67), armor, scale=(1.08, 1.0, 0.92))

    # Rounded sallet/kettle helmet with flared metallic brim & dark visor slit
    add_sphere(parts, "helm", 0.21, 10, 8, (0, 0, 0.89), armor, scale=(0.96, 1.0, 0.98))
    add_cyl(parts, "brim", 0.27, 0.22, 0.06, 10, (0, -0.01, 0.83), trim)
    add_box(parts, "face", (0.20, 0.12, 0.13), (0, -0.14, 0.80), dark, bevel=0.015)

    # Curved beveled heater/kite shield on right side (+X, -Y)
    add_kite_shield(
        parts, "shield",
        width=0.46, height=0.58, depth=0.06,
        pos=(0.28, -0.27, 0.46),
        rot=(0.06, 0.0, 0.36),
        fill_col=(0.96, 0.92, 0.92, 1.0),
        rim_col=trim,
        boss_col=steel,
    )

    # Wider, flared steel broadsword in left hand (-X, -Y) for crisp 46-deg silhouette
    add_box(parts, "blade", (0.075, 0.13, 0.54), (-0.42, -0.22, 0.56), steel, rot=(-0.55, -0.22, 0), bevel=0.014)
    add_box(parts, "guard", (0.22, 0.07, 0.055), (-0.36, -0.10, 0.38), trim, rot=(-0.55, -0.22, 0), bevel=0.012)

    export_model(parts, "knight.glb", normalize_height=1.0)


# ============================================================================
# 3. Giant Red Shield Boss Knight (faces -Y in Blender -> +Z in Three.js)
# ============================================================================
def build_boss_knight():
    clear_scene()
    parts = []
    armor = (1.0, 1.0, 1.0, 1.0)
    trim = (0.72, 0.68, 0.64, 0.0)
    dark = (0.16, 0.14, 0.18, 0.0)
    steel = (0.90, 0.93, 0.97, 0.0)
    gold = (0.98, 0.80, 0.30, 0.0)

    # Thick juggernaut greaves & armored boots
    for sx, sy, rx in [(-0.18, -0.06, -0.16), (0.18, 0.06, 0.16)]:
        add_box(parts, "boot", (0.20, 0.28, 0.11), (sx, sy - 0.03, 0.055), dark, bevel=0.025)
        add_cyl(parts, "greave", 0.115, 0.13, 0.34, 10, (sx, sy, 0.24), armor, rot=(rx, 0, 0))
        add_sphere(parts, "knee", 0.10, 8, 6, (sx, sy - 0.09, 0.26), gold)

    # Layered tasset skirt + massive broad chestplate
    add_cyl(parts, "skirt", 0.33, 0.25, 0.24, 10, (0, 0, 0.40), armor)
    add_box(parts, "belt", (0.54, 0.36, 0.10), (0, 0, 0.46), dark, bevel=0.02)
    add_box(parts, "buckle", (0.15, 0.09, 0.11), (0, -0.18, 0.46), gold, bevel=0.015)
    add_cyl(parts, "torso", 0.26, 0.36, 0.40, 10, (0, 0, 0.64), armor)
    add_box(parts, "breastplate", (0.56, 0.24, 0.34), (0, -0.14, 0.66), armor, bevel=0.04)

    # Flowing armored cape down the back (+Y)
    add_box(parts, "cape", (0.56, 0.07, 0.64), (0, 0.26, 0.48), (0.58, 0.10, 0.14, 0.0), rot=(0.18, 0, 0), bevel=0.02)

    # Oversized multi-plate juggernaut pauldrons + gauntlets
    for sx in [-1, 1]:
        add_sphere(parts, "pauldron_main", 0.24, 12, 10, (sx * 0.44, -0.02, 0.75), armor, scale=(1.10, 1.0, 0.94))
        add_cyl(parts, "pauldron_rim", 0.245, 0.245, 0.055, 12, (sx * 0.44, -0.02, 0.67), gold)
        add_cyl(parts, "arm", 0.10, 0.11, 0.30, 8, (sx * 0.44, -0.10, 0.52), dark, rot=(-0.4, 0, sx * 0.15))

    # Heavy great-helm with flared brim, deep dark visor, twin horns & gold crest
    add_sphere(parts, "helm", 0.22, 12, 10, (0, -0.02, 0.96), armor, scale=(0.98, 1.02, 1.04))
    add_cyl(parts, "helm_brim", 0.29, 0.23, 0.07, 12, (0, -0.03, 0.89), trim)
    add_box(parts, "visor", (0.22, 0.14, 0.14), (0, -0.18, 0.87), dark, bevel=0.02)
    add_box(parts, "crest", (0.07, 0.38, 0.16), (0, -0.01, 1.15), gold, bevel=0.02)
    for sx in [-1, 1]:
        add_cyl(parts, "horn", 0.055, 0.012, 0.26, 8, (sx * 0.24, -0.04, 1.06), gold, rot=(0.15, sx * 0.55, 0))

    # Giant curved kite/tower shield on right arm (+X, -Y)
    add_kite_shield(
        parts, "boss_shield",
        width=0.62, height=0.78, depth=0.08,
        pos=(0.40, -0.35, 0.48),
        rot=(0.05, 0.0, 0.38),
        fill_col=(0.96, 0.90, 0.90, 1.0),
        rim_col=gold,
        boss_col=gold,
    )

    # Heavy beveled war-greatsword in left hand (-X, -Y)
    add_box(parts, "greatsword_blade", (0.10, 0.19, 0.72), (-0.56, -0.34, 0.44), steel, rot=(-0.85, -0.18, 0), bevel=0.018)
    add_box(parts, "greatsword_guard", (0.32, 0.09, 0.08), (-0.48, -0.16, 0.48), gold, rot=(-0.85, -0.18, 0), bevel=0.015)

    export_model(parts, "boss_knight.glb", normalize_height=1.0)


# ============================================================================
# 3B. Three New Distinct Enemy Silhouettes (faces -Y in Blender -> +Z in Three.js)
# ============================================================================
def build_enemy_drone():
    """Hovering Armored Plasma Drone / Laser Walker."""
    clear_scene()
    parts = []
    armor = (1.0, 1.0, 1.0, 1.0)
    dark = (0.18, 0.20, 0.26, 0.0)
    steel = (0.78, 0.84, 0.92, 0.0)
    eye = (0.35, 0.98, 1.0, 0.0)

    # Hovering core chassis + upper cowl
    add_cyl(parts, "hull", 0.30, 0.22, 0.28, 10, (0, 0, 0.56), armor)
    add_sphere(parts, "dome", 0.24, 10, 8, (0, 0, 0.70), dark, scale=(1.0, 1.0, 0.65))
    add_sphere(parts, "eye", 0.13, 8, 6, (0, -0.24, 0.58), eye, scale=(1.1, 0.7, 0.9))
    # Swept wing fins & twin forward plasma cannons
    for sx in [-1, 1]:
        add_box(parts, "wing", (0.36, 0.28, 0.07), (sx * 0.42, 0.04, 0.62), armor, rot=(0.12, sx * -0.28, sx * 0.15), bevel=0.015)
        add_cyl(parts, "cannon", 0.05, 0.04, 0.42, 8, (sx * 0.30, -0.24, 0.46), steel, rot=(math.pi * 0.5, 0, 0))
    # Lower hover thruster ring
    add_cyl(parts, "thruster", 0.16, 0.10, 0.18, 8, (0, 0, 0.32), dark)
    add_cyl(parts, "glow", 0.11, 0.08, 0.05, 8, (0, 0, 0.22), eye)
    export_model(parts, "enemy_drone.glb", normalize_height=1.0)


def build_enemy_pod():
    """Organic-Tech Mitosis Splitter Pod."""
    clear_scene()
    parts = []
    armor = (1.0, 1.0, 1.0, 1.0)
    dark = (0.20, 0.14, 0.26, 0.0)
    glow = (0.95, 0.45, 1.0, 0.0)

    # Faceted hex-pod body + twin pulsing mitosis sacs + armored carapace ribs
    add_sphere(parts, "core", 0.34, 8, 6, (0, 0, 0.46), armor, scale=(1.05, 1.05, 1.12))
    for sx in [-1, 1]:
        add_sphere(parts, "sac", 0.20, 8, 6, (sx * 0.28, -0.06, 0.56), glow, scale=(0.95, 0.95, 1.05))
    add_cyl(parts, "base", 0.28, 0.34, 0.22, 6, (0, 0, 0.16), dark)
    for i in range(4):
        a = (i / 4) * math.pi * 2 + 0.4
        add_box(parts, f"spine_{i}", (0.09, 0.09, 0.26), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0.84), dark, rot=(math.sin(a) * 0.3, -math.cos(a) * 0.3, 0), bevel=0.012)
    export_model(parts, "enemy_pod.glb", normalize_height=1.0)


def build_enemy_summoner():
    """Towering Horned Necro Core Obelisk-Mage."""
    clear_scene()
    parts = []
    armor = (1.0, 1.0, 1.0, 1.0)
    dark = (0.16, 0.12, 0.22, 0.0)
    gold = (0.96, 0.78, 0.30, 0.0)
    crystal = (0.85, 0.42, 1.0, 0.0)

    # Tall tapered obelisk robe + armored shoulders + floating crown crystal
    add_cyl(parts, "robe", 0.30, 0.18, 0.62, 6, (0, 0, 0.32), armor)
    add_box(parts, "mantle", (0.58, 0.26, 0.20), (0, 0, 0.64), dark, bevel=0.03)
    for sx in [-1, 1]:
        add_box(parts, "horn_fin", (0.10, 0.14, 0.40), (sx * 0.32, 0, 0.84), gold, rot=(0, sx * -0.25, 0), bevel=0.015)
    add_sphere(parts, "crown_orb", 0.16, 8, 6, (0, 0, 0.92), crystal, scale=(0.9, 0.9, 1.35))
    # Orbiting rune collar
    add_cyl(parts, "rune_ring", 0.38, 0.38, 0.045, 8, (0, 0, 0.72), gold)
    export_model(parts, "enemy_summoner.glb", normalize_height=1.0)


def build_enemy_colossus():
    """Portal-Height Siege Colossus Titan (faces -Y in Blender -> +Z in Three.js)."""
    clear_scene()
    parts = []
    armor = (1.0, 1.0, 1.0, 1.0)
    obsidian = (0.14, 0.13, 0.17, 0.0)
    iron = (0.34, 0.36, 0.42, 0.0)
    steel = (0.88, 0.92, 0.96, 0.0)
    gold = (0.98, 0.80, 0.28, 0.0)
    molten = (1.0, 0.34, 0.08, 0.0)

    # Massive hydraulic titan legs, spiked shin greaves & heavy war-boots
    for sx, sy, rx in [(-0.20, -0.05, -0.14), (0.20, 0.05, 0.14)]:
        add_box(parts, "foot", (0.24, 0.34, 0.11), (sx, sy - 0.04, 0.055), obsidian, bevel=0.025)
        add_box(parts, "toe_plate", (0.20, 0.12, 0.08), (sx, sy - 0.20, 0.04), gold, bevel=0.015)
        add_cyl(parts, "shin", 0.13, 0.15, 0.34, 8, (sx, sy, 0.24), armor, rot=(rx, 0, 0))
        add_box(parts, "knee_guard", (0.18, 0.14, 0.16), (sx, sy - 0.13, 0.34), gold, bevel=0.02)
        add_cyl(parts, "thigh", 0.14, 0.17, 0.24, 8, (sx, sy, 0.44), obsidian)

    # Armored pelvis + towering furnace-core ribcage torso
    add_box(parts, "pelvis", (0.58, 0.36, 0.14), (0, 0, 0.50), obsidian, bevel=0.025)
    add_box(parts, "buckle", (0.16, 0.10, 0.12), (0, -0.19, 0.50), gold, bevel=0.015)
    add_cyl(parts, "torso", 0.30, 0.42, 0.44, 8, (0, 0, 0.72), armor)
    add_box(parts, "chest_fortress", (0.64, 0.28, 0.34), (0, -0.16, 0.76), obsidian, bevel=0.035)
    # Glowing molten furnace reactor core in chest
    add_sphere(parts, "furnace_core", 0.16, 10, 8, (0, -0.28, 0.76), molten, scale=(1.1, 0.65, 1.1))
    add_cyl(parts, "furnace_ring", 0.20, 0.20, 0.05, 8, (0, -0.28, 0.76), gold, rot=(math.pi * 0.5, 0, 0))

    # Towering cathedral shoulder pauldrons + back exhaust chimneys + curved war-horns
    for sx in [-1, 1]:
        add_box(parts, "pauldron", (0.34, 0.36, 0.28), (sx * 0.50, -0.02, 0.88), armor, rot=(0, sx * 0.22, 0), bevel=0.04)
        add_box(parts, "pauldron_trim", (0.36, 0.38, 0.06), (sx * 0.52, -0.02, 0.78), gold, rot=(0, sx * 0.22, 0), bevel=0.015)
        add_cyl(parts, "chimney", 0.065, 0.05, 0.28, 6, (sx * 0.32, 0.22, 1.04), iron, rot=(0.2, sx * 0.18, 0))
        add_cyl(parts, "chimney_glow", 0.048, 0.048, 0.05, 6, (sx * 0.35, 0.25, 1.18), molten)
        add_cyl(parts, "shoulder_horn", 0.065, 0.012, 0.30, 8, (sx * 0.62, -0.06, 1.06), gold, rot=(-0.2, sx * 0.55, 0))
        add_cyl(parts, "arm", 0.11, 0.12, 0.36, 8, (sx * 0.52, -0.10, 0.60), obsidian, rot=(-0.35, 0, sx * 0.12))

    # Crowned Titan War-Helm with blazing molten visor slit & spiked iron crown
    add_box(parts, "head", (0.28, 0.30, 0.26), (0, -0.04, 1.06), obsidian, bevel=0.03)
    add_box(parts, "visor_glow", (0.22, 0.08, 0.065), (0, -0.18, 1.06), molten, bevel=0.01)
    for i in range(-1, 2):
        add_cyl(parts, f"crown_{i}", 0.045, 0.008, 0.20, 6, (i * 0.11, -0.04, 1.26), gold, rot=(0, i * 0.22, 0))

    # Giant Siege Cleaver / War-Hammer in left hand (-X, -Y)
    add_cyl(parts, "haft", 0.045, 0.045, 0.92, 8, (-0.64, -0.34, 0.52), iron, rot=(-0.75, -0.15, 0))
    add_box(parts, "hammer_head", (0.22, 0.38, 0.28), (-0.70, -0.58, 0.30), steel, rot=(-0.75, -0.15, 0), bevel=0.025)
    add_box(parts, "hammer_glow", (0.24, 0.10, 0.20), (-0.70, -0.62, 0.28), molten, rot=(-0.75, -0.15, 0), bevel=0.01)

    # Colossal Iron Fortress Shield on right arm (+X, -Y)
    add_kite_shield(
        parts, "titan_shield",
        width=0.68, height=0.88, depth=0.10,
        pos=(0.48, -0.38, 0.56),
        rot=(0.05, 0.0, 0.38),
        fill_col=(0.24, 0.22, 0.28, 0.0),
        rim_col=gold,
        boss_col=molten,
    )

    export_model(parts, "enemy_colossus.glb", normalize_height=1.0)


# ============================================================================
# 4. Six Unique Sculpted 3D Weapons (barrel points -X in Blender & Three.js)
# ============================================================================
def build_wep_rifle():
    clear_scene()
    parts = []
    gun = (0.22, 0.26, 0.32)
    chrome = (0.74, 0.80, 0.86)
    cyan = (0.25, 0.96, 1.0)

    add_box(parts, "receiver", (0.96, 0.17, 0.23), (0.04, 0, 0.42), gun, bevel=0.025)
    add_box(parts, "stock", (0.42, 0.15, 0.25), (0.62, 0, 0.36), gun, rot=(0, 0.12, 0), bevel=0.025)
    add_box(parts, "grip", (0.12, 0.11, 0.24), (0.20, 0, 0.22), gun, rot=(0, 0.22, 0), bevel=0.018)
    add_box(parts, "mag", (0.13, 0.10, 0.28), (-0.14, 0, 0.21), chrome, rot=(0, -0.18, 0), bevel=0.015)
    add_cyl(parts, "barrel", 0.055, 0.055, 0.56, 10, (-0.66, 0, 0.44), chrome, rot=(0, math.pi * 0.5, 0))
    add_box(parts, "muzzle", (0.14, 0.13, 0.14), (-0.94, 0, 0.44), gun, bevel=0.02)
    add_box(parts, "optic", (0.22, 0.12, 0.12), (0.10, 0, 0.60), gun, bevel=0.02)
    add_box(parts, "lens", (0.04, 0.09, 0.08), (-0.01, 0, 0.60), cyan, bevel=0.008)
    add_box(parts, "vent", (0.48, 0.20, 0.06), (-0.24, 0, 0.45), cyan, bevel=0.012)
    export_model(parts, "wep_rifle.glb", normalize_height=None, center_xy=True, ground_z=False)


def build_wep_machinegun():
    clear_scene()
    parts = []
    gun = (0.22, 0.24, 0.28)
    steel = (0.68, 0.72, 0.78)
    gold = (1.0, 0.82, 0.25)

    add_cyl(parts, "housing", 0.21, 0.23, 0.54, 12, (0.34, 0, 0.42), gun, rot=(0, math.pi * 0.5, 0), bevel=0.02)
    for i in range(6):
        a = (i / 6) * math.pi * 2
        add_cyl(parts, f"barrel_{i}", 0.038, 0.038, 1.00, 6,
                (-0.38, math.sin(a) * 0.118, 0.42 + math.cos(a) * 0.118),
                steel, rot=(0, math.pi * 0.5, 0))
    add_cyl(parts, "clamp1", 0.175, 0.175, 0.08, 12, (-0.18, 0, 0.42), gold, rot=(0, math.pi * 0.5, 0))
    add_cyl(parts, "clamp2", 0.175, 0.175, 0.08, 12, (-0.70, 0, 0.42), gold, rot=(0, math.pi * 0.5, 0))
    add_cyl(parts, "drum", 0.21, 0.21, 0.28, 12, (0.22, -0.05, 0.16), gun, rot=(math.pi * 0.5, 0, 0), bevel=0.02)
    add_box(parts, "chute", (0.14, 0.14, 0.18), (0.22, -0.06, 0.29), gold, bevel=0.015)
    add_box(parts, "handle_top", (0.56, 0.07, 0.06), (0.18, 0, 0.72), gun, bevel=0.015)
    add_box(parts, "handle_r", (0.06, 0.07, 0.18), (0.42, 0, 0.62), gun, bevel=0.012)
    add_box(parts, "handle_f", (0.06, 0.07, 0.18), (-0.06, 0, 0.62), gun, bevel=0.012)
    export_model(parts, "wep_machinegun.glb", normalize_height=None, center_xy=True, ground_z=False)


def build_wep_shotgun():
    clear_scene()
    parts = []
    gun = (0.24, 0.25, 0.29)
    steel = (0.68, 0.72, 0.78)
    orange = (1.0, 0.48, 0.18)

    add_box(parts, "receiver", (0.68, 0.25, 0.28), (0.18, 0, 0.42), gun, bevel=0.03)
    add_box(parts, "stock", (0.38, 0.19, 0.22), (0.66, 0, 0.34), gun, rot=(0, 0.22, 0), bevel=0.025)
    for sy in [-0.088, 0.088]:
        add_cyl(parts, "barrel", 0.076, 0.082, 0.86, 10, (-0.52, sy, 0.46), steel, rot=(0, math.pi * 0.5, 0))
        add_cyl(parts, "choke", 0.108, 0.078, 0.17, 10, (-0.94, sy, 0.46), orange, rot=(0, math.pi * 0.5, 0))
    add_box(parts, "pump", (0.44, 0.25, 0.14), (-0.38, 0, 0.30), orange, bevel=0.025)
    add_box(parts, "heatshield", (0.58, 0.23, 0.05), (-0.22, 0, 0.59), gun, bevel=0.012)
    export_model(parts, "wep_shotgun.glb", normalize_height=None, center_xy=True, ground_z=False)


def build_wep_sniper():
    clear_scene()
    parts = []
    gun = (0.20, 0.22, 0.28)
    chrome = (0.78, 0.82, 0.90)
    violet = (0.82, 0.40, 1.0)

    add_box(parts, "chassis", (0.66, 0.17, 0.23), (0.52, 0, 0.38), gun, bevel=0.025)
    add_box(parts, "rail_top", (1.42, 0.11, 0.068), (-0.38, 0, 0.50), chrome, bevel=0.015)
    add_box(parts, "rail_bot", (1.42, 0.11, 0.068), (-0.38, 0, 0.34), chrome, bevel=0.015)
    add_box(parts, "core", (1.26, 0.08, 0.068), (-0.32, 0, 0.42), violet, bevel=0.012)
    for cx in [0.05, -0.25, -0.55, -0.85]:
        add_box(parts, "collar", (0.065, 0.18, 0.26), (cx, 0, 0.42), gun, bevel=0.012)
    add_cyl(parts, "scope", 0.068, 0.056, 0.56, 10, (0.30, 0, 0.64), gun, rot=(0, math.pi * 0.5, 0))
    add_cyl(parts, "lens", 0.060, 0.060, 0.06, 10, (0.02, 0, 0.64), violet, rot=(0, math.pi * 0.5, 0))
    export_model(parts, "wep_sniper.glb", normalize_height=None, center_xy=True, ground_z=False)


def build_wep_rocket():
    clear_scene()
    parts = []
    gun = (0.22, 0.24, 0.28)
    steel = (0.64, 0.68, 0.74)
    crimson = (1.0, 0.22, 0.41)

    add_box(parts, "pod", (0.94, 0.46, 0.46), (0.06, 0, 0.46), gun, bevel=0.035)
    add_box(parts, "collar_f", (0.11, 0.52, 0.52), (-0.36, 0, 0.46), steel, bevel=0.02)
    add_box(parts, "collar_r", (0.11, 0.52, 0.52), (0.46, 0, 0.46), steel, bevel=0.02)
    for rz in [0.34, 0.58]:
        for ry in [-0.12, 0.12]:
            add_cyl(parts, "warhead", 0.095, 0.008, 0.34, 10, (-0.56, ry, rz), crimson, rot=(0, -math.pi * 0.5, 0))
    add_box(parts, "designator", (0.28, 0.16, 0.13), (0.02, 0, 0.74), crimson, bevel=0.02)
    add_box(parts, "grip", (0.14, 0.12, 0.20), (0.16, 0, 0.14), gun, bevel=0.018)
    export_model(parts, "wep_rocket.glb", normalize_height=None, center_xy=True, ground_z=False)


def build_wep_laser():
    clear_scene()
    parts = []
    body = (0.80, 0.86, 0.90)
    dark = (0.20, 0.24, 0.28)
    emerald = (0.24, 1.0, 0.60)

    add_cyl(parts, "emitter", 0.15, 0.19, 0.66, 10, (0.38, 0, 0.42), body, rot=(0, math.pi * 0.5, 0), bevel=0.02)
    add_box(parts, "battery", (0.26, 0.24, 0.32), (0.76, 0, 0.42), dark, bevel=0.025)
    for i in range(3):
        a = (i / 3) * math.pi * 2
        add_box(parts, f"prong_{i}", (0.86, 0.075, 0.068),
                (-0.30, math.sin(a) * 0.16, 0.42 + math.cos(a) * 0.16), body, bevel=0.015)
    add_sphere(parts, "crystal", 0.17, 6, 4, (-0.28, 0, 0.42), emerald, scale=(1.75, 0.85, 0.85))
    add_cyl(parts, "aperture", 0.18, 0.18, 0.08, 6, (-0.78, 0, 0.42), emerald, rot=(0, math.pi * 0.5, 0))
    export_model(parts, "wep_laser.glb", normalize_height=None, center_xy=True, ground_z=False)


def build_proj_rocket():
    """3D Flying Rocket oriented along -Y in Blender -> +Z in Three.js."""
    clear_scene()
    parts = []
    silver = (0.84, 0.88, 0.92)
    crimson = (1.0, 0.22, 0.41)
    flame = (1.0, 0.72, 0.16)

    add_cyl(parts, "body", 0.16, 0.16, 0.92, 10, (0, 0, 0), silver, rot=(math.pi * 0.5, 0, 0))
    add_cyl(parts, "nose", 0.17, 0.008, 0.44, 10, (0, -0.66, 0), crimson, rot=(-math.pi * 0.5, 0, 0))
    add_box(parts, "fin_h", (0.58, 0.28, 0.05), (0, 0.34, 0), crimson, bevel=0.012)
    add_box(parts, "fin_v", (0.05, 0.28, 0.58), (0, 0.34, 0), crimson, bevel=0.012)
    add_cyl(parts, "plume", 0.14, 0.01, 0.38, 8, (0, 0.72, 0), flame, rot=(math.pi * 0.5, 0, 0))
    export_model(parts, "proj_rocket.glb", normalize_height=None, center_xy=True, ground_z=False)


if __name__ == "__main__":
    build_trooper()
    build_knight()
    build_boss_knight()
    build_enemy_drone()
    build_enemy_pod()
    build_enemy_summoner()
    build_enemy_colossus()
    build_wep_rifle()
    build_wep_machinegun()
    build_wep_shotgun()
    build_wep_sniper()
    build_wep_rocket()
    build_wep_laser()
    build_proj_rocket()
    print("All 13 Blender GLB models generated successfully!")
