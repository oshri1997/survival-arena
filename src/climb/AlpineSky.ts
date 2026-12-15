import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Bake the fluted silk, basket and rigging into one vertex-coloured draw per balloon.
function balloonGeometry(accent: number, trim: number) {
  const pieces: T.BufferGeometry[] = [];
  function add(shape: T.BufferGeometry, color: number, y: number) {
    const part = shape.index ? shape.toNonIndexed() : shape;
    part.translate(0, y, 0);
    const tint = new T.Color(color);
    const rgb = new Float32Array(part.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    part.setAttribute('color', new T.BufferAttribute(rgb, 3));
    part.deleteAttribute('uv');
    pieces.push(part);
  }
  const profile = [
    [0.14, -0.98],
    [0.17, -0.92],
    [0.19, -0.86],
    [0.26, -0.74],
    [0.4, -0.56],
    [0.57, -0.34],
    [0.72, -0.09],
    [0.79, 0.14],
    [0.8, 0.34],
    [0.74, 0.57],
    [0.61, 0.75],
    [0.41, 0.89],
    [0.17, 0.96],
    [0.001, 0.98],
  ];
  const panels = 16;
  const cloth = new T.LatheGeometry(
    profile.map(([x, y]) => new T.Vector2(x, y)),
    panels * 6,
  );
  const pos = cloth.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const scale = 1 - 0.045 * Math.cos((Math.PI * Math.floor(i / profile.length)) / 3);
    pos.setXYZ(i, pos.getX(i) * scale, pos.getY(i), pos.getZ(i) * scale);
  }
  cloth.computeVertexNormals();
  add(cloth, accent, 0);
  const silk = pieces[0].attributes.color;
  const color = new T.Color();
  const strip = (profile.length - 1) * 6;
  for (let i = 0; i < silk.count; i++) {
    const row = Math.floor((i % strip) / 6);
    const gore = Math.floor(i / strip / 6);
    const band = row === 2 || row === 10;
    const stripe = row === 4 || row === 9;
    color.setHex(
      band ? 0xffba43 : stripe || row < 2 || row > 10 ? trim : gore % 2 ? 0xfff0c2 : accent,
    );
    silk.setXYZ(i, color.r, color.g, color.b);
  }
  add(new T.CylinderGeometry(0.145, 0.115, 0.21, 12), 0x814024, -1.36);
  add(new T.CylinderGeometry(0.155, 0.155, 0.035, 12), 0xf9b649, -1.255);
  for (const x of [-0.1, 0.1])
    for (const z of [-0.08, 0.08])
      add(new T.CylinderGeometry(0.009, 0.009, 0.31, 5).translate(x, 0, z), 0x553132, -1.115);
  return mergeGeometries(pieces);
}

export function alpineSky(scene: T.Scene) {
  scene.background = new T.Color(0x9cc7f5);
  // Three.js prefilters this small light probe for the different PBR roughness levels.
  const probe = document.createElement('canvas');
  probe.width = 256;
  probe.height = 128;
  const g = probe.getContext('2d')!;
  const gradient = g.createLinearGradient(0, 0, 0, 128);
  gradient.addColorStop(0, '#3c89f9');
  gradient.addColorStop(0.36, '#a9d8ff');
  gradient.addColorStop(0.48, '#ffe9c1');
  gradient.addColorStop(0.58, '#879dc9');
  gradient.addColorStop(1, '#3f548f');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 256, 128);
  const probeMap = new T.CanvasTexture(probe);
  probeMap.colorSpace = T.SRGBColorSpace;
  probeMap.mapping = T.EquirectangularReflectionMapping;
  scene.environment = probeMap;
  scene.environmentIntensity = 0.48;
  const painting = new T.TextureLoader().load('/assets/climb/dawn.webp', () => {
    backdrop.visible = true;
  });
  painting.colorSpace = T.SRGBColorSpace;
  const backdrop = new T.Mesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      map: painting,
      fog: false,
      toneMapped: false,
      depthWrite: false,
    }),
  );
  backdrop.visible = false;
  backdrop.renderOrder = -2;
  scene.add(backdrop);

  const silk = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, fog: false });
  const envelopes = [balloonGeometry(0xfa4028, 0xa32b2b), balloonGeometry(0x0eb4b7, 0x185897)];
  const fleet = Array.from({ length: 6 }, (_, i) => {
    const balloon = new T.Mesh(envelopes[i % 2], silk);
    scene.add(balloon);
    return balloon;
  });
  const right = new T.Vector3();
  const up = new T.Vector3();
  const forward = new T.Vector3();
  function update(camera: T.PerspectiveCamera, distance: number, time: number) {
    // Overscan accommodates head bob and impact shake without exposing a texture edge.
    const height = 2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * 180;
    const width = height * camera.aspect;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    camera.getWorldDirection(forward);
    backdrop.position.copy(camera.position).addScaledVector(forward, 180);
    backdrop.quaternion.copy(camera.quaternion);
    const scaleX = Math.max(width * 1.16, height * 0.76);
    const scaleY = Math.max(height * 1.16, scaleX * 0.82);
    backdrop.scale.set(scaleX, scaleY, 1);
    backdrop.position.addScaledVector(
      right,
      -height * (forward.x * 0.42 + camera.position.x * 0.003),
    );
    // Keep the sunrise just above the road when the aspect ratio changes.
    const offset = (0.15 - forward.y) * 0.46 - 0.005;
    backdrop.position.addScaledVector(up, height * offset - (scaleY - height * 1.16) * 0.17);

    // Keep the same balloons in the valley while the runner climbs past them.
    for (const [i, balloon] of fleet.entries()) {
      const phase = (distance / 340 + i / fleet.length) % 1;
      const depth = 155 - 133 * phase;
      const side = i % 2 === 0 ? -1 : 1;
      const visibility =
        T.MathUtils.smoothstep(phase, 0, 0.16) * (1 - T.MathUtils.smoothstep(phase, 0.88, 1));
      const altitude = 0.42 - 0.31 * phase + 0.065 * Math.sin(i * 13 + 1.9);
      balloon.position.set(
        side * (13 + i * 2.5) + Math.sin(time * 0.21 + i) * 1.7,
        camera.position.y + altitude * depth + Math.cos(time * 0.51 + i) * 0.6,
        camera.position.z - depth,
      );
      balloon.scale.setScalar((i % 3 === 1 ? 4.1 : 3.3) * visibility);
      balloon.rotation.z = Math.sin(time * 0.56 + i) * 0.05;
      balloon.rotation.y = time * 0.055 + i;
    }
  }
  return {
    update,
    dispose() {
      probeMap.dispose();
      painting.dispose();
      backdrop.geometry.dispose();
      backdrop.material.dispose();
      envelopes.forEach((geometry) => geometry.dispose());
      silk.dispose();
    },
  };
}
