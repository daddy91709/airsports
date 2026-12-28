"""
AirSports Headless Blender (`bpy`) Ping Pong Paddle Asset Generator.

Generates `pingpong_paddle.glb`: flared wooden handle + bright red/navy rubber paddle face.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_pingpong_assets.py
"""

import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix
except ImportError:
    print("[generate_pingpong_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def make_mat(name: str) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.34
    bsdf.inputs["Metallic"].default_value = 0.04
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


def create_paddle(out_path: str):
    """Handle grounded at origin; paddle blade rises along +Z (+Y in glTF)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Flared warm birch handle
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=12,
        radius1=0.024, radius2=0.018, depth=0.11,
        matrix=Matrix.Translation((0.0, 0.0, 0.055)),
    )
    stamp(bm, col, sub, "#d97706", smooth=True)

    # Wooden blade edge core
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=20,
        radius1=0.095, radius2=0.095, depth=0.014,
        matrix=Matrix.Translation((0.0, 0.0, 0.195))
        @ Euler((1.5708, 0.0, 0.0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#f59e0b", smooth=True)

    # Red front rubber sheet (-Y face -> +Z in glTF)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=20,
        radius1=0.092, radius2=0.092, depth=0.006,
        matrix=Matrix.Translation((0.0, -0.008, 0.195))
        @ Euler((1.5708, 0.0, 0.0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#ef4444", smooth=True)

    # Slate back rubber sheet
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=20,
        radius1=0.092, radius2=0.092, depth=0.006,
        matrix=Matrix.Translation((0.0, 0.008, 0.195))
        @ Euler((1.5708, 0.0, 0.0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#1e293b", smooth=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("pingpong_paddleMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat("pingpong_paddleMat"))
    obj = bpy.data.objects.new("pingpong_paddle", mesh)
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
    print(f"[generate_pingpong_assets] pingpong_paddle.glb -> {kb:.1f} KB, {tris} tris")


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_paddle(os.path.join(out_dir, "pingpong_paddle.glb"))


if __name__ == "__main__":
    main()
