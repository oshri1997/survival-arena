import { expect, test } from '@playwright/test';

test('the runner climbs automatically with only the spectator HUD on screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/climb.html?demo=1');
  await expect(page.locator('#ramp canvas')).toBeVisible();
  await expect(page.locator('#distance')).toHaveText(/^[1-9]\d* \/ 3000 m$/);
  await expect(page.locator('button,summary')).toHaveCount(0);
  await expect(page.locator('#wins')).toHaveText('0');
  await expect(page.locator('#hold')).toBeHidden();
  await expect(page.locator('.audience')).toContainText('10 likes');
  expect(errors).toEqual([]);
});

test('portrait capture hides the keyboard controls and displays received live actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let action: (() => void) | undefined;
  await page.routeWebSocket('**/api/climb/socket', (socket) => {
    socket.send(JSON.stringify({ type: 'status', live: true }));
    action = () =>
      socket.send(
        JSON.stringify({
          type: 'action',
          action: {
            name: 'Cliff Viewer',
            avatar: 'https://avatar.example/test.png',
            effect: 'hauler',
          },
        }),
      );
  });
  await page.goto('/climb.html?broadcast=1&auto=1');
  await expect(page.locator('#ramp canvas')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#live-state')).toHaveText('LIVE', { useInnerText: true });
  await expect(page.locator('.desk-controls')).toBeHidden();
  await expect(page.locator('.audience li')).toHaveCount(6);
  await page.route('https://avatar.example/test.png', (route) =>
    route.fulfill({ path: 'public/assets/gifts/5655.webp', contentType: 'image/webp' }),
  );
  action?.();
  await expect(page.locator('.prop-label img').first()).toHaveAttribute(
    'src',
    'https://avatar.example/test.png',
  );
  await expect(page.locator('#action-name')).toHaveText('Cliff Viewer');
  await expect(page.locator('#action-effect')).toHaveText('Heavy hauler');
});
