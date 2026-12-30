"""
AirSports Headless Blender (`bpy`) Wave 2 Asset Generator.

Generates:
1. `cornhole_board.glb` — Sloped cedar cornhole board with crisp circular hole & painted stripes.
2. `cornhole_bag.glb`   — Plump stitched square beanbag pillow (white tintable for team colors).
3. `biplane.glb`        — Stylized open-cockpit biplane with twin wings, tail fin, struts & wheels.
4. `frying_pan.glb`     — Sleek frying pan with flared rim, handle & dark cooking surface.

Usage:
    assets/pipeline/.venv/bin/python assets/pipeline/scripts/generate_wave2_assets.py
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
        "[generate_wave2_assets.py] Error: run with assets/pipeline/.venv/bin/python",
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


def make_mat(name: str, roughness=0.38, metallic=0.1) -> bpy.types.Material:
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


def add_box(bm_dst, col_layer, sx, sy, sz, loc=(0, 0, 0), rot=(0, 0, 0), color="#ffffff", smooth=False):
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    m = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.transform(sub, matrix=m, verts=sub.verts)
    stamp(bm_dst, col_layer, sub, color, smooth=smooth)


def add_cyl(bm_dst, col_layer, r1, r2, depth, segs=16, loc=(0, 0, 0), rot=(0, 0, 0), color="#ffffff", smooth=True):
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    m = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(sub, matrix=m, verts=sub.verts)
    stamp(bm_dst, col_layer, sub, color, smooth=smooth)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export_bm(bm, name: str, out_path: str, roughness=0.38, metallic=0.1):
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
    print(f"[generate_wave2_assets] {name}.glb -> {kb:.1f} KB, {tris} tris")


def build_cornhole_board(out_path: str):
    """Sloped wooden cornhole board (0.96m wide x 1.72m long, deck facing player at -Y Blender / +Z Three)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    w = 0.96
    l = 1.72
    thick = 0.05
    # Outer wood skirt walls
    add_box(bm, col, 0.06, l, 0.12, loc=(-w / 2 + 0.03, 0, -0.035), color="#78350f")
    add_box(bm, col, 0.06, l, 0.12, loc=(w / 2 - 0.03, 0, -0.035), color="#78350f")
    add_box(bm, col, w, 0.06, 0.12, loc=(0, -l / 2 + 0.03, -0.035), color="#78350f")
    add_box(bm, col, w, 0.06, 0.12, loc=(0, l / 2 - 0.03, -0.035), color="#78350f")

    # Top deck slab built as clean plates leaving an exact circular hole at y = +0.46, r = 0.12
    hole_y = 0.46
    hole_r = 0.12
    lower_len = (hole_y - hole_r) - (-l / 2)
    lower_cy = -l / 2 + lower_len / 2
    add_box(bm, col, w - 0.015, lower_len, thick, loc=(0, lower_cy, 0), color="#d97706")
    # Bold painted diagonal V-stripes & center stripe facing the player
    add_box(bm, col, 0.075, 0.80, 0.010, loc=(-0.22, -0.24, 0.026), rot=(0, 0, 0.34), color="#fef3c7")
    add_box(bm, col, 0.075, 0.80, 0.010, loc=(0.22, -0.24, 0.026), rot=(0, 0, -0.34), color="#fef3c7")
    add_box(bm, col, 0.046, 0.62, 0.010, loc=(0, -0.48, 0.026), color="#ef4444")

    # Upper deck strip (above hole)
    upper_len = (l / 2) - (hole_y + hole_r)
    upper_cy = l / 2 - upper_len / 2
    add_box(bm, col, w - 0.015, upper_len, thick, loc=(0, upper_cy, 0), color="#d97706")
    # Left & right strips flanking hole
    side_w = (w / 2 - hole_r) - 0.006
    add_box(bm, col, side_w, hole_r * 2, thick, loc=(-hole_r - side_w / 2, hole_y, 0), color="#d97706")
    add_box(bm, col, side_w, hole_r * 2, thick, loc=(hole_r + side_w / 2, hole_y, 0), color="#d97706")

    # Circular trim ring around hole + dark interior pit cylinder
    segs = 24
    for i in range(segs):
        a = (i / segs) * math.tau
        tx = math.cos(a) * (hole_r + 0.014)
        ty = hole_y + math.sin(a) * (hole_r + 0.014)
        add_box(bm, col, 0.038, 0.040, 0.014, loc=(tx, ty, 0.024), rot=(0, 0, a), color="#fef3c7")
    add_cyl(bm, col, hole_r - 0.003, hole_r - 0.003, 0.085, segs=24, loc=(0, hole_y, -0.025), color="#111827")

    # Rear folding support legs (under raised +Y back end)
    add_box(bm, col, 0.075, 0.075, 0.42, loc=(-0.34, 0.62, -0.21), rot=(-0.22, 0, 0), color="#92400e")
    add_box(bm, col, 0.075, 0.075, 0.42, loc=(0.34, 0.62, -0.21), rot=(-0.22, 0, 0), color="#92400e")

    # POSITIVE +13.5 deg around X lifts +Y (hole/rear) UP and lowers -Y (front) DOWN toward the player!
    bmesh.ops.transform(
        bm,
        matrix=Matrix.Translation((0, 0, 0.30)) @ Euler((math.radians(13.5), 0, 0), "XYZ").to_matrix().to_4x4(),
        verts=bm.verts,
    )
    export_bm(bm, "cornhole_board", out_path, roughness=0.45, metallic=0.04)


def build_cornhole_bag(out_path: str):
    """Plump square beanbag pillow (0.16 x 0.16 x 0.046m), near-white for clean theme color tinting."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    bmesh.ops.subdivide_edges(sub, edges=sub.edges[:], cuts=3, use_grid_fill=True)
    for v in sub.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        # Soft pillow puffiness: thicker in center, pinched seams on edges
        puff = math.cos(nx * 1.15) * math.cos(ny * 1.15)
        edge_round = 1.0 - 0.12 * (nx * nx * ny * ny)
        v.co.x = v.co.x * 0.175 * edge_round
        v.co.y = v.co.y * 0.175 * edge_round
        v.co.z = v.co.z * (0.048 * (0.58 + 0.62 * max(0.0, puff)))
    stamp(bm, col, sub, "#f8fafc", smooth=True)
    export_bm(bm, "cornhole_bag", out_path, roughness=0.72, metallic=0.02)


def add_rod(bm_dst, col_layer, p0, p1, r0, r1=None, segs=5, color="#475569", smooth=True):
    """Add a tapered cylindrical strut or wire connecting 3D points p0 and p1."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-5:
        return
    if r1 is None:
        r1 = r0
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
    mid = (v0 + v1) * 0.5
    m = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(sub, matrix=m, verts=sub.verts)
    stamp(bm_dst, col_layer, sub, color, smooth=smooth)


def add_loft(bm_dst, col_layer, rings, cap_start=True, cap_end=True, band_colors=None, smooth=True, face_color_fn=None):
    """Loft a list of closed vertex rings (each ring same length) with optional per-band or per-face colors."""
    n = len(rings[0])
    ring_verts = [[bm_dst.verts.new(pt) for pt in ring] for ring in rings]
    num_bands = len(rings) - 1
    created_faces = []
    for bi in range(num_bands):
        r_a = ring_verts[bi]
        r_b = ring_verts[bi + 1]
        base_hex = band_colors[bi] if band_colors else "#f8fafc"
        for i in range(n):
            ni = (i + 1) % n
            try:
                nf = bm_dst.faces.new([r_a[i], r_a[ni], r_b[ni], r_b[i]])
            except ValueError:
                continue
            nf.smooth = smooth
            c_hex = face_color_fn(bi, i, nf) if face_color_fn else base_hex
            rgba = hex_to_srgb_rgba(c_hex)
            for lp in nf.loops:
                lp[col_layer] = rgba
            created_faces.append(nf)
    if cap_start:
        try:
            nf = bm_dst.faces.new(list(reversed(ring_verts[0])))
            nf.smooth = False
            c_hex = band_colors[0] if band_colors else "#f8fafc"
            rgba = hex_to_srgb_rgba(c_hex)
            for lp in nf.loops:
                lp[col_layer] = rgba
            created_faces.append(nf)
        except ValueError:
            pass
    if cap_end:
        try:
            nf = bm_dst.faces.new(ring_verts[-1])
            nf.smooth = False
            c_hex = band_colors[-1] if band_colors else "#f8fafc"
            rgba = hex_to_srgb_rgba(c_hex)
            for lp in nf.loops:
                lp[col_layer] = rgba
            created_faces.append(nf)
        except ValueError:
            pass
    # Fix normals consistently on this lofted piece
    if created_faces:
        bmesh.ops.recalc_face_normals(bm_dst, faces=created_faces)


def build_airfoil_points(chord: float, thickness: float, cy: float, cz: float, sx: float, camber: float = 0.018):
    """Return a 7-point closed airfoil loop (leading edge -> upper -> trailing -> lower) in YZ at X=sx."""
    # u goes from +0.5 (leading edge +Y) to -0.5 (trailing edge -Y)
    profile = [
        (0.50, 0.00),
        (0.32, 0.46 + camber * 0.6),
        (0.05, 0.54 + camber),
        (-0.26, 0.34 + camber * 0.5),
        (-0.50, 0.00),
        (-0.18, -0.34),
        (0.24, -0.38),
    ]
    return [(sx, cy + u * chord, cz + v * thickness) for (u, v) in profile]


def build_biplane(out_path: str):
    """Detailed low-poly open-cockpit biplane facing +Y Blender (-Z Three)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Colors (multiplied by player's theme color in DogfightScene.ts!)
    C_MAIN = "#ffffff"       # Vivid theme color base
    C_BRIGHT = "#f8fafc"     # Bright crisp airframe panels
    C_BAND = "#cbd5e1"       # Tonal two-tone racing stripes & trim
    C_TRIM = "#94a3b8"       # Subtle darker thematic trim (aileron/elevator/rudder)
    C_HIGH = "#f1f5f9"       # Spinner & hubcaps
    C_GLASS = "#e0f2fe"      # Tinted windscreen glass
    C_METAL = "#334155"      # Engine cylinders, struts
    C_DARK = "#283344"       # Exhaust pipes, machine guns, windscreen frame
    C_INTERIOR = "#141923"   # Recessed cockpit/firewall
    C_RUBBER = "#1e293b"     # Tires, gun barrels
    C_WIRE = "#475569"       # Rigging X-bracing wires, tail skid
    C_LEATHER = "#3f2e21"    # Cockpit coaming rim

    # --- 1. Sculpted lofted fuselage (9 cross-section rings, 12 segs) ---
    # (y, rx, rz_top, rz_bot, z_center)
    fuse_specs = [
        (-1.66, 0.05, 0.14, 0.10, 0.10),
        (-1.38, 0.12, 0.21, 0.15, 0.08),
        (-0.96, 0.20, 0.26, 0.20, 0.06),
        (-0.48, 0.27, 0.30, 0.25, 0.03),
        (-0.08, 0.30, 0.29, 0.28, 0.01),
        (0.32, 0.33, 0.32, 0.30, 0.01),
        (0.82, 0.35, 0.34, 0.32, 0.00),
        (1.20, 0.35, 0.34, 0.33, 0.00),
        (1.36, 0.31, 0.31, 0.30, 0.00),
    ]
    fuse_segs = 12
    fuse_rings = []
    for (fy, rx, rzt, rzb, zc) in fuse_specs:
        ring = []
        for i in range(fuse_segs):
            a = (i / fuse_segs) * math.tau
            ca = math.cos(a)
            sa = math.sin(a)
            rz = rzt if sa >= 0 else rzb
            # Subtle flat-sided fuselage bulge on upper flanks for classic biplane charm
            ring.append((ca * rx, fy, zc + sa * rz))
        fuse_rings.append(ring)

    def fuse_color(bi, i, _nf):
        # Classic side racing stripe on middle flanks (indices near 0 and 6)
        side = i in (0, 5, 6, 11)
        if bi == 1:
            return C_BAND  # Rear fuselage tail band
        if bi in (2, 3, 4, 5, 6) and side:
            return C_BAND
        if bi == 7:
            return C_BAND  # Nose transition collar
        return C_MAIN

    add_loft(bm, col, fuse_rings, cap_start=True, cap_end=True, face_color_fn=fuse_color, smooth=True)

    # Dorsal headrest fairing behind cockpit tapering into vertical fin
    head_rings = [
        [(-0.14, -0.34, 0.28), (-0.07, -0.34, 0.38), (0.07, -0.34, 0.38), (0.14, -0.34, 0.28), (0.0, -0.34, 0.24)],
        [(-0.12, -0.62, 0.27), (-0.06, -0.62, 0.37), (0.06, -0.62, 0.37), (0.12, -0.62, 0.27), (0.0, -0.62, 0.23)],
        [(-0.08, -0.96, 0.25), (-0.04, -0.96, 0.33), (0.04, -0.96, 0.33), (0.08, -0.96, 0.25), (0.0, -0.96, 0.22)],
        [(-0.04, -1.24, 0.23), (-0.02, -1.24, 0.27), (0.02, -1.24, 0.27), (0.04, -1.24, 0.23), (0.0, -1.24, 0.20)],
    ]
    add_loft(bm, col, head_rings, cap_start=True, cap_end=True, band_colors=[C_BAND, C_MAIN, C_MAIN], smooth=True)

    # --- 2. Open cockpit + padded coaming rim + 3-pane retro windscreen ---
    add_cyl(bm, col, 0.23, 0.21, 0.08, segs=12, loc=(0, -0.08, 0.27), color=C_INTERIOR)
    # Padded leather coaming ring built as segmented low-poly tube around the cockpit cutout
    coam_segs = 10
    coam_rx, coam_ry = 0.25, 0.27
    coam_r = 0.036
    coam_cy, coam_cz = -0.08, 0.305
    for i in range(coam_segs):
        a0 = (i / coam_segs) * math.tau
        a1 = ((i + 1) / coam_segs) * math.tau
        p0 = (math.cos(a0) * coam_rx, coam_cy + math.sin(a0) * coam_ry, coam_cz + (0.02 if math.sin(a0) < 0 else 0.0))
        p1 = (math.cos(a1) * coam_rx, coam_cy + math.sin(a1) * coam_ry, coam_cz + (0.02 if math.sin(a1) < 0 else 0.0))
        add_rod(bm, col, p0, p1, coam_r, coam_r, segs=4, color=C_LEATHER, smooth=True)

    # 3-pane angled windscreen ahead of pilot
    add_box(bm, col, 0.20, 0.016, 0.14, loc=(0.0, 0.24, 0.39), rot=(0.56, 0, 0), color=C_GLASS, smooth=False)
    add_box(bm, col, 0.12, 0.016, 0.13, loc=(-0.14, 0.20, 0.38), rot=(0.52, 0.0, 0.52), color=C_GLASS, smooth=False)
    add_box(bm, col, 0.12, 0.016, 0.13, loc=(0.14, 0.20, 0.38), rot=(0.52, 0.0, -0.52), color=C_GLASS, smooth=False)
    # Windscreen frame bars
    ws_bot = [(-0.18, 0.17, 0.33), (-0.09, 0.26, 0.34), (0.09, 0.26, 0.34), (0.18, 0.17, 0.33)]
    ws_top = [(-0.15, 0.12, 0.43), (-0.08, 0.20, 0.45), (0.08, 0.20, 0.45), (0.15, 0.12, 0.43)]
    for k in range(4):
        add_rod(bm, col, ws_bot[k], ws_top[k], 0.012, segs=4, color=C_DARK, smooth=False)
    for k in range(3):
        add_rod(bm, col, ws_top[k], ws_top[k + 1], 0.012, segs=4, color=C_DARK, smooth=False)

    # --- 3. Radial engine cowling, 7 cylinders, twin exhausts & spinner cone ---
    cowl_specs = [
        (1.24, 0.355),
        (1.36, 0.395),
        (1.48, 0.385),
        (1.54, 0.340),
        (1.51, 0.275),
    ]
    cowl_segs = 12
    cowl_rings = [
        [(math.cos(i / cowl_segs * math.tau) * r, cy, math.sin(i / cowl_segs * math.tau) * r) for i in range(cowl_segs)]
        for (cy, r) in cowl_specs
    ]
    add_loft(bm, col, cowl_rings, cap_start=False, cap_end=False, band_colors=[C_MAIN, C_BRIGHT, C_BAND, C_BAND], smooth=True)
    # Dark recessed engine firewall inside cowling
    add_cyl(bm, col, 0.285, 0.285, 0.06, segs=12, loc=(0, 1.44, 0.0), rot=(math.pi / 2, 0, 0), color=C_INTERIOR)
    # 7 radial engine cylinders peeking around the front cowling
    for k in range(7):
        ang = (k / 7.0) * math.tau + 0.18
        px = math.cos(ang) * 0.23
        pz = math.sin(ang) * 0.23
        add_rod(bm, col, (math.cos(ang) * 0.08, 1.47, math.sin(ang) * 0.08), (px, 1.47, pz), 0.055, 0.048, segs=6, color=C_METAL, smooth=False)
    # Propeller spinner nose cone (ends around y=+1.72 -> Three z=-1.72)
    add_cyl(bm, col, 0.145, 0.028, 0.25, segs=10, loc=(0, 1.60, 0.0), rot=(-math.pi / 2, 0, 0), color=C_HIGH, smooth=True)

    # Twin swept-back side exhaust pipes
    for sx in (-1.0, 1.0):
        add_rod(bm, col, (sx * 0.30, 1.24, -0.10), (sx * 0.38, 1.06, -0.13), 0.036, 0.032, segs=5, color=C_DARK)
        add_rod(bm, col, (sx * 0.38, 1.06, -0.13), (sx * 0.37, 0.32, -0.15), 0.032, 0.028, segs=5, color=C_DARK)

    # --- 4. Twin nose machine guns ahead of windscreen ---
    for sx in (-0.13, 0.13):
        add_cyl(bm, col, 0.030, 0.028, 0.34, segs=6, loc=(sx, 0.78, 0.31), rot=(math.pi / 2, 0, 0), color=C_DARK)
        add_cyl(bm, col, 0.015, 0.015, 0.28, segs=5, loc=(sx, 1.05, 0.31), rot=(math.pi / 2, 0, 0), color=C_RUBBER)
        add_box(bm, col, 0.045, 0.08, 0.07, loc=(sx, 0.60, 0.28), color=C_METAL)

    # --- 5. Lofted airfoil Upper & Lower Wings ---
    # Upper wing: span 3.40, rear center cutout notch so food pilot stays clearly visible
    upper_stations = [
        # (sx, chord, thick, cy, cz)
        (-1.70, 0.44, 0.072, 0.42, 0.57),
        (-1.54, 0.56, 0.095, 0.43, 0.58),
        (-1.12, 0.64, 0.110, 0.44, 0.58),
        (-0.34, 0.64, 0.110, 0.44, 0.58),
        (0.00, 0.46, 0.092, 0.53, 0.58),   # Rear center cutout notch!
        (0.34, 0.64, 0.110, 0.44, 0.58),
        (1.12, 0.64, 0.110, 0.44, 0.58),
        (1.54, 0.56, 0.095, 0.43, 0.58),
        (1.70, 0.44, 0.072, 0.42, 0.57),
    ]
    upper_rings = [build_airfoil_points(ch, th, cy, cz, sx) for (sx, ch, th, cy, cz) in upper_stations]

    def upper_wing_color(bi, i, _nf):
        if bi in (0, 7):
            return C_BAND  # Wingtip racing bands
        if bi == 1 or bi == 6:
            return C_TRIM if i in (3, 4) else C_BRIGHT  # Aileron trailing contrast
        if i in (3, 4):
            return C_BAND
        return C_MAIN

    add_loft(bm, col, upper_rings, cap_start=True, cap_end=True, face_color_fn=upper_wing_color, smooth=True)
    # Tiny upper wingtip nav pods
    for sx in (-1.71, 1.71):
        add_cyl(bm, col, 0.035, 0.024, 0.18, segs=6, loc=(sx, 0.44, 0.57), rot=(math.pi / 2, 0, 0), color=C_BAND)

    # Lower wing: span 2.90, subtle upward dihedral (~3.5 deg)
    lower_stations = [
        (-1.45, 0.42, 0.068, 0.31, -0.10),
        (-1.26, 0.54, 0.090, 0.32, -0.12),
        (-0.82, 0.60, 0.102, 0.33, -0.15),
        (0.00, 0.62, 0.108, 0.34, -0.19),
        (0.82, 0.60, 0.102, 0.33, -0.15),
        (1.26, 0.54, 0.090, 0.32, -0.12),
        (1.45, 0.42, 0.068, 0.31, -0.10),
    ]
    lower_rings = [build_airfoil_points(ch, th, cy, cz, sx) for (sx, ch, th, cy, cz) in lower_stations]

    def lower_wing_color(bi, i, _nf):
        if bi in (0, 5):
            return C_BAND
        if i in (3, 4):
            return C_BAND
        return C_MAIN

    add_loft(bm, col, lower_rings, cap_start=True, cap_end=True, face_color_fn=lower_wing_color, smooth=True)

    # --- 6. Interplane struts, cabane struts & X-bracing rigging wires ---
    for sx in (-1.06, 1.06):
        # Front & rear interplane struts
        add_rod(bm, col, (sx, 0.50, -0.12), (sx * 1.04, 0.58, 0.56), 0.024, 0.024, segs=5, color=C_METAL)
        add_rod(bm, col, (sx, 0.16, -0.12), (sx * 1.04, 0.24, 0.56), 0.024, 0.024, segs=5, color=C_METAL)
        # X-bracing diagonal rigging wires between fuselage/lower root and outer struts
        sgn = 1.0 if sx > 0 else -1.0
        add_rod(bm, col, (sgn * 0.34, 0.48, -0.14), (sx * 1.02, 0.56, 0.54), 0.011, 0.011, segs=4, color=C_WIRE, smooth=False)
        add_rod(bm, col, (sgn * 0.34, 0.54, 0.55), (sx * 1.02, 0.48, -0.10), 0.011, 0.011, segs=4, color=C_WIRE, smooth=False)

    # 4 angled cabane struts supporting center upper wing
    for sx in (-1.0, 1.0):
        add_rod(bm, col, (sx * 0.24, 0.58, 0.25), (sx * 0.38, 0.62, 0.56), 0.022, 0.022, segs=5, color=C_METAL)
        add_rod(bm, col, (sx * 0.22, 0.28, 0.25), (sx * 0.36, 0.26, 0.56), 0.022, 0.022, segs=5, color=C_METAL)

    # --- 7. Sculpted tail empennage & rear tailwheel ---
    hstab_stations = [
        (-0.72, 0.28, 0.044, -1.52, 0.11),
        (-0.56, 0.42, 0.062, -1.49, 0.11),
        (0.00, 0.46, 0.068, -1.46, 0.11),
        (0.56, 0.42, 0.062, -1.49, 0.11),
        (0.72, 0.28, 0.044, -1.52, 0.11),
    ]
    hstab_rings = [build_airfoil_points(ch, th, cy, cz, sx, camber=0.0) for (sx, ch, th, cy, cz) in hstab_stations]

    def hstab_color(bi, i, _nf):
        if i in (3, 4):
            return C_TRIM  # Contrasting elevator trim strip
        if bi in (0, 3):
            return C_BAND
        return C_MAIN

    add_loft(bm, col, hstab_rings, cap_start=True, cap_end=True, face_color_fn=hstab_color, smooth=True)
    # Under-tail brace struts
    for sx in (-1.0, 1.0):
        add_rod(bm, col, (sx * 0.09, -1.42, -0.02), (sx * 0.36, -1.44, 0.09), 0.015, 0.015, segs=4, color=C_METAL, smooth=False)

    # Sculpted curved vertical fin + rounded rudder (custom profile extruded symmetrically)
    fin_outline = [
        (-1.14, 0.18),
        (-1.40, 0.48),
        (-1.56, 0.72),
        (-1.68, 0.71),
        (-1.75, 0.50),
        (-1.73, 0.18),
        (-1.52, 0.10),
    ]
    hw_front = 0.036
    hw_mid = 0.032
    left_v = [bm.verts.new((-(hw_front if y > -1.45 else hw_mid), y, z)) for (y, z) in fin_outline]
    right_v = [bm.verts.new(((hw_front if y > -1.45 else hw_mid), y, z)) for (y, z) in fin_outline]
    fin_faces = []
    nf_l = bm.faces.new(list(reversed(left_v)))
    nf_r = bm.faces.new(right_v)
    fin_faces.extend([nf_l, nf_r])
    m = len(fin_outline)
    for i in range(m):
        ni = (i + 1) % m
        nf = bm.faces.new([left_v[i], left_v[ni], right_v[ni], right_v[i]])
        fin_faces.append(nf)
    bmesh.ops.recalc_face_normals(bm, faces=fin_faces)
    for nf in fin_faces:
        nf.smooth = False
        avg_y = sum(v.co.y for v in nf.verts) / len(nf.verts)
        avg_z = sum(v.co.z for v in nf.verts) / len(nf.verts)
        c_hex = C_TRIM if avg_y < -1.58 else (C_BAND if avg_z > 0.54 else C_MAIN)
        rgba = hex_to_srgb_rgba(c_hex)
        for lp in nf.loops:
            lp[col] = rgba

    # Rear tail skid + mini tailwheel
    add_rod(bm, col, (0.0, -1.50, 0.01), (0.0, -1.58, -0.15), 0.018, 0.014, segs=4, color=C_WIRE, smooth=False)
    add_cyl(bm, col, 0.065, 0.065, 0.042, segs=8, loc=(0.0, -1.58, -0.16), rot=(0, math.pi / 2, 0), color=C_RUBBER)

    # --- 8. Retro landing gear: V-struts, axle, tires, hubcaps & wheel spats ---
    for sx in (-1.0, 1.0):
        wx = sx * 0.48
        wy = 0.62
        wz = -0.58
        # Front & rear V-struts
        add_rod(bm, col, (sx * 0.24, 0.86, -0.24), (wx * 0.90, wy, wz), 0.024, 0.022, segs=5, color=C_METAL)
        add_rod(bm, col, (sx * 0.22, 0.38, -0.22), (wx * 0.90, wy, wz), 0.024, 0.022, segs=5, color=C_METAL)
        # Tire & hubcap
        add_cyl(bm, col, 0.175, 0.175, 0.095, segs=12, loc=(wx, wy, wz), rot=(0, math.pi / 2, 0), color=C_RUBBER)
        add_cyl(bm, col, 0.072, 0.072, 0.106, segs=10, loc=(wx, wy, wz), rot=(0, math.pi / 2, 0), color=C_HIGH)
        # Streamlined wheel spat arching over top of each wheel
        spat_specs = [
            (wy - 0.28, 0.032, 0.040, wz + 0.03),
            (wy - 0.10, 0.078, 0.105, wz + 0.10),
            (wy + 0.08, 0.082, 0.115, wz + 0.10),
            (wy + 0.24, 0.048, 0.068, wz + 0.05),
        ]
        spat_rings = [
            [(wx + math.cos(i / 6 * math.tau) * rx, sy, sz + math.sin(i / 6 * math.tau) * rz) for i in range(6)]
            for (sy, rx, rz, sz) in spat_specs
        ]
        add_loft(bm, col, spat_rings, cap_start=True, cap_end=True, band_colors=[C_BAND, C_MAIN, C_BAND], smooth=True)

    # Spreader axle bar linking wheels
    add_rod(bm, col, (-0.45, 0.62, -0.58), (0.45, 0.62, -0.58), 0.022, 0.022, segs=5, color=C_METAL)

    # Nose points toward +Y in Blender (-Z in Three.js with export_yup=True)
    export_bm(bm, "biplane", out_path, roughness=0.28, metallic=0.22)


def build_frying_pan(out_path: str):
    """Stylish frying pan centered on pan bowl, handle extending toward +Y Blender (-Z Three)."""
    clear_scene()
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Color")

    # Outer shell / flared rim (near-white metallic for tinting)
    add_cyl(bm, col, 0.30, 0.37, 0.09, segs=24, loc=(0, 0, 0.045), color="#e2e8f0")
    # Non-stick dark cooking floor recessed inside rim
    add_cyl(bm, col, 0.29, 0.31, 0.03, segs=24, loc=(0, 0, 0.08), color="#1e293b")
    # Metallic handle bracket + wooden grip handle
    add_box(bm, col, 0.075, 0.16, 0.025, loc=(0, -0.40, 0.07), rot=(0.14, 0, 0), color="#cbd5e1")
    add_cyl(bm, col, 0.032, 0.038, 0.36, segs=12, loc=(0, -0.60, 0.11), rot=(math.pi / 2 - 0.14, 0, 0), color="#92400e")
    export_bm(bm, "frying_pan", out_path, roughness=0.30, metallic=0.42)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    raw_dir = os.path.normpath(os.path.join(here, "..", "raw"))
    build_cornhole_board(os.path.join(raw_dir, "cornhole_board.glb"))
    build_cornhole_bag(os.path.join(raw_dir, "cornhole_bag.glb"))
    build_biplane(os.path.join(raw_dir, "biplane.glb"))
    build_frying_pan(os.path.join(raw_dir, "frying_pan.glb"))


if __name__ == "__main__":
    main()
