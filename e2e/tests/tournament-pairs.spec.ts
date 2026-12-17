import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { apiAs, createPublishedTournament, emailOf, json, PASSWORD, playerIdOf, smashIds } from '../support/api.ts'

type Entry = { entryId: number; name: string; roster: number[]; status: string }
type Detail = { myEntry: Entry | null; participants: Entry[]; taken: number }
type PairResult = { entryId: number; status: string }

const invitationPath = (id: number) => `/api/tournaments/${id}/pair-invitations`

async function fixturePlayer(organizer: APIRequestContext, clubId: number, lastName: string) {
  return (await json<{ id: number }>(await organizer.post(`/api/clubs/${clubId}/players`, {
    data: { firstName: 'Тест', lastName, gender: 'm', birthYear: 1990, cityId: 1, startLevel: 'amateur', force: true },
  }), 201)).id
}

async function manualPair(organizer: APIRequestContext, base: string, roster: number[], checkin = false) {
  return json<PairResult>(await organizer.post(`${base}/pair-entries/manual`, { data: { roster, checkin } }), 201)
}

test('a partner consents to a specific category, and both see the same entry', async ({ playwright, page }) => {
  const [organizer, sender, partner] = await Promise.all([
    apiAs(playwright, 'organizer'), apiAs(playwright, 'player'), apiAs(playwright, 'newbie'),
  ])
  const ids = await smashIds(organizer)
  const tournament = await createPublishedTournament(organizer, ids, { title: 'E2E приглашение в пару', type: 'doubles', startsInDays: 31 })
  const [senderId, partnerId] = await Promise.all([playerIdOf(sender), playerIdOf(partner)])
  const path = invitationPath(tournament.id)
  const send = () => sender.post(path, { data: { partnerId } })
  const answer = (client: APIRequestContext, invId: number, action: string) => client.post(`${path}/${invId}/${action}`)

  const rejected = await json<{ id: number }>(await send(), 201)
  await json(await answer(sender, rejected.id, 'accept'), 403)
  await json(await answer(partner, rejected.id, 'decline'))
  const revoked = await json<{ id: number }>(await send(), 201)
  await json(await answer(sender, revoked.id, 'revoke'))
  await json(await answer(partner, revoked.id, 'accept'), 409)
  const accepted = await json<{ id: number }>(await send(), 201)
  expect(await json(await send(), 201)).toMatchObject({ id: accepted.id })
  const url = `/api/tournaments/${tournament.id}`
  expect(await json<Detail>(await sender.get(url))).toMatchObject({ taken: 0, myEntry: null })
  expect(await json(await partner.get(path))).toEqual(expect.arrayContaining([expect.objectContaining({ id: accepted.id, outgoing: false, status: 'sent' })]))

  await json(await page.request.post('/api/auth/login', { data: { email: emailOf('newbie'), password: PASSWORD } }))
  await page.goto(`/t/${tournament.slug}?view=public&register=1`)
  await expect(page.getByText('Парный', { exact: true })).toBeVisible()
  const menu = page.getByRole('dialog', { name: 'E2E приглашение в пару' })
  await expect(menu.getByText('Вас приглашают сыграть в паре', { exact: false }).first()).toBeVisible()
  await menu.getByRole('button', { name: 'Принять', exact: true }).click()
  await expect(menu.getByRole('button', { name: 'Принять', exact: true })).toHaveCount(0)
  await menu.getByRole('button', { name: 'Закрыть' }).click()
  const pair = page.getByRole('row').filter({ has: page.locator(`a[href="/players/${senderId}"]`) })
  await expect(pair.locator(`a[href="/players/${senderId}"]`)).toHaveText(/ \p{L}\.$/u)
  await expect(pair.locator(`a[href="/players/${partnerId}"]`)).toHaveText(/ \p{L}\.$/u)
  const result = await json<{ entry: PairResult }>(await answer(partner, accepted.id, 'accept'))
  for (const account of [sender, partner]) {
    const detail = await json<Detail>(await account.get(url))
    expect(detail.taken).toBe(1)
    expect(detail.myEntry).toMatchObject({ entryId: result.entry.entryId, roster: [senderId, partnerId] })
    expect(detail.myEntry?.name).toMatch(/^[^/]+\/[^/]+$/)
  }

  const next = await createPublishedTournament(organizer, ids, { title: 'E2E другая категория пары', type: 'doubles', startsInDays: 32 })
  const nextPath = invitationPath(next.id)
  const nextInvitation = await json<{ id: number }>(await sender.post(nextPath, { data: { partnerId } }), 201)
  expect(nextInvitation.id).not.toBe(accepted.id)
  await json(await organizer.patch(`/api/tournaments/${next.id}`, { data: { registrationClosesAt: new Date(Date.now() - 60000).toISOString() } }))
  expect(await json(await partner.get(nextPath))).toEqual([expect.objectContaining({ id: nextInvitation.id, status: 'expired' })])
  await json(await partner.post(`${nextPath}/${nextInvitation.id}/accept`), 409)
})

test('the organizer can exchange partners after closing registration and attendance follows each player', async ({ playwright, page }) => {
  const [organizer, guest] = await Promise.all([apiAs(playwright, 'organizer'), apiAs(playwright, 'player')])
  const ids = await smashIds(organizer)
  const tournament = await createPublishedTournament(organizer, ids, { title: 'E2E обмен партнёрами', type: 'doubles', startsInDays: 33 })
  const base = `/api/tournaments/${tournament.id}`
  const players = []
  for (const name of ['Орлов', 'Белов', 'Грачёв', 'Дроздов']) players.push(await fixturePlayer(organizer, ids.clubId, name))
  const [a, b, c, d] = players as [number, number, number, number]
  const manual = (client: APIRequestContext, roster: number[]) => client.post(`${base}/pair-entries/manual`, { data: { roster } })
  const first = await manualPair(organizer, base, [a, b], true)
  const second = await manualPair(organizer, base, [c, d], true)
  await json(await manual(guest, [a, b]), 403)
  await json(await manual(organizer, [a, a]), 400)
  await json(await manual(organizer, [a, d]), 409)
  const preparation = async () => (await json<{ preparation: { version: string; attendanceRevision: string; attendanceConfirmed: boolean; order: number[] | null } }>(
    await organizer.get(`${base}/preparation`))).preparation
  await json(await organizer.post(`${base}/preparation/attendance`, { data: { attendanceRevision: (await preparation()).attendanceRevision } }))
  await json(await organizer.post(`${base}/preparation/seeding`, { data: { version: (await preparation()).version, order: [first.entryId, second.entryId] } }))

  await json(await page.request.post('/api/auth/login', { data: { email: emailOf('organizer'), password: PASSWORD } }))
  const browserErrors: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') browserErrors.push(message.text()) })
  await page.goto(`/manage/tournaments/${tournament.id}`)
  await expect(page.getByRole('button', { name: 'Добавить пару' })).toBeVisible()
  await page.getByRole('button', { name: 'Обменять партнёров' }).click()
  const exchange = page.getByRole('dialog', { name: 'Обменять партнёров' })
  await exchange.getByLabel('Первый игрок').selectOption(`${first.entryId}:${a}`)
  await exchange.getByLabel('Второй игрок').selectOption(`${second.entryId}:${d}`)
  await expect(exchange.getByText('Дроздов Тест / Белов Тест')).toBeVisible()
  await exchange.getByRole('button', { name: 'Закрыть' }).click()
  expect(browserErrors).toEqual([])

  const swap = (firstRoster: number[]) => organizer.post(`${base}/pair-entries/swap-partners`, { data: { pairs: [
    { entryId: first.entryId, playerId: a, roster: firstRoster },
    { entryId: second.entryId, playerId: d, roster: [c, d] },
  ] } })
  await json(await swap([b, a]), 409)
  expect((await preparation()).order).toEqual([first.entryId, second.entryId])
  await json(await swap([a, b]))
  expect(await preparation()).toMatchObject({ attendanceConfirmed: false, order: null })
  expect((await json<Detail>(await organizer.get(base))).participants).toEqual(expect.arrayContaining([
    expect.objectContaining({ entryId: first.entryId, roster: [d, b], name: 'Дроздов Т./ Белов Т.' }),
    expect.objectContaining({ entryId: second.entryId, roster: [c, a], name: 'Грачёв Т./ Орлов Т.' }),
  ]))
  await json(await organizer.post(`${base}/entries/${second.entryId}/uncheckin`, { data: {} }))
  await json(await organizer.post(`${base}/entries/${second.entryId}/checkin`, { data: { playerId: a } }))
  await json(await organizer.post(`${base}/pair-entries/swap-partners`, { data: { pairs: [
    { entryId: first.entryId, playerId: b, roster: [d, b] },
    { entryId: second.entryId, playerId: c, roster: [c, a] },
  ] } }))
  const conduct = await json<{ entries: { entryId: number; members: { playerId: number; present: boolean }[] }[] }>(await organizer.get(`${base}/conduct`))
  expect(conduct.entries.find((entry) => entry.entryId === first.entryId)?.members).toEqual([
    expect.objectContaining({ playerId: d, present: true }),
    expect.objectContaining({ playerId: c, present: false }),
  ])
  expect((await manualPair(organizer, base, [
    await fixturePlayer(organizer, ids.clubId, 'Щеглов'),
    await fixturePlayer(organizer, ids.clubId, 'Соколов'),
  ])).status).toBe('paid')

  await json(await organizer.post(`${base}/entries/${first.entryId}/checkin`, { data: {} }))
  const checked = await preparation()
  await json(await organizer.post(`${base}/preparation/attendance`, { data: { attendanceRevision: checked.attendanceRevision } }))
  await json(await organizer.post(`${base}/preparation/seeding`, {
    data: { version: (await preparation()).version, order: [first.entryId, second.entryId] },
  }))
  await json(await organizer.patch(base, { data: { template: 'round_robin', preparationVersion: (await preparation()).version } }))
  await json(await organizer.post(`${base}/draft`, { data: { presentOnly: true } }))
  await json(await organizer.post(`${base}/draft/swap`, { data: { a: first.entryId, b: second.entryId } }))
  await json(await organizer.post(`${base}/start`, { data: { version: (await preparation()).version } }))
  const started = await json<{ structure: { groups: { members: Entry[] }[] }[] }>(await organizer.get(base))
  expect(started.structure[0]?.groups[0]?.members.map((entry) => entry.name)).toEqual(['Белов Т./ Орлов Т.', 'Дроздов Т./ Грачёв Т.'])
  await json(await swap([a, b]), 409)
  const next = await createPublishedTournament(organizer, ids, { title: 'E2E явка пары из другого турнира', type: 'doubles', startsInDays: 35 })
  const nextBase = `/api/tournaments/${next.id}`
  const available = await fixturePlayer(organizer, ids.clubId, 'Ласточкин')
  const pair = await manualPair(organizer, nextBase, [a, available], true)
  expect(pair.status).toBe('checked_in')
  await json(await organizer.post(`${nextBase}/entries/${pair.entryId}/uncheckin`, { data: {} }))
  const partial = await json(await organizer.post(`${nextBase}/entries/${pair.entryId}/checkin`, { data: { playerId: a } }))
  expect(partial).toMatchObject({ status: 'partial', present: 1, needed: 2 })
  expect(await json(await organizer.post(`${nextBase}/entries/checkin`, { data: {} }))).toMatchObject({ checkedIn: 1 })

  const singles = await createPublishedTournament(organizer, ids, { title: 'E2E явка игрока из другого турнира', startsInDays: 36 })
  const singlesBase = `/api/tournaments/${singles.id}`
  const entry = await json<PairResult>(await organizer.post(`${singlesBase}/entries/manual`, { data: { playerId: a } }), 201)
  const checkIn = (client: APIRequestContext) => client.post(`${singlesBase}/entries/${entry.entryId}/checkin`, { data: {} })
  await json(await checkIn(guest), 403)
  expect(await json(await checkIn(organizer))).toMatchObject({ status: 'checked_in', present: 1, needed: 1 })
  expect((await json<Detail>(await organizer.get(base))).participants.find((row) => row.roster.includes(a))?.status).toBe('playing')
})

test('a full doubles category obeys its waitlist setting', async ({ playwright }) => {
  const [organizer, sender, partner] = await Promise.all([
    apiAs(playwright, 'organizer'), apiAs(playwright, 'player'), apiAs(playwright, 'newbie'),
  ])
  const ids = await smashIds(organizer)
  const tournament = await createPublishedTournament(organizer, ids, { title: 'E2E лист ожидания пар', type: 'doubles', startsInDays: 34 })
  const base = `/api/tournaments/${tournament.id}`
  const roster = []
  for (const surname of ['Филин', 'Кукушкин', 'Воробьёв', 'Дятлов', 'Аистов', 'Воронов', 'Чижов', 'Гусев']) {
    roster.push(await fixturePlayer(organizer, ids.clubId, surname))
  }
  const registered = []
  for (let i = 0; i < roster.length; i += 2) registered.push(await manualPair(organizer, base, roster.slice(i, i + 2)))
  await json(await organizer.patch(base, { data: { settings: { waitlist: false } } }))
  const path = invitationPath(tournament.id)
  const inv = await json<{ id: number }>(await sender.post(path, { data: { partnerId: await playerIdOf(partner) } }), 201)
  const accept = () => partner.post(`${path}/${inv.id}/accept`)
  expect(await json(await accept(), 409)).toMatchObject({ error: 'entry.no_places' })
  expect(await json(await partner.get(path))).toEqual([expect.objectContaining({ status: 'sent' })])
  await json(await organizer.patch(base, { data: { settings: { waitlist: true } } }))
  expect(await json(await accept())).toMatchObject({ entry: { status: 'waitlist' } })
  await json(await organizer.post(`${base}/entries/${registered[0]!.entryId}/withdraw`, { data: {} }))
  const invited = (await json<Detail & { myEntry: (Entry & { teamId: number }) | null }>(await sender.get(base))).myEntry
  expect(invited?.status).toBe('invited')
  expect(await json(await sender.post(`${base}/team-entries`, { data: { teamId: invited?.teamId } }), 201)).toMatchObject({ status: 'paid' })
})

test('a mixed tournament keeps bulk singles registration and opens the team signup menu', async ({ playwright, page }) => {
  const [organizer, captain, newcomer, teammate] = await Promise.all([
    apiAs(playwright, 'organizer'), apiAs(playwright, 'player'), apiAs(playwright, 'newbie'), apiAs(playwright, 'rttf'),
  ])
  const ids = await smashIds(organizer)
  const rootStart = new Date(Date.now() + 38 * 86400000)
  rootStart.setUTCHours(3, 0, 0, 0)
  const create = async (title: string, type: 'singles' | 'doubles' | 'team', offset: number, parentId?: number) =>
    json<{ id: number; slug: string }>(await organizer.post(`/api/clubs/${ids.clubId}/tournaments`, { data: {
      title, type, template: 'round_robin', fee: 0, maxParticipants: 4, hallId: ids.hallId, parentId,
      startsAt: new Date(+rootStart + offset * 3600000).toISOString(),
    } }), 201)
  const root = await create('E2E день турниров', 'singles', 0)
  const secondSingles = await create('Соло после обеда', 'singles', 3, root.id)
  await create('Парная категория E2E', 'doubles', 6, root.id)
  const teamCategory = await create('Командная категория E2E', 'team', 9, root.id)

  await json(await page.request.post('/api/auth/login', { data: { email: emailOf('player'), password: PASSWORD } }))
  await page.goto(`/t/${root.slug}?view=public`)
  await page.getByRole('button', { name: 'Записаться', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Выберите категории' })
  await picker.getByRole('checkbox', { name: /Основная/ }).check()
  await picker.getByRole('checkbox', { name: /Соло после обеда/ }).check()
  await picker.getByRole('button', { name: 'Записаться · 2' }).click()
  await expect(picker).toHaveCount(0)
  for (const category of [root, secondSingles]) expect((await json<Detail>(await captain.get(`/api/tournaments/${category.id}`))).myEntry).not.toBeNull()

  await page.getByRole('button', { name: 'Записаться', exact: true }).click()
  await picker.getByRole('link', { name: 'Открыть Командная категория E2E' }).click()
  await expect(page.getByText('Командный', { exact: true })).toBeVisible()
  const menu = page.getByRole('dialog', { name: 'Командная категория E2E' })
  await menu.getByRole('button', { name: 'Создать команду' }).click()
  await menu.getByLabel('Название').fill('Команда E2E')
  await menu.getByRole('button', { name: 'Создать', exact: true }).click()
  const register = menu.getByRole('button', { name: 'Записать', exact: true })
  await expect(register).toBeDisabled()
  const teams = await json<{ teams: { id: number; name: string }[] }>(await captain.get('/api/teams/my'))
  const teamId = teams.teams.find((team) => team.name === 'Команда E2E')!.id
  const path = `/api/tournaments/${teamCategory.id}/team-entries`
  expect(await json(await captain.post(path, { data: { teamId } }), 409)).toMatchObject({ error: 'entry.team_incomplete' })
  for (const member of [newcomer, teammate]) {
    const invitation = await json<{ id: number }>(await captain.post(`/api/teams/${teamId}/invitations`, {
      data: { playerId: await playerIdOf(member) },
    }), 201)
    await json(await member.post(`/api/teams/invitations/${invitation.id}/accept`))
  }
  await expect(register).toBeEnabled()
  await register.click()
  await expect(register).toBeDisabled()
  await expect.poll(async () => (
    await json<Detail>(await teammate.get(`/api/tournaments/${teamCategory.id}`))
  ).myEntry?.roster.length).toBe(3)
})


test('a partner with an account is invited, the pair shows the seed sum and either partner can cancel', async ({ playwright, page }) => {
  const [organizer, sender, partner] = await Promise.all([
    apiAs(playwright, 'organizer'), apiAs(playwright, 'player'), apiAs(playwright, 'newbie'),
  ])
  const ids = await smashIds(organizer)
  const tournament = await createPublishedTournament(organizer, ids, { title: 'E2E прямая запись пары', type: 'doubles', startsInDays: 40 })
  const path = `/api/tournaments/${tournament.id}`
  const [senderId, partnerId] = await Promise.all([playerIdOf(sender), playerIdOf(partner)])
  const seedRating = async (id: number) => {
    const player = await json<{ startLevel: number; ratings: { kind: string; rating: number | null }[] }>(
      await sender.get(`/api/players/${id}`),
    )
    return player.ratings.find((r) => r.kind === 'doubles')?.rating
      ?? player.ratings.find((r) => r.kind === 'singles')?.rating ?? player.startLevel
  }
  const [firstRating, secondRating] = await Promise.all([seedRating(senderId), seedRating(partnerId)])
  await json(await page.request.post('/api/auth/login', { data: { email: emailOf('player'), password: PASSWORD } }))
  await page.goto(`/t/${tournament.slug}?view=public&register=1`)
  await json(await sender.post(`${path}/pair-entries`, { data: { partnerId } }), 409)
  const search = page.getByRole('searchbox', { name: 'Фамилия и имя' })
  await search.fill('Ермекова')
  await page.getByRole('button', { name: 'Пригласить Ермекова Дана' }).click()
  await expect(page.getByText('Пригласить партнёра', { exact: false }).first()).toBeVisible()
  expect((await json<Detail>(await partner.get(path))).myEntry).toBeNull()
  const [invitation] = await json<{ id: number; status: string }[]>(await partner.get(invitationPath(tournament.id)))
  expect(invitation).toMatchObject({ status: 'sent', outgoing: false })
  await json(await partner.post(`${invitationPath(tournament.id)}/${invitation!.id}/accept`))
  const detail = await json(await partner.get(path))
  expect(detail.myEntry).toMatchObject({ status: 'paid', rating: firstRating + secondRating, roster: [senderId, partnerId] })
  expect(detail.avgRating).toBe(firstRating + secondRating)

  await json(await page.request.post('/api/auth/login', { data: { email: emailOf('newbie'), password: PASSWORD } }))
  await page.goto(`/t/${tournament.slug}?view=public`)
  await expect(page.getByRole('button', { name: 'Отменить запись' })).toBeVisible()
  await json(await partner.delete(`${path}/entries/me`))
  expect((await json<Detail>(await sender.get(path))).participants).toEqual([])

  const noAccount = await fixturePlayer(organizer, ids.clubId, 'Подсказкин')
  const entry = await json<PairResult>(await sender.post(`${path}/pair-entries`, { data: { partnerId: noAccount } }), 201)
  expect(entry.status).toBe('paid')
  const attendance = await json(await organizer.post(`${path}/entries/${entry.entryId}/checkin`, { data: {} }))
  expect(attendance).toMatchObject({ status: 'checked_in', needed: 2, present: 2 })
})
