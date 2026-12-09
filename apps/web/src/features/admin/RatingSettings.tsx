import { useState } from 'react'
import { START_LEVELS } from '@nomad/shared'
import { api } from '../../api/client.ts'
import type { RatingParams, RecalcStatus } from '../../api/types.ts'
import { useApi } from '../../app/hooks.ts'
import { errorText, t } from '../../i18n/index.ts'
import { formatDateTime } from '../../i18n/format.ts'
import { Async, Field } from '../../ui/kit.tsx'
import { ask } from '../../ui/dialogs.tsx'

type Values = Record<string, number>
type Transition = {
  enabled: null | { enabledAt: string }
  startSources: { rttf: number; calibration: number; level: number }
  pendingRanked: number
  rejectedRanked: number
  clubCorrected: number
  adjustments: number
  retiredMatches: number
  coefficientNotOne: number
  recalc: RecalcStatus
}

const GROUPS: [keyof typeof t.rs.groups, (keyof RatingParams)[]][] = [
  ['formula', ['divisor', 'floor']],
  ['k', ['kBase', 'youthBonus', 'youthAge', 'juniorBonus', 'juniorAge', 'noviceBonus', 'noviceMatches', 'returnBonus', 'returnMatches', 'breakDays']],
  ['rttf', ['rttfA', 'rttfB']],
  ['counts', ['minParticipants']],
  ['fix', ['correctionHours', 'inactiveDays']],
]

function useSave(name: string, initial: Values, label: (k: string) => string, onSaved: () => void) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, String(x)])))
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const save = async () => {
    setMsg(null)
    const next = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)]))
    const diff = Object.keys(next).filter((k) => next[k] !== initial[k])
    if (!diff.length) return setMsg({ ok: true, text: t.rs.unchanged })
    const text = `${t.rs.confirm}\n\n${diff.map((k) => `${label(k)}: ${initial[k] ?? '—'} → ${next[k]}`).join('\n')}`
    if (!(await ask.choose(text, [['go', t.rs.confirmGo]]))) return
    try {
      await api(`/admin/settings/${name}`, { method: 'PUT', json: next })
      setMsg({ ok: true, text: t.rs.started })
      onSaved()
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) })
    }
  }
  const input = (k: string) => <input type="number" step="any" value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
  const note = msg && <p className={`note ${msg.ok ? 'note--ok' : 'note--error'}`}>{msg.text}</p>
  return { v, save, input, note }
}

function KCalc({ p }: { p: Record<string, string> }) {
  const [age, setAge] = useState('30')
  const [matches, setMatches] = useState('0')
  const [back, setBack] = useState(false)
  const n = (k: keyof RatingParams) => Number(p[k]) || 0
  const k = n('kBase') + (Number(age) < n('youthAge') ? n('youthBonus') : 0) + (Number(age) < n('juniorAge') ? n('juniorBonus') : 0) + (Number(matches) < n('noviceMatches') ? n('noviceBonus') : 0) + (back ? n('returnBonus') : 0)
  return (
    <div className="stack">
      <h3>{t.rs.calc}</h3>
      <div className="form form--cols">
        <Field label={t.rs.age}>
          <input type="number" min={1} value={age} onChange={(e) => setAge(e.target.value)} />
        </Field>
        <Field label={t.rs.matches}>
          <input type="number" min={0} value={matches} onChange={(e) => setMatches(e.target.value)} />
        </Field>
        <label className="check field--wide">
          <input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} /> {t.rs.kPart.comeback}
        </label>
      </div>
      <p>
        <b>K = {k}</b> · <span className="muted">{t.rs.example(k)}</span>
      </p>
    </div>
  )
}

function RulesForm({ value, onSaved }: { value: Values; onSaved: () => void }) {
  const { v, save, input, note } = useSave('rating', value, (k) => t.rs.params[k] ?? k, onSaved)
  const max = ['kBase', 'youthBonus', 'juniorBonus', 'noviceBonus', 'returnBonus'].reduce((s, k) => s + (Number(v[k]) || 0), 0)
  return (
    <section className="panel stack">
      <h2>{t.admin2.keys.rating}</h2>
      {GROUPS.map(([g, keys]) => (
        <div key={g} className="stack">
          <h3>{t.rs.groups[g]}</h3>
          <div className="form form--cols">
            {keys.map((k) => (
              <Field key={k} label={t.rs.params[k] ?? k}>
                {input(k)}
              </Field>
            ))}
          </div>
          {g === 'k' && <p className="small muted">{t.rs.kCaption(max)}</p>}
        </div>
      ))}
      <KCalc p={v} />
      <div>
        <button className="button button--primary button--sm" onClick={() => void save()}>
          {t.common.save}
        </button>
      </div>
      {note}
    </section>
  )
}

function LevelsForm({ value, onSaved }: { value: Values; onSaved: () => void }) {
  const { save, input, note } = useSave('levels', value, (k) => t.a.levels[k] ?? k, onSaved)
  return (
    <section className="panel stack">
      <h2>{t.admin2.keys.levels}</h2>
      <div className="form form--cols">
        {Object.keys(START_LEVELS).map((k) => (
          <Field key={k} label={t.a.levels[k] ?? k}>
            {input(k)}
          </Field>
        ))}
      </div>
      <div>
        <button className="button button--primary button--sm" onClick={() => void save()}>
          {t.common.save}
        </button>
      </div>
      {note}
    </section>
  )
}

function RecalcState({ r }: { r: RecalcStatus }) {
  if (r.running) return <p className="note">{t.rs.recalcRunning(r.since ? formatDateTime(r.since) : '')}</p>
  return (
    <>
      {r.lastResult && r.lastMs != null && <p className="small muted">{t.rs.recalcLast(r.finishedAt ? formatDateTime(r.finishedAt) : '', r.lastMs, r.lastResult.tournaments, r.lastResult.fixtures, r.lastResult.players)}</p>}
      {r.lastError && <p className="note note--error">{t.rs.recalcError(r.lastError)}</p>}
    </>
  )
}

function TransitionBlock() {
  const state = useApi<Transition>('/admin/rating/transition')
  const [msg, setMsg] = useState<string | null>(null)
  const enable = async () => {
    if (!(await ask.confirm(t.rs.enableConfirm))) return
    try {
      await api('/admin/rating/transition', { method: 'POST' })
      setMsg(t.rs.started)
      state.reload()
    } catch (e) {
      setMsg(errorText(e))
    }
  }
  return (
    <section className="panel stack">
      <h2>{t.rs.transition}</h2>
      <Async state={state}>
        {(d) => (
          <>
            {d.enabled ? (
              <p className="note note--ok">{t.rs.enabledAt(formatDateTime(d.enabled.enabledAt))}</p>
            ) : (
              <>
                <ul className="small">
                  <li>
                    {t.rs.stat.sources}: {t.rs.sources.rttf} {d.startSources.rttf} · {t.rs.sources.calibration} {d.startSources.calibration} · {t.rs.sources.level} {d.startSources.level}
                  </li>
                  <li>{t.rs.stat.pendingRanked}: {d.pendingRanked}</li>
                  <li>{t.rs.stat.rejectedRanked}: {d.rejectedRanked}</li>
                  <li>{t.rs.stat.clubCorrected}: {d.clubCorrected}</li>
                  <li>{t.rs.stat.adjustments}: {d.adjustments}</li>
                  <li>{t.rs.stat.retiredMatches}: {d.retiredMatches}</li>
                  <li>{t.rs.stat.coefficientNotOne}: {d.coefficientNotOne}</li>
                </ul>
                <div>
                  <button className="button button--primary button--sm" disabled={d.recalc.running} onClick={() => void enable()}>
                    {t.rs.enable}
                  </button>
                </div>
              </>
            )}
            <RecalcState r={d.recalc} />
          </>
        )}
      </Async>
      {msg && <p className="note">{msg}</p>}
    </section>
  )
}

export function RatingSettings({ settings, onSaved }: { settings: Record<string, unknown>; onSaved: () => void }) {
  return (
    <div className="stack">
      <TransitionBlock />
      <div className="grid grid--half">
        {settings.rating != null && <RulesForm value={settings.rating as Values} onSaved={onSaved} />}
        {settings.levels != null && <LevelsForm value={settings.levels as Values} onSaved={onSaved} />}
      </div>
    </div>
  )
}
