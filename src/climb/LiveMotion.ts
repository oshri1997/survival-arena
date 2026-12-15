import { CLIMB_FRAME_MS } from './contracts';
import type { RunFrame } from './Run';

type Pose = RunFrame['runner'];
const axes = [
  'x',
  'distance',
  'height',
  'speed',
  'side',
  'jumpSpeed',
  'windup',
  'landing',
  'tumble',
] as const;
const mix = (a: number, b: number, alpha: number) => a + (b - a) * alpha;

export function mixPose(from: Pose, to: Pose, alpha: number, out: Pose) {
  for (const axis of axes) {
    const previous = from[axis] ?? 0;
    const next = to[axis] ?? 0;
    // The last frames of standing up already match the running pose.
    out[axis] = axis === 'tumble' && previous > 0.8 && next === 0 ? 0 : mix(previous, next, alpha);
  }
}

/** Keeps the on-screen trajectory continuous when several LIVE packets arrive together. */
export class LiveMotion {
  private receivedAt?: number;
  private fromElapsed = 0;
  private duration = CLIMB_FRAME_MS;
  previous?: Pose;

  reset() {
    this.receivedAt = undefined;
    this.previous = undefined;
  }

  alpha(now: number) {
    if (this.receivedAt === undefined) return 1;
    return Math.min(1, Math.max(0, (now - this.receivedAt) / this.duration));
  }

  receive(current: RunFrame, next: RunFrame, now: number) {
    const continuous =
      this.receivedAt !== undefined &&
      now - this.receivedAt < 500 &&
      next.round === current.round &&
      !(current.falling && !next.falling) &&
      Math.abs(next.runner.distance - current.runner.distance) < 4 &&
      Math.abs(next.runner.x - current.runner.x) < 2;
    if (continuous && this.previous) {
      const alpha = this.alpha(now);
      mixPose(this.previous, current.runner, alpha, this.previous);
      this.fromElapsed = mix(this.fromElapsed, current.elapsed, alpha);
      // Brief delivery gaps can catch up at a slightly faster pace than real time.
      this.duration = Math.max(
        CLIMB_FRAME_MS,
        Math.min(200, (next.elapsed - this.fromElapsed) * 850),
      );
      for (const prop of next.props) {
        const old = current.props.find(({ id }) => id === prop.id);
        if (!old) continue;
        for (const axis of ['x', 'distance', 'height', 'angle'] as const) {
          prop.previous[axis] = mix(old.previous[axis], old[axis], alpha);
        }
      }
      next.impacts.unshift(...current.impacts.slice(-16));
    } else {
      this.previous = { ...next.runner };
      this.fromElapsed = next.elapsed;
      this.duration = CLIMB_FRAME_MS;
      for (const prop of next.props) {
        const { x, distance, height, angle } = prop;
        prop.previous = { x, distance, height, angle };
      }
    }
    this.receivedAt = now;
  }
}
