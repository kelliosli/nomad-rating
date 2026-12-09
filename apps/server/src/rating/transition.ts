// «Включить новые правила» (spec 7): summary, backup, «разрядник» requests resolved to 1600, the legacy
// calibration set kept for the replay, old settings replaced. The caller then starts the full replay.

import { DEFAULT_RATING } from '@nomad/engine'
import { START_LEVELS } from '@nomad/shared'
import { sql } from 'kysely'
import { audit } from '../audit.ts'
import { db, json } from '../db/index.ts'
import { conflict } from '../http/errors.ts'

const RULES_KEY = 'rating_rules'

/** Players whose level a club set explicitly: their level wins over the automatic 1600 (decision of 9.12.2026). */
const clubCorrected = sql<boolean>`exists (select 1 from audit_log a where a.entity = 'player' and a.action = 'start_level_corrected' and a.entity_id = p.id::text)`

export async function transitionSummary() {
  const count = (n: { n: unknown } | undefined) => Number(n?.n ?? 0)
  const n = sql<number>`count(*)::int`.as('n')
  const [rules, rttf, calibration, players, pending, rejected, corrected, adjustments, retired, coefficient] = await Promise.all([
    db.selectFrom('platform_settings').select('value').where('key', '=', RULES_KEY).executeTakeFirst(),
    db.selectFrom('rttf_profiles').select(n).where('player_id', 'is not', null).executeTakeFirst(),
    db.selectFrom('player_ratings').select(n).where('kind', '=', 'singles').where('source', '=', 'calibration').executeTakeFirst(),
    db.selectFrom('players').select(n).executeTakeFirst(),
    db.selectFrom('players').select(n).where('level_status', '=', 'pending').executeTakeFirst(),
    db.selectFrom('players').select(n).where('level_status', '=', 'rejected').executeTakeFirst(),
    db.selectFrom('players as p').select(n).where('p.level_status', 'in', ['pending', 'rejected']).where(clubCorrected).executeTakeFirst(),
    db.selectFrom('rating_adjustments').select(n).executeTakeFirst(),
    db
      .selectFrom('matches as m')
      .innerJoin('tournaments as t', 't.id', 'm.tournament_id')
      .select(n)
      .where('t.status', 'in', ['finished', 'finished_early'])
      .where('t.is_rated', '=', true)
      .where('m.result_type', '=', 'retired')
      .executeTakeFirst(),
    db.selectFrom('tournaments').select(n).where('status', 'in', ['draft', 'published', 'registration_closed', 'running']).where('rating_coefficient', '<>', 1).executeTakeFirst(),
  ])
  const total = count(players)
  return {
    enabled: (rules?.value as { enabledAt: string } | undefined) ?? null,
    startSources: { rttf: count(rttf), calibration: count(calibration), level: Math.max(0, total - count(rttf) - count(calibration)) },
    pendingRanked: count(pending),
    rejectedRanked: count(rejected),
    clubCorrected: count(corrected),
    adjustments: count(adjustments),
    retiredMatches: count(retired),
    coefficientNotOne: count(coefficient),
  }
}

export async function enableNewRules(adminUserId: number) {
  const summary = await transitionSummary()
  if (summary.enabled) throw conflict('rating.rules_already_enabled')
  await db.transaction().execute(async (trx) => {
    const [ratings, adjustments, settings, levels] = await Promise.all([
      trx.selectFrom('player_ratings').selectAll().execute(),
      trx.selectFrom('rating_adjustments').selectAll().execute(),
      trx.selectFrom('platform_settings').selectAll().where('key', 'in', ['elo', 'levels', 'rating']).execute(),
      trx.selectFrom('players').select(['id', 'start_level', 'requested_level', 'level_status', 'level_by_club']).execute(),
    ])
    await trx.insertInto('rating_backups').values({ created_by: adminUserId, reason: 'new rating rules', data: json({ ratings, adjustments, settings, levels }) }).execute()
    await trx
      .insertInto('rating_legacy_calibration')
      .columns(['player_id', 'kind'])
      .expression((eb) => eb.selectFrom('player_ratings').select(['player_id', 'kind']).where('source', '=', 'calibration'))
      .onConflict((oc) => oc.doNothing())
      .execute()
    // Pending and rejected «разрядник» requests become 1600 unless a club set the level explicitly.
    await trx.updateTable('players as p').set({ start_level: START_LEVELS.ranked }).where('p.level_status', 'in', ['pending', 'rejected']).where(sql<boolean>`not ${clubCorrected}`).execute()
    await trx.updateTable('players as p').set({ level_by_club: true }).where('p.level_status', 'in', ['pending', 'rejected']).where(clubCorrected).execute()
    await trx.updateTable('players').set({ level_status: null, requested_level: null }).where('level_status', 'is not', null).execute()
    for (const [key, value] of [
      ['rating', DEFAULT_RATING],
      ['levels', START_LEVELS],
      [RULES_KEY, { enabledAt: new Date().toISOString(), by: adminUserId }],
    ] as const)
      await trx
        .insertInto('platform_settings')
        .values({ key, value: json(value) })
        .onConflict((oc) => oc.column('key').doUpdateSet({ value: json(value), updated_at: new Date() }))
        .execute()
    await trx.deleteFrom('platform_settings').where('key', '=', 'elo').execute()
    await trx.updateTable('tournaments').set({ rating_coefficient: 1 }).where('status', 'in', ['draft', 'published', 'registration_closed', 'running']).execute()
    await audit({ actorUserId: adminUserId, entity: 'rating', entityId: 'rules', action: 'enable_new_rules', after: summary }, trx)
  })
  return summary
}
