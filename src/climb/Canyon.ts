import * as T from 'three';
import { HALF_TRACK, SUMMIT } from './Run';

export const SLOPE = 0.39;
export const ground = (distance: number) => distance * SLOPE;
export const incline = Math.atan(SLOPE);

const sunrise = new T.Vector3(-0.3, 0.56, -0.8).normalize();
const rockGeometry = new T.DodecahedronGeometry(1, 0);
const unit = new T.BoxGeometry(1, 1, 1);

function makeSky(scene: T.Scene) {
  const sky = new T.Mesh(
    new T.SphereGeometry(225, 24, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { sunDirection: { value: sunrise } },
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 sunDirection;
        varying vec3 vDirection;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), u.x),
                     mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);
        }
        void main() {
          vec3 direction = normalize(vDirection);
          float height = direction.y;
          vec3 color = mix(vec3(0.96, 0.56, 0.37), vec3(0.17, 0.35, 0.61), smoothstep(-0.24, 0.17, height));
          color = mix(color, vec3(0.058, 0.125, 0.29), smoothstep(0.10, 0.79, height));
          float sun = max(0.0, dot(direction, sunDirection));
          vec2 clouds = vec2(direction.x * 14.0 + direction.z * 5.0, height * 34.0);
          float vapour = noise(clouds) * 0.64 + noise(clouds * 2.2 + 6.0) * 0.36;
          float cloudLayer = smoothstep(0.48, 0.78, vapour)
            * smoothstep(-0.05, 0.09, height) * (1.0 - smoothstep(0.36, 0.67, height));
          color = mix(color, vec3(0.59, 0.48, 0.46) + pow(sun, 4.0) * vec3(0.56, 0.29, 0.12), cloudLayer * 0.58);
          color += vec3(1.0, 0.50, 0.2) * (0.28 * pow(sun, 12.0) + 2.0 * smoothstep(0.997, 0.9994, sun));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  sky.renderOrder = -3;
  scene.add(sky);
  return sky;
}

function panelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#a7adba';
  g.fillRect(0, 0, 256, 256);
  for (let y = 4; y < 251; y += 4) {
    g.fillStyle = y % 12 === 0 ? '#959ca9' : '#b1b6c1';
    g.fillRect(8, y, 240, 1);
  }
  const sheen = g.createLinearGradient(0, 0, 256, 256);
  sheen.addColorStop(0, '#f5e9ce35');
  sheen.addColorStop(0.47, '#ffffff00');
  sheen.addColorStop(1, '#252c4055');
  g.fillStyle = sheen;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 210; i++) {
    const x = 10 + ((i * 103) % 236);
    const y = 10 + ((i * i * 17 + i * 37) % 236);
    g.fillStyle = i % 3 ? '#242d3741' : '#fff4da45';
    g.fillRect(x, y, 1 + (i % 6), i % 4 ? 1 : 2);
  }
  g.strokeStyle = '#505968';
  g.lineWidth = 2;
  g.strokeRect(3, 3, 250, 250);
  g.strokeStyle = '#c3ced2';
  g.strokeRect(7, 7, 242, 242);
  g.fillStyle = '#576274';
  for (const xy of [14, 242]) {
    for (const x of [14, 70, 126, 182, 242]) {
      g.beginPath();
      g.arc(x, xy, 2.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#c3cbd7';
      g.fillRect(x - 1.2, xy - 1.75, 2.5, 0.8);
      g.fillStyle = '#576274';
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function surface(color: number, roughness = 0.78, metalness = 0.08) {
  return new T.MeshStandardMaterial({ color, roughness, metalness });
}
function radiant(color: number, emissiveIntensity: number) {
  return new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity, roughness: 0.54 });
}

// Submit static course assets once during startup so the first approach to a
// reused section or the summit gate never has to initialize its GPU resources.
function warmMesh(mesh: T.Mesh) {
  mesh.frustumCulled = false;
  mesh.onAfterRender = () => {
    mesh.frustumCulled = true;
    mesh.onAfterRender = T.Object3D.prototype.onAfterRender;
  };
}

export function makeCanyon(scene: T.Scene) {
  const sky = makeSky(scene);
  scene.fog = new T.FogExp2(0xb29bac, 0.0082);
  const tint = [0x657a91, 0x667894, 0x536984, 0x6b8097, 0x5e708c].map(
    (color) =>
      new T.MeshStandardMaterial({
        color,
        map: panelTextureShared(),
        roughness: 0.58,
        metalness: 0.3,
        bumpMap: panelTextureShared(),
        bumpScale: 0.023,
      }),
  );
  const dark = surface(0x39415b);
  const steel = surface(0x52637b, 0.52, 0.26);
  const stripe = surface(0xffad45);
  const pale = surface(0xffe3a9);
  const neon = radiant(0xffa04b, 0.65);
  const teal = radiant(0x72e8db, 0.28);

  // Two 144 m sections cover the full repeating pattern of plates, posts and arrows.
  // Placed copies share GPU buffers, including the shortened section at the summit.
  const sectionLength = 144;
  const repeatLength = 2 * sectionLength;
  const deckOverrun = 12;
  type Piece = { mesh: T.Mesh; cutoff: number };
  const chunks = new Map<number, Map<T.Material, Piece[]>>();
  function row(anchor: number, overrun = 0) {
    const index = Math.floor(anchor / sectionLength);
    const batches = chunks.get(index) ?? new Map<T.Material, Piece[]>();
    chunks.set(index, batches);
    return (
      x: number,
      y: number,
      distance: number,
      w: number,
      h: number,
      length: number,
      material: T.Material,
      slope = true,
    ) => {
      const mesh = new T.Mesh(unit, material);
      mesh.position.set(x, ground(distance) + y, -distance);
      mesh.scale.set(w, h, length);
      mesh.rotation.x = slope ? incline : 0;
      mesh.receiveShadow = true;
      const batch = batches.get(material) ?? [];
      batch.push({ mesh, cutoff: anchor - overrun });
      batches.set(material, batch);
      return mesh;
    };
  }
  const interval = 4.5;
  for (let z = -9, i = 0; z < repeatLength; z += interval, i++) {
    const put = row(z, deckOverrun);
    put(0, -0.61, z, 10.64, 0.74, interval * 1.081, dark);
    for (let lane = -1; lane <= 1; lane++) {
      put(lane * 3.41, -0.123, z, 3.39, 0.2, interval * 1.071, tint[(i + lane + 2) % tint.length]);
    }
    for (const side of [-1, 1]) {
      // Recessed shoulder drains give the eye a steady reference for uphill speed.
      put(side * 4.33, 0.001, z, 0.34, 0.024, 2.9, dark);
      for (let slot = -2; slot <= 2; slot++) {
        put(side * 4.33, 0.023, z + slot * 0.49, 0.32, 0.024, 0.09, steel);
      }
      put(side * 1.705, 0.002, z, 0.075, 0.025, 1.45, pale);
      put(side * (HALF_TRACK + 0.085), 0.075, z, 0.32, 0.29, interval * 1.069, steel);
      put(side * (HALF_TRACK - 0.255), 0.0, z, 0.105, 0.032, interval * 1.069, stripe);
      put(side * (HALF_TRACK - 0.095), 0.25, z, 0.1, 0.068, 0.69, i % 2 ? neon : teal);
      if (i % 2 === 0) {
        const beam = put(side * 4.8, -1.23, z, 0.3, 1.77, 0.38, dark, false);
        beam.rotation.z = side * 0.34;
      }
    }
  }
  for (let z = 0; z < repeatLength; z += 32) {
    const put = row(z);
    for (const x of [-2.3, 0, 2.3]) {
      const left = put(x - 0.245, 0.045, z + 0.8, 0.09, 0.025, 0.73, pale);
      const right = put(x + 0.245, 0.045, z + 0.8, 0.09, 0.025, 0.73, pale);
      left.rotation.y = -0.74;
      right.rotation.y = 0.74;
    }
  }

  for (let z = 13.5; z < repeatLength; z += 18) {
    const put = row(z);
    for (const side of [-1, 1]) {
      const x = side * 5.06;
      put(x, 0.44, z, 0.4, 0.88, 0.62, dark, false);
      put(x, 0.91, z, 0.46, 0.18, 0.71, side < 0 ? teal : neon, false);
      put(side * 5.3, -0.47, z, 0.35, 1.18, 1.0, steel, false);
      for (let i = 0; i < 4; i++) {
        const strut = put(side * 4.65, 0.005, z + i * 0.43, 0.64, 0.026, 0.1, stripe);
        strut.rotation.y = side * 0.52;
      }
    }
  }
  // Four sections cover 576 m. Reposition a slot only after its rear edge is
  // behind the camera, so its WebGL binding state is reused farther up the course.
  const slotCount = 4;
  const slots: { index: number; place: (index: number) => void }[] = [];
  for (const [section, batches] of chunks) {
    const templates = Array.from(batches, ([material, pieces]) => {
      pieces.sort((a, b) => a.cutoff - b.cutoff);
      const matrices = new T.InstancedBufferAttribute(new Float32Array(pieces.length * 16), 16);
      pieces.forEach(({ mesh }, i) => {
        mesh.updateMatrix();
        mesh.matrix.toArray(matrices.array, i * 16);
      });
      return { material, matrices, cutoffs: pieces.map((piece) => piece.cutoff) };
    });
    // The approach plates behind the starting line are stationary.
    for (const slot of section < 0 ? [section] : [section, section + 2]) {
      const group = new T.Group();
      scene.add(group);
      const batches = templates.map(({ material, matrices, cutoffs }) => {
        const mesh = new T.InstancedMesh(unit, material, 0);
        mesh.instanceMatrix = matrices;
        mesh.count = matrices.count;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        warmMesh(mesh);
        group.add(mesh);
        return { mesh, cutoffs };
      });
      if (section < 0) continue;
      const place = (index: number) => {
        const offset = (index - section) * sectionLength;
        group.visible = index * sectionLength < SUMMIT + deckOverrun;
        if (!group.visible) return;
        group.position.set(0, ground(offset), -offset);
        for (const { mesh, cutoffs } of batches) {
          const end =
            cutoffs[cutoffs.length - 1] + offset < SUMMIT
              ? -1
              : cutoffs.findIndex((cutoff) => cutoff + offset >= SUMMIT);
          mesh.count = end < 0 ? cutoffs.length : end;
        }
      };
      slots.push({ index: slot, place });
    }
  }
  let previousFirst = -1;
  function positionRoad(distance: number) {
    const first = Math.max(0, Math.floor((distance - 24) / sectionLength));
    if (first === previousFirst) return;
    previousFirst = first;
    for (const slot of slots) {
      slot.place(first + ((slot.index - (first % slotCount) + slotCount) % slotCount));
    }
  }
  positionRoad(0);

  const lineCount = Math.ceil(SUMMIT / 32);
  const lines = new T.InstancedMesh(unit, pale, lineCount - 1);
  const finishLine = new T.Mesh(unit, neon);
  for (let i = 0; i < lineCount; i++) {
    const z = 32 * i;
    finishLine.position.set(0, ground(z) + 0.014, -z);
    finishLine.rotation.x = incline;
    finishLine.scale.set(9.4, 0.026, 0.075);
    finishLine.updateMatrix();
    if (i < lineCount - 1) lines.setMatrixAt(i, finishLine.matrix);
  }
  lines.receiveShadow = finishLine.receiveShadow = true;
  warmMesh(finishLine);
  scene.add(lines, finishLine);

  const material = surface(0x1d3449, 0.45, 0.37);
  const summit = new T.Group();
  const top = new T.Group();
  top.position.set(0, ground(SUMMIT), -SUMMIT);
  scene.add(top);
  top.add(summit);
  const segment = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: T.Material,
  ) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    summit.add(mesh);
    return mesh;
  };
  for (const sign of [-1, 1]) {
    segment(1.13, 4.5, 1.15, sign * 4.8, 2.1, 0, material).rotation.z = sign * 0.15;
    segment(0.27, 3.55, 0.26, sign * 4.67, 2.21, 0.65, neon).rotation.z = sign * 0.15;
    segment(0.88, 0.4, 1.8, sign * 4.85, 0.25, 0.1, steel);
    segment(0.83, 0.38, 0.52, sign * 3.96, 4.58, 0.15, neon);
  }
  segment(9.03, 0.95, 1.01, 0, 4.35, 0, material);
  segment(9.03, 0.085, 0.46, 0, 4.8, 0.41, neon);
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 512;
  signCanvas.height = 112;
  const signContext = signCanvas.getContext('2d')!;
  signContext.fillStyle = '#122335';
  signContext.fillRect(0, 0, 512, 112);
  signContext.font = 'bold 71px Arial';
  signContext.textAlign = 'center';
  signContext.textBaseline = 'middle';
  signContext.fillStyle = '#fff0c5';
  signContext.fillText('SUMMIT', 256, 58);
  const signTex = new T.CanvasTexture(signCanvas);
  signTex.colorSpace = T.SRGBColorSpace;
  const sign = new T.Mesh(
    new T.PlaneGeometry(6.17, 1.35),
    new T.MeshBasicMaterial({ map: signTex }),
  );
  sign.position.set(0, 4.33, 0.512);
  summit.add(sign);
  const finish = new T.Mesh(
    new T.RingGeometry(2.62, 2.74, 48),
    new T.MeshBasicMaterial({ color: 0xffcb72, side: T.DoubleSide }),
  );
  finish.rotation.x = incline - Math.PI / 2;
  finish.position.set(0, 0.037, 0);
  top.add(finish);
  top.traverse((object) => {
    if (object instanceof T.Mesh) warmMesh(object);
  });

  // Distant rock pillars use instancing so a full canyon takes a few draw calls.
  let seed = 19253;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pillarPalette = [0x8d4e5b, 0xa86055, 0xbd7c62, 0x6a536c];
  const formation = new T.InstancedMesh(rockGeometry, surface(0xffffff), Math.ceil(SUMMIT * 0.85));
  const transform = new T.Object3D();
  for (let i = 0; i < formation.count; i++) {
    const side = i % 2 ? 1 : -1;
    const z = random() * (SUMMIT + 80) - 32;
    const x = side * (12 + random() * 47);
    const height = 4 + random() ** 1.65 * 25 + (Math.abs(x) - 12) * 0.2;
    transform.position.set(x, ground(z) - 24 + random() * 8, -z);
    transform.scale.set(3 + random() * 8, height, 4 + random() * 8);
    transform.rotation.set((random() - 0.5) * 0.22, random() * Math.PI, (random() - 0.5) * 0.35);
    transform.updateMatrix();
    formation.setMatrixAt(i, transform.matrix);
    formation.setColorAt(i, new T.Color(pillarPalette[i % 4]));
  }
  scene.add(formation);
  const floor = new T.Mesh(new T.PlaneGeometry(480, 480), surface(0xe2a588));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -25, -55);
  floor.receiveShadow = true;
  scene.add(floor);
  return { sky, summit, finish, positionRoad };
}

let sharedTexture: T.CanvasTexture | undefined;
function panelTextureShared() {
  sharedTexture ??= panelTexture();
  return sharedTexture;
}
