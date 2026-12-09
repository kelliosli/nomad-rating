// Background full replay of ratings (spec 6.4, 8) with the public «Рейтинг обновляется…» flag.
// Requests arriving during a replay wait for it and run once more with the latest data.

import { audit } from '../audit.ts'
import { db, json } from '../db/index.ts'
import { QUEUES, queue } from '../jobs/queues.ts'
import { logger } from '../logger.ts'
import { bus } from '../realtime/bus.ts'
import { recalculateAll } from './service.ts'
import type { ReplayResult } from './service.ts'

const KEY = 'rating_recalc'

export type RecalcStatus = { running: boolean; reason?: string; since?: string; lastMs?: number; lastResult?: ReplayResult; lastError?: string; finishedAt?: string }
export type RecalcRequest = { reason: string; actorUserId?: number | null }

async function setStatus(value: RecalcStatus): Promise<void> {
  await db
    .insertInto('platform_settings')
    .values({ key: KEY, value: json(value) })
    .onConflict((oc) => oc.column('key').doUpdateSet({ value: json(value), updated_at: new Date() }))
    .execute()
  bus.publish('rating', 'rating.status', value)
}

export async function recalcStatus(): Promise<RecalcStatus> {
  const row = await db.selectFrom('platform_settings').select('value').where('key', '=', KEY).executeTakeFirst()
  return (row?.value as RecalcStatus | undefined) ?? { running: false }
}

let local: Promise<unknown> = Promise.resolve()

export async function requestRecalc(request: RecalcRequest): Promise<void> {
  const prev = await recalcStatus()
  await setStatus({ ...prev, running: true, reason: request.reason, since: new Date().toISOString() })
  const q = queue(QUEUES.rating)
  if (q) await q.add('recalculate', request, { attempts: 2, removeOnComplete: 100 })
  else local = local.then(() => runRecalc(request)).catch((err) => logger.error({ err }, 'rating recalc failed'))
}

export async function runRecalc(request: RecalcRequest): Promise<ReplayResult & { ms: number }> {
  const started = Date.now()
  const startedAt = new Date().toISOString()
  try {
    const result = await db.transaction().execute((trx) => recalculateAll(trx))
    const ms = Date.now() - started
    logger.info({ ...request, ...result, ms }, 'rating recalculated')
    await audit({ actorUserId: request.actorUserId ?? null, entity: 'rating', entityId: 'recalc', action: 'recalc', reason: request.reason, after: { ...result, ms, startedAt, finishedAt: new Date().toISOString(), ok: true } })
    await setStatus({ running: false, lastMs: ms, lastResult: result, finishedAt: new Date().toISOString() })
    return { ...result, ms }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await audit({ actorUserId: request.actorUserId ?? null, entity: 'rating', entityId: 'recalc', action: 'recalc_failed', reason: request.reason, after: { startedAt, error: message } })
    await setStatus({ running: false, lastError: message, finishedAt: new Date().toISOString() })
    throw err
  }
}
