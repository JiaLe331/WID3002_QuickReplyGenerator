import { test, expect } from '@playwright/test'

test('settings/models page renders both model cards', async ({ page }) => {
  await page.goto('/settings/models')
  await expect(page.getByRole('heading', { name: 'AI models' })).toBeVisible()
  await expect(page.getByText('Qwen3-1.7B (base)')).toBeVisible()
  await expect(page.getByText('Qwen3-1.7B (fine-tuned)')).toBeVisible()
  // Privacy line.
  await expect(page.getByText(/run entirely in your browser/i)).toBeVisible()
})

test('settings/calendar seeds + renders 3 demo events on first visit', async ({ page }) => {
  await page.goto('/settings/calendar')
  await expect(page.getByRole('heading', { name: 'Fake calendar' })).toBeVisible()
  // Seeded titles
  await expect(page.getByText('Team standup')).toBeVisible()
  await expect(page.getByText('Lunch w/ Hao Wen')).toBeVisible()
  await expect(page.getByText('Gym')).toBeVisible()
})
