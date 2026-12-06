import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { createBattleServer } from '../../server/app';

test('the runner climbs automatically with only the spectator HUD on screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/climb.html?demo=1');
  await expect(page.locator('#ramp canvas')).toBeVisible();
  await expect(page.locator('#distance')).toHaveText(/^[1-9]\d* \/ 3000 m$/);
  await expect(page.locator('button,summary')).toHaveCount(0);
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
    app.live.bind({ roomId: 'browser-live', creatorId: 'host' });
    await expect(page.locator('#live-state')).toHaveText('LIVE');
    await expect(page.locator('.desk-controls')).toBeHidden();
    await expect(page.locator('.audience li')).toHaveCount(6);
    const distance = async () => Number.parseInt(await page.locator('#distance').innerText(), 10);
    await expect.poll(distance).toBeGreaterThanOrEqual(5);
    const before = await distance();

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('#live-state')).toHaveText('RECONNECTING');
    app.live.accept({
      id: 'follow-while-backgrounded',
      type: 'follow',
      roomId: 'browser-live',
      viewer: { id: 'viewer-1', name: 'Cliff Viewer', avatar: 'https://avatar.example/test.png' },
    });

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('#live-state')).toHaveText('LIVE');
    await expect(page.locator('html')).toHaveAttribute(
      'data-seen-prop-avatar',
      'https://avatar.example/test.png',
    );
    await expect.poll(distance).toBeGreaterThan(before);

    await page.reload();
    await expect(page.locator('#live-state')).toHaveText('LIVE');
    await expect.poll(distance).toBeGreaterThan(before);
  } finally {
    await app.close();
  }
});
