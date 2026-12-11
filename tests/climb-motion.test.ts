import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { LiveMotion, mixPose } from '../src/climb/LiveMotion';
import { Run } from '../src/climb/Run';
import { makeCourier } from '../src/climb/Models';
import { CourierMotion } from '../src/climb/Motion';

function frame(distance: number) {
  const run = new Run();
  run.elapsed = distance / 4;
  run.runner.distance = distance;
  run.drop('boulder', 0, distance + 5);
  return run;
}

test('batched LIVE packets keep the runner and obstacles on their displayed trajectories', () => {
  const motion = new LiveMotion();
  let current = frame(512);
  motion.receive(current, current, 0);
  // Four packets arrive together after the connection briefly stalls.
  for (let i = 1; i <= 4; i++) {
    const next = frame(512 + i * 0.2);
    motion.receive(current, next, 200);
    expect(motion.previous?.distance).toBe(512);
    expect(next.props[0].previous.distance).toBe(517);
    current = next;
  }
  const pose = { ...current.runner };
  mixPose(motion.previous!, current.runner, motion.alpha(216), pose);
  expect(pose.distance).toBeGreaterThan(512);
  expect(pose.distance).toBeLessThan(512.1);
  const next = frame(513);
  motion.receive(current, next, 216);
  expect(motion.previous?.distance).toBe(pose.distance);
  expect(motion.alpha(430)).toBe(1);
});

test('a respawn or a fresh connection immediately adopts the authoritative position', () => {
  const motion = new LiveMotion();
  const nearStart = frame(2);
  motion.receive(nearStart, nearStart, 10);
  nearStart.falling = 0.01;
  motion.receive(nearStart, frame(0), 60);
  expect(motion.previous?.distance).toBe(0);
  motion.reset();
  motion.receive(frame(0), frame(900), 70);
  expect(motion.previous?.distance).toBe(900);
});

test('Juno faces the camera with his whole rig and turns uphill when the opening starts', () => {
  const rig = makeCourier();
  const motion = new CourierMotion(rig);
  const waiting = new Run();
  motion.draw(waiting.runner, waiting, 0, 1 / 60);
  rig.root.updateMatrixWorld(true);

  const front = (joint: typeof rig.root) =>
    new Vector3(0, 0, -1).transformDirection(joint.matrixWorld);
  for (const joint of [rig.body, rig.head, ...rig.boots])
    expect(front(joint).z).toBeGreaterThan(0.9);
  for (const boot of rig.boots) expect(front(boot).y).toBeLessThan(-0.25);

  const opening = new Run(undefined, { opening: true });
  opening.step(opening.autoInput());
  motion.draw(opening.runner, opening, 1 / 60, 1 / 60);
  rig.root.updateMatrixWorld(true);
  for (const joint of [rig.body, rig.head, ...rig.boots]) expect(front(joint).z).toBeLessThan(-0.9);
  for (const boot of rig.boots) expect(front(boot).y).toBeGreaterThan(0.25);
});

test('loading Johnny preserves the authored eyelid orientation while carrying over the blink', () => {
  const fallback = makeCourier();
  const incoming = makeCourier();
  const motion = new CourierMotion(fallback);
  fallback.eyes[0].rotation.y = 0.37;
  fallback.eyes[0].scale.y = 0.55;
  incoming.eyes[0].rotation.set(0, 0, 0);

  motion.replaceRig(incoming);

  expect(incoming.eyes[0].rotation.y).toBe(0);
  expect(incoming.eyes[0].scale.y).toBe(0.55);
});
