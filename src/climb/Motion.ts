import { MathUtils } from 'three';
import { ground, incline, SLOPE } from './Canyon';
import type { CourierRig } from './CourierAsset';
import { JUMP_WINDUP, LAND_RECOVERY, type RunFrame } from './Run';

const CYCLE = Math.PI * 2;
const STANCE = 0.47;
const THIGH = 0.31;
const LOWEST_ANKLE = 0.65 - 0.065;

export class CourierMotion {
  private stride = 0;
  private pace = 0;
  private previousX = 0;
  private previousDistance = 0;
  private airborne = false;
  private tumblePhase = 0;
  private initialized = false;

  constructor(private rig: CourierRig) {}

  replaceRig(rig: CourierRig) {
    // Copy the displayed pose so a model loaded mid-run can join the current frame.
    const copy = (from: CourierRig['root'], to: CourierRig['root']) => {
      to.rotation.copy(from.rotation);
      to.scale.copy(from.scale);
    };
    for (const part of ['root', 'body', 'head', 'tail'] as const) copy(this.rig[part], rig[part]);
    rig.root.position.copy(this.rig.root.position);
    rig.body.position.copy(this.rig.body.position);
    rig.legs.forEach((leg, index) => {
      leg.position.y = this.rig.legs[index].position.y;
    });
    // The fox's eyes have a permanent splay. Johnny's lids are painted onto his face.
    rig.eyes.forEach((eye, index) => {
      eye.scale.y = this.rig.eyes[index].scale.y;
    });
    rig.ears.forEach((hair, index) => {
      hair.rotation.x = this.rig.ears[index].rotation.x;
    });
    for (const part of ['arms', 'elbows', 'legs', 'knees', 'boots'] as const)
      this.rig[part].forEach((joint, index) => copy(joint, rig[part][index]));
    this.rig = rig;
  }

  draw(runner: RunFrame['runner'], run: RunFrame, time: number, dt: number) {
    const { root, body, head, eyes, brows, ears, arms, elbows, legs, knees, boots, tail } =
      this.rig;
    const { x, distance, height, speed, side, jumpSpeed, windup, landing } = runner;
    const travel = Math.hypot(distance - this.previousDistance, x - this.previousX);
    this.previousDistance = distance;
    this.previousX = x;
    if (runner.tumble > 0) {
      const contact = this.tumblePhase < 0.34 && runner.tumble >= 0.34;
      this.tumblePhase = runner.tumble;
      this.tumble(runner, dt);
      this.previousDistance = distance;
      this.airborne = false;
      this.pace = 0;
      if (contact) return { offset: 0, landing: true };
      return;
    }
    this.tumblePhase = 0;
    root.rotation.x = 0;
    const flying = height > 0.03 || jumpSpeed > 0.1;
    const landed = this.airborne && !flying && landing > 0 && travel < 2 && !run.falling;
    this.airborne = flying;
    const stepBefore = Math.floor(this.stride / Math.PI);
    if (!flying && !run.stun && !run.falling && travel < 1) {
      this.stride += travel * 2.85;
    }
    this.pace = MathUtils.damp(this.pace, Math.min(1, Math.hypot(speed, side * 0.55) / 4), 9, dt);
    const pace = this.pace;
    const rhythm = Math.sin(this.stride);
    const prep = windup > 0 ? 1 - windup / JUMP_WINDUP : 0;
    const compress = (landing / LAND_RECOVERY) ** 1.25;
    const airborneTuck = flying ? MathUtils.smoothstep(height, 0.05, 0.85) : 0;
    const extension = flying ? MathUtils.smoothstep(-jumpSpeed, 1, 7) : 0;
    const bank = MathUtils.clamp(side * 0.065, -0.33, 0.33);
    const turn = Math.atan2(side * 0.78, Math.max(3.9, speed));
    const facingCrowd = run.elapsed === 0 || run.result === 'win';
    const heading = facingCrowd ? Math.PI + 0.17 + 0.05 * Math.sin(time * 1.5) : -turn;

    // Turn the entire rig so the head, hips and feet share the same heading.
    root.rotation.y =
      !this.initialized || travel > 12
        ? heading
        : MathUtils.damp(root.rotation.y, heading, facingCrowd ? 8 : 15, dt);
    this.initialized = true;
    const uphill = SLOPE * Math.cos(root.rotation.y);
    const crossSlope = SLOPE * Math.sin(root.rotation.y);
    const deckPitch = Math.atan(uphill);
    const deckRoll = Math.atan(crossSlope);

    root.position.set(x, ground(distance) + height, -distance);
    root.rotation.z = MathUtils.damp(root.rotation.z, -bank * 0.4, 12, dt);
    const bounce = (1 - Math.cos(this.stride * 2)) * 0.031 * pace;
    body.position.y = MathUtils.damp(
      body.position.y,
      (flying ? 0 : bounce) + Math.sin(time * 3.5) * 0.014 - prep * 0.13 - compress * 0.145,
      24,
      dt,
    );
    body.position.x = MathUtils.damp(body.position.x, rhythm * 0.035 * pace + bank * 0.08, 13, dt);
    body.rotation.x = MathUtils.damp(
      body.rotation.x,
      facingCrowd
        ? 0.025
        : -0.1 - pace * 0.13 - prep * 0.28 - compress * 0.28 + airborneTuck * 0.17,
      13,
      dt,
    );
    body.rotation.y = MathUtils.damp(
      body.rotation.y,
      facingCrowd ? 0 : rhythm * 0.15 * pace * (1 - airborneTuck),
      18,
      dt,
    );
    body.rotation.z = MathUtils.damp(body.rotation.z, -bank * 0.64 + rhythm * 0.063 * pace, 15, dt);
    body.scale.y = MathUtils.damp(body.scale.y, 1 - prep * 0.06 - compress * 0.096, 28, dt);
    head.rotation.x = -body.rotation.x * 0.56 + Math.sin(this.stride * 2) * 0.024 * pace;
    head.rotation.y = MathUtils.damp(
      head.rotation.y,
      facingCrowd ? -0.12 + Math.sin(time * 1.3) * 0.085 : -turn * 0.28 - body.rotation.y * 0.5,
      10,
      dt,
    );
    head.rotation.z = -body.rotation.z * 0.48 + (facingCrowd ? Math.sin(time * 1.7) * 0.053 : 0);
    const blink = Math.min(1, ((time + 0.8) % 4.3) / 0.19);
    for (const eye of eyes) eye.scale.y = 1 - 0.94 * Math.sin(blink * Math.PI);
    brows?.forEach((brow, index) => {
      const lift = airborneTuck * 0.04 + Math.sin(time * 1.4 + index * 0.8) * (1 - pace) * 0.009;
      brow.position.y = MathUtils.damp(brow.position.y, lift, 16, dt);
      brow.rotation.z = MathUtils.damp(brow.rotation.z, -bank * 0.24, 15, dt);
    });

    const greeting = (time + 0.3) % 7;
    const wave = facingCrowd
      ? MathUtils.smoothstep(greeting, 0, 0.7) * (1 - MathUtils.smoothstep(greeting, 2.1, 2.7))
      : 0;
    for (const [index, limb] of legs.entries()) {
      const phase = ((this.stride + index * Math.PI) % CYCLE) / CYCLE;
      const swing = Math.max(0, (phase - STANCE) / (1 - STANCE));
      const reach =
        phase <= STANCE ? 1 - (2 * phase) / STANCE : 2 * MathUtils.smoothstep(swing, 0, 1) - 1;
      const lift = Math.sin(swing * Math.PI);
      const forward = flying
        ? (index ? -0.22 : 0.31) * (1 - extension * 0.62)
        : reach * pace * 0.32;
      const footLift = flying
        ? (index ? 0.31 : 0.19) * airborneTuck * (1 - extension)
        : lift * lift * pace * 0.25;

      // The stance foot follows the deck pitch. The other foot clears the deck before contact.
      limb.position.y = 0.65 + body.position.y;
      const deckHeight = forward * uphill + limb.position.x * crossSlope;
      const ankleDrop = LOWEST_ANKLE + body.position.y - deckHeight - footLift;
      const bend = Math.acos(Math.min(1, Math.hypot(ankleDrop, forward) / (2 * THIGH)));
      limb.rotation.x = MathUtils.damp(
        limb.rotation.x,
        Math.atan2(forward, ankleDrop) + bend,
        35,
        dt,
      );
      knees[index].rotation.x = MathUtils.damp(knees[index].rotation.x, -2 * bend, 35, dt);
      boots[index].rotation.x =
        deckPitch - limb.rotation.x - knees[index].rotation.x + lift * pace * 0.18;
      boots[index].rotation.z = flying ? 0 : deckRoll * (1 - lift * pace);

      const swingArm = Math.cos(phase * CYCLE) * pace;
      arms[index].rotation.x = MathUtils.damp(
        arms[index].rotation.x,
        flying ? -0.92 - airborneTuck * 0.36 + extension * 0.82 : -swingArm * 0.58 + prep * 0.65,
        20,
        dt,
      );
      const reachOut = index === 1 ? wave : 0;
      const liftArm = 0.15 + airborneTuck * 0.51 + Math.abs(bank) * 0.36;
      arms[index].rotation.z = MathUtils.damp(
        arms[index].rotation.z,
        (index ? 1 : -1) * (liftArm + reachOut * 1.86),
        16,
        dt,
      );
      elbows[index].rotation.z = MathUtils.damp(
        elbows[index].rotation.z,
        reachOut * (0.36 + 0.45 * Math.sin(time * 10)),
        18,
        dt,
      );
      elbows[index].rotation.x = MathUtils.damp(
        elbows[index].rotation.x,
        -0.46 + swingArm * 0.25 - airborneTuck * 0.34,
        20,
        dt,
      );
      ears[index].rotation.x = MathUtils.damp(
        ears[index].rotation.x,
        Math.sin(this.stride + index * 0.48) * pace * 0.17 +
          pace * 0.15 -
          compress * 0.36 +
          airborneTuck * 0.3,
        9,
        dt,
      );
    }
    tail.rotation.y = MathUtils.damp(
      tail.rotation.y,
      Math.sin(this.stride - 0.8) * pace * 0.49 + bank,
      10,
      dt,
    );
    tail.rotation.x = MathUtils.damp(
      tail.rotation.x,
      -airborneTuck * 0.32 + Math.sin(time * 2) * 0.075,
      8,
      dt,
    );

    if (landed) return { offset: 0, landing: true };
    const step = Math.floor(this.stride / Math.PI);
    if (step !== stepBefore && pace > 0.45 && !flying && !run.falling) {
      return { offset: step % 2 ? 0.25 : -0.25, landing: false };
    }
  }
  private tumble(runner: RunFrame['runner'], dt: number) {
    const { root, body, head, eyes, brows, ears, arms, elbows, legs, knees, boots, tail } =
      this.rig;
    const progress = runner.tumble;
    const smooth = (start: number, end: number) => MathUtils.smoothstep(progress, start, end);
    const recoil = smooth(0, 0.1) * (1 - smooth(0.12, 0.28));
    const tuck = smooth(0.09, 0.29) * (1 - smooth(0.59, 0.76));
    const brace = smooth(0.55, 0.72) * (1 - smooth(0.79, 0.99));
    const rotation = CYCLE * smooth(0.1, 0.7) + recoil * 0.22 - brace * 0.23;

    // Rotate around the curled body. A root at the soles would send the head through the deck.
    const pivot = 1.03;
    root.rotation.order = 'YXZ';
    root.rotation.y = MathUtils.damp(root.rotation.y, 0, 7, dt);
    root.rotation.x = incline * tuck + rotation;
    root.rotation.z = -runner.side * (0.04 + tuck * 0.055);
    const pitch = root.rotation.x;
    root.position.set(
      runner.x,
      ground(runner.distance) + pivot * (1 - Math.cos(pitch)) + recoil * 0.24 - brace * 0.08,
      -runner.distance - pivot * Math.sin(pitch),
    );
    body.position.set(0, -tuck * 0.13 - brace * 0.17, 0);
    body.rotation.set(recoil * 0.35 - tuck * 0.33 - brace * 0.38, 0, 0);
    body.scale.y = 1 - tuck * 0.06;
    head.rotation.set(tuck * 0.36 - brace * 0.26, 0, 0);
    for (const eye of eyes) eye.scale.y = 1 - tuck * 0.78;
    brows?.forEach((brow, index) => {
      brow.position.y = recoil * 0.052 - tuck * 0.038;
      brow.rotation.z = (index ? 1 : -1) * tuck * 0.25;
    });
    for (let i = 0; i < arms.length; i++) {
      const armSide = i === 0 ? -1 : 1;
      arms[i].rotation.set(
        -recoil * 0.75 - tuck * 0.81 - brace * (i ? 0.64 : 1.47),
        0,
        armSide * (0.15 + recoil * 0.84 + brace * 0.13),
      );
      elbows[i].rotation.x = -0.45 - tuck * 0.65 + brace * 0.38;
      legs[i].position.y = 0.65 + body.position.y;
      legs[i].rotation.x = recoil * (i ? 0.25 : 0.57) + tuck * 1.45 + brace * (i ? 1.35 : 0.45);
      knees[i].rotation.x = -tuck * 1.92 - brace * (i ? 1.83 : 1.0);
      boots[i].rotation.x = incline * (1 - tuck) - legs[i].rotation.x - knees[i].rotation.x;
      boots[i].rotation.z = 0;
      ears[i].rotation.x = -0.51 * tuck + recoil * 0.38;
    }
    tail.rotation.x = tuck * 0.68 + brace * 0.36 - recoil * 0.4;
    tail.rotation.y = runner.side * 0.14;
  }
}
