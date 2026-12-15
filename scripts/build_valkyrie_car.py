"""
Procedural Low-Wide Sports Car ("Valkyrie RS" Original Design) for Blender 3.6+ / 4.x
- Zero external assets, zero logos, original design.
- Builds: sculpted body, 4 turning wheels, transmissive glass, emissive lights,
  aerodynamic side mirrors, and full interior (seats, dashboard, digital cluster,
  center console, steering wheel).
- Exports web-ready .glb (with steering/wheel hierarchy preserved), prints exact
  evaluated triangle count, and renders 4 views: front, back, side, driver_seat.

Run headless:
  blender --background --python scripts/build_valkyrie_car.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "exports"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(
    name,
    base_color=(0.1, 0.25, 0.65, 1.0),
    metallic=0.0,
    roughness=0.5,
    coat_weight=0.0,
    transmission=0.0,
    ior=1.48,
    emission_color=(0.0, 0.0, 0.0, 1.0),
    emission_strength=0.0,
    alpha=1.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Alpha"].default_value = alpha

    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
        bsdf.inputs["Coat Roughness"].default_value = 0.06
    elif "Clearcoat" in bsdf.inputs:
        bsdf.inputs["Clearcoat"].default_value = coat_weight
        bsdf.inputs["Clearcoat Roughness"].default_value = 0.06

    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    elif "Transmission" in bsdf.inputs:
        bsdf.inputs["Transmission"].default_value = transmission

    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission_color
    elif "Emission" in bsdf.inputs:
        bsdf.inputs["Emission"].default_value = emission_color
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def create_box(name, size, loc, rot=(0, 0, 0), mat=None, parent=None, bevel=0.0):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            segments=2,
            affect="EDGES",
        )
    bm.to_mesh(mesh)
    bm.free()

    obj.location = loc
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def create_cylinder(name, radius, depth, segments, loc, rot=(0, 0, 0), mat=None, parent=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=depth,
    )
    bm.to_mesh(mesh)
    bm.free()

    obj.location = loc
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def create_sculpted_body(name, mat, parent):
    """
    Creates a low, wide sports-car body with sloped nose, rear engine deck,
    and sculpted side haunches framing an open recessed cockpit tub so the
    interior is completely unobstructed through the glass.
    Coordinate convention: +Y forward, +X right, +Z up (Blender native).
    """
    def build_loft(part_name, stations):
        mesh = bpy.data.meshes.new(part_name + "_Mesh")
        obj = bpy.data.objects.new(part_name, mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()
        rings = []
        for y, hw, bz, tz in stations:
            pts = [
                Vector((-hw * 0.92, y, bz)),
                Vector((hw * 0.92, y, bz)),
                Vector((hw, y, (bz + tz) * 0.52)),
                Vector((hw * 0.90, y, tz)),
                Vector((-hw * 0.90, y, tz)),
                Vector((-hw, y, (bz + tz) * 0.52)),
            ]
            rings.append([bm.verts.new(p) for p in pts])
        n = len(rings[0])
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(n):
                jn = (j + 1) % n
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.03, segments=2, affect="EDGES")
        bm.to_mesh(mesh)
        bm.free()
        for poly in mesh.polygons:
            poly.use_smooth = True
        obj.data.materials.append(mat)
        obj.parent = parent
        return obj

    # Front nose & hood
    front = build_loft(
        name + "_FrontHood",
        [
            (0.55, 1.00, 0.20, 0.72),
            (1.15, 1.02, 0.19, 0.65),
            (1.70, 0.99, 0.20, 0.54),
            (2.24, 0.88, 0.22, 0.44),
        ],
    )
    # Rear haunches & engine deck
    build_loft(
        name + "_RearDeck",
        [
            (-2.22, 0.94, 0.24, 0.80),
            (-1.60, 1.03, 0.20, 0.84),
            (-0.78, 1.04, 0.18, 0.78),
        ],
    )
    # Sculpted side doors leaving the cabin tub open
    for sx in (-1, 1):
        create_box(
            f"{name}_Door_{'R' if sx > 0 else 'L'}",
            size=(0.24, 1.44, 0.50),
            loc=(sx * 0.88, -0.12, 0.49),
            mat=mat,
            parent=parent,
            bevel=0.03,
        )
    return front


def create_wheel(name, steer_parent, is_right, radius, width, tire_mat, rim_mat, glow_mat, caliper_mat):
    """Creates a turning wheel assembly (tire, 5-spoke alloy rim, glowing accent ring, caliper)."""
    spin_pivot = bpy.data.objects.new(name + "_SpinPivot", None)
    bpy.context.collection.objects.link(spin_pivot)
    spin_pivot.parent = steer_parent

    # Tire (aligned along X axle)
    create_cylinder(
        name + "_Tire",
        radius=radius,
        depth=width,
        segments=28,
        loc=(0, 0, 0),
        rot=(0, math.pi / 2, 0),
        mat=tire_mat,
        parent=spin_pivot,
    )

    # Alloy Dish
    create_cylinder(
        name + "_RimDish",
        radius=radius * 0.64,
        depth=width * 0.82,
        segments=20,
        loc=(0, 0, 0),
        rot=(0, math.pi / 2, 0),
        mat=rim_mat,
        parent=spin_pivot,
    )

    # 5 Spokes
    for i in range(5):
        ang = (i / 5.0) * math.pi * 2.0
        spoke_x = (width * 0.36) if is_right else -(width * 0.36)
        create_box(
            f"{name}_Spoke_{i}",
            size=(0.04, 0.055, radius * 1.18),
            loc=(spoke_x, 0, 0),
            rot=(ang, 0, 0),
            mat=rim_mat,
            parent=spin_pivot,
        )

    # Outer glowing rim accent
    ring_mesh = bpy.data.meshes.new(name + "_GlowRing_Mesh")
    ring_obj = bpy.data.objects.new(name + "_GlowRing", ring_mesh)
    bpy.context.collection.objects.link(ring_obj)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=False, radius=radius * 0.58, segments=28)
    # Extrude slight thickness
    ret = bmesh.ops.extrude_edge_only(bm, edges=bm.edges)
    verts = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.scale(bm, vec=(0.92, 0.92, 1.0), verts=verts)
    bm.to_mesh(ring_mesh)
    bm.free()
    ring_obj.rotation_euler = (0, math.pi / 2, 0)
    ring_obj.location = ((width * 0.43) if is_right else -(width * 0.43), 0, 0)
    ring_obj.data.materials.append(glow_mat)
    ring_obj.parent = spin_pivot

    # Non-spinning brake caliper attached to steer_parent
    create_box(
        name + "_Caliper",
        size=(width * 0.45, radius * 0.34, radius * 0.44),
        loc=(0, -radius * 0.32, 0.04),
        mat=caliper_mat,
        parent=steer_parent,
        bevel=0.015,
    )

    return spin_pivot


def build_car():
    clear_scene()

    root = bpy.data.objects.new("Valkyrie_RS_Root", None)
    bpy.context.collection.objects.link(root)

    # Materials
    mat_paint = make_material(
        "CarPaint_Cobalt",
        base_color=(0.06, 0.22, 0.58, 1.0),
        metallic=0.72,
        roughness=0.18,
        coat_weight=1.0,
    )
    mat_carbon = make_material(
        "Carbon_Trim",
        base_color=(0.04, 0.045, 0.06, 1.0),
        metallic=0.25,
        roughness=0.52,
    )
    mat_glass = make_material(
        "Cockpit_Glass",
        base_color=(0.75, 0.88, 1.0, 1.0),
        metallic=0.0,
        roughness=0.05,
        coat_weight=1.0,
        transmission=0.9,
        ior=1.52,
        alpha=0.35,
    )
    mat_mirror = make_material(
        "Mirror_Chrome",
        base_color=(0.92, 0.95, 1.0, 1.0),
        metallic=1.0,
        roughness=0.03,
    )
    mat_headlight = make_material(
        "Headlight_Glow",
        base_color=(0.9, 0.97, 1.0, 1.0),
        roughness=0.1,
        emission_color=(0.75, 0.92, 1.0, 1.0),
        emission_strength=14.0,
    )
    mat_taillight = make_material(
        "Taillight_Glow",
        base_color=(1.0, 0.06, 0.14, 1.0),
        roughness=0.12,
        emission_color=(1.0, 0.05, 0.15, 1.0),
        emission_strength=12.0,
    )
    mat_cyan_glow = make_material(
        "Accent_Cyan_Glow",
        base_color=(0.05, 0.78, 0.92, 1.0),
        roughness=0.2,
        emission_color=(0.04, 0.78, 0.95, 1.0),
        emission_strength=6.5,
    )
    mat_tire = make_material("Tire_Rubber", base_color=(0.03, 0.035, 0.04, 1.0), roughness=0.82)
    mat_rim = make_material("Alloy_Rim", base_color=(0.75, 0.78, 0.84, 1.0), metallic=0.92, roughness=0.18)
    mat_leather = make_material("Interior_Alcantara", base_color=(0.06, 0.065, 0.08, 1.0), roughness=0.72)
    mat_dash_screen = make_material(
        "Dash_Digital_Glow",
        base_color=(0.04, 0.65, 0.85, 1.0),
        emission_color=(0.04, 0.75, 0.95, 1.0),
        emission_strength=5.5,
    )

    # 1. Primary Body Hull + Roof Pillars + Aero Parts
    create_sculpted_body("Body_LowerHull", mat_paint, root)

    # Roof Cap & A/C Pillars framing the interior
    create_box("Body_RoofPanel", (1.32, 1.05, 0.06), (0, -0.32, 1.15), mat=mat_paint, parent=root, bevel=0.025)
    for sx in (-1, 1):
        create_box(
            f"Pillar_A_{'R' if sx > 0 else 'L'}",
            (0.06, 0.82, 0.06),
            (sx * 0.64, 0.45, 0.94),
            rot=(-0.54, 0, sx * 0.14),
            mat=mat_carbon,
            parent=root,
        )
        create_box(
            f"Pillar_C_{'R' if sx > 0 else 'L'}",
            (0.08, 0.98, 0.07),
            (sx * 0.66, -1.16, 0.98),
            rot=(0.38, 0, -sx * 0.12),
            mat=mat_paint,
            parent=root,
        )

    # Front Carbon Splitter, Side Skirts & Rear Diffuser
    create_box("Aero_FrontSplitter", (1.96, 0.56, 0.055), (0, 2.02, 0.18), mat=mat_carbon, parent=root, bevel=0.015)
    for sx in (-1, 1):
        create_box(
            f"Aero_SideSkirt_{'R' if sx > 0 else 'L'}",
            (0.12, 2.35, 0.08),
            (sx * 0.98, -0.05, 0.18),
            mat=mat_carbon,
            parent=root,
        )
    create_box("Aero_RearDiffuser", (1.76, 0.34, 0.16), (0, -2.14, 0.24), mat=mat_carbon, parent=root, bevel=0.02)

    # Ducktail Rear Wing
    create_box(
        "Aero_RearWing",
        (1.86, 0.28, 0.07),
        (0, -2.06, 0.86),
        rot=(-0.22, 0, 0),
        mat=mat_paint,
        parent=root,
        bevel=0.02,
    )

    # 2. Glowing Lights (Headlight Blades + Projectors + Full-Width Tailbar)
    for sx in (-1, 1):
        create_box(
            f"Light_Headlamp_{'R' if sx > 0 else 'L'}",
            (0.42, 0.16, 0.07),
            (sx * 0.64, 2.16, 0.47),
            rot=(0.12, 0, -sx * 0.14),
            mat=mat_headlight,
            parent=root,
            bevel=0.015,
        )
    create_box("Light_Tailbar", (1.74, 0.08, 0.065), (0, -2.23, 0.71), mat=mat_taillight, parent=root, bevel=0.01)

    # 3. Transmissive Glass (Windshield, Side Windows, Rear Glass)
    create_box(
        "Glass_Windshield",
        (1.30, 0.94, 0.025),
        (0, 0.50, 0.93),
        rot=(-0.54, 0, 0),
        mat=mat_glass,
        parent=root,
    )
    create_box(
        "Glass_RearWindow",
        (1.26, 0.96, 0.025),
        (0, -1.16, 0.97),
        rot=(0.38, 0, 0),
        mat=mat_glass,
        parent=root,
    )
    for sx in (-1, 1):
        create_box(
            f"Glass_Side_{'R' if sx > 0 else 'L'}",
            (0.02, 1.32, 0.34),
            (sx * 0.68, -0.32, 0.95),
            rot=(0, sx * -0.22, 0),
            mat=mat_glass,
            parent=root,
        )

    # 4. Side Mirrors (Stalk + Aerodynamic Housing + Reflective Glass)
    for sx in (-1, 1):
        side = "R" if sx > 0 else "L"
        create_box(
            f"Mirror_Stalk_{side}",
            (0.14, 0.06, 0.04),
            (sx * 0.95, 0.66, 0.76),
            rot=(0, 0, sx * 0.25),
            mat=mat_carbon,
            parent=root,
        )
        create_box(
            f"Mirror_Housing_{side}",
            (0.20, 0.13, 0.10),
            (sx * 1.05, 0.64, 0.80),
            rot=(0, 0, sx * 0.08),
            mat=mat_paint,
            parent=root,
            bevel=0.02,
        )
        create_box(
            f"Mirror_Glass_{side}",
            (0.17, 0.015, 0.08),
            (sx * 1.05, 0.57, 0.80),
            mat=mat_mirror,
            parent=root,
        )

    # 5. Full Interior (Floor, Console, 2 Bucket Seats, Dashboard, Digital Cluster, Steering Wheel)
    interior = bpy.data.objects.new("Interior_Group", None)
    bpy.context.collection.objects.link(interior)
    interior.parent = root

    create_box("Interior_Floor", (1.42, 1.75, 0.05), (0, -0.25, 0.26), mat=mat_carbon, parent=interior)
    create_box("Interior_CenterConsole", (0.24, 1.48, 0.28), (0, -0.18, 0.42), mat=mat_carbon, parent=interior, bevel=0.02)
    create_cylinder("Interior_Shifter", 0.025, 0.14, 12, (0, 0.05, 0.60), rot=(0.2, 0, 0), mat=mat_rim, parent=interior)

    # Two Bucket Seats (Driver on Left X = -0.36, Passenger on Right X = +0.36)
    for sx in (-1, 1):
        tag = "Passenger" if sx > 0 else "Driver"
        seat_x = sx * 0.36
        create_box(f"Seat_{tag}_Cushion", (0.46, 0.50, 0.11), (seat_x, -0.34, 0.36), rot=(-0.08, 0, 0), mat=mat_leather, parent=interior, bevel=0.02)
        create_box(f"Seat_{tag}_Back", (0.44, 0.11, 0.62), (seat_x, -0.60, 0.66), rot=(-0.24, 0, 0), mat=mat_leather, parent=interior, bevel=0.02)
        create_box(f"Seat_{tag}_Headrest", (0.24, 0.09, 0.18), (seat_x, -0.69, 0.98), rot=(-0.15, 0, 0), mat=mat_leather, parent=interior, bevel=0.02)
        for bx in (-1, 1):
            create_box(
                f"Seat_{tag}_Bolster_{bx}",
                (0.07, 0.46, 0.16),
                (seat_x + bx * 0.21, -0.34, 0.43),
                mat=mat_paint,
                parent=interior,
                bevel=0.015,
            )

    # Sculpted Dashboard + Glowing Digital Instrument Cluster
    create_box("Interior_Dashboard", (1.42, 0.44, 0.24), (0, 0.56, 0.66), mat=mat_leather, parent=interior, bevel=0.03)
    create_box("Interior_DashHood", (0.42, 0.20, 0.12), (-0.36, 0.48, 0.80), mat=mat_carbon, parent=interior, bevel=0.02)
    create_box("Interior_DashDisplay", (0.34, 0.02, 0.11), (-0.36, 0.40, 0.77), rot=(0.22, 0, 0), mat=mat_dash_screen, parent=interior)
    create_box("Interior_CenterInfotainment", (0.24, 0.02, 0.14), (0, 0.36, 0.68), rot=(0.25, 0, 0), mat=mat_dash_screen, parent=interior)

    # Steering Column & 3-Spoke Steering Wheel (Driver at X = -0.36)
    steer_column_pivot = bpy.data.objects.new("SteeringWheel_Pivot", None)
    bpy.context.collection.objects.link(steer_column_pivot)
    steer_column_pivot.parent = interior
    steer_column_pivot.location = (-0.36, 0.24, 0.71)
    steer_column_pivot.rotation_euler = (math.radians(-68), 0, 0)

    create_cylinder("Steering_Column", 0.038, 0.26, 12, (0, 0, -0.14), mat=mat_carbon, parent=steer_column_pivot)
    # Wheel rim torus
    sw_mesh = bpy.data.meshes.new("SteeringWheel_Rim_Mesh")
    sw_obj = bpy.data.objects.new("SteeringWheel_Rim", sw_mesh)
    bpy.context.collection.objects.link(sw_obj)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.165,
        minor_radius=0.022,
        major_segments=28,
        minor_segments=10,
    )
    torus_tmp = bpy.context.active_object
    sw_obj.data = torus_tmp.data.copy()
    bpy.data.objects.remove(torus_tmp, do_unlink=True)
    sw_obj.data.materials.append(mat_leather)
    sw_obj.parent = steer_column_pivot
    create_cylinder("SteeringWheel_Hub", 0.048, 0.04, 14, (0, 0, 0), mat=mat_carbon, parent=steer_column_pivot)
    create_box("SteeringWheel_SpokeH", (0.30, 0.03, 0.018), (0, 0, 0), mat=mat_rim, parent=steer_column_pivot)
    create_box("SteeringWheel_SpokeV", (0.032, 0.15, 0.018), (0, -0.075, 0), mat=mat_rim, parent=steer_column_pivot)

    # 6. Four Wheels With Front Steering Pivots
    wheel_r = 0.34
    wheel_w = 0.27
    track_x = 0.89
    axle_f_y = 1.40
    axle_r_y = -1.40

    wheel_defs = [
        ("Wheel_FL", -track_x, axle_f_y, True, False),
        ("Wheel_FR", track_x, axle_f_y, True, True),
        ("Wheel_RL", -track_x, axle_r_y, False, False),
        ("Wheel_RR", track_x, axle_r_y, False, True),
    ]
    for wname, wx, wy, is_front, is_right in wheel_defs:
        steer_pivot = bpy.data.objects.new(wname + "_SteerPivot", None)
        bpy.context.collection.objects.link(steer_pivot)
        steer_pivot.parent = root
        steer_pivot.location = (wx, wy, wheel_r)
        if is_front:
            # Slight demo turn angle showing front wheels steer cleanly
            steer_pivot.rotation_euler = (0, 0, math.radians(-16))
        create_wheel(
            wname,
            steer_pivot,
            is_right,
            wheel_r,
            wheel_w,
            mat_tire,
            mat_rim,
            mat_cyan_glow,
            mat_cyan_glow,
        )

    return root


def count_total_triangles():
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            eval_obj = obj.evaluated_get(depsgraph)
            mesh = eval_obj.to_mesh()
            mesh.calc_loop_triangles()
            total += len(mesh.loop_triangles)
            eval_obj.to_mesh_clear()
    return total


def setup_studio_lighting_and_render():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES" if hasattr(bpy.types, "CYCLES") else "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720

    # Ground plane
    bpy.ops.mesh.primitive_plane_add(size=24, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.data.materials.append(make_material("StudioFloor", base_color=(0.03, 0.035, 0.05, 1.0), roughness=0.2))

    # Studio lights
    for name, loc, energy, color in [
        ("KeyLight", (4.5, 5.5, 5.0), 900, (0.9, 0.96, 1.0)),
        ("FillLight", (-5.0, -3.0, 4.0), 420, (0.2, 0.75, 1.0)),
        ("RimLight", (0.0, -6.5, 3.2), 650, (1.0, 0.35, 0.55)),
    ]:
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = 3.5
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector((0, 0, 0.6)) - lobj.location
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    # 4 Required Cameras: Front, Back, Side, Driver Seat
    views = {
        "front": (Vector((1.4, 5.2, 1.25)), Vector((0.0, 0.5, 0.55)), 38),
        "back": (Vector((-1.5, -5.3, 1.35)), Vector((0.0, -0.5, 0.58)), 38),
        "side": (Vector((5.6, 0.0, 1.15)), Vector((0.0, 0.0, 0.62)), 42),
        "driver_seat": (Vector((-0.36, -0.34, 0.92)), Vector((-0.36, 1.5, 0.72)), 26),
    }

    cam_data = bpy.data.cameras.new("RenderCam")
    cam_obj = bpy.data.objects.new("RenderCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    for vname, (pos, target, lens) in views.items():
        cam_obj.location = pos
        cam_data.lens = lens
        cam_obj.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(OUT_DIR, f"{vname}.png")
        bpy.ops.render.render(write_still=True)


def export_for_web():
    glb_path = os.path.join(OUT_DIR, "valkyrie_rs.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )
    print(f"Exported web GLB: {glb_path}")


if __name__ == "__main__":
    build_car()
    tris = count_total_triangles()
    print(f"TOTAL_TRIANGLES={tris}")
    export_for_web()
    setup_studio_lighting_and_render()
