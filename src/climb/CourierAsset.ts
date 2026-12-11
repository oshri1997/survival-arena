import { Mesh, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface CourierRig {
  root: Object3D;
  body: Object3D;
  head: Object3D;
  tail: Object3D;
  eyes: Object3D[];
  brows?: Object3D[];
  ears: Object3D[];
  arms: Object3D[];
  elbows: Object3D[];
  legs: Object3D[];
  knees: Object3D[];
  boots: Object3D[];
}

export async function loadCourier(): Promise<CourierRig> {
  const { scene } = await new GLTFLoader().loadAsync('/assets/climb/johnny-trail.glb');
  try {
    const pivot = (name: string) => {
      const node = scene.getObjectByName(name);
      if (!node) throw new Error(`Missing Johnny joint: ${name}`);
      return node;
    };
    const pair = (name: string) => [pivot(name + 'L'), pivot(name + 'R')];
    const rig = {
      root: pivot('Johnny'),
      body: pivot('Body'),
      head: pivot('Head'),
      tail: pivot('Scarf'),
      eyes: pair('Eye'),
      brows: pair('Brow'),
      ears: pair('Hair'),
      arms: pair('Arm'),
      elbows: pair('Elbow'),
      legs: pair('Leg'),
      knees: pair('Knee'),
      boots: pair('Boot'),
    };
    rig.root.traverse((object) => {
      if (object instanceof Mesh) object.castShadow = object.receiveShadow = true;
    });
    return rig;
  } catch (error) {
    disposeCourier(scene);
    throw error;
  }
}

export function disposeCourier(root: Object3D) {
  const materials = new Set<Material>();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material])
      materials.add(material);
  });
  for (const material of materials) material.dispose();
}
