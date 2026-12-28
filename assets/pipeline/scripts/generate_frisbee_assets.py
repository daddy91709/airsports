"""
AirSports Headless Blender (`bpy`) Frisbee Disc Asset Generator.

Generates `frisbee_disc.glb`: aerodynamic beveled flying disc with top grip rings
(bright white vertex colors so per-player theme color tints cleanly).

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_frisbee_assets.py
"""

import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Matrix
except ImportError:
    print("[generate_frisbee_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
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
    bsdf.inputs["Roughness"].default_value = 0.25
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


def create_disc(out_path: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Outer aerodynamic lip (radius 0.20m)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=24,
        radius1=0.20, radius2=0.185, depth=0.034,
        matrix=Matrix.Translation((0.0, 0.0, 0.017)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=True)

    # Raised flight plate dome
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=24,
        radius1=0.185, radius2=0.13, depth=0.016,
        matrix=Matrix.Translation((0.0, 0.0, 0.04)),
    )
    stamp(bm, col, sub, "#f8fafc", smooth=True)

    # Golden accent center emblem
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=True, segments=20,
        radius1=0.075, radius2=0.075, depth=0.008,
        matrix=Matrix.Translation((0.0, 0.0, 0.049)),
    )
    stamp(bm, col, sub, "#fef08a", smooth=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("frisbee_discMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat("frisbee_discMat"))
    obj = bpy.data.objects.new("frisbee_disc", mesh)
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
    print(f"[generate_frisbee_assets] frisbee_disc.glb -> {kb:.1f} KB, {tris} tris")


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_disc(os.path.join(out_dir, "frisbee_disc.glb"))


if __name__ == "__main__":
    main()
