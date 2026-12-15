import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { DropKind } from './contracts';

const sphere = new T.SphereGeometry(1, 22, 14);
const box = new T.BoxGeometry(1, 1, 1);
const paint = (color: number, roughness = 0.67, metalness = 0.08) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });

type Material = T.Material | T.Material[];
function attach(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: Material,
  x: number,
  y: number,
  z: number,
) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function ellipsoid(
  parent: T.Object3D,
  material: Material,
  x: number,
  y: number,
  z: number,
  a: number,
  b: number,
  c: number,
) {
  const mesh = attach(parent, sphere, material, x, y, z);
  mesh.scale.set(a, b, c);
  return mesh;
}

function block(
  parent: T.Object3D,
  material: Material,
  x: number,
  y: number,
  z: number,
  a: number,
  b: number,
  c: number,
) {
  const mesh = attach(parent, box, material, x, y, z);
  mesh.scale.set(a, b, c);
  return mesh;
}

const glow = (color: number, emissiveIntensity = 1) =>
  new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity, roughness: 0.53 });

function makeFoxFace(head: T.Group) {
  const coat = new T.SphereGeometry(1, 44, 32);
  const positions = coat.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const orange = new T.Color(0xe97435);
  const cream = new T.Color(0xffdfb1);
  const tint = new T.Color();
  for (let index = 0; index < positions.count; index++) {
    const x = positions.getX(index);
    const y = positions.getY(index);
    const z = positions.getZ(index);
    const cheekLine = -0.24 + Math.abs(x) * 0.51;
    const creamFacialMarking =
      (1 - T.MathUtils.smoothstep(y, cheekLine - 0.08, cheekLine + 0.08)) *
      T.MathUtils.smoothstep(-z, 0, 0.38);
    tint
      .copy(orange)
      .lerp(cream, creamFacialMarking)
      .toArray(colors, index * 3);
    positions.setX(index, x * (1 - 0.14 * Math.max(0, -y)));
  }
  coat.setAttribute('color', new T.BufferAttribute(colors, 3));
  coat.computeVertexNormals();
  attach(
    head,
    coat,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }),
    0,
    0.065,
    0,
  ).scale.set(0.572, 0.442, 0.455);

  const muzzle = paint(0xffdcae, 0.86, 0);
  const nose = paint(0x3f2023, 0.61, 0);
  const brows = paint(0x743321, 0.93, 0);
  const whites = paint(0xfff5df, 0.77, 0);
  const iris = paint(0xaf6133, 0.56, 0);
  const pupil = paint(0x281926, 0.41, 0);
  const highlight = new T.MeshBasicMaterial({ color: 0xfff4df });
  const freckles = paint(0xca8858, 0.95, 0);
  ellipsoid(head, muzzle, 0, -0.131, -0.43, 0.266, 0.151, 0.216);
  ellipsoid(head, nose, 0, -0.082, -0.62, 0.098, 0.057, 0.067);
  ellipsoid(head, paint(0x9a6052), -0.022, -0.057, -0.674, 0.035, 0.014, 0.008);
  const eyes: T.Group[] = [];
  const ears: T.Group[] = [];
  const earShape = new T.SphereGeometry(1, 18, 14);
  const earPositions = earShape.attributes.position;
  for (let index = 0; index < earPositions.count; index++) {
    const taper = 1 - earPositions.getY(index) * 0.55;
    earPositions.setX(index, earPositions.getX(index) * taper);
    earPositions.setZ(index, earPositions.getZ(index) * taper);
  }
  earShape.computeVertexNormals();
  const outerEar = paint(0xd85e31, 0.9, 0);
  const innerEar = paint(0xffa17f, 0.94, 0);
  for (const side of [-1, 1]) {
    const ear = new T.Group();
    ear.position.set(side * 0.366, 0.319, 0.028);
    ear.rotation.z = -side * 0.4;
    head.add(ear);
    attach(ear, earShape, outerEar, 0, 0.177, 0).scale.set(0.176, 0.32, 0.128);
    attach(ear, earShape, innerEar, 0, 0.179, -0.092).scale.set(0.098, 0.224, 0.059);
    ears.push(ear);

    const eye = new T.Group();
    eye.position.set(side * 0.216, 0.117, -0.397);
    eye.rotation.y = -side * 0.37;
    eye.rotation.z = side * 0.095;
    head.add(eye);
    ellipsoid(eye, brows, 0, 0.012, 0.015, 0.121, 0.141, 0.064);
    ellipsoid(eye, whites, 0, 0, -0.016, 0.109, 0.129, 0.066);
    ellipsoid(eye, iris, side * -0.013, -0.008, -0.072, 0.071, 0.086, 0.035);
    ellipsoid(eye, pupil, side * -0.013, -0.006, -0.097, 0.046, 0.06, 0.022);
    ellipsoid(eye, highlight, -0.025 + side * -0.013, 0.028, -0.116, 0.023, 0.024, 0.008);
    ellipsoid(eye, highlight, 0.018 + side * -0.013, -0.031, -0.114, 0.01, 0.011, 0.006);
    eyes.push(eye);
    ellipsoid(head, brows, side * 0.227, 0.288, -0.365, 0.082, 0.025, 0.02).rotation.z =
      side * -0.14;

    for (const [x, y, z] of [
      [0.142, -0.133, -0.617],
      [0.178, -0.114, -0.592],
      [0.195, -0.152, -0.582],
    ]) {
      ellipsoid(head, freckles, side * x, y, z, 0.012, 0.01, 0.009);
    }
    const smile = new T.CatmullRomCurve3([
      new T.Vector3(0, -0.133, -0.651),
      new T.Vector3(side * 0.027, -0.185, -0.636),
      new T.Vector3(side * 0.095, -0.201, -0.621),
      new T.Vector3(side * 0.153, -0.177, -0.6),
    ]);
    attach(head, new T.TubeGeometry(smile, 10, 0.008, 5, false), nose, 0, 0, 0);
  }
  return { eyes, ears };
}

/** Juno, an original cliff courier. All geometry and the joint rig are authored here. */
export function makeCourier() {
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);
  const rust = paint(0xeb541f);
  const bright = paint(0xff9639);
  const trim = paint(0xffc16c);
  const ink = paint(0x132b37);
  const suit = paint(0x156574);
  const sole = paint(0x1f283c);
  const aqua = glow(0x71f6d5, 0.48);
  const ivory = paint(0xffe9b6);

  ellipsoid(body, rust, 0, 1.03, 0.02, 0.55, 0.59, 0.36);
  ellipsoid(body, suit, 0, 0.66, 0.02, 0.47, 0.26, 0.33);
  ellipsoid(body, trim, 0, 1.08, -0.25, 0.4, 0.37, 0.2);
  ellipsoid(body, ink, 0, 1.41, -0.03, 0.47, 0.14, 0.37);
  const head = new T.Group();
  head.position.set(0, 1.61, -0.05);
  body.add(head);
  const { eyes, ears } = makeFoxFace(head);

  // The backplate and illuminated cartridge keep the runner identifiable in a follow camera.
  ellipsoid(body, ink, 0, 1.025, 0.32, 0.42, 0.48, 0.23);
  ellipsoid(body, suit, 0, 1.04, 0.47, 0.349, 0.392, 0.173);
  ellipsoid(body, trim, 0, 1.14, 0.593, 0.226, 0.195, 0.062);
  ellipsoid(body, ink, 0, 1.14, 0.644, 0.174, 0.146, 0.036);
  ellipsoid(body, aqua, 0, 1.14, 0.669, 0.108, 0.093, 0.019);
  for (const x of [-0.26, 0.26]) {
    ellipsoid(body, ink, x, 0.81, 0.57, 0.074, 0.13, 0.056);
    block(body, ivory, x, 0.74, 0.621, 0.065, 0.083, 0.025);
  }
  const tail = new T.Group();
  tail.position.set(0, 0.68, 0.29);
  body.add(tail);
  ellipsoid(tail, rust, 0, -0.06, 0.16, 0.13, 0.12, 0.25).rotation.x = 0.3;
  ellipsoid(tail, trim, 0, -0.15, 0.43, 0.083, 0.085, 0.18).rotation.x = 0.26;

  const elbows: T.Group[] = [];
  const arms = [-1, 1].map((side) => {
    const joint = new T.Group();
    joint.position.set(side * 0.462, 1.21, -0.025);
    joint.rotation.z = side * 0.15;
    body.add(joint);
    ellipsoid(joint, bright, side * 0.051, -0.11, 0, 0.152, 0.18, 0.149);
    const elbow = new T.Group();
    elbow.position.set(side * 0.06, -0.218, 0);
    joint.add(elbow);
    elbows.push(elbow);
    ellipsoid(elbow, rust, 0, -0.078, -0.012, 0.126, 0.113, 0.115);
    ellipsoid(elbow, trim, side * 0.013, -0.166, -0.012, 0.133, 0.108, 0.126);
    return joint;
  });
  const knees: T.Group[] = [];
  const boots: T.Group[] = [];
  const legs = [-1, 1].map((side) => {
    const joint = new T.Group();
    joint.position.set(side * 0.252, 0.65, 0.035);
    root.add(joint);
    const knee = new T.Group();
    knee.position.y = -0.31;
    joint.add(knee);
    knees.push(knee);
    const boot = new T.Group();
    boot.position.y = -0.31;
    knee.add(boot);
    boots.push(boot);
    ellipsoid(joint, suit, 0, -0.14, 0, 0.154, 0.21, 0.157);
    ellipsoid(knee, ink, 0, -0.095, 0, 0.119, 0.18, 0.125);
    ellipsoid(knee, trim, 0, 0, -0.093, 0.112, 0.084, 0.063);
    ellipsoid(boot, sole, 0, 0.06, -0.058, 0.176, 0.109, 0.23);
    ellipsoid(boot, trim, 0, 0.08, -0.153, 0.165, 0.086, 0.132);
    ellipsoid(boot, ink, 0, -0.011, -0.074, 0.175, 0.043, 0.221);
    return joint;
  });
  return { root, body, head, eyes, ears, arms, elbows, legs, knees, boots, tail };
}

export function makeProps(): Record<DropKind, T.Group> {
  const iron = paint(0x384657, 0.43, 0.57);
  const brass = paint(0xff893c, 0.47, 0.28);
  const ochre = paint(0xa34b32, 0.72, 0.19);
  const white = paint(0xffe2a1);
  const rubber = paint(0x22222e, 0.88, 0.05);
  const led = glow(0xffa943, 1.2);
  const blue = glow(0x72e8e3, 0.85);
  const glass = paint(0x193952, 0.19, 0.61);
  const barrel = new T.Group();
  attach(barrel, new T.CylinderGeometry(0.54, 0.54, 1.08, 16), ochre, 0, 0, 0).rotation.z =
    Math.PI / 2;
  const band = new T.CylinderGeometry(0.565, 0.565, 0.12, 16);
  for (const x of [-0.52, -0.33, 0.33, 0.52])
    attach(barrel, band, x > 0.4 || x < -0.4 ? iron : brass, x, 0, 0).rotation.z = Math.PI / 2;
  for (const x of [-0.57, 0.57])
    attach(barrel, new T.CylinderGeometry(0.32, 0.32, 0.05, 12), led, x, 0, 0).rotation.z =
      Math.PI / 2;

  const boulder = new T.Group();
  const rock = attach(boulder, new T.DodecahedronGeometry(0.96, 0), paint(0x844c51), 0, 0, 0);
  rock.scale.set(1, 0.85, 0.93);
  for (const [x, y, z, rz] of [
    [0.46, 0.44, 0.34, -0.35],
    [-0.45, 0.29, 0.48, 0.28],
    [0.24, -0.28, -0.66, 0.7],
  ]) {
    const ore = attach(boulder, new T.DodecahedronGeometry(0.34, 0), paint(0xc77967), x, y, z);
    ore.rotation.z = rz;
  }

  const hauler = new T.Group();
  block(hauler, iron, 0, -0.23, 0, 2.17, 0.27, 2.57);
  block(hauler, brass, 0, 0.12, -0.75, 1.69, 0.91, 0.98);
  block(hauler, glass, 0, 0.32, -1.248, 1.43, 0.44, 0.052);
  block(hauler, glass, 0, 0.325, -0.64, 1.71, 0.41, 0.54);
  block(hauler, iron, 0, 0.64, -0.745, 1.74, 0.11, 1.02);
  block(hauler, ochre, 0, 0.13, 0.44, 1.98, 0.63, 1.25);
  for (const x of [-0.86, -0.57, -0.29, 0, 0.29, 0.57, 0.86]) {
    block(hauler, brass, x, 0.38, 0.43, 0.063, 0.68, 1.21);
  }
  for (const side of [-1, 1]) {
    block(hauler, blue, side * 0.6, -0.07, -1.269, 0.3, 0.15, 0.07);
    block(hauler, led, side * 0.67, 0.694, -0.693, 0.19, 0.093, 0.27);
    for (const z of [-0.83, 0.74]) {
      const wheel = new T.Group();
      wheel.name = 'wheel';
      wheel.position.set(side * 1.02, -0.325, z);
      hauler.add(wheel);
      attach(wheel, new T.CylinderGeometry(0.37, 0.37, 0.29, 16), rubber, 0, 0, 0).rotation.z =
        Math.PI / 2;
      attach(
        wheel,
        new T.CylinderGeometry(0.19, 0.19, 0.037, 10),
        white,
        side * 0.16,
        0,
        0,
      ).rotation.z = Math.PI / 2;
      for (const y of [-0.07, 0.07]) block(wheel, iron, side * 0.183, y, 0, 0.028, 0.035, 0.24);
    }
  }
  block(hauler, iron, 0, -0.075, -1.273, 0.69, 0.28, 0.067);
  for (let i = 0; i < 4; i++) {
    block(hauler, white, 0, -0.171 + i * 0.063, -1.314, 0.56, 0.022, 0.013);
  }
  for (const side of [-1, 1]) {
    block(hauler, rubber, side * 1.009, 0.266, 0.435, 0.029, 0.13, 0.64);
    block(hauler, brass, side * 1.03, 0.261, 0.43, 0.01, 0.041, 0.48);
  }

  const meteor = new T.Group();
  attach(meteor, new T.IcosahedronGeometry(1.11, 1), paint(0x382942, 0.6, 0.3), 0, 0, 0);
  for (const [x, y, z] of [
    [0.86, 0.12, 0.36],
    [-0.73, -0.32, 0.52],
    [0.015, 0.7, 0.61],
    [-0.22, -0.1, -0.87],
    [0.27, -0.79, -0.41],
  ]) {
    const core = attach(meteor, new T.IcosahedronGeometry(0.42, 0), led, x, y, z);
    core.scale.set(0.77, 1.1, 0.82);
  }
  function vehicle(
    length: number,
    width: number,
    color: number,
    kind: 'speeder' | 'bruiser' | 'tourbus' | 'tank' | 'bus',
  ) {
    const frame = new T.Group();
    const enamel = paint(color, 0.38, 0.31);
    const coach = kind === 'tourbus' || kind === 'bus';
    if (kind !== 'tank') block(frame, enamel, 0, -0.06, 0, width, coach ? 1.0 : 0.4, length);
    if (coach) {
      block(frame, glass, 0, 0.52, 0, width * 0.97, 0.53, length * 0.95);
      block(frame, white, 0, 0.83, 0, width, 0.12, length);
      for (let z = -length * 0.38; z < length * 0.45; z += 0.49)
        block(frame, enamel, 0, 0.54, z, width, 0.55, 0.055);
      for (const side of [-1, 1])
        block(frame, white, (side * width) / 2, 0.04, 0, 0.03, 0.09, length * 0.91);
    } else if (kind === 'tank') {
      const armor = paint(0x91a476, 0.61, 0.14);
      attach(frame, new RoundedBoxGeometry(width, 0.52, length, 1, 0.15), enamel, 0, -0.02, 0);
      attach(
        frame,
        new RoundedBoxGeometry(width * 0.66, 0.45, length * 0.58, 1, 0.15),
        armor,
        0,
        0.39,
        0.04,
      );
      const barrel = new T.CylinderGeometry(0.095, 0.125, length * 0.49, 14);
      attach(frame, barrel, iron, 0, 0.42, -length * 0.4).rotation.x = Math.PI / 2;
      const collar = new T.CylinderGeometry(0.155, 0.155, 0.25, 14);
      attach(frame, collar, enamel, 0, 0.42, -length * 0.615).rotation.x = Math.PI / 2;
      attach(
        frame,
        new T.CylinderGeometry(0.095, 0.095, 0.01, 14),
        rubber,
        0,
        0.42,
        -length * 0.615 - 0.126,
      ).rotation.x = Math.PI / 2;
      for (const side of [-1, 1]) {
        const x = side * width * 0.45;
        attach(
          frame,
          new RoundedBoxGeometry(width * 0.23, 0.55, length * 0.97, 1, 0.18),
          rubber,
          x,
          -0.25,
          0,
        );
        block(frame, armor, x, 0.06, 0, width * 0.196, 0.075, length * 0.88);
        for (const z of [-0.75, -0.25, 0.25, 0.75]) {
          attach(
            frame,
            new T.CylinderGeometry(0.177, 0.177, 0.07, 12),
            iron,
            side * width * 0.557,
            -0.26,
            z,
          ).rotation.z = Math.PI / 2;
        }
        for (const z of [-0.76, -0.51, -0.26]) {
          block(frame, iron, side * 0.44, 0.62, z, 0.22, 0.018, 0.045);
        }
      }
      block(frame, led, 0, 0.635, 0.45, 0.13, 0.04, 0.12);
    } else {
      block(
        frame,
        glass,
        0,
        0.24,
        0.06,
        width * 0.72,
        kind === 'bruiser' ? 0.58 : 0.32,
        length * 0.46,
      );
      block(
        frame,
        enamel,
        0,
        kind === 'bruiser' ? 0.57 : 0.43,
        0.06,
        width * 0.75,
        0.06,
        length * 0.47,
      );
    }
    for (const side of [-1, 1]) {
      block(frame, blue, side * width * 0.34, 0.02, -length / 2, 0.25, 0.1, 0.05);
      if (kind === 'tank') continue;
      for (const z of [-length * 0.31, length * 0.31]) {
        const wheel = new T.Group();
        wheel.name = 'wheel';
        wheel.position.set(side * width * 0.48, coach ? -0.55 : -0.24, z);
        frame.add(wheel);
        const radius = kind === 'bruiser' ? 0.44 : coach ? 0.34 : 0.24;
        attach(
          wheel,
          new T.CylinderGeometry(radius, radius, 0.19, 14),
          rubber,
          0,
          0,
          0,
        ).rotation.z = Math.PI / 2;
        block(wheel, white, side * 0.103, 0, 0, 0.025, 0.08, radius);
      }
    }
    return frame;
  }
  return {
    barrel,
    boulder,
    hauler,
    meteor,
    speeder: vehicle(2.1, 1.35, 0xf75640, 'speeder'),
    bruiser: vehicle(2.65, 1.8, 0x823fe3, 'bruiser'),
    tourbus: vehicle(4, 1.9, 0xe47725, 'tourbus'),
    tank: vehicle(3, 2.3, 0x618654, 'tank'),
    bus: vehicle(3.7, 1.96, 0x259cad, 'bus'),
  };
}
