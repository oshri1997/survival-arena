import {
  CLIMB_GIFTS,
  type AudienceAction,
  type ClimbMessage,
  type ClimbStateMessage,
} from '../../src/climb/contracts';
import { Run, STEP } from '../../src/climb/Run';
import type { EventResult } from '../../src/teams/Battle';
import type { LiveBinding, LiveEvent } from './contracts';

type Receipt = EventResult & { duplicate: boolean };

/** Converts committed, deduplicated room events into small on-stream actions. */
export class ClimbAudience {
  private roomId?: string;
  private likes = 0;
  private run?: Run;
  private lastTick = 0;
  private accumulator = 0;

  constructor(private readonly send: (message: ClimbMessage) => void) {}

  bind(roomId?: string) {
    if (this.roomId === roomId) return;
    if (this.roomId && roomId) this.send({ type: 'status', live: false });
    this.roomId = roomId;
    this.likes = 0;
    this.run = roomId ? new Run() : undefined;
    this.lastTick = performance.now();
    this.accumulator = 0;
    this.send(this.status());
  }

  status(): ClimbMessage {
    return { type: 'status', live: Boolean(this.roomId) };
  }

  jump() {
    return this.run?.requestJump() ?? false;
  }

  snapshot(action?: AudienceAction): ClimbStateMessage | undefined {
    if (!this.run) return;
    const { runner, props, impacts, hold, wins, round, elapsed, stun, falling, result } = this.run;
    return {
      type: 'state',
      frame: { runner, props, impacts, hold, wins, round, elapsed, stun, falling, result },
      action,
    };
  }

  tick(now = performance.now()) {
    const run = this.run;
    if (!run) return;
    this.accumulator += Math.min((now - this.lastTick) / 1000, 0.5);
    this.lastTick = now;
    let action: AudienceAction | undefined;
    while (this.accumulator >= STEP) {
      action = run.step(run.autoInput()) ?? action;
      this.accumulator -= STEP;
    }
    this.send(this.snapshot(action)!);
    run.impacts.length = 0;
  }

  accept(event: LiveEvent, binding: LiveBinding, result: Receipt) {
    if (!result.accepted || result.duplicate || event.roomId !== this.roomId) return;
    let effect: AudienceAction['effect'];
    let count = 1;
    switch (event.type) {
      case 'follow':
        effect = 'hauler';
        break;
      case 'like': {
        const accumulated = this.likes + event.count;
        this.likes = accumulated % 10;
        count = Math.floor(accumulated / 10);
        if (!count) return;
        effect = 'boulder';
        break;
      }
      case 'gift': {
        // A processed partial streak can contain fewer units than the provider's cumulative count.
        // A message deferred until a stable final receipt has no requested units yet.
        if (
          !binding.creatorId ||
          binding.creatorId !== event.recipientId ||
          !result.details?.requested
        )
          return;
        const gift = CLIMB_GIFTS.find((item) => item.id === event.giftId);
        if (!gift) return;
        effect = gift.effect;
        count = gift.units * result.details.requested;
        break;
      }
      default:
        return;
    }
    const { name, avatar } = event.viewer;
    const action = {
      effect,
      name,
      avatar,
      ...(count > 1 || event.type === 'like' ? { count } : {}),
    };
    this.run?.offer(action);
    this.send({ type: 'action', action });
  }
}
