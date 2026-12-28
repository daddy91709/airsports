"""
AirSports Headless Blender (`bpy`) Chambara Swordplay Asset Generator.

Generates:
  - `chambara_sword.glb`: Padded foam duel katana with wrapped hilt, gold tsuba guard,
    and bright white-ivory foam blade (vertex-colored so material color tints cleanly per fighter).
  - `torii_gate.glb`: Traditional vermilion pagoda torii gate for Sunset Pagoda Floating Arena.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_chambara_assets.py
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix
except ImportError:
    print("[generate_chambara_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def make_mat(name: str, roughness=0.42, metallic=0.12) -> bpy.types.Material:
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


def export_bm(bm, name: str, out_path: str, roughness=0.42, metallic=0.12):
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
    print(f"[generate_chambara_assets] {os.path.basename(out_path)} -> {kb:.1f} KB, {tris} tris")


def create_sword(out_path: str):
    """Hilt grip centered at origin; blade extends along +Z in Blender (+Y in glTF)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Pommel cap (z = -0.13)
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(
        sub,
        u_segments=10,
        v_segments=6,
        radius=0.028,
        matrix=Matrix.Translation((0.0, 0.0, -0.13)),
    )
    stamp(bm, col, sub, "#f59e0b", smooth=True)

    # Wrapped grip handle (z = -0.12..+0.09)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=12,
        radius1=0.023,
        radius2=0.025,
        depth=0.22,
        matrix=Matrix.Translation((0.0, 0.0, -0.015)),
    )
    stamp(bm, col, sub, "#1e293b", smooth=True)

    # 3 subtle grip wrap rings
    for rz in (-0.07, -0.01, 0.05):
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=True,
            segments=12,
            radius1=0.028,
            radius2=0.028,
            depth=0.016,
            matrix=Matrix.Translation((0.0, 0.0, rz)),
        )
        stamp(bm, col, sub, "#334155", smooth=True)

    # Golden circular tsuba hand-guard (z = 0.105)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=18,
        radius1=0.088,
        radius2=0.084,
        depth=0.024,
        matrix=Matrix.Translation((0.0, 0.0, 0.105)),
    )
    stamp(bm, col, sub, "#facc15", smooth=True)

    # Collar sleeve above guard
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=14,
        radius1=0.044,
        radius2=0.042,
        depth=0.045,
        matrix=Matrix.Translation((0.0, 0.0, 0.14)),
    )
    stamp(bm, col, sub, "#e2e8f0", smooth=True)

    # Plump padded foam duel blade (pure white vertex color so material color tints per player!)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=14,
        radius1=0.044,
        radius2=0.036,
        depth=0.72,
        matrix=Matrix.Translation((0.0, 0.0, 0.52)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=True)

    # Rounded safe foam tip cap
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(
        sub,
        u_segments=12,
        v_segments=8,
        radius=0.037,
        matrix=Matrix.Translation((0.0, 0.0, 0.88)) @ Matrix.Diagonal((1.0, 1.0, 1.35, 1.0)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=True)

    export_bm(bm, "chambara_sword", out_path, roughness=0.36, metallic=0.1)


def create_torii(out_path: str):
    """Traditional vermilion Torii gate grounded at z=0, spanning X in [-2.2..+2.2]."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Twin stone dark pedestals & tall vermilion pillars
    for sx in (-1.42, 1.42):
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=True,
            segments=12,
            radius1=0.28,
            radius2=0.22,
            depth=0.52,
            matrix=Matrix.Translation((sx, 0.0, 0.26)),
        )
        stamp(bm, col, sub, "#1e293b", smooth=True)

        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=True,
            segments=12,
            radius1=0.17,
            radius2=0.145,
            depth=3.05,
            matrix=Matrix.Translation((sx * 0.96, 0.0, 1.98))
            @ Euler((0.0, sx * -0.028, 0.0)).to_matrix().to_4x4(),
        )
        stamp(bm, col, sub, "#dc2626", smooth=True)

    # Lower horizontal tie beam (nuki)
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, 2.75)) @ Matrix.Diagonal((3.85, 0.22, 0.22, 1.0)),
    )
    stamp(bm, col, sub, "#dc2626", smooth=False)

    # Center vertical strut & golden crest plaque
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, 3.12)) @ Matrix.Diagonal((0.38, 0.26, 0.56, 1.0)),
    )
    stamp(bm, col, sub, "#1e293b", smooth=False)
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.14, 3.12)) @ Matrix.Diagonal((0.26, 0.04, 0.42, 1.0)),
    )
    stamp(bm, col, sub, "#facc15", smooth=False)

    # Upper main beam (kasagi) — center + upturned left/right eaves + dark roof cap
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, 3.46)) @ Matrix.Diagonal((3.5, 0.36, 0.26, 1.0)),
    )
    stamp(bm, col, sub, "#dc2626", smooth=False)
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, 3.63)) @ Matrix.Diagonal((3.6, 0.44, 0.14, 1.0)),
    )
    stamp(bm, col, sub, "#0f172a", smooth=False)

    for side in (-1, 1):
        sub = bmesh.new()
        bmesh.ops.create_cube(
            sub,
            size=1.0,
            matrix=Matrix.Translation((side * 2.15, 0.0, 3.57))
            @ Euler((0.0, side * -0.22, 0.0)).to_matrix().to_4x4()
            @ Matrix.Diagonal((1.05, 0.36, 0.24, 1.0)),
        )
        stamp(bm, col, sub, "#dc2626", smooth=False)
        sub = bmesh.new()
        bmesh.ops.create_cube(
            sub,
            size=1.0,
            matrix=Matrix.Translation((side * 2.2, 0.0, 3.74))
            @ Euler((0.0, side * -0.22, 0.0)).to_matrix().to_4x4()
            @ Matrix.Diagonal((1.12, 0.44, 0.14, 1.0)),
        )
        stamp(bm, col, sub, "#0f172a", smooth=False)

    export_bm(bm, "torii_gate", out_path, roughness=0.48, metallic=0.06)


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_sword(os.path.join(out_dir, "chambara_sword.glb"))
    create_torii(os.path.join(out_dir, "torii_gate.glb"))


if __name__ == "__main__":
    main()
