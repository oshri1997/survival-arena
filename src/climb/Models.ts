import * as T from 'three';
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
  const visor = paint(0x296b77, 0.25, 0.47);

  ellipsoid(body, rust, 0, 1.03, 0.02, 0.55, 0.59, 0.36);
  ellipsoid(body, suit, 0, 0.66, 0.02, 0.47, 0.26, 0.33);
  ellipsoid(body, trim, 0, 1.08, -0.25, 0.4, 0.37, 0.2);
  ellipsoid(body, ink, 0, 1.41, -0.03, 0.47, 0.14, 0.37);
  const hood = new T.Group();
  hood.position.set(0, 1.61, -0.05);
  body.add(hood);
  ellipsoid(hood, bright, 0, 0.07, 0, 0.58, 0.43, 0.46);
  ellipsoid(hood, trim, 0, 0.025, -0.255, 0.49, 0.335, 0.28);
  ellipsoid(hood, ink, 0, 0.038, -0.436, 0.42, 0.238, 0.134);
  ellipsoid(hood, visor, 0, 0.059, -0.525, 0.381, 0.19, 0.091);
  for (const x of [-0.14, 0.14]) {
    ellipsoid(hood, aqua, x, 0.077, -0.611, 0.053, 0.074, 0.016);
  }
  ellipsoid(hood, ivory, 0, -0.09, -0.603, 0.05, 0.013, 0.012);
  const plumes = [-1, 1].map((side) => {
    const plume = new T.Group();
    plume.position.set(side * 0.34, 0.32, 0.105);
    plume.rotation.z = -side * 0.38;
    hood.add(plume);
    ellipsoid(plume, rust, 0, 0.2, 0.015, 0.154, 0.36, 0.123);
    ellipsoid(plume, trim, 0, 0.31, 0.065, 0.105, 0.21, 0.075);
    ellipsoid(hood, ink, side * 0.5, 0.01, 0.045, 0.13, 0.181, 0.155);
    ellipsoid(hood, aqua, side * 0.583, 0.01, 0.045, 0.036, 0.105, 0.092);
    return plume;
  });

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
  const scarf = new T.Group();
  scarf.position.set(-0.42, 1.423, 0.25);
  body.add(scarf);
  ellipsoid(scarf, trim, -0.13, -0.07, 0.08, 0.23, 0.085, 0.047).rotation.z = 0.31;
  ellipsoid(scarf, rust, -0.3, -0.1, 0.13, 0.19, 0.067, 0.039).rotation.z = -0.18;

  const arms = [-1, 1].map((side) => {
    const joint = new T.Group();
    joint.position.set(side * 0.462, 1.21, -0.025);
    joint.rotation.z = side * 0.15;
    body.add(joint);
    ellipsoid(joint, bright, side * 0.051, -0.145, 0, 0.152, 0.236, 0.149);
    ellipsoid(joint, rust, side * 0.07, -0.305, -0.017, 0.126, 0.163, 0.115);
    ellipsoid(joint, trim, side * 0.08, -0.382, -0.012, 0.133, 0.112, 0.126);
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
  return { root, body, hood, arms, legs, knees, boots, plumes, scarf };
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
  return { barrel, boulder, hauler, meteor };
}
