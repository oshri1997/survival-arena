import { MathUtils } from 'three';
import { ground, incline, SLOPE } from './Canyon';
import type { makeCourier } from './Models';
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

  constructor(private readonly rig: ReturnType<typeof makeCourier>) {}

  draw(runner: RunFrame['runner'], run: RunFrame, time: number, dt: number) {
    const { root, body, head, eyes, ears, arms, elbows, legs, knees, boots, tail } = this.rig;
    const { x, distance, height, speed, side, jumpSpeed, windup, landing } = runner;
    const travel = Math.hypot(distance - this.previousDistance, x - this.previousX);
    this.previousDistance = distance;
    this.previousX = x;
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

    root.position.set(x, ground(distance) + height, -distance);
    root.rotation.y = MathUtils.damp(root.rotation.y, facingCrowd ? Math.PI * 0.83 : -turn, 8, dt);
    root.rotation.z = MathUtils.damp(
      root.rotation.z,
      run.falling ? -Math.sign(side) * (1 - run.falling / 0.92) * 3.8 : -bank * 0.4,
      12,
      dt,
    );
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
      run.stun ? 0.33 : -0.1 - pace * 0.13 - prep * 0.28 - compress * 0.28 + airborneTuck * 0.17,
      13,
      dt,
    );
    body.rotation.y = MathUtils.damp(
      body.rotation.y,
      rhythm * 0.15 * pace * (1 - airborneTuck),
      18,
      dt,
    );
    body.rotation.z = MathUtils.damp(body.rotation.z, -bank * 0.64 + rhythm * 0.063 * pace, 15, dt);
    body.scale.y = MathUtils.damp(body.scale.y, 1 - prep * 0.06 - compress * 0.096, 28, dt);
    head.rotation.x = -body.rotation.x * 0.56 + Math.sin(this.stride * 2) * 0.024 * pace;
    head.rotation.y = MathUtils.damp(
      head.rotation.y,
      -turn * 0.28 - body.rotation.y * 0.5 + Math.sin(time * 1.5) * (1 - pace) * 0.12,
      10,
      dt,
    );
    head.rotation.z = -body.rotation.z * 0.48;
    const blink = Math.min(1, ((time + 0.8) % 4.3) / 0.19);
    for (const eye of eyes) eye.scale.y = 1 - 0.94 * Math.sin(blink * Math.PI);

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
      const ankleDrop = LOWEST_ANKLE + body.position.y - forward * SLOPE - footLift;
      const bend = Math.acos(Math.min(1, Math.hypot(ankleDrop, forward) / (2 * THIGH)));
      limb.rotation.x = MathUtils.damp(
        limb.rotation.x,
        Math.atan2(forward, ankleDrop) + bend,
        35,
        dt,
      );
      knees[index].rotation.x = MathUtils.damp(knees[index].rotation.x, -2 * bend, 35, dt);
      boots[index].rotation.x =
        incline - limb.rotation.x - knees[index].rotation.x + lift * pace * 0.18;

      const swingArm = Math.cos(phase * CYCLE) * pace;
      arms[index].rotation.x = MathUtils.damp(
        arms[index].rotation.x,
        flying ? -0.92 - airborneTuck * 0.36 + extension * 0.82 : -swingArm * 0.58 + prep * 0.65,
        20,
        dt,
      );
      arms[index].rotation.z =
        (index ? 1 : -1) * (0.15 + airborneTuck * 0.51 + Math.abs(bank) * 0.36);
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
}
