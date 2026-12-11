import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { createBattleServer } from '../../server/app';

test('the runner climbs automatically with only the spectator HUD on screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/climb.html?demo=1');
  await expect(page.locator('#ramp canvas')).toHaveAttribute('data-courier', 'johnny');
  await expect(page.locator('#distance')).toHaveText(/^[1-9]\d* \/ 3000 m$/);
  await expect(page.locator('button,summary')).toHaveCount(0);
  await expect(page.locator('.race-hud .audience li')).toHaveCount(6);
  await expect(page.locator('#wins')).toHaveText('0');
  await expect(page.locator('#hold')).toBeHidden();
  await expect(page.locator('.audience')).toContainText('10 likes');
  const startedAt = await page.evaluate(() =>
    Number(localStorage.getItem('summit-rush.demo-start.v1')),
  );
  expect(startedAt).toBeGreaterThan(0);
  await page.clock.setFixedTime(startedAt + 10000);
  await page.reload();
  await expect
    .poll(async () => Number.parseInt(await page.locator('#distance').innerText(), 10))
    .toBeGreaterThan(35);
  expect(errors).toEqual([]);
});

test('crossing course sections reuses the road buffers through the whole climb', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const original = gl.bufferData;
    let uploads = 0;
    gl.bufferData = new Proxy(original, {
      apply(target, context: WebGL2RenderingContext, args) {
        const data = args[1];
        // Each large matrix buffer holds the transforms for one batch of road pieces.
        if (
          args[0] === context.ARRAY_BUFFER &&
          data instanceof Float32Array &&
          data.length % 16 === 0 &&
          data.byteLength >= 4096
        )
          uploads++;
        return Reflect.apply(target, context, args);
      },
    });
    Object.defineProperty(window, 'roadTestUploads', { get: () => uploads });
  });
  await page.goto('/climb.html?demo=1');
  await expect(page.locator('#ramp canvas')).toHaveAttribute('data-courier', 'johnny');
  const started = await page.evaluate(() =>
    Number(localStorage.getItem('summit-rush.demo-start.v1')),
  );
  const uploads = () => page.evaluate(() => Reflect.get(window, 'roadTestUploads') as number);
  const advance = async (meters: number) => {
    await page.clock.setFixedTime(started + meters * 250 + 125);
    await expect
      .poll(async () =>
        Math.abs(parseInt(await page.locator('#distance').innerText(), 10) - meters),
      )
      .toBeLessThanOrEqual(1);
  };
  await advance(80);
  const initial = await uploads();
  expect(initial).toBeGreaterThan(0);
  for (const distance of [145, 289, 595, 1480, 2800, 3000]) {
    await advance(distance);
    expect(await uploads()).toBe(initial);
  }
});

test('portrait capture resumes the same LIVE run and shows drops made while away', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const app = createBattleServer({
    adminKey: 'browser-test-admin',
    eventKey: 'browser-test-events',
    statePath: ':memory:',
    distPath: resolve('dist'),
    seedDemo: false,
    liveCollector: true,
  });
  await new Promise<void>((ready) => app.server.listen(0, '127.0.0.1', ready));
  try {
    const { port } = app.server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/climb.html?broadcast=1&auto=1`;
    await page.route('https://avatar.example/test.png', (route) =>
      route.fulfill({ path: 'public/assets/gifts/5655.webp', contentType: 'image/webp' }),
    );
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const avatar = document.querySelector<HTMLImageElement>('.prop-label img');
        if (avatar) document.documentElement.dataset.seenPropAvatar = avatar.src;
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(url);
    await expect(page.locator('#ramp canvas')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#live-state')).toHaveText('WAITING FOR LIVE');
    await expect(page.locator('#opening-clock')).toBeHidden();
    app.live.bind({ roomId: 'browser-live', creatorId: 'host' });
    await expect(page.locator('#live-state')).toHaveText('LIVE');
    await expect(page.locator('.desk-controls')).toBeHidden();
    await expect(page.locator('.audience li')).toHaveCount(6);
    await expect(page.locator('#progress-label')).toHaveText('OPENING');
    const remaining = async () => Number.parseInt(await page.locator('#distance').innerText(), 10);
    await expect.poll(remaining).toBeLessThanOrEqual(95);
    const before = await remaining();

    await page.exposeFunction('followWhileAway', () => {
      app.live.accept({
        id: 'follow-while-backgrounded',
        type: 'follow',
        roomId: 'browser-live',
        viewer: { id: 'viewer-1', name: 'Cliff Viewer', avatar: 'https://avatar.example/test.png' },
      });
    });
    const backgroundStatus = await page.evaluate(async () => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const status = document.querySelector('#live-state')?.textContent;
      await (Reflect.get(window, 'followWhileAway') as () => Promise<void>)();
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      return status;
    });
    expect(backgroundStatus).toBe('RECONNECTING');
    await expect(page.locator('#live-state')).toHaveText('LIVE');
    await expect(page.locator('html')).toHaveAttribute(
      'data-seen-prop-avatar',
      'https://avatar.example/test.png',
    );
    await expect.poll(remaining).toBeLessThan(before);

    await page.reload();
    await expect(page.locator('#live-state')).toHaveText('LIVE');
    await expect.poll(remaining).toBeLessThan(before);
  } finally {
    await app.close();
  }
});

test('summit rehearsal shows the center countdown and plays Johnny after a tap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = new Proxy(original, {
      apply(target, context, args) {
        document.documentElement.dataset.voicePlayed = 'yes';
        return Reflect.apply(target, context, args);
      },
    });
  });
  const start = new Date();
  await page.clock.setFixedTime(start);
  const clip = page.waitForResponse('**/assets/juno/summit.mp3');
  await page.goto('/climb.html?demo=1&rehearsal=1');
  await expect(page.locator('#ramp canvas')).toHaveAttribute('data-courier', 'johnny');
  // A viewport click gives Web Audio a genuine input even while the renderer warms up.
  await page.mouse.click(195, 422);
  expect((await clip).ok()).toBe(true);
  await expect(page.locator('button')).toHaveCount(0);
  await page.clock.setFixedTime(new Date(+start + 11100));
  await expect(page.locator('#clock')).toHaveText('3');
  await expect(page.locator('#juno-caption')).toContainText('Made it!');
  await expect(page.locator('html')).toHaveAttribute('data-voice-played', 'yes');
  const gifts = (await page.locator('.audience').boundingBox())!;
  const timer = (await page.locator('#hold').boundingBox())!;
  expect(gifts.y + gifts.height).toBeLessThan(timer.y);
  expect(timer.y + timer.height / 2).toBeGreaterThan(844 * 0.4);
  await page.clock.setFixedTime(new Date(+start + 14500));
  await expect(page.locator('#clock')).toHaveText('2');
  await page.clock.setFixedTime(new Date(+start + 17800));
  await expect(page.locator('#clock')).toHaveText('1');
  await page.clock.setFixedTime(new Date(+start + 21000));
  await expect(page.locator('#wins')).toHaveText('1');
});

test('the opening rehearsal shows distance to the top and then starts the full climb', async ({
  page,
}) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  await page.goto('/climb.html?demo=1&opening=1');
  await expect(page.locator('#opening-clock')).toHaveText('1:00');
  await expect(page.locator('#distance')).toHaveText('100 m to top');
  await page.clock.setFixedTime(start + 26000);
  await expect(page.locator('#hold')).toBeVisible();
  await expect(page.locator('#opening-clock')).toHaveText('0:34');
  await page.clock.setFixedTime(start + 36000);
  await expect(page.locator('#race-result')).toContainText('3 km climb up next');
  await page.clock.setFixedTime(start + 39000);
  await expect(page.locator('#opening-clock')).toBeHidden();
  await expect(page.locator('#distance')).toHaveText(/^[0-5] \/ 3000 m$/);
  await expect(page.locator('#wins')).toHaveText('1');
});
