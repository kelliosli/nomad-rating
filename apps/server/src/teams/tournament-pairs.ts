import { ENTRY_ACTIVE } from '@nomad/shared'
import { audit } from '../audit.ts'
import { db } from '../db/index.ts'
import type { Transaction } from '../db/index.ts'
import type { Database, Tournament } from '../db/types.ts'
import { badRequest, conflict, forbidden, notFound, unprocessable } from '../http/errors.ts'
import { isPreparing } from '../tournaments/preparation.ts'
import { createTeam, INVITE_HOURS, overlappingMembers, registerTeam, teamEligibility } from './service.ts'

type Trx = Transaction<Database>
type PlayerPair = [number, number]
type PairSelection = { entryId: number; playerId: number; roster: PlayerPair }
type Actor = { userId: number; playerId: number }

async function lockCategory(trx: Trx, tournamentId: number) {
  const tournament = await trx.selectFrom('tournaments').selectAll().where('id', '=', tournamentId).forUpdate().executeTakeFirst()
  if (!tournament) throw notFound('tournament.not_found')
  if (tournament.type !== 'doubles') throw badRequest('entry.wrong_team_kind')
  return tournament
}

function publicRegistrationOpen(tournament: Tournament, now: Date) {
  return tournament.status === 'published' && (!tournament.registration_closes_at || tournament.registration_closes_at > now)
}

async function assertEligiblePair(trx: Trx, tournament: Tournament, roster: PlayerPair, exclude: number[] = []) {
  if (roster[0] === roster[1]) throw badRequest('entry.pair_distinct')
  const players = await trx.selectFrom('players').select('id').where('id', 'in', roster).execute()
  if (players.length !== 2) throw notFound('player.not_found')
  let query = trx.selectFrom('entries').select(['player_id', 'roster']).where('tournament_id', '=', tournament.id)
    .where('status', 'in', [...ENTRY_ACTIVE])
  if (exclude.length) query = query.where('id', 'not in', exclude)
  const entries = await query.execute()
  if (entries.some((entry) => (entry.roster ?? [entry.player_id]).some((playerId) => roster.includes(playerId)))) {
    throw conflict('team.in_other_team')
  }
  const errors = await teamEligibility(trx, tournament, 'pair', roster)
  if (errors.length) throw unprocessable('entry.not_eligible', errors)
  const overlapping = await overlappingMembers(trx, tournament, roster, 0)
  if (overlapping.length) throw conflict('entry.overlapping_tournament', overlapping)
}

async function createCategoryPair(trx: Trx, tournamentId: number, roster: PlayerPair, captainId: number, userId: number) {
  const players = await trx.selectFrom('players').select(['id', 'last_name', 'first_name']).where('id', 'in', roster).execute()
  const surnames = new Map(players.map((player) => [player.id, player.first_name.trim() ? `${player.last_name} ${Array.from(player.first_name.trim())[0]!.toUpperCase()}.` : player.last_name]))
  const team = await createTeam(trx, captainId, {
    kind: 'pair', name: roster.map((id) => surnames.get(id)).join('/ '), tournamentId,
  }, userId)
  await trx.insertInto('team_members').values({ team_id: team.id, player_id: roster.find((id) => id !== captainId)! }).execute()
  return team
}

export async function registerManualPair(trx: Trx, tournamentId: number, roster: PlayerPair, userId: number) {
  const tournament = await lockCategory(trx, tournamentId)
  if (!isPreparing(tournament.status)) throw conflict('tournament.not_editable')
  await assertEligiblePair(trx, tournament, roster)
  const team = await createCategoryPair(trx, tournament.id, roster, roster[0], userId)
  return registerTeam(trx, tournament.id, team.id, { userId, playerId: null }, { byClub: true })
}

export async function registerPublicPair(trx: Trx, id: number, partnerId: number, actor: Actor) {
  const tournament = await lockCategory(trx, id)
  if (!publicRegistrationOpen(tournament, new Date())) throw conflict('entry.registration_closed')
  const roster: PlayerPair = [actor.playerId, partnerId]
  await assertEligiblePair(trx, tournament, roster)
  const partner = await trx.selectFrom('players').select('user_id').where('id', '=', partnerId).executeTakeFirstOrThrow()
  if (partner.user_id != null) throw conflict('entry.pair_invitation_required')
  const team = await createCategoryPair(trx, id, roster, actor.playerId, actor.userId)
  const entry = await registerTeam(trx, id, team.id, actor, { categoryPair: true })
  return { tournament, entry, pairName: team.name }
}

export async function pairInvitations(tournamentId: number, playerId: number) {
  const rows = await db.selectFrom('tournament_pair_invitations as i')
    .innerJoin('players as s', 's.id', 'i.sender_id')
    .innerJoin('players as p', 'p.id', 'i.partner_id')
    .innerJoin('tournaments as t', 't.id', 'i.tournament_id')
    .leftJoin('entries as e', 'e.id', 'i.entry_id')
    .select(['i.id', 'i.sender_id', 'i.status', 'i.expires_at', 'i.entry_id', 'e.status as entry_status',
      's.last_name as sender_last_name', 's.first_name as sender_first_name', 'p.last_name as partner_last_name', 'p.first_name as partner_first_name',
      't.status as tournament_status', 't.registration_closes_at'])
    .where('i.tournament_id', '=', tournamentId)
    .where((eb) => eb.or([eb('i.sender_id', '=', playerId), eb('i.partner_id', '=', playerId)]))
    .orderBy('i.id', 'desc').execute()
  const now = new Date()
  return rows.map((row) => {
    const outgoing = row.sender_id === playerId
    const expired = row.status === 'sent' && (row.expires_at <= now || row.tournament_status !== 'published'
      || (row.registration_closes_at != null && row.registration_closes_at <= now))
    return {
      id: row.id, outgoing,
      name: outgoing ? `${row.partner_last_name} ${row.partner_first_name}` : `${row.sender_last_name} ${row.sender_first_name}`,
      status: expired ? 'expired' : row.status,
      expiresAt: row.expires_at, entryId: row.entry_id, entryStatus: row.entry_status,
    }
  })
}

export async function sendPairInvitation(trx: Trx, id: number, partnerId: number, actor: Actor) {
  const tournament = await lockCategory(trx, id)
  const now = new Date()
  if (!publicRegistrationOpen(tournament, now)) throw conflict('entry.registration_closed')
  const pending = await trx.selectFrom('tournament_pair_invitations').selectAll().where('tournament_id', '=', id)
    .where('sender_id', '=', actor.playerId).where('status', '=', 'sent').executeTakeFirst()
  if (pending && pending.expires_at > now) {
    if (pending.partner_id === partnerId) return { invitation: pending, tournament, recipient: null }
    throw conflict('team.invitation_exists')
  }
  await assertEligiblePair(trx, tournament, [actor.playerId, partnerId])
  const partner = await trx.selectFrom('players').select('user_id').where('id', '=', partnerId).executeTakeFirstOrThrow()
  if (!partner.user_id) throw conflict('entry.partner_account_required')
  if (pending) await trx.updateTable('tournament_pair_invitations').set({ status: 'expired' }).where('id', '=', pending.id).execute()
  const expiration = +now + INVITE_HOURS * 3600000
  const expiresAt = new Date(Math.min(expiration, tournament.registration_closes_at?.getTime() ?? expiration))
  const invitation = await trx.insertInto('tournament_pair_invitations')
    .values({ tournament_id: id, sender_id: actor.playerId, partner_id: partnerId, expires_at: expiresAt })
    .returningAll().executeTakeFirstOrThrow()
  await audit({ actorUserId: actor.userId, clubId: tournament.club_id, entity: 'tournament_pair_invitation', entityId: invitation.id, action: 'send', after: { partnerId, tournamentId: id } }, trx)
  return { invitation, tournament, recipient: partner.user_id }
}

export async function answerPairInvitation(trx: Trx, id: number, invitationId: number, answer: 'accept' | 'decline' | 'revoke', actor: Actor) {
  const tournament = await lockCategory(trx, id)
  const invitation = await trx.selectFrom('tournament_pair_invitations').selectAll()
    .where('id', '=', invitationId).where('tournament_id', '=', id).executeTakeFirst()
  if (!invitation) throw notFound('team.invitation_not_found')
  if ((answer === 'revoke' ? invitation.sender_id : invitation.partner_id) !== actor.playerId) throw forbidden('team.not_your_invitation')
  const status = { accept: 'accepted', decline: 'declined', revoke: 'revoked' }[answer] as 'accepted' | 'declined' | 'revoked'
  if (invitation.status === status) {
    const entry = invitation.entry_id == null ? null : await trx.selectFrom('entries').select('status').where('id', '=', invitation.entry_id).executeTakeFirst()
    return { status, entry: entry && { entryId: invitation.entry_id, status: entry.status }, tournament, senderId: invitation.sender_id, changed: false }
  }
  if (invitation.status !== 'sent' || invitation.expires_at <= new Date()) throw conflict('team.invitation_expired')
  let entry = null
  if (answer === 'accept') {
    if (!publicRegistrationOpen(tournament, new Date())) throw conflict('entry.registration_closed')
    const roster: PlayerPair = [invitation.sender_id, invitation.partner_id]
    await assertEligiblePair(trx, tournament, roster)
    const sender = await trx.selectFrom('players').select('user_id').where('id', '=', invitation.sender_id).executeTakeFirstOrThrow()
    if (!sender.user_id) throw conflict('entry.partner_account_required')
    const team = await createCategoryPair(trx, id, roster, invitation.sender_id, actor.userId)
    entry = await registerTeam(trx, id, team.id, { userId: sender.user_id, playerId: invitation.sender_id }, { categoryPair: true })
  }
  await trx.updateTable('tournament_pair_invitations').set({ status, entry_id: entry?.entryId ?? null }).where('id', '=', invitation.id).execute()
  await audit({ actorUserId: actor.userId, clubId: tournament.club_id, entity: 'tournament_pair_invitation', entityId: invitation.id, action: answer, after: { status, entryId: entry?.entryId } }, trx)
  return { status, entry, tournament, senderId: invitation.sender_id, changed: true }
}

export async function swapPairPartners(trx: Trx, id: number, selections: [PairSelection, PairSelection], userId: number) {
  const tournament = await lockCategory(trx, id)
  if (!isPreparing(tournament.status)) throw conflict('tournament.not_editable')
  const entryIds = selections.map((selection) => selection.entryId)
  if (new Set(entryIds).size !== 2) throw badRequest('entry.pair_distinct')
  const entries = await trx.selectFrom('entries').selectAll().where('tournament_id', '=', id)
    .where('id', 'in', entryIds).orderBy('id').forUpdate().execute()
  if (entries.length !== 2) throw notFound('entry.not_found')
  const pairs = selections.map((selection) => {
    const entry = entries.find((row) => row.id === selection.entryId)!
    const roster = entry.roster
    if (!entry.team_id || !['paid', 'checked_in'].includes(entry.status) || roster?.length !== 2
      || !roster.every((playerId, index) => playerId === selection.roster[index]) || !roster.includes(selection.playerId)) {
      throw conflict('entry.pair_changed')
    }
    return { entry, selected: selection.playerId, roster: selection.roster }
  })
  const present = new Set(entries.flatMap((entry) => entry.checked_in_players))
  const updated = pairs.map(({ entry, selected, roster }, index) => {
    const partner = pairs[1 - index]!.selected
    const next: PlayerPair = [roster[0] === selected ? partner : roster[0], roster[1] === selected ? partner : roster[1]]
    const captain = entry.player_id === selected ? roster.find((playerId) => playerId !== selected)! : entry.player_id
    return { entry, next, captain }
  })
  if (new Set(updated.flatMap(({ next }) => next)).size !== 4) throw conflict('entry.pair_changed')
  await trx.selectFrom('players').select('id').where('id', 'in', updated.flatMap(({ next }) => next))
    .orderBy('id').forNoKeyUpdate().execute()
  for (const { next } of updated) await assertEligiblePair(trx, tournament, next, entryIds)
  for (const { entry, next, captain } of updated) {
    const team = await createCategoryPair(trx, id, next, captain, userId)
    const checkedIn = next.filter((playerId) => present.has(playerId))
    const complete = checkedIn.length === 2
    await trx.updateTable('entries').set({
      team_id: team.id, player_id: captain, roster: next, status: complete ? 'checked_in' : 'paid',
      checked_in_players: checkedIn, checked_in_at: complete ? entry.checked_in_at ?? new Date() : null, updated_at: new Date(),
    }).where('id', '=', entry.id).execute()
    await audit({ actorUserId: userId, clubId: tournament.club_id, entity: 'entry', entityId: entry.id, action: 'swap_pair_partners', before: { roster: entry.roster }, after: { roster: next } }, trx)
  }
}
