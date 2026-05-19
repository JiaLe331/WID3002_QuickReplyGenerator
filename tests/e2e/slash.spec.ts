import { test, expect } from '@playwright/test'

const USER = {
  id: '00000000-0000-0000-0000-000000000003',
  username: 'Zi Yang',
  is_online: true,
  last_seen: new Date().toISOString(),
  created_at: new Date().toISOString(),
}
const CONTACT_ID = '00000000-0000-0000-0000-000000000002'

// Skipped in CI / headless smoke: requires the contact UUID to exist in the
// configured Supabase `users` table. Run manually with seeded DB to verify
// the ephemeral bubble end-to-end.
test.skip('/calendar slash command renders ephemeral local-only bubble', async ({ page }) => {
  await page.addInitScript((u) => {
    sessionStorage.setItem('chatnow_user', JSON.stringify(u))
  }, USER)

  // Pre-seed calendar so /calendar has something to show.
  await page.addInitScript(() => {
    localStorage.setItem(
      'chatnow.calendar',
      JSON.stringify([
        {
          id: 'evt-1',
          title: 'Demo event',
          start: new Date(Date.now() + 3600_000).toISOString(),
          end: new Date(Date.now() + 7200_000).toISOString(),
        },
      ]),
    )
  })

  await page.goto(`/chat/${CONTACT_ID}`)
  // Wait until the input is present (chat may briefly render loader before contact loads).
  const input = page.getByPlaceholder('Type a message...')
  await expect(input).toBeVisible({ timeout: 10_000 })
  await input.fill('/calendar')
  await page.keyboard.press('Enter')

  // The ephemeral bubble shows the privacy badge.
  await expect(page.getByText('only visible to you')).toBeVisible({ timeout: 5_000 })
  await expect(page.getByText('Demo event')).toBeVisible()
})
