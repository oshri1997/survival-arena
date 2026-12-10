import type { AudienceAction, DropKind } from './contracts';

export const SUMMIT = 3000;
export const OPENING_START = SUMMIT - 100;
export const OPENING_SECONDS = 60;
export const HALF_TRACK = 5.15;
export const HOLD_TIME = 10;
// These are hold stages, not seconds remaining.
export const summitStage = (hold: number) => (hold < 3 ? 3 : hold < 6 ? 2 : 1);
export const STEP = 1 / 60;
export const JUMP_WINDUP = 0.12;
export const LAND_RECOVERY = 0.19;
const AVOIDANCE_LANES = [-3.4, -1.7, 0, 1.7, 3.4];
const TUMBLE_TIME = 1.6;
export const DROP_SPECS = {
  speeder: { radius: 1.05, width: 0.76, impulse: 9, height: 0.85 },
  bruiser: { radius: 1.35, width: 1.0, impulse: 13, height: 1.45 },
  tourbus: { radius: 2.0, width: 1.03, impulse: 17, height: 1.9 },
  tank: { radius: 1.65, width: 1.28, impulse: 20, height: 1.45 },
  bus: { radius: 1.9, width: 1.08, impulse: 16, height: 1.75 },
  barrel: { radius: 0.64, width: 0.57, impulse: 9, height: 0.95 },
  boulder: { radius: 0.98, width: 0.93, impulse: 12, height: 1.6 },
  hauler: { radius: 1.62, width: 1.32, impulse: 17, height: 1.75 },
  meteor: { radius: 1.24, width: 1.22, impulse: 19, height: 2 },
} as const;

export interface Input {
  lateral: number;
  drive: number;
  jump: boolean;
}
export interface FallingProp {
  id: number;
  kind: DropKind;
  x: number;
  distance: number;
  height: number;
  dropSpeed: number;
  rollingSpeed: number;
  angle: number;
  previous: { x: number; distance: number; height: number; angle: number };
  trackShift: number;
  touched: boolean;
  cleared?: boolean;
  reactsAt?: number;
  source?: AudienceAction;
}
export interface Impact {
  x: number;
  distance: number;
  strength: number;
  kind: DropKind | 'fall';
  hit?: { propId: number; giftSeries?: string };
}

export type RunFrame = Pick<
  Run,
  | 'runner'
  | 'props'
  | 'impacts'
  | 'hold'
  | 'wins'
  | 'round'
  | 'elapsed'
  | 'opening'
  | 'stun'
  | 'falling'
  | 'result'
  | 'dodges'
>;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const approach = (value: number, target: number, acceleration: number) =>
  value + clamp(target - value, -acceleration, acceleration);

export class Run {
  readonly props: FallingProp[] = [];
  readonly impacts: Impact[] = [];
  readonly runner = {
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
  hold = 0;
  wins = 0;
  falls = 0;
  dodges = 0;
  best = 0;
  round = 1;
  elapsed = 0;
  boost = 0;
  stun = 0;
  falling = 0;
  result: 'win' | 'opening-timeout' | undefined;
  opening: boolean;
  private goalDelay = 0;
  private nextProp = 0;
  private audienceDelay = 0;
  private activity = false;
  private sidestep?: { lane: number; until: number };
  private readonly queue: AudienceAction[] = [];

  constructor(
    private readonly random: () => number = Math.random,
    { opening = false } = {},
  ) {
    this.opening = opening;
    if (opening) this.runner.distance = OPENING_START;
  }

  restart() {
    this.round++;
    this.opening = false;
    this.hold = this.elapsed = this.goalDelay = this.boost = this.stun = this.falling = 0;
    this.audienceDelay = 0;
    this.activity = false;
    this.sidestep = undefined;
    this.result = undefined;
    this.props.length = this.impacts.length = 0;
    this.resetRunner();
  }

  private resetRunner() {
    Object.assign(this.runner, {
      x: 0,
      distance: 0,
      height: 0,
      speed: 0,
      side: 0,
      jumpSpeed: 0,
      windup: 0,
      landing: 0,
      tumble: 0,
    });
  }

  requestJump() {
    const { height, windup, landing } = this.runner;
    if (height > 0 || windup || landing || this.stun || this.falling || this.result) return false;
    this.runner.windup = JUMP_WINDUP;
    return true;
  }

  offer(action: AudienceAction) {
    if (this.queue.length >= 12) {
      const batch = this.queue.find(
        (pending) =>
          pending.effect === action.effect &&
          pending.name === action.name &&
          pending.avatar === action.avatar,
      );
      if (batch) {
        batch.count = (batch.count ?? 1) + (action.count ?? 1);
        return true;
      }
    }
    this.queue.push({ ...action });
    return true;
  }

  drop(kind: DropKind, x: number, distance: number, source?: AudienceAction) {
    if (this.props.length >= 22) return;
    const startX = clamp(x, -3.8, 3.8);
    const startDistance = Math.min(distance, SUMMIT + 11);
    const height = 6 + this.random() * 2;
    const angle = this.random() * Math.PI;
    this.props.push({
      id: ++this.nextProp,
      kind,
      x: startX,
      distance: startDistance,
      height,
      dropSpeed: 0,
      rollingSpeed: 0,
      angle,
      previous: { x: startX, distance: startDistance, height, angle },
      trackShift: (this.random() - 0.5) * 0.5,
      touched: false,
      source,
    });
  }

  autoInput(): Input {
    if (this.falling || this.stun) return { drive: 0, lateral: 0, jump: false };
    const { x, distance, speed, side } = this.runner;
    const path = Math.sin(distance * 0.064) * 0.55 + Math.sin(distance * 0.21) * 0.17;
    const threats = this.props.filter((prop) => {
      if (
        prop.touched ||
        prop.distance < distance ||
        prop.distance > distance + 8 ||
        prop.height > 2.8
      )
        return false;
      // Each obstacle has its own reaction delay. Late drops can beat the first step.
      prop.reactsAt ??= this.elapsed + 0.14 + ((prop.id * 7) % 11) * 0.025;
      return this.elapsed >= prop.reactsAt;
    });
    const cost = (lane: number) =>
      Math.abs(lane - x) * 0.38 +
      Math.abs(lane) * 0.21 +
      threats.reduce((sum, prop) => {
        const dt = Math.max(0, prop.distance - distance) / Math.max(3, speed + prop.rollingSpeed);
        const separation = Math.abs(lane - prop.x - prop.trackShift * dt);
        return (
          sum + (Math.max(0, DROP_SPECS[prop.kind].width + 1.1 - separation) * 5) / (dt + 0.65)
        );
      }, 0);
    if (!threats.length) this.sidestep = undefined;
    else if (!this.sidestep || this.sidestep.until <= this.elapsed) {
      this.sidestep = {
        lane: AVOIDANCE_LANES.reduce((best, lane) => (cost(lane) < cost(best) ? lane : best)),
        until: this.elapsed + 0.42,
      };
    }
    const target = this.sidestep?.lane ?? path;
    const jump = threats.some((prop) => {
      const spec = DROP_SPECS[prop.kind];
      const closingSpeed = Math.max(4, speed + prop.rollingSpeed);
      const metersToContact = prop.distance - distance - spec.radius - 0.55;
      const timeToContact = metersToContact / closingSpeed;
      return (
        prop.height < 0.1 &&
        spec.height < 1.75 &&
        timeToContact > JUMP_WINDUP + spec.height * 0.16 &&
        timeToContact < 0.56 &&
        Math.abs(prop.x + prop.trackShift * timeToContact - x - side * timeToContact) <
          spec.width + 0.5
      );
    });
    return {
      drive: distance < SUMMIT ? (this.sidestep ? 0.88 : 1) : 0,
      lateral: clamp((target - x) * 1.04 - side * 0.12, -1, 1),
      jump,
    };
  }

  step(input: Input, dt = STEP): AudienceAction | undefined {
    if (this.result) {
      this.goalDelay -= dt;
      if (this.goalDelay <= 0) this.restart();
      return;
    }
    if (!this.activity) {
      this.activity = Boolean(
        this.opening ||
        input.drive ||
        input.lateral ||
        input.jump ||
        this.runner.windup ||
        this.queue.length,
      );
      if (!this.activity) return;
    }
    this.elapsed += dt;
    this.boost = Math.max(0, this.boost - dt);
    const previousDistance = this.runner.distance;
    this.updateRunner(input, dt);
    this.audienceDelay -= dt;
    let action: AudienceAction | undefined;
    if (this.audienceDelay <= 0 && this.queue.length && this.props.length < 22) {
      const batch = this.queue.shift()!;
      if ((batch.count ?? 1) > 1) this.queue.push({ ...batch, count: batch.count! - 1 });
      const { count: _count, ...drop } = batch;
      action = { avatar: undefined, ...drop };
      this.audienceDelay = 0.48;
      if (action.effect === 'boost') this.boost = Math.min(7, this.boost + 3.8);
      else {
        const offset = (this.random() - 0.5) * (action.effect === 'meteor' ? 2.6 : 4.1);
        this.drop(
          action.effect,
          this.runner.x + offset,
          this.runner.distance + 6.1 + this.random() * 5.9,
          action,
        );
      }
    }
    this.updateProps(dt, previousDistance);
    this.best = Math.max(this.best, this.runner.distance);
    if (this.runner.distance >= SUMMIT - 0.04 && !this.stun && !this.falling) {
      this.hold = Math.min(HOLD_TIME, this.hold + dt);
      if (this.hold >= HOLD_TIME) this.finish();
    } else this.hold = 0;
    if (this.opening && !this.result && this.elapsed >= OPENING_SECONDS - 1e-6) {
      this.result = 'opening-timeout';
      this.goalDelay = 3;
    }
    return action;
  }

  private finish() {
    this.result = 'win';
    this.goalDelay = this.opening ? 3 : 4.5;
    this.wins++;
  }

  private updateRunner(input: Input, dt: number) {
    const runner = this.runner;
    if (this.stun > 0) {
      this.stun = Math.max(0, this.stun - dt);
      if (!this.stun) this.falling = 0;
      runner.tumble = this.stun ? 1 - this.stun / TUMBLE_TIME : 0;
      runner.speed = approach(runner.speed, 0, 13 * dt);
      runner.side = approach(runner.side, 0, 7.5 * dt);
      runner.distance = clamp(runner.distance + runner.speed * dt, 0, SUMMIT);
      runner.x = clamp(runner.x + runner.side * dt, -HALF_TRACK + 0.6, HALF_TRACK - 0.6);
      return;
    }
    runner.landing = Math.max(0, runner.landing - dt);
    runner.speed = approach(runner.speed, input.drive * (this.boost > 0 ? 6 : 4), 15 * dt);
    runner.side = approach(runner.side, input.lateral * 4.8, (runner.height > 0 ? 7.5 : 12) * dt);
    if (input.jump) this.requestJump();
    if (runner.windup > 0) {
      runner.windup = Math.max(0, runner.windup - dt);
      if (runner.windup === 0) runner.jumpSpeed = 8.8;
    }
    const wasAirborne = runner.height > 0;
    runner.jumpSpeed -= 18 * dt;
    runner.height = Math.max(0, runner.height + runner.jumpSpeed * dt);
    if (runner.height === 0) {
      if (wasAirborne) runner.landing = LAND_RECOVERY;
      runner.jumpSpeed = 0;
    }
    runner.distance = clamp(runner.distance + runner.speed * dt, 0, SUMMIT);
    runner.x += runner.side * dt;
    if (Math.abs(runner.x) >= HALF_TRACK + 0.1) {
      this.falls++;
      this.falling = 1;
      runner.x = Math.sign(runner.x) * (HALF_TRACK - 0.6);
      this.knockDown(-7, -Math.sign(runner.x) * 2.8);
      this.impacts.push({ x: runner.x, distance: runner.distance, strength: 0.85, kind: 'fall' });
    }
  }

  private knockDown(speed: number, side: number) {
    Object.assign(this.runner, {
      speed,
      side,
      height: 0,
      jumpSpeed: 0,
      windup: 0,
      landing: 0,
      tumble: 0.001,
    });
    this.stun = TUMBLE_TIME;
    this.hold = 0;
    this.sidestep = undefined;
  }

  private updateProps(dt: number, previousDistance: number) {
    const runner = this.runner;
    for (let i = this.props.length - 1; i >= 0; i--) {
      const prop = this.props[i];
      prop.previous.x = prop.x;
      prop.previous.distance = prop.distance;
      prop.previous.height = prop.height;
      prop.previous.angle = prop.angle;
      const spec = DROP_SPECS[prop.kind];
      if (prop.height > 0) {
        prop.dropSpeed += 21 * dt;
        prop.height = Math.max(0, prop.height - prop.dropSpeed * dt);
        if (prop.height === 0)
          this.impacts.push({
            x: prop.x,
            distance: prop.distance,
            strength: spec.impulse / 26,
            kind: prop.kind,
          });
      } else {
        prop.rollingSpeed = Math.min(12, prop.rollingSpeed + 6.4 * dt);
        prop.distance -= prop.rollingSpeed * dt;
        prop.x += prop.trackShift * dt;
      }
      prop.angle += (0.35 + prop.rollingSpeed / spec.radius) * dt;
      if (prop.distance < runner.distance - 18 || Math.abs(prop.x) > HALF_TRACK + 1) {
        this.props.splice(i, 1);
        continue;
      }
      if (
        !prop.touched &&
        !this.stun &&
        prop.height < runner.height + 1.1 &&
        runner.height < prop.height + spec.height &&
        Math.abs(prop.distance - runner.distance) < spec.radius + 0.55 &&
        Math.abs(prop.x - runner.x) < spec.width + 0.45
      ) {
        prop.touched = true;
        this.knockDown(
          -spec.impulse * (this.boost > 0 ? 0.52 : 0.78),
          (runner.x >= prop.x ? 1 : -1) * spec.impulse * 0.16,
        );
        this.impacts.push({
          x: runner.x,
          distance: runner.distance,
          strength: spec.impulse / 15,
          kind: prop.kind,
          hit: { propId: prop.id, giftSeries: prop.source?.giftSeries },
        });
      } else if (
        !prop.touched &&
        !prop.cleared &&
        !this.falling &&
        !this.stun &&
        prop.height === 0 &&
        runner.height >= spec.height &&
        prop.previous.distance >= previousDistance &&
        prop.distance < runner.distance &&
        Math.abs(prop.x - runner.x) < spec.width + 0.45
      ) {
        prop.cleared = true;
        this.dodges++;
      }
    }
  }
}
