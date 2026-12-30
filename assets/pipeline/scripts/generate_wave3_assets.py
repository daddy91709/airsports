"""
AirSports Headless Blender (`bpy`) Wave 3 Asset Generator.

Generates:
1. `kayak_boat.glb`    — Sleek sculpted white-water river kayak (tintable hull, cockpit coaming, nose guard).
2. `kayak_paddle.glb`  — Double-bladed kayak paddle with graphite shaft & scooped blades.
3. `sumo_belt.glb`     — Traditional Sumo mawashi waist belt with sculpted rear ceremonial knot.
4. `jetski.glb`        — Sport personal watercraft / wave runner with V-hull, visor, handlebar & jet nozzle.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_wave3_assets.py
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix, Vector
except ImportError:
    print(
        "[generate_wave3_assets.py] Error: run with assets/pipeline/.venv/bin/python",
        file=sys.stderr,
    )
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def make_mat(name: str, roughness=0.34, metallic=0.12) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def stamp(bm_dst, col_layer, sub_bm, hex_color: str, smooth=True):
    bmesh.ops.recalc_face_normals(sub_bm, faces=sub_bm.faces)
    rgba = hex_to_srgb_rgba(hex_color)
    vmap = {v.index: bm_dst.verts.new(v.co) for v in sub_bm.verts}
    for f in sub_bm.faces:
        try:
            nf = bm_dst.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            continue
        nf.smooth = smooth
        for lp in nf.loops:
            lp[col_layer] = rgba
    sub_bm.free()


def add_box(bm_dst, col_layer, sx, sy, sz, loc=(0, 0, 0), rot=(0, 0, 0), color="#ffffff", smooth=False):
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    m = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.transform(sub, matrix=m, verts=sub.verts)
    stamp(bm_dst, col_layer, sub, color, smooth=smooth)


def add_cyl(bm_dst, col_layer, r1, r2, depth, segs=14, loc=(0, 0, 0), rot=(0, 0, 0), color="#ffffff", smooth=True):
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    m = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(sub, matrix=m, verts=sub.verts)
    stamp(bm_dst, col_layer, sub, color, smooth=smooth)


def add_loft(bm_dst, col_layer, rings, band_colors, cap_start=True, cap_end=True, smooth=True):
    bm_rings = []
    for r in rings:
        bm_rings.append([bm_dst.verts.new(p) for p in r])
    n = len(bm_rings[0])
    for idx in range(len(bm_rings) - 1):
        a = bm_rings[idx]
        b = bm_rings[idx + 1]
        rgba = hex_to_srgb_rgba(band_colors[min(idx, len(band_colors) - 1)])
        for i in range(n):
            ni = (i + 1) % n
            try:
                f = bm_dst.faces.new((a[i], a[ni], b[ni], b[i]))
            except ValueError:
                continue
            f.smooth = smooth
            for lp in f.loops:
                lp[col_layer] = rgba
    if cap_start:
        rgba0 = hex_to_srgb_rgba(band_colors[0])
        try:
            f = bm_dst.faces.new(list(reversed(bm_rings[0])))
            f.smooth = smooth
            for lp in f.loops:
                lp[col_layer] = rgba0
        except ValueError:
            pass
    if cap_end:
        rgba1 = hex_to_srgb_rgba(band_colors[-1])
        try:
            f = bm_dst.faces.new(bm_rings[-1])
            f.smooth = smooth
            for lp in f.loops:
                lp[col_layer] = rgba1
        except ValueError:
            pass


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export_bm(bm, name: str, out_path: str, roughness=0.34, metallic=0.14):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat(f"{name}Mat", roughness=roughness, metallic=metallic))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_texcoords=False,
        export_materials="EXPORT",
    )
    tris = sum(max(0, len(p.vertices) - 2) for p in mesh.polygons)
    kb = os.path.getsize(out_path) / 1024.0
    print(f"[generate_wave3_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def build_kayak_boat(out_path: str):
    """Streamlined white-water river kayak (bow toward +Y Blender / -Z Three.js)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Lofted hull profile (stations along Y from stern -1.35 to bow +1.42)
    # Near-white upper hull (#f8fafc) tints vividly with player themeColor; dark keel & cockpit trim
    stations = [
        (-1.35, 0.05, 0.06, 0.24),
        (-1.05, 0.24, 0.18, 0.22),
        (-0.55, 0.44, 0.24, 0.22),
        (0.00, 0.48, 0.25, 0.22),
        (0.55, 0.42, 0.24, 0.23),
        (1.05, 0.22, 0.18, 0.25),
        (1.42, 0.04, 0.06, 0.30),
    ]
    segs = 12
    rings = []
    for y, rx, rz, cz in stations:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            cx = math.cos(a) * rx
            sz = math.sin(a) * rz
            # Slight flat bottom & peaked deck
            if sz < 0:
                sz *= 0.85
            ring.append((cx, y, cz + sz))
        rings.append(ring)

    add_loft(
        bm,
        col,
        rings,
        band_colors=["#e2e8f0", "#f8fafc", "#ffffff", "#ffffff", "#f8fafc", "#cbd5e1"],
        cap_start=True,
        cap_end=True,
        smooth=True,
    )

    # Raised cockpit coaming rim + dark interior seat well
    coam_segs = 16
    for i in range(coam_segs):
        a = (i / coam_segs) * math.tau
        tx = math.cos(a) * 0.31
        ty = math.sin(a) * 0.42 - 0.04
        add_box(bm, col, 0.07, 0.12, 0.09, loc=(tx, ty, 0.47), rot=(0, 0, a), color="#1e293b", smooth=True)
    add_cyl(bm, col, 0.28, 0.28, 0.06, segs=14, loc=(0, -0.04, 0.44), color="#0f172a")

    # Bow & stern bumper caps + grab loops
    add_box(bm, col, 0.11, 0.12, 0.12, loc=(0, 1.38, 0.30), color="#1e293b")
    add_box(bm, col, 0.11, 0.12, 0.12, loc=(0, -1.32, 0.24), color="#1e293b")
    # Crisp white-bright deck racing stripe
    add_box(bm, col, 0.12, 0.65, 0.04, loc=(0, 0.72, 0.46), rot=(0.06, 0, 0), color="#fef08a")

    export_bm(bm, "kayak_boat", out_path, roughness=0.28, metallic=0.08)


def build_kayak_paddle(out_path: str):
    """Double-bladed kayak paddle centered at origin, shaft along X axis."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Graphite shaft along X
    add_cyl(bm, col, 0.022, 0.022, 1.72, segs=10, loc=(0, 0, 0), rot=(0, math.pi / 2, 0), color="#1e293b")
    # Grip sleeves
    add_cyl(bm, col, 0.028, 0.028, 0.22, segs=10, loc=(-0.34, 0, 0), rot=(0, math.pi / 2, 0), color="#475569")
    add_cyl(bm, col, 0.028, 0.028, 0.22, segs=10, loc=(0.34, 0, 0), rot=(0, math.pi / 2, 0), color="#475569")
    # Left & right feathered paddle blades (slightly angled for realism)
    for sx, tilt in ((-1.0, 0.24), (1.0, -0.24)):
        add_box(bm, col, 0.42, 0.025, 0.17, loc=(sx * 0.98, 0, 0), rot=(tilt, 0, 0), color="#facc15", smooth=True)
        add_box(bm, col, 0.14, 0.028, 0.15, loc=(sx * 1.15, 0, 0), rot=(tilt, 0, 0), color="#f97316", smooth=True)

    export_bm(bm, "kayak_paddle", out_path, roughness=0.32, metallic=0.12)


def build_sumo_belt(out_path: str):
    """Traditional Sumo mawashi waist belt ring + sculpted ceremonial rear knot."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Thick segmented torus waist band (white-tintable for player themeColor!)
    segs = 18
    r_major = 0.34
    for i in range(segs):
        a = (i / segs) * math.tau
        tx = math.cos(a) * r_major
        ty = math.sin(a) * r_major
        add_box(bm, col, 0.095, 0.145, 0.14, loc=(tx, ty, 0.0), rot=(0, 0, a), color="#f8fafc", smooth=True)
    # Dark accent lower trim cord
    for i in range(segs):
        a = (i / segs) * math.tau
        tx = math.cos(a) * (r_major + 0.01)
        ty = math.sin(a) * (r_major + 0.01)
        add_box(bm, col, 0.03, 0.14, 0.03, loc=(tx, ty, -0.065), rot=(0, 0, a), color="#1e293b", smooth=False)

    # Rear ceremonial mawashi knot (-Y in Blender -> +Z rear in Three.js)
    add_box(bm, col, 0.22, 0.11, 0.18, loc=(0, -r_major - 0.055, 0.01), color="#ffffff", smooth=True)
    add_box(bm, col, 0.14, 0.09, 0.11, loc=(-0.11, -r_major - 0.08, 0.04), rot=(0, 0.35, -0.25), color="#e2e8f0", smooth=True)
    add_box(bm, col, 0.14, 0.09, 0.11, loc=(0.11, -r_major - 0.08, 0.04), rot=(0, -0.35, 0.25), color="#e2e8f0", smooth=True)

    # Front ceremonial apron flaps (+Y in Blender -> -Z front in Three.js)
    for fx in (-0.10, 0.0, 0.10):
        add_box(bm, col, 0.065, 0.04, 0.15, loc=(fx, r_major + 0.03, -0.09), rot=(0.15, 0, 0), color="#fde047", smooth=False)

    export_bm(bm, "sumo_belt", out_path, roughness=0.45, metallic=0.05)


def build_jetski(out_path: str):
    """Sport Jet Ski / Wave Runner (bow toward +Y Blender / -Z Three.js)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Sculpted V-hull lower body (dark slate & crisp white chine)
    hull_stations = [
        (-1.25, 0.44, 0.18, 0.18),
        (-0.70, 0.56, 0.22, 0.20),
        (0.00, 0.58, 0.24, 0.21),
        (0.68, 0.48, 0.25, 0.24),
        (1.18, 0.24, 0.20, 0.30),
        (1.48, 0.06, 0.10, 0.36),
    ]
    segs = 10
    rings = []
    for y, rx, rz, cz in hull_stations:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            cx = math.cos(a) * rx
            sz = math.sin(a) * rz
            # Sharp V-bottom keel
            if sz < 0:
                sz *= 1.15
                cx *= 0.82
            ring.append((cx, y, cz + sz))
        rings.append(ring)

    add_loft(
        bm,
        col,
        rings,
        band_colors=["#334155", "#f8fafc", "#ffffff", "#ffffff", "#e2e8f0"],
        cap_start=True,
        cap_end=True,
        smooth=True,
    )

    # Raised raked nose hood / front cowling (white tintable!)
    add_box(bm, col, 0.62, 0.86, 0.28, loc=(0, 0.56, 0.52), rot=(-0.22, 0, 0), color="#ffffff", smooth=True)
    # Dark tinted aero windscreen visor
    add_box(bm, col, 0.46, 0.32, 0.14, loc=(0, 0.48, 0.72), rot=(-0.48, 0, 0), color="#0f172a", smooth=True)

    # Steering column & wide sport handlebar + neon grips
    add_cyl(bm, col, 0.055, 0.07, 0.30, segs=10, loc=(0, 0.22, 0.68), rot=(-0.32, 0, 0), color="#334155")
    add_cyl(bm, col, 0.030, 0.030, 0.78, segs=10, loc=(0, 0.15, 0.80), rot=(0, math.pi / 2, 0), color="#cbd5e1")
    add_cyl(bm, col, 0.038, 0.038, 0.16, segs=10, loc=(-0.36, 0.15, 0.80), rot=(0, math.pi / 2, 0), color="#facc15")
    add_cyl(bm, col, 0.038, 0.038, 0.16, segs=10, loc=(0.36, 0.15, 0.80), rot=(0, math.pi / 2, 0), color="#facc15")

    # Sculpted padded dark racing saddle seat
    add_box(bm, col, 0.38, 0.94, 0.22, loc=(0, -0.40, 0.50), color="#1e293b", smooth=True)
    add_box(bm, col, 0.40, 0.24, 0.16, loc=(0, -0.82, 0.55), rot=(0.18, 0, 0), color="#334155", smooth=True)

    # Side footwell gunwales & rear hydro-jet thruster nozzle
    for sx in (-1.0, 1.0):
        add_box(bm, col, 0.14, 1.25, 0.14, loc=(sx * 0.46, -0.25, 0.40), color="#e2e8f0", smooth=True)
    add_cyl(bm, col, 0.11, 0.08, 0.28, segs=10, loc=(0, -1.28, 0.16), rot=(math.pi / 2, 0, 0), color="#0f172a")
    add_cyl(bm, col, 0.065, 0.065, 0.12, segs=10, loc=(0, -1.40, 0.16), rot=(math.pi / 2, 0, 0), color="#38bdf8")

    export_bm(bm, "jetski", out_path, roughness=0.25, metallic=0.20)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    raw_dir = os.path.normpath(os.path.join(here, "..", "raw"))
    build_kayak_boat(os.path.join(raw_dir, "kayak_boat.glb"))
    build_kayak_paddle(os.path.join(raw_dir, "kayak_paddle.glb"))
    build_sumo_belt(os.path.join(raw_dir, "sumo_belt.glb"))
    build_jetski(os.path.join(raw_dir, "jetski.glb"))


if __name__ == "__main__":
    main()
