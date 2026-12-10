import { expect, test } from 'vitest';
import { ClimbAudience } from '../server/live/climb';
import type { ClimbMessage } from '../src/climb/contracts';

test('a crowd reaction needs likes from three different viewers in the current room', () => {
  const messages: ClimbMessage[] = [];
  const climb = new ClimbAudience((message) => messages.push(message));
  const room = { roomId: 'room' };
  climb.bind(room.roomId);
  const like = (viewer: string, count: number, time: number, duplicate = false) =>
    climb.accept(
      {
        type: 'like',
        id: String(time),
        roomId: room.roomId,
        viewer: { id: viewer, name: viewer },
        count,
      },
      room,
      { accepted: true, duplicate },
      time,
    );
  const reactions = () => messages.filter((message) => message.type === 'reaction');

  like('alice', 100, 0);
  like('bob', 20, 8900);
  like('charlie', 10, 9000, true);
  expect(reactions()).toHaveLength(0);

  like('charlie', 6, 9200);
  expect(reactions()).toHaveLength(0);
  like('dave', 4, 9300);
  expect(reactions()).toEqual([{ type: 'reaction', cue: 'crowd' }]);
  like('bob', 10, 10000);
  like('charlie', 10, 10001);
  like('dave', 10, 10002);
  expect(reactions()).toHaveLength(1);

  climb.bind(undefined);
  climb.bind(room.roomId);
  like('bob', 10, 11000);
  like('charlie', 10, 11001);
  like('dave', 10, 11002);
  expect(reactions()).toHaveLength(2);
});
