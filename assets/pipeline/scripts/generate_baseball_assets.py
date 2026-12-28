"""
AirSports Headless Blender (`bpy`) Baseball Bat Asset Generator.

Generates `baseball_bat.glb`: turned maple bat with pommel knob, dark grip wrap,
and warm honey-maple tapered barrel grounded at grip origin along +Y in glTF.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_baseball_assets.py
"""

import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Matrix
except ImportError:
    print("[generate_baseball_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def make_mat(name: str, roughness=0.35, metallic=0.05) -> bpy.types.Material:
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


def create_bat(out_path: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Pommel knob (z = -0.06)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=14,
        radius1=0.032,
        radius2=0.026,
        depth=0.035,
        matrix=Matrix.Translation((0.0, 0.0, -0.06)),
    )
    stamp(bm, col, sub, "#1e293b", smooth=True)

    # Dark grip tape handle (z = -0.04..+0.24)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=14,
        radius1=0.019,
        radius2=0.021,
        depth=0.28,
        matrix=Matrix.Translation((0.0, 0.0, 0.10)),
    )
    stamp(bm, col, sub, "#0f172a", smooth=True)

    # Crimson accent band
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=14,
        radius1=0.022,
        radius2=0.024,
        depth=0.035,
        matrix=Matrix.Translation((0.0, 0.0, 0.255)),
    )
    stamp(bm, col, sub, "#dc2626", smooth=True)

    # Tapered maple neck (z = 0.27..0.54)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=16,
        radius1=0.024,
        radius2=0.044,
        depth=0.28,
        matrix=Matrix.Translation((0.0, 0.0, 0.41)),
    )
    stamp(bm, col, sub, "#f59e0b", smooth=True)

    # Thick sweet-spot barrel (z = 0.55..0.84)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=16,
        radius1=0.044,
        radius2=0.046,
        depth=0.30,
        matrix=Matrix.Translation((0.0, 0.0, 0.70)),
    )
    stamp(bm, col, sub, "#fbbf24", smooth=True)

    # Rounded barrel dome cap
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(
        sub,
        u_segments=14,
        v_segments=8,
        radius=0.046,
        matrix=Matrix.Translation((0.0, 0.0, 0.85)) @ Matrix.Diagonal((1.0, 1.0, 0.65, 1.0)),
    )
    stamp(bm, col, sub, "#f59e0b", smooth=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("baseball_batMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat("baseball_batMat"))
    obj = bpy.data.objects.new("baseball_bat", mesh)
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
    print(f"[generate_baseball_assets] baseball_bat.glb -> {kb:.1f} KB, {tris} tris")


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_bat(os.path.join(out_dir, "baseball_bat.glb"))


if __name__ == "__main__":
    main()
