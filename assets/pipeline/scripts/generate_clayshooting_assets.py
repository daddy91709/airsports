"""
AirSports Headless Blender (`bpy`) Clay Pigeon Shooting Asset Generator.

Generates:
1. `clay_pigeon.glb`    — Domed ribbed terracotta-orange clay saucer (tintable white rim).
2. `clay_launcher.glb`  — Skeet trap thrower housing with bright hazard arm.
3. `sport_shotgun.glb`  — Sporty over-under clay rifle (walnut stock + twin dark-steel barrels).

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_clayshooting_assets.py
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
        "[generate_clayshooting_assets.py] Error: run with assets/pipeline/.venv/bin/python",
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


def make_mat(name: str, roughness=0.36, metallic=0.12) -> bpy.types.Material:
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


def export_bm(bm, name: str, out_path: str, roughness=0.36, metallic=0.12):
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
    print(f"[generate_clayshooting_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def create_clay_pigeon(out_path: str):
    """Centered saucer at origin in XZ plane (Y-up in GLB after export_yup=True)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Outer skirt rim (bright white-tinted base so Gold material tint also pops cleanly)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=20,
        radius1=0.22,
        radius2=0.195,
        depth=0.042,
        matrix=Matrix.Translation((0.0, 0.0, 0.0)),
    )
    stamp(bm, col, sub, "#f8fafc", smooth=True)

    # Raised ribbed mid dome (warm neutral terracotta base)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=20,
        radius1=0.18,
        radius2=0.125,
        depth=0.036,
        matrix=Matrix.Translation((0.0, 0.0, 0.028)),
    )
    stamp(bm, col, sub, "#fde68a", smooth=True)

    # Inner target cap
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=16,
        radius1=0.095,
        radius2=0.082,
        depth=0.022,
        matrix=Matrix.Translation((0.0, 0.0, 0.048)),
    )
    stamp(bm, col, sub, "#f97316", smooth=True)

    export_bm(bm, "ClayPigeon", out_path, roughness=0.52, metallic=0.04)


def create_clay_launcher(out_path: str):
    """Throwing arm pivoting from center origin so rotating around X/Z kicks visibly!"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Heavy steel spring hub
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=12,
        radius1=0.18,
        radius2=0.18,
        depth=0.14,
        matrix=Matrix.Translation((0.0, 0.0, 0.07)),
    )
    stamp(bm, col, sub, "#334155", smooth=True)

    # Long orange hazard throwing rail extending along +Y (becomes -Z/+X in scene)
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.42, 0.14)) @ Matrix.Diagonal((0.10, 0.88, 0.055, 1.0)),
    )
    stamp(bm, col, sub, "#f97316", smooth=False)

    # Yellow guide strip at tip
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.78, 0.175)) @ Matrix.Diagonal((0.13, 0.16, 0.04, 1.0)),
    )
    stamp(bm, col, sub, "#facc15", smooth=False)

    # Black rubber cradle backing
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.05, 0.56, 0.185)) @ Matrix.Diagonal((0.045, 0.52, 0.05, 1.0)),
    )
    stamp(bm, col, sub, "#0f172a", smooth=False)

    export_bm(bm, "ClayLauncher", out_path, roughness=0.38, metallic=0.45)


def create_sport_shotgun(out_path: str):
    """Over-under sporting shotgun pointing forward along +Y (maps to -Z in Three.js after export_yup)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Note: in Blender Z-up -> glTF Y-up: (x, y, z) -> (x, z, -y)
    # So +Y in Blender becomes -Z forward in Three.js!

    # Walnut buttstock
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.34, -0.055))
        @ Euler((-0.14, 0.0, 0.0)).to_matrix().to_4x4()
        @ Matrix.Diagonal((0.044, 0.34, 0.105, 1.0)),
    )
    stamp(bm, col, sub, "#7c2d12", smooth=False)

    # Dark rubber recoil pad
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.515, -0.08))
        @ Euler((-0.14, 0.0, 0.0)).to_matrix().to_4x4()
        @ Matrix.Diagonal((0.046, 0.028, 0.112, 1.0)),
    )
    stamp(bm, col, sub, "#0f172a", smooth=False)

    # Brushed steel receiver box
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.07, -0.015)) @ Matrix.Diagonal((0.052, 0.22, 0.068, 1.0)),
    )
    stamp(bm, col, sub, "#cbd5e1", smooth=False)

    # Walnut forend grip under barrels
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.19, -0.03)) @ Matrix.Diagonal((0.046, 0.28, 0.048, 1.0)),
    )
    stamp(bm, col, sub, "#9a3412", smooth=False)

    # Upper & lower twin steel barrels (over-under)
    for z_off in (0.014, -0.012):
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=True,
            segments=10,
            radius1=0.015,
            radius2=0.0135,
            depth=0.72,
            matrix=Matrix.Translation((0.0, 0.39, z_off)) @ Euler((math.pi / 2, 0.0, 0.0)).to_matrix().to_4x4(),
        )
        stamp(bm, col, sub, "#1e293b", smooth=True)

    # Sight rib along top barrel + tiny glowing front bead!
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.39, 0.032)) @ Matrix.Diagonal((0.014, 0.68, 0.009, 1.0)),
    )
    stamp(bm, col, sub, "#475569", smooth=False)

    sub = bmesh.new()
    bmesh.ops.create_uvsphere(
        sub,
        u_segments=8,
        v_segments=6,
        radius=0.010,
        matrix=Matrix.Translation((0.0, 0.725, 0.040)),
    )
    stamp(bm, col, sub, "#fb923c", smooth=True)

    export_bm(bm, "SportShotgun", out_path, roughness=0.28, metallic=0.42)


def main():
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
    out_dir = os.path.join(repo_root, "apps/host/public/assets")
    create_clay_pigeon(os.path.join(out_dir, "clay_pigeon.glb"))
    create_clay_launcher(os.path.join(out_dir, "clay_launcher.glb"))
    create_sport_shotgun(os.path.join(out_dir, "sport_shotgun.glb"))


if __name__ == "__main__":
    main()
