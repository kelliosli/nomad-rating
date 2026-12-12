import { useState } from 'react'
import { api } from '../../api/client.ts'
import type { DraftView } from '../../api/types.ts'
import { errorText, t } from '../../i18n/index.ts'
import { Field, Modal } from '../../ui/kit.tsx'
import { PlayerSearch } from '../manage/ManageLayout.tsx'

type Player = { id: number; name: string }
type PairEntry = { entryId: number; name: string; status: string; members: Player[] }

const editablePairs = (entries: PairEntry[]) => entries.filter((entry) => entry.members.length === 2 && ['paid', 'checked_in'].includes(entry.status))

export function PairOrganizer({ id, entries, reload, attendance = false }: {
  id: number; entries: PairEntry[]; reload: () => void; attendance?: boolean
}) {
  const [mode, setMode] = useState<'add' | 'swap' | null>(null)
  const [message, setMessage] = useState('')
  const pairs = editablePairs(entries)
  const done = (status?: string) => {
    setMode(null)
    setMessage(status ? t.t.entryStatus[status] ?? status : t.conduct.swapDone)
    reload()
  }
  return (
    <div className="stack">
      <div className="row">
        <button type="button" className="button" onClick={() => { setMessage(''); setMode('add') }}>{t.pairReg.add}</button>
        <button type="button" className="button" disabled={pairs.length < 2} onClick={() => { setMessage(''); setMode('swap') }}>{t.pairReg.swapPartners}</button>
      </div>
      {message && <p className="note note--ok" role="status">{message}</p>}
      {mode === 'add' && <AddPair id={id} attendance={attendance} onClose={() => setMode(null)} onDone={done} />}
      {mode === 'swap' && <SwapPartners id={id} pairs={pairs} onClose={() => setMode(null)} onDone={() => done()} />}
    </div>
  )
}

function AddPair({ id, attendance, onClose, onDone }: {
  id: number; attendance: boolean; onClose: () => void; onDone: (status: string) => void
}) {
  const [first, setFirst] = useState<Player | null>(null)
  const [second, setSecond] = useState<Player | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const valid = first && second && first.id !== second.id
  const save = async (checkin: boolean) => {
    if (!valid) return
    setBusy(true)
    setError('')
    try {
      const result = await api<{ status: string }>(`/tournaments/${id}/pair-entries/manual`, {
        method: 'POST', json: { roster: [first.id, second.id], checkin },
      })
      onDone(result.status)
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={t.pairReg.add} onClose={() => { if (!busy) onClose() }}>
      <div className="stack">
        {[{ label: t.pairReg.first, selected: first, pick: setFirst }, { label: t.pairReg.second, selected: second, pick: setSecond }].map(({ label, selected, pick }) => (
            <div className="stack" key={label}>
              {selected ? (
                <div className="row row--between"><b>{selected.name}</b><button type="button" className="button button--sm" disabled={busy} onClick={() => { pick(null); setError('') }}>{t.teams.remove}</button></div>
              ) : <PlayerSearch placeholder={label} onPick={pick} />}
            </div>
        ))}
        {first && second && !valid && <p className="note note--error">{t.errors['entry.pair_distinct']}</p>}
        {error && <p className="note note--error" role="alert">{error}</p>}
        <div className="row">
          <button type="button" className="button button--primary" disabled={!valid || busy} onClick={() => void save(false)}>{t.teams.register}</button>
          {attendance && <button type="button" className="button" disabled={!valid || busy} onClick={() => void save(true)}>{t.pairReg.addAndCheckin}</button>}
        </div>
      </div>
    </Modal>
  )
}

type Selection = { entryId: number; playerId: number; roster: number[] }

function pairPick(value: string, pairs: PairEntry[]): Selection | null {
  const [entryId, playerId] = value.split(':').map(Number)
  const entry = pairs.find((pair) => pair.entryId === entryId)
  return entry?.members.some((member) => member.id === playerId) && playerId != null
    ? { entryId: entry.entryId, playerId, roster: entry.members.map((player) => player.id) } : null
}

function SwapPartners({ id, pairs, onClose, onDone }: { id: number; pairs: PairEntry[]; onClose: () => void; onDone: () => void }) {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const a = pairPick(first, pairs)
  const b = pairPick(second, pairs)
  const valid = a && b && a.entryId !== b.entryId
  const nameOf = (id: number) => pairs.flatMap((pair) => pair.members).find((player) => player.id === id)?.name ?? ''
  const save = async () => {
    if (!valid) return
    setBusy(true)
    setError('')
    try {
      await api(`/tournaments/${id}/pair-entries/swap-partners`, { method: 'POST', json: { pairs: [a, b] } })
      onDone()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={t.pairReg.swapPartners} onClose={() => { if (!busy) onClose() }}>
      <div className="stack">
        <PartnerSelect label={t.pairReg.first} value={first} pairs={pairs} exclude={b?.entryId} disabled={busy} onChange={setFirst} />
        <PartnerSelect label={t.pairReg.second} value={second} pairs={pairs} exclude={a?.entryId} disabled={busy} onChange={setSecond} />
        {valid && (
          <div role="status">
            <p>{a.roster.map((playerId) => nameOf(playerId === a.playerId ? b.playerId : playerId)).join(' / ')}</p>
            <p>{b.roster.map((playerId) => nameOf(playerId === b.playerId ? a.playerId : playerId)).join(' / ')}</p>
          </div>
        )}
        {error && <p className="note note--error" role="alert">{error}</p>}
        <button type="button" className="button button--primary" disabled={!valid || busy} onClick={() => void save()}>{t.pairReg.swapPartners}</button>
      </div>
    </Modal>
  )
}

function PartnerSelect({ label, value, pairs, exclude, disabled, onChange }: {
  label: string; value: string; pairs: PairEntry[]; exclude?: number; disabled: boolean; onChange: (value: string) => void
}) {
  return (
    <Field label={label}>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t.pairReg.selectPlayer}</option>
        {pairs.filter((pair) => pair.entryId !== exclude).map((pair) => (
          <optgroup key={pair.entryId} label={pair.name}>
            {pair.members.map((player) => <option key={player.id} value={`${pair.entryId}:${player.id}`}>{player.name}</option>)}
          </optgroup>
        ))}
      </select>
    </Field>
  )
}

export function DraftPairPositions({ id, draft, busy, run }: {
  id: number; draft: DraftView | null; busy: boolean; run: (path: string, json?: unknown) => Promise<boolean>
}) {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const slots = draft?.groups
    ? draft.groups.flatMap((group) => group.members.map((pair, index) => ({ ...pair, position: `${group.code}.${index + 1}` })))
    : (draft?.seeds ?? []).flatMap((pair, index) => pair ? [{ ...pair, position: String(index + 1) }] : [])
  if (!draft) {
    return <button type="button" className="button" disabled={busy} onClick={() => void run(`/tournaments/${id}/draft`, { presentOnly: true })}>{t.conduct.draftMake}</button>
  }
  const valid = first !== second && slots.some((pair) => pair.entryId === Number(first)) && slots.some((pair) => pair.entryId === Number(second))
  return (
    <div className="stack">
      <h3>{t.pairReg.swapPositions}</h3>
      <div className="row">
        {[{ value: first, set: setFirst }, { value: second, set: setSecond }].map(({ value, set }, index) => (
          <Field key={index} label={`${t.teams.pair} ${index + 1}`}>
            <select value={value} onChange={(e) => set(e.target.value)} disabled={busy}>
              <option value="">—</option>
              {slots.map((pair) => <option key={pair.entryId} value={pair.entryId}>{pair.position} · {pair.name}</option>)}
            </select>
          </Field>
        ))}
      </div>
      <button type="button" className="button" disabled={busy || !valid} onClick={async () => {
        if (await run(`/tournaments/${id}/draft/swap`, { a: Number(first), b: Number(second) })) {
          setFirst('')
          setSecond('')
        }
      }}>{t.pairReg.swapPositions}</button>
    </div>
  )
}
