import { expect, test } from '@playwright/test';

test('Summit Rush renders a keyboard-playable 3D run and accepts practice drops', async ({
  page,
}) => {
  await page.setViewportSize({ width: 850, height: 720 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/climb.html?demo=1');
  await expect(page.locator('#ramp canvas')).toBeVisible();
  await expect(page.getByText('Reach the summit')).toBeVisible();
  await expect(page.locator('#distance')).toHaveText('0 / 96 m');
  await page.keyboard.down('w');
  await expect(page.locator('#distance')).not.toHaveText('0 / 96 m');
  await page.keyboard.up('w');
  await page.getByText('Test effects').click();
  await page.getByRole('button', { name: /Meteor/ }).click();
  await expect(page.locator('#action-effect')).toHaveText('Meteor strike');
  await expect(page.locator('#action-name')).toHaveText('Practice');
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
          action: { name: 'Cliff Viewer', effect: 'hauler' },
        }),
      );
  });
  await page.goto('/climb.html?broadcast=1&auto=1');
  await expect(page.locator('#ramp canvas')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#live-state')).toHaveText('LIVE', { useInnerText: true });
  await expect(page.locator('.desk-controls')).toBeHidden();
  await expect(page.locator('.audience li')).toHaveCount(3);
  action?.();
  await expect(page.locator('#action-name')).toHaveText('Cliff Viewer');
  await expect(page.locator('#action-effect')).toHaveText('Heavy hauler');
});
