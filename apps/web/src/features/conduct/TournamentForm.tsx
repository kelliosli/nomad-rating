import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import type { FormEvent, ReactNode } from 'react'
import { utcToZoned, zonedToUtc } from '@nomad/shared'
import { api } from '../../api/client.ts'
import type { TournamentCategory } from '../../api/types.ts'
import { useApi } from '../../app/hooks.ts'
import { errorText, t } from '../../i18n/index.ts'
import { formatTime, localDate, parseHhmm, hhmm, restrictionLabel } from '../../i18n/format.ts'
import { Field, StatusChip } from '../../ui/kit.tsx'
import { ask } from '../../ui/dialogs.tsx'

type Settings = {
  waitlist?: boolean
}
export type TournamentInput = {
  id?: number
  status?: string
  type?: string
  title?: string
  categoryName?: string | null
  startsAt?: string
  registrationClosesAt?: string | null
  maxParticipants?: number
  fee?: number
  description?: string
  restrictions?: {
    ratingMin?: number | null
    ratingMax?: number | null
    gender?: 'm' | 'f' | null
    ageMin?: number | null
    ageMax?: number | null
    ratingSumMin?: number | null
    ratingSumMax?: number | null
  }
  refundRules?: { hoursBefore: number; percent: number }[]
  settings?: Settings
  tableIds?: number[]
  seriesId?: number | null
}
const TZ = 'Asia/Almaty'
const CLOSE_HOURS = [0, 2, 6, 12, 24, 48, 72]

function ratingRangeLabels(type: string) {
  if (type === 'doubles') return { from: t.wiz.pairRatingSumFrom, to: t.wiz.pairRatingSumTo }
  if (type === 'team') return { from: t.wiz.teamRatingSumFrom, to: t.wiz.teamRatingSumTo }
  return { from: t.m.ratingFrom, to: t.m.ratingTo }
}

/** Rating / age limit: a switch for «not needed» and a from–to pair behind it. */
function LimitBlock({
  label,
  on,
  onToggle,
  children,
}: {
  label: string
  on: boolean
  onToggle: (v: boolean) => void
  children: ReactNode
}) {
  return (
    <fieldset className="field--wide">
      <legend>{label}</legend>
      <div className="stack">
        <label className="switch">
          <input type="checkbox" checked={!on} onChange={(e) => onToggle(!e.target.checked)} />
          {t.wiz.noLimit}
        </label>
        {on && <div className="form form--cols">{children}</div>}
      </div>
    </fieldset>
  )
}

/** One category of a tournament day, as edited in the category window. */
export type CategoryDraft = {
  id?: number
  name: string
  time: string
  type: string
  gender: '' | 'm' | 'f'
  max: number
  ratingMin: number | null
  ratingMax: number | null
  ratingSumMin: number | null
  ratingSumMax: number | null
  ageMin: number | null
  ageMax: number | null
}

export const newCategory = (time = '11:00'): CategoryDraft => ({
  name: '',
  time,
  type: 'singles',
  gender: '',
  max: 16,
  ratingMin: null,
  ratingMax: null,
  ratingSumMin: null,
  ratingSumMax: null,
  ageMin: null,
  ageMax: null,
})

/** API fields of a category (time, restrictions, and size). */
export function categoryBody(c: CategoryDraft, date: string) {
  return {
    startsAt: zonedToUtc(date, parseHhmm(c.time), TZ).toISOString(),
    maxParticipants: c.max,
    restrictions: {
      ratingMin: c.ratingMin,
      ratingMax: c.ratingMax,
      ratingSumMin: c.ratingSumMin,
      ratingSumMax: c.ratingSumMax,
      gender: c.gender || null,
      ageMin: c.ageMin,
      ageMax: c.ageMax,
    },
  }
}

/** Category window: name, time, restrictions, and size in one place. */
export function CategoryModal(p: {
  initial: CategoryDraft
  main?: boolean
  /** Existing category: its kind (singles / pairs / teams) is fixed. */
  fixedType?: boolean
  onSave: (c: CategoryDraft) => Promise<string | null>
  onClose: () => void
}) {
  const [c, setC] = useState<CategoryDraft>(p.initial)
  const [ratingOn, setRatingOn] = useState(
    c.ratingMin != null || c.ratingMax != null || c.ratingSumMin != null || c.ratingSumMax != null,
  )
  const [ageOn, setAgeOn] = useState(c.ageMin != null || c.ageMax != null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<CategoryDraft>) => setC((x) => ({ ...x, ...patch }))
  const save = async () => {
    if (!p.main && c.name.trim().length < 2) return setError(t.cat.nameRequired)
    setBusy(true)
    setError(null)
    const err = await p.onSave({
      ...c,
      name: c.name.trim(),
      ratingMin: ratingOn ? c.ratingMin : null,
      ratingMax: ratingOn ? c.ratingMax : null,
      ratingSumMin: ratingOn ? c.ratingSumMin : null,
      ratingSumMax: ratingOn ? c.ratingSumMax : null,
      ageMin: ageOn ? c.ageMin : null,
      ageMax: ageOn ? c.ageMax : null,
    })
    setBusy(false)
    if (err) setError(err)
  }
  const num = (v: string) => (v === '' ? null : Number(v))

  return createPortal(
    <div className="modal modal--wide" role="dialog" aria-modal="true" aria-label={t.cat.edit}>
      <div className="panel">
        <div className="panel__head">
          <h2>{p.initial.id || p.initial.name ? t.cat.edit : t.cat.new}</h2>
          <button type="button" className="button button--sm" onClick={p.onClose}>
            {t.common.close}
          </button>
        </div>
        <div className="form form--cols">
          <Field label={t.cat.name} wide>
            <input
              value={c.name}
              maxLength={100}
              placeholder={p.main ? t.cat.main : undefined}
              onChange={(e) => set({ name: e.target.value })}
            />
          </Field>
          <Field label={t.cat.time}>
            <input type="time" required value={c.time} onChange={(e) => set({ time: e.target.value })} />
          </Field>
          <Field label={t.wiz.kind}>
            <select
              value={c.type}
              disabled={p.fixedType}
              onChange={(e) => {
                set({ type: e.target.value, ratingMin: null, ratingMax: null, ratingSumMin: null, ratingSumMax: null })
                setRatingOn(false)
              }}
            >
              <option value="singles">{t.doubles.singles}</option>
              <option value="doubles">{t.teams.pair}</option>
              <option value="team">{t.teams.team}</option>
            </select>
          </Field>
          <Field label={t.ctor.gender}>
            <select value={c.gender} onChange={(e) => set({ gender: e.target.value as CategoryDraft['gender'] })}>
              <option value="">{t.ctor.genderAny}</option>
              <option value="m">{t.ctor.genderValue.m}</option>
              <option value="f">{t.ctor.genderValue.f}</option>
            </select>
          </Field>
          <Field label={t.m.max}>
            <input
              type="number"
              min={4}
              max={256}
              value={c.max}
              onChange={(e) => set({ max: Number(e.target.value) })}
            />
          </Field>
          <LimitBlock label={t.wiz.ratingLimit} on={ratingOn} onToggle={setRatingOn}>
            <Field label={ratingRangeLabels(c.type).from}>
              <input
                type="number"
                min={0}
                max={c.type === 'singles' ? 3000 : undefined}
                value={c.type === 'singles' ? c.ratingMin ?? '' : c.ratingSumMin ?? ''}
                placeholder="—"
                onChange={(e) => set(c.type === 'singles' ? { ratingMin: num(e.target.value) } : { ratingSumMin: num(e.target.value) })}
              />
            </Field>
            <Field label={ratingRangeLabels(c.type).to}>
              <input
                type="number"
                min={0}
                max={c.type === 'singles' ? 3000 : undefined}
                value={c.type === 'singles' ? c.ratingMax ?? '' : c.ratingSumMax ?? ''}
                placeholder="—"
                onChange={(e) => set(c.type === 'singles' ? { ratingMax: num(e.target.value) } : { ratingSumMax: num(e.target.value) })}
              />
            </Field>
            {c.type !== 'singles' && p.fixedType && (p.initial.ratingMin != null || p.initial.ratingMax != null) && (
              <>
                <Field label={t.wiz.memberRatingFrom}>
                  <input
                    type="number"
                    min={0}
                    max={3000}
                    value={c.ratingMin ?? ''}
                    placeholder="—"
                    onChange={(e) => set({ ratingMin: num(e.target.value) })}
                  />
                </Field>
                <Field label={t.wiz.memberRatingTo}>
                  <input
                    type="number"
                    min={0}
                    max={3000}
                    value={c.ratingMax ?? ''}
                    placeholder="—"
                    onChange={(e) => set({ ratingMax: num(e.target.value) })}
                  />
                </Field>
              </>
            )}
          </LimitBlock>
          <LimitBlock label={t.wiz.ageLimit} on={ageOn} onToggle={setAgeOn}>
            <Field label={t.ctor.ageFrom}>
              <input
                type="number"
                min={5}
                max={100}
                value={c.ageMin ?? ''}
                placeholder="—"
                onChange={(e) => set({ ageMin: num(e.target.value) })}
              />
            </Field>
            <Field label={t.ctor.ageTo}>
              <input
                type="number"
                min={5}
                max={100}
                value={c.ageMax ?? ''}
                placeholder="—"
                onChange={(e) => set({ ageMax: num(e.target.value) })}
              />
            </Field>
          </LimitBlock>
        </div>
        {error && <p className="note note--error">{error}</p>}
        <div className="row">
          <button
            type="button"
            className="button button--primary"
            disabled={busy || !c.time}
            onClick={() => void save()}
          >
            {t.common.save}
          </button>
          <button type="button" className="button" onClick={p.onClose}>
            {t.common.cancel}
          </button>
        </div>
      </div>
    </div>,
    document.querySelector('.app') ?? document.body,
  )
}

export type CategoryRow = {
  key: string | number
  name: ReactNode
  time: string
  limits: string | null
  extra?: ReactNode
  removable: boolean
}

/** Categories of a tournament day: one row each, with edit and remove buttons. */
export function CategoryTable(p: {
  rows: CategoryRow[]
  onAdd?: () => void
  onEdit: (i: number) => void
  onRemove: (i: number) => void
}) {
  return (
    <fieldset className="field--wide">
      <legend>{t.cat.title}</legend>
      <div className="stack">
        <div className="catlist">
          {p.rows.map((r, i) => (
            <div className="catlist__row" key={r.key}>
              <span className="mono muted">{i + 1}</span>
              <b>{r.name}</b>
              <span className="small muted">{r.limits ?? t.t.noLimits}</span>
              {r.extra}
              <span className="mono">{r.time}</span>
              <button type="button" className="button button--sm" aria-label={t.cat.edit} onClick={() => p.onEdit(i)}>
                ✎
              </button>
              <button
                type="button"
                className="button button--sm button--ghost"
                aria-label={t.ctor.remove}
                disabled={!r.removable}
                onClick={() => p.onRemove(i)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        {p.onAdd && (
          <div>
            <button type="button" className="button button--sm" onClick={p.onAdd}>
              + {t.cat.new}
            </button>
          </div>
        )}
      </div>
    </fieldset>
  )
}

type Detail = TournamentInput & { id: number; slug: string }
const draftOf = (d: Detail, main: boolean): CategoryDraft => {
  const r = d.restrictions ?? {}
  return {
    id: d.id,
    name: (main ? d.categoryName : d.title) ?? '',
    time: hhmm(utcToZoned(new Date(d.startsAt!), TZ).minutes),
    type: d.type ?? 'singles',
    gender: r.gender ?? '',
    max: d.maxParticipants ?? 16,
    ratingMin: r.ratingMin ?? null,
    ratingMax: r.ratingMax ?? null,
    ratingSumMin: r.ratingSumMin ?? null,
    ratingSumMax: r.ratingSumMax ?? null,
    ageMin: r.ageMin ?? null,
    ageMax: r.ageMax ?? null,
  }
}

/** Categories of a saved tournament: every change goes to the server at once. */
export function SavedCategories(p: {
  main: Detail
  list: TournamentCategory[]
  clubId: number
  hallId: number
  onChanged: () => void
}) {
  const [editing, setEditing] = useState<{ draft: CategoryDraft; main: boolean; fixed: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const date = utcToZoned(new Date(p.main.startsAt!), TZ).date
  const list = p.list.length
    ? p.list
    : [
        {
          id: p.main.id,
          slug: p.main.slug,
          name: p.main.categoryName ?? null,
          isMain: true,
          startsAt: p.main.startsAt!,
          status: p.main.status ?? 'draft',
          type: p.main.type ?? 'singles',
          restrictions: p.main.restrictions ?? {},
          fee: p.main.fee ?? 0,
          maxParticipants: p.main.maxParticipants ?? 16,
          taken: 0,
          myStatus: null,
          registrationClosesAt: p.main.registrationClosesAt ?? null,
          waitlist: p.main.settings?.waitlist !== false,
        },
      ]
  const open = ['draft', 'published', 'registration_closed'].includes(p.main.status ?? 'draft')

  const edit = async (c: TournamentCategory) => {
    try {
      const d = c.id === p.main.id ? p.main : await api<Detail>(`/tournaments/${c.id}`)
      setEditing({ draft: draftOf(d, c.isMain), main: c.isMain, fixed: true })
    } catch (e) {
      setError(errorText(e))
    }
  }
  const save = async (c: CategoryDraft): Promise<string | null> => {
    const body = categoryBody(c, date)
    try {
      if (c.id === p.main.id)
        await api(`/tournaments/${c.id}`, { method: 'PATCH', json: { ...body, categoryName: c.name || null } })
      else if (c.id) await api(`/tournaments/${c.id}`, { method: 'PATCH', json: { ...body, title: c.name } })
      else
        await api(`/clubs/${p.clubId}/tournaments`, {
          method: 'POST',
          json: {
            ...body,
            hallId: p.hallId,
            parentId: p.main.id,
            title: c.name,
            type: c.type,
            fee: p.main.fee,
            refundRules: p.main.refundRules,
            tableIds: p.main.tableIds,
            description: p.main.description,
            seriesId: p.main.seriesId,
            settings: p.main.settings,
          },
        })
      setEditing(null)
      p.onChanged()
      return null
    } catch (e) {
      return errorText(e)
    }
  }
  const remove = async (c: TournamentCategory) => {
    const reason = (await ask.prompt(t.cat.removeReason(c.name ?? '')))?.trim()
    if (!reason || reason.length < 3) return
    try {
      await api(`/tournaments/${c.id}/cancel`, { method: 'POST', json: { reason } })
      p.onChanged()
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <>
      <CategoryTable
        rows={list.map((c) => ({
          key: c.id,
          name:
            c.id === p.main.id ? (
              (c.name ?? t.cat.main)
            ) : (
              <Link to={`/manage/tournaments/${c.id}`}>{c.name ?? t.cat.main}</Link>
            ),
          time: formatTime(c.startsAt),
          limits: restrictionLabel(c.restrictions),
          extra: (
            <>
              <StatusChip status={c.status} />
              <span className="small muted">
                {c.taken}/{c.maxParticipants}
              </span>
            </>
          ),
          removable: !c.isMain && ['draft', 'published', 'registration_closed'].includes(c.status),
        }))}
        onAdd={
          open
            ? () =>
                setEditing({ draft: { ...newCategory(), type: p.main.type ?? 'singles' }, main: false, fixed: false })
            : undefined
        }
        onEdit={(i) => void edit(list[i]!)}
        onRemove={(i) => void remove(list[i]!)}
      />
      {error && <p className="note note--error field--wide">{error}</p>}
      {editing && (
        <CategoryModal
          initial={editing.draft}
          main={editing.main}
          fixedType={editing.fixed}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

export function TournamentForm({
  clubId,
  hallId,
  initial,
  onSaved,
  parent,
  categoryList,
}: {
  clubId: number
  hallId: number
  initial?: TournamentInput
  onSaved: (id: number) => void
  /** Category of this main tournament: same day, the title is the category name. */
  parent?: { id: number; startsAt: string }
  /** Categories of a saved main tournament (with itself). */
  categoryList?: TournamentCategory[]
}) {
  const editing = initial?.id != null
  const formRef = useRef<HTMLFormElement>(null)
  const series = useApi<{ id: number; name: string }[]>(`/clubs/${clubId}/series`)
  const [type, setType] = useState(initial?.type ?? 'singles')
  const [multi, setMulti] = useState(Boolean(categoryList && categoryList.length > 1))
  const [cats, setCats] = useState<CategoryDraft[]>([])
  const [catEdit, setCatEdit] = useState<number | null>(null)
  const [max, setMax] = useState(initial?.maxParticipants ?? 16)
  const [refund, setRefund] = useState(initial?.refundRules ?? [{ hoursBefore: 24, percent: 100 }])
  const [waitlist, setWaitlist] = useState(initial?.settings?.waitlist !== false)
  const r0 = initial?.restrictions ?? {}
  const [ratingLimit, setRatingLimit] = useState(
    r0.ratingMin != null || r0.ratingMax != null || r0.ratingSumMin != null || r0.ratingSumMax != null,
  )
  const [ageLimit, setAgeLimit] = useState(r0.ageMin != null || r0.ageMax != null)
  const [closeHours, setCloseHours] = useState(() => {
    if (!initial?.startsAt || !initial.registrationClosesAt) return 0
    const diff = Math.round(
      (new Date(initial.startsAt).getTime() - new Date(initial.registrationClosesAt).getTime()) / 3600000,
    )
    return CLOSE_HOURS.includes(diff) ? diff : 0
  })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const toggleMulti = (on: boolean) => {
    setMulti(on)
    if (!on || editing || cats.length) return
    const time = (formRef.current?.elements.namedItem('time') as HTMLInputElement | null)?.value || '11:00'
    setCats([
      {
        ...newCategory(time),
        type,
        max,
      },
    ])
  }

  const local = initial?.startsAt ? utcToZoned(new Date(initial.startsAt), TZ) : null
  const r = r0
  const ratingLabels = ratingRangeLabels(type)

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : null)
    let seriesId = f.get('seriesId') ? Number(f.get('seriesId')) : null
    setBusy(true)
    setMessage(null)
    try {
      if (f.get('seriesId') === 'new') {
        const name = await ask.prompt(t.ctor.seriesName)
        seriesId = name
          ? (await api<{ id: number }>(`/clubs/${clubId}/series`, { method: 'POST', json: { name } })).id
          : null
        series.reload()
      }
      const date = String(f.get('date'))
      const first = multi && !editing ? cats[0] : undefined
      const time = first ? first.time : multi && local ? hhmm(local.minutes) : String(f.get('time'))
      const startsAt = zonedToUtc(date, parseHhmm(time), TZ)
      const body: Record<string, unknown> = {
        ...(!editing && { type }),
        title: f.get('title'),
        ...(parent && !editing && { parentId: parent.id }),
        startsAt: startsAt.toISOString(),
        registrationClosesAt: new Date(startsAt.getTime() - closeHours * 3600000).toISOString(),
        maxParticipants: max,
        fee: Math.round(Number(f.get('fee') || 0) * 100),
        restrictions: {
          ratingMin: ratingLimit ? num('ratingMin') : null,
          ratingMax: ratingLimit ? num('ratingMax') : null,
          gender: f.get('gender') || null,
          ageMin: ageLimit ? num('ageMin') : null,
          ageMax: ageLimit ? num('ageMax') : null,
          ratingSumMin: ratingLimit && type !== 'singles' ? num('ratingSumMin') : null,
          ratingSumMax: ratingLimit && type !== 'singles' ? num('ratingSumMax') : null,
        },
        description: f.get('description') ?? '',
        refundRules: refund,
        seriesId,
        settings: { waitlist },
      }
      if (multi) {
        for (const k of ['maxParticipants', 'restrictions']) delete body[k]
        if (first)
          Object.assign(body, categoryBody(first, date), {
            type: first.type,
            categoryName: first.name || null,
          })
      }
      if (editing) {
        await api(`/tournaments/${initial.id}`, { method: 'PATCH', json: body })
        setMessage({ ok: true, text: t.ctor.saved })
        onSaved(initial.id!)
      } else {
        const created = await api<{ id: number }>(`/clubs/${clubId}/tournaments`, {
          method: 'POST',
          json: { hallId, ...body },
        })
        for (const c of multi ? cats.slice(1) : []) {
          const own = categoryBody(c, date)
          await api(`/clubs/${clubId}/tournaments`, {
            method: 'POST',
            json: {
              ...body,
              ...own,
              hallId,
              parentId: created.id,
              title: c.name,
              type: c.type,
              categoryName: undefined,
              registrationClosesAt: new Date(new Date(own.startsAt).getTime() - closeHours * 3600000).toISOString(),
            },
          }).catch((err: unknown) => setMessage({ ok: false, text: `${c.name}: ${errorText(err)}` }))
        }
        onSaved(created.id)
      }
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tournament-editor">
      <header className="tournament-editor__header">
        <div>
          <p className="tournament-editor__context">{t.m.tournaments}</p>
          <h1>{editing ? t.ctor.edit : t.m.newTournament}</h1>
          {!editing && <p className="tournament-editor__intro">{t.wiz.formatAfterCreate}</p>}
        </div>
      </header>
      <form ref={formRef} className="tournament-editor__form" onSubmit={(e) => void onSubmit(e)}>
        <div className="tournament-editor__sections">
          <section className="stack">
            <h2>{t.wiz.steps.basics}</h2>
            <div className="form form--cols">
              <Field label={parent ? t.cat.name : t.m.name} wide>
                <input
                  name="title"
                  required
                  minLength={parent ? 2 : 3}
                  maxLength={150}
                  defaultValue={initial?.title}
                  placeholder={parent ? undefined : t.misc.tournamentPlaceholder}
                />
              </Field>
              {!parent && (
                <label className="switch field--wide tournament-editor__category-toggle">
                  <input
                    type="checkbox"
                    checked={multi}
                    disabled={(categoryList?.length ?? 0) > 1}
                    onChange={(e) => toggleMulti(e.target.checked)}
                  />
                  {t.cat.multi}
                </label>
              )}
              <Field label={t.m.date}>
                <input
                  name="date"
                  type="date"
                  required
                  readOnly={Boolean(parent)}
                  defaultValue={
                    parent ? utcToZoned(new Date(parent.startsAt), TZ).date : local ? local.date : localDate(new Date())
                  }
                />
                {parent && <span className="hint">{t.cat.sameDay}</span>}
              </Field>
              {!multi && (
                <Field label={t.m.time}>
                  <input name="time" type="time" required defaultValue={local ? hhmm(local.minutes) : '11:00'} />
                </Field>
              )}
              {multi &&
                (editing ? (
                  <SavedCategories
                    main={initial as Detail}
                    list={categoryList ?? []}
                    clubId={clubId}
                    hallId={hallId}
                    onChanged={() => onSaved(initial!.id!)}
                  />
                ) : (
                  <CategoryTable
                    rows={cats.map((c, i) => ({
                      key: i,
                      name: c.name || (i === 0 ? t.cat.main : '—'),
                      time: c.time,
                      limits: restrictionLabel({ ...c, gender: c.gender || null }),
                      removable: cats.length > 1,
                    }))}
                    onAdd={() => setCatEdit(cats.length)}
                    onEdit={setCatEdit}
                    onRemove={(i) => setCats(cats.filter((_, k) => k !== i))}
                  />
                ))}
              {!multi && (
                <>
                  <Field label={t.m.max}>
                    <input
                      type="number"
                      min={4}
                      max={256}
                      value={max}
                      onChange={(e) => setMax(Number(e.target.value))}
                      required
                    />
                  </Field>
                </>
              )}
              {!multi && (
                <>
                  <Field label={t.ctor.gender}>
                    <select name="gender" defaultValue={r.gender ?? ''}>
                      <option value="">{t.ctor.genderAny}</option>
                      <option value="m">{t.ctor.genderValue.m}</option>
                      <option value="f">{t.ctor.genderValue.f}</option>
                    </select>
                  </Field>
                  <Field label={t.wiz.kind}>
                    {editing ? (
                      <input
                        value={type === 'team' ? t.teams.team : type === 'doubles' ? t.teams.pair : t.doubles.singles}
                        readOnly
                        disabled
                      />
                    ) : (
                      <select value={type} onChange={(e) => setType(e.target.value)}>
                        <option value="singles">{t.doubles.singles}</option>
                        <option value="doubles">{t.teams.pair}</option>
                        <option value="team">{t.teams.team}</option>
                      </select>
                    )}
                  </Field>
                  <LimitBlock key={type} label={t.wiz.ratingLimit} on={ratingLimit} onToggle={setRatingLimit}>
                    <Field label={ratingLabels.from}>
                      <input
                        name={type === 'singles' ? 'ratingMin' : 'ratingSumMin'}
                        type="number"
                        min={0}
                        max={type === 'singles' ? 3000 : undefined}
                        defaultValue={type === 'singles' ? r.ratingMin ?? '' : r.ratingSumMin ?? ''}
                        placeholder="—"
                      />
                    </Field>
                    <Field label={ratingLabels.to}>
                      <input
                        name={type === 'singles' ? 'ratingMax' : 'ratingSumMax'}
                        type="number"
                        min={0}
                        max={type === 'singles' ? 3000 : undefined}
                        defaultValue={type === 'singles' ? r.ratingMax ?? '' : r.ratingSumMax ?? ''}
                        placeholder="—"
                      />
                    </Field>
                    {type !== 'singles' && editing && (r.ratingMin != null || r.ratingMax != null) && (
                      <>
                        <Field label={t.wiz.memberRatingFrom}>
                          <input name="ratingMin" type="number" min={0} max={3000} defaultValue={r.ratingMin ?? ''} placeholder="—" />
                        </Field>
                        <Field label={t.wiz.memberRatingTo}>
                          <input name="ratingMax" type="number" min={0} max={3000} defaultValue={r.ratingMax ?? ''} placeholder="—" />
                        </Field>
                      </>
                    )}
                  </LimitBlock>
                  <LimitBlock label={t.wiz.ageLimit} on={ageLimit} onToggle={setAgeLimit}>
                    <Field label={t.ctor.ageFrom}>
                      <input
                        name="ageMin"
                        type="number"
                        min={5}
                        max={100}
                        defaultValue={r.ageMin ?? ''}
                        placeholder="—"
                      />
                    </Field>
                    <Field label={t.ctor.ageTo}>
                      <input
                        name="ageMax"
                        type="number"
                        min={5}
                        max={100}
                        defaultValue={r.ageMax ?? ''}
                        placeholder="—"
                      />
                    </Field>
                  </LimitBlock>
                </>
              )}
              <Field label={t.m.description} wide>
                <textarea name="description" maxLength={10000} defaultValue={initial?.description} />
              </Field>
            </div>
          </section>

          <section className="stack">
            <h2>{t.wiz.steps.payment}</h2>
            <div className="form form--cols">
              <Field label={t.m.fee}>
                <input
                  name="fee"
                  type="number"
                  min={0}
                  step={100}
                  defaultValue={initial?.fee != null ? initial.fee / 100 : 3000}
                />
              </Field>
              <Field label={t.wiz.regCloses}>
                <select value={closeHours} onChange={(e) => setCloseHours(Number(e.target.value))}>
                  {CLOSE_HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h === 0 ? t.wiz.regClosesAtStart : t.wiz.regClosesHours(h)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t.ctor.series}>
                <select name="seriesId" defaultValue={initial?.seriesId ?? ''}>
                  <option value="">{t.ctor.noSeries}</option>
                  {series.data?.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                  <option value="new">{t.ctor.newSeries}</option>
                </select>
              </Field>
              <div className="field--wide stack">
                <label className="switch">
                  <input type="checkbox" checked={waitlist} onChange={(e) => setWaitlist(e.target.checked)} />
                  {t.wiz.waitlist}
                </label>
                <span className="hint">{t.wiz.waitlistHint}</span>
              </div>
              <fieldset className="field--wide">
                <legend>{t.ctor.refund}</legend>
                <div className="stack">
                  {refund.map((rule, i) => (
                    <div className="row" key={i}>
                      <input
                        type="number"
                        min={0}
                        style={{ width: '7em' }}
                        aria-label={t.ctor.refundHours}
                        value={rule.hoursBefore}
                        onChange={(e) =>
                          setRefund(refund.map((x, k) => (k === i ? { ...x, hoursBefore: Number(e.target.value) } : x)))
                        }
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        style={{ width: '7em' }}
                        aria-label={t.ctor.refundPercent}
                        value={rule.percent}
                        onChange={(e) =>
                          setRefund(refund.map((x, k) => (k === i ? { ...x, percent: Number(e.target.value) } : x)))
                        }
                      />
                      <span className="small muted">{t.ctor.refundRule(rule.hoursBefore, rule.percent)}</span>
                      <button
                        type="button"
                        className="button button--sm button--ghost"
                        onClick={() => setRefund(refund.filter((_, k) => k !== i))}
                      >
                        {t.ctor.remove}
                      </button>
                    </div>
                  ))}
                  <div>
                    <button
                      type="button"
                      className="button button--sm"
                      onClick={() => setRefund([...refund, { hoursBefore: 0, percent: 0 }])}
                    >
                      +
                    </button>
                  </div>
                </div>
              </fieldset>
            </div>
          </section>
        </div>

        {message && <p className={`note ${message.ok ? 'note--ok' : 'note--error'}`}>{message.text}</p>}
        <div className="formbar tournament-editor__actions">
          <button className="button button--primary" disabled={busy}>
            {editing ? t.ctor.save : t.m.create}
          </button>
        </div>
      </form>
      {catEdit != null && (
        <CategoryModal
          initial={cats[catEdit] ?? { ...newCategory(cats[0]?.time), type }}
          main={catEdit === 0}
          onClose={() => setCatEdit(null)}
          onSave={async (c) => {
            setCats(catEdit < cats.length ? cats.map((x, k) => (k === catEdit ? c : x)) : [...cats, c])
            setCatEdit(null)
            return null
          }}
        />
      )}
    </div>
  )
}
