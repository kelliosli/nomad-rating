import { expect, test } from '@playwright/test'

test('the first player page load survives a non-array calls response', async ({ page }) => {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        user: { id: 1, email: 'player@example.test', role: 'user', locale: 'ru' },
        player: { id: 2, first_name: 'Тестовый', last_name: 'Игрок', city: 'Алматы', rating: 1200 },
        clubs: [],
      },
    }),
  )

  const callsUrl = '**/api/my/calls'
  const call = {
    matchId: 101,
    tournamentId: 102,
    title: 'Тестовый турнир',
    status: 'called',
    table: 5,
    side: 'home',
    opponent: 'Тестовый соперник',
    myAnswer: 'delivered',
    scoreEntry: 'staff',
    rules: { winsNeeded: 2, pointsToWin: 11 },
    reportedScore: null,
    reportedByMe: false,
  }
  let calls: unknown = { calls: [] }
  await page.route(callsUrl, (route) => route.fulfill({ json: calls }))
  await page.route('**/api/tournaments/102/matches/101/respond', (route) => {
    if (route.request().postDataJSON().answer === 'going') calls = []
    return route.fulfill({ json: { ok: true } })
  })

  await Promise.all([page.waitForResponse(callsUrl), page.goto('/me')])
  await expect(page.getByRole('heading', { name: 'Кабинет игрока' })).toBeVisible()
  await page.getByRole('button', { name: 'Тестовый Игрок' }).click()
  await expect(page.getByRole('menu')).toBeVisible()

  calls = [call]
  await page.reload()
  const popup = page.getByRole('alertdialog', { name: 'Вас вызывают к столу' })
  await expect(popup.getByText('Стол № 5')).toBeVisible()
  await popup.getByRole('button', { name: 'Иду' }).click()
  await expect(popup).toBeHidden()
})
