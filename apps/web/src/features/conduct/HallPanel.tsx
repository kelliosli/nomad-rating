import { useEffect, useState } from 'react'
import { Modal } from '../../ui/kit.tsx'
import { t } from '../../i18n/index.ts'
import type { ConductMatch, ConductState, HallQueueMatch, HallState } from './types.ts'

const matchLabel = (match: { label: string | null }) =>
  match.label?.startsWith('group:') ? `${t.t.group} ${match.label.slice(6)}` : (match.label ?? '')

const names = (match: ConductMatch) => `${match.home?.name ?? '—'} – ${match.away?.name ?? '—'}`

export type MatchSelection = { id: number; tournamentId: number }

export function HallPanel({
  hall,
  recent,
  open,
  calling,
  onSelect,
  onCall,
}: {
  hall: HallState
  recent: ConductMatch[]
  open: boolean
  calling: boolean
  onSelect: (match: MatchSelection | Pick<ConductMatch, 'id'>) => void
  onCall: (match: HallQueueMatch) => void
}) {
  const active = hall.tables.filter((table) => table.match)
  const callable = hall.queue.filter((match) => match.suggestedTableId != null).length
  const [now, setNow] = useState(Date.now)
  const hasActive = active.length > 0

  useEffect(() => {
    if (!hasActive) return
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [hasActive])

  return (
    <aside className={`conduct-hall${open ? ' is-open' : ''}`} aria-label={t.conduct.tablesWidget}>
      <section className="conduct-hall__card conduct-hall__active">
        <header>
          <h3>{t.conduct.nowPlaying}</h3>
          <span>{active.length}</span>
        </header>
        <div className="conduct-hall__scroll">
          {active.map(({ id, number, match }) => {
            if (!match) return null
            const since = match.startedAt ?? match.calledAt
            const elapsed = since && Math.max(0, Math.floor((now - Date.parse(since)) / 60_000))
            return (
              <button
                key={id}
                type="button"
                className={`conduct-hall__row is-${match.status}`}
                onClick={() => onSelect(match)}
              >
                <strong>
                  {t.t.table} {number}
                </strong>
                <span className="conduct-hall__label">
                  {[match.category, matchLabel(match)].filter(Boolean).join(' · ')}
                </span>
                <span className="conduct-hall__name" title={names(match)}>
                  {names(match)}
                </span>
                {typeof elapsed === 'number' && (
                  <span className="conduct-hall__elapsed">{t.conduct.elapsedMinutes(elapsed)}</span>
                )}
              </button>
            )
          })}
          {!active.length && <p className="conduct-hall__empty">{t.conduct.noActiveMatches}</p>}
        </div>
        {!!recent.length && (
          <details className="conduct-hall__recent">
            <summary>
              {t.conduct.recent} · {recent.length}
            </summary>
            <div>
              {recent.map((match) => (
                <button key={match.id} type="button" className="conduct-hall__row" onClick={() => onSelect(match)}>
                  <span className="conduct-hall__name">{names(match)}</span>
                  <strong>
                    {match.setsHome} : {match.setsAway}
                  </strong>
                </button>
              ))}
            </div>
          </details>
        )}
      </section>
      <section className="conduct-hall__card conduct-hall__queue">
        <header>
          <h3>{t.conduct.queue}</h3>
          <span>{t.conduct.callable(callable)}</span>
        </header>
        <div className="conduct-hall__queue-grid conduct-hall__scroll">
          <div className="conduct-hall__tables" aria-label={t.conduct.tables}>
            {hall.tables.map(({ id, number, match }) => (
              <span
                key={id}
                className={`conduct-table-number${match ? ' is-busy' : ''}`}
                title={`${t.t.table} ${number} · ${match ? t.conduct.matchStatus[match.status] : t.conduct.free}`}
              >
                {number}
              </span>
            ))}
          </div>
          <div className="conduct-hall__queue-list">
            {!!hall.attention.length && <p className="conduct-hall__attention">{t.conduct.attention}</p>}
            {hall.attention.map((match) => (
              <button key={match.id} type="button" className="conduct-hall__row" onClick={() => onSelect(match)}>
                <span className="conduct-hall__name">{names(match)}</span>
                <span className="conduct-hall__elapsed">
                  {match.disputed ? t.conduct.disputed : t.conduct.reported}
                </span>
              </button>
            ))}
            {hall.queue.map((match) => (
              <div key={match.id} className="conduct-hall__queue-row">
                <button type="button" className="conduct-hall__row" onClick={() => onSelect(match)}>
                  <span className="conduct-hall__label">
                    {[match.category, matchLabel(match)].filter(Boolean).join(' · ') || `№ ${match.number}`}
                  </span>
                  <span className="conduct-hall__name" title={names(match)}>
                    {names(match)}
                  </span>
                  {match.waitReason && <span className="conduct-hall__label">{t.conduct.wait[match.waitReason]}</span>}
                </button>
                {match.suggestedTableId != null && (
                  <button
                    type="button"
                    className="conduct-control conduct-hall__call"
                    title={`${t.conduct.call} → ${match.suggestedTable}`}
                    aria-label={`${t.conduct.call} → ${match.suggestedTable}`}
                    disabled={calling}
                    onClick={() => onCall(match)}
                  >
                    → {match.suggestedTable}
                  </button>
                )}
              </div>
            ))}
            {!hall.queue.length && <p className="conduct-hall__empty">{t.conduct.noQueuedMatches}</p>}
          </div>
        </div>
      </section>
    </aside>
  )
}

export function MatchActions({
  match,
  queue,
  tables,
  telegram,
  running,
  canCorrect,
  actionError,
  onAction,
  onScore,
  onNoShow,
  onClose,
}: {
  match: ConductMatch
  queue?: HallQueueMatch
  tables: ConductState['tables']
  telegram?: HallState['telegram']
  running: boolean
  canCorrect: boolean
  actionError: string | null
  onAction: (action: string, json?: unknown) => Promise<boolean>
  onScore: (mode: 'result' | 'correct') => void
  onNoShow: () => void
  onClose: () => void
}) {
  const [selectingTable, setSelectingTable] = useState(false)
  const [busy, setBusy] = useState(false)
  const freeTables = tables.filter((table) => !table.match)
  const scheduled = running && match.status === 'scheduled' && Boolean(match.home && match.away)
  const called = running && match.status === 'called'
  const scoreable = scheduled || called || (running && match.status === 'playing')
  const correctable =
    canCorrect && match.resultType !== 'bye' && ['finished', 'walkover', 'retired'].includes(match.status)
  const call = async (action: string, json?: unknown) => {
    setBusy(true)
    try {
      if (await onAction(action, json)) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={names(match)} onClose={onClose}>
      <div className="stack">
        {actionError && (
          <p className="note note--error" role="alert">
            {actionError}
          </p>
        )}
        <p className="muted">
          № {match.number} · {t.conduct.matchStatus[match.status] ?? match.status}
          {match.table != null && ` · ${t.t.table} ${match.table}`}
        </p>
        {match.setsHome != null && (
          <p>
            <strong>
              {match.setsHome} : {match.setsAway}
            </strong>
            {!!match.games.length && (
              <span className="muted"> · {match.games.map((game) => `${game.home}:${game.away}`).join(', ')}</span>
            )}
          </p>
        )}
        {match.reportedScore && (
          <p className="note note--warn">
            {match.disputed ? t.conduct.disputed : t.conduct.reported} · {match.reportedScore.setsHome}:
            {match.reportedScore.setsAway}
          </p>
        )}
        {match.status === 'called' && (
          <div className="row conduct-wrap">
            {(['home', 'away'] as const).map((side) => {
              const player = match[side]
              if (!player) return null
              const response = match.callResponses[side]
              return (
                <span key={side} className="chip" title={response?.reason}>
                  {player.name} · {response ? t.conduct.call_answer[response.answer] : t.conduct.noAnswer}
                  {response?.reason && ` · ${response.reason}`}
                  {telegram && telegram[player.playerId] !== 'sent' && ` · ${t.conduct.tgNotDelivered}`}
                </span>
              )
            })}
            {match.callCount > 1 && <span className="muted">{t.conduct.callCount(match.callCount)}</span>}
          </div>
        )}
        <div className="row conduct-wrap">
          {scheduled && queue?.suggestedTableId != null && (
            <button
              className="button button--primary"
              disabled={busy}
              onClick={() => void call('call', { tableId: queue.suggestedTableId })}
            >
              {t.conduct.call} → {queue.suggestedTable}
            </button>
          )}
          {scheduled && !queue && (
            <button className="button" disabled={busy} onClick={() => void call('call')}>
              {t.conduct.call}
            </button>
          )}
          {scheduled && queue?.playersFree && (
            <button
              className="button"
              disabled={busy || !freeTables.length}
              onClick={() => setSelectingTable(!selectingTable)}
            >
              {t.conduct.chooseTable}
            </button>
          )}
          {scheduled && queue?.waitReason && (
            <span className="chip chip--warn">{t.conduct.wait[queue.waitReason]}</span>
          )}
          {called && (
            <>
              <button className="button" disabled={busy} onClick={() => void call('play')}>
                {t.conduct.play}
              </button>
              <button className="button" disabled={busy} onClick={() => void call('recall')}>
                {t.conduct.recall}
              </button>
              <button className="button" disabled={busy} onClick={() => void call('uncall')}>
                {t.conduct.uncall}
              </button>
              <button
                className="button"
                disabled={busy || !freeTables.length}
                onClick={() => setSelectingTable(!selectingTable)}
              >
                {t.adminT.moveTable}
              </button>
            </>
          )}
          {scoreable && (
            <>
              <button className="button button--primary" disabled={busy} onClick={() => onScore('result')}>
                {t.conduct.score}
              </button>
              <button className="button" disabled={busy} onClick={onNoShow}>
                {t.conduct.noShow}
              </button>
            </>
          )}
          {correctable && (
            <button className="button" onClick={() => onScore('correct')}>
              {t.conduct.correct}
            </button>
          )}
        </div>
        {selectingTable && (
          <div className="tablepick">
            {freeTables.map((table) => (
              <button
                key={table.id}
                type="button"
                className="button mono"
                disabled={busy}
                onClick={() => void call(called ? 'table' : 'call', { tableId: table.id })}
              >
                {table.number}
              </button>
            ))}
            {!freeTables.length && <span className="muted">{t.conduct.noFreeTables}</span>}
          </div>
        )}
      </div>
    </Modal>
  )
}
