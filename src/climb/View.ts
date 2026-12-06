import * as T from 'three';
import { ground, incline, makeCanyon } from './Canyon';
import { makeCourier, makeProps } from './Models';
import { DROP_SPECS, SUMMIT, type FallingProp, type Impact, type RunFrame } from './Run';

const ring = new T.RingGeometry(0.81, 1, 40);
const markerFill = new T.CircleGeometry(0.82, 40);
const dot = new T.IcosahedronGeometry(1, 0);
const particleCount = 112;
const look = new T.Vector3();
const projection = new T.Vector3();
const desired = new T.Vector3();

interface PropView {
  mesh: T.Group;
  marker: T.Group;
  label?: HTMLElement;
  flame?: T.Group;
  wheels: T.Object3D[];
}
interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size: number;
  color: number;
}

export class ClimbView {
  readonly canvas: HTMLCanvasElement;
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(46, 1, 0.08, 230);
  private readonly renderer: T.WebGLRenderer;
  private readonly course: ReturnType<typeof makeCanyon>;
  private readonly courier: ReturnType<typeof makeCourier>;
  private readonly propModels: ReturnType<typeof makeProps>;
  private readonly propViews = new Map<number, PropView>();
  private readonly lights: T.DirectionalLight;
  private readonly sparks: T.InstancedMesh;
  private readonly shadow: T.Mesh;
  private readonly glowTexture: T.CanvasTexture;
  private readonly flameLight = new T.PointLight(0xff6327, 0, 14, 1.8);
  private readonly pose = { x: 0, distance: 0, height: 0, speed: 0, side: 0 };
  private readonly particles: Spark[] = [];
  private readonly particleTransform = new T.Object3D();
  private readonly wind: T.Points;
  private readonly windPositions = new Float32Array(116 * 3);
  private readonly palette = new T.Color();
  private readonly observer: ResizeObserver;
  private width = 0;
  private height = 0;
  private shake = 0;
  private time = 0;
  private stride = 0;
  private lastX = 0;
  private lastDistance = 0;
  private slowFrames = 0;
  private lowQuality = false;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(
    private readonly host: HTMLElement,
    private readonly labels: HTMLElement,
  ) {
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    const compact = matchMedia('(pointer: coarse)').matches;
    this.renderer.shadowMap.enabled = !compact;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-label', '3D summit obstacle course');
    this.host.replaceChildren(this.canvas);

    this.course = makeCanyon(this.scene);
    this.courier = makeCourier();
    this.scene.add(this.courier.root);
    this.propModels = makeProps();
    this.scene.add(new T.HemisphereLight(0xffede6, 0x769ac4, 2.0));
    this.lights = new T.DirectionalLight(0xffdd9e, 3.1);
    this.lights.castShadow = !compact;
    this.lights.shadow.mapSize.set(1536, 1536);
    this.lights.shadow.bias = -0.00036;
    this.lights.shadow.normalBias = 0.033;
    Object.assign(this.lights.shadow.camera, {
      left: -17,
      right: 17,
      top: 24,
      bottom: -22,
      near: 1,
      far: 66,
    });
    this.lights.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.lights, this.lights.target);
    const fill = new T.DirectionalLight(0x63bfff, 0.85);
    fill.position.set(12, 15, 9);
    this.scene.add(fill);

    const blot = document.createElement('canvas');
    blot.width = blot.height = 64;
    const ctx = blot.getContext('2d')!;
    const soft = ctx.createRadialGradient(32, 32, 5, 32, 32, 31);
    soft.addColorStop(0, '#171327a5');
    soft.addColorStop(0.45, '#17132761');
    soft.addColorStop(1, '#17132700');
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, 64, 64);
    this.shadow = new T.Mesh(
      new T.PlaneGeometry(2.58, 1.75),
      new T.MeshBasicMaterial({
        map: new T.CanvasTexture(blot),
        transparent: true,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = incline - Math.PI / 2;
    this.scene.add(this.shadow);

    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = glowCanvas.height = 64;
    const glowPainter = glowCanvas.getContext('2d')!;
    const luminous = glowPainter.createRadialGradient(32, 32, 0, 32, 32, 32);
    luminous.addColorStop(0, '#ffffffff');
    luminous.addColorStop(0.3, '#ffffffc8');
    luminous.addColorStop(0.7, '#ffffff49');
    luminous.addColorStop(1, '#ffffff00');
    glowPainter.fillStyle = luminous;
    glowPainter.fillRect(0, 0, 64, 64);
    this.glowTexture = new T.CanvasTexture(glowCanvas);
    this.scene.add(this.flameLight);

    this.sparks = new T.InstancedMesh(
      dot,
      new T.MeshBasicMaterial({ color: 0xffffff }),
      particleCount,
    );
    this.sparks.frustumCulled = false;
    this.sparks.count = 0;
    this.scene.add(this.sparks);
    const windGeometry = new T.BufferGeometry();
    for (let i = 0; i < this.windPositions.length; i += 3) {
      this.windPositions[i] = (Math.random() - 0.5) * 76;
      this.windPositions[i + 1] = Math.random() * 27 - 7;
      this.windPositions[i + 2] = Math.random() * 100 - 88;
    }
    windGeometry.setAttribute('position', new T.BufferAttribute(this.windPositions, 3));
    this.wind = new T.Points(
      windGeometry,
      new T.PointsMaterial({
        color: 0xf7cfa3,
        size: 0.095,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
      }),
    );
    this.wind.frustumCulled = false;
    this.scene.add(this.wind);
    this.camera.position.set(0, 4.2, 8.3);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  private resize() {
    this.width = this.host.clientWidth;
    this.height = this.host.clientHeight;
    if (this.width === 0 || this.height === 0) return;
    this.camera.aspect = this.width / this.height;
    this.camera.fov = this.camera.aspect < 0.85 ? 55 : 50;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height, false);
  }

  private addProp(prop: FallingProp) {
    const mesh = this.propModels[prop.kind].clone(true);
    const marker = new T.Group();
    const color = prop.kind === 'meteor' ? 0xff4a57 : 0xffac45;
    const radius = DROP_SPECS[prop.kind].width;
    const edge = new T.Mesh(
      ring,
      new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: true, depthWrite: false }),
    );
    const fill = new T.Mesh(
      markerFill,
      new T.MeshBasicMaterial({
        color,
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    );
    edge.scale.setScalar(radius + 0.42);
    fill.scale.setScalar(radius + 0.42);
    marker.add(edge, fill);
    marker.rotation.x = incline - Math.PI / 2;
    this.scene.add(mesh, marker);
    const wheels: T.Object3D[] = [];
    mesh.traverse((object) => {
      if (object.name === 'wheel') wheels.push(object);
    });
    const view: PropView = { mesh, marker, wheels };
    if (prop.kind === 'meteor') {
      const flame = new T.Group();
      for (const [index, color] of [0xff8c2b, 0xff4425, 0xffbd46, 0xffd48e].entries()) {
        const spark = new T.Sprite(
          new T.SpriteMaterial({
            color,
            map: this.glowTexture,
            transparent: true,
            depthWrite: false,
            blending: T.AdditiveBlending,
            opacity: index === 0 ? 0.62 : 0.5,
          }),
        );
        spark.position.set(((index % 2) - 0.5) * 0.21, index * 0.65, -index * 0.07);
        spark.scale.set(3.0 - index * 0.54, 2.65 - index * 0.25, 1);
        flame.add(spark);
      }
      view.flame = flame;
      this.scene.add(flame);
    }
    if (prop.source) {
      const label = document.createElement('span');
      label.className = 'prop-label';
      const badge = document.createElement('b');
      badge.textContent = Array.from(prop.source.name)[0] || '★';
      if (prop.source.avatar) {
        const photo = document.createElement('img');
        photo.alt = '';
        photo.referrerPolicy = 'no-referrer';
        photo.onerror = () => photo.remove();
        photo.src = prop.source.avatar;
        badge.append(photo);
      }
      const name = document.createElement('span');
      name.textContent = prop.source.name;
      label.append(badge, name);
      label.hidden = true;
      this.labels.append(label);
      view.label = label;
    }
    this.propViews.set(prop.id, view);
    return view;
  }

  private removeProp(view: PropView) {
    this.scene.remove(view.mesh, view.marker);
    view.marker.children.forEach((mesh) => ((mesh as T.Mesh).material as T.Material).dispose());
    if (view.flame) {
      this.scene.remove(view.flame);
      view.flame.children.forEach((sprite) => (sprite as T.Sprite).material.dispose());
    }
    view.label?.remove();
  }

  private renderProps(run: RunFrame, alpha: number) {
    const activeIds = new Set<number>();
    this.flameLight.intensity = 0;
    for (const prop of run.props) {
      activeIds.add(prop.id);
      const view = this.propViews.get(prop.id) ?? this.addProp(prop);
      const x = T.MathUtils.lerp(prop.previous.x, prop.x, alpha);
      const distance = T.MathUtils.lerp(prop.previous.distance, prop.distance, alpha);
      const altitude = T.MathUtils.lerp(prop.previous.height, prop.height, alpha);
      const base = ground(distance);
      const height = altitude + DROP_SPECS[prop.kind].height / 2;
      const angle = T.MathUtils.lerp(prop.previous.angle, prop.angle, alpha);
      view.mesh.position.set(x, base + height, -distance);
      if (view.wheels.length) {
        const landingTilt = Math.min(1, altitude / 4);
        view.mesh.rotation.set(
          incline + landingTilt * 0.39,
          Math.PI + prop.trackShift * 0.6,
          landingTilt * 0.3,
        );
        for (const wheel of view.wheels) wheel.rotation.x = -angle * 3.3;
      } else {
        view.mesh.rotation.set(angle, angle * 0.21, Math.sin(angle * 0.74) * 0.22);
      }
      if (view.flame) {
        view.flame.position.copy(view.mesh.position);
        const stretch = 0.93 + Math.sin(this.time * 19) * 0.13;
        view.flame.scale.set(1, altitude > 0 ? stretch : 0.57, 1);
        if (Math.abs(distance - run.runner.distance) < 15) {
          this.flameLight.position.copy(view.mesh.position);
          this.flameLight.intensity = 20 * stretch;
        }
      }
      view.marker.visible = true;
      if (view.marker.visible) {
        view.marker.position.set(x, base + 0.048, -distance);
        const airborne = altitude > 0;
        view.marker.children[0].visible = airborne;
        const fill = (view.marker.children[1] as T.Mesh).material as T.MeshBasicMaterial;
        fill.color.setHex(airborne ? (prop.kind === 'meteor' ? 0xff4a57 : 0xffac45) : 0x231d2a);
        fill.opacity = airborne ? 0.22 : 0.28;
        view.marker.scale.setScalar(airborne ? 1 + Math.min(altitude, 8) * 0.07 : 0.88);
        const throb = this.reducedMotion ? 0.2 : 0.23 * Math.sin(this.time * 11);
        const mat = (view.marker.children[0] as T.Mesh).material as T.MeshBasicMaterial;
        mat.opacity = 0.74 + throb;
      }
      if (!view.label) continue;
      projection
        .set(x, base + height + DROP_SPECS[prop.kind].height / 2 + 0.18, -distance)
        .project(this.camera);
      const canSee =
        projection.z < 1 &&
        projection.z > 0 &&
        Math.abs(projection.x) < 0.91 &&
        projection.y < 0.98 &&
        projection.y > -0.94 &&
        prop.distance < run.runner.distance + 24;
      view.label.hidden = !canSee;
      if (canSee) {
        const left = (projection.x * 0.5 + 0.5) * this.width;
        const top = (0.5 - projection.y * 0.5) * this.height;
        view.label.style.transform = `translate(${left}px, ${top}px) translate(-50%, -100%)`;
      }
    }
    for (const [id, view] of this.propViews) {
      if (activeIds.has(id)) continue;
      this.removeProp(view);
      this.propViews.delete(id);
    }
  }

  private addSparks(impact: Impact, count: number, dust = false) {
    for (let i = 0; i < count && this.particles.length < particleCount; i++) {
      const t = Math.random() * Math.PI * 2;
      const speed = (0.75 + Math.random() * 4.4) * (dust ? 0.34 : impact.strength + 0.62);
      this.particles.push({
        x: impact.x,
        y: ground(impact.distance) + 0.12,
        z: -impact.distance,
        vx: Math.cos(t) * speed,
        vy: 1.4 + Math.random() * speed * 0.86,
        vz: Math.sin(t) * speed + (dust ? 1.8 : 0),
        life: 0.26 + Math.random() * 0.53,
        size: dust ? 0.083 : 0.056 + Math.random() * 0.1,
        color: dust ? 0xe8bd9d : [0xff682c, 0xffa142, 0xffdc89][i % 3],
      });
    }
  }

  private renderSparks(dt: number) {
    let index = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt * 1.22;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= dt * 6.3;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      this.particleTransform.position.set(p.x, p.y, p.z);
      this.particleTransform.scale.setScalar(p.size * Math.min(1, p.life * 7));
      this.particleTransform.updateMatrix();
      this.sparks.setMatrixAt(index, this.particleTransform.matrix);
      this.sparks.setColorAt(index++, this.palette.set(p.color));
    }
    this.sparks.count = index;
    this.sparks.instanceMatrix.needsUpdate = true;
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
  }

  draw(run: RunFrame, previous: RunFrame['runner'], alpha: number, dt: number) {
    if (this.time > 0.8 && !this.lowQuality && !document.hidden) {
      this.slowFrames = dt > 0.038 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
      if (this.slowFrames >= 12) {
        this.lowQuality = true;
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 0.9));
        this.renderer.shadowMap.enabled = false;
        this.lights.castShadow = false;
      }
    }
    this.time += dt;
    const runner = this.pose;
    runner.x = T.MathUtils.lerp(previous.x, run.runner.x, alpha);
    runner.distance = T.MathUtils.lerp(previous.distance, run.runner.distance, alpha);
    runner.height = T.MathUtils.lerp(previous.height, run.runner.height, alpha);
    runner.speed = T.MathUtils.lerp(previous.speed, run.runner.speed, alpha);
    runner.side = T.MathUtils.lerp(previous.side, run.runner.side, alpha);
    const narrow = this.camera.aspect < 0.85;
    const distance = runner.distance;
    const y = ground(distance);
    const running = Math.min(1, (Math.abs(runner.speed) + Math.abs(runner.side) * 0.6) / 6.3);
    const travel = Math.hypot(distance - this.lastDistance, runner.x - this.lastX);
    this.lastX = runner.x;
    const lastStep = Math.floor(this.stride / Math.PI);
    if (!run.falling && !run.stun && runner.height < 0.12 && travel < 1)
      this.stride += travel * 4.1;
    const jump = runner.height > 0.12;
    const { root, body, head, eyes, ears, arms, legs, knees, boots, tail } = this.courier;
    root.position.set(runner.x, y + runner.height, -distance);
    root.rotation.y = T.MathUtils.damp(
      root.rotation.y,
      run.elapsed === 0 || run.result === 'win' ? Math.PI * 0.83 : -runner.side * 0.105,
      9,
      dt,
    );
    const bob = jump
      ? 0
      : 0.023 * Math.sin(this.time * 3) + Math.abs(Math.sin(this.stride)) * 0.1 * running;
    body.position.y = T.MathUtils.damp(body.position.y, bob, 28, dt);
    body.rotation.x = T.MathUtils.damp(
      body.rotation.x,
      run.stun ? 0.33 : run.falling ? 0.22 : -0.04 - running * 0.13,
      13,
      dt,
    );
    root.rotation.z = T.MathUtils.damp(
      root.rotation.z,
      run.falling ? -Math.sign(runner.side) * (1 - run.falling / 0.92) * 3.8 : -runner.side * 0.065,
      17,
      dt,
    );
    body.scale.y = T.MathUtils.damp(body.scale.y, run.stun > 0.46 ? 0.9 : 1, 19, dt);
    head.rotation.x = -body.rotation.x * 0.47;
    head.rotation.y = Math.sin(this.time * 1.5) * (1 - running) * 0.12;
    const blink = Math.min(1, ((this.time + 0.8) % 4.3) / 0.19);
    for (const eye of eyes) eye.scale.y = 1 - 0.94 * Math.sin(blink * Math.PI);
    for (const [index, limb] of legs.entries()) {
      const phase = this.stride + index * Math.PI;
      const cycle = Math.cos(phase);
      const swing = Math.max(0, -Math.sin(phase));
      const forward = jump ? (index ? -0.17 : 0.24) : cycle * running * 0.24;
      const lift = jump ? (index ? 0.1 : 0.23) : swing * swing * 0.2 * running;
      // Solve hip and knee together so the stance boot follows the inclined deck.
      const ankleDrop = 0.65 - 0.065 - forward * Math.tan(incline) - lift;
      const bend = Math.acos(Math.min(1, Math.hypot(ankleDrop, forward) / 0.62));
      limb.rotation.x = T.MathUtils.damp(
        limb.rotation.x,
        Math.atan2(forward, ankleDrop) + bend,
        36,
        dt,
      );
      knees[index].rotation.x = T.MathUtils.damp(knees[index].rotation.x, -2 * bend, 36, dt);
      boots[index].rotation.x =
        incline - limb.rotation.x - knees[index].rotation.x + swing * running * 0.27;
      arms[index].rotation.x = T.MathUtils.damp(
        arms[index].rotation.x,
        jump ? -0.87 : -cycle * 0.76 * running,
        26,
        dt,
      );
      ears[index].rotation.x =
        Math.sin(this.stride + index) * running * 0.14 +
        Math.sin(this.time * 2.1 + index) * (1 - running) * 0.045 +
        running * 0.19;
    }
    tail.rotation.y = Math.sin(this.time * (3 + running * 12)) * (0.21 + running * 0.35);
    this.shadow.position.set(runner.x, y + 0.025, -distance + 0.03);
    this.shadow.visible = !run.falling;
    this.shadow.scale.setScalar(Math.max(0.51, 1 - runner.height * 0.22));
    for (const impact of run.impacts) {
      const close = Math.abs(impact.distance - distance) < 14;
      this.addSparks(impact, close ? 14 : 6);
      if (close && !this.reducedMotion)
        this.shake = Math.min(0.32, this.shake + impact.strength * 0.17);
    }
    const step = Math.floor(this.stride / Math.PI);
    if (step !== lastStep && running > 0.45 && !jump && !run.falling) {
      this.addSparks(
        {
          x: runner.x + (step % 2 ? 0.25 : -0.25),
          distance: distance + 0.2,
          strength: 0.23,
          kind: 'barrel',
        },
        3,
        true,
      );
    }
    this.shake = Math.max(0, this.shake - dt * 0.88);
    desired.set(
      runner.x * (narrow ? 0.81 : 0.45),
      y + (narrow ? 3.7 : 4.22),
      -distance + (narrow ? 8.25 : 8.95),
    );
    if (Math.abs(this.lastDistance - distance) > 12) this.camera.position.copy(desired);
    else this.camera.position.lerp(desired, 1 - Math.exp(-dt * 7.8));
    this.lastDistance = distance;
    look.set(
      runner.x * 0.35 + Math.sin(this.time * 57) * this.shake,
      y + 3.02 + this.shake * Math.sin(this.time * 65),
      -distance - 5.8,
    );
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
    this.course.sky.position.copy(this.camera.position);
    this.wind.position.set(Math.sin(this.time * 0.25) * 3.4, y * 0.72, -distance * 0.88);
    this.course.finish.scale.setScalar(1 + Math.sin(this.time * 3.2) * 0.08);
    this.course.summit.visible = distance < SUMMIT + 5;
    this.lights.position.set(-16, y + 24, -distance - 19);
    this.lights.target.position.set(0, y + 1.6, -distance - 5.5);
    this.renderProps(run, alpha);
    this.renderSparks(dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.observer.disconnect();
    for (const view of this.propViews.values()) this.removeProp(view);
    this.glowTexture.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
