"""
AirSports Headless Blender (`bpy`) Darts Assets Generator.

Generates two crisp, vertex-colored, smooth-shaded GLB assets:
1. `dartboard.glb` — Regulation 20-sector bristle dartboard (R = 0.2255m, front face at +Z).
2. `dart.glb`      — Sleek metallic dart with steel tip, knurled barrel, shaft & 4 crisp flights
                     (tip at origin pointing toward -Z, total length ~0.16m so sticking into board is exact!).

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_darts_assets.py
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
        "[generate_darts_assets.py] Error: run with the bpy venv:\n"
        "  assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_darts_assets.py",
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


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, roughness: float, metallic: float) -> bpy.types.Material:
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


def stamp_mesh(bm_dst, col_layer, sub_bm, hex_color: str, smooth: bool = False):
    bmesh.ops.recalc_face_normals(sub_bm, faces=sub_bm.faces)
    rgba = hex_to_srgb_rgba(hex_color)
    vmap = {v.index: bm_dst.verts.new(v.co) for v in sub_bm.verts}
    for f in sub_bm.faces:
        try:
            nf = bm_dst.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            continue
        nf.smooth = smooth
        for loop in nf.loops:
            loop[col_layer] = rgba
    sub_bm.free()


def export_glb(bm, name: str, output_path: str, roughness=0.45, metallic=0.12):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat(f"{name}Mat", roughness, metallic))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_texcoords=False,
        export_materials="EXPORT",
    )
    tris = sum(max(0, len(p.vertices) - 2) for p in mesh.polygons)
    kb = os.path.getsize(output_path) / 1024.0
    print(f"[generate_darts_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def add_wedge_ring(bm_dst, col_layer, r_in, r_out, z_front, a0, a1, hex_color, steps=4):
    """Build a crisp flat sector wedge in Blender X-Z plane (front facing -Y -> glTF +Z)."""
    sub = bmesh.new()
    # Blender (x, -z_front, y) maps via export_yup=True -> glTF (x, y, z_front)
    y_b = -z_front
    inner_v = []
    outer_v = []
    for i in range(steps + 1):
        ang = a0 + (a1 - a0) * (i / steps)
        # Clockwise from 12 o'clock (+glTF Y = +Blender Z)
        sx = math.sin(ang)
        sy = math.cos(ang)
        inner_v.append(sub.verts.new((sx * r_in, y_b, sy * r_in)))
        outer_v.append(sub.verts.new((sx * r_out, y_b, sy * r_out)))
    for i in range(steps):
        sub.faces.new([inner_v[i], outer_v[i], outer_v[i + 1], inner_v[i + 1]])
    stamp_mesh(bm_dst, col_layer, sub, hex_color, smooth=False)


def add_disc(bm_dst, col_layer, radius, z_front, hex_color, segments=28):
    sub = bmesh.new()
    y_b = -z_front
    center = sub.verts.new((0.0, y_b, 0.0))
    ring = [
        sub.verts.new((math.cos(2 * math.pi * k / segments) * radius, y_b, math.sin(2 * math.pi * k / segments) * radius))
        for k in range(segments)
    ]
    for k in range(segments):
        nk = (k + 1) % segments
        sub.faces.new([center, ring[nk], ring[k]])
    stamp_mesh(bm_dst, col_layer, sub, hex_color, smooth=False)


def add_ring_wire(bm_dst, col_layer, r_mid, tube_r, z_front, hex_color, segs=40):
    sub = bmesh.new()
    y_b = -z_front
    ring_s = 6
    rings = []
    for i in range(segs):
        ang = 2 * math.pi * i / segs
        cx = math.sin(ang) * r_mid
        cz = math.cos(ang) * r_mid
        nx = math.sin(ang)
        nz = math.cos(ang)
        loop = []
        for k in range(ring_s):
            pa = 2 * math.pi * k / ring_s
            loop.append(
                sub.verts.new((
                    cx + nx * math.cos(pa) * tube_r,
                    y_b + math.sin(pa) * tube_r,
                    cz + nz * math.cos(pa) * tube_r,
                ))
            )
        rings.append(loop)
    for i in range(segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % segs]
        for k in range(ring_s):
            nk = (k + 1) % ring_s
            sub.faces.new([r0[k], r0[nk], r1[nk], r1[k]])
    stamp_mesh(bm_dst, col_layer, sub, hex_color, smooth=True)


def build_dartboard(out_path: str):
    clear_scene()
    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new("Color")

    # Outer charcoal bristle backing cylinder (depth 0.04m, front face at glTF z = 0.0)
    sub_back = bmesh.new()
    bmesh.ops.create_cone(
        sub_back,
        cap_ends=True,
        cap_tris=False,
        segments=40,
        radius1=0.2255,
        radius2=0.2255,
        depth=0.042,
    )
    bmesh.ops.rotate(sub_back, matrix=Matrix.Rotation(math.pi / 2, 3, "X"), verts=sub_back.verts)
    bmesh.ops.translate(sub_back, vec=(0.0, 0.021, 0.0), verts=sub_back.verts)
    stamp_mesh(bm, col_layer, sub_back, "#111827", smooth=True)

    # Outer metallic rim band
    add_ring_wire(bm, col_layer, 0.224, 0.0055, 0.001, "#cbd5e1", segs=44)

    # 20 crisp regulation wedges (single, triple, double)
    for i in range(20):
        a0 = math.radians(i * 18.0 - 9.0)
        a1 = math.radians(i * 18.0 + 9.0)
        is_even = i % 2 == 0
        single_col = "#141923" if is_even else "#f5ebd6"
        ring_col = "#dc2626" if is_even else "#16a34a"

        # Inner single (0.0175 -> 0.095)
        add_wedge_ring(bm, col_layer, 0.0175, 0.095, 0.001, a0, a1, single_col, steps=3)
        # Triple ring (0.095 -> 0.107)
        add_wedge_ring(bm, col_layer, 0.095, 0.107, 0.0014, a0, a1, ring_col, steps=3)
        # Outer single (0.107 -> 0.158)
        add_wedge_ring(bm, col_layer, 0.107, 0.158, 0.001, a0, a1, single_col, steps=3)
        # Double ring (0.158 -> 0.170)
        add_wedge_ring(bm, col_layer, 0.158, 0.170, 0.0014, a0, a1, ring_col, steps=3)

    # Outer Bull (25) green & Bullseye (50) red
    add_disc(bm, col_layer, 0.0175, 0.0018, "#16a34a", segments=24)
    add_disc(bm, col_layer, 0.0085, 0.0022, "#dc2626", segments=20)

    # Subtle silver spider wire rings
    for r in (0.0085, 0.0175, 0.095, 0.107, 0.158, 0.170):
        add_ring_wire(bm, col_layer, r, 0.0011, 0.0026, "#e2e8f0", segs=40)

    # Radial spider dividers
    for i in range(20):
        ang = math.radians(i * 18.0 - 9.0)
        sub_w = bmesh.new()
        bmesh.ops.create_cube(sub_w, size=1.0)
        bmesh.ops.scale(sub_w, vec=(0.0016, 0.0018, 0.1525), verts=sub_w.verts)
        bmesh.ops.translate(sub_w, vec=(0.0, -0.0026, 0.09375), verts=sub_w.verts)
        bmesh.ops.rotate(sub_w, matrix=Matrix.Rotation(-ang, 3, "Y"), verts=sub_w.verts)
        stamp_mesh(bm, col_layer, sub_w, "#cbd5e1", smooth=False)

    export_glb(bm, "dartboard", out_path, roughness=0.52, metallic=0.18)


def build_dart(out_path: str):
    """Build sleek dart aligned along glTF -Z (tip at z = 0, tail at z = +0.165)."""
    clear_scene()
    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new("Color")

    def add_seg_cone(r_tip, r_back, z0, z1, hex_color, segs=16):
        sub = bmesh.new()
        length = z1 - z0
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r_tip,
            radius2=r_back,
            depth=length,
        )
        # Rotate Blender Z cone -> Blender -Y (which exports to glTF +Z tail)
        bmesh.ops.rotate(sub, matrix=Matrix.Rotation(-math.pi / 2, 3, "X"), verts=sub.verts)
        bmesh.ops.translate(sub, vec=(0.0, -(z0 + length * 0.5), 0.0), verts=sub.verts)
        stamp_mesh(bm, col_layer, sub, hex_color, smooth=True)

    # Sharp steel needle tip (z = 0.0 .. 0.028)
    add_seg_cone(0.0005, 0.0026, 0.0, 0.028, "#cbd5e1", segs=12)
    # Chunky smooth metallic barrel (z = 0.028 .. 0.078)
    add_seg_cone(0.0026, 0.0068, 0.028, 0.042, "#94a3b8", segs=16)
    add_seg_cone(0.0068, 0.0064, 0.042, 0.072, "#e2e8f0", segs=16)
    add_seg_cone(0.0064, 0.0038, 0.072, 0.080, "#94a3b8", segs=16)
    # Slender shaft (z = 0.080 .. 0.128)
    add_seg_cone(0.0036, 0.0030, 0.080, 0.128, "#1e293b", segs=12)

    # 4 crisp white cross flights (tinted per player theme color at runtime!)
    for i in range(4):
        ang = i * (math.pi * 0.5)
        sub_f = bmesh.new()
        pts = [
            (0.0025, -0.120, 0.0),
            (0.024, -0.136, 0.0),
            (0.024, -0.162, 0.0),
            (0.0025, -0.166, 0.0),
        ]
        vs = [sub_f.verts.new(p) for p in pts]
        face = sub_f.faces.new(vs)
        res = bmesh.ops.extrude_face_region(sub_f, geom=[face])
        ext_vs = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(sub_f, vec=(0.0, 0.0, 0.0018), verts=ext_vs)
        bmesh.ops.translate(sub_f, vec=(0.0, 0.0, -0.0009), verts=sub_f.verts)
        bmesh.ops.rotate(sub_f, matrix=Matrix.Rotation(ang, 3, "Y"), verts=sub_f.verts)
        stamp_mesh(bm, col_layer, sub_f, "#f8fafc", smooth=False)

    export_glb(bm, "dart", out_path, roughness=0.28, metallic=0.45)


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    out_dir = os.path.normpath(os.path.join(script_dir, "..", "raw"))
    os.makedirs(out_dir, exist_ok=True)
    print(f"[generate_darts_assets] Blender bpy {bpy.app.version_string} -> {out_dir}")
    build_dartboard(os.path.join(out_dir, "dartboard.glb"))
    build_dart(os.path.join(out_dir, "dart.glb"))


if __name__ == "__main__":
    main()
