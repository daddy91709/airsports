"""
AirSports Headless Blender (`bpy`) Archery Assets Generator.

Generates 3 smooth, colorful, vertex-colored GLB props:
1. `archery_target.glb` — Straw boss, wooden tripod easel, regulation 5-color Olympic 10-ring face.
2. `archery_bow.glb`    — Sculpted recurve bow with dark grip, teal/emerald limbs & taut string.
3. `arrow.glb`          — Slender shaft, steel broadhead tip, vibrant red/gold fletching vanes.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_archery_assets.py
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix, Vector
except ImportError:
    print("[generate_archery_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def make_mat(name: str, roughness=0.45, metallic=0.08) -> bpy.types.Material:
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


def export_glb(bm, name: str, out_path: str, roughness=0.46, metallic=0.08):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat(f"{name}Mat", roughness, metallic))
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
    print(f"[generate_archery_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def create_target(out_path: str):
    """Target origin at floor (z=0 in Blender -> y=0 in glTF), face center at z=1.32 facing -Y (glTF +Z)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    cx, cy, cz = 0.0, 0.0, 1.32
    # Straw boss drum (radius 0.68m, thickness 0.22m)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=36,
        radius1=0.68,
        radius2=0.68,
        depth=0.22,
        matrix=Matrix.Translation((cx, cy + 0.04, cz)) @ Euler((math.pi / 2, 0, 0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#d4a359", smooth=True)

    # Outer braided straw rim ring
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=36,
        radius1=0.70,
        radius2=0.70,
        depth=0.05,
        matrix=Matrix.Translation((cx, cy - 0.04, cz)) @ Euler((math.pi / 2, 0, 0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#b6833c", smooth=True)

    # Regulation Olympic 10-ring face (stacked slightly forward on -Y side -> +Z in glTF)
    # Rings from outermost to center: 2 white, 2 black, 2 blue, 2 red, 2 gold
    rings = [
        (0.610, "#f8fafc", 0.000),
        (0.549, "#cbd5e1", 0.002),
        (0.488, "#1e293b", 0.004),
        (0.427, "#334155", 0.006),
        (0.366, "#0284c7", 0.008),
        (0.305, "#0ea5e9", 0.010),
        (0.244, "#dc2626", 0.012),
        (0.183, "#ef4444", 0.014),
        (0.122, "#f59e0b", 0.016),
        (0.061, "#facc15", 0.018),
        (0.042, "#fef08a", 0.020),
    ]
    for r, hex_col, off in rings:
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=True,
            segments=36,
            radius1=r,
            radius2=r,
            depth=0.006,
            matrix=Matrix.Translation((cx, cy - 0.072 - off, cz)) @ Euler((math.pi / 2, 0, 0)).to_matrix().to_4x4(),
        )
        stamp(bm, col, sub, hex_col, smooth=True)

    # Sturdy wooden tripod easel legs
    leg_defs = [
        ((-0.44, 0.14, 0.88), (0.14, 0.0, 0.22), 1.85),
        ((0.44, 0.14, 0.88), (0.14, 0.0, -0.22), 1.85),
        ((0.0, 0.56, 0.84), (-0.42, 0.0, 0.0), 1.92),
    ]
    for pos, rot, length in leg_defs:
        sub = bmesh.new()
        bmesh.ops.create_cube(
            sub,
            size=1.0,
            matrix=Matrix.Translation(pos)
            @ Euler(rot).to_matrix().to_4x4()
            @ Matrix.Diagonal((0.075, 0.075, length, 1.0)),
        )
        stamp(bm, col, sub, "#78350f", smooth=False)

    export_glb(bm, "archery_target", out_path, roughness=0.58, metallic=0.04)


def create_bow(out_path: str):
    """Recurve bow centered at grip (0,0,0), vertical along Z (Y in glTF), limbs curve toward +Y (-Z in glTF)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Sculpted curved limbs (segmented prism along arc)
    segs = 14
    prev_ring = None
    for i in range(segs + 1):
        t = (i / segs) * 2.0 - 1.0  # -1..1
        z = t * 0.52
        y = 0.04 + (t * t) * 0.18 - math.pow(abs(t), 4) * 0.06
        rx = 0.018 if abs(t) < 0.22 else 0.013
        ry = 0.022 if abs(t) < 0.22 else 0.011
        hex_col = "#78350f" if abs(t) < 0.18 else ("#0f766e" if abs(t) < 0.65 else "#f59e0b")
        rgba = hex_to_srgb_rgba(hex_col)
        ring = [
            bm.verts.new((-rx, y - ry, z)),
            bm.verts.new((rx, y - ry, z)),
            bm.verts.new((rx, y + ry, z)),
            bm.verts.new((-rx, y + ry, z)),
        ]
        if prev_ring is not None:
            for k in range(4):
                kn = (k + 1) % 4
                f = bm.faces.new([prev_ring[k], prev_ring[kn], ring[kn], ring[k]])
                f.smooth = True
                for lp in f.loops:
                    lp[col] = rgba
        prev_ring = ring

    # Taut bowstring
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=8,
        radius1=0.004,
        radius2=0.004,
        depth=1.02,
        matrix=Matrix.Translation((0.0, 0.16, 0.0)),
    )
    stamp(bm, col, sub, "#f8fafc", smooth=True)

    export_glb(bm, "archery_bow", out_path, roughness=0.36, metallic=0.18)


def create_arrow(out_path: str):
    """Arrow aligned along -Y in Blender (+Z tip forward in glTF? Wait: -Y maps to +Z in export_yup)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Shaft (0.76m long, aligned along Y from -0.38 to +0.38)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=10,
        radius1=0.007,
        radius2=0.007,
        depth=0.72,
        matrix=Euler((math.pi / 2, 0, 0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#a16207", smooth=True)

    # Steel tip at +Y (-Z in glTF forward)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=10,
        radius1=0.016,
        radius2=0.001,
        depth=0.065,
        matrix=Matrix.Translation((0.0, 0.39, 0.0)) @ Euler((-math.pi / 2, 0, 0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#cbd5e1", smooth=True)

    # 3 bright fletching vanes at -Y tail
    for idx in range(3):
        ang = idx * (2 * math.pi / 3)
        sub = bmesh.new()
        bmesh.ops.create_cube(
            sub,
            size=1.0,
            matrix=Euler((0, ang, 0)).to_matrix().to_4x4()
            @ Matrix.Translation((0.0, -0.30, 0.022))
            @ Matrix.Diagonal((0.004, 0.11, 0.036, 1.0)),
        )
        stamp(bm, col, sub, "#facc15" if idx == 0 else "#ef4444", smooth=False)

    export_glb(bm, "arrow", out_path, roughness=0.38, metallic=0.25)


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_target(os.path.join(out_dir, "archery_target.glb"))
    create_bow(os.path.join(out_dir, "archery_bow.glb"))
    create_arrow(os.path.join(out_dir, "arrow.glb"))


if __name__ == "__main__":
    main()
