// Platform admin (4.8): platform settings, audit log with filters, «view as club» (read-only).

import { Router } from 'express'
import { z } from 'zod'
import { CLUB_RIGHTS, DEFAULT_COMMISSION, START_LEVELS } from '@nomad/shared'
import { DEFAULT_RATING } from '@nomad/engine'
import { audit } from '../audit.ts'
import { requirePlatformAdmin } from '../auth/access.ts'
import { db, json } from '../db/index.ts'
import { conflict, handler, notFound } from '../http/errors.ts'
import { recalcStatus, requestRecalc } from '../rating/recalc.ts'
import { enableNewRules, transitionSummary } from '../rating/transition.ts'
import { intParam, isoDate, parseBody, parseQuery } from '../http/validate.ts'
import { setTemplateOverrides } from '../notify/text.ts'

export const adminSystemRouter = Router()
export const publicSettingsRouter = Router()

const text = z.string().max(2000)
const kInt = z.number().int().min(0).max(100)
const age = z.number().int().min(1).max(100)
/** Saving these replays the whole rating history (spec 8). */
const RATING_KEYS = new Set(['rating', 'levels'])
const SETTINGS = {
  // Spec 8: every number of the rules; bounds as the spec lists them.
  rating: z.object({
    divisor: z.number().int().min(100).max(1000),
    kBase: kInt,
    youthBonus: kInt,
    youthAge: age,
    juniorBonus: kInt,
    juniorAge: age,
    noviceBonus: kInt,
    noviceMatches: kInt,
    returnBonus: kInt,
    returnMatches: kInt,
    breakDays: z.number().int().min(1).max(3650),
    floor: z.number().int().min(0).max(1000),
    rttfA: z.number().min(0).max(10),
    rttfB: z.number().min(-2000).max(2000),
    minParticipants: z.number().int().min(2).max(64),
    correctionHours: z.number().int().min(0).max(24 * 60),
    inactiveDays: z.number().int().min(1).max(3650),
  }),
  levels: z
    .object(Object.fromEntries(Object.keys(START_LEVELS).map((k) => [k, z.number().int().min(100).max(3000)])) as Record<keyof typeof START_LEVELS, z.ZodNumber>)
    .refine((v) => Object.keys(START_LEVELS).every((k, i, keys) => i === 0 || v[k as keyof typeof v] >= v[keys[i - 1] as keyof typeof v]), { message: 'settings.levels_order' }),
  commission: z.object({ percent: z.number().min(0).max(50), minimum: z.number().int().min(0).nullable() }),
  holds: z.object({ entryMinutes: z.number().int().min(5).max(120), waitlistMinutes: z.number().int().min(5).max(240), payoutHoldDays: z.number().int().min(0).max(60) }),
  notify_templates: z.record(z.string().max(60), z.object({ title: text.optional(), body: text.optional() })),
  texts: z.object({ ru: z.record(z.string().max(120), text), kk: z.record(z.string().max(120), text), en: z.record(z.string().max(120), text) }),
} as const
type SettingKey = keyof typeof SETTINGS

const DEFAULTS: Record<SettingKey, unknown> = {
  rating: DEFAULT_RATING,
  levels: START_LEVELS,
  commission: DEFAULT_COMMISSION,
  holds: { entryMinutes: 15, waitlistMinutes: 30, payoutHoldDays: 3 },
  notify_templates: {},
  texts: { ru: {}, kk: {}, en: {} },
}

/** Rating settings gain new keys over time: stored values are laid over the defaults. */
const merged = (k: SettingKey, value: unknown) => (value == null ? DEFAULTS[k] : RATING_KEYS.has(k) ? { ...(DEFAULTS[k] as object), ...(value as object) } : value)

async function readSettings() {
  const rows = await db.selectFrom('platform_settings').select(['key', 'value', 'updated_at']).where('key', 'in', Object.keys(SETTINGS)).execute()
  return Object.fromEntries((Object.keys(SETTINGS) as SettingKey[]).map((k) => [k, merged(k, rows.find((r) => r.key === k)?.value)])) as Record<SettingKey, unknown>
}

/** Loads admin-edited notification templates into the renderer (server start and after every save). */
export async function loadTemplateOverrides(): Promise<void> {
  const row = await db.selectFrom('platform_settings').select('value').where('key', '=', 'notify_templates').executeTakeFirst()
  setTemplateOverrides((row?.value as Record<string, { title?: string; body?: string }>) ?? {})
}

adminSystemRouter.get(
  '/settings',
  handler(async (req, res) => {
    requirePlatformAdmin(req)
    res.json(await readSettings())
  }),
)

adminSystemRouter.put(
  '/settings/:key',
  handler(async (req, res) => {
    const admin = requirePlatformAdmin(req)
    const key = z.enum(Object.keys(SETTINGS) as [SettingKey, ...SettingKey[]]).parse(req.params.key)
    const value = parseBody(SETTINGS[key] as z.ZodType, req)
    const before = (await readSettings())[key]
    if (RATING_KEYS.has(key) && JSON.stringify({ ...(before as object), ...(value as object) }) === JSON.stringify(before)) return void res.json(value)
    await db
      .insertInto('platform_settings')
      .values({ key, value: json(value) })
      .onConflict((oc) => oc.column('key').doUpdateSet({ value: json(value), updated_at: new Date() }))
      .execute()
    await audit({ actorUserId: admin.id, entity: 'platform_setting', entityId: key, action: 'update', before, after: value })
    if (key === 'notify_templates') await loadTemplateOverrides()
    if (RATING_KEYS.has(key)) await requestRecalc({ reason: `setting ${key} changed`, actorUserId: admin.id })
    res.json(value)
  }),
)

/** Text overrides in three languages for the web app (public, cached briefly by nginx). */
publicSettingsRouter.get(
  '/texts',
  handler(async (_req, res) => {
    const row = await db.selectFrom('platform_settings').select('value').where('key', '=', 'texts').executeTakeFirst()
    res.set('Cache-Control', 'public, max-age=60').json(row?.value ?? DEFAULTS.texts)
  }),
)

adminSystemRouter.get(
  '/audit',
  handler(async (req, res) => {
    requirePlatformAdmin(req)
    const q = parseQuery(
      z.object({
        entity: z.string().max(40).optional(),
        action: z.string().max(40).optional(),
        actor: z.string().max(120).optional(),
        clubId: z.coerce.number().int().positive().optional(),
        entityId: z.string().max(40).optional(),
        from: isoDate.optional(),
        to: isoDate.optional(),
        before: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
      req,
    )
    const rows = await db
      .selectFrom('audit_log as a')
      .leftJoin('users as u', 'u.id', 'a.actor_user_id')
      .leftJoin('clubs as c', 'c.id', 'a.club_id')
      .select(['a.id', 'a.at', 'a.entity', 'a.entity_id', 'a.action', 'a.before', 'a.after', 'a.reason', 'a.club_id', 'c.name as club', 'u.email as actor'])
      .$if(q.entity != null, (b) => b.where('a.entity', '=', q.entity!))
      .$if(q.action != null, (b) => b.where('a.action', '=', q.action!))
      .$if(q.entityId != null, (b) => b.where('a.entity_id', '=', q.entityId!))
      .$if(q.clubId != null, (b) => b.where('a.club_id', '=', q.clubId!))
      .$if(q.actor != null, (b) => b.where('u.email', 'ilike', `%${q.actor!}%`))
      .$if(q.from != null, (b) => b.where('a.at', '>=', new Date(`${q.from}T00:00:00Z`)))
      .$if(q.to != null, (b) => b.where('a.at', '<', new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86400000)))
      .$if(q.before != null, (b) => b.where('a.id', '<', q.before!))
      .orderBy('a.id', 'desc')
      .limit(q.limit)
      .execute()
    res.json(rows)
  }),
)

/** Club cabinet for the admin in read-only mode: same shape as /my/clubs, writes stay forbidden on the server. */
adminSystemRouter.get(
  '/clubs/:id/view',
  handler(async (req, res) => {
    const admin = requirePlatformAdmin(req)
    const id = intParam(req, 'id')
    const club = await db.selectFrom('clubs').select(['id', 'slug', 'name', 'status']).where('id', '=', id).executeTakeFirst()
    if (!club) throw notFound('club.not_found')
    const halls = await db.selectFrom('halls').select(['id', 'name']).where('club_id', '=', id).execute()
    await audit({ actorUserId: admin.id, clubId: id, entity: 'club', entityId: id, action: 'view_as' })
    res.json({ ...club, role: 'organizer', rights: [...CLUB_RIGHTS], scope: null, halls, readOnly: true })
  }),
)

adminSystemRouter.get(
  '/clubs/all',
  handler(async (req, res) => {
    requirePlatformAdmin(req)
    const { q } = parseQuery(z.object({ q: z.string().trim().max(100).default('') }), req)
    res.json(await db.selectFrom('clubs').select(['id', 'slug', 'name', 'status']).$if(q !== '', (b) => b.where('name', 'ilike', `%${q}%`)).orderBy('name').limit(100).execute())
  }),
)

// --- Rating rules transition (spec 7) and replay state (А-4, А-5) --------------------------------

adminSystemRouter.get(
  '/rating/transition',
  handler(async (req, res) => {
    requirePlatformAdmin(req)
    res.json({ ...(await transitionSummary()), recalc: await recalcStatus() })
  }),
)

adminSystemRouter.post(
  '/rating/transition',
  handler(async (req, res) => {
    const admin = requirePlatformAdmin(req)
    if ((await recalcStatus()).running) throw conflict('rating.recalc_running')
    const summary = await enableNewRules(admin.id)
    await requestRecalc({ reason: 'new rating rules enabled', actorUserId: admin.id })
    res.json(summary)
  }),
)
