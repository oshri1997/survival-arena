import { expect, test } from 'vitest';
import {
  HOLD_TIME,
  OPENING_SECONDS,
  OPENING_START,
  Run,
  STEP,
  SUMMIT,
  summitStage,
} from '../src/climb/Run';

const idle = { drive: 0, lateral: 0, jump: false };

test('a falling hauler stuns and pushes the runner down the ramp', () => {
  const run = new Run(() => 0.5);
  run.runner.distance = 55;
  run.drop('hauler', 0, 55);
  const prop = run.props[0];
  prop.height = 0.1;
  prop.dropSpeed = 10;
  run.step({ ...idle, drive: 1 });
  expect(run.stun).toBeGreaterThan(0);
  expect(run.impacts).toHaveLength(2);
  expect(prop.previous.height).toBe(0.1);
  expect(prop.height).toBe(0);
  run.step(idle);
  expect(prop.previous.distance).toBe(55);
  expect(prop.distance).toBeLessThan(prop.previous.distance);
  for (let i = 0; i < 28; i++) run.step(idle);
  expect(run.runner.distance).toBeLessThan(51);
});

test('a jump clears a grounded barrel and an edge slip rolls back onto the track', () => {
  const run = new Run(() => 0.5);
  run.runner.distance = 35;
  run.runner.height = 1.8;
  run.drop('barrel', 0, 35);
  run.props[0].height = 0;
  run.step({ ...idle, lateral: 1 });
  expect(run.stun).toBe(0);
  for (let i = 0; i < 240 && run.falls === 0; i++) run.step({ ...idle, lateral: 1 });
  expect(run.falls).toBe(1);
  expect(run.runner.tumble).toBeGreaterThan(0);
  for (let i = 0; i < 100; i++) run.step(run.autoInput());
  expect(run.runner.tumble).toBe(0);
  expect(run.runner.distance).toBeGreaterThan(25);
  expect(run.runner.distance).toBeLessThan(35);
  const recoveredAt = run.runner.distance;
  for (let i = 0; i < 60; i++) run.step(run.autoInput());
  expect(run.runner.distance).toBeGreaterThan(recoveredAt + 2);
});

test('the runner anticipates a grounded boulder, crouches, jumps and lands', () => {
  const run = new Run(() => 0.5);
  run.runner.distance = 35;
  run.runner.speed = 4;
  run.drop('boulder', 0, 42);
  const rock = run.props[0];
  rock.height = 0;
  rock.rollingSpeed = 2;
  expect(run.autoInput().jump).toBe(false);
  for (let i = 0; i < 60 && !run.runner.windup; i++) run.step(run.autoInput());
  expect(run.runner.windup).toBeGreaterThan(0);
  expect(run.runner.height).toBe(0);
  expect(run.requestJump()).toBe(false);
  let highest = 0;
  for (let step = 0; step < 68; step++) {
    run.step(run.autoInput());
    highest = Math.max(highest, run.runner.height);
  }
  expect(highest).toBeGreaterThan(1.9);
  expect(run.runner.height).toBe(0);
  expect(run.runner.distance).toBeGreaterThan(39);
  expect(run.stun).toBe(0);
});

test('staying at the summit scores a win and proceeds to the next run', () => {
  const run = new Run(() => 0.5);
  run.runner.distance = SUMMIT;
  run.step({ ...idle, drive: 1 });
  run.hold = HOLD_TIME - STEP / 2;
  run.step(idle);
  expect(run.result).toBe('win');
  expect(run.wins).toBe(1);
  expect(run.best).toBe(SUMMIT);
  for (let i = 0; i < 280; i++) run.step(idle);
  expect(run.round).toBe(2);
  expect(run.result).toBeUndefined();
  expect(run.wins).toBe(1);
  expect(run.runner.distance).toBe(0);
});

test('the audience queue coalesces bursts and spaces drops', () => {
  const run = new Run(() => 0.5);
  const boost = { name: 'Viewer', effect: 'boost' } as const;
  for (let i = 0; i < 12; i++) expect(run.offer(boost)).toBe(true);
  expect(run.offer(boost)).toBe(true);
  expect(run.step(idle)).toEqual(boost);
  expect(run.step(idle)).toBeUndefined();
  for (let i = 0; i < 165; i++) run.step(idle);
  expect(run.boost).toBeGreaterThan(3);
  expect(run.boost).toBeLessThanOrEqual(7);
});

test('the summit requires ten uninterrupted seconds and the climb has no timeout', () => {
  const run = new Run(() => 0.99);
  run.elapsed = 1000;
  run.runner.distance = SUMMIT;
  const drive = { ...idle, drive: 1 };
  for (let tick = 0; tick < 400; tick++) run.step(drive);
  expect(run.wins).toBe(0);
  expect(summitStage(run.hold)).toBe(1);
  run.runner.distance -= 2;
  run.step(idle);
  expect(run.hold).toBe(0);
  run.runner.distance = SUMMIT;
  run.props.length = 0;
  for (let tick = 0; tick < 599; tick++) run.step(drive);
  expect(run.wins).toBe(0);
  for (let tick = 0; tick < 2; tick++) run.step(drive);
  expect(run.wins).toBe(1);
});
test('batched likes release a separate rock for every earned drop', () => {
  const run = new Run(() => 0.5);
  run.offer({ effect: 'boulder', name: 'Viewer', count: 25 });
  let drops = 0;
  for (let i = 0; i < 60 * 22; i++) if (run.step(idle)) drops++;
  expect(drops).toBe(25);
});

test('a full unaided 3 km climb has no generated hazards or early win', () => {
  const run = new Run();
  for (let i = 0; i < 60 * 750; i++) {
    run.step(run.autoInput());
    if (run.props.length) throw Error('unattributed obstacle');
  }
  expect(run.wins).toBe(0);
  expect(run.runner.distance).toBeGreaterThan(2990);
  for (let i = 0; i < 60 * 11; i++) run.step(run.autoInput());
  expect(run.wins).toBe(1);
});

test('runner collisions identify the obstacle and gift while a jump counts a clean dodge once', () => {
  const run = new Run(() => 0.5);
  run.runner.distance = 60;
  run.drop('boulder', 0, 60, { effect: 'boulder', name: 'Viewer', giftSeries: 'gift-1' });
  run.props[0].height = 0.1;
  run.props[0].dropSpeed = 10;
  run.step({ ...idle, drive: 1 });
  expect(run.impacts.map((impact) => impact.hit)).toEqual([
    undefined,
    { propId: 1, giftSeries: 'gift-1' },
  ]);

  run.restart();
  run.runner.distance = 60;
  run.runner.height = 1.8;
  run.drop('boulder', 0, 60);
  run.props[0].height = 0;
  for (let i = 0; i < 5; i++) run.step({ ...idle, drive: 1 });
  expect(run.dodges).toBe(1);
  expect(run.impacts).toEqual([]);
});

test('a close drop can catch the auto-runner and leaves time to roll and stand', () => {
  const run = new Run(() => 0.5);
  run.runner.distance = 110;
  run.runner.speed = 4;
  run.drop('tank', 0, 113);
  run.props[0].height = 0.4;
  for (let i = 0; i < 30 && !run.stun; i++) run.step(run.autoInput());
  const hitAt = run.runner.distance;
  expect(run.stun).toBeGreaterThan(1);
  expect(run.requestJump()).toBe(false);
  for (let i = 0; i < 44; i++) run.step(run.autoInput());
  expect(run.runner.tumble).toBeGreaterThan(0.4);
  expect(run.runner.distance).toBeLessThan(hitAt - 5);
  for (let i = 0; i < 57; i++) run.step(run.autoInput());
  expect(run.runner.tumble).toBe(0);
  expect(run.stun).toBe(0);
  const stoodAt = run.runner.distance;
  for (let i = 0; i < 60; i++) run.step(run.autoInput());
  expect(run.runner.distance).toBeGreaterThan(stoodAt + 2);
});

test('the opening puts the first summit within half a minute and starts the 3 km run after winning', () => {
  const run = new Run(() => 0.5, { opening: true });
  expect(run.runner.distance).toBe(OPENING_START);
  for (let step = 0; step < 26 * 60; step++) run.step(run.autoInput());
  expect(run.hold).toBeGreaterThan(0);
  expect(run.wins).toBe(0);
  for (let step = 0; step < 10 * 60; step++) run.step(run.autoInput());
  expect(run.result).toBe('win');
  expect(run.wins).toBe(1);
  for (let step = 0; step < 3 * 60; step++) run.step(run.autoInput());
  expect(run.round).toBe(2);
  expect(run.opening).toBe(false);
  expect(run.runner.distance).toBeLessThan(5);
});

test('a blocked opening ends after one minute and carries queued viewer actions into the 3 km run', () => {
  const run = new Run(() => 0.5, { opening: true });
  for (let step = 0; step < OPENING_SECONDS / STEP; step++) run.step(idle);
  expect(run.result).toBe('opening-timeout');
  expect(run.wins).toBe(0);

  run.offer({ name: 'Viewer', effect: 'boulder' });
  for (let step = 0; step < 3 / STEP + 2; step++) run.step(run.autoInput());
  expect(run.opening).toBe(false);
  expect(run.round).toBe(2);
  expect(run.runner.distance).toBeLessThan(5);
  expect(run.props[0]?.source?.name).toBe('Viewer');
});
