"""
AirSports Headless Blender (`bpy`) Mini Golf Assets Generator.

Generates 3 smooth, colorful, vertex-colored GLB props:
1. `golf_putter.glb`    — Chrome shaft, rubber grip, sculpted mallet head (origin at grip top).
2. `windmill_prop.glb`  — Vibrant red & cream miniature golf windmill tower with arched tunnel.
3. `palm_tree.glb`      — Curved warm trunk, coconuts & lush arching tropical fronds.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_golf_assets.py
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix, Vector
except ImportError:
    print("[generate_golf_assets.py] Error: run with assets/pipeline/.venv/bin/python", file=sys.stderr)
    sys.exit(1)


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
        1.0,
    )


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, roughness=0.4, metallic=0.1) -> bpy.types.Material:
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


def export_glb(bm, name: str, out_path: str, roughness=0.42, metallic=0.12):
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
    print(f"[generate_golf_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def build_putter(out_path: str):
    """Putter hanging downward along -Y (origin at grip top)."""
    clear_scene()
    bm = bmesh.new()
    cl = bm.loops.layers.color.new("Color")

    # Dark rubber grip (Z_b = 0 -> -0.18)
    s1 = bmesh.new()
    bmesh.ops.create_cone(s1, cap_ends=True, segments=14, radius1=0.017, radius2=0.015, depth=0.18)
    bmesh.ops.translate(s1, vec=(0, 0, -0.09), verts=s1.verts)
    stamp(bm, cl, s1, "#1e293b", smooth=True)

    # Chrome shaft (Z_b = -0.18 -> -0.68)
    s2 = bmesh.new()
    bmesh.ops.create_cone(s2, cap_ends=True, segments=12, radius1=0.008, radius2=0.010, depth=0.50)
    bmesh.ops.translate(s2, vec=(0, 0, -0.43), verts=s2.verts)
    stamp(bm, cl, s2, "#e2e8f0", smooth=True)

    # Mallet head
    s3 = bmesh.new()
    bmesh.ops.create_cube(s3, size=1.0)
    bmesh.ops.scale(s3, vec=(0.048, 0.13, 0.036), verts=s3.verts)
    bmesh.ops.bevel(s3, geom=list(s3.edges), offset=0.008, segments=2, affect="EDGES", clamp_overlap=True)
    bmesh.ops.translate(s3, vec=(0, -0.052, -0.68), verts=s3.verts)
    stamp(bm, cl, s3, "#94a3b8", smooth=True)

    # Alignment stripe accent
    s4 = bmesh.new()
    bmesh.ops.create_cube(s4, size=1.0)
    bmesh.ops.scale(s4, vec=(0.044, 0.014, 0.012), verts=s4.verts)
    bmesh.ops.translate(s4, vec=(0, -0.052, -0.660), verts=s4.verts)
    stamp(bm, cl, s4, "#f97316", smooth=False)

    export_glb(bm, "golf_putter", out_path, roughness=0.26, metallic=0.55)


def build_windmill(out_path: str):
    """Vibrant red & cream mini-golf windmill tower with open lower archway."""
    clear_scene()
    bm = bmesh.new()
    cl = bm.loops.layers.color.new("Color")

    # Two sturdy cream base piers forming the ball tunnel opening
    for side in (-1, 1):
        p = bmesh.new()
        bmesh.ops.create_cube(p, size=1.0)
        bmesh.ops.scale(p, vec=(0.24, 0.42, 0.46), verts=p.verts)
        bmesh.ops.bevel(p, geom=list(p.edges), offset=0.018, segments=2, affect="EDGES", clamp_overlap=True)
        bmesh.ops.translate(p, vec=(side * 0.34, 0.0, 0.23), verts=p.verts)
        stamp(bm, cl, p, "#fef3c7", smooth=True)

    # Upper tapered tower body above arch
    t = bmesh.new()
    bmesh.ops.create_cone(t, cap_ends=True, segments=8, radius1=0.46, radius2=0.28, depth=0.72)
    bmesh.ops.translate(t, vec=(0, 0, 0.78), verts=t.verts)
    stamp(bm, cl, t, "#fef9c3", smooth=True)

    # Iconic bright red domed roof cap
    r = bmesh.new()
    bmesh.ops.create_cone(r, cap_ends=True, segments=16, radius1=0.36, radius2=0.03, depth=0.36)
    bmesh.ops.translate(r, vec=(0, 0, 1.30), verts=r.verts)
    stamp(bm, cl, r, "#dc2626", smooth=True)

    # Cute round window accent
    w = bmesh.new()
    bmesh.ops.create_uvsphere(w, u_segments=12, v_segments=8, radius=0.09)
    bmesh.ops.scale(w, vec=(1.0, 0.35, 1.0), verts=w.verts)
    bmesh.ops.translate(w, vec=(0, -0.34, 0.88), verts=w.verts)
    stamp(bm, cl, w, "#38bdf8", smooth=True)

    export_glb(bm, "windmill_prop", out_path, roughness=0.48, metallic=0.05)


def build_palm_tree(out_path: str):
    """Curved sunny tropical palm tree with coconuts & arching fronds."""
    clear_scene()
    bm = bmesh.new()
    cl = bm.loops.layers.color.new("Color")

    # 7 stacked slightly curved trunk segments
    top_pos = Vector((0, 0, 0))
    for i in range(7):
        t0 = i / 7.0
        r_bot = 0.145 * (1.0 - 0.38 * t0)
        r_top = 0.130 * (1.0 - 0.38 * t0)
        seg = bmesh.new()
        bmesh.ops.create_cone(seg, cap_ends=True, segments=10, radius1=r_bot, radius2=r_top, depth=0.44)
        bend_x = math.sin(t0 * 1.4) * 0.42
        tilt = math.cos(t0 * 1.4) * 0.18
        bmesh.ops.rotate(seg, matrix=Matrix.Rotation(tilt, 3, "Y"), verts=seg.verts)
        pos = Vector((bend_x, 0.0, i * 0.39 + 0.21))
        bmesh.ops.translate(seg, vec=pos, verts=seg.verts)
        stamp(bm, cl, seg, "#b4733e" if i % 2 == 0 else "#9a5d2e", smooth=True)
        top_pos = Vector((bend_x, 0.0, i * 0.39 + 0.42))

    # 3 cute coconuts clustered under crown
    for ci in range(3):
        ang = ci * (2 * math.pi / 3)
        c = bmesh.new()
        bmesh.ops.create_uvsphere(c, u_segments=10, v_segments=8, radius=0.095)
        bmesh.ops.translate(c, vec=top_pos + Vector((math.cos(ang) * 0.12, math.sin(ang) * 0.12, -0.05)), verts=c.verts)
        stamp(bm, cl, c, "#78350f", smooth=True)

    # 7 arching lush green fronds
    for fi in range(7):
        ang = fi * (2 * math.pi / 7)
        for seg_idx in range(3):
            u = seg_idx / 2.0
            dist = 0.38 + seg_idx * 0.38
            drop = seg_idx * seg_idx * 0.18
            f = bmesh.new()
            bmesh.ops.create_uvsphere(f, u_segments=8, v_segments=6, radius=0.22)
            bmesh.ops.scale(f, vec=(1.45, 0.56 - u * 0.18, 0.14), verts=f.verts)
            bmesh.ops.rotate(f, matrix=Matrix.Rotation(-0.25 + u * 0.68, 3, "Y"), verts=f.verts)
            bmesh.ops.rotate(f, matrix=Matrix.Rotation(ang, 3, "Z"), verts=f.verts)
            offset = Vector((math.cos(ang) * dist, math.sin(ang) * dist, 0.12 - drop))
            bmesh.ops.translate(f, vec=top_pos + offset, verts=f.verts)
            stamp(bm, cl, f, "#22c55e" if fi % 2 == 0 else "#16a34a", smooth=True)

    export_glb(bm, "palm_tree", out_path, roughness=0.56, metallic=0.02)


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    out_dir = os.path.normpath(os.path.join(script_dir, "..", "raw"))
    os.makedirs(out_dir, exist_ok=True)
    print(f"[generate_golf_assets] Blender bpy {bpy.app.version_string} -> {out_dir}")
    build_putter(os.path.join(out_dir, "golf_putter.glb"))
    build_windmill(os.path.join(out_dir, "windmill_prop.glb"))
    build_palm_tree(os.path.join(out_dir, "palm_tree.glb"))


if __name__ == "__main__":
    main()
