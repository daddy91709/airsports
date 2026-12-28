"""
AirSports Headless Blender (`bpy`) Boxing Glove Asset Generator.

Generates `boxing_glove.glb`: plump glossy padded boxing glove with thumb & wrist cuff
(pure white glove padding so per-boxer theme color tints cleanly).

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_boxing_assets.py
"""

import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix
except ImportError:
    print("[generate_boxing_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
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
    bsdf.inputs["Roughness"].default_value = 0.24
    bsdf.inputs["Metallic"].default_value = 0.08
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


def create_glove(out_path: str):
    """Centered at fist origin, punching along +Y in Blender (-Z/+Y aligned easily in scene)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Plump padded main mitt sphere
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(
        sub, u_segments=14, v_segments=10, radius=0.115,
        matrix=Matrix.Translation((0.0, 0.03, 0.0)) @ Matrix.Diagonal((0.95, 1.15, 0.92, 1.0)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=True)

    # Tucked side thumb cushion
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(
        sub, u_segments=10, v_segments=8, radius=0.062,
        matrix=Matrix.Translation((0.085, 0.02, -0.025))
        @ Euler((0.0, 0.0, -0.35)).to_matrix().to_4x4()
        @ Matrix.Diagonal((0.85, 1.25, 0.85, 1.0)),
    )
    stamp(bm, col, sub, "#f8fafc", smooth=True)

    # Snug taped wrist cuff
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=14,
        radius1=0.074, radius2=0.084, depth=0.095,
        matrix=Matrix.Translation((0.0, -0.105, 0.0))
        @ Euler((1.5708, 0.0, 0.0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#e2e8f0", smooth=True)

    # Dark gold/slate championship cuff band
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=14,
        radius1=0.078, radius2=0.078, depth=0.032,
        matrix=Matrix.Translation((0.0, -0.115, 0.0))
        @ Euler((1.5708, 0.0, 0.0)).to_matrix().to_4x4(),
    )
    stamp(bm, col, sub, "#1e293b", smooth=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("boxing_gloveMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat("boxing_gloveMat"))
    obj = bpy.data.objects.new("boxing_glove", mesh)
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
    print(f"[generate_boxing_assets] boxing_glove.glb -> {kb:.1f} KB, {tris} tris")


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_glove(os.path.join(out_dir, "boxing_glove.glb"))


if __name__ == "__main__":
    main()
