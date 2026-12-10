import { createHash, randomUUID } from 'node:crypto'
import { audit } from '../audit.ts'
import { json } from '../db/index.ts'
import type { Db, Transaction } from '../db/index.ts'
import type { Database, Tournament, TournamentPreparation } from '../db/types.ts'
import { conflict, unprocessable } from '../http/errors.ts'

export const isPreparing = (status: Tournament['status']) => status === 'published' || status === 'registration_closed'

async function attendance(db: Db, id: number) {
  const entries = await db.selectFrom('entries')
    .select(['id', 'status', 'roster', 'checked_in_players'])
    .where('tournament_id', '=', id)
    .where('status', 'in', ['paid', 'checked_in'])
    .orderBy('id')
    .execute()
  const snapshot = entries.map((entry) => [
    entry.id, entry.status, entry.roster, [...entry.checked_in_players].sort((a, b) => a - b),
  ])
  return {
    attendanceRevision: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),
    presentEntryIds: entries.filter((entry) => entry.status === 'checked_in').map((entry) => entry.id),
    absentEntryIds: entries.filter((entry) => entry.status === 'paid').map((entry) => entry.id),
  }
}

export async function preparationView(db: Db, t: Tournament) {
  const current = await attendance(db, t.id)
  const saved = t.preparation
  const confirmed = saved != null && saved.attendanceRevision === current.attendanceRevision && t.status === 'registration_closed'
  return {
    ...current,
    version: saved?.version ?? null,
    attendanceConfirmed: confirmed,
    attendanceChanged: saved != null && !confirmed,
    order: confirmed ? saved.order : null,
    formatConfirmed: confirmed && saved.formatConfirmed,
  }
}

export async function confirmAttendance(
  trx: Transaction<Database>, t: Tournament, attendanceRevision: string, actorUserId: number,
) {
  if (!isPreparing(t.status)) throw conflict('tournament.not_editable')
  const current = await attendance(trx, t.id)
  if (current.attendanceRevision !== attendanceRevision) throw conflict('preparation.attendance_changed')
  if (current.presentEntryIds.length < 2) throw unprocessable('tournament.too_few_players')
  if (t.preparation?.attendanceRevision === attendanceRevision && t.status === 'registration_closed') return
  const preparation: TournamentPreparation = { ...current, version: randomUUID(), order: null, formatConfirmed: false }
  await trx.updateTable('tournaments').set({ status: 'registration_closed', preparation: json(preparation) })
    .where('id', '=', t.id).execute()
  await audit({
    actorUserId, clubId: t.club_id, entity: 'tournament', entityId: t.id, action: 'confirm_attendance',
    after: { present: preparation.presentEntryIds, absent: preparation.absentEntryIds },
  }, trx)
}

export async function requirePreparation(trx: Transaction<Database>, t: Tournament, version?: string) {
  if (!isPreparing(t.status)) throw conflict('tournament.not_editable')
  const saved = t.preparation
  if (!saved) throw conflict('preparation.attendance_required')
  const current = await attendance(trx, t.id)
  if (current.attendanceRevision !== saved.attendanceRevision || t.status !== 'registration_closed') {
    throw conflict('preparation.attendance_changed')
  }
  if (version !== saved.version) throw conflict('preparation.outdated')
  return saved
}

export async function saveSeeding(
  trx: Transaction<Database>, t: Tournament, version: string, order: number[], actorUserId: number,
) {
  const saved = await requirePreparation(trx, t, version)
  const ids = new Set(order)
  if (order.length !== saved.presentEntryIds.length || ids.size !== order.length || saved.presentEntryIds.some((id) => !ids.has(id))) {
    throw unprocessable('preparation.invalid_order')
  }
  if (saved.order?.every((id, i) => id === order[i])) return
  await trx.updateTable('tournaments')
    .set({ preparation: json({ ...saved, version: randomUUID(), order, formatConfirmed: false }) })
    .where('id', '=', t.id).execute()
  await audit({ actorUserId, clubId: t.club_id, entity: 'tournament', entityId: t.id, action: 'save_seeding', after: { order } }, trx)
}
