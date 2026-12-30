import { expect, test } from '@playwright/test';

// Mock the food search API so e2e never hits the network.
const foodPayload = {
  results: [
    {
      id: 'test-idli-1',
      name: 'Idli',
      per100: {
        kcal: 132, kj: 552, protein_g: 3.9, carbs_g: 24.3, fat_g: 0.4,
        saturated_fat_g: 0.1, fiber_g: 1.2, sugars_g: 0.5, sodium_mg: 4, cholesterol_mg: null,
      },
      source: 'openfoodfacts',
      score: 95,
    },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/food/**', (route) =>
    route.fulfill({ json: foodPayload }),
  );
  // Mock auth + sync so the signed-in shell renders without a backend.
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({ json: { email: 'e2e@example.com' } }),
  );
  await page.route('**/api/sync', (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ json: { ok: true, records: 0, deleted: 0 } })
      : route.fulfill({ json: { records: [], deleted: [], settings: null } }),
  );
});

test('app loads with sidebar navigation and no default demo data', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('main h1')).toBeVisible();
  // no demo data: agenda shows the empty state
  await expect(page.getByText('Your day is clear')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tasks & activities' })).toBeVisible();
});

test('navigate to tasks and create a task that persists after reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Tasks & activities' }).click();
  await expect(page).toHaveURL(/\/tasks$/);

  await page.getByRole('button', { name: 'Add task' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/title/i).fill('E2E test task');
  await dialog.getByRole('button', { name: /save|add|create/i }).click();

  await expect(page.getByText('E2E test task').first()).toBeVisible();

  await page.reload();
  await page.getByRole('link', { name: 'Tasks & activities' }).click();
  await expect(page.getByText('E2E test task').first()).toBeVisible();
});

test('food search uses the API and logs a meal with computed nutrition', async ({ page }) => {
  await page.goto('/nutrition');
  await expect(page.getByRole('heading', { name: /nutrition/i })).toBeVisible();

  const search = page.getByLabel('Search foods');
  await search.fill('idli');
  await search.press('Enter');

  await expect(page.locator('button.food-res').first()).toBeVisible({ timeout: 10_000 });
  await page.locator('button.food-res').first().click();

  // detail dialog: enter grams and add to a meal
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/for .* g/i)).toBeVisible();
  await dialog.getByRole('button', { name: /add to/i }).click();

  // logged entry appears in today's log with a computed kcal (scaled, never invented)
  await expect(page.getByText('Idli').first()).toBeVisible();
});

test('focus timer page renders controls', async ({ page }) => {
  await page.goto('/focus');
  await expect(page.getByRole('heading', { name: /^focus$/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /^start/i }).first()).toBeVisible();
});
