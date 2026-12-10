import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api/client.ts'
import type { FormatOption, FormatPreview } from '../../api/types.ts'
import { useApi } from '../../app/hooks.ts'
import { formatDuration } from '../../i18n/format.ts'
import { errorText, t } from '../../i18n/index.ts'
import { ask } from '../../ui/dialogs.tsx'
import { Field } from '../../ui/kit.tsx'
import {
  MeetingFormatBuilder,
  READY_SCHEMES,
  emptyCustomScheme,
  isCustomScheme,
  validateScheme,
} from '../teams/MeetingFormat.tsx'
import type { MeetingScheme } from '../teams/MeetingFormat.tsx'

type Rules = { winsNeeded: number; pointsToWin: number; gamePoints: 'none' | 'optional' | 'required' }
type StageMatch = { match?: Partial<Rules>; rounds?: { semifinal?: Partial<Rules>; final?: Partial<Rules> } }
type Stage = StageMatch &
  (
    | {
        id: string
        kind: 'groups'
        name: string
        groupSize: number
        seeding: 'snake' | 'even' | 'rating' | 'random' | 'manual'
      }
    | { id: string; kind: 'round_robin'; name: string }
    | { id: string; kind: 'single_elim'; name: string; thirdPlace: 'match' | 'shared' }
    | { id: string; kind: 'all_places'; name: string; eliminateAfter?: number | null }
    | { id: string; kind: 'minus2'; name: string; scheme?: 'long32'; eliminateAfter?: number | null }
    | { id: string; kind: 'mixed'; name: string; lowerRounds: number; eliminateAfter?: number | null }
  )
type Rule =
  | { by: 'places'; places: number[] }
  | { by: 'top'; count: number }
  | { by: 'all' }
  | { by: 'best_of_place'; place: number; count: number }
export type Format = {
  version: 1
  template: string
  stages: Stage[]
  transitions: { from: string; to: string; rule: Rule }[]
  placement: { stage: string; who: 'all' | 'not_advanced' }[]
  match: Rules
  groupPoints: { win: number; loss: number; walkover: number }
  tiebreaks: string[]
  restMinutes: number
}
const KINDS = ['groups', 'round_robin', 'single_elim', 'all_places', 'minus2', 'mixed'] as const
const isBracket = (kind: string) =>
  kind === 'single_elim' || kind === 'all_places' || kind === 'minus2' || kind === 'mixed'
const TIEBREAKS = ['h2h_points', 'h2h_sets_ratio', 'h2h_points_ratio', 'rating', 'lots']

function newStage(kind: (typeof KINDS)[number], index: number): Stage {
  const id = `s${index + 1}`
  const name = t.ctor.kind[kind]!
  if (kind === 'groups') return { id, kind, name, groupSize: 4, seeding: 'snake' }
  if (kind === 'single_elim') return { id, kind, name, thirdPlace: 'match' }
  if (kind === 'mixed') return { id, kind, name, lowerRounds: 2 }
  return { id, kind, name }
}

/** Keeps transitions and final placement consistent after the stage list changed. */
function normalize(f: Format): Format {
  const ids = f.stages.map((s) => s.id)
  const transitions = f.transitions.filter(
    (x) => ids.includes(x.from) && ids.includes(x.to) && ids.indexOf(x.to) > ids.indexOf(x.from),
  )
  f.stages.forEach((s, i) => {
    if (i > 0 && !transitions.some((x) => x.to === s.id)) {
      const from = [...f.stages.slice(0, i)].reverse().find((p) => p.kind === 'groups' || p.kind === 'round_robin')
      if (from) transitions.push({ from: from.id, to: s.id, rule: { by: 'top', count: 8 } })
    }
  })
  const placement: Format['placement'] = [
    ...f.stages.filter((s) => isBracket(s.kind)).map((s) => ({ stage: s.id, who: 'all' as const })),
    ...f.stages
      .filter(
        (s) =>
          (s.kind === 'groups' || s.kind === 'round_robin') &&
          !transitions.some((x) => x.from === s.id && x.rule.by === 'all'),
      )
      .map((s) => ({
        stage: s.id,
        who: (transitions.some((x) => x.from === s.id) ? 'not_advanced' : 'all') as 'all' | 'not_advanced',
      })),
  ]
  return { ...f, template: 'custom', transitions, placement }
}

/** Override select: empty value = inherit from the tournament setting. */
function Override({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string | number | undefined
  options: [string, string][]
  onChange: (v: string | undefined) => void
}) {
  return (
    <label className="small">
      {label}{' '}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">{t.ctor.inherit}</option>
        {options.map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
}

const WINS: [string, string][] = [2, 3, 4].map((n) => [String(n), `${n} (bo${n * 2 - 1})`])

function StageMatchEditor({ stage, onChange }: { stage: Stage; onChange: (patch: StageMatch) => void }) {
  const bracket = isBracket(stage.kind)
  const clean = (r: Partial<Rules>) => (Object.values(r).some((v) => v != null) ? r : undefined)
  const setMatch = (patch: Partial<Rules>) => onChange({ match: clean({ ...stage.match, ...patch }) })
  const setRound = (round: 'semifinal' | 'final', wins: string | undefined) =>
    onChange({ rounds: { ...stage.rounds, [round]: wins ? { winsNeeded: Number(wins) } : undefined } })
  return (
    <div className="row">
      <Override
        label={t.ctor.winsNeeded}
        value={stage.match?.winsNeeded}
        options={WINS}
        onChange={(v) => setMatch({ winsNeeded: v ? Number(v) : undefined })}
      />
      <Override
        label={t.ctor.gamePoints}
        value={stage.match?.gamePoints}
        options={Object.entries(t.ctor.gamePointsMode)}
        onChange={(v) => setMatch({ gamePoints: v as Rules['gamePoints'] | undefined })}
      />
      {bracket && (
        <Override
          label={t.ctor.semifinal}
          value={stage.rounds?.semifinal?.winsNeeded}
          options={WINS}
          onChange={(v) => setRound('semifinal', v)}
        />
      )}
      {bracket && (
        <Override
          label={t.ctor.final}
          value={stage.rounds?.final?.winsNeeded}
          options={WINS}
          onChange={(v) => setRound('final', v)}
        />
      )}
    </div>
  )
}

function FormatBuilder({ format, onChange }: { format: Format; onChange: (f: Format) => void }) {
  const set = (f: Partial<Format>) => onChange(normalize({ ...format, ...f }))
  const setStage = (i: number, patch: Partial<Stage>) =>
    set({ stages: format.stages.map((s, k) => (k === i ? ({ ...s, ...patch } as Stage) : s)) })
  const move = (i: number) =>
    set({
      stages: format.stages.map((s, k) => (k === i - 1 ? format.stages[i]! : k === i ? format.stages[i - 1]! : s)),
    })
  const gp = format.groupPoints
  const setRule = (to: string, rule: Rule) =>
    set({ transitions: format.transitions.map((x) => (x.to === to ? { ...x, rule } : x)) })
  return (
    <div className="stack ctor">
      {format.stages.map((s, i) => {
        const incoming = format.transitions.find((x) => x.to === s.id)
        return (
          <div className="ctor__stage" key={s.id}>
            <div className="row">
              <b>{i + 1}.</b>
              <select
                value={s.kind}
                onChange={(e) =>
                  set({
                    stages: format.stages.map((x, k) =>
                      k === i ? { ...newStage(e.target.value as Stage['kind'], i), id: x.id } : x,
                    ),
                  })
                }
                style={{ width: 'auto' }}
              >
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t.ctor.kind[k]}
                  </option>
                ))}
              </select>
              <input
                value={s.name}
                onChange={(e) => setStage(i, { name: e.target.value })}
                aria-label={t.m.name}
                style={{ width: 'auto', flex: '1 1 160px' }}
              />
              {i > 0 && (
                <button type="button" className="button button--sm" aria-label={t.ctor.moveUp} onClick={() => move(i)}>
                  {t.ctor.up}
                </button>
              )}
              {format.stages.length > 1 && (
                <button
                  type="button"
                  className="button button--sm"
                  onClick={() => set({ stages: format.stages.filter((_, k) => k !== i) })}
                >
                  {t.ctor.remove}
                </button>
              )}
            </div>
            {s.kind === 'groups' && (
              <div className="row">
                <label className="small">
                  {t.ctor.groupSize}
                  <input
                    type="number"
                    min={3}
                    max={8}
                    value={s.groupSize}
                    onChange={(e) => setStage(i, { groupSize: Number(e.target.value) })}
                  />
                </label>
                <select
                  value={s.seeding}
                  onChange={(e) => setStage(i, { seeding: e.target.value as 'snake' })}
                  style={{ width: 'auto' }}
                >
                  {Object.entries(t.ctor.seeding).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {s.kind === 'single_elim' && (
              <select
                value={s.thirdPlace}
                onChange={(e) => setStage(i, { thirdPlace: e.target.value as 'match' })}
                style={{ width: 'auto' }}
              >
                {Object.entries(t.ctor.thirdPlace).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            )}
            {(s.kind === 'all_places' || s.kind === 'minus2' || s.kind === 'mixed') && (
              <div className="row small">
                {s.kind === 'minus2' && (
                  <label className="row">
                    {t.ctor.scheme}
                    <select
                      value={s.scheme ?? ''}
                      style={{ width: 'auto' }}
                      onChange={(e) => setStage(i, { scheme: e.target.value === 'long32' ? 'long32' : undefined })}
                    >
                      <option value="">{t.ctor.schemeGeneric}</option>
                      <option value="long32">{t.ctor.schemeLong32}</option>
                    </select>
                  </label>
                )}
                {s.kind === 'mixed' && (
                  <label className="row">
                    {t.ctor.lowerRounds}
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={s.lowerRounds}
                      style={{ width: 70 }}
                      onChange={(e) =>
                        setStage(i, { lowerRounds: Math.min(6, Math.max(1, Number(e.target.value) || 1)) })
                      }
                    />
                  </label>
                )}
                <label className="row">
                  {t.ctor.eliminateAfter}
                  <select
                    value={s.eliminateAfter ?? ''}
                    style={{ width: 'auto' }}
                    onChange={(e) => setStage(i, { eliminateAfter: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">{t.ctor.eliminateOff}</option>
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <StageMatchEditor stage={s} onChange={(patch) => setStage(i, patch)} />
            {incoming && (
              <div className="row small">
                <span className="muted">
                  {t.ctor.who} ({format.stages.find((x) => x.id === incoming.from)?.name}):
                </span>
                <select
                  value={incoming.rule.by}
                  style={{ width: 'auto' }}
                  onChange={(e) => {
                    const by = e.target.value
                    setRule(
                      s.id,
                      by === 'places'
                        ? { by, places: [1, 2] }
                        : by === 'all'
                          ? { by }
                          : by === 'best_of_place'
                            ? { by, place: 3, count: 2 }
                            : { by: 'top', count: 8 },
                    )
                  }}
                >
                  {Object.entries(t.ctor.rule).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {incoming.rule.by === 'places' && (
                  <input
                    aria-label={t.ctor.places}
                    defaultValue={incoming.rule.places.join(',')}
                    onBlur={(e) =>
                      setRule(s.id, {
                        by: 'places',
                        places: e.target.value
                          .split(',')
                          .map((x) => Number(x.trim()))
                          .filter((n) => n > 0),
                      })
                    }
                  />
                )}
                {(incoming.rule.by === 'top' || incoming.rule.by === 'best_of_place') && (
                  <input
                    type="number"
                    min={1}
                    max={128}
                    aria-label={t.ctor.count}
                    value={incoming.rule.count}
                    onChange={(e) =>
                      setRule(s.id, {
                        ...(incoming.rule as { by: 'top'; count: number }),
                        count: Number(e.target.value),
                      })
                    }
                  />
                )}
                {incoming.rule.by === 'best_of_place' && (
                  <input
                    type="number"
                    min={1}
                    max={8}
                    aria-label={t.ctor.place}
                    value={incoming.rule.place}
                    onChange={(e) =>
                      setRule(s.id, {
                        ...(incoming.rule as { by: 'best_of_place'; place: number; count: number }),
                        place: Number(e.target.value),
                      })
                    }
                  />
                )}
              </div>
            )}
          </div>
        )
      })}
      <div className="row">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className="button button--sm"
            onClick={() =>
              set({ stages: [...format.stages, newStage(k, format.stages.length + Math.floor(Math.random() * 1000))] })
            }
          >
            + {t.ctor.kind[k]}
          </button>
        ))}
      </div>
      {format.stages.some((s) => s.kind === 'groups') && (
        <details className="ctor__group-settings">
          <summary>{t.ctor.groupSettings}</summary>
          <div className="stack">
            <h3>{t.ctor.groupPoints}</h3>
            <div className="row">
              {(['win', 'loss', 'walkover'] as const).map((k) => (
                <label className="small" key={k}>
                  {t.ctor.groupPointsFor[k]}{' '}
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={gp[k]}
                    onChange={(e) => set({ groupPoints: { ...gp, [k]: Number(e.target.value) } })}
                  />
                </label>
              ))}
            </div>
            <h3>{t.ctor.tiebreaks}</h3>
            <ol className="small">
              {format.tiebreaks.map((tb, i) => (
                <li key={tb}>
                  {t.ctor.tiebreak[tb]}{' '}
                  {i > 0 && (
                    <button
                      type="button"
                      className="button button--sm"
                      onClick={() =>
                        set({
                          tiebreaks: format.tiebreaks.map((x, k) =>
                            k === i - 1 ? tb : k === i ? format.tiebreaks[i - 1]! : x,
                          ),
                        })
                      }
                    >
                      {t.ctor.up}
                    </button>
                  )}{' '}
                  {format.tiebreaks.length > 1 && (
                    <button
                      type="button"
                      className="button button--sm"
                      onClick={() => set({ tiebreaks: format.tiebreaks.filter((x) => x !== tb) })}
                    >
                      {t.ctor.off}
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <div className="row">
              {TIEBREAKS.filter((x) => !format.tiebreaks.includes(x)).map((x) => (
                <button
                  key={x}
                  type="button"
                  className="button button--sm"
                  onClick={() => set({ tiebreaks: [...format.tiebreaks, x] })}
                >
                  + {t.ctor.tiebreak[x]}
                </button>
              ))}
            </div>
          </div>
        </details>
      )}
    </div>
  )
}

type BracketKind = 'all_places' | 'single_elim' | 'minus2'
type TplParams = { groupSize: number; perGroup: number; upper: BracketKind; lower: BracketKind }
const DEFAULT_PARAMS: TplParams = { groupSize: 4, perGroup: 2, upper: 'all_places', lower: 'all_places' }
const GROUPED = ['groups_places1', 'groups_places2', 'groups_two']
const paramsBody = (template: string, p: TplParams) =>
  GROUPED.includes(template)
    ? {
        groupSize: p.groupSize,
        perGroup: p.perGroup,
        ...(template === 'groups_two' && { upper: p.upper, lower: p.lower }),
      }
    : {}

/** Group size and who goes on, for the «группы → сетка» templates. */
function TemplateParamsFields(p: { template: string; params: TplParams; onChange: (v: TplParams) => void }) {
  if (!GROUPED.includes(p.template)) return null
  const set = (patch: Partial<TplParams>) => p.onChange({ ...p.params, ...patch })
  const two = p.template === 'groups_two'
  const kinds: BracketKind[] = ['all_places', 'minus2', 'single_elim']
  return (
    <>
      <Field label={t.ctor.groupSize}>
        <input
          type="number"
          min={3}
          max={8}
          value={p.params.groupSize}
          onChange={(e) => set({ groupSize: Number(e.target.value) })}
        />
      </Field>
      <Field label={two ? t.ctor.perGroupUpper : t.ctor.perGroup}>
        <input
          type="number"
          min={1}
          max={Math.max(1, p.params.groupSize - 1)}
          value={p.params.perGroup}
          onChange={(e) => set({ perGroup: Number(e.target.value) })}
        />
      </Field>
      {two &&
        (['upper', 'lower'] as const).map((k) => (
          <Field key={k} label={k === 'upper' ? t.ctor.upperKind : t.ctor.lowerKind}>
            <select value={p.params[k]} onChange={(e) => set({ [k]: e.target.value as BracketKind })}>
              {kinds.map((x) => (
                <option key={x} value={x}>
                  {t.ctor.kind[x]}
                </option>
              ))}
            </select>
          </Field>
        ))}
    </>
  )
}

type ClubTemplate = { id: number; name: string; format: Format }

export type FormatTournament = {
  id: number
  clubId: number
  type: string
  maxParticipants: number
  tableIds: number[]
  settings: { meeting?: MeetingScheme; avgMatchMinutes?: number; restMinutes?: number }
  hasDraft?: boolean
}

export const canEditFormat = (status: string) => ['draft', 'published', 'registration_closed'].includes(status)

export function TournamentFormatPanel({
  tournament,
  format,
  hallTables,
  initiallyOpen = false,
  onSaved,
}: {
  tournament: FormatTournament
  format: Format
  hallTables: { id: number; number: number }[]
  initiallyOpen?: boolean
  onSaved: () => void
}) {
  const [editing, setEditing] = useState(initiallyOpen)
  return (
    <section className="panel">
      <div className="panel__head">
        <h2>{t.wiz.steps.format}</h2>
        <button
          type="button"
          className="button button--sm"
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
        >
          {editing ? t.common.close : t.ctor.edit}
        </button>
      </div>
      {editing ? (
        <TournamentFormatEditor
          tournament={tournament}
          initial={format}
          hallTables={hallTables}
          onSaved={() => {
            setEditing(false)
            onSaved()
          }}
        />
      ) : (
        <p className="small muted">{format.stages.map((stage) => stage.name).join(' → ')}</p>
      )}
    </section>
  )
}

function TournamentFormatEditor({
  tournament,
  initial,
  hallTables,
  onSaved,
}: {
  tournament: FormatTournament
  initial: Format
  hallTables: { id: number; number: number }[]
  onSaved: () => void
}) {
  const { id, clubId, type, maxParticipants, settings } = tournament
  const formats = useApi<FormatOption[]>('/formats')
  const templates = useApi<ClubTemplate[]>(`/clubs/${clubId}/format-templates`)
  const [template, setTemplate] = useState('custom')
  const [params, setParams] = useState(DEFAULT_PARAMS)
  const [custom, setCustom] = useState<Format | null>(initial)
  const [match, setMatch] = useState(initial.match)
  const [tableIds, setTableIds] = useState(tournament.tableIds)
  const [scheme, setScheme] = useState(settings.meeting ?? READY_SCHEMES[0]!)
  const [previewResult, setPreviewResult] = useState<{
    request: string
    data?: FormatPreview & { format: Format }
    error?: string
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const request = JSON.stringify({
    ...(custom
      ? { format: { ...custom, match, restMinutes: settings.restMinutes ?? custom.restMinutes } }
      : { template, params: { match, ...paramsBody(template, params), restMinutes: settings.restMinutes } }),
    players: maxParticipants,
    tables: tableIds.length,
    avgMatchMinutes: settings.avgMatchMinutes,
  })
  useEffect(() => {
    if (!tableIds.length) return
    let alive = true
    const timer = setTimeout(() => {
      api<FormatPreview & { format: Format }>('/formats/preview', { method: 'POST', json: JSON.parse(request) })
        .then((data) => {
          if (!alive) return
          const error = data.errors.length ? `${t.errors['format.invalid']} (${data.errors.join(', ')})` : undefined
          setPreviewResult({ request, data, error })
        })
        .catch((error: unknown) => alive && setPreviewResult({ request, error: errorText(error) }))
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [request, tableIds.length])
  const current = previewResult?.request === request ? previewResult : null
  const preview = current?.data
  const schemeError = type === 'team' && validateScheme(scheme).length > 0
  const builderFormat = custom ?? (GROUPED.includes(template) ? preview?.format : undefined)
  const setBuilder = (format: Format) => setCustom(format)
  const pickTemplate = (value: string) => {
    if (value.startsWith('club:')) {
      const selected = templates.data?.find((item) => `club:${item.id}` === value)
      if (!selected) return
      setCustom(selected.format)
      setMatch(selected.format.match)
      setTemplate('custom')
    } else if (value === 'custom') {
      setCustom(preview?.format ?? initial)
      setTemplate('custom')
    } else {
      setCustom(null)
      setParams(DEFAULT_PARAMS)
      setTemplate(value)
    }
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || !tableIds.length || !preview || current?.error || schemeError) return
    setBusy(true)
    setMessage(null)
    try {
      if (tournament.hasDraft && !(await ask.confirm(t.wiz.replaceDraw))) return
      await api(`/tournaments/${id}`, {
        method: 'PATCH',
        json: {
          format: preview.format,
          tableIds,
          discardDraft: tournament.hasDraft,
          ...(type === 'team' && { settings: { meeting: scheme } }),
        },
      })
      onSaved()
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  const saveTemplate = async () => {
    if (!preview || current?.error) return
    const name = await ask.prompt(t.ctor.templateName)
    if (!name) return
    try {
      await api(`/clubs/${clubId}/format-templates`, { method: 'POST', json: { name, format: preview.format } })
      templates.reload()
      setMessage({ ok: true, text: t.ctor.templateSaved })
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) })
    }
  }

  const deleteTemplate = async (item: ClubTemplate) => {
    if (!(await ask.confirm(t.ctor.templateDelete(item.name)))) return
    try {
      await api(`/clubs/${clubId}/format-templates/${item.id}`, { method: 'DELETE' })
      templates.reload()
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) })
    }
  }

  return (
    <form className="stack" onSubmit={(event) => void save(event)}>
      <fieldset className="form form--cols">
        <legend>{t.wiz.steps.format}</legend>
        <Field label={t.ctor.template} wide>
          <select value={template} onChange={(event) => pickTemplate(event.target.value)}>
            <option value="custom">{t.ctor.custom}</option>
            {formats.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
            {Boolean(templates.data?.length) && (
              <optgroup label={t.ctor.clubTemplates}>
                {templates.data?.map((item) => (
                  <option key={item.id} value={`club:${item.id}`}>
                    {item.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
        <TemplateParamsFields
          template={template}
          params={params}
          onChange={(value) => {
            setParams(value)
            setCustom(null)
          }}
        />
        {builderFormat && (
          <div className="field--wide">
            <FormatBuilder format={builderFormat} onChange={setBuilder} />
          </div>
        )}
        <div className="field--wide row">
          <button
            type="button"
            className="button button--sm"
            disabled={!preview || Boolean(current?.error)}
            onClick={() => void saveTemplate()}
          >
            {t.ctor.saveTemplate}
          </button>
          {templates.data?.map((item) => (
            <span key={item.id} className="chip">
              {item.name}{' '}
              <button
                type="button"
                className="linkbtn"
                aria-label={t.ctor.templateDelete(item.name)}
                onClick={() => void deleteTemplate(item)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <Field label={t.ctor.winsNeeded}>
          <select
            value={match.winsNeeded}
            onChange={(event) => setMatch({ ...match, winsNeeded: Number(event.target.value) })}
          >
            {WINS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t.ctor.gamePoints}>
          <select
            value={match.gamePoints}
            onChange={(event) => setMatch({ ...match, gamePoints: event.target.value as Rules['gamePoints'] })}
          >
            {Object.entries(t.ctor.gamePointsMode).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t.ctor.pointsToWin}>
          <input
            type="number"
            min={5}
            max={21}
            required
            value={match.pointsToWin}
            onChange={(event) => setMatch({ ...match, pointsToWin: Number(event.target.value) })}
          />
        </Field>
      </fieldset>

      <fieldset>
        <legend>{t.wiz.tablesHint}</legend>
        <div className="row">
          {hallTables.map((table) => (
            <label key={table.id} className="check check--pill">
              <input
                type="checkbox"
                checked={tableIds.includes(table.id)}
                onChange={(event) => {
                  setTableIds(
                    event.target.checked ? [...tableIds, table.id] : tableIds.filter((value) => value !== table.id),
                  )
                }}
              />
              {table.number}
            </label>
          ))}
        </div>
        {!tableIds.length && <p className="small muted">{t.errors['tournament.no_tables']}</p>}
      </fieldset>

      {type === 'team' && (
        <fieldset className="stack">
          <legend>{t.wiz.steps.meeting}</legend>
          <Field label={t.meeting.ready}>
            <select
              value={isCustomScheme(scheme) ? 'custom' : scheme.id}
              onChange={(event) =>
                setScheme(
                  event.target.value === 'custom'
                    ? emptyCustomScheme()
                    : READY_SCHEMES.find((item) => item.id === event.target.value)!,
                )
              }
            >
              {READY_SCHEMES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
              <option value="custom">{t.meeting.custom}</option>
            </select>
          </Field>
          {isCustomScheme(scheme) && <MeetingFormatBuilder scheme={scheme} onChange={setScheme} />}
          {schemeError && <p className="note note--error">{t.meeting.notSaved}</p>}
        </fieldset>
      )}

      <div className="stack" aria-live="polite">
        <h3>{t.m.preview}</h3>
        {current?.error && <p className="note note--error">{current.error}</p>}
        {preview && !current?.error && (
          <>
            <p className="small muted">
              {preview.estimate.totalMatches} {t.t.matches} · {formatDuration(preview.estimate.minutes)} ·{' '}
              {tableIds.length} {t.common.tables}
            </p>
            <ol className="small">
              {preview.estimate.stages.map((stage) => (
                <li key={stage.id}>
                  {stage.name} · {stage.matches} {t.t.matches}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
      {message && (
        <p role="status" className={`note ${message.ok ? 'note--ok' : 'note--error'}`}>
          {message.text}
        </p>
      )}
      <div className="row">
        <button
          className="button button--primary"
          disabled={busy || !tableIds.length || !preview || Boolean(current?.error) || schemeError}
        >
          {t.ctor.save}
        </button>
      </div>
    </form>
  )
}
