import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { apiAs, createPublishedTournament, json, loginAs, smashIds } from '../support/api'

type Conduct = {
  tournament: { status: string }
  tables: { match: { id: number; status: string } | null }[]
  queue: { id: number }[]
}

const conduct = async (api: APIRequestContext, id: number) => json<Conduct>(await api.get(`/api/tournaments/${id}/conduct`))

test('creating a tournament opens attendance before format and start', async ({ page }) => {
  await loginAs(page.request, 'organizer')
  await page.goto('/manage/tournaments')
  await page.getByRole('link', { name: '+ Создать турнир' }).click()
  await page.getByLabel('Название').fill(`E2E новый турнир ${Date.now()}`)
  await page.locator('input[name="date"]').fill(new Date(Date.now() + 24 * 86400000).toISOString().slice(0, 10))
  await page.getByRole('button', { name: 'Создать турнир' }).click()

  await expect(page).toHaveURL(/\/manage\/tournaments\/\d+\/conduct$/)
  await expect(page.getByRole('heading', { name: 'Явка', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Назад', exact: true })).toBeVisible()
  await expect(page.locator('.topbar, .subnav')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Отметить всех' })).toBeDisabled()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('button', { name: 'Подтвердить состав' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Подтвердить состав' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '2. Посев' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '3. Формат турнира' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '4. Старт' })).toBeDisabled()
})

test('a small round-robin tournament is run from the conduct screen and rated', async ({ page, playwright }) => {
  const organizer = await apiAs(playwright, 'organizer')
  const ids = await smashIds(organizer)
  const t = await createPublishedTournament(organizer, ids, { title: `E2E круговой ${Date.now() % 100000}`, maxParticipants: 8, startsInDays: 20 })
  const { startsAt } = await json<{ startsAt: string }>(await organizer.get(`/api/tournaments/${t.id}`))
  const category = await json<{ id: number }>(await organizer.post(`/api/clubs/${ids.clubId}/tournaments`, {
    data: {
      title: 'Вторая категория', parentId: t.id, hallId: ids.hallId, maxParticipants: 4, fee: 0,
      startsAt, template: 'round_robin',
    },
  }), 201)
  const list = (await json<{ items: { id: number }[] }>(await organizer.get('/api/players?limit=30&rttf=false'))).items.slice(10, 14)
  for (const [index, p] of list.entries()) {
    await json(await organizer.post(`/api/tournaments/${t.id}/entries/manual`, {
      data: { playerId: p.id, checkin: index < 3 },
    }), 201)
  }

  const base = `/api/tournaments/${t.id}`
  await json(await organizer.post(`${base}/start`, { data: {} }), 409)
  await json(await organizer.patch(base, { data: { template: 'round_robin' } }), 409)

  await loginAs(page.request, 'organizer')
  await page.goto(`/manage/tournaments/${t.id}`)
  await page.getByRole('link', { name: 'Подготовить турнир' }).click()
  const categories = page.getByRole('navigation', { name: 'Категории', exact: true })
  await categories.getByRole('link', { name: 'Вторая категория' }).click()
  await expect(page).toHaveURL(`/manage/tournaments/${category.id}/conduct`)
  await expect(categories.getByRole('link', { name: 'Вторая категория' })).toHaveAttribute('aria-current', 'page')
  await categories.getByRole('link', { name: 'Основная' }).click()
  await expect(page).toHaveURL(`/manage/tournaments/${t.id}/conduct`)
  const confirm = page.getByRole('button', { name: 'Подтвердить состав' })
  const saveSeeding = page.getByRole('button', { name: 'Сохранить посев' })
  const saveFormat = page.getByRole('button', { name: 'Продолжить', exact: true })
  await expect(page.getByRole('button', { name: '3. Формат турнира' })).toBeDisabled()
  await expect(page.getByText('В зале: 3')).toBeVisible()
  await confirm.click()
  await expect(saveSeeding).toBeVisible()
  await saveSeeding.click()
  await expect(page.getByText('Формат рассчитывается по подтверждённому составу: 3.')).toBeVisible()
  const firstPrep = await json<{ preparation: { version: string } }>(await organizer.get(`${base}/preparation`))
  await json(await organizer.post(`${base}/start`, { data: { version: firstPrep.preparation.version } }), 409)

  await page.getByRole('button', { name: '1. Явка' }).click()
  const checkInAll = page.getByRole('button', { name: 'Отметить всех' })
  await checkInAll.click()
  await expect(confirm).toBeVisible()
  await expect(page.getByRole('button', { name: '3. Формат турнира' })).toBeDisabled()
  await expect(page.getByText('В зале: 4')).toBeVisible()
  await expect(checkInAll).toBeDisabled()
  await json(await organizer.patch(base, { data: { template: 'round_robin', preparationVersion: firstPrep.preparation.version } }), 409)

  await confirm.click()
  const order = page.locator('.tournament-preparation__order li > span:first-child')
  const second = await order.nth(1).innerText()
  await page.getByRole('button', { name: `Выше в посеве: ${second}`, exact: true }).click()
  await expect(order.first()).toHaveText(second)
  await saveSeeding.click()
  const formatForFour = page.getByText('Формат рассчитывается по подтверждённому составу: 4.')
  await expect(formatForFour).toBeVisible()
  await page.reload()
  await expect(formatForFour).toBeVisible()
  await page.getByRole('button', { name: /^2\. / }).click()
  await expect(order.first()).toHaveText(second)
  await page.getByRole('button', { name: '3. Формат турнира' }).click()
  await page.getByRole('combobox', { name: 'Шаблон', exact: true }).selectOption('round_robin')
  await expect(page.getByText(/^6 Матчей/iu)).toBeVisible()
  await saveFormat.click()
  await expect(page.getByRole('heading', { name: 'Готово к старту' })).toBeVisible()
  const ready = await json<{ preparation: { version: string; order: number[] } }>(await organizer.get(`${base}/preparation`))
  await page.getByRole('button', { name: 'Старт', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Да' }).click()
  await expect(page.getByRole('heading', { name: 'Управлять матчами', exact: true })).toBeVisible()
  await json(await organizer.post(`${base}/start`, { data: { version: ready.preparation.version } }))
  const started = await json<{ entries: { entryId: number; seed: number }[] }>(await organizer.get(`${base}/conduct`))
  expect(started.entries.map((entry) => entry.entryId)).toEqual(ready.preparation.order)

  const board = page.locator('.conduct-board__main')
  const sections = page.getByRole('navigation', { name: 'Разделы', exact: true })
  await expect(board.getByRole('button', { name: 'Добавить игрока' })).toHaveCount(0)
  await sections.getByRole('button', { name: 'Участники', exact: true }).click()
  const roster = board.getByRole('region', { name: 'Участники', exact: true })
  await expect(roster.getByRole('button', { name: 'Добавить игрока' })).toBeVisible()
  await expect(roster.getByRole('button', { name: 'Заменить', exact: true })).toHaveCount(4)
  await sections.getByRole('button', { name: 'Зал', exact: true }).click()
  await expect(roster).toHaveCount(0)

  await page.getByRole('button', { name: /^Вызвать → \d+$/ }).first().click()
  const card = page.locator('.conduct-hall__active .conduct-hall__row.is-called')
  await expect(card).toHaveCount(1)
  await card.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Начали' }).click()
  const playing = page.locator('.conduct-hall__active .conduct-hall__row.is-playing')
  await expect(playing).toHaveCount(1)

  await playing.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Счёт', exact: true }).click()
  const score = page.getByRole('dialog')
  const save = score.getByRole('button', { name: 'Сохранить счёт' })
  await expect(save).toBeDisabled()
  await score.getByRole('button', { name: '3:0', exact: true }).click()
  await expect(score.locator('.score__board b')).toHaveText('3 : 0')
  await save.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('cell', { name: /\b3:0\b/ })).toBeVisible()

  for (let guard = 0; guard < 10; guard++) {
    const d = await conduct(organizer, t.id)
    const open = [...d.queue.map((m) => m.id), ...d.tables.flatMap((x) => (x.match ? [x.match.id] : []))]
    if (!open.length) break
    for (const id of open) await json(await organizer.post(`/api/tournaments/${t.id}/matches/${id}/result`, { data: { setsHome: 3, setsAway: 1, games: [{ home: 11, away: 5 }, { home: 7, away: 11 }, { home: 11, away: 8 }, { home: 11, away: 9 }] } }))
  }

  await page.reload()
  await page.getByRole('button', { name: 'Изменения по ходу турнира' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть турнир' }).click()
  await page.getByRole('dialog', { name: 'Закрыть турнир и подвести итоги?' }).getByRole('button', { name: 'Да' }).click()
  await expect(page.getByText('Турнир закрыт: места и рейтинг подсчитаны.')).toBeVisible()

  const done = await json<{ status: string; participants: { place: number | null; ratingChange: { delta: number } | null }[] }>(await organizer.get(`/api/tournaments/${t.slug}`))
  expect(done.status).toBe('finished')
  expect(done.participants.map((p) => p.place).sort()).toEqual([1, 2, 3, 4])
  expect(done.participants.every((p) => p.ratingChange != null)).toBe(true)
})

for (const type of ['doubles', 'team'] as const) {
  test(`only fully checked-in ${type} entries can be seeded and started`, async ({ playwright }) => {
    const organizer = await apiAs(playwright, 'organizer')
    const ids = await smashIds(organizer)
    const completed = await json<{ slug: string }[]>(await organizer.get(`/api/tournaments?when=finished&type=${type}`))
    const fixture = await json<{ participants: { teamId: number; roster: number[] }[] }>(await organizer.get(`/api/tournaments/${completed[0]!.slug}`))
    const running = await json<{ slug: string }[]>(await organizer.get('/api/tournaments?when=live'))
    const fields = await Promise.all(running.map(async ({ slug }) => json<{
      participants: { playerId: number; roster: number[] | null; status: string }[]
    }>(await organizer.get(`/api/tournaments/${slug}`))))
    const busy = new Set(fields.flatMap(({ participants }) => participants
      .filter(({ status }) => ['checked_in', 'playing'].includes(status))
      .flatMap(({ playerId, roster }) => roster?.length ? roster : [playerId])))
    const candidates = fixture.participants.filter(({ roster }) => roster.every((id) => !busy.has(id)))
    expect(candidates.length).toBeGreaterThanOrEqual(2)
    const [first, second] = candidates
    const t = await createPublishedTournament(organizer, ids, {
      title: `E2E check-in ${type}`, type, startsInDays: type === 'doubles' ? 22 : 23,
    })
    const base = `/api/tournaments/${t.id}`
    const register = async (teamId: number) => json<{ entryId: number }>(await organizer.post(`${base}/team-entries`, {
      data: { teamId, byClub: true },
    }), 201)
    const a = await register(first!.teamId)
    const b = await register(second!.teamId)
    const checkIn = async (entryId: number, data: { playerId?: number }) =>
      json<{ status: string }>(await organizer.post(`${base}/entries/${entryId}/checkin`, { data }))
    const preparation = async () => (await json<{
      preparation: { attendanceRevision: string; presentEntryIds: number[]; version: string }
    }>(await organizer.get(`${base}/preparation`))).preparation

    expect((await checkIn(a.entryId, {})).status).toBe('checked_in')
    expect((await checkIn(b.entryId, { playerId: second!.roster[0] })).status).toBe('partial')
    const incomplete = await preparation()
    expect(incomplete.presentEntryIds).toEqual([a.entryId])
    const confirm = (attendanceRevision: string) => organizer.post(`${base}/preparation/attendance`, { data: { attendanceRevision } })
    await json(await confirm(incomplete.attendanceRevision), 422)

    for (const playerId of second!.roster.slice(1)) await checkIn(b.entryId, { playerId })
    const complete = await preparation()
    expect(complete.presentEntryIds).toEqual([a.entryId, b.entryId])
    await json(await confirm(complete.attendanceRevision))
    await json(await organizer.post(`${base}/preparation/seeding`, {
      data: { version: (await preparation()).version, order: [b.entryId, a.entryId] },
    }))
    await json(await organizer.patch(base, {
      data: { template: 'round_robin', preparationVersion: (await preparation()).version },
    }))
    await json(await organizer.post(`${base}/start`, { data: { version: (await preparation()).version } }))
    expect((await conduct(organizer, t.id)).tournament.status).toBe('running')
  })
}
