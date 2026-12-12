import { useState } from 'react'
import { t } from '../../i18n/index.ts'
import { ask } from '../../ui/dialogs.tsx'
import { PlayerSearch } from '../manage/ManageLayout.tsx'
import { DraftPairPositions, PairOrganizer } from './PairOrganizer.tsx'
import { TournamentFormatEditor } from './TournamentFormatEditor.tsx'
import type { ConductEntry, ConductState, PreparationState } from './types.ts'

type Run = (path: string, json?: unknown, ok?: string) => Promise<boolean>

export function TournamentPreparation({
  data, preparation, canManageFormat, run, reload,
}: {
  data: ConductState
  preparation: PreparationState
  canManageFormat: boolean
  run: Run
  reload: () => void
}) {
  const [selectedStep, setSelectedStep] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const latest = preparation.formatConfirmed ? 3 : preparation.order ? 2 : preparation.attendanceConfirmed ? 1 : 0
  const step = Math.min(selectedStep ?? latest, latest)
  const steps = [t.conduct.attendance, t.conduct.seeding, t.wiz.steps.format, t.conduct.start]
  const base = `/tournaments/${data.tournament.id}`
  const present = new Set(preparation.presentEntryIds)
  const seedable = data.entries.filter((entry) => present.has(entry.entryId))
  const version = preparation.version

  const submit: Run = async (path, json, ok) => {
    setBusy(true)
    try {
      return await run(path, json, ok)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel stack tournament-preparation">
      <nav aria-label={t.conduct.prepare}>
        <ol className="tournament-preparation__steps">
          {steps.map((label, index) => (
            <li key={label}>
              <button
                type="button"
                className={`button button--sm${step === index ? ' button--primary' : ''}`}
                aria-current={step === index ? 'step' : undefined}
                disabled={index > latest || busy}
                onClick={() => setSelectedStep(index)}
              >
                {index + 1}. {label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {preparation.attendanceChanged && <p className="note" role="status">{t.errors['preparation.attendance_changed']}</p>}
      {step === 0 && (
        <Attendance
          data={data}
          preparation={preparation}
          busy={busy}
          canAddEntries={canManageFormat}
          run={submit}
          reload={reload}
          onConfirmed={() => setSelectedStep(null)}
        />
      )}
      {step === 1 && version && (
        <Seeding
          key={version}
          entries={seedable}
          saved={preparation.order}
          busy={busy}
          onSave={async (order) => {
            if (await submit(`${base}/preparation/seeding`, { version, order })) setSelectedStep(null)
          }}
        />
      )}
      {step === 2 && version && (canManageFormat ? (
        <>
          <p className="muted small">{t.conduct.formatForPresent(present.size)}</p>
          <TournamentFormatEditor
            key={version}
            tournament={data.tournament}
            initial={data.format}
            hallTables={data.hallTables}
            players={present.size}
            preparationVersion={version}
            onSaved={() => { setSelectedStep(null); reload() }}
            onPreparationChanged={reload}
          />
        </>
      ) : (
        <p className="note">{t.conduct.waitForFormat}</p>
      ))}
      {step === 3 && version && (
        <>
          <h3>{t.conduct.readyToStart}</h3>
          {data.tournament.type === 'doubles' && (
            <DraftPairPositions id={data.tournament.id} draft={data.draft?.preparationVersion === version ? data.draft : null} busy={busy} run={submit} />
          )}
          <dl className="tournament-preparation__summary">
            <div><dt>{t.conduct.attendance}</dt><dd>{t.conduct.presentCount(present.size)}</dd></div>
            <div><dt>{t.conduct.seeding}</dt><dd>{t.conduct.seedingSaved}</dd></div>
            <div><dt>{t.wiz.steps.format}</dt><dd>{data.format.stages.map((stage) => stage.name).join(' → ')}</dd></div>
          </dl>
          <div>
            <button
              type="button"
              className="button button--primary"
              disabled={busy}
              onClick={async () => {
                if (await ask.confirm(t.conduct.startConfirm)) await submit(`${base}/start`, { version })
              }}
            >
              {t.conduct.start}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function Attendance({
  data, preparation, busy, canAddEntries, run, reload, onConfirmed,
}: {
  data: ConductState
  preparation: PreparationState
  busy: boolean
  canAddEntries: boolean
  run: Run
  reload: () => void
  onConfirmed: () => void
}) {
  const { tournament } = data
  const base = `/tournaments/${tournament.id}`
  const present = preparation.presentEntryIds.length
  const absent = new Set(preparation.absentEntryIds)
  const visible = data.entries.filter((entry) => !['expired', 'cancelled_by_player', 'removed_by_club'].includes(entry.status))
  const canCheckInAll = visible.some((entry) => entry.status === 'paid')
  return (
    <>
      <div className="panel__head">
        <h3>{t.conduct.attendance}</h3>
        <div className="row">
          <span className="chip chip--ok">{t.conduct.presentCount(present)}</span>
          <button
            type="button"
            className="button button--sm"
            disabled={busy || !canCheckInAll}
            onClick={() => void run(`${base}/entries/checkin`)}
          >
            {t.conduct.checkInAll}
          </button>
        </div>
      </div>
      <p className="muted small">{t.conduct.attendanceHint}</p>
      {present >= 2 && present < tournament.minParticipants && (
        <div className="note note--error row row--between">
          <span>{tournament.underfillAckAt ? t.conduct.underfillAcked(tournament.minParticipants) : t.conduct.underfill(tournament.minParticipants)}</span>
          {!tournament.underfillAckAt && (
            <button type="button" className="button button--sm" disabled={busy} onClick={() => void run(`${base}/underfill-ack`)}>
              {t.conduct.underfillAck}
            </button>
          )}
        </div>
      )}
      {canAddEntries && tournament.type === 'doubles' && (
        <PairOrganizer id={tournament.id} reload={reload} attendance entries={visible.map((entry) => ({
          ...entry, members: entry.members?.map((member) => ({ id: member.playerId, name: member.name })) ?? [],
        }))} />
      )}
      {canAddEntries && tournament.type === 'singles' && (
        <div className="tournament-preparation__add">
          <span className="small muted">{t.conduct.manualAdd}</span>
          <PlayerSearch onPick={(player) => {
            if (!busy) void run(`${base}/entries/manual`, { playerId: player.id, checkin: true })
          }} />
        </div>
      )}
      {visible.length ? (
        <div className="tablewrap">
          <table className="table tournament-preparation__attendance">
            <tbody>
              {visible.map((entry) => {
                const marked = entry.status === 'checked_in'
                const canCheckIn = entry.status === 'paid' || marked
                const partial = entry.members?.some((member) => member.present)
                const path = `${base}/entries/${entry.entryId}`
                return (
                  <tr key={entry.entryId}>
                    <td>
                      <strong>{entry.name}</strong>
                      {entry.members && (
                        <div className="row tournament-preparation__members">
                          {entry.members.map((member) => member.present ? (
                            <span key={member.playerId} className="chip chip--ok">{member.name}</span>
                          ) : (
                            <button
                              key={member.playerId}
                              type="button"
                              className="chip"
                              title={t.conduct.checkin}
                              disabled={!canCheckIn || busy}
                              onClick={() => void run(`${path}/checkin`, { playerId: member.playerId })}
                            >
                              {member.name}
                            </button>
                          ))}
                        </div>
                      )}
                      {data.busyElsewhere[entry.entryId]?.map((conflict) => {
                        const names = entry.members?.filter((member) => conflict.playerIds.includes(member.playerId)).map((member) => member.name)
                        return <span className="chip chip--warn" key={conflict.id}>
                          {names?.length ? `${names.join(', ')} · ` : ''}{t.conduct.busyElsewhere(conflict.title)}
                        </span>
                      })}
                    </td>
                    <td><span className={marked ? 'chip chip--ok' : 'chip'}>
                      {marked ? t.conduct.checkedIn : absent.has(entry.entryId)
                        ? preparation.attendanceConfirmed ? t.conduct.absent : t.conduct.notCheckedIn
                        : t.t.entryStatus[entry.status] ?? entry.status}
                    </span></td>
                    <td>
                      <div className="row tournament-preparation__actions">
                        {entry.status === 'paid' && (
                          <button type="button" className="button button--sm" disabled={busy} onClick={() => void run(`${path}/checkin`)}>
                            {t.conduct.checkin}
                          </button>
                        )}
                        {(marked || partial) && (
                          <button type="button" className="button button--ghost button--sm" disabled={busy} onClick={() => void run(`${path}/uncheckin`)}>
                            {t.conduct.undoCheckin}
                          </button>
                        )}
                        <button
                          type="button"
                          className="button button--ghost button--sm"
                          disabled={busy}
                          onClick={async () => {
                            if (await ask.confirm(t.m.withdrawConfirm(entry.name))) await run(`${path}/withdraw`, {})
                          }}
                        >
                          {t.m.withdraw}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="empty">{t.conduct.noAttendanceEntries}</p>}
      <div className="row tournament-preparation__actions">
        {present < 2 && <span className="muted small">{t.conduct.minimumPresent}</span>}
        <button
          type="button"
          className="button button--primary"
          disabled={busy || present < 2}
          onClick={async () => {
            if (await run(`${base}/preparation/attendance`, { attendanceRevision: preparation.attendanceRevision })) onConfirmed()
          }}
        >
          {t.conduct.confirmAttendance}
        </button>
      </div>
    </>
  )
}

function Seeding({ entries, saved, busy, onSave }: {
  entries: ConductEntry[]
  saved: number[] | null
  busy: boolean
  onSave: (order: number[]) => Promise<void>
}) {
  const [order, setOrder] = useState(() => saved ?? [...entries]
    .sort((a, b) => b.rating - a.rating || a.entryId - b.entryId)
    .map((entry) => entry.entryId))
  const byId = new Map(entries.map((entry) => [entry.entryId, entry]))
  const move = (index: number, offset: number) => {
    const next = [...order]
    const target = index + offset
    next[index] = order[target]!
    next[target] = order[index]!
    setOrder(next)
  }
  return (
    <>
      <h3>{t.conduct.seeding}</h3>
      <p className="muted small">{t.conduct.seedingHint}</p>
      <ol className="tournament-preparation__order">
        {order.map((id, index) => {
          const entry = byId.get(id)
          if (!entry) return null
          return (
            <li key={id}>
              <span>{entry.name}</span>
              <span className="muted mono small">{entry.rating}</span>
              <button type="button" className="button button--sm" disabled={busy || index === 0} aria-label={t.conduct.moveSeedUp(entry.name)} onClick={() => move(index, -1)}>↑</button>
              <button type="button" className="button button--sm" disabled={busy || index === order.length - 1} aria-label={t.conduct.moveSeedDown(entry.name)} onClick={() => move(index, 1)}>↓</button>
            </li>
          )
        })}
      </ol>
      <div className="row tournament-preparation__actions">
        <button type="button" className="button button--primary" disabled={busy} onClick={() => void onSave(order)}>{t.conduct.saveSeeding}</button>
      </div>
    </>
  )
}
