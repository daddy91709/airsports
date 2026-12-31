"""
AirSports Headless Blender (`bpy`) Smooth Stylized Food Character Generator.

Generates plush, smooth-shaded, toy-like vertex-colored `.glb` body models for all
8 cute AirSports food characters using real Blender `bmesh` sculpting, lathes,
swept tubes, and multi-segment bevels.

Usage (via dedicated project venv):
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_food_characters.py
Or via full Blender CLI:
    blender -b --python assets/pipeline/scripts/generate_food_characters.py

Coordinate contract (must match `CHARACTER_ANCHORS` in `apps/host/src/scene/characters.ts`):
- Exported glTF is Y-up (`export_yup=True`), with the character's front face at +Z.
- Helper `g2b_pos(gx, gy, gz)` maps glTF coords `(X right, Y up, Z front)` -> Blender `(X, -Z, Y)`.
- Each mesh stores sRGB vertex colors in corner layer `Color` (Blender 5.0 automatically
  converts sRGB `BYTE_COLOR` -> linear `COLOR_0` on glTF export).
- Per-vertex shading keeps adjacent faces on each part sharing identical `COLOR_0` values
  so smooth vertex normals stay seamlessly welded with zero faceting seams.
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Matrix, Vector
except ImportError:
    print(
        "[generate_food_characters.py] Error: run with the bpy venv or Blender:\n"
        "  assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_food_characters.py",
        file=sys.stderr,
    )
    sys.exit(1)


# Exact rosy-cheek anchor coordinates in glTF space (matching CHARACTER_ANCHORS in characters.ts)
CHEEK_ANCHORS = {
    "pizza":    (0.115, 0.295, 0.100),
    "burger":   (0.145, 0.305, 0.258),
    "nigiri":   (0.165, 0.160, 0.180),
    "gyoza":    (0.150, 0.185, 0.168),
    "carrot":   (0.108, 0.345, 0.108),
    "hotdog":   (0.115, 0.350, 0.086),
    "broccoli": (0.095, 0.138, 0.090),
    "onigiri":  (0.132, 0.265, 0.159),
    "fries":    (0.118, 0.150, 0.130),
    "soda":     (0.116, 0.210, 0.155),
    "bacon":    (0.105, 0.280, 0.072),
    "tomato":   (0.125, 0.180, 0.228),
    "toast":    (0.115, 0.235, 0.088),
    "strawberry": (0.112, 0.220, 0.182),
}


def hex_to_srgb_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (r, g, b, 1.0)


def g2b_pos(x: float, y: float, z: float) -> Vector:
    """Convert glTF Y-up `(x, y, z)` to Blender Z-up `(x, -z, y)`."""
    return Vector((x, -z, y))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_vertex_color_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("FoodVertexColor")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.34
    bsdf.inputs["Metallic"].default_value = 0.05
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def rounded_polygon_2d(
    corners: list[tuple[float, float]],
    corner_radii: list[float] | float,
    arc_steps: int = 6,
) -> list[tuple[float, float]]:
    """Round the corners of a closed 2D CCW polygon into a smooth plush contour."""
    n = len(corners)
    radii = [corner_radii] * n if isinstance(corner_radii, (int, float)) else corner_radii
    out: list[tuple[float, float]] = []

    for i in range(n):
        p_prev = Vector(corners[(i - 1) % n])
        p_curr = Vector(corners[i])
        p_next = Vector(corners[(i + 1) % n])

        v1 = p_prev - p_curr
        v2 = p_next - p_curr
        len1 = v1.length
        len2 = v2.length
        if len1 < 1e-6 or len2 < 1e-6:
            out.append((p_curr.x, p_curr.y))
            continue

        d1 = v1 / len1
        d2 = v2 / len2
        dot = max(-0.9999, min(0.9999, d1.dot(d2)))
        half_angle = math.acos(dot) * 0.5
        tan_half = math.tan(half_angle)
        max_trim = min(len1, len2) * 0.45
        desired_r = radii[i]
        trim = min(max_trim, desired_r / max(1e-4, tan_half))
        actual_r = trim * tan_half

        t1 = p_curr + d1 * trim
        t2 = p_curr + d2 * trim
        bisector = d1 + d2
        if bisector.length < 1e-6:
            out.append((p_curr.x, p_curr.y))
            continue
        bisector.normalize()
        sin_half = max(1e-4, math.sin(half_angle))
        center = p_curr + bisector * (actual_r / sin_half)

        a1 = math.atan2(t1.y - center.y, t1.x - center.x)
        a2 = math.atan2(t2.y - center.y, t2.x - center.x)
        diff = a2 - a1
        while diff > math.pi:
            diff -= 2.0 * math.pi
        while diff < -math.pi:
            diff += 2.0 * math.pi

        for s in range(arc_steps + 1):
            ang = a1 + diff * (s / arc_steps)
            out.append((center.x + math.cos(ang) * actual_r, center.y + math.sin(ang) * actual_r))

    return out


class PartBuilder:
    """Builds a single smooth, plush vertex-colored mesh with seamless per-vertex shading."""

    def __init__(self, name: str):
        self.name = name
        self.bm = bmesh.new()
        self.col_layer = self.bm.loops.layers.color.new("Color")

    def _stamp_part(
        self,
        sub_bm: bmesh.types.BMesh,
        hex_color: str,
        shading_range: float = 0.06,
        smooth: bool = True,
    ):
        bmesh.ops.recalc_face_normals(sub_bm, faces=sub_bm.faces)
        # `bm.loops.layers.color` is an sRGB BYTE_COLOR layer in Blender 5.0;
        # Blender automatically converts sRGB -> linear COLOR_0 on glTF export.
        base_r, base_g, base_b, _ = hex_to_srgb_rgba(hex_color)
        zs = [v.co.z for v in sub_bm.verts]
        z_min = min(zs) if zs else 0.0
        z_max = max(zs) if zs else 1.0
        z_span = max(0.05, z_max - z_min)

        vert_map = {}
        vert_color = {}
        for v in sub_bm.verts:
            vert_map[v.index] = self.bm.verts.new(v.co)
            # Per-vertex shading ensures adjacent faces share identical COLOR_0 at shared verts
            # so Blender keeps smooth vertex normals welded without creating hard seams!
            t = (v.co.z - z_min) / z_span
            shade = 1.0 - shading_range * (1.0 - t)
            vert_color[v.index] = (
                min(1.0, base_r * shade),
                min(1.0, base_g * shade),
                min(1.0, base_b * shade),
                1.0,
            )

        for f in sub_bm.faces:
            try:
                nf = self.bm.faces.new([vert_map[v.index] for v in f.verts])
            except ValueError:
                continue
            nf.smooth = smooth
            for loop, orig_v in zip(nf.loops, f.verts):
                loop[self.col_layer] = vert_color[orig_v.index]
        sub_bm.free()

    def _apply_gltf_transform(self, sub_bm: bmesh.types.BMesh, pos, rot_xyz, scale):
        t_m = Matrix.Translation(g2b_pos(*pos))
        b_rot = Euler((rot_xyz[0], -rot_xyz[2], rot_xyz[1]), "XYZ").to_matrix().to_4x4()
        s_m = Matrix.Diagonal((scale[0], scale[2], scale[1], 1.0))
        bmesh.ops.transform(sub_bm, matrix=t_m @ b_rot @ s_m, verts=sub_bm.verts)

    def add_sphere(
        self,
        radius: float,
        hex_color: str,
        pos=(0.0, 0.0, 0.0),
        rot_xyz=(0.0, 0.0, 0.0),
        scale=(1.0, 1.0, 1.0),
        segments=24,
        rings=16,
        hemi_top=False,
    ):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
        if hemi_top:
            cut_z = -radius * 0.14
            to_del = [v for v in bm.verts if v.co.z < cut_z]
            if to_del:
                bmesh.ops.delete(bm, geom=to_del, context="VERTS")
            open_edges = [e for e in bm.edges if e.is_boundary]
            if open_edges:
                res = bmesh.ops.holes_fill(bm, edges=open_edges)
                cap_faces = [g for g in res.get("faces", []) if isinstance(g, bmesh.types.BMFace)]
                if cap_faces:
                    bmesh.ops.bevel(
                        bm,
                        geom=list(open_edges),
                        offset=radius * 0.06,
                        segments=2,
                        profile=0.5,
                        affect="EDGES",
                        clamp_overlap=True,
                    )
        self._apply_gltf_transform(bm, pos, rot_xyz, scale)
        self._stamp_part(bm, hex_color)

    def add_icosphere(
        self,
        radius: float,
        hex_color: str,
        pos=(0.0, 0.0, 0.0),
        scale=(1.0, 1.0, 1.0),
        subdivisions=2,
    ):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
        self._apply_gltf_transform(bm, pos, (0.0, 0.0, 0.0), scale)
        self._stamp_part(bm, hex_color)

    def add_cylinder(
        self,
        r_top: float,
        r_bot: float,
        height: float,
        hex_color: str,
        pos=(0.0, 0.0, 0.0),
        rot_xyz=(0.0, 0.0, 0.0),
        scale=(1.0, 1.0, 1.0),
        segments=24,
        bevel_amount=0.0,
        bevel_segments=3,
    ):
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=segments,
            radius1=r_bot,
            radius2=r_top,
            depth=height,
        )
        if bevel_amount > 0.0:
            cap_edges = [
                e for e in bm.edges
                if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4
            ]
            bmesh.ops.bevel(
                bm,
                geom=cap_edges,
                offset=bevel_amount,
                segments=bevel_segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        self._apply_gltf_transform(bm, pos, rot_xyz, scale)
        self._stamp_part(bm, hex_color)

    def add_box(
        self,
        wx: float,
        hy: float,
        dz: float,
        hex_color: str,
        pos=(0.0, 0.0, 0.0),
        rot_xyz=(0.0, 0.0, 0.0),
        bevel_amount=0.0,
        bevel_segments=3,
    ):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(wx, dz, hy), verts=bm.verts)
        if bevel_amount > 0.0:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=bevel_amount,
                segments=bevel_segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        self._apply_gltf_transform(bm, pos, rot_xyz, (1.0, 1.0, 1.0))
        self._stamp_part(bm, hex_color)

    def add_capsule(
        self,
        radius: float,
        straight_len: float,
        hex_color: str,
        pos=(0.0, 0.0, 0.0),
        rot_xyz=(0.0, 0.0, 0.0),
        segments=22,
        cap_rings=8,
    ):
        """Create a seamlessly welded smooth capsule with zero pole/cap creases."""
        bm = bmesh.new()
        half = straight_len * 0.5
        rings = []

        # Bottom pole -> bottom hemisphere -> top hemisphere -> top pole
        total_hemi = cap_rings
        lat_samples: list[tuple[float, float]] = []
        # Bottom cap (exclude south pole)
        for i in range(1, total_hemi + 1):
            theta = -math.pi * 0.5 + (math.pi * 0.5) * (i / total_hemi)
            lat_samples.append((radius * math.cos(theta), -half + radius * math.sin(theta)))
        # Top cap (exclude north pole)
        for i in range(0, total_hemi):
            theta = (math.pi * 0.5) * (i / total_hemi)
            lat_samples.append((radius * math.cos(theta), half + radius * math.sin(theta)))

        south_pole = bm.verts.new((0.0, 0.0, -half - radius))
        north_pole = bm.verts.new((0.0, 0.0, half + radius))

        for r, z in lat_samples:
            ring = [
                bm.verts.new((math.cos(2.0 * math.pi * k / segments) * r,
                              math.sin(2.0 * math.pi * k / segments) * r,
                              z))
                for k in range(segments)
            ]
            rings.append(ring)

        # South fan
        first_ring = rings[0]
        for k in range(segments):
            nk = (k + 1) % segments
            bm.faces.new([south_pole, first_ring[nk], first_ring[k]])
        # Quad bands
        for ri in range(len(rings) - 1):
            r0 = rings[ri]
            r1 = rings[ri + 1]
            for k in range(segments):
                nk = (k + 1) % segments
                bm.faces.new([r0[k], r0[nk], r1[nk], r1[k]])
        # North fan
        last_ring = rings[-1]
        for k in range(segments):
            nk = (k + 1) % segments
            bm.faces.new([last_ring[k], last_ring[nk], north_pole])

        self._apply_gltf_transform(bm, pos, rot_xyz, (1.0, 1.0, 1.0))
        self._stamp_part(bm, hex_color)

    def add_lathe(
        self,
        profile_ry: list[tuple[float, float]],
        hex_color: str,
        pos=(0.0, 0.0, 0.0),
        rot_xyz=(0.0, 0.0, 0.0),
        scale=(1.0, 1.0, 1.0),
        segments=22,
        shading_range=0.07,
    ):
        """Revolve a `(radius, gltf_y)` profile around the glTF Y axis into a smooth organic body."""
        bm = bmesh.new()
        rings: list[list[bmesh.types.BMVert]] = []
        south_pole = None
        north_pole = None

        for idx, (r, y) in enumerate(profile_ry):
            if r <= 1e-4:
                v = bm.verts.new((0.0, 0.0, y))
                if idx == 0:
                    south_pole = v
                else:
                    north_pole = v
                continue
            ring = [
                bm.verts.new((math.cos(2.0 * math.pi * k / segments) * r,
                              math.sin(2.0 * math.pi * k / segments) * r,
                              y))
                for k in range(segments)
            ]
            rings.append(ring)

        if south_pole is not None and rings:
            r0 = rings[0]
            for k in range(segments):
                nk = (k + 1) % segments
                bm.faces.new([south_pole, r0[nk], r0[k]])
        for ri in range(len(rings) - 1):
            r0 = rings[ri]
            r1 = rings[ri + 1]
            for k in range(segments):
                nk = (k + 1) % segments
                bm.faces.new([r0[k], r0[nk], r1[nk], r1[k]])
        if north_pole is not None and rings:
            rl = rings[-1]
            for k in range(segments):
                nk = (k + 1) % segments
                bm.faces.new([rl[k], rl[nk], north_pole])

        self._apply_gltf_transform(bm, pos, rot_xyz, scale)
        self._stamp_part(bm, hex_color, shading_range=shading_range)

    def add_extruded_poly(
        self,
        points_2d: list[tuple[float, float]],
        depth_z: float,
        hex_color: str,
        pos=(0.0, 0.0, 0.0),
        rot_xyz=(0.0, 0.0, 0.0),
        scale=(1.0, 1.0, 1.0),
        bevel_amount=0.018,
        bevel_segments=3,
    ):
        """Extrude a 2D glTF (X, Y) polygon symmetrically along glTF Z with plush rounded bevel."""
        bm = bmesh.new()
        verts = [bm.verts.new((px, -depth_z * 0.5, py)) for px, py in points_2d]
        face = bm.faces.new(verts)
        res = bmesh.ops.extrude_face_region(bm, geom=[face])
        extruded_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=(0.0, depth_z, 0.0), verts=extruded_verts)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel_amount > 0.0:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=bevel_amount,
                segments=bevel_segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        self._apply_gltf_transform(bm, pos, rot_xyz, scale)
        self._stamp_part(bm, hex_color)

    def add_tube(
        self,
        points_gltf: list[tuple[float, float, float]],
        radii: list[float] | float,
        hex_color: str,
        ring_segments: int = 12,
        closed: bool = False,
        cap_ends: bool = True,
        shading_range: float = 0.05,
    ):
        """Sweep a smooth circular cross-section along a 3D glTF polyline using parallel transport."""
        pts = [g2b_pos(*p) for p in points_gltf]
        n = len(pts)
        r_list = [radii] * n if isinstance(radii, (int, float)) else radii
        if n < 2:
            return

        # Compute smooth tangents
        tangents: list[Vector] = []
        for i in range(n):
            if closed:
                t = pts[(i + 1) % n] - pts[(i - 1) % n]
            elif i == 0:
                t = pts[1] - pts[0]
            elif i == n - 1:
                t = pts[-1] - pts[-2]
            else:
                t = pts[i + 1] - pts[i - 1]
            tangents.append(t.normalized() if t.length > 1e-6 else Vector((0, 0, 1)))

        # Parallel transport frame
        t0 = tangents[0]
        ref = Vector((0, 0, 1)) if abs(t0.dot(Vector((0, 0, 1)))) < 0.9 else Vector((1, 0, 0))
        normal = (ref - t0 * ref.dot(t0)).normalized()
        binormal = t0.cross(normal).normalized()

        frames: list[tuple[Vector, Vector]] = [(normal, binormal)]
        for i in range(1, n):
            prev_t = tangents[i - 1]
            curr_t = tangents[i]
            axis = prev_t.cross(curr_t)
            if axis.length > 1e-6:
                ang = math.acos(max(-1.0, min(1.0, prev_t.dot(curr_t))))
                rot = Matrix.Rotation(ang, 3, axis.normalized())
                normal = (rot @ normal).normalized()
                binormal = curr_t.cross(normal).normalized()
            frames.append((normal, binormal))

        bm = bmesh.new()
        rings: list[list[bmesh.types.BMVert]] = []
        for i in range(n):
            p = pts[i]
            r = max(0.002, r_list[i])
            nrm, bnm = frames[i]
            ring = []
            for k in range(ring_segments):
                ang = 2.0 * math.pi * k / ring_segments
                offset = (nrm * math.cos(ang) + bnm * math.sin(ang)) * r
                ring.append(bm.verts.new(p + offset))
            rings.append(ring)

        seg_count = n if closed else n - 1
        for i in range(seg_count):
            r0 = rings[i]
            r1 = rings[(i + 1) % n]
            for k in range(ring_segments):
                nk = (k + 1) % ring_segments
                bm.faces.new([r0[k], r0[nk], r1[nk], r1[k]])

        if not closed and cap_ends:
            # Rounded end tips for plush tube finish
            start_tip = bm.verts.new(pts[0] - tangents[0] * (r_list[0] * 0.85))
            end_tip = bm.verts.new(pts[-1] + tangents[-1] * (r_list[-1] * 0.85))
            for k in range(ring_segments):
                nk = (k + 1) % ring_segments
                bm.faces.new([start_tip, rings[0][nk], rings[0][k]])
                bm.faces.new([rings[-1][k], rings[-1][nk], end_tip])

        self._stamp_part(bm, hex_color, shading_range=shading_range)

    def add_rosy_cheeks(self, char_id: str):
        cx, cy, cz = CHEEK_ANCHORS[char_id]
        for side in (-1.0, 1.0):
            self.add_sphere(
                0.030,
                "#fb7185",
                pos=(side * cx, cy, cz),
                scale=(1.15, 0.65, 0.42),
                segments=14,
                rings=10,
            )

    def finalize_and_export(self, output_path: str):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(f"{self.name}Mesh")
        self.bm.to_mesh(mesh)
        self.bm.free()

        mat = make_vertex_color_material()
        mesh.materials.append(mat)

        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)

        # Weight normals by face area so plush beveled flat planes (pizza front, onigiri front,
        # nori bands) stay silky clean without shading gradients bleeding across flat faces.
        wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
        wn.mode = "FACE_AREA"
        wn.weight = 65
        wn.keep_sharp = False

        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        bpy.ops.export_scene.gltf(
            filepath=output_path,
            export_format="GLB",
            export_yup=True,
            export_apply=True,
            export_normals=True,
            export_texcoords=False,
            export_materials="EXPORT",
        )
        # Evaluate triangle count after modifier
        depsgraph = bpy.context.evaluated_depsgraph_get()
        eval_obj = obj.evaluated_get(depsgraph)
        eval_mesh = eval_obj.to_mesh()
        tris = sum(max(0, len(p.vertices) - 2) for p in eval_mesh.polygons)
        eval_obj.to_mesh_clear()
        size_kb = os.path.getsize(output_path) / 1024.0
        print(f"[generate_food_characters] {self.name}.glb -> {size_kb:.1f} KB, {tris} tris")


def build_pizza(pb: PartBuilder):
    # Softly rounded triangular slice contour (plush tip & corners)
    base_corners = [(0.0, -0.035), (0.285, 0.545), (-0.285, 0.545)]
    slice_pts = rounded_polygon_2d(base_corners, [0.044, 0.040, 0.040], arc_steps=6)

    # Tomato sauce rim peeking smoothly around the slice
    pb.add_extruded_poly(
        slice_pts, 0.130, "#dc2626", pos=(0, 0.01, 0), bevel_amount=0.024, bevel_segments=3
    )
    # Plump golden melted cheese body proud front & back (front surface at ~+0.088 -> flush with cheeks/eyes)
    pb.add_extruded_poly(
        slice_pts,
        0.176,
        "#facc15",
        pos=(0, 0.02, 0),
        scale=(0.95, 0.96, 1.0),
        bevel_amount=0.028,
        bevel_segments=3,
    )
    # Single seamless rounded puffy crust roll across the top
    pb.add_capsule(
        0.086, 0.50, "#e09a4b", pos=(0, 0.56, 0), rot_xyz=(0, 0, math.pi / 2), segments=22, cap_rings=8
    )
    # Smoothly beveled pepperoni discs front & back (clear of eyes)
    for px, py, pz in [
        (-0.12, 0.46, 0.104),
        (0.12, 0.46, 0.104),
        (0.0, 0.16, 0.104),
        (-0.08, 0.42, -0.104),
        (0.09, 0.32, -0.104),
        (-0.02, 0.18, -0.104),
    ]:
        pb.add_cylinder(
            0.047,
            0.047,
            0.026,
            "#b91c1c",
            pos=(px, py, pz),
            rot_xyz=(math.pi / 2, 0, 0),
            segments=20,
            bevel_amount=0.008,
            bevel_segments=2,
        )
    # Plush curved basil leaf
    pb.add_sphere(
        0.036,
        "#22c55e",
        pos=(0.095, 0.24, 0.102),
        rot_xyz=(0.12, 0.22, -0.35),
        scale=(1.35, 0.72, 0.38),
        segments=14,
        rings=10,
    )
    pb.add_rosy_cheeks("pizza")


def build_burger(pb: PartBuilder):
    # Plump smooth bottom bun cushion
    pb.add_lathe(
        [
            (0.0, 0.002),
            (0.215, 0.004),
            (0.248, 0.018),
            (0.272, 0.048),
            (0.282, 0.084),
            (0.268, 0.112),
            (0.235, 0.120),
            (0.0, 0.120),
        ],
        "#d9843b",
        segments=26,
    )
    # Juicy smooth rounded grilled patty
    pb.add_cylinder(
        0.30, 0.30, 0.118, "#5c2b14", pos=(0, 0.162, 0), segments=26, bevel_amount=0.036, bevel_segments=3
    )
    # Softly melted cheddar slice with rounded corners
    cheese_pts = rounded_polygon_2d(
        [(-0.235, -0.235), (0.235, -0.235), (0.235, 0.235), (-0.235, 0.235)],
        0.042,
        arc_steps=4,
    )
    pb.add_extruded_poly(
        cheese_pts,
        0.034,
        "#facc15",
        pos=(0, 0.228, 0),
        rot_xyz=(math.pi / 2, math.pi / 4, 0),
        bevel_amount=0.010,
        bevel_segments=2,
    )
    # Continuous smooth wavy sinusoidal lettuce crown
    lettuce_pts = []
    n_wave = 44
    for i in range(n_wave):
        ang = (i / n_wave) * math.pi * 2.0
        r = 0.258 + 0.022 * math.cos(7.0 * ang)
        y = 0.266 + 0.016 * math.sin(7.0 * ang)
        lettuce_pts.append((math.cos(ang) * r, y, math.sin(ang) * r))
    pb.add_tube(lettuce_pts, 0.038, "#4ade80", ring_segments=10, closed=True, shading_range=0.05)

    # Crisp smooth tomato slice
    pb.add_cylinder(
        0.272, 0.272, 0.044, "#ef4444", pos=(0, 0.302, 0), segments=26, bevel_amount=0.013, bevel_segments=2
    )
    # Plush domed top bun
    pb.add_sphere(
        0.295, "#e59849", pos=(0, 0.312, 0), scale=(1.0, 0.85, 1.0), segments=26, rings=16, hemi_top=True
    )
    # Smooth oval sesame seeds
    for sx, sy, sz, ry in [
        (-0.10, 0.530, 0.09, 0.4),
        (0.09, 0.530, 0.10, -0.5),
        (0.0, 0.556, 0.02, 0.1),
        (-0.12, 0.510, -0.08, -0.6),
        (0.11, 0.510, -0.09, 0.5),
        (0.0, 0.520, -0.14, 0.2),
    ]:
        pb.add_sphere(
            0.019,
            "#fef3c7",
            pos=(sx, sy, sz),
            rot_xyz=(0, ry, 0),
            scale=(1.45, 0.56, 0.86),
            segments=12,
            rings=8,
        )
    pb.add_rosy_cheeks("burger")


def build_nigiri(pb: PartBuilder):
    # Silky plump sushi rice pillow
    pb.add_sphere(
        0.24, "#f8fafc", pos=(0, 0.16, 0), scale=(1.36, 0.72, 0.86), segments=26, rings=16
    )

    # Continuous curved arched salmon fillet draped seamlessly over the rice pillow
    top_arch: list[tuple[float, float]] = []
    bot_arch: list[tuple[float, float]] = []
    arch_steps = 16
    for i in range(arch_steps + 1):
        u = (i / arch_steps) * 2.0 - 1.0  # -1..+1
        x = u * 0.415
        # Smooth arch matching the rice top contour
        y_center = 0.345 - 0.155 * (u * u)
        half_t = 0.062 * (1.0 - 0.22 * (u * u))
        # Normal approximation to arch curve
        dy_dx = -0.310 * u / 0.415
        inv_len = 1.0 / math.hypot(1.0, dy_dx)
        nx = -dy_dx * inv_len
        ny = 1.0 * inv_len
        top_arch.append((x + nx * half_t, y_center + ny * half_t))
        bot_arch.append((x - nx * half_t, y_center - ny * half_t))

    salmon_poly = top_arch + list(reversed(bot_arch))
    pb.add_extruded_poly(
        salmon_poly, 0.345, "#fb7155", pos=(0, 0.0, 0), bevel_amount=0.026, bevel_segments=3
    )

    # Smooth curved cream marbling stripes draped seamlessly across the salmon arch
    for sx in (-0.21, 0.0, 0.21):
        stripe_pts: list[tuple[float, float, float]] = []
        for s in range(9):
            v = (s / 8.0) * 2.0 - 1.0  # -1..+1 across Z
            z = v * 0.165
            x = sx + v * 0.032
            u = max(-0.92, min(0.92, x / 0.415))
            y_top = 0.345 - 0.155 * (u * u) + 0.062 * (1.0 - 0.22 * (u * u)) - 0.002
            # Subtle crown down edges of bevel
            y_top -= 0.012 * (v * v * v * v)
            stripe_pts.append((x, y_top, z))
        pb.add_tube(stripe_pts, 0.014, "#fed7aa", ring_segments=8, cap_ends=True, shading_range=0.04)

    # Sleek rounded nori seaweed wrap belt
    pb.add_box(
        0.145, 0.378, 0.414, "#172e22", pos=(0, 0.205, 0), bevel_amount=0.022, bevel_segments=3
    )
    pb.add_rosy_cheeks("nigiri")


def build_gyoza(pb: PartBuilder):
    # Plush smooth half-moon crescent dumpling pillow
    pb.add_sphere(
        0.28, "#fde6c4", pos=(0, 0.21, 0), scale=(1.22, 0.86, 0.66), segments=26, rings=16
    )
    # Crisp pan-seared smooth golden rounded base
    pb.add_cylinder(
        0.245,
        0.26,
        0.075,
        "#d4883b",
        pos=(0, 0.04, 0),
        scale=(1.2, 1.0, 0.62),
        segments=24,
        bevel_amount=0.022,
        bevel_segments=3,
    )
    # 9 plush rounded overlapping crescent pleats arching smoothly along top crest
    for i in range(9):
        u = (i / 8.0) * 2.0 - 1.0
        px = u * 0.285
        py = 0.432 - u * u * 0.165
        rz = -u * 0.72
        pz = (1.0 if i % 2 == 0 else -1.0) * 0.016
        pb.add_capsule(
            0.036,
            0.068,
            "#fef3dc",
            pos=(px, py, pz),
            rot_xyz=(0.10 if i % 2 == 0 else -0.10, 0.18 if i % 2 == 0 else -0.18, rz),
            segments=12,
            cap_rings=5,
        )
    pb.add_rosy_cheeks("gyoza")


def build_carrot(pb: PartBuilder):
    # Smooth organic lathed carrot body (rounded tip -> gentle taper -> soft contour rings -> plump shoulder)
    profile = [
        (0.0, 0.008),
        (0.046, 0.016),
        (0.076, 0.042),
        (0.095, 0.088),
        (0.112, 0.145),
        (0.118, 0.175),
        (0.114, 0.195),  # soft organic ring dimple
        (0.130, 0.230),
        (0.146, 0.285),
        (0.152, 0.312),
        (0.148, 0.332),  # soft organic ring dimple
        (0.168, 0.382),
        (0.182, 0.440),
        (0.190, 0.495),
        (0.194, 0.548),
        (0.182, 0.592),
        (0.146, 0.625),
        (0.090, 0.642),
        (0.0, 0.648),
    ]
    pb.add_lathe(profile, "#f97316", segments=24, shading_range=0.09)

    # Subtle smooth dark-orange contour accent rings nestled into dimples
    for cy, cr in [(0.195, 0.115), (0.332, 0.149)]:
        ring_pts = [
            (math.cos(2.0 * math.pi * k / 22) * cr, cy, math.sin(2.0 * math.pi * k / 22) * cr)
            for k in range(22)
        ]
        pb.add_tube(ring_pts, 0.009, "#ea580c", ring_segments=8, closed=True, shading_range=0.04)

    # 5 softly curved smooth leafy fronds arching outward from the crown
    fronds = [
        (0.0, 0.0, "#22c55e", 0.24, 0.02, 0.01),
        (-0.35, 0.12, "#16a34a", 0.22, -0.095, 0.03),
        (0.35, 0.12, "#22c55e", 0.22, 0.095, 0.03),
        (-0.22, -0.26, "#15803d", 0.20, -0.06, -0.065),
        (0.22, -0.26, "#16a34a", 0.20, 0.06, -0.065),
    ]
    for tilt_x, tilt_z, col, height, tip_dx, tip_dz in fronds:
        pts = []
        radii = []
        for s in range(7):
            t = s / 6.0
            ease = t * t
            pts.append((tip_dx * ease, 0.60 + height * t, tip_dz * ease))
            # Plump base -> soft leaf swell -> rounded narrow tip
            radii.append(0.028 * (1.0 - 0.68 * t) + 0.018 * math.sin(math.pi * t))
        pb.add_tube(pts, radii, col, ring_segments=10, cap_ends=True, shading_range=0.06)

    pb.add_rosy_cheeks("carrot")


def build_hotdog(pb: PartBuilder):
    # Plush split brioche bun halves
    for side in (-1.0, 1.0):
        pb.add_capsule(
            0.108, 0.36, "#e6a15c", pos=(side * 0.115, 0.31, -0.02), segments=22, cap_rings=8
        )
    # Softly rounded bun back bridge
    pb.add_box(
        0.22, 0.44, 0.12, "#d9914b", pos=(0, 0.31, -0.08), bevel_amount=0.034, bevel_segments=3
    )
    # Plump glossy frankfurter nestled cleanly in center
    pb.add_capsule(
        0.095, 0.44, "#c24136", pos=(0, 0.33, 0.055), segments=24, cap_rings=8
    )
    # Continuous smooth wavy sinusoidal mustard ribbon swept cleanly down the front below eyes
    mustard_pts = []
    m_steps = 28
    for i in range(m_steps + 1):
        t = i / m_steps
        y = 0.098 + t * 0.238
        x = 0.035 * math.sin(t * math.pi * 3.5)
        # Hug the front curved surface of the sausage (radius 0.095 centered at z=0.055)
        dx_clamped = max(-0.08, min(0.08, x))
        z_surface = 0.055 + math.sqrt(max(0.001, 0.095 * 0.095 - dx_clamped * dx_clamped))
        mustard_pts.append((x, y, z_surface + 0.003))
    pb.add_tube(mustard_pts, 0.014, "#facc15", ring_segments=10, cap_ends=True, shading_range=0.04)

    pb.add_rosy_cheeks("hotdog")


def build_broccoli(pb: PartBuilder):
    # Smooth organic lathed flared stalk
    stalk_profile = [
        (0.0, 0.004),
        (0.088, 0.008),
        (0.114, 0.034),
        (0.118, 0.085),
        (0.112, 0.155),
        (0.122, 0.220),
        (0.145, 0.280),
        (0.156, 0.320),
        (0.110, 0.352),
        (0.0, 0.360),
    ]
    pb.add_lathe(stalk_profile, "#86efac", segments=22, shading_range=0.08)

    # Smooth rounded side branches tucked into floret crown
    for side in (-1.0, 1.0):
        pb.add_capsule(
            0.062,
            0.13,
            "#4ade80",
            pos=(side * 0.112, 0.295, 0.0),
            rot_xyz=(0, 0, -side * 0.48),
            segments=16,
            cap_rings=5,
        )

    # Lush plush cloud of smooth floret puffs (subdivisions=2 -> soft & pillowy!)
    for fx, fy, fz, fr, col in [
        (0.0, 0.46, 0.0, 0.188, "#16a34a"),
        (-0.175, 0.41, 0.05, 0.150, "#22c55e"),
        (0.175, 0.41, 0.05, 0.150, "#15803d"),
        (-0.12, 0.44, -0.11, 0.140, "#15803d"),
        (0.12, 0.44, -0.11, 0.140, "#22c55e"),
        (0.0, 0.565, 0.04, 0.144, "#22c55e"),
        (0.0, 0.415, 0.13, 0.130, "#16a34a"),
        (0.0, 0.405, -0.14, 0.134, "#166534"),
    ]:
        pb.add_icosphere(fr, col, pos=(fx, fy, fz), subdivisions=2)

    pb.add_rosy_cheeks("broccoli")


def build_onigiri(pb: PartBuilder):
    # Plush pillowy rounded triangle rice cushion sized to match CHARACTER_ANCHORS (~0.59m wide x 0.54m tall)
    base_corners = [(-0.37, 0.02), (0.37, 0.02), (0.0, 0.67)]
    pts = rounded_polygon_2d(base_corners, [0.105, 0.105, 0.115], arc_steps=8)
    pb.add_extruded_poly(
        pts, 0.23, "#f8fafc", pos=(0, 0.0, 0), bevel_amount=0.054, bevel_segments=3
    )
    # Sleek rounded nori wrapper hugging bottom center
    pb.add_box(
        0.245, 0.208, 0.345, "#152e22", pos=(0, 0.108, 0), bevel_amount=0.026, bevel_segments=3
    )
    pb.add_rosy_cheeks("onigiri")


def build_fries(pb: PartBuilder):
    # Crispy fan of golden French fries tucked inside the red carton
    fry_specs = [
        # (x, y_center, z, height, rot_z, rot_x, hex)
        (-0.155, 0.44, -0.02, 0.31,  0.22, -0.04, "#fbbf24"),
        (-0.110, 0.47,  0.03, 0.34,  0.14,  0.03, "#facc15"),
        (-0.072, 0.49, -0.04, 0.36,  0.09, -0.05, "#eab308"),
        (-0.032, 0.51,  0.02, 0.37,  0.04,  0.02, "#facc15"),
        ( 0.008, 0.52, -0.03, 0.38, -0.01, -0.04, "#fde047"),
        ( 0.048, 0.50,  0.03, 0.36, -0.05,  0.03, "#fbbf24"),
        ( 0.088, 0.48, -0.04, 0.35, -0.10, -0.05, "#eab308"),
        ( 0.125, 0.46,  0.02, 0.33, -0.15,  0.04, "#facc15"),
        ( 0.162, 0.43, -0.01, 0.30, -0.23, -0.02, "#fbbf24"),
        (-0.055, 0.45,  0.05, 0.30,  0.06,  0.08, "#fde047"),
        ( 0.060, 0.44,  0.05, 0.29, -0.07,  0.07, "#fbbf24"),
    ]
    for fx, fy, fz, fh, rz, rx, fcol in fry_specs:
        pb.add_box(0.050, fh, 0.048, fcol, pos=(fx, fy, fz), rot_xyz=(rx, 0.0, rz), bevel_amount=0.009, bevel_segments=2)

    # Classic red cardboard tapered sleeve with slightly taller rounded back & cute curved front lip
    carton_corners = [(-0.145, 0.008), (0.145, 0.008), (0.205, 0.37), (-0.205, 0.37)]
    c_pts = rounded_polygon_2d(carton_corners, [0.025, 0.025, 0.028, 0.028], arc_steps=6)
    pb.add_extruded_poly(c_pts, 0.21, "#dc2626", pos=(0, 0.0, 0), bevel_amount=0.030, bevel_segments=3)

    # Slightly taller rounded back cardboard collar cradling the fries
    back_corners = [(-0.175, 0.28), (0.175, 0.28), (0.212, 0.44), (-0.212, 0.44)]
    b_pts = rounded_polygon_2d(back_corners, [0.02, 0.02, 0.04, 0.04], arc_steps=5)
    pb.add_extruded_poly(b_pts, 0.055, "#b91c1c", pos=(0, 0.0, -0.085), bevel_amount=0.015, bevel_segments=2)

    # Classic yellow accent arch band hugging the front pocket
    arch_pts = [
        (-0.145, 0.030), (0.145, 0.030), (0.160, 0.080), (-0.160, 0.080),
    ]
    a_pts = rounded_polygon_2d(arch_pts, 0.015, arc_steps=4)
    pb.add_extruded_poly(a_pts, 0.23, "#facc15", pos=(0, 0.0, 0.005), bevel_amount=0.012, bevel_segments=2)

    pb.add_rosy_cheeks("fries")


def build_soda(pb: PartBuilder):
    # Tapered red-and-white classic paper soda cup
    cup_profile = [
        (0.0, 0.005),
        (0.148, 0.008),
        (0.156, 0.032),
        (0.180, 0.200),
        (0.202, 0.365),
        (0.212, 0.455),
        (0.195, 0.465),
        (0.0, 0.465),
    ]
    pb.add_lathe(cup_profile, "#f8fafc", segments=28, shading_range=0.05)

    # Bold vertical red stripes around the paper cup (leaving clean white front eye patch!)
    num_stripes = 10
    for i in range(num_stripes):
        ang = (2.0 * math.pi * i) / num_stripes
        # Leave front (+Z, ang near pi/2) stripe off or shifted so eyes sit cleanly on crisp white band
        sx = math.sin(ang)
        cz = math.cos(ang)
        if cz > 0.85:
            continue
        # Bottom-to-top tapered stripe hugging the cup outer wall
        tilt = math.atan2(0.212 - 0.156, 0.455 - 0.032)
        mid_r = 0.183
        pb.add_box(
            0.050,
            0.40,
            0.022,
            "#dc2626",
            pos=(sx * mid_r, 0.24, cz * mid_r),
            rot_xyz=(tilt, ang, 0.0),
            bevel_amount=0.006,
            bevel_segments=2,
        )

    # Crisp red bottom & rim bands
    pb.add_cylinder(0.160, 0.154, 0.038, "#dc2626", pos=(0, 0.024, 0), segments=28, bevel_amount=0.006, bevel_segments=2)
    pb.add_cylinder(0.216, 0.212, 0.028, "#dc2626", pos=(0, 0.432, 0), segments=28, bevel_amount=0.006, bevel_segments=2)

    # Icy-white snap-on plastic lid with raised rim lip
    pb.add_cylinder(0.228, 0.228, 0.034, "#e2e8f0", pos=(0, 0.472, 0), segments=28, bevel_amount=0.010, bevel_segments=3)
    pb.add_cylinder(0.205, 0.214, 0.026, "#f1f5f9", pos=(0, 0.494, 0), segments=28, bevel_amount=0.008, bevel_segments=2)

    # Little raised straw grommet ring
    pb.add_cylinder(0.038, 0.044, 0.018, "#cbd5e1", pos=(0.015, 0.506, 0.015), segments=16)

    # Classic bent red-and-white striped drinking straw curving playfully upward
    straw_pts = [
        (0.015, 0.495, 0.015),
        (0.020, 0.575, 0.015),
        (0.032, 0.625, 0.010),
        (0.068, 0.660, 0.002),
        (0.125, 0.682, -0.008),
    ]
    pb.add_tube(straw_pts, 0.020, "#f8fafc", ring_segments=12, cap_ends=True, shading_range=0.03)
    # Red candy stripe sleeves on straw
    for p0, p1 in [
        ((0.016, 0.520, 0.015), (0.019, 0.555, 0.015)),
        ((0.038, 0.630, 0.009), (0.064, 0.656, 0.003)),
        ((0.088, 0.668, -0.002), (0.114, 0.678, -0.006)),
    ]:
        pb.add_tube([p0, p1], 0.0215, "#ef4444", ring_segments=12, cap_ends=False, shading_range=0.02)

    pb.add_rosy_cheeks("soda")


def build_bacon(pb: PartBuilder):
    """Standing wavy sizzling bacon strip with creamy fat marbling ribbons on front & back."""
    def wave_z(y: float) -> float:
        return 0.048 * math.cos((y - 0.34) * 12.5)

    def make_wavy_ribbon(half_w: float, half_t: float, y0: float, y1: float, steps: int, x_off: float, z_off: float, hex_color: str, bevel_amt: float = 0.012):
        bm = bmesh.new()
        rings = []
        for i in range(steps + 1):
            t = i / steps
            y = y0 + (y1 - y0) * t
            # Slight organic tapered waist & curly tip wobble
            w_scale = 0.92 + 0.14 * math.sin(t * math.pi * 2.2)
            zc = wave_z(y) + z_off
            xc = x_off + 0.012 * math.sin(t * math.pi * 3.0)
            w = half_w * w_scale
            # Blender Z-up: g2b_pos(x, y, z) = (x, -z, y)
            ring = [
                bm.verts.new(g2b_pos(xc - w, y, zc + half_t)),
                bm.verts.new(g2b_pos(xc + w, y, zc + half_t)),
                bm.verts.new(g2b_pos(xc + w, y, zc - half_t)),
                bm.verts.new(g2b_pos(xc - w, y, zc - half_t)),
            ]
            rings.append(ring)
        for i in range(steps):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(4):
                nk = (k + 1) % 4
                bm.faces.new([r0[k], r0[nk], r1[nk], r1[k]])
        bm.faces.new([rings[0][3], rings[0][2], rings[0][1], rings[0][0]])
        bm.faces.new([rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel_amt > 0:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=bevel_amt,
                segments=2,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        pb._stamp_part(bm, hex_color, shading_range=0.06)

    # Rich crispy crimson main meat strip
    make_wavy_ribbon(0.152, 0.036, 0.012, 0.605, 18, 0.0, 0.0, "#b91c1c", bevel_amt=0.014)
    # Two creamy-white marbling fat ribbons hugging front & back wave contour
    make_wavy_ribbon(0.032, 0.041, 0.025, 0.592, 18, -0.062, 0.0, "#fef3c7", bevel_amt=0.008)
    make_wavy_ribbon(0.028, 0.041, 0.028, 0.588, 18,  0.072, 0.0, "#fde68a", bevel_amt=0.008)

    pb.add_rosy_cheeks("bacon")


def build_tomato(pb: PartBuilder):
    # Plump smooth lathed heirloom red tomato with cute soft top/bottom dimples
    tomato_profile = [
        (0.0, 0.018),
        (0.090, 0.006),
        (0.178, 0.024),
        (0.242, 0.088),
        (0.266, 0.175),
        (0.264, 0.255),
        (0.236, 0.335),
        (0.172, 0.398),
        (0.090, 0.418),
        (0.0, 0.398),
    ]
    pb.add_lathe(tomato_profile, "#ef4444", segments=28, shading_range=0.07)

    # Star-shaped green leafy calyx crown (5 curved plush sepals)
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.18
        lx = math.sin(ang) * 0.115
        lz = math.cos(ang) * 0.115
        pb.add_sphere(
            0.056,
            "#22c55e" if i % 2 == 0 else "#16a34a",
            pos=(lx, 0.408, lz),
            rot_xyz=(0.35 * math.cos(ang), ang, -0.35 * math.sin(ang)),
            scale=(0.62, 0.24, 1.55),
            segments=12,
            rings=8,
        )

    # Little curved green stem popping out of the calyx center
    stem_pts = [
        (0.0, 0.395, 0.0),
        (0.008, 0.455, 0.0),
        (0.032, 0.500, -0.010),
        (0.064, 0.520, -0.018),
    ]
    pb.add_tube(stem_pts, [0.024, 0.019, 0.016, 0.013], "#15803d", ring_segments=10, cap_ends=True, shading_range=0.05)

    pb.add_rosy_cheeks("tomato")


def build_toast(pb: PartBuilder):
    """Cute ham & melted cheese toasted sandwich with golden crust, pink ham & corner cheddar flaps."""
    crust_corners = [(-0.205, 0.025), (0.205, 0.025), (0.215, 0.445), (-0.215, 0.445)]
    crust_pts = rounded_polygon_2d(crust_corners, [0.042, 0.042, 0.058, 0.058], arc_steps=5)
    crumb_corners = [(-0.172, 0.062), (0.172, 0.062), (0.180, 0.408), (-0.180, 0.408)]
    crumb_pts = rounded_polygon_2d(crumb_corners, [0.032, 0.032, 0.044, 0.044], arc_steps=4)

    # Back & front toasted bread slices with crisp golden crust rim + warm buttered crumb face
    for sz in (-0.052, 0.052):
        pb.add_extruded_poly(crust_pts, 0.042, "#b45309", pos=(0.0, 0.0, sz), bevel_amount=0.014, bevel_segments=2)
        pb.add_extruded_poly(crumb_pts, 0.050, "#f5deb3", pos=(0.0, 0.0, sz * 1.12), bevel_amount=0.010, bevel_segments=2)

    # Pink cooked ham slice peeking out around the edges
    ham_corners = [(-0.240, 0.085), (0.240, 0.085), (0.236, 0.415), (-0.236, 0.415)]
    ham_pts = rounded_polygon_2d(ham_corners, [0.05, 0.05, 0.06, 0.06], arc_steps=4)
    pb.add_extruded_poly(ham_pts, 0.024, "#fb7185", pos=(0.008, 0.015, 0.008), bevel_amount=0.008, bevel_segments=2)

    # Melted golden cheddar cheese peeking diagonally at the sides & bottom corners
    cheese_corners = [(-0.228, 0.055), (0.228, 0.055), (0.222, 0.400), (-0.222, 0.400)]
    cheese_pts = rounded_polygon_2d(cheese_corners, [0.025, 0.025, 0.025, 0.025], arc_steps=3)
    pb.add_extruded_poly(
        cheese_pts,
        0.022,
        "#facc15",
        pos=(-0.006, 0.0, -0.008),
        rot_xyz=(0.0, 0.0, 0.14),
        bevel_amount=0.007,
        bevel_segments=2,
    )
    # Cute glossy melted cheese drips hugging both side edges
    pb.add_sphere(0.032, "#f59e0b", pos=(-0.228, 0.155, 0.004), scale=(0.85, 1.35, 1.0), segments=10, rings=8)
    pb.add_sphere(0.028, "#facc15", pos=(0.226, 0.295, 0.006), scale=(0.85, 1.45, 1.0), segments=10, rings=8)

    pb.add_rosy_cheeks("toast")


def build_strawberry(pb: PartBuilder):
    """Smooth heart-shaped crimson strawberry with golden seeds, lush green calyx & curved stem."""
    berry_profile = [
        (0.0, 0.015),
        (0.048, 0.025),
        (0.115, 0.075),
        (0.185, 0.165),
        (0.225, 0.255),
        (0.232, 0.325),
        (0.205, 0.395),
        (0.135, 0.440),
        (0.055, 0.452),
        (0.0, 0.440),
    ]
    pb.add_lathe(berry_profile, "#ef4444", segments=24, shading_range=0.07)

    # Golden strawberry seeds nestled around the berry (skipping the front eye/cheek face patch)
    seed_rows = [
        (0.115, 0.148, 6, 0.2),
        (0.205, 0.206, 8, 0.55),
        (0.305, 0.230, 8, 0.22),
        (0.382, 0.208, 6, 0.5),
    ]
    for sy, sr, count, phase in seed_rows:
        for k in range(count):
            ang = phase + (2.0 * math.pi * k) / count
            sx = math.sin(ang) * sr
            sz = math.cos(ang) * sr
            # Leave front face clear so eyes & rosy cheeks pop cleanly!
            if sz > 0.115 and abs(sx) < 0.165 and 0.19 <= sy <= 0.35:
                continue
            pb.add_sphere(
                0.015,
                "#fde047",
                pos=(sx, sy, sz),
                scale=(0.75, 1.35, 0.65),
                rot_xyz=(0.0, ang, 0.0),
                segments=8,
                rings=6,
            )

    # Lush 5-leaf bright green calyx crown splayed cleanly over the top
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.12
        lx = math.sin(ang) * 0.115
        lz = math.cos(ang) * 0.115
        pb.add_sphere(
            0.056,
            "#22c55e" if i % 2 == 0 else "#16a34a",
            pos=(lx, 0.448, lz),
            rot_xyz=(0.38 * math.cos(ang), ang, -0.38 * math.sin(ang)),
            scale=(0.64, 0.24, 1.55),
            segments=10,
            rings=6,
        )

    # Cute curved green stem popping up from the center
    stem_pts = [
        (0.0, 0.435, 0.0),
        (0.010, 0.495, 0.0),
        (0.036, 0.540, -0.010),
        (0.068, 0.558, -0.018),
    ]
    pb.add_tube(stem_pts, [0.024, 0.019, 0.016, 0.013], "#15803d", ring_segments=8, cap_ends=True, shading_range=0.05)

    pb.add_rosy_cheeks("strawberry")


BUILDERS = {
    "pizza": build_pizza,
    "burger": build_burger,
    "nigiri": build_nigiri,
    "gyoza": build_gyoza,
    "carrot": build_carrot,
    "hotdog": build_hotdog,
    "broccoli": build_broccoli,
    "onigiri": build_onigiri,
    "fries": build_fries,
    "soda": build_soda,
    "bacon": build_bacon,
    "tomato": build_tomato,
    "toast": build_toast,
    "strawberry": build_strawberry,
}


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    out_dir = os.path.normpath(os.path.join(script_dir, "..", "raw", "characters"))
    os.makedirs(out_dir, exist_ok=True)

    print(f"[generate_food_characters] Blender bpy {bpy.app.version_string} -> {out_dir}")
    for char_id, builder_fn in BUILDERS.items():
        clear_scene()
        pb = PartBuilder(char_id)
        builder_fn(pb)
        pb.finalize_and_export(os.path.join(out_dir, f"{char_id}.glb"))

    print(f"[generate_food_characters] Done! Generated {len(BUILDERS)} smooth character GLBs.")


if __name__ == "__main__":
    main()
