"""
AirSports Headless Blender (`bpy`) Wave 2 Asset Generator.

Generates:
1. `cornhole_board.glb` — Sloped cedar cornhole board with crisp circular hole & painted stripes.
2. `cornhole_bag.glb`   — Plump stitched square beanbag pillow (white tintable for team colors).
3. `biplane.glb`        — Stylized open-cockpit biplane with twin wings, tail fin, struts & wheels.
4. `frying_pan.glb`     — Sleek frying pan with flared rim, handle & dark cooking surface.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_wave2_assets.py
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix
except ImportError:
    print(
        "[generate_wave2_assets.py] Error: run with assets/pipeline/.venv/bin/python",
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


def make_mat(name: str, roughness=0.38, metallic=0.1) -> bpy.types.Material:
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
    rgba = hex_to_srgb_rgba(hex_str=hex_color)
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


def add_cyl(bm_dst, col_layer, r1, r2, depth, segs=16, loc=(0, 0, 0), rot=(0, 0, 0), color="#ffffff", smooth=True):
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


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export_bm(bm, name: str, out_path: str, roughness=0.38, metallic=0.1):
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
    print(f"[generate_wave2_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def build_cornhole_board(out_path: str):
    """Sloped wooden cornhole board (0.96m wide x 1.72m long, deck facing player at -Y Blender / +Z Three)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    w = 0.96
    l = 1.72
    thick = 0.05
    # Outer wood skirt walls
    add_box(bm, col, 0.06, l, 0.12, loc=(-w / 2 + 0.03, 0, -0.035), color="#78350f")
    add_box(bm, col, 0.06, l, 0.12, loc=(w / 2 - 0.03, 0, -0.035), color="#78350f")
    add_box(bm, col, w, 0.06, 0.12, loc=(0, -l / 2 + 0.03, -0.035), color="#78350f")
    add_box(bm, col, w, 0.06, 0.12, loc=(0, l / 2 - 0.03, -0.035), color="#78350f")

    # Top deck slab built as clean plates leaving an exact circular hole at y = +0.46, r = 0.12
    hole_y = 0.46
    hole_r = 0.12
    lower_len = (hole_y - hole_r) - (-l / 2)
    lower_cy = -l / 2 + lower_len / 2
    add_box(bm, col, w - 0.015, lower_len, thick, loc=(0, lower_cy, 0), color="#d97706")
    # Bold painted diagonal V-stripes & center stripe facing the player
    add_box(bm, col, 0.075, 0.80, 0.010, loc=(-0.22, -0.24, 0.026), rot=(0, 0, 0.34), color="#fef3c7")
    add_box(bm, col, 0.075, 0.80, 0.010, loc=(0.22, -0.24, 0.026), rot=(0, 0, -0.34), color="#fef3c7")
    add_box(bm, col, 0.046, 0.62, 0.010, loc=(0, -0.48, 0.026), color="#ef4444")

    # Upper deck strip (above hole)
    upper_len = (l / 2) - (hole_y + hole_r)
    upper_cy = l / 2 - upper_len / 2
    add_box(bm, col, w - 0.015, upper_len, thick, loc=(0, upper_cy, 0), color="#d97706")
    # Left & right strips flanking hole
    side_w = (w / 2 - hole_r) - 0.006
    add_box(bm, col, side_w, hole_r * 2, thick, loc=(-hole_r - side_w / 2, hole_y, 0), color="#d97706")
    add_box(bm, col, side_w, hole_r * 2, thick, loc=(hole_r + side_w / 2, hole_y, 0), color="#d97706")

    # Circular trim ring around hole + dark interior pit cylinder
    segs = 24
    for i in range(segs):
        a = (i / segs) * math.tau
        tx = math.cos(a) * (hole_r + 0.014)
        ty = hole_y + math.sin(a) * (hole_r + 0.014)
        add_box(bm, col, 0.038, 0.040, 0.014, loc=(tx, ty, 0.024), rot=(0, 0, a), color="#fef3c7")
    add_cyl(bm, col, hole_r - 0.003, hole_r - 0.003, 0.085, segs=24, loc=(0, hole_y, -0.025), color="#111827")

    # Rear folding support legs (under raised +Y back end)
    add_box(bm, col, 0.075, 0.075, 0.42, loc=(-0.34, 0.62, -0.21), rot=(-0.22, 0, 0), color="#92400e")
    add_box(bm, col, 0.075, 0.075, 0.42, loc=(0.34, 0.62, -0.21), rot=(-0.22, 0, 0), color="#92400e")

    # POSITIVE +13.5 deg around X lifts +Y (hole/rear) UP and lowers -Y (front) DOWN toward the player!
    bmesh.ops.transform(
        bm,
        matrix=Matrix.Translation((0, 0, 0.30)) @ Euler((math.radians(13.5), 0, 0), "XYZ").to_matrix().to_4x4(),
        verts=bm.verts,
    )
    export_bm(bm, "cornhole_board", out_path, roughness=0.45, metallic=0.04)


def build_cornhole_bag(out_path: str):
    """Plump square beanbag pillow (0.16 x 0.16 x 0.046m), near-white for clean theme color tinting."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    bmesh.ops.subdivide_edges(sub, edges=sub.edges[:], cuts=3, use_grid_fill=True)
    for v in sub.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        # Soft pillow puffiness: thicker in center, pinched seams on edges
        puff = math.cos(nx * 1.15) * math.cos(ny * 1.15)
        edge_round = 1.0 - 0.12 * (nx * nx * ny * ny)
        v.co.x = v.co.x * 0.175 * edge_round
        v.co.y = v.co.y * 0.175 * edge_round
        v.co.z = v.co.z * (0.048 * (0.58 + 0.62 * max(0.0, puff)))
    stamp(bm, col, sub, "#f8fafc", smooth=True)
    export_bm(bm, "cornhole_bag", out_path, roughness=0.72, metallic=0.02)


def build_biplane(out_path: str):
    """Stylized double-wing propeller biplane facing -Y Blender (+Z Three / flipped accordingly)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Fuselage (tapered retro body, near-white so player theme color pops cleanly)
    add_cyl(bm, col, 0.28, 0.34, 1.35, segs=12, loc=(0, 0.55, 0.0), rot=(math.pi / 2, 0, 0), color="#f1f5f9")
    add_cyl(bm, col, 0.13, 0.28, 1.55, segs=12, loc=(0, -0.88, 0.04), rot=(math.pi / 2, 0, 0), color="#e2e8f0")
    # Engine cowling + spinner cone
    add_cyl(bm, col, 0.36, 0.34, 0.32, segs=12, loc=(0, 1.30, 0.0), rot=(math.pi / 2, 0, 0), color="#e2e8f0")
    add_cyl(bm, col, 0.14, 0.03, 0.24, segs=10, loc=(0, 1.55, 0.0), rot=(math.pi / 2, 0, 0), color="#facc15")
    # Open cockpit dark coaming ring
    add_cyl(bm, col, 0.26, 0.26, 0.10, segs=12, loc=(0, -0.05, 0.24), color="#334155")
    # Lower wing
    add_box(bm, col, 2.95, 0.58, 0.09, loc=(0, 0.35, -0.18), color="#f8fafc", smooth=True)
    # Upper wing
    add_box(bm, col, 3.25, 0.60, 0.09, loc=(0, 0.42, 0.56), color="#f8fafc", smooth=True)
    # Wing struts
    for sx in (-1.05, 1.05):
        add_cyl(bm, col, 0.03, 0.03, 0.76, segs=6, loc=(sx, 0.38, 0.19), color="#475569")
        add_cyl(bm, col, 0.025, 0.025, 0.66, segs=6, loc=(sx * 0.32, 0.46, 0.28), rot=(0, 0.38 if sx > 0 else -0.38, 0), color="#475569")
    # Tail stabilizers & rudder fin
    add_box(bm, col, 1.32, 0.38, 0.06, loc=(0, -1.48, 0.10), color="#f8fafc", smooth=True)
    add_box(bm, col, 0.07, 0.44, 0.58, loc=(0, -1.52, 0.36), color="#e2e8f0", smooth=True)
    # Landing gear struts + wheels
    for sx in (-0.42, 0.42):
        add_cyl(bm, col, 0.028, 0.028, 0.48, segs=6, loc=(sx * 0.85, 0.55, -0.38), rot=(0, 0.35 if sx > 0 else -0.35, 0), color="#475569")
        add_cyl(bm, col, 0.17, 0.17, 0.09, segs=12, loc=(sx, 0.55, -0.56), rot=(0, math.pi / 2, 0), color="#1e293b")
        add_cyl(bm, col, 0.07, 0.07, 0.10, segs=10, loc=(sx, 0.55, -0.56), rot=(0, math.pi / 2, 0), color="#cbd5e1")
    # Rotate so nose points toward -Z in Three.js (export_yup=True maps Blender +Y to Three -Z)
    export_bm(bm, "biplane", out_path, roughness=0.28, metallic=0.22)


def build_frying_pan(out_path: str):
    """Stylish frying pan centered on pan bowl, handle extending toward +Y Blender (-Z Three)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Outer shell / flared rim (near-white metallic for tinting)
    add_cyl(bm, col, 0.30, 0.37, 0.09, segs=24, loc=(0, 0, 0.045), color="#e2e8f0")
    # Non-stick dark cooking floor recessed inside rim
    add_cyl(bm, col, 0.29, 0.31, 0.03, segs=24, loc=(0, 0, 0.08), color="#1e293b")
    # Metallic handle bracket + wooden grip handle
    add_box(bm, col, 0.075, 0.16, 0.025, loc=(0, -0.40, 0.07), rot=(0.14, 0, 0), color="#cbd5e1")
    add_cyl(bm, col, 0.032, 0.038, 0.36, segs=12, loc=(0, -0.60, 0.11), rot=(math.pi / 2 - 0.14, 0, 0), color="#92400e")
    export_bm(bm, "frying_pan", out_path, roughness=0.30, metallic=0.42)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    raw_dir = os.path.normpath(os.path.join(here, "..", "raw"))
    build_cornhole_board(os.path.join(raw_dir, "cornhole_board.glb"))
    build_cornhole_bag(os.path.join(raw_dir, "cornhole_bag.glb"))
    build_biplane(os.path.join(raw_dir, "biplane.glb"))
    build_frying_pan(os.path.join(raw_dir, "frying_pan.glb"))


if __name__ == "__main__":
    main()
