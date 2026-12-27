"""
AirSports Headless Blender (`bpy`) Asset Generator — USBC Stylized Bowling Pin.

Usage (requires Blender 3.6+ or 4.x installed):
    blender -b --python assets/pipeline/scripts/bowling_pin.py

Output:
    assets/pipeline/raw/bowling_pin.glb

Dimensions strictly follow USBC specifications:
- Total Height: 0.381 m (15 inches)
- Max Belly Diameter: 0.1206 m (4.75 inches -> radius 0.0603 m)
- Base Diameter: 0.0572 m (2.25 inches -> radius 0.0286 m)
- Origin at center of flat base (y_up = 0 in glTF)
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
except ImportError:
    print(
        "[bowling_pin.py] Error: must be executed inside Blender's Python environment:\n"
        "  blender -b --python assets/pipeline/scripts/bowling_pin.py",
        file=sys.stderr,
    )
    sys.exit(1)


# (radius_m, height_m) in Blender Z-up meters (exported as Y-up glTF)
USBC_PROFILE = [
    (0.0001, 0.000),
    (0.0286, 0.000),
    (0.0320, 0.015),
    (0.0440, 0.055),
    (0.0570, 0.100),
    (0.0603, 0.125),
    (0.0560, 0.160),
    (0.0450, 0.195),
    (0.0310, 0.235),
    (0.0228, 0.265),
    (0.0245, 0.295),
    (0.0318, 0.335),
    (0.0305, 0.358),
    (0.0210, 0.374),
    (0.0001, 0.381),
]

RADIAL_SEGMENTS = 18


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def build_pin_mesh():
    mesh = bpy.data.meshes.new("BowlingPinMesh")
    obj = bpy.data.objects.new("BowlingPin", mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    rings = []

    for r, z in USBC_PROFILE:
        ring = []
        for s in range(RADIAL_SEGMENTS):
            ang = (2.0 * math.pi * s) / RADIAL_SEGMENTS
            v = bm.verts.new((r * math.cos(ang), r * math.sin(ang), z))
            ring.append(v)
        rings.append(ring)

    bm.verts.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        v0 = USBC_PROFILE[i][1] / 0.381
        v1 = USBC_PROFILE[i + 1][1] / 0.381
        for s in range(RADIAL_SEGMENTS):
            s_next = (s + 1) % RADIAL_SEGMENTS
            u0 = s / RADIAL_SEGMENTS
            u1 = (s + 1) / RADIAL_SEGMENTS
            face = bm.faces.new((r0[s], r0[s_next], r1[s_next], r1[s]))
            face.smooth = True
            face.loops[0][uv_layer].uv = (u0, v0)
            face.loops[1][uv_layer].uv = (u1, v0)
            face.loops[2][uv_layer].uv = (u1, v1)
            face.loops[3][uv_layer].uv = (u0, v1)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    bm.to_mesh(mesh)
    bm.free()

    mat = bpy.data.materials.new("PinGlossWhite")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.97, 0.98, 0.99, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.22
    mesh.materials.append(mat)
    return obj


def export_glb(output_path: str):
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )
    print(f"[bowling_pin.py] Exported USBC bowling pin to {output_path}")


if __name__ == "__main__":
    script_dir = os.path.dirname(os.path.abspath(__file__))
    out_file = os.path.normpath(os.path.join(script_dir, "..", "raw", "bowling_pin.glb"))
    clear_scene()
    build_pin_mesh()
    export_glb(out_file)
