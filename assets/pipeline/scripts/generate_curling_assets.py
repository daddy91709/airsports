"""
AirSports Headless Blender (`bpy`) Curling Asset Generator.

Generates:
  - `curling_stone.glb`: Polished granite curling stone with striking band and tintable handle.
  - `curling_broom.glb`: Sleek curling broom with red/amber scrubber head.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_curling_assets.py
"""

import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix
except ImportError:
    print("[generate_curling_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def make_mat(name: str, roughness=0.28, metallic=0.14) -> bpy.types.Material:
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


def export_bm(bm, name: str, out_path: str):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat(f"{name}Mat"))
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
    print(f"[generate_curling_assets] {os.path.basename(out_path)} -> {kb:.1f} KB, {tris} tris")


def create_stone(out_path: str):
    """Granite curling stone grounded at z=0, radius ~0.22m (slightly stylized for TV visibility)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Lower bevel granite base
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=20,
        radius1=0.17, radius2=0.22, depth=0.045,
        matrix=Matrix.Translation((0.0, 0.0, 0.0225)),
    )
    stamp(bm, col, sub, "#334155", smooth=True)

    # Light granite striking band
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=20,
        radius1=0.222, radius2=0.222, depth=0.05,
        matrix=Matrix.Translation((0.0, 0.0, 0.07)),
    )
    stamp(bm, col, sub, "#94a3b8", smooth=True)

    # Upper granite shoulder
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=20,
        radius1=0.22, radius2=0.16, depth=0.045,
        matrix=Matrix.Translation((0.0, 0.0, 0.117)),
    )
    stamp(bm, col, sub, "#475569", smooth=True)

    # Top plate & curved goose-neck handle (pure white so per-player material tint pops!)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=16,
        radius1=0.10, radius2=0.095, depth=0.018,
        matrix=Matrix.Translation((0.0, 0.0, 0.146)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=True)

    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub, size=1.0,
        matrix=Matrix.Translation((0.0, -0.055, 0.185)) @ Matrix.Diagonal((0.042, 0.042, 0.072, 1.0)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=False)

    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub, size=1.0,
        matrix=Matrix.Translation((0.0, 0.015, 0.215)) @ Matrix.Diagonal((0.044, 0.17, 0.036, 1.0)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=False)

    export_bm(bm, "curling_stone", out_path)


def create_broom(out_path: str):
    """Curling broom grounded at brush pad z=0, shaft rising along +Z (+Y in glTF)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Bright scrubber pad
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub, size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, 0.03)) @ Matrix.Diagonal((0.26, 0.11, 0.055, 1.0)),
    )
    stamp(bm, col, sub, "#ef4444", smooth=False)

    # Dark pivot knuckle
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub, size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, 0.075)) @ Matrix.Diagonal((0.07, 0.05, 0.045, 1.0)),
    )
    stamp(bm, col, sub, "#0f172a", smooth=False)

    # Carbon shaft
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=10,
        radius1=0.016, radius2=0.018, depth=1.08,
        matrix=Matrix.Translation((0.0, 0.0, 0.62)) @ Euler((0.08, 0, 0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#1e293b", smooth=True)

    # Top handle cap
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=10,
        radius1=0.022, radius2=0.022, depth=0.14,
        matrix=Matrix.Translation((0.0, -0.045, 1.12)),
    )
    stamp(bm, col, sub, "#38bdf8", smooth=True)

    export_bm(bm, "curling_broom", out_path)


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_stone(os.path.join(out_dir, "curling_stone.glb"))
    create_broom(os.path.join(out_dir, "curling_broom.glb"))


if __name__ == "__main__":
    main()
