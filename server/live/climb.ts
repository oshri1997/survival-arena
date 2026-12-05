import { CLIMB_GIFTS, type AudienceAction, type ClimbMessage } from '../../src/climb/contracts';
import type { EventResult } from '../../src/teams/Battle';
import type { LiveBinding, LiveEvent } from './contracts';

type Receipt = EventResult & { duplicate: boolean };

/** Converts committed, deduplicated room events into small on-stream actions. */
export class ClimbAudience {
  private roomId?: string;
  private likes = 0;
  private nextRock = 0;

  constructor(private readonly send: (message: ClimbMessage) => void) {}

  bind(roomId?: string) {
    if (this.roomId === roomId) return;
    if (this.roomId && roomId) this.send({ type: 'status', live: false });
    this.roomId = roomId;
    this.likes = this.nextRock = 0;
    this.send(this.status());
  }

  status(): ClimbMessage {
    return { type: 'status', live: Boolean(this.roomId) };
  }

  accept(event: LiveEvent, binding: LiveBinding, result: Receipt, now = Date.now()) {
    if (!result.accepted || result.duplicate || event.roomId !== this.roomId) return;
    let effect: AudienceAction['effect'];
    let count = 1;
    switch (event.type) {
      case 'chat':
        if (event.message.trim().toLowerCase() !== 'rock' || now < this.nextRock) return;
        this.nextRock = now + 1450;
        effect = 'boulder';
        break;
      case 'follow':
        effect = 'hauler';
        break;
      case 'like': {
        const accumulated = this.likes + event.count;
        this.likes = accumulated % 10;
        count = Math.floor(accumulated / 10);
        if (!count) return;
        this.send({
          type: 'action',
          action: {
            effect: 'boulder',
            name: event.viewer.name,
            avatar: event.viewer.avatar,
            count,
          },
        });
        return;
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
    this.send({
      type: 'action',
      action: { effect, name, avatar, ...(count > 1 ? { count } : {}) },
    });
  }
}
