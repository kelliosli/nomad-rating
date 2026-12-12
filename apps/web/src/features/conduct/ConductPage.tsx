import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, ApiError } from '../../api/client.ts'
import { useApi, useRoom } from '../../app/hooks.ts'
import { errorText, t } from '../../i18n/index.ts'
import { Async, Modal, StatusChip } from '../../ui/kit.tsx'
import { PlayerSearch, useClub } from '../manage/ManageLayout.tsx'
import { useScoreQueue } from './offline.ts'
import { ScoreEntry } from './ScoreEntry.tsx'
import type { ConductMatch, ConductState, HallMatch, HallState, MatchList, PreparationState } from './types.ts'
import { HallPanel, MatchActions } from './HallPanel.tsx'
import type { MatchSelection } from './HallPanel.tsx'
import { ConductHeader, StageProgress } from './ConductNavigation.tsx'
import { TournamentPlan } from '../booking/TournamentPlan.tsx'
import './conduct.css'
import { ask as dialog } from '../../ui/dialogs.tsx'
import type { Hall, StructureFormat, TournamentDetail } from '../../api/types.ts'
import { StageBlock } from '../tournaments/Structure.tsx'
import { MatchesTab } from './MatchesTab.tsx'
import { LateEntry, OpenEarly, setGroupOrder } from './StageTools.tsx'
import { TournamentFormatEditor } from './TournamentFormatEditor.tsx'
import { TournamentPreparation } from './TournamentPreparation.tsx'
import type { Format, FormatTournament } from './TournamentFormatEditor.tsx'

/** F-7: tables and match rules of unplayed matches while the tournament runs. */
function RunningChanges({
  d,
  onDone,
  onError,
}: {
  d: ConductState
  onDone: () => void
  onError: (text: string) => void
}) {
  const [tables, setTables] = useState(d.tournament.tableIds)
  const [wins, setWins] = useState(d.format.match.winsNeeded)
  const put = async (path: string, json: unknown) => {
    try {
      await api(`/tournaments/${d.tournament.id}/${path}`, { method: 'PUT', json })
      onDone()
    } catch (e) {
      onError(errorText(e))
    }
  }
  return (
    <section className="panel">
      <h2>{t.conduct.changes}</h2>
      <h3>{t.conduct.tables}</h3>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {d.hallTables.map((x) => (
          <label key={x.id} className="chip">
            <input
              type="checkbox"
              checked={tables.includes(x.id)}
              onChange={(e) => setTables(e.target.checked ? [...tables, x.id] : tables.filter((id) => id !== x.id))}
            />{' '}
            № {x.number}
          </label>
        ))}
        <button
          className="button button--sm"
          disabled={!tables.length}
          onClick={() => void put('tables', { tableIds: tables })}
        >
          {t.conduct.saveTables}
        </button>
      </div>
      <h3>{t.conduct.matchRules}</h3>
      <p className="small muted">{t.conduct.matchRulesHint}</p>
      <div className="row">
        <select value={wins} onChange={(e) => setWins(Number(e.target.value))} aria-label={t.conduct.matchRules}>
          {[2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {t.conduct.bestOf(n)}
            </option>
          ))}
        </select>
        <button
          className="button button--sm"
          disabled={wins === d.format.match.winsNeeded}
          onClick={async () =>
            (await dialog.confirm(t.conduct.matchRulesConfirm)) &&
            void put('format', { ...d.format, match: { ...d.format.match, winsNeeded: wins } })
          }
        >
          {t.conduct.saveRules}
        </button>
      </div>
    </section>
  )
}

export function ConductPage() {
  const { can } = useClub()
  const { id = '' } = useParams()
  if (can('conduct')) return <ConductWorkspace id={id} canManageFormat={can('tournaments')} />
  if (can('tournaments')) return <FormatOnly key={id} id={id} />
  return (
    <div className="conduct">
      <ConductHeader id={id} backTo="/manage/today" />
      <p className="note note--error">{t.m.noRight}</p>
    </div>
  )
}

function ConductWorkspace({ id, canManageFormat }: { id: string; canManageFormat: boolean }) {
  const hall = useApi<HallState>(`/tournaments/${id}/hall`)
  const rooms = new Set([
    `tournament:${id}`,
    ...(hall.data?.categories ?? []).map((category) => `tournament:${category.id}`),
  ])
  useRoom([...rooms], hall.reload)
  return <ConductBoard key={id} id={id} canManageFormat={canManageFormat} hall={hall} />
}

type FormatDetail = TournamentDetail & Pick<FormatTournament, 'tableIds' | 'settings'> & { format: Format }

function FormatOnly({ id }: { id: string }) {
  const state = useApi<FormatDetail>(`/tournaments/${id}`)
  const prep = useApi<{ preparation: PreparationState | null }>(`/tournaments/${id}/preparation`)
  const hall = useApi<Hall>(state.data && prep.data?.preparation?.order ? `/halls/${state.data.hall.id}` : null)
  useRoom(`tournament:${id}`, () => {
    prep.reload()
    state.reload()
  })
  return (
    <div className="conduct">
      <ConductHeader
        id={id}
        backTo={`/manage/tournaments/${id}`}
        title={state.data?.title}
        categories={state.data?.categories}
      />
      <div className="conduct-prep">
        <Async state={state}>
          {(d) => (
            <section className="panel stack">
              <h2>{t.conduct.prepare}</h2>
              <Async state={prep}>
                {({ preparation }) => {
                  if (!preparation)
                    return (
                      <p className="note">
                        {d.status === 'draft' ? t.conduct.publishFirst : t.errors['tournament.not_editable']}
                      </p>
                    )
                  if (!preparation.order || !preparation.version)
                    return <p className="note">{t.conduct.waitForSeeding}</p>
                  const { order, version } = preparation
                  return (
                    <>
                      {preparation.formatConfirmed && <p className="note note--ok">{t.conduct.waitForStart}</p>}
                      <Async state={hall}>
                        {(room) => (
                          <TournamentFormatEditor
                            key={version}
                            tournament={{ ...d, clubId: d.club.id, hasDraft: Boolean(d.draft) }}
                            initial={d.format}
                            hallTables={room.tables.filter((table) => table.status === 'active')}
                            players={order.length}
                            preparationVersion={version}
                            onSaved={() => {
                              prep.reload()
                              state.reload()
                            }}
                            onPreparationChanged={prep.reload}
                          />
                        )}
                      </Async>
                    </>
                  )
                }}
              </Async>
            </section>
          )}
        </Async>
      </div>
    </div>
  )
}

function ConductBoard({
  id,
  canManageFormat,
  hall,
}: {
  id: string
  canManageFormat: boolean
  hall: ReturnType<typeof useApi<HallState>>
}) {
  const state = useApi<ConductState>(`/tournaments/${id}/conduct`)
  useRoom(`tournament:${id}`, state.reload)
  const { pending, enqueue, conflicts, resolve } = useScoreQueue(state.reload)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [replacing, setReplacing] = useState<number | null>(null)
  const [scoring, setScoring] = useState<{ match: ConductMatch; mode: 'result' | 'correct'; base?: string } | null>(
    null,
  )
  const [tab, setTab] = useState<'board' | 'participants' | 'matches'>('board')
  const [stageKey, setStageKey] = useState<string | null>(null)
  const [tablesOpen, setTablesOpen] = useState(false)
  const [sideOpen, setSideOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [changesOpen, setChangesOpen] = useState(false)
  const [selectedMatch, setSelectedMatch] = useState<MatchSelection | null>(null)
  const [calling, setCalling] = useState(false)
  const [swapPairs, setSwapPairs] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [late, setLate] = useState(false)

  const run = async (path: string, json?: unknown, ok?: string) => {
    setMessage(null)
    try {
      await api(path, { method: 'POST', json })
      if (ok) setMessage({ ok: true, text: ok })
      state.reload()
      hall.reload()
      return true
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
      if (e instanceof ApiError && e.code.startsWith('preparation.')) state.reload()
      return false
    }
  }
  const ask = async (q: string) => {
    const r = (await dialog.prompt(q))?.trim()
    return r && r.length >= 3 ? r : null
  }

  const categories = hall.data?.categories ?? []
  const backTo = canManageFormat ? `/manage/tournaments/${id}` : '/manage/today'
  if (!state.data)
    return (
      <div className="conduct">
        <ConductHeader id={id} backTo={backTo} categories={categories} />
        <Async state={state}>{() => null}</Async>
      </div>
    )

  const d = state.data

  const base = `/tournaments/${d.tournament.id}`
  const running = d.tournament.status === 'running'
  const noShow = async (m: ConductMatch | HallMatch) => {
    const who = await dialog.choose(
      t.conduct.noShowWho,
      [
        ['home', m.home?.name ?? '—'],
        ['away', m.away?.name ?? '—'],
      ],
      true,
    )
    const at = 'tournamentId' in m ? `/tournaments/${m.tournamentId}` : base
    if (who && (await run(`${at}/matches/${m.id}/no-show`, { absent: who }))) setSelectedMatch(null)
  }
  const isDraft = d.tournament.status === 'draft'
  const started = ['running', 'finished', 'finished_early'].includes(d.tournament.status)
  const stage =
    d.stages.find((s) => s.key === stageKey) ??
    d.stages.find((s) => s.status === 'running') ??
    d.stages.filter((s) => s.status !== 'pending').at(-1) ??
    d.stages[0]
  const side = hall.data && categories.some((c) => c.status === 'running') ? hall.data : null
  const groupStage = stage && 'groups' in stage ? stage : d.stages.find((s) => 'groups' in s)
  const bracketStage = stage && !('groups' in stage) ? stage : d.stages.find((s) => !('groups' in s))
  const tables = side?.tables ?? d.tables
  const readyMatches = new Set((side?.queue ?? d.queue).filter(({ waitReason }) => !waitReason).map(({ id }) => id))
  const selectStage = (key: string) => {
    setStageKey(key)
    setTab('board')
    setTablesOpen(false)
    setSideOpen(false)
    setPicked(null)
  }
  const selectView = (view: typeof tab) => {
    setTab(view)
    setTablesOpen(false)
    setSideOpen(false)
    setPicked(null)
  }
  const selectMatch = (match: Pick<ConductMatch, 'id'> | MatchSelection) => {
    setMessage(null)
    setSelectedMatch({
      id: match.id,
      tournamentId: 'tournamentId' in match ? match.tournamentId : d.tournament.id,
    })
  }
  const actionError = message && !message.ok ? message.text : null
  return (
    <div className="conduct">
      <ConductHeader
        id={id}
        backTo={backTo}
        title={d.tournament.title}
        categories={categories}
        actions={
          <>
            {!started && <StatusChip status={d.tournament.status} />}
            {(d.preparation || running) && (
              <Link className="conduct-control" to={`/manage/tournaments/${d.tournament.id}/qr`}>
                {t.conduct.showQr}
              </Link>
            )}
            {!isDraft && (
              <Link className="conduct-control" to={`/t/${d.tournament.slug}/live`} target="_blank" rel="noopener">
                {t.live.open} ↗
              </Link>
            )}
            {running && (
              <button
                type="button"
                className="conduct-control conduct-header__more"
                aria-label={t.conduct.changes}
                onClick={() => setSettingsOpen(true)}
              >
                ⋯
              </button>
            )}
          </>
        }
      >
        <h1 className="visually-hidden">{started ? t.conduct.manageMatches : t.conduct.prepare}</h1>
        {started && (
          <nav className="conduct-header__views" aria-label={t.common.sections}>
            <button
              type="button"
              className="conduct-control"
              aria-pressed={tab === 'board' && !sideOpen}
              onClick={() => selectView('board')}
            >
              {t.conduct.hallView}
            </button>
            <button
              type="button"
              className="conduct-control"
              aria-pressed={tab === 'participants' && !sideOpen}
              onClick={() => selectView('participants')}
            >
              {t.t.participants}
            </button>
            <button
              type="button"
              className="conduct-control"
              aria-pressed={tab === 'matches' && !sideOpen}
              onClick={() => selectView('matches')}
            >
              {t.conduct.tabMatches}
            </button>
          </nav>
        )}
      </ConductHeader>
      {(pending > 0 || conflicts.length > 0 || message) && (
        <div className="conduct-messages" aria-live="polite">
          {pending > 0 && <p className="note note--error">{t.conduct.offline(pending)}</p>}
          {conflicts.map((c) => {
            const mine = c.body as { setsHome: number; setsAway: number }
            const m = [...d.recent, ...d.queue, ...d.attention].find((x) => c.path.endsWith(`/matches/${x.id}/result`))
            return (
              <div className="note note--error row row--between" key={c.path}>
                <span>
                  {t.conduct.conflictBoth(m ? `№ ${m.number}` : '')}: {t.conduct.conflictMine} {mine.setsHome}:
                  {mine.setsAway} · {t.conduct.conflictServer}{' '}
                  {c.server ? `${c.server.setsHome}:${c.server.setsAway}` : '—'}
                </span>
                <span className="row">
                  <button className="button button--sm" onClick={() => void resolve(c, null)}>
                    {t.conduct.keepServer}
                  </button>
                  <button
                    className="button button--sm button--primary"
                    onClick={async () => {
                      try {
                        await resolve(c, { reason: t.conduct.offlineReason })
                      } catch (e) {
                        setMessage({ ok: false, text: errorText(e) })
                      }
                    }}
                  >
                    {t.conduct.keepMine}
                  </button>
                </span>
              </div>
            )
          })}
          {message && <p className={`note ${message.ok ? 'note--ok' : 'note--error'}`}>{message.text}</p>}
        </div>
      )}
      {started && d.stages.length > 0 && (
        <StageProgress
          stages={d.stages}
          selected={tab === 'board' && !tablesOpen ? stage?.key : undefined}
          onStage={selectStage}
          tables={tables}
        />
      )}

      {!started && (
        <div className="conduct-prep">
          {isDraft && <p className="note">{t.conduct.publishFirst}</p>}
          {d.preparation && (
            <TournamentPreparation
              data={d}
              preparation={d.preparation}
              canManageFormat={canManageFormat}
              run={run}
              reload={state.reload}
            />
          )}
          {!isDraft && !d.preparation && <p className="note">{t.errors['tournament.not_editable']}</p>}
        </div>
      )}
      {started && (
        <div className={`conduct-workspace${side ? ' has-hall' : ''}${sideOpen ? ' is-hall-open' : ''}`}>
          <section className="conduct-board__main">
            {tab === 'board' && (
              <div className="conduct-toolbar">
                <nav className="conduct-toolbar__views" aria-label={t.conduct.hallView}>
                  {groupStage && (
                    <button
                      type="button"
                      className="conduct-control"
                      aria-pressed={!tablesOpen && stage?.key === groupStage.key}
                      onClick={() => selectStage(groupStage.key)}
                    >
                      {t.t.groups}
                    </button>
                  )}
                  {bracketStage && (
                    <button
                      type="button"
                      className="conduct-control"
                      aria-pressed={!tablesOpen && stage?.key === bracketStage.key}
                      onClick={() => selectStage(bracketStage.key)}
                    >
                      {t.t.bracket}
                    </button>
                  )}
                  <button
                    type="button"
                    className="conduct-control"
                    aria-pressed={tablesOpen}
                    onClick={() => setTablesOpen(true)}
                  >
                    {t.conduct.tables}
                  </button>
                </nav>
                {!tablesOpen && stage && 'groups' in stage && (
                  <input
                    className="conduct-toolbar__search"
                    type="search"
                    placeholder={t.conduct.findPlayer}
                    aria-label={t.conduct.findPlayer}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                )}
                {running && (
                  <div className="conduct-toolbar__tables">
                    <span>
                      {t.conduct.tables} <b>{d.tournament.tableIds.length}</b>
                    </span>
                    <button type="button" className="conduct-control" onClick={() => setChangesOpen(true)}>
                      {t.conduct.saveRules}
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="conduct-board__content">
              {tab === 'matches' && (
                <MatchesTab
                  tournamentId={d.tournament.id}
                  running={running}
                  canCorrect={d.canCorrect}
                  run={run}
                  onScore={(match, mode) => setScoring({ match, mode })}
                  onNoShow={(match) => void noShow(match)}
                />
              )}
              {tab === 'participants' && (
                <section className="conduct-participants" aria-label={t.t.participants}>
                  <div className="panel__head">
                    <h2>{t.t.participants}</h2>
                    {running && (
                      <button className="button" onClick={() => setLate(true)}>
                        {t.conduct.lateTitle}
                      </button>
                    )}
                  </div>
                  {running && late && (
                    <LateEntry base={base} stages={d.stages} run={run} onClose={() => setLate(false)} />
                  )}
                  {d.entries
                    .filter((e) => e.seed != null)
                    .map((e) => (
                      <div key={e.entryId}>
                        <div className="row row--between conduct-participants__row">
                          <span>
                            {e.seed}. {e.name}
                          </span>
                          {running && e.status === 'playing' && (
                            <span className="row conduct-wrap">
                              <button
                                className="button button--sm"
                                onClick={() => setReplacing(replacing === e.entryId ? null : e.entryId)}
                              >
                                {t.conduct.replace}
                              </button>
                              <button
                                className="button button--sm"
                                title={t.conduct.removeHint}
                                onClick={async () => {
                                  const reason = await ask(t.conduct.removeReason)
                                  if (reason) void run(`${base}/entries/${e.entryId}/remove`, { reason })
                                }}
                              >
                                {t.conduct.remove}
                              </button>
                              <button
                                className="button button--sm button--danger"
                                onClick={async () => {
                                  const mode = await dialog.choose(t.conduct.withdrawMode, [
                                    ['annul', t.conduct.withdrawAnnul],
                                    ['walkover', t.conduct.withdrawWalkover],
                                  ])
                                  if (!mode) return
                                  const reason = await ask(t.conduct.withdrawReason)
                                  if (reason) void run(`${base}/entries/${e.entryId}/withdraw`, { reason, mode })
                                }}
                              >
                                {t.conduct.withdraw}
                              </button>
                            </span>
                          )}
                        </div>
                        {running && replacing === e.entryId && (
                          <div className="stack" style={{ maxWidth: 420 }}>
                            <span className="small muted">{t.conduct.replaceHint}</span>
                            <PlayerSearch
                              onPick={async (p) => {
                                const reason = await ask(t.conduct.replaceReason)
                                if (
                                  reason &&
                                  (await run(`${base}/entries/${e.entryId}/replace`, { playerId: p.id, reason }))
                                )
                                  setReplacing(null)
                              }}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                </section>
              )}
              {tab === 'board' && tablesOpen && (
                <>
                  <TournamentPlan tournamentId={d.tournament.id} tables={tables} />
                  <div className="conduct-table-grid">
                    {tables.map(({ id: tableId, number, match }) =>
                      match ? (
                        <button
                          type="button"
                          className={`conduct-control conduct-table-tile is-${match.status}`}
                          key={tableId}
                          onClick={() => selectMatch(match)}
                        >
                          <b>
                            {t.t.table} {number}
                          </b>
                          <span>
                            {match.home?.name} – {match.away?.name}
                          </span>
                        </button>
                      ) : (
                        <div className="conduct-table-tile" key={tableId}>
                          <b>
                            {t.t.table} {number}
                          </b>
                          <span>{t.conduct.free}</span>
                        </div>
                      ),
                    )}
                  </div>
                  {!tables.length && <p className="empty">{t.conduct.noFreeTables}</p>}
                </>
              )}
              {tab === 'board' && !tablesOpen && (
                <>
                  {running && stage && !('groups' in stage) && <OpenEarly base={base} stages={d.stages} run={run} />}
                  {running && d.tournament.type === 'doubles' && stage?.status === 'running' && (
                    <button
                      type="button"
                      className="button button--sm"
                      aria-pressed={swapPairs}
                      onClick={() => {
                        setSwapPairs(!swapPairs)
                        setPicked(null)
                      }}
                    >
                      {t.pairReg.swapPositions}
                    </button>
                  )}
                  {running && (picked != null || (d.tournament.type === 'doubles' && swapPairs)) && (
                    <p className="note small">
                      {d.tournament.type === 'doubles' ? t.pairReg.swapPositionsHint : t.conduct.swapPickHint}
                    </p>
                  )}
                  {stage ? (
                    <StageBlock
                      s={stage}
                      stages={d.stages}
                      format={d.format as StructureFormat}
                      conduct={{
                        search,
                        readyMatches,
                        onMatch: (match) => selectMatch(match),
                      }}
                      staff={
                        running && stage.status === 'running' && (d.tournament.type !== 'doubles' || swapPairs)
                          ? {
                              picked,
                              onPick: async (entryId) => {
                                if (picked == null) return setPicked(entryId)
                                setPicked(null)
                                if (
                                  picked !== entryId &&
                                  (await dialog.confirm(
                                    d.tournament.type === 'doubles'
                                      ? t.pairReg.swapPositionsConfirm
                                      : t.conduct.swapConfirm,
                                  ))
                                )
                                  void run(
                                    `${base}/stages/${stage.key}/swap`,
                                    { a: picked, b: entryId },
                                    t.conduct.swapDone,
                                  )
                              },
                              onGroupOrder: (g) => void setGroupOrder(base, g, run),
                            }
                          : undefined
                      }
                    />
                  ) : (
                    <p className="empty">{t.conduct.noStructure}</p>
                  )}
                </>
              )}
            </div>
          </section>
          {side && (
            <>
              <button
                type="button"
                className="button conduct-hall-toggle"
                aria-expanded={sideOpen}
                onClick={() => setSideOpen(!sideOpen)}
              >
                {sideOpen ? t.conduct.hide : t.conduct.tablesWidget}
              </button>
              <HallPanel
                hall={side}
                recent={d.recent}
                open={sideOpen}
                calling={calling}
                onSelect={selectMatch}
                onCall={async (match) => {
                  if (calling) return
                  setCalling(true)
                  try {
                    await run(`/tournaments/${match.tournamentId}/matches/${match.id}/call`, {
                      tableId: match.suggestedTableId,
                    })
                  } finally {
                    setCalling(false)
                  }
                }}
              />
            </>
          )}
        </div>
      )}
      {running && settingsOpen && (
        <Modal title={t.conduct.changes} onClose={() => setSettingsOpen(false)}>
          {actionError && (
            <p className="note note--error" role="alert">
              {actionError}
            </p>
          )}
          <div className="row conduct-wrap">
            <button
              type="button"
              className="button"
              onClick={() => {
                setSettingsOpen(false)
                setChangesOpen(true)
              }}
            >
              {t.conduct.tables} · {t.conduct.matchRules}
            </button>
            <button
              type="button"
              className="button"
              onClick={async () => {
                if (
                  (await dialog.confirm(t.conduct.finishConfirm)) &&
                  (await run(`${base}/finish`, undefined, t.conduct.finished))
                )
                  setSettingsOpen(false)
              }}
            >
              {t.conduct.finish}
            </button>
            <button
              type="button"
              className="button button--danger"
              onClick={async () => {
                const reason = await ask(t.conduct.finishEarlyReason)
                if (reason && (await run(`${base}/finish-early`, { reason }, t.conduct.finished)))
                  setSettingsOpen(false)
              }}
            >
              {t.conduct.finishEarly}
            </button>
          </div>
        </Modal>
      )}
      {running && changesOpen && (
        <Modal title={t.conduct.changes} onClose={() => setChangesOpen(false)}>
          {actionError && (
            <p className="note note--error" role="alert">
              {actionError}
            </p>
          )}
          <RunningChanges
            d={d}
            onDone={() => {
              state.reload()
              hall.reload()
            }}
            onError={(text) => setMessage({ ok: false, text })}
          />
        </Modal>
      )}
      {selectedMatch && (
        <SelectedMatch
          key={`${selectedMatch.tournamentId}/${selectedMatch.id}`}
          selected={selectedMatch}
          state={d}
          hall={side}
          actionError={actionError}
          onClose={() => setSelectedMatch(null)}
          onAction={(action, json) =>
            run(`/tournaments/${selectedMatch.tournamentId}/matches/${selectedMatch.id}/${action}`, json)
          }
          onScore={(match, mode) => {
            setSelectedMatch(null)
            setScoring({ match, mode, base: `/tournaments/${selectedMatch.tournamentId}` })
          }}
          onNoShow={(match) => void noShow(match)}
        />
      )}
      {scoring && (
        <ScoreEntry
          match={scoring.match}
          rules={scoring.match.rules ?? d.tournament.match}
          mode={scoring.mode}
          path={`${scoring.base ?? base}/matches/${scoring.match.id}/${scoring.mode === 'correct' ? 'correct' : 'result'}`}
          enqueue={scoring.mode === 'result' ? enqueue : undefined}
          onClose={() => setScoring(null)}
          onDone={() => {
            setScoring(null)
            state.reload()
            hall.reload()
          }}
        />
      )}
    </div>
  )
}

function SelectedMatch({
  selected,
  state,
  hall,
  actionError,
  onClose,
  onAction,
  onScore,
  onNoShow,
}: {
  selected: MatchSelection
  state: ConductState
  hall: HallState | null
  actionError: string | null
  onClose: () => void
  onAction: (action: string, json?: unknown) => Promise<boolean>
  onScore: (match: ConductMatch, mode: 'result' | 'correct') => void
  onNoShow: (match: ConductMatch | HallMatch) => void
}) {
  const own = selected.tournamentId === state.tournament.id
  const queue = hall?.queue.find((match) => match.id === selected.id)
  const live = hall?.tables.find((table) => table.match?.id === selected.id)?.match
  const recent = own ? state.recent.find((match) => match.id === selected.id) : undefined
  const attention = hall?.attention.find((match) => match.id === selected.id)
  const fallback = own
    ? [...state.queue, ...state.tables.flatMap((table) => table.match ?? []), ...state.attention].find(
        (match) => match.id === selected.id,
      )
    : undefined
  const current = queue ?? live ?? attention ?? recent ?? fallback
  const full = useApi<MatchList>(current ? null : `/tournaments/${selected.tournamentId}/matches`)
  const match = current ?? full.data?.matches.find((entry) => entry.id === selected.id)
  const category = hall?.categories.find(({ id }) => id === selected.tournamentId)
  const running = (own ? state.tournament.status : category?.status) === 'running'
  if (!match)
    return (
      <Modal title={t.conduct.tabMatches} onClose={onClose}>
        <Async state={full}>{() => <p className="empty">{t.conduct.noQueuedMatches}</p>}</Async>
      </Modal>
    )

  return (
    <MatchActions
      match={match}
      queue={queue}
      tables={hall?.tables ?? state.tables}
      telegram={hall?.telegram ?? state.telegram}
      running={running}
      canCorrect={own && state.canCorrect}
      actionError={actionError}
      onAction={onAction}
      onScore={(mode) => onScore(match, mode)}
      onNoShow={() => onNoShow({ ...match, tournamentId: selected.tournamentId, category: category?.name ?? null })}
      onClose={onClose}
    />
  )
}
