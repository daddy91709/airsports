"""
AirSports Headless Blender (`bpy`) Basketball Hoop Asset Generator.

Generates `basketball_hoop.glb`: heavy rooftop stanchion pole, steel support arm,
framed backboard with bright orange shooter's square, orange rim & stylized white net.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_basketball_assets.py
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix
except ImportError:
    print("[generate_basketball_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def make_mat(name: str, roughness=0.38, metallic=0.28) -> bpy.types.Material:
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


def create_hoop(out_path: str):
    """Origin on court floor beneath stanchion base; backboard & rim face -Y in Blender (+Z in glTF)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # 1. Heavy concrete/slate weighted base pad & vertical stanchion pole
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.85, 0.22)) @ Matrix.Diagonal((0.72, 0.78, 0.44, 1.0)),
    )
    stamp(bm, col, sub, "#1e293b", smooth=False)

    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=True,
        segments=14,
        radius1=0.095,
        radius2=0.085,
        depth=3.35,
        matrix=Matrix.Translation((0.0, 0.85, 1.88)),
    )
    stamp(bm, col, sub, "#334155", smooth=True)

    # Diagonal support boom reaching toward rim (-Y -> +Z in glTF)
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.45, 3.25))
        @ Euler((0.35, 0, 0)).to_matrix().to_4x4()
        @ Matrix.Diagonal((0.12, 0.96, 0.12, 1.0)),
    )
    stamp(bm, col, sub, "#475569", smooth=False)

    # 2. Framed regulation-style backboard (1.80m x 1.15m) at y=0.02, center z=3.48
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.04, 3.48)) @ Matrix.Diagonal((1.84, 0.07, 1.18, 1.0)),
    )
    stamp(bm, col, sub, "#f8fafc", smooth=False)

    # Navy/orange border strips on front face (-Y side)
    for px, py, pz, sx, sy, sz, hc in [
        (0.0, 0.002, 4.04, 1.84, 0.02, 0.06, "#0f172a"),
        (0.0, 0.002, 2.92, 1.84, 0.02, 0.06, "#0f172a"),
        (-0.89, 0.002, 3.48, 0.06, 0.02, 1.18, "#0f172a"),
        (0.89, 0.002, 3.48, 0.06, 0.02, 1.18, "#0f172a"),
        # Inner orange shooter's square
        (0.0, -0.004, 3.55, 0.56, 0.02, 0.05, "#f97316"),
        (0.0, -0.004, 3.12, 0.56, 0.02, 0.05, "#f97316"),
        (-0.26, -0.004, 3.335, 0.05, 0.02, 0.44, "#f97316"),
        (0.26, -0.004, 3.335, 0.05, 0.02, 0.44, "#f97316"),
    ]:
        sub = bmesh.new()
        bmesh.ops.create_cube(
            sub,
            size=1.0,
            matrix=Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((sx, sy, sz, 1.0)),
        )
        stamp(bm, col, sub, hc, smooth=False)

    # 3. Bright orange rim torus at y=-0.42 (glTF z=+0.42), z=3.05m
    rim_r = 0.24
    tube_r = 0.024
    major_seg = 24
    minor_seg = 10
    rings = []
    rgba_rim = hex_to_srgb_rgba("#ea580c")
    for i in range(major_seg):
        th = (i / major_seg) * 2 * math.pi
        cx = math.cos(th) * rim_r
        cy = -0.36 + math.sin(th) * rim_r
        ring = []
        for j in range(minor_seg):
            ph = (j / minor_seg) * 2 * math.pi
            rr = rim_r + math.cos(ph) * tube_r
            vx = math.cos(th) * rr
            vy = -0.36 + math.sin(th) * rr
            vz = 3.05 + math.sin(ph) * tube_r
            ring.append(bm.verts.new((vx, vy, vz)))
        rings.append(ring)
    for i in range(major_seg):
        inext = (i + 1) % major_seg
        for j in range(minor_seg):
            jnext = (j + 1) % minor_seg
            f = bm.faces.new([rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]])
            f.smooth = True
            for lp in f.loops:
                lp[col] = rgba_rim

    # Rim mount bracket
    sub = bmesh.new()
    bmesh.ops.create_cube(
        sub,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.09, 3.05)) @ Matrix.Diagonal((0.18, 0.16, 0.08, 1.0)),
    )
    stamp(bm, col, sub, "#ea580c", smooth=False)

    # 4. Stylized tapered white mesh net (10 crisp strands!)
    for i in range(10):
        th = (i / 10) * 2 * math.pi
        x0 = math.cos(th) * 0.22
        y0 = -0.36 + math.sin(th) * 0.22
        x1 = math.cos(th + 0.22) * 0.13
        y1 = -0.36 + math.sin(th + 0.22) * 0.13
        mid_x, mid_y, mid_z = (x0 + x1) / 2, (y0 + y1) / 2, 2.83
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=True,
            segments=6,
            radius1=0.011,
            radius2=0.009,
            depth=0.45,
            matrix=Matrix.Translation((mid_x, mid_y, mid_z))
            @ Euler((math.sin(th) * -0.18, math.cos(th) * 0.18, 0)).to_matrix().to_4x4(),
        )
        stamp(bm, col, sub, "#f1f5f9", smooth=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("basketball_hoopMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_mat("basketball_hoopMat"))
    obj = bpy.data.objects.new("basketball_hoop", mesh)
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
    print(f"[generate_basketball_assets] basketball_hoop.glb -> {kb:.1f} KB, {tris} tris")


def main():
    out_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../apps/host/public/assets")
    )
    create_hoop(os.path.join(out_dir, "basketball_hoop.glb"))


if __name__ == "__main__":
    main()
