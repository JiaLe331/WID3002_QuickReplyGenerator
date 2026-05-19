import { test, expect } from '@playwright/test'

test('settings/models page renders both model cards', async ({ page }) => {
  await page.goto('/settings/models')
  await expect(page.getByRole('heading', { name: 'AI models' })).toBeVisible()
  await expect(page.getByText('Qwen3-1.7B (base)')).toBeVisible()
  await expect(page.getByText('Qwen3-1.7B (fine-tuned)')).toBeVisible()
  // Privacy line.
  await expect(page.getByText(/run entirely in your browser/i)).toBeVisible()
})

test('settings/calendar renders day-grid + add button', async ({ page }) => {
  await page.goto('/settings/calendar')
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible()
  // shadcn day picker uses role="grid" for the month view.
  await expect(page.locator('[role="grid"]')).toBeVisible()
  await expect(page.getByRole('button', { name: '+ Add event' })).toBeVisible()
})
