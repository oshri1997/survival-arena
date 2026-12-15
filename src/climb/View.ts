import * as T from 'three';
import { alpineSky } from './AlpineSky';
import { ground, incline, makeCanyon } from './Canyon';
import { makeCourier, makeProps } from './Models';
import { disposeCourier, loadCourier } from './CourierAsset';
import { CourierMotion } from './Motion';
import { mixPose } from './LiveMotion';
import { DROP_SPECS, SUMMIT, type FallingProp, type Impact, type RunFrame } from './Run';

const ring = new T.RingGeometry(0.76, 1, 80);
const markerFill = new T.CircleGeometry(0.89, 64);
const dot = new T.IcosahedronGeometry(1, 0);
const particleCount = 112;
const look = new T.Vector3();
const projection = new T.Vector3();
const desired = new T.Vector3();
const aim = new T.Vector3();
interface PropView {
  mesh: T.Group;
  marker: T.Group;
  warning: T.Mesh<T.RingGeometry, T.ShaderMaterial>;
  footprint: T.Mesh<T.CircleGeometry, T.MeshBasicMaterial>;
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
  private readonly sky = alpineSky(this.scene);
  private readonly camera = new T.PerspectiveCamera(46, 1, 0.08, 230);
  private readonly renderer: T.WebGLRenderer;
  private readonly course: ReturnType<typeof makeCanyon>;
  private readonly motion: CourierMotion;
  private expedition?: T.Object3D;
  private disposed = false;
  private readonly propModels: ReturnType<typeof makeProps>;
  private readonly propViews = new Map<number, PropView>();
  private readonly lights: T.DirectionalLight;
  private readonly sparks: T.InstancedMesh;
  private readonly shadow: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;
  private readonly glowTexture: T.CanvasTexture;
  private readonly flameLight = new T.PointLight(0xff6327, 0, 14, 1.8);
  private readonly pose: RunFrame['runner'] = {
    x: 0,
    distance: 0,
    height: 0,
    speed: 0,
    side: 0,
    jumpSpeed: 0,
    windup: 0,
    landing: 0,
    tumble: 0,
  };
  private readonly particles: Spark[] = [];
  private readonly particleTransform = new T.Object3D();
  private readonly wind: T.Points<T.BufferGeometry, T.ShaderMaterial>;
  private readonly windPositions = new Float32Array(116 * 3);
  private readonly palette = new T.Color();
  private readonly observer: ResizeObserver;
  private width = 0;
  private height = 0;
  private shake = 0;
  private time = 0;
  private lastDistance = -Infinity;
  private slowFrames = 0;
  private lowQuality = false;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(
    private readonly host: HTMLElement,
    private readonly labels: HTMLElement,
  ) {
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });

    this.renderer.toneMapping = T.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.07;
    const compact = matchMedia('(pointer: coarse)').matches;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-label', '3D summit obstacle course');
    this.host.replaceChildren(this.canvas);

    this.course = makeCanyon(this.scene);
    const courier = makeCourier();
    this.motion = new CourierMotion(courier);
    courier.root.visible = false;
    this.scene.add(courier.root);
    void loadCourier()
      .then((model) => {
        if (this.disposed) {
          disposeCourier(model.root);
          return;
        }
        this.motion.replaceRig(model);
        this.scene.remove(courier.root);
        this.scene.add(model.root);
        this.expedition = model.root;
        this.canvas.dataset.courier = 'johnny';
      })
      .catch((error: unknown) => {
        if (this.disposed) return;
        courier.root.visible = true;
        console.warn('Johnny model could not be loaded:', error);
      });
    this.propModels = makeProps();
    this.scene.add(new T.HemisphereLight(0xe7f2ff, 0xb3b8ff, 1.52));
    this.lights = new T.DirectionalLight(0xffcf8c, 4.6);
    this.lights.castShadow = true;
    this.lights.shadow.mapSize.setScalar(compact ? 512 : 1024);
    this.lights.shadow.bias = -0.00045;
    this.lights.shadow.normalBias = 0.033;
    Object.assign(this.lights.shadow.camera, {
      left: -10,
      right: 10,
      top: 13,
      bottom: -13,
      near: 1,
      far: 66,
    });
    this.lights.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.lights, this.lights.target);
    const fill = new T.DirectionalLight(0xfff3e4, 1.75);
    fill.position.set(7, 4, 12);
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
      this.windPositions[i] = (Math.random() - 0.5) * 23;
      this.windPositions[i + 1] = Math.random() * 12;
      this.windPositions[i + 2] = Math.random() * 36;
    }
    windGeometry.setAttribute('position', new T.BufferAttribute(this.windPositions, 3));
    this.wind = new T.Points(
      windGeometry,
      new T.ShaderMaterial({
        uniforms: { time: { value: 0 }, distance: { value: 0 }, scale: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `
          uniform float time, distance, scale;
          varying float brightness;
          void main(){
            float depth=mod(position.z-distance,36.);
            float y=mod(position.y-time*.42,12.);
            float drift=sin(time*.71+position.z)*1.6;
            vec3 snow=vec3(position.x+drift,y+depth*.39,3.-depth);
            vec4 point=modelViewMatrix*vec4(snow,1.);
            gl_Position=projectionMatrix*point;
            gl_PointSize=clamp(scale/(.25-point.z),1.,9.);
            brightness=smoothstep(0.,3.,depth)*(1.-smoothstep(18.,36.,depth))*smoothstep(0.,1.,y)*(1.-smoothstep(10.,12.,y));
          }`,
        fragmentShader: `
          varying float brightness;
          void main(){
            float halo=1.-smoothstep(.0,.5,length(gl_PointCoord-.5));
            gl_FragColor=vec4(.9,.95,1.,halo*brightness*.8);
          }`,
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
    this.camera.fov = this.camera.aspect < 0.85 ? 63 : 54;
    this.camera.updateProjectionMatrix();
    const pixelBudget = this.lowQuality ? 950000 : 2300000;
    const ratio = Math.sqrt(pixelBudget / (this.width * this.height));
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.lowQuality ? 1.2 : 2, ratio));
    this.renderer.setSize(this.width, this.height, false);
    this.wind.material.uniforms.scale.value = this.canvas.height * 0.043;
  }

  private addProp(prop: FallingProp) {
    const mesh = this.propModels[prop.kind].clone(true);
    const marker = new T.Group();
    const color = prop.kind === 'meteor' ? 0xff4a57 : 0xffac45;
    const radius = DROP_SPECS[prop.kind].width;
    const edge = new T.Mesh(
      ring,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        uniforms: { tint: { value: new T.Color(color) }, pulse: { value: 1 } },
        vertexShader: `
          varying vec2 local;
          void main(){
            local=position.xy;
            gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          }
        `,
        fragmentShader: `
          uniform vec3 tint;
          uniform float pulse;
          varying vec2 local;
          void main(){
            float radius=length(local);
            float bearing=atan(local.y,local.x);
            float dashes=step(0.15,cos(20.*bearing));
            float ticks=dashes*smoothstep(.91,.93,radius);
            float rim=1.-smoothstep(.015,.034,abs(radius-.876));
            float halo=1.-smoothstep(0.,.11,abs(radius-.88));
            vec3 lit=mix(tint,vec3(1.,.90,.56),rim*.78);
            gl_FragColor=vec4(lit,max(rim,max(ticks,.57*halo))*pulse);
            #include <colorspace_fragment>
          }
        `,
      }),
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
    const view: PropView = { mesh, marker, wheels, warning: edge, footprint: fill };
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
      label.dataset.propId = String(prop.id);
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
      view.marker.position.set(x, base + 0.048, -distance);
      const airborne = altitude > 0;
      view.warning.visible = airborne;
      const fill = view.footprint.material;
      fill.color.setHex(airborne ? (prop.kind === 'meteor' ? 0xff4a57 : 0xff8420) : 0x231d2a);
      fill.opacity = airborne ? 0.22 : 0.28;
      view.marker.scale.setScalar(airborne ? 1 + Math.min(altitude, 8) * 0.07 : 0.88);
      view.warning.material.uniforms.pulse.value = this.reducedMotion
        ? 1
        : 0.83 + 0.17 * Math.sin(this.time * 11);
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
        this.resize();
        this.renderer.shadowMap.enabled = false;
        this.lights.castShadow = false;
      }
    }
    this.time += dt;
    const runner = this.pose;
    mixPose(previous, run.runner, alpha, runner);
    const narrow = this.camera.aspect < 0.85;
    const distance = runner.distance;
    const y = ground(distance);
    const shoeContact = this.motion.draw(runner, run, this.time, dt);
    this.shadow.position.set(runner.x, y + 0.057, -distance + 0.03);
    const curled = Math.sin(Math.PI * runner.tumble);
    this.shadow.scale.set(1 + curled * 0.18, 1 - curled * 0.32, 1);
    this.shadow.material.opacity = T.MathUtils.clamp(1 - runner.height * 0.35, 0.28, 1);
    for (const impact of run.impacts) {
      const close = Math.abs(impact.distance - distance) < 14;
      this.addSparks(impact, close ? 14 : 6);
      if (close && !this.reducedMotion)
        this.shake = Math.min(0.32, this.shake + impact.strength * 0.17);
    }
    if (shoeContact) {
      this.addSparks(
        {
          x: runner.x + shoeContact.offset,
          distance: distance + 0.2,
          strength: 0.23,
          kind: 'barrel',
        },
        runner.tumble ? 16 : shoeContact.landing ? 9 : 3,
        true,
      );
    }
    this.shake = Math.max(0, this.shake - dt * 0.88);
    const waiting = run.elapsed === 0;
    desired.set(
      runner.x * (narrow ? 0.92 : 0.62),
      y + (waiting && narrow ? 1.59 : 2.45) + Math.max(0, runner.height) * 0.3 - curled * 0.34,
      -distance + (narrow ? (waiting ? 5.34 : 6.95) : 8.35),
    );
    const warp = Math.abs(this.lastDistance - distance) > 12;
    if (warp) this.camera.position.copy(desired);
    else this.camera.position.lerp(desired, 1 - Math.exp(-dt * (runner.tumble ? 4.3 : 7.8)));
    this.lastDistance = distance;
    aim.set(
      runner.x * (narrow ? 0.85 : 0.5) + runner.side * 0.12,
      y +
        (narrow ? (waiting ? 3.31 : 4.01) : 3.48) +
        Math.max(0, runner.height) * 0.35 -
        curled * 0.25,
      -distance - 5.8,
    );
    if (warp) look.copy(aim);
    else look.lerp(aim, 1 - Math.exp(-dt * 9));
    this.camera.lookAt(
      look.x + Math.sin(this.time * 57) * this.shake,
      look.y + Math.sin(this.time * 65) * this.shake,
      look.z,
    );
    this.camera.updateMatrixWorld();
    this.course.positionRoad(distance);
    this.sky.update(this.camera, distance, this.time);
    this.wind.position.set(0, y, -distance);
    this.wind.visible = !this.reducedMotion;
    this.wind.material.uniforms.time.value = this.time;
    this.wind.material.uniforms.distance.value = distance;
    this.course.finish.scale.setScalar(1 + Math.sin(this.time * 3.2) * 0.08);
    this.course.banner.position.y = 7 * T.MathUtils.smoothstep(distance, SUMMIT - 18, SUMMIT - 4);
    this.lights.position.set(-16, y + 24, -distance - 19);
    this.lights.target.position.set(0, y + 1.6, -distance - 5.5);
    this.renderProps(run, alpha);
    this.renderSparks(dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.observer.disconnect();
    if (this.expedition) disposeCourier(this.expedition);
    for (const view of this.propViews.values()) this.removeProp(view);
    this.wind.material.dispose();
    this.wind.geometry.dispose();
    this.sky.dispose();
    this.glowTexture.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
