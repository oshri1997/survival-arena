import * as T from 'three';
import { HALF_TRACK, SUMMIT } from './Run';

export const SLOPE = 0.39;
export const ground = (distance: number) => distance * SLOPE;
export const incline = Math.atan(SLOPE);

const unit = new T.BoxGeometry(1, 1, 1);

function panelTexture() {
  const canvas = document.createElement('canvas');
  // A single reusable plate with a bevel, grip grooves and inset corner hardware.
  canvas.width = 512;
  canvas.height = 704;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#263959';
  g.fillRect(0, 0, 512, 704);
  const alloy = g.createLinearGradient(0, 0, 512, 0);
  alloy.addColorStop(0, '#9baecf');
  alloy.addColorStop(0.14, '#aab9d4');
  alloy.addColorStop(0.42, '#b5c5db');
  alloy.addColorStop(0.91, '#a6b4ce');
  alloy.addColorStop(1, '#97a9ca');
  g.fillStyle = alloy;
  g.beginPath();
  g.roundRect(3, 4, 506, 695, 13);
  g.fill();
  g.strokeStyle = '#e4ebfb';
  g.lineWidth = 2;
  g.stroke();
  for (let row = 0; row < 110; row++) {
    const y = 24 + row * 6;
    g.fillStyle = '#29395821';
    g.fillRect(42, y, 428, 1);
    g.fillStyle = '#ffffff24';
    g.fillRect(42, y + 1, 428, 1);
  }
  for (const x of [0, 512]) {
    g.save();
    g.translate(x, 0);
    if (x) g.scale(-1, 1);
    g.fillStyle = '#414f72';
    g.fillRect(26, 64, 3, 576);
    g.fillStyle = '#eff4ff95';
    g.fillRect(29, 64, 2, 576);
    for (const y of [0, 704]) {
      g.save();
      g.translate(0, y);
      if (y) g.scale(1, -1);
      g.scale(0.76, 0.78);
      g.fillStyle = '#25385e';
      g.beginPath();
      g.moveTo(8, 8);
      g.lineTo(106, 8);
      g.lineTo(84, 27);
      g.lineTo(46, 27);
      g.lineTo(16, 57);
      g.lineTo(8, 57);
      g.closePath();
      g.fill();
      g.fillStyle = '#88d5eb';
      g.fillRect(44, 13, 36, 5);
      g.fillStyle = '#a4b5ce';
      g.beginPath();
      g.arc(23, 22, 8, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#394767';
      g.fillRect(18, 20, 10, 4);
      g.restore();
    }
    g.restore();
  }
  for (let i = 0; i < 720; i++) {
    const x = 37 + ((i * 137) % 435);
    const y = 30 + ((i * i * 17 + i * 43) % 644);
    g.fillStyle = i % 3 ? '#22335422' : '#ffffff66';
    g.fillRect(x, y, 1 + (i % 10), i % 7 ? 1 : 2);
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
  scene.fog = new T.FogExp2(0xffd7b8, 0.011);
  const tint = [0x7ea2da, 0x85abe0, 0x7ea4d7].map(
    (color) =>
      new T.MeshStandardMaterial({
        color,
        map: panelTextureShared(),
        roughness: 0.48,
        metalness: 0.21,
        bumpMap: panelTextureShared(),
        bumpScale: 0.012,
      }),
  );
  const dark = surface(0x132648);
  const steel = surface(0x365987, 0.52, 0.26);
  const stripe = surface(0xff7819);
  const pale = surface(0xffe2a1);
  const neon = radiant(0xff7211, 0.84);
  const teal = radiant(0x26ddff, 1.4);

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
      put(side * 1.705, 0.002, z, 0.06, 0.025, 1.42, pale);
      put(side * 4.73, 0.015, z, 0.29, 0.035, interval * 1.069, stripe);
      put(side * 5.1, 0.25, z, 0.22, 0.2, interval * 1.069, dark);
      put(side * 5.08, 0.37, z, 0.145, 0.045, interval * 1.069, teal);
      put(side * (HALF_TRACK + 0.085), 0.075, z, 0.32, 0.29, interval * 1.069, steel);
      put(side * (HALF_TRACK - 0.255), 0.0, z, 0.105, 0.032, interval * 1.069, stripe);
      put(side * (HALF_TRACK - 0.095), 0.25, z, 0.18, 0.07, 0.98, neon);
      if (i % 2 === 0) {
        const beam = put(side * 4.8, -1.23, z, 0.3, 1.77, 0.38, dark, false);
        beam.rotation.z = side * 0.34;
      }
    }
  }
  for (let z = 0; z < repeatLength; z += 32) {
    const put = row(z);
    for (const x of [-3.41, 0, 3.41]) {
      const left = put(x - 0.245, 0.045, z + 0.8, 0.175, 0.025, 0.81, neon);
      const right = put(x + 0.245, 0.045, z + 0.8, 0.175, 0.025, 0.81, neon);
      left.rotation.y = -0.74;
      right.rotation.y = 0.74;
    }
  }

  for (let z = 13.5; z < repeatLength; z += 18) {
    const put = row(z);
    for (const side of [-1, 1]) {
      const x = side * 5.06;
      put(x, 0.55, z, 0.39, 1.1, 0.63, dark, false);
      put(x, 1.1, z, 0.46, 0.18, 0.71, neon, false);
      put(x, 0.76, z - 0.325, 0.22, 0.38, 0.052, teal, false);
      put(x, 0.47, z, 0.43, 0.09, 0.68, stripe, false);
      put(x, 1.22, z, 0.5, 0.085, 0.76, steel, false);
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
  const lines = new T.InstancedMesh(unit, pale, lineCount);
  const finishLine = new T.Mesh(unit, neon);
  for (let i = 0; i <= lineCount; i++) {
    const z = i === lineCount ? SUMMIT : 32 * i;
    finishLine.position.set(0, ground(z) + 0.014, -z);
    finishLine.rotation.x = incline;
    finishLine.scale.set(9.4, 0.026, 0.075);
    finishLine.updateMatrix();
    if (i < lineCount) lines.setMatrixAt(i, finishLine.matrix);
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
  const banner = new T.Group();
  summit.add(banner);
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
  banner.add(segment(9.03, 0.95, 1.01, 0, 4.35, 0, material));
  banner.add(segment(9.03, 0.085, 0.46, 0, 4.8, 0.41, neon));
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
  banner.add(sign);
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

  return { banner, finish, positionRoad };
}

let sharedTexture: T.CanvasTexture | undefined;
function panelTextureShared() {
  sharedTexture ??= panelTexture();
  return sharedTexture;
}
