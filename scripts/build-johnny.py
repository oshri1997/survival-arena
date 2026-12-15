"""Build Summit Rush's Johnny model. Run Blender in background with --python."""

import argparse
import math
import sys
from itertools import pairwise
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

TAU = math.tau


def rgb(hex_color):
    color = int(hex_color, 16)

    def linear(channel):
        value = channel / 255
        return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

    return tuple(linear((color >> shift) & 255) for shift in (16, 8, 0))


def blend(a, b, weight):
    return tuple(x + (y - x) * weight for x, y in zip(a, b))


def ease(lo, hi, value):
    t = min(1, max(0, (value - lo) / (hi - lo)))
    return t * t * (3 - 2 * t)


def xyz(point):
    x, y, z = point
    return (x, -z, y)


def material(name, color, roughness=0.65, metal=0, emission=0, vertex=False):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    if emission:
        shader.inputs["Emission Color"].default_value = (*color, 1)
        shader.inputs["Emission Strength"].default_value = emission
    if vertex:
        colors = mat.node_tree.nodes.new("ShaderNodeVertexColor")
        colors.layer_name = "Color"
        mat.node_tree.links.new(colors.outputs["Color"], shader.inputs["Base Color"])
    return mat


def joint(name, position=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = xyz(position)
    return obj


class Art:
    """One mesh per moving joint, with sculpted colors baked into its vertices."""

    def __init__(self, parent):
        self.parent = parent
        self.points, self.colors, self.faces, self.groups = [], [], [], []

    def surface(self, points, faces, color, finish=0):
        start = len(self.points)
        self.points.extend(xyz(p) for p in points)
        self.colors.extend(
            (*(color(*p) if callable(color) else color), 1) for p in points
        )
        self.faces.extend(tuple(start + i for i in face) for face in faces)
        self.groups.extend([finish] * len(faces))

    def loft(self, sections, color, sides=24, finish=0, contour=None, deform=None):
        # The rings run from the bottom to the top. Smaller ends give softly beveled caps.
        points = []
        for y, x, z, width, depth in sections:
            for index in range(sides):
                angle = TAU * index / sides
                u, v = math.cos(angle), math.sin(angle)
                if contour:
                    u, v = contour(u, v)
                point = (x + width * u, y, z + depth * v)
                points.append(deform(*point) if deform else point)
        faces = [tuple(range(sides))]
        for row in range(len(sections) - 1):
            for col in range(sides):
                index, next_col = row * sides + col, row * sides + (col + 1) % sides
                faces.append((index, index + sides, next_col + sides, next_col))
        faces.append(tuple(reversed(range(len(points) - sides, len(points)))))
        self.surface(points, faces, color, finish)

    def oval(self, center, radii, color, sides=20, rings=12, finish=0, lean=0):
        x, y, z = center
        rx, ry, rz = radii
        sections = []
        for row in range(rings + 1):
            theta = -math.pi / 2 + math.pi * row / rings
            u, v = math.cos(theta), math.sin(theta)
            sections.append(
                (y + ry * v, x + lean * v, z, rx * max(0.001, u), rz * max(0.001, u))
            )
        self.loft(sections, color, sides, finish)

    def tube(self, path, color, sides=8, finish=0):
        points, faces = [], []
        for i, (x, y, z, r) in enumerate(path):
            before = Vector(path[max(i - 1, 0)][:3])
            after = Vector(path[min(i + 1, len(path) - 1)][:3])
            axis = (after - before).normalized()
            reference = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
            u = axis.cross(reference).normalized()
            v = axis.cross(u)
            for k in range(sides):
                angle = TAU * k / sides
                points.append(
                    tuple(
                        Vector((x, y, z))
                        + r * (math.cos(angle) * u + math.sin(angle) * v)
                    )
                )
        for row in range(len(path) - 1):
            for col in range(sides):
                index = row * sides + col
                next_col = row * sides + (col + 1) % sides
                faces.append((index, next_col, next_col + sides, index + sides))
        faces.append(tuple(reversed(range(sides))))
        faces.append(tuple(range(len(points) - sides, len(points))))
        self.surface(points, faces, color, finish)

    def pad(self, center, dim, color, finish=0):
        # Superellipse rings round the corners of cases, buckles and shoulder pads.
        x, y, z = center
        w, h, d = (v / 2 for v in dim)
        profile = [
            (-1, 0.78),
            (-0.86, 0.99),
            (-0.67, 1),
            (0.67, 1),
            (0.86, 0.99),
            (1, 0.78),
        ]

        def rounded(a, b):
            return (math.copysign(abs(a) ** 0.62, a), math.copysign(abs(b) ** 0.62, b))

        self.loft(
            [(y + h * t, x, z, w * s, d * s) for t, s in profile],
            color,
            16,
            finish,
            rounded,
        )

    def mesh(self, materials):
        if not self.points:
            return
        mesh = bpy.data.meshes.new(self.parent.name + " surfaces")
        mesh.from_pydata(self.points, [], self.faces)
        used = sorted(set(self.groups))
        for index in used:
            mesh.materials.append(materials[index])
        paint = mesh.color_attributes.new(
            name="Color", type="BYTE_COLOR", domain="POINT"
        )
        mesh.color_attributes.active_color = paint
        mesh.color_attributes.render_color_index = 0
        paint.data.foreach_set("color", [ch for color in self.colors for ch in color])
        for poly, finish in zip(mesh.polygons, self.groups):
            poly.use_smooth = True
            poly.material_index = used.index(finish)
        mesh.update()
        obj = bpy.data.objects.new(self.parent.name + "_Art", mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = self.parent


ink = rgb("272228")
paper = rgb("FFF1DE")


def front_patch(art, point, color, rings, sides=36, finish=0, center=True):
    """Project nested contours onto the face or fabric surface with front-facing normals."""
    verts = [
        point(radius, math.cos(TAU * i / sides), math.sin(TAU * i / sides))
        for radius in rings
        for i in range(sides)
    ]
    faces = [tuple(reversed(range(sides)))] if center else []
    for row in range(len(rings) - 1):
        for i in range(sides):
            current = row * sides + i
            following = row * sides + (i + 1) % sides
            faces.append((current, following, following + sides, current + sides))
    art.surface(verts, faces, color, finish)


def rounded_path(path):
    """Resample the large shapes so the silhouette has no visible joins."""
    points = []
    for i in range(len(path) - 1):
        a, b, c, d = (
            path[max(0, i - 1)],
            path[i],
            path[i + 1],
            path[min(len(path) - 1, i + 2)],
        )
        for step in range(3):
            t = step / 3
            points.append(
                tuple(
                    (
                        2 * b1
                        + (c1 - a1) * t
                        + (2 * a1 - 5 * b1 + 4 * c1 - d1) * t * t
                        + (3 * b1 - a1 - 3 * c1 + d1) * t * t * t
                    )
                    / 2
                    for a1, b1, c1, d1 in zip(a, b, c, d)
                )
            )
    return [*points, path[-1]]


def bake_contact_shading():
    """Trace a cosine-weighted hemisphere per vertex, once at export."""
    bpy.context.view_layer.update()
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    points, faces = [], []
    for obj in meshes:
        offset = len(points)
        points.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        faces.extend(tuple(offset + i for i in f.vertices) for f in obj.data.polygons)
    tree = BVHTree.FromPolygons(points, faces)
    rays = []
    for index in range(32):
        radius = math.sqrt((index + 0.5) / 32)
        angle = index * 2.399963
        rays.append(
            Vector(
                (
                    radius * math.cos(angle),
                    radius * math.sin(angle),
                    math.sqrt(1 - radius * radius),
                )
            )
        )
    for obj in meshes:
        if obj.name.startswith("Eye"):
            continue
        colors = obj.data.color_attributes["Color"].data
        for vertex, paint in zip(obj.data.vertices, colors):
            normal = obj.matrix_world.to_3x3() @ vertex.normal
            if normal.length_squared < 0.5:
                continue
            start = obj.matrix_world @ vertex.co + normal * 0.004
            rotate = normal.to_track_quat("Z", "Y")
            occlusion = 0
            for ray in rays:
                distance = tree.ray_cast(start, rotate @ ray, 0.14)[3]
                if distance is not None:
                    occlusion += 1 - distance / 0.14
            shadow = min(0.58, occlusion / len(rays))
            red, green, blue, alpha = paint.color
            paint.color = (
                red * (1 - shadow),
                green * (1 - shadow),
                blue * (1 - shadow * 0.78),
                alpha,
            )


def character():
    sand = rgb("FFAA29")
    sand_fold = rgb("C65C17")
    fleece = rgb("FFCA44")
    river = rgb("156BB0")
    river_light = rgb("31C8EE")
    river_dark = rgb("193B65")
    navy = rgb("26384A")
    thread = rgb("CCDAE0")
    skin_light = rgb("FFC891")
    skin_mid = rgb("E9AA7D")
    skin_shadow = rgb("BD7659")
    blush = rgb("D77D62")
    hair_dark = rgb("302323")
    hair_mid = rgb("674032")
    hair_light = rgb("A27248")
    honey = rgb("A47541")
    rust = rgb("D51932")
    ember = rgb("FF5537")

    materials = [
        material("Painted sculpt and woven fabrics", (1, 1, 1), 0.82, vertex=True),
        material("Eye catchlights", (1, 1, 1), 0.36, vertex=True),
        material("Trail hardware", (1, 1, 1), 0.48, 0.42, vertex=True),
    ]

    root = joint("Johnny")
    body_joint = joint("Body", parent=root)
    head_joint = joint("Head", (0, 1.64, -0.055), body_joint)

    def cloth(x, y, z):
        fold = math.sin(27 * y + 9 * x + 3 * math.sin(4 * x))
        rib = math.cos(10 * x + 13 * z)
        shade = 0.38 + 0.24 * ease(0.64, 1.44, y) + 0.12 * fold * rib
        return blend(sand_fold, fleece, shade)

    def skin(x, y, z):
        flush = math.exp(-(((abs(x) - 0.24) / 0.155) ** 2) - ((y + 0.127) / 0.125) ** 2)
        warm = blend(skin_shadow, skin_light, 0.45 + ease(-0.34, 0.23, y) * 0.5)
        return blend(warm, blush, flush * (1 - ease(-0.18, 0.12, z)) * 0.36)

    def hair(x, y, z):
        sweep = (
            0.55
            + 0.25 * math.sin(11 * x + 8 * z + 3 * y)
            + 0.08 * math.sin(38 * x + 21 * z)
        )
        color = blend(hair_dark, hair_mid, ease(0.08, 0.48, y) * 0.85)
        return blend(color, hair_light, sweep * ease(0.22, 0.58, y) * 0.57)

    # Lower waist stays blue. The knit top drapes over the hips and shoulders.
    body = Art(body_joint)
    body.loft(
        [
            (0.555, 0, 0.014, 0.26, 0.19),
            (0.61, 0, 0.024, 0.326, 0.225),
            (0.705, 0, 0.025, 0.365, 0.251),
            (0.83, 0, 0.016, 0.358, 0.257),
            (0.90, 0, 0.01, 0.33, 0.232),
        ],
        lambda x, y, z: blend(navy, river_dark, ease(0.56, 0.88, y) * 0.65),
        28,
    )
    body.loft(
        [
            (0.728, 0, 0.014, 0.327, 0.251),
            (0.756, 0, 0.016, 0.352, 0.269),
            (0.783, 0, 0.013, 0.361, 0.27),
            (0.817, -0.005, 0.009, 0.364, 0.269),
            (0.856, -0.008, 0.007, 0.374, 0.266),
            (0.891, -0.008, 0.005, 0.365, 0.273),
            (0.938, 0, 0.005, 0.362, 0.264),
            (0.983, -0.01, 0.006, 0.363, 0.267),
            (1.034, 0.004, 0.01, 0.373, 0.275),
            (1.091, 0, 0.01, 0.388, 0.268),
            (1.14, 0, 0.011, 0.403, 0.252),
            (1.205, 0, 0.002, 0.403, 0.224),
            (1.275, 0, -0.015, 0.379, 0.203),
            (1.343, 0, -0.018, 0.30, 0.197),
            (1.401, 0, -0.028, 0.232, 0.178),
            (1.43, 0, -0.027, 0.181, 0.152),
        ],
        cloth,
        36,
        deform=lambda x, y, z: (
            x,
            y + 0.011 * math.sin(x * 23 + y * 8),
            z + 0.008 * math.cos(x * 24 + y * 21),
        ),
    )
    body.loft(
        [
            (1.386, 0, -0.018, 0.171, 0.162),
            (1.45, 0, -0.019, 0.170, 0.156),
            (1.59, 0, -0.038, 0.135, 0.136),
        ],
        lambda x, y, z: blend(skin_shadow, skin_mid, ease(1.38, 1.57, y)),
        24,
    )
    body.tube(
        rounded_path(
            [
                (-0.264, 0.807, -0.17, 0.009),
                (-0.16, 0.791, -0.238, 0.009),
                (0.028, 0.784, -0.265, 0.010),
                (0.19, 0.794, -0.226, 0.008),
                (0.287, 0.823, -0.143, 0.006),
            ]
        ),
        sand_fold,
        7,
    )
    # Low relief kangaroo pocket sewn into the front rather than attached plates.
    body.loft(
        [
            (0.857, 0, -0.228, 0.13, 0.031),
            (0.864, 0, -0.222, 0.192, 0.049),
            (0.914, 0, -0.232, 0.214, 0.059),
            (0.974, 0, -0.232, 0.191, 0.057),
            (1.018, 0, -0.234, 0.13, 0.043),
        ],
        lambda x, y, z: blend(sand_fold, sand, ease(0.84, 1.03, y) * 0.85),
        24,
    )
    for side in (-1, 1):
        body.tube(
            rounded_path(
                [
                    (side * 0.134, 1.009, -0.264, 0.007),
                    (side * 0.176, 0.976, -0.277, 0.009),
                    (side * 0.193, 0.937, -0.273, 0.010),
                    (side * 0.197, 0.904, -0.255, 0.005),
                ]
            ),
            sand_fold,
            7,
        )

        # Bag webbing curves over each shoulder and is stitched into the back.
        body.tube(
            rounded_path(
                [
                    (side * 0.273, 0.849, -0.167, 0.026),
                    (side * 0.287, 0.992, -0.212, 0.034),
                    (side * 0.278, 1.15, -0.197, 0.035),
                    (side * 0.23, 1.315, -0.128, 0.035),
                    (side * 0.209, 1.362, 0.031, 0.034),
                    (side * 0.242, 1.278, 0.157, 0.033),
                    (side * 0.255, 1.149, 0.256, 0.032),
                ]
            ),
            river_dark,
            10,
        )
        body.pad((side * 0.284, 1.012, -0.23), (0.078, 0.071, 0.036), navy, 2)
        body.pad((side * 0.284, 1.014, -0.251), (0.053, 0.021, 0.01), thread)

    # The scarf sits below the jawline and drapes diagonally over the chest.
    body.loft(
        [
            (1.345, 0, -0.006, 0.19, 0.181),
            (1.378, 0, -0.016, 0.224, 0.2),
            (1.421, 0, -0.019, 0.228, 0.204),
            (1.46, 0, -0.016, 0.217, 0.186),
        ],
        lambda x, y, z: blend(rust, ember, ease(1.34, 1.46, y)),
        28,
        deform=lambda x, y, z: (x, y + 0.018 * math.sin(6 * x + 2 * z), z),
    )
    body.loft(
        [
            (1.117, 0.119, -0.245, 0.009, 0.009),
            (1.185, 0.087, -0.23, 0.098, 0.025),
            (1.265, 0.041, -0.219, 0.164, 0.038),
            (1.34, -0.015, -0.193, 0.196, 0.04),
            (1.397, -0.026, -0.172, 0.168, 0.03),
        ],
        lambda x, y, z: blend(
            rust, ember, 0.22 + 0.68 * ease(1.11, 1.42, y) + 0.08 * math.sin(18 * x)
        ),
        24,
    )
    body.tube(
        rounded_path(
            [
                (-0.205, 1.368, -0.192, 0.006),
                (-0.11, 1.333, -0.225, 0.008),
                (0.009, 1.318, -0.239, 0.009),
                (0.143, 1.33, -0.220, 0.006),
            ]
        ),
        rgb("F8B666"),
        7,
    )

    # The compact pack has a curved profile, stitched sides and an original trail marker.
    body.loft(
        [
            (0.771, 0, 0.29, 0.19, 0.137),
            (0.798, 0, 0.322, 0.278, 0.17),
            (0.854, 0, 0.335, 0.315, 0.192),
            (0.929, 0, 0.339, 0.323, 0.2),
            (1.064, 0, 0.341, 0.314, 0.211),
            (1.181, 0, 0.334, 0.292, 0.189),
            (1.27, 0, 0.313, 0.232, 0.152),
            (1.321, 0, 0.292, 0.138, 0.119),
            (1.332, 0, 0.286, 0.032, 0.046),
        ],
        lambda x, y, z: blend(river_dark, river_light, ease(0.78, 1.295, y) * 0.82),
        32,
    )
    body.loft(
        [
            (0.843, 0, 0.505, 0.19, 0.035),
            (0.887, 0, 0.51, 0.257, 0.067),
            (0.958, 0, 0.505, 0.269, 0.074),
            (1.027, 0, 0.505, 0.233, 0.073),
            (1.057, 0, 0.509, 0.151, 0.052),
        ],
        lambda x, y, z: blend(river, river_light, ease(0.85, 1.06, y) * 0.58),
        28,
    )
    body.tube(
        rounded_path(
            [
                (-0.237, 0.965, 0.552, 0.008),
                (-0.142, 1.002, 0.579, 0.009),
                (0.019, 1.008, 0.581, 0.01),
                (0.174, 0.984, 0.569, 0.009),
                (0.237, 0.946, 0.549, 0.008),
            ]
        ),
        navy,
        8,
    )
    body.pad((0.163, 0.965, 0.579), (0.025, 0.059, 0.025), thread, 2)
    body.tube(
        rounded_path(
            [
                (-0.1, 1.278, 0.36, 0.023),
                (-0.082, 1.356, 0.356, 0.025),
                (0.018, 1.367, 0.355, 0.025),
                (0.099, 1.272, 0.34, 0.022),
            ]
        ),
        navy,
        9,
    )
    for side in (-1, 1):
        body.tube(
            rounded_path(
                [
                    (side * 0.192, 0.797, 0.454, 0.009),
                    (side * 0.262, 0.85, 0.495, 0.012),
                    (side * 0.296, 0.941, 0.49, 0.012),
                    (side * 0.285, 1.141, 0.452, 0.01),
                    (side * 0.237, 1.23, 0.427, 0.01),
                ]
            ),
            river_dark,
            8,
        )
    body.oval((-0.066, 1.15, 0.526), (0.087, 0.071, 0.023), river_dark, 18, 10)
    body.oval((-0.066, 1.151, 0.546), (0.078, 0.062, 0.011), sand, 18, 10)
    body.tube(
        [
            (-0.117, 1.133, 0.558, 0.009),
            (-0.083, 1.172, 0.56, 0.011),
            (-0.064, 1.15, 0.561, 0.009),
            (-0.047, 1.165, 0.56, 0.008),
            (-0.017, 1.133, 0.558, 0.007),
        ],
        navy,
        7,
    )
    for index in range(7):
        body.pad((-0.124 + 0.036 * index, 0.891, 0.573), (0.018, 0.014, 0.005), thread)
    # Rolled sleeping mat, two leather cinches and brass buckles.
    for side in [-1, 1]:
        body.oval((side * 0.29, 1.085, 0.375), (0.055, 0.119, 0.069), river, 16, 10)
        body.pad((side * 0.294, 1.127, 0.415), (0.061, 0.045, 0.026), thread)
    mat_color = rgb("F28735")
    leather = rgb("7D3628")
    body.tube(
        [
            (-0.31, 0.835, 0.531, 0.048),
            (-0.29, 0.835, 0.531, 0.073),
            (0.29, 0.835, 0.531, 0.073),
            (0.31, 0.835, 0.531, 0.048),
        ],
        mat_color,
        18,
    )
    for side in [-1, 1]:
        body.tube(
            [(side * 0.151, 0.835, 0.531, 0.077), (side * 0.195, 0.835, 0.531, 0.077)],
            leather,
            16,
        )
        body.pad((side * 0.174, 0.838, 0.608), (0.052, 0.042, 0.012), sand, 2)
    body.mesh(materials)

    # Face shape. Nose, cheeks and eye sockets are sculpted into one surface.
    skull = [
        (-0.361, 0, -0.053, 0.021, 0.034),
        (-0.350, 0, -0.053, 0.106, 0.132),
        (-0.332, 0, -0.052, 0.173, 0.193),
        (-0.307, 0, -0.044, 0.227, 0.232),
        (-0.271, 0, -0.031, 0.286, 0.265),
        (-0.236, 0, -0.014, 0.332, 0.294),
        (-0.19, 0, -0.001, 0.374, 0.318),
        (-0.139, 0, 0.007, 0.402, 0.332),
        (-0.075, 0, 0.013, 0.416, 0.342),
        (-0.018, 0, 0.018, 0.417, 0.345),
        (0.042, 0, 0.021, 0.415, 0.344),
        (0.102, 0, 0.024, 0.406, 0.338),
        (0.157, 0, 0.030, 0.388, 0.331),
        (0.214, 0, 0.038, 0.364, 0.306),
        (0.271, 0, 0.048, 0.337, 0.282),
        (0.324, 0, 0.058, 0.293, 0.239),
        (0.37, 0, 0.062, 0.235, 0.195),
        (0.405, 0, 0.065, 0.173, 0.147),
        (0.432, 0, 0.067, 0.088, 0.092),
        (0.442, 0, 0.067, 0.018, 0.026),
    ]

    # Give the muzzle and lower eyelids their own surface resolution.
    profile = []
    for lower, upper in pairwise(skull):
        detail = 3 if -0.335 <= lower[0] <= 0.16 else 1
        profile.extend(
            tuple(a + (b - a) * step / detail for a, b in zip(lower, upper))
            for step in range(detail)
        )
    skull = [*profile, skull[-1]]

    def cheeks(x, y):
        nose_bridge = 0.049 * math.exp(-((x / 0.067) ** 2) - ((y + 0.018) / 0.121) ** 2)
        nose = 0.077 * math.exp(-((x / 0.083) ** 2) - ((y + 0.096) / 0.069) ** 2)
        nose_wing = 0.031 * math.exp(
            -(((abs(x) - 0.048) / 0.048) ** 2) - ((y + 0.133) / 0.041) ** 2
        )
        cheek = 0.022 * math.exp(
            -(((abs(x) - 0.238) / 0.112) ** 2) - ((y + 0.145) / 0.09) ** 2
        )
        socket = 0.019 * math.exp(
            -(((abs(x) - 0.153) / 0.098) ** 2) - ((y - 0.021) / 0.062) ** 2
        )
        return nose_bridge + nose + nose_wing + cheek - socket

    def deform_head(x, y, z):
        return x, y, z - cheeks(x, y) * (1 - ease(-0.193, 0.03, z))

    def face(x, y):
        for a, b in pairwise(skull):
            if a[0] <= y <= b[0]:
                t = (y - a[0]) / (b[0] - a[0])
                width = a[3] + (b[3] - a[3]) * t
                depth = a[4] + (b[4] - a[4]) * t
                center = a[2] + (b[2] - a[2]) * t
                front = center - depth * math.sqrt(max(0, 1 - (x / width) ** 2))
                return deform_head(x, y, front)[2]
        return -0.15

    def face_paint(x, y, z):
        base = skin(x, y, z)
        nose_tip = math.exp(-((x / 0.078) ** 2) - ((y + 0.104) / 0.065) ** 2) * (
            1 - ease(-0.225, 0.03, z)
        )
        crease = math.exp(
            -(((abs(x) - 0.044) / 0.024) ** 2) - ((y + 0.145) / 0.012) ** 2
        )
        underside = math.exp(-((x / 0.080) ** 2) - ((y + 0.158) / 0.021) ** 2)
        warm = blend(base, blush, nose_tip * 0.29)
        return blend(
            warm,
            skin_shadow,
            (crease * 0.23 + underside * 0.11) * (1 - ease(-0.28, -0.08, z)),
        )

    head = Art(head_joint)
    head.loft(skull, face_paint, 76, deform=deform_head)
    for side in (-1, 1):
        head.oval(
            (side * 0.395, -0.096, 0.023),
            (0.076, 0.108, 0.068),
            skin,
            20,
            11,
            lean=side * 0.013,
        )
        head.oval(
            (side * 0.414, -0.097, -0.034),
            (0.039, 0.064, 0.012),
            blush,
            18,
            10,
            lean=side * 0.014,
        )
        for x, y, size in [
            (side * 0.217, -0.132, 0.0064),
            (side * 0.249, -0.118, 0.0057),
            (side * 0.265, -0.139, 0.0048),
            (side * 0.201, -0.151, 0.0045),
        ]:
            head.oval(
                (x, y, face(x, y) - 0.0008),
                (size, size * 0.72, 0.0014),
                rgb("AD674F"),
                9,
                5,
            )

    # Model the lips, opening, and visible tooth line on one continuous surface.
    # Separate decals on a curved face can intersect as the head turns.
    smile_rows = (
        -0.28,
        -0.12,
        -0.035,
        0.025,
        0.22,
        0.43,
        0.49,
        0.68,
        0.89,
        0.975,
        1.035,
        1.12,
        1.26,
    )
    smile_points, smile_faces = [], []

    def smile_shape(u):
        center = -0.236 + 0.013 * u + 0.028 * u * u
        taper = max(0.014, 1 - u * u) ** 0.71
        return center - 0.021 * taper, 0.038 * taper

    for row in smile_rows:
        for i in range(49):
            u = (i - 24) / 24
            x = 0.008 + u * 0.108
            bottom, height = smile_shape(u)
            y = bottom + row * height
            # The raised lip follows the opening. Its boundary fades onto the cheek.
            lip = (
                math.exp(-(((row + 0.086) / 0.13) ** 2)) * 0.009
                + math.exp(-(((row - 1.08) / 0.11) ** 2)) * 0.006
            )
            depth = 0.0075 + lip * max(0, 1 - u * u)
            smile_points.append((x, y, face(x, y) - depth))
    for row in range(len(smile_rows) - 1):
        for i in range(48):
            at = row * 49 + i
            smile_faces.append((at, at + 49, at + 50, at + 1))

    def smile_color(x, y, z):
        u = (x - 0.008) / 0.108
        bottom, height = smile_shape(u)
        v = (y - bottom) / height
        inner = (
            ease(-0.018, 0.043, v)
            * (1 - ease(0.925, 1.018, v))
            * (1 - ease(0.89, 1, abs(u)))
        )
        lower_lip = math.exp(-(((v + 0.09) / 0.14) ** 2)) * 0.37
        upper_lip = math.exp(-(((v - 1.07) / 0.12) ** 2)) * 0.27
        lip_color = blend(
            skin(x, y, z),
            rgb("BA6F60"),
            (lower_lip + upper_lip) * (1 - ease(0.6, 0.99, abs(u))),
        )
        throat = blend(rgb("713E37"), rgb("422727"), ease(0.23, 0.93, v))
        teeth = (
            ease(0.45, 0.53, v)
            * (1 - ease(0.90, 0.974, v))
            * (1 - ease(0.67, 0.88, abs(u)))
        )
        inside = blend(throat, rgb("F8DEC2"), teeth)
        return blend(lip_color, inside, inner)

    head.surface(smile_points, smile_faces, smile_color)

    # Tousled curls grow out of a single swept hairline. Highlights are vertex painted.
    scalp, faces = [], []
    sides, rows = 56, 15
    for row in range(rows + 1):
        for index in range(sides):
            angle = TAU * index / sides
            back = math.sin(angle)
            low = -0.20 + 0.59 * max(0, -back) - 0.48 * max(0, back)
            elevation = low + (math.pi / 2 - low) * row / rows
            ring = math.cos(elevation) + 0.001
            waves = (
                1
                + 0.028 * math.sin(angle * 9 + 2 * elevation)
                + 0.019 * math.sin(angle * 13 - elevation * 3)
            )
            scalp.append(
                (
                    0.437 * ring * math.cos(angle) * waves - 0.029 * row / rows,
                    0.109 + 0.374 * math.sin(elevation) * waves,
                    0.042 + 0.383 * ring * back * waves,
                )
            )
    faces.append(tuple(range(sides)))
    for row in range(rows):
        for i in range(sides):
            first = row * sides
            next_i = (i + 1) % sides
            faces.append(
                (first + i, first + sides + i, first + sides + next_i, first + next_i)
            )
    faces.append(tuple(reversed(range(len(scalp) - sides, len(scalp)))))
    head.surface(scalp, faces, hair)

    curls = [
        [
            (0.30, 0.292, -0.07, 0.105),
            (0.23, 0.389, -0.14, 0.126),
            (0.06, 0.476, -0.185, 0.11),
            (-0.11, 0.488, -0.239, 0.082),
            (-0.247, 0.423, -0.284, 0.06),
            (-0.285, 0.34, -0.327, 0.029),
            (-0.225, 0.294, -0.338, 0.003),
        ],
        [
            (0.18, 0.391, 0.075, 0.106),
            (0.092, 0.47, 0.020, 0.132),
            (-0.081, 0.511, -0.063, 0.112),
            (-0.239, 0.466, -0.143, 0.082),
            (-0.31, 0.398, -0.214, 0.042),
            (-0.297, 0.327, -0.299, 0.005),
        ],
        [
            (0.307, 0.238, -0.12, 0.085),
            (0.263, 0.322, -0.23, 0.103),
            (0.165, 0.362, -0.301, 0.083),
            (0.058, 0.337, -0.338, 0.063),
            (-0.001, 0.286, -0.348, 0.037),
            (0.041, 0.24, -0.344, 0.003),
        ],
        [
            (-0.235, 0.359, 0.105, 0.099),
            (-0.287, 0.393, -0.018, 0.103),
            (-0.368, 0.322, -0.094, 0.07),
            (-0.405, 0.23, -0.149, 0.036),
            (-0.384, 0.156, -0.195, 0.004),
        ],
        [
            (0.209, 0.359, 0.195, 0.102),
            (0.131, 0.459, 0.14, 0.095),
            (0.042, 0.519, 0.077, 0.078),
            (-0.072, 0.556, 0.034, 0.047),
            (-0.116, 0.563, -0.031, 0.008),
        ],
    ]
    for path in curls:
        head.tube(rounded_path(path), hair, 14)
    # Swept locks break up the silhouette seen from the chase camera.
    for i in range(9):
        angle = (i - 4) * 0.326
        path = []
        for t, radius in [
            (0, 0.052),
            (0.28, 0.094),
            (0.58, 0.087),
            (0.86, 0.048),
            (1, 0.004),
        ]:
            theta = (
                angle + 0.51 * (1 - t) ** 2 - 0.18 * t + 0.075 * math.sin(i * 2 + t * 4)
            )
            y = 0.399 - (0.51 + 0.057 * math.cos(4 * i) - 0.11 * abs(angle)) * t
            ring = math.sqrt(max(0, 1 - ((y - 0.109) / 0.374) ** 2))
            path.append(
                (
                    0.376 * ring * math.sin(theta),
                    y,
                    0.045 + 0.322 * ring * math.cos(theta),
                    radius,
                )
            )
        head.tube(rounded_path(path), hair, 12)

    # Copper flight goggles rest above the brows, with a woven strap around the hair.
    def strap_shape(x, y, z):
        return x, y - 0.25 * z, z

    head.loft(
        [
            (0.126, 0, 0.018, 0.436, 0.443),
            (0.135, 0, 0.018, 0.457, 0.455),
            (0.149, 0, 0.018, 0.461, 0.459),
            (0.20, 0, 0.018, 0.463, 0.459),
            (0.214, 0, 0.018, 0.457, 0.453),
            (0.219, 0, 0.018, 0.439, 0.443),
        ],
        lambda x, y, z: river_dark if 0.144 < y + 0.25 * z < 0.210 else navy,
        56,
        deform=strap_shape,
    )
    head.pad((0, 0.07, 0.48), (0.16, 0.105, 0.029), sand, 2)
    head.pad((0, 0.07, 0.501), (0.124, 0.064, 0.016), navy)
    head.pad((0, 0.07, 0.512), (0.022, 0.072, 0.013), mat_color, 2)
    head.pad((0, 0.336, -0.401), (0.161, 0.054, 0.055), leather)

    def lens(x, y, z):
        sky = blend(rgb("13345A"), rgb("40DEF6"), ease(0.321, 0.463, y))
        return blend(sky, rgb("0DAAC3"), 1 - ease(0.192, 0.32, y))

    for side in (-1, 1):
        cx = side * 0.184
        head.oval((cx, 0.35, -0.355), (0.159, 0.143, 0.098), navy, 32, 16)
        head.oval((cx, 0.35, -0.397), (0.15, 0.134, 0.081), mat_color, 32, 16, 2)
        head.oval((cx, 0.35, -0.427), (0.132, 0.116, 0.068), navy, 32, 16)
        head.oval((cx, 0.35, -0.446), (0.119, 0.104, 0.065), lens, 32, 16, 1)
        head.oval(
            (cx - 0.044, 0.392, -0.501),
            (0.012, 0.032, 0.005),
            paper,
            12,
            8,
            1,
            lean=0.015,
        )
        head.oval((cx - 0.01, 0.421, -0.495), (0.009, 0.010, 0.005), paper, 12, 8, 1)
        head.pad((side * 0.361, 0.297, -0.302), (0.093, 0.087, 0.058), leather)
        head.oval((side * 0.368, 0.297, -0.332), (0.021, 0.022, 0.012), sand, 12, 7, 2)
    head.mesh(materials)

    def sculpt_eye(suffix, side):
        cx, cy = side * 0.155, 0.026
        eye_width = 0.099
        iris_x, iris_y = 0.050, 0.043
        gaze_x, gaze_y = 0.003, 0.003

        def eye_edge(u, v):
            # A rounded outer corner and a lower tear duct keep the expression soft.
            x = u * eye_width
            tilt = u * side * 0.011
            y = tilt + v * (0.066 if v > 0 else 0.044) * (0.82 + 0.18 * abs(v))
            return x, y

        def eye_depth(x, y):
            bx, by = x / eye_width, y / 0.072
            bulge = 0.024 * max(0, 1 - bx * bx - by * by)
            return face(cx + x, cy + y) - 0.011 - bulge

        eyelid = Art(head_joint)

        def lid_point(r, u, v):
            x, y = eye_edge(u, v)
            x, y = x * r, y * r
            ridge = math.exp(-(((r - 1.02) / 0.12) ** 2)) * (0.009 if v > 0 else 0.005)
            inner = eye_depth(x, y) - ridge
            outer = face(cx + x, cy + y) + 0.005
            blend_to_cheek = ease(1.02, 1.36, r)
            z = inner + (outer - inner) * blend_to_cheek
            return cx + x, cy + y, z

        def lid_color(x, y, z):
            warm = ease(0.02, 0.085, y) * (0.64 + 0.26 * math.cos((x - cx) * 11))
            raised = face(x, y) - z
            return blend(
                face_paint(x, y, z), rgb("B47965"), warm * ease(0, 0.04, raised) * 0.44
            )

        front_patch(
            eyelid,
            lid_point,
            lid_color,
            (0.946, 1.002, 1.105, 1.225, 1.38),
            48,
            center=False,
        )
        shadow = []
        for i in range(17):
            angle = 0.07 + (math.pi - 0.14) * i / 16
            x, y, z = lid_point(0.981, math.cos(angle), math.sin(angle))
            shadow.append((x, y, z - 0.0009, 0.0014 + 0.0021 * math.sin(angle)))
        eyelid.tube(shadow, rgb("805344"), 7)
        eyelid.mesh(materials)

        eye = Art(joint("Eye" + suffix, (cx, cy, 0), head_joint))

        def eye_point(r, u, v):
            iris_boundary = 0.56
            if r <= iris_boundary:
                t = r / iris_boundary
                x, y = gaze_x + u * iris_x * t, gaze_y + v * iris_y * t
            else:
                tx, ty = eye_edge(u, v)
                t = (r - iris_boundary) / (1 - iris_boundary)
                x = (1 - t) * (gaze_x + u * iris_x) + t * tx
                y = (1 - t) * (gaze_y + v * iris_y) + t * ty
            return x, y, eye_depth(x, y)

        def eye_color(x, y, z):
            qx, qy = (x - gaze_x) / iris_x, (y - gaze_y) / iris_y
            iris = math.hypot(qx, qy)
            pupil = 1 - ease(0.55, 0.66, iris)
            fibers = 0.5 + 0.5 * math.sin(math.atan2(qy, qx) * 27 + 0.5 * iris)
            pigment = blend(honey, rgb("916B3C"), fibers * 0.35)
            pigment = blend(pigment, rgb("483D31"), ease(0.73, 0.99, iris) * 0.86)
            tint = blend(pigment, ink, pupil)
            white = blend(paper, rgb("CFAD9F"), ease(0.015, 0.072, y) * 0.43)
            return blend(tint, white, ease(0.972, 1.055, iris))

        # The iris is painted into the same curved surface as the white of the eye.
        front_patch(
            eye,
            eye_point,
            eye_color,
            (
                0.002,
                0.13,
                0.24,
                0.28,
                0.37,
                0.46,
                0.52,
                0.552,
                0.56,
                0.582,
                0.66,
                0.77,
                0.88,
                1,
            ),
            48,
            1,
        )
        for u, v, r in [(-0.39, 0.44, 0.010), (0.33, -0.31, 0.0042)]:
            x, y = gaze_x + u * iris_x, gaze_y + v * iris_y
            eye.oval(
                (x, y, eye_depth(x, y) - 0.0028), (r, r * 0.92, 0.002), paper, 14, 7, 1
            )
        eye.mesh(materials)

    for suffix, side in [("L", -1), ("R", 1)]:
        sculpt_eye(suffix, side)
        brow = Art(joint("Brow" + suffix, (side * 0.156, 0, 0), head_joint))
        points = []
        for dx, y, r in [
            (-0.071, 0.135, 0.007),
            (-0.038, 0.156, 0.015),
            (0.012, 0.17, 0.017),
            (0.055, 0.158, 0.012),
            (0.086, 0.136, 0.003),
        ]:
            x = side * (0.156 + dx)
            points.append((side * dx, y, face(x, y) - 0.01, r))
        brow.tube(rounded_path(points), hair_mid, 9)
        brow.mesh(materials)

        sideburn = Art(joint("Hair" + suffix, (side * 0.374, 0.083, 0.025), head_joint))
        sideburn.tube(
            rounded_path(
                [
                    (0, 0.069, 0.018, 0.073),
                    (side * 0.029, 0.014, -0.027, 0.059),
                    (side * 0.037, -0.044, -0.049, 0.039),
                    (side * 0.025, -0.089, -0.041, 0.004),
                ]
            ),
            hair_dark,
            12,
        )
        sideburn.mesh(materials)

        arm_joint = joint("Arm" + suffix, (side * 0.372, 1.218, -0.018), body_joint)
        arm = Art(arm_joint)
        arm.loft(
            [
                (-0.259, side * 0.062, 0, 0.080, 0.087),
                (-0.216, side * 0.059, 0, 0.096, 0.096),
                (-0.174, side * 0.056, 0.002, 0.102, 0.104),
                (-0.122, side * 0.052, 0.004, 0.108, 0.115),
                (-0.063, side * 0.036, 0.009, 0.118, 0.12),
                (-0.01, side * 0.015, 0.012, 0.114, 0.112),
                (0.038, -side * 0.003, 0.01, 0.087, 0.092),
                (0.064, -side * 0.016, 0.01, 0.037, 0.046),
            ],
            lambda x, y, z, side=side: cloth(x + side * 0.32, y + 1.22, z),
            24,
            deform=lambda x, y, z: (
                x + 0.006 * math.sin(y * 61),
                y,
                z + 0.008 * math.sin(y * 44 + 23 * x),
            ),
        )
        arm.loft(
            [
                (-0.176, side * 0.056, 0.002, 0.108, 0.111),
                (-0.146, side * 0.054, 0.003, 0.111, 0.115),
            ],
            paper,
            24,
        )
        arm.mesh(materials)

        elbow_joint = joint("Elbow" + suffix, (side * 0.062, -0.214, 0), arm_joint)
        forearm = Art(elbow_joint)
        forearm.loft(
            [
                (-0.156, 0, -0.012, 0.068, 0.075),
                (-0.135, 0, -0.008, 0.074, 0.081),
                (-0.109, 0, -0.003, 0.082, 0.09),
                (-0.088, 0, 0.004, 0.091, 0.095),
                (-0.057, 0, 0.007, 0.085, 0.088),
                (-0.019, 0, 0.008, 0.091, 0.093),
                (0.024, 0, 0.003, 0.089, 0.091),
                (0.056, 0, 0, 0.061, 0.059),
            ],
            lambda x, y, z: blend(
                sand_fold, sand, 0.58 + 0.14 * math.cos(y * 65 + 14 * x)
            ),
            22,
        )
        forearm.loft(
            [
                (-0.191, 0, -0.016, 0.064, 0.073),
                (-0.179, 0, -0.013, 0.074, 0.08),
                (-0.147, 0, -0.008, 0.078, 0.084),
                (-0.135, 0, -0.008, 0.078, 0.08),
            ],
            lambda x, y, z: blend(sand_fold, sand, 0.52 + 0.12 * math.sin(x * 95)),
            22,
        )
        forearm.loft(
            [
                (-0.281, side * 0.008, -0.024, 0.018, 0.035),
                (-0.271, side * 0.009, -0.026, 0.053, 0.057),
                (-0.248, side * 0.009, -0.028, 0.076, 0.061),
                (-0.214, side * 0.005, -0.022, 0.077, 0.061),
                (-0.187, 0, -0.006, 0.061, 0.051),
                (-0.17, 0, 0, 0.054, 0.043),
            ],
            lambda x, y, z: blend(
                skin_shadow, skin_light, ease(-0.287, -0.163, y) * 0.82
            ),
            22,
        )
        forearm.oval(
            (-side * 0.045, -0.221, -0.057), (0.035, 0.043, 0.037), skin_mid, 16, 9
        )
        for finger in range(3):
            x = side * (-0.022 + 0.025 * finger)
            forearm.oval((x, -0.267, -0.049), (0.012, 0.016, 0.021), skin_mid, 12, 7)
        forearm.mesh(materials)

        hip = joint("Leg" + suffix, (side * 0.208, 0.65, 0.019), root)
        thigh = Art(hip)
        thigh.loft(
            [
                (-0.335, 0, 0, 0.086, 0.091),
                (-0.282, 0, -0.002, 0.109, 0.113),
                (-0.221, 0, -0.005, 0.112, 0.116),
                (-0.149, 0, -0.004, 0.128, 0.133),
                (-0.070, -side * 0.01, 0, 0.138, 0.142),
                (0, -side * 0.015, 0.003, 0.132, 0.146),
                (0.061, -side * 0.021, 0.005, 0.101, 0.108),
            ],
            lambda x, y, z: blend(
                navy, river_dark, 0.65 + 0.07 * math.sin(y * 30 + 19 * z)
            ),
            24,
        )
        thigh.mesh(materials)

        knee = joint("Knee" + suffix, (0, -0.31, 0), hip)
        shin = Art(knee)
        shin.loft(
            [
                (-0.295, 0, 0.003, 0.071, 0.081),
                (-0.253, 0, 0.009, 0.086, 0.087),
                (-0.205, 0, 0.016, 0.079, 0.087),
                (-0.148, 0, 0.012, 0.091, 0.093),
                (-0.084, 0, 0.003, 0.098, 0.109),
                (-0.044, 0, -0.002, 0.106, 0.103),
                (0.007, 0, -0.003, 0.104, 0.106),
                (0.051, 0, 0, 0.081, 0.085),
            ],
            lambda x, y, z: blend(navy, river, 0.24 + 0.12 * math.cos(y * 48 + 13 * x)),
            24,
        )
        shin.tube(
            rounded_path(
                [
                    (side * 0.085, -0.258, 0.018, 0.004),
                    (side * 0.08, -0.191, 0.016, 0.005),
                    (side * 0.097, -0.088, 0.028, 0.004),
                    (side * 0.103, -0.022, 0.027, 0.003),
                ]
            ),
            river_dark,
            7,
        )
        shin.mesh(materials)

        shoe = Art(joint("Boot" + suffix, (0, -0.31, 0), knee))
        profile = [
            (-0.041, 0, -0.066, 0.101, 0.144),
            (-0.031, 0, -0.073, 0.129, 0.165),
            (-0.006, 0, -0.073, 0.138, 0.174),
            (0.014, 0, -0.071, 0.137, 0.171),
            (0.034, 0, -0.065, 0.131, 0.167),
            (0.075, 0, -0.06, 0.120, 0.155),
            (0.115, 0, -0.022, 0.101, 0.126),
            (0.151, 0, 0.016, 0.086, 0.105),
            (0.169, 0, 0.019, 0.083, 0.092),
        ]

        def shoe_color(x, y, z):
            if y < 0:
                return navy
            if y < 0.034:
                return paper
            return blend(rust, ember, ease(-0.18, 0.036, z) * 0.8)

        shoe.loft(profile, shoe_color, 28)
        shoe.oval((0, 0.061, -0.202), (0.094, 0.045, 0.052), navy, 20, 9)
        shoe.loft(
            [(0.141, 0, 0.014, 0.096, 0.113), (0.169, 0, 0.014, 0.092, 0.107)], navy, 24
        )
        for z, y in [(-0.129, 0.081), (-0.083, 0.112), (-0.034, 0.137)]:
            shoe.tube(
                [
                    (-0.063, y - 0.008, z, 0.007),
                    (0, y, z - 0.01, 0.009),
                    (0.063, y - 0.008, z, 0.007),
                ],
                thread,
                7,
            )
        shoe.pad((0, 0.093, 0.113), (0.073, 0.080, 0.021), paper)
        shoe.mesh(materials)

    scarf = Art(joint("Scarf", (0.149, 1.414, 0.203), body_joint))
    scarf.oval((0.014, 0.004, 0.033), (0.074, 0.056, 0.062), ember, 16, 9)
    ribbon = [
        (0.024, 0.002, 0.058, 0.049),
        (0.072, 0.016, 0.118, 0.057),
        (0.129, 0.031, 0.198, 0.061),
        (0.191, 0.033, 0.282, 0.061),
        (0.259, 0.008, 0.36, 0.079),
        (0.373, -0.086, 0.463, 0.070),
        (0.447, -0.049, 0.551, 0.039),
    ]
    # A thin folded ribbon with alternating highlights instead of a round tail shape.
    points = []
    path = rounded_path(ribbon)
    for x, y, z, w in path:
        curl = math.sin(12 * z) * w * 0.55
        points.extend(
            [
                (x - w * 0.64, y + curl, z + w * 0.44),
                (x, y + 0.014, z),
                (x + w * 0.64, y - curl, z - w * 0.44),
                (x, y - 0.009, z),
            ]
        )
    faces = []
    for i in range(len(path) - 1):
        for j in range(4):
            next_j = (j + 1) % 4
            faces.append(
                (i * 4 + j, i * 4 + next_j, (i + 1) * 4 + next_j, (i + 1) * 4 + j)
            )
    faces.extend([(3, 2, 1, 0), tuple(range(len(points) - 4, len(points)))])
    scarf.surface(
        points,
        faces,
        lambda x, y, z: blend(rust, ember, 0.48 + math.sin(z * 14) * 0.31),
    )
    scarf.mesh(materials)
    return root


def portrait_scene(view):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.adaptive_threshold = 0.085
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 864
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Portrait environment")
    scene.world.color = (0.22, 0.22, 0.22)
    scene.view_settings.view_transform = "AgX"
    ground = material("Studio backdrop", rgb("23383D"), 0.88)
    bpy.ops.mesh.primitive_plane_add(size=200)
    bpy.context.object.data.materials.append(ground)

    bpy.data.objects["Body"].rotation_euler.y = 0.044
    bpy.data.objects["Head"].rotation_euler.y = -0.072
    bpy.data.objects["Head"].rotation_euler.z = 0.10
    bpy.data.objects["ArmL"].rotation_euler.y = -0.18
    bpy.data.objects["ElbowL"].rotation_euler.x = -0.49
    bpy.data.objects["ArmR"].rotation_euler.x = -0.13
    bpy.data.objects["ElbowR"].rotation_euler.x = -0.31

    def aim(obj, target):
        obj.rotation_euler = (
            (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
        )

    for name, location, power, color, size in [
        ("Warm key", (-3.8, 4.1, 5), 610, (1, 0.72, 0.50), 4),
        ("Sky fill", (4, 2.0, 3.5), 365, (0.48, 0.77, 1), 4.5),
        ("Copper rim", (2.75, -3.7, 4.6), 780, (1, 0.53, 0.24), 3),
        ("Overhead", (-1, -0.8, 6), 250, (0.82, 1, 1), 3),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.name = name
        light.data.energy = power
        light.data.color = color
        light.data.size = size
        aim(light, (0, 0, 1.15))
    camera_positions = {
        "full": (2.7, 7, 2.81),
        "back": (2.7, -5.5, 2.81),
        "front": (0, 7, 2.2),
        "detail": (2.65, 7, 2.78),
    }
    bpy.ops.object.camera_add(location=camera_positions[view])
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    tight = view in ("front", "detail")
    scene.camera.data.ortho_scale = 1.47 if tight else 2.92
    aim(scene.camera, (0, 0, 1.67 if tight else 1.23))
    return scene


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb", type=Path, required=True)
    parser.add_argument("--blend", type=Path)
    parser.add_argument("--render", type=Path)
    views = parser.add_mutually_exclusive_group()
    views.add_argument(
        "--view", choices=("full", "back", "front", "detail"), default="full"
    )
    views.add_argument("--back", dest="view", action="store_const", const="back")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    character()
    bake_contact_shading()
    bpy.ops.export_scene.gltf(filepath=str(args.glb.resolve()), export_format="GLB")
    if args.blend or args.render:
        scene = portrait_scene(args.view)
        if args.blend:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()))
        if args.render:
            scene.render.filepath = str(args.render.resolve())
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
