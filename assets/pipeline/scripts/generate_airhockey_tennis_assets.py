"""
AirSports Headless Blender (`bpy`) Air Hockey & Tennis Asset Generator.

Generates:
1. `airhockey_mallet.glb` — Beveled neon arcade striker mallet with recessed grip knob.
2. `airhockey_puck.glb`   — Beveled arcade puck with glowing inner trim band.
3. `tennis_racket.glb`    — Stylized tennis racket with oval head, string lattice & grip.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_airhockey_tennis_assets.py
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
        "[generate_airhockey_tennis_assets.py] Error: run with assets/pipeline/.venv/bin/python",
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


def make_mat(name: str, roughness=0.32, metallic=0.15) -> bpy.types.Material:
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


def export_bm(bm, name: str, out_path: str, roughness=0.30, metallic=0.18):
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
    print(f"[generate_airhockey_tennis_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def create_mallet(out_path: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # White base bumper skirt (receives instance/player tint cleanly)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=20,
        radius1=0.145,
        radius2=0.132,
        depth=0.044,
        matrix=Matrix.Translation((0.0, 0.0, 0.022)),
    )
    stamp(bm, col, sub, "#f8fafc", smooth=True)

    # Raised inner rim collar
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=18,
        radius1=0.105,
        radius2=0.088,
        depth=0.032,
        matrix=Matrix.Translation((0.0, 0.0, 0.056)),
    )
    stamp(bm, col, sub, "#e2e8f0", smooth=True)

    # Flared handle shaft
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=14,
        radius1=0.036,
        radius2=0.046,
        depth=0.085,
        matrix=Matrix.Translation((0.0, 0.0, 0.11)),
    )
    stamp(bm, col, sub, "#cbd5e1", smooth=True)

    # Domed top grip knob
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(
        sub,
        u_segments=14,
        v_segments=8,
        radius=0.052,
        matrix=Matrix.Translation((0.0, 0.0, 0.155))
        @ Matrix.Diagonal((1.0, 1.0, 0.65, 1.0)),
    )
    stamp(bm, col, sub, "#ffffff", smooth=True)

    export_bm(bm, "airhockey_mallet", out_path, roughness=0.22, metallic=0.25)


def create_puck(out_path: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Main beveled dark-neon disc
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=20,
        radius1=0.095,
        radius2=0.089,
        depth=0.036,
        matrix=Matrix.Translation((0.0, 0.0, 0.018)),
    )
    stamp(bm, col, sub, "#0f172a", smooth=True)

    # Bright top arcade striker ring
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=20,
        radius1=0.078,
        radius2=0.078,
        depth=0.010,
        matrix=Matrix.Translation((0.0, 0.0, 0.038)),
    )
    stamp(bm, col, sub, "#fde047", smooth=True)

    # Dark center logo cap
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=16,
        radius1=0.042,
        radius2=0.042,
        depth=0.008,
        matrix=Matrix.Translation((0.0, 0.0, 0.043)),
    )
    stamp(bm, col, sub, "#0f172a", smooth=True)

    export_bm(bm, "airhockey_puck", out_path, roughness=0.24, metallic=0.35)


def create_tennis_racket(out_path: str):
    """Handle grounded at origin; racket head rises along +Z (+Y in glTF)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Wrapped dark grip handle
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=10,
        radius1=0.022,
        radius2=0.019,
        depth=0.19,
        matrix=Matrix.Translation((0.0, 0.0, 0.095)),
    )
    stamp(bm, col, sub, "#1e293b", smooth=True)

    # V-throat forks connecting handle to head
    for sign in (-1.0, 1.0):
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=True,
            segments=8,
            radius1=0.012,
            radius2=0.012,
            depth=0.17,
            matrix=Matrix.Translation((sign * 0.046, 0.0, 0.25))
            @ Euler((0.0, sign * 0.48, 0.0)).to_matrix().to_4x4(),
        )
        stamp(bm, col, sub, "#f8fafc", smooth=True)

    # Oval head hoop built from segmented rim boxes
    cx_r = 0.135
    cz_r = 0.175
    z_mid = 0.485
    segs = 20
    for i in range(segs):
        a0 = (i / segs) * math.pi * 2.0
        a1 = ((i + 1) / segs) * math.pi * 2.0
        am = 0.5 * (a0 + a1)
        x0, z0 = math.cos(a0) * cx_r, z_mid + math.sin(a0) * cz_r
        x1, z1 = math.cos(a1) * cx_r, z_mid + math.sin(a1) * cz_r
        seg_len = math.hypot(x1 - x0, z1 - z0) + 0.012
        ang = math.atan2(z1 - z0, x1 - x0)
        xm = math.cos(am) * cx_r
        zm = z_mid + math.sin(am) * cz_r
        sub = bmesh.new()
        bmesh.ops.create_cube(
            sub,
            size=1.0,
            matrix=Matrix.Translation((xm, 0.0, zm))
            @ Euler((0.0, -ang, 0.0)).to_matrix().to_4x4()
            @ Matrix.Diagonal((seg_len, 0.022, 0.020, 1.0)),
        )
        stamp(bm, col, sub, "#f8fafc" if i % 2 == 0 else "#a3e635", smooth=True)

    # Crisp flat stringbed disc (light translucent feel via cream tone)
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=16,
        radius1=0.125,
        radius2=0.125,
        depth=0.005,
        matrix=Matrix.Translation((0.0, 0.0, z_mid))
        @ Euler((1.5708, 0.0, 0.0)).to_matrix().to_4x4()
        @ Matrix.Diagonal((1.0, 1.30, 1.0, 1.0)),
    )
    stamp(bm, col, sub, "#e2e8f0", smooth=False)

    export_bm(bm, "tennis_racket", out_path, roughness=0.34, metallic=0.18)


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_mallet(os.path.join(out_dir, "airhockey_mallet.glb"))
    create_puck(os.path.join(out_dir, "airhockey_puck.glb"))
    create_tennis_racket(os.path.join(out_dir, "tennis_racket.glb"))


if __name__ == "__main__":
    main()
