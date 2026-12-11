"""Build Summit Rush's Johnny model. Run Blender in background with --python."""

import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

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

    def loft(self, sections, color, sides=24, finish=0, contour=None):
        # The rings run from the bottom to the top. Smaller ends give softly beveled caps.
        points = []
        for y, x, z, width, depth in sections:
            for index in range(sides):
                angle = TAU * index / sides
                u, v = math.cos(angle), math.sin(angle)
                if contour:
                    u, v = contour(u, v)
                points.append((x + width * u, y, z + depth * v))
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


cream = rgb("FFE5BD")
gold = rgb("EDB062")
saffron = rgb("FF9850")
orange = rgb("E9632B")
burnt = rgb("9E351D")
ink = rgb("21363D")
leather = rgb("544137")
slate = rgb("3A5B6C")
teal = rgb("388B88")
deep_teal = rgb("245256")
mint = rgb("AAF4D4")
paper = rgb("FFF3DF")
berry = rgb("63332C")
brass = rgb("CCA46B")


def character():
    materials = [
        material(
            "Painted skin, hair and expedition gear", (1, 1, 1), 0.76, vertex=True
        ),
        material("Polished lenses and nose", (1, 1, 1), 0.27, vertex=True),
        material("Brushed expedition metal", (1, 1, 1), 0.49, 0.42, vertex=True),
        material("Pack indicator", mint, 0.38, emission=0.8),
    ]
    root = joint("Johnny")
    body_joint = joint("Body", parent=root)
    head_joint = joint("Head", (0, 1.61, -0.05), body_joint)
    body = Art(body_joint)
    body.loft(
        [
            (0.55, 0, 0.025, 0.31, 0.229),
            (0.62, 0, 0.02, 0.415, 0.30),
            (0.76, 0, 0.02, 0.449, 0.32),
            (0.89, 0, 0.005, 0.43, 0.325),
            (1.055, 0, 0.007, 0.46, 0.344),
            (1.24, 0, 0.007, 0.47, 0.309),
            (1.35, 0, -0.015, 0.397, 0.259),
            (1.44, 0, -0.025, 0.291, 0.208),
            (1.49, 0, -0.025, 0.21, 0.171),
        ],
        lambda x, y, z: blend(
            deep_teal,
            blend(teal, slate, ease(0.2, 0.34, abs(z))),
            ease(0.57, 1.44, y) * 0.9,
        ),
    )
    body.pad((0, 0.74, 0.015), (0.85, 0.12, 0.61), ink)
    body.pad((0, 0.745, -0.305), (0.184, 0.108, 0.042), brass, 2)
    body.pad((0, 0.745, -0.332), (0.101, 0.056, 0.022), deep_teal)
    body.tube(
        [
            (0, 0.81, -0.32, 0.014),
            (0, 1.01, -0.346, 0.014),
            (0, 1.23, -0.31, 0.014),
            (0, 1.41, -0.253, 0.014),
        ],
        gold,
    )
    body.pad((0.024, 1.267, -0.315), (0.056, 0.071, 0.035), brass, 2)

    for side in (-1, 1):
        body.pad((side * 0.235, 1.065, -0.284), (0.229, 0.177, 0.071), deep_teal)
        body.tube(
            [
                (side * 0.144, 1.122, -0.318, 0.009),
                (side * 0.218, 1.126, -0.326, 0.012),
                (side * 0.308, 1.128, -0.321, 0.009),
            ],
            gold,
        )
        body.tube(
            [
                (side * 0.343, 0.796, -0.172, 0.035),
                (side * 0.359, 0.98, -0.22, 0.04),
                (side * 0.314, 1.2, -0.23, 0.044),
                (side * 0.263, 1.399, -0.151, 0.043),
                (side * 0.235, 1.435, 0.014, 0.044),
                (side * 0.276, 1.36, 0.209, 0.048),
                (side * 0.32, 1.2, 0.328, 0.042),
            ],
            leather,
            10,
        )
        body.pad((side * 0.313, 1.205, -0.272), (0.085, 0.089, 0.036), brass, 2)

    # Bandana folds follow the neck and peak above the zipper.
    body.loft(
        [
            (1.333, 0, -0.025, 0.26, 0.26),
            (1.397, 0, -0.03, 0.425, 0.343),
            (1.46, 0, -0.024, 0.439, 0.35),
            (1.506, 0, -0.016, 0.422, 0.312),
            (1.539, 0, 0, 0.33, 0.25),
        ],
        lambda x, y, z: blend(burnt, saffron, ease(1.34, 1.52, y) * 0.86),
    )
    body.loft(
        [
            (1.095, 0.115, -0.35, 0.017, 0.02),
            (1.215, 0.075, -0.353, 0.137, 0.05),
            (1.35, 0.02, -0.344, 0.233, 0.064),
            (1.461, 0, -0.326, 0.25, 0.054),
        ],
        lambda x, y, z: blend(rgb("BB421F"), saffron, ease(1.095, 1.38, y)),
    )
    body.tube(
        [
            (-0.21, 1.42, -0.36, 0.01),
            (-0.07, 1.357, -0.391, 0.012),
            (0.081, 1.361, -0.4, 0.011),
            (0.221, 1.428, -0.355, 0.01),
        ],
        gold,
    )

    # The trail pack fills the silhouette seen from the follow camera.
    body.pad((0, 1.055, 0.362), (0.823, 0.766, 0.41), ink)
    body.pad((0, 1.06, 0.477), (0.729, 0.65, 0.36), deep_teal)
    body.pad((0, 0.969, 0.626), (0.547, 0.375, 0.15), slate)
    body.pad((0, 1.155, 0.635), (0.65, 0.209, 0.159), teal)
    body.pad((0, 1.344, 0.452), (0.72, 0.182, 0.242), blend(burnt, orange, 0.72))
    for side in (-1, 1):
        body.pad((side * 0.255, 1.353, 0.463), (0.071, 0.213, 0.272), leather)
        body.pad((side * 0.276, 0.936, 0.633), (0.047, 0.196, 0.054), leather)
        body.pad((side * 0.278, 0.903, 0.663), (0.083, 0.072, 0.044), brass, 2)
        body.pad((side * 0.431, 1.01, 0.344), (0.135, 0.235, 0.249), slate)
        body.tube(
            [
                (side * 0.276, 1.185, 0.707, 0.009),
                (side * 0.186, 1.16, 0.716, 0.011),
                (side * 0.08, 1.15, 0.72, 0.008),
            ],
            gold,
        )
    body.oval((0, 1.046, 0.714), (0.124, 0.108, 0.026), ink, 20, 10)
    body.oval((0, 1.046, 0.733), (0.097, 0.086, 0.015), brass, 16, 8, 2)
    body.tube(
        [
            (-0.059, 1.019, 0.754, 0.012),
            (-0.014, 1.073, 0.757, 0.012),
            (0.009, 1.046, 0.758, 0.011),
            (0.033, 1.081, 0.756, 0.012),
            (0.066, 1.019, 0.753, 0.012),
        ],
        mint,
        6,
    )
    for x in (-0.047, 0, 0.047):
        body.oval((x, 0.89, 0.707), (0.013, 0.015, 0.006), mint, 10, 6, 3)
    body.mesh(materials)

    skin_light = rgb("FFD0A3")
    skin_shadow = rgb("BC6B4C")
    blush = rgb("E28D69")
    hair_dark = rgb("2C2224")
    hair_light = rgb("87604B")
    hair_rim = rgb("B08458")

    def skin(x, y, z):
        cheek = math.exp(-(((abs(x) - 0.30) / 0.13) ** 2) - ((y + 0.14) / 0.105) ** 2)
        base = blend(skin_shadow, skin_light, 0.42 + ease(-0.39, 0.32, y) * 0.55)
        return blend(base, blush, cheek * (1 - ease(-0.24, 0.10, z)) * 0.46)

    def hair(x, y, z):
        shine = ease(0.02, 0.53, y) * (0.55 + 0.22 * math.sin(x * 17 + z * 14))
        return blend(hair_dark, hair_light, shine)

    head = Art(head_joint)
    head.loft(
        [
            (-0.39, 0, -0.015, 0.045, 0.08),
            (-0.367, 0, -0.034, 0.171, 0.203),
            (-0.315, 0, -0.032, 0.289, 0.289),
            (-0.248, 0, -0.011, 0.382, 0.347),
            (-0.144, 0, 0.004, 0.438, 0.385),
            (-0.022, 0, 0.004, 0.462, 0.39),
            (0.112, 0, 0.01, 0.453, 0.387),
            (0.23, 0, 0.027, 0.416, 0.355),
            (0.322, 0, 0.049, 0.349, 0.302),
            (0.387, 0, 0.058, 0.263, 0.233),
            (0.426, 0, 0.06, 0.122, 0.126),
            (0.439, 0, 0.055, 0.017, 0.02),
        ],
        skin,
        52,
    )
    for side in (-1, 1):
        head.oval(
            (side * 0.434, -0.103, 0.019),
            (0.097, 0.125, 0.073),
            lambda x, y, z: blend(
                skin_shadow, skin_light, ease(-0.223, 0.012, y) * 0.8
            ),
            20,
            12,
            lean=side * 0.031,
        )
        head.oval(
            (side * 0.46, -0.105, -0.038),
            (0.041, 0.072, 0.017),
            blush,
            16,
            9,
            lean=side * 0.019,
        )
        for x, y, z in [
            (0.237, -0.149, -0.349),
            (0.277, -0.134, -0.335),
            (0.301, -0.152, -0.32),
        ]:
            head.oval((side * x, y, z), (0.009, 0.008, 0.006), rgb("A5654F"), 9, 6)
    # A continuous forehead, nose bridge and lower lip. Details remain readable at stream size.
    head.oval((0, -0.082, -0.368), (0.072, 0.127, 0.047), skin, 20, 13)
    head.oval((0, -0.143, -0.409), (0.091, 0.065, 0.076), skin, 24, 14)
    for side in (-1, 1):
        head.oval((side * 0.051, -0.165, -0.423), (0.041, 0.041, 0.042), skin, 16, 10)
    head.tube(
        [
            (-0.094, -0.219, -0.358, 0.008),
            (-0.058, -0.239, -0.367, 0.01),
            (0.003, -0.243, -0.369, 0.012),
            (0.072, -0.228, -0.359, 0.009),
            (0.112, -0.204, -0.35, 0.004),
        ],
        rgb("703A37"),
        8,
    )
    head.tube(
        [
            (-0.049, -0.255, -0.360, 0.005),
            (0.011, -0.261, -0.36, 0.008),
            (0.066, -0.249, -0.353, 0.004),
        ],
        blend(blush, skin_light, 0.58),
        7,
    )

    # Sculpt the hair cap as one continuous mesh with a higher front hairline.
    scalp, faces = [], []
    sides, rows = 48, 14
    for row in range(rows + 1):
        for index in range(sides):
            angle = TAU * index / sides
            back = math.sin(angle)
            low = -0.21 + 0.56 * max(0, -back) - 0.43 * max(0, back)
            elevation = low + (math.pi / 2 - low) * row / rows
            ring = math.cos(elevation) + 0.001
            scalp.append(
                (
                    0.477 * ring * math.cos(angle) - 0.025 * row / rows,
                    0.094 + 0.405 * math.sin(elevation),
                    0.039 + 0.402 * ring * back,
                )
            )
    faces.append(tuple(range(sides)))
    for row in range(rows):
        for index in range(sides):
            first = row * sides
            next_index = (index + 1) % sides
            faces.append(
                (
                    first + index,
                    first + sides + index,
                    first + sides + next_index,
                    first + next_index,
                )
            )
    faces.append(tuple(reversed(range(len(scalp) - sides, len(scalp)))))
    head.surface(scalp, faces, hair)
    for path in [
        [
            (0.304, 0.287, -0.011, 0.138),
            (0.196, 0.425, -0.078, 0.146),
            (0.017, 0.493, -0.163, 0.117),
            (-0.19, 0.468, -0.243, 0.087),
            (-0.33, 0.381, -0.281, 0.044),
            (-0.394, 0.294, -0.274, 0.004),
        ],
        [
            (0.319, 0.269, -0.126, 0.091),
            (0.232, 0.359, -0.265, 0.109),
            (0.041, 0.391, -0.344, 0.102),
            (-0.147, 0.336, -0.371, 0.067),
            (-0.289, 0.259, -0.35, 0.005),
        ],
        [
            (0.256, 0.367, 0.137, 0.123),
            (0.06, 0.466, 0.064, 0.124),
            (-0.156, 0.461, -0.028, 0.09),
            (-0.33, 0.411, -0.083, 0.035),
            (-0.407, 0.34, -0.12, 0.003),
        ],
    ]:
        head.tube(path, hair, 16)
    for path in [
        [
            (0.182, 0.503, -0.111, 0.009),
            (0.062, 0.573, -0.168, 0.012),
            (-0.095, 0.555, -0.225, 0.01),
            (-0.239, 0.49, -0.271, 0.003),
        ],
        [
            (0.255, 0.433, -0.282, 0.007),
            (0.111, 0.477, -0.341, 0.011),
            (-0.043, 0.448, -0.373, 0.009),
            (-0.182, 0.357, -0.381, 0.003),
        ],
    ]:
        head.tube(path, blend(hair_light, hair_rim, 0.48), 7)
    head.mesh(materials)

    for suffix, side in [("L", -1), ("R", 1)]:
        eyebrow = Art(joint("Brow" + suffix, (side * 0.158, 0, -0.344), head_joint))
        eyebrow.tube(
            [
                (-side * 0.078, 0.127, -0.033, 0.012),
                (-side * 0.023, 0.159, -0.035, 0.019),
                (side * 0.037, 0.172, -0.023, 0.018),
                (side * 0.085, 0.151, 0.006, 0.006),
            ],
            hair_dark,
            10,
        )
        eyebrow.mesh(materials)

        eye = Art(joint("Eye" + suffix, (side * 0.158, -0.014, -0.342), head_joint))
        eye.oval((0, 0, 0.004), (0.129, 0.123, 0.056), rgb("694538"), 22, 13)
        eye.oval((0, -0.006, -0.011), (0.116, 0.108, 0.057), paper, 22, 13, 1)
        eye.oval(
            (-side * 0.007, -0.009, -0.063),
            (0.066, 0.083, 0.021),
            lambda x, y, z: blend(
                rgb("383725"), rgb("AA8342"), ease(-0.075, 0.065, -y) * 0.85
            ),
            20,
            12,
            1,
        )
        eye.oval((-side * 0.007, -0.007, -0.081), (0.045, 0.055, 0.013), ink, 18, 10, 1)
        eye.oval((-0.024, 0.023, -0.089), (0.017, 0.019, 0.007), paper, 12, 8, 1)
        eye.oval((0.016, -0.033, -0.089), (0.008, 0.009, 0.004), cream, 10, 7, 1)
        eye.mesh(materials)

        sideburn = Art(joint("Hair" + suffix, (side * 0.388, 0.073, 0.026), head_joint))
        sideburn.tube(
            [
                (0, 0.074, 0.020, 0.099),
                (side * 0.034, 0.021, -0.041, 0.066),
                (side * 0.047, -0.043, -0.056, 0.041),
                (side * 0.039, -0.105, -0.038, 0.005),
            ],
            hair_dark,
            12,
        )
        sideburn.mesh(materials)

        arm_joint = joint("Arm" + suffix, (side * 0.462, 1.21, -0.025), body_joint)
        arm = Art(arm_joint)
        arm.oval(
            (side * 0.045, -0.104, 0.0),
            (0.164, 0.174, 0.154),
            lambda x, y, z: blend(deep_teal, teal, ease(-0.22, 0.033, y)),
            20,
            13,
            lean=side * -0.038,
        )
        arm.oval((side * 0.106, -0.068, -0.011), (0.112, 0.11, 0.118), slate, 18, 11)
        arm.tube(
            [
                (side * 0.129, -0.021, -0.101, 0.009),
                (side * 0.157, -0.046, -0.06, 0.011),
                (side * 0.174, -0.081, -0.008, 0.009),
            ],
            gold,
        )
        arm.mesh(materials)

        elbow_joint = joint("Elbow" + suffix, (side * 0.06, -0.218, 0), arm_joint)
        elbow = Art(elbow_joint)
        elbow.oval((0, -0.053, -0.002), (0.122, 0.111, 0.112), deep_teal, 20, 11)
        elbow.pad((0, -0.115, -0.004), (0.231, 0.081, 0.218), leather)
        elbow.oval(
            (side * 0.015, -0.173, -0.02),
            (0.123, 0.103, 0.113),
            lambda x, y, z: blend(leather, ink, ease(-0.267, -0.115, y)),
            20,
            12,
        )
        elbow.oval(
            (-side * 0.065, -0.155, -0.071), (0.062, 0.056, 0.061), leather, 14, 10
        )
        elbow.pad((side * 0.065, -0.136, -0.094), (0.076, 0.083, 0.037), brass, 2)
        elbow.mesh(materials)

        hip_joint = joint("Leg" + suffix, (side * 0.252, 0.65, 0.035), root)
        thigh = Art(hip_joint)
        thigh.oval((0, -0.128, 0.014), (0.171, 0.206, 0.158), slate, 20, 12)
        thigh.pad((side * 0.127, -0.128, 0.034), (0.083, 0.177, 0.17), deep_teal)
        thigh.mesh(materials)

        knee_joint = joint("Knee" + suffix, (0, -0.31, 0), hip_joint)
        shin = Art(knee_joint)
        shin.oval((0, -0.124, 0.011), (0.127, 0.169, 0.134), ink, 20, 12)
        shin.pad((0, -0.031, -0.098), (0.19, 0.137, 0.076), teal)
        shin.pad((0, -0.033, -0.138), (0.103, 0.064, 0.024), brass, 2)
        shin.mesh(materials)

        boot = Art(joint("Boot" + suffix, (0, -0.31, 0), knee_joint))
        boot.pad((0, -0.011, -0.076), (0.319, 0.073, 0.447), ink)
        boot.loft(
            [
                (0.009, 0, -0.073, 0.146, 0.206),
                (0.034, 0, -0.087, 0.155, 0.221),
                (0.073, 0, -0.082, 0.147, 0.207),
                (0.13, 0, -0.043, 0.122, 0.174),
                (0.195, 0, 0.003, 0.104, 0.118),
                (0.225, 0, 0.008, 0.096, 0.099),
            ],
            lambda x, y, z: blend(leather, slate, ease(-0.2, 0.06, z)),
            24,
        )
        boot.pad((0, 0.058, -0.218), (0.245, 0.105, 0.146), brass)
        for z in (-0.065, 0.014):
            boot.tube(
                [
                    (-0.081, 0.141, z, 0.012),
                    (0, 0.166, z - 0.013, 0.014),
                    (0.082, 0.142, z, 0.012),
                ],
                gold,
            )
        for z in (-0.205, -0.099, 0.015, 0.078):
            boot.pad((0, -0.038, z), (0.253, 0.033, 0.041), deep_teal)
        boot.mesh(materials)

    scarf = Art(joint("Scarf", (0.18, 1.434, 0.266), body_joint))
    scarf.oval((0.01, 0, 0.068), (0.119, 0.084, 0.10), orange, 18, 10)
    scarf.tube(
        [
            (0.022, -0.008, 0.105, 0.075),
            (0.11, -0.04, 0.233, 0.070),
            (0.232, -0.035, 0.332, 0.060),
            (0.314, 0.02, 0.37, 0.042),
            (0.355, 0.066, 0.38, 0.006),
        ],
        lambda x, y, z: blend(burnt, saffron, ease(0.05, 0.37, z) * 0.8),
        14,
    )
    scarf.mesh(materials)
    return root


def portrait_scene(back=False):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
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
    bpy.ops.object.camera_add(location=(3.5, -4.8 if back else 7, 2.94))
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 3.20
    aim(scene.camera, (0, 0, 1.23))
    return scene


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb", type=Path, required=True)
    parser.add_argument("--blend", type=Path)
    parser.add_argument("--render", type=Path)
    parser.add_argument("--back", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    character()
    bpy.ops.export_scene.gltf(filepath=str(args.glb.resolve()), export_format="GLB")
    if args.blend or args.render:
        scene = portrait_scene(args.back)
        if args.blend:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()))
        if args.render:
            scene.render.filepath = str(args.render.resolve())
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
