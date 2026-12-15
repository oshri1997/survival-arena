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
  const { scene } = await new GLTFLoader().loadAsync('/assets/climb/johnny-alpine.glb');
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
      if (!(object instanceof Mesh)) return;
      object.castShadow = true;
      // Short-range occlusion is baked into the mesh. A soft edge light separates
      // the moving silhouette from the deck without a full-screen bloom pass.
      object.receiveShadow = false;
      const material: Material = object.material;
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
           float sunrise = smoothstep(-0.45, 0.72, dot(normal, vec3(-0.74, 0.67, 0.0)));
           outgoingLight += edge * mix(vec3(0.045,0.08,0.17),vec3(1.0,0.53,0.17),sunrise);
           #include <opaque_fragment>`,
        );
      };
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
