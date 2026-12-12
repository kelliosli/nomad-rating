import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, ApiError } from '../../api/client.ts'
import { useApi, useRoom } from '../../app/hooks.ts'
import { errorText, t } from '../../i18n/index.ts'
import { Async, StatusChip } from '../../ui/kit.tsx'
import { PlayerSearch, useClub } from '../manage/ManageLayout.tsx'
import { useScoreQueue } from './offline.ts'
import { ScoreEntry } from './ScoreEntry.tsx'
import type { ConductMatch, ConductState, HallMatch, HallState, PreparationState } from './types.ts'
import { HallPanel } from './HallPanel.tsx'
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
  if (can('conduct')) return <ConductBoard canManageFormat={can('tournaments')} />
  if (can('tournaments')) return <FormatOnly />
  return <p className="note note--error">{t.m.noRight}</p>
}

type FormatDetail = TournamentDetail & Pick<FormatTournament, 'tableIds' | 'settings'> & { format: Format }

function FormatOnly() {
  const { id } = useParams()
  const state = useApi<FormatDetail>(`/tournaments/${id}`)
  const prep = useApi<{ preparation: PreparationState | null }>(`/tournaments/${id}/preparation`)
  const hall = useApi<Hall>(state.data && prep.data?.preparation?.order ? `/halls/${state.data.hall.id}` : null)
  useRoom(`tournament:${id}`, () => { prep.reload(); state.reload() })
  return (
    <Async state={state}>
      {(d) => (
        <section className="panel stack">
          <Link className="crumb" to={`/manage/tournaments/${d.id}`}>
            ← {d.title}
          </Link>
          <h2>{t.conduct.prepare}</h2>
          <Async state={prep}>
            {({ preparation }) => {
              if (!preparation) return <p className="note">{d.status === 'draft' ? t.conduct.publishFirst : t.errors['tournament.not_editable']}</p>
              if (!preparation.order || !preparation.version) return <p className="note">{t.conduct.waitForSeeding}</p>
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
                        onSaved={() => { prep.reload(); state.reload() }}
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
  )
}

function ConductBoard({ canManageFormat }: { canManageFormat: boolean }) {
  const { id } = useParams()
  const state = useApi<ConductState>(`/tournaments/${id}/conduct`)
  useRoom(`tournament:${id}`, state.reload)
  const root = state.data ? (state.data.tournament.parentId ?? state.data.tournament.id) : null
  const hall = useApi<HallState>(root ? `/tournaments/${root}/hall` : null)
  useRoom(hall.data?.categories.map((c) => `tournament:${c.id}`) ?? null, hall.reload)
  const { pending, enqueue, conflicts, resolve } = useScoreQueue(state.reload)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [replacing, setReplacing] = useState<number | null>(null)
  const [scoring, setScoring] = useState<{ match: ConductMatch; mode: 'result' | 'correct'; base?: string } | null>(
    null,
  )
  const [tab, setTab] = useState<'board' | 'matches'>('board')
  const [stageKey, setStageKey] = useState<string | null>(null)
  const [showParticipants, setShowParticipants] = useState(false)
  const [sideOpen, setSideOpen] = useState(false)
  const [swapPairs, setSwapPairs] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [late, setLate] = useState(false)

  const run = async (path: string, json?: unknown, ok?: string) => {
    setMessage(null)
    try {
      await api(path, { method: 'POST', json })
      if (ok) setMessage({ ok: true, text: ok })
      state.reload()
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

  return (
    <Async state={state} skeleton={3}>
      {(d) => {
        const base = `/tournaments/${d.tournament.id}`
        const running = d.tournament.status === 'running'
        const participantsActive = running && showParticipants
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
          if (who && (await run(`${at}/matches/${m.id}/no-show`, { absent: who }))) hall.reload()
        }
        const isDraft = d.tournament.status === 'draft'
        const started = ['running', 'finished', 'finished_early'].includes(d.tournament.status)
        const stage =
          d.stages.find((s) => s.key === stageKey) ??
          d.stages.find((s) => s.status === 'running') ??
          d.stages.filter((s) => s.status !== 'pending').at(-1) ??
          d.stages[0]
        const cats = hall.data?.categories ?? []
        const side = hall.data && cats.some((c) => c.status === 'running') ? hall.data : null
        return (
          <>
            <section className="panel">
              <Link className="crumb" to={`/manage/tournaments/${d.tournament.id}`}>
                ← {d.tournament.title}
              </Link>
              <div className="panel__head">
                <h2>{started ? t.conduct.manageMatches : t.conduct.prepare}</h2>
                <StatusChip status={d.tournament.status} />
              </div>
              {!isDraft && (
                <div className="row">
                  {(d.preparation || running) && (
                    <Link className="button" to={`/manage/tournaments/${d.tournament.id}/qr`}>
                      {t.conduct.showQr}
                    </Link>
                  )}
                  <Link className="button" to={`/t/${d.tournament.slug}/live`} target="_blank">
                    {t.live.open} ↗
                  </Link>
                  {running && (
                    <>
                      <button
                        className="button button--primary"
                        onClick={async () =>
                          (await dialog.confirm(t.conduct.finishConfirm)) &&
                          void run(`${base}/finish`, undefined, t.conduct.finished)
                        }
                      >
                        {t.conduct.finish}
                      </button>
                      <button
                        className="button button--danger"
                        onClick={async () => {
                          const reason = await ask(t.conduct.finishEarlyReason)
                          if (reason) void run(`${base}/finish-early`, { reason }, t.conduct.finished)
                        }}
                      >
                        {t.conduct.finishEarly}
                      </button>
                    </>
                  )}
                </div>
              )}
              {pending > 0 && <p className="note note--error">{t.conduct.offline(pending)}</p>}
              {conflicts.map((c) => {
                const mine = c.body as { setsHome: number; setsAway: number }
                const m = [...d.recent, ...d.queue, ...d.attention].find((x) =>
                  c.path.endsWith(`/matches/${x.id}/result`),
                )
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
            </section>

            {cats.length > 1 && (
              <div className="tabs" role="tablist">
                {cats.map((c) => (
                  <Link
                    key={c.id}
                    role="tab"
                    aria-selected={c.id === d.tournament.id}
                    className={c.id === d.tournament.id ? 'active' : undefined}
                    to={`/manage/tournaments/${c.id}/conduct`}
                  >
                    {c.name ?? t.cat.main} <span className="count">{t.t.status[c.status] ?? c.status}</span>
                  </Link>
                ))}
              </div>
            )}

            <div className={side ? `conduct-board${sideOpen ? ' is-open' : ''}` : 'conduct-solo'}>
              <div className="conduct-board__left" key={d.tournament.id}>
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

                {started && (
                  <div className="tabs" role="tablist">
                    <button type="button" role="tab" aria-selected={tab === 'board'} onClick={() => setTab('board')}>
                      {t.conduct.tabBoard}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab === 'matches'}
                      onClick={() => setTab('matches')}
                    >
                      {t.conduct.tabMatches}
                    </button>
                  </div>
                )}

                {started && tab === 'matches' && (
                  <MatchesTab
                    tournamentId={d.tournament.id}
                    running={running}
                    canCorrect={d.canCorrect}
                    run={(p, j) => run(p, j)}
                    onScore={(match, mode) => setScoring({ match, mode })}
                    onNoShow={(m) => void noShow(m)}
                  />
                )}

                {started && tab === 'board' && (
                  <section className="panel conduct-board__main">
                    {(running || d.stages.length > 1) && (
                      <div className="tabs" role="tablist">
                        {d.stages.map((s) => (
                          <button
                            key={s.key}
                            type="button"
                            role="tab"
                            aria-selected={!participantsActive && s.key === stage?.key}
                            onClick={() => {
                              setStageKey(s.key)
                              setShowParticipants(false)
                            }}
                          >
                            {s.name}
                          </button>
                        ))}
                        {running && (
                          <button
                            type="button"
                            role="tab"
                            aria-selected={participantsActive}
                            onClick={() => {
                              setPicked(null)
                              setShowParticipants(true)
                            }}
                          >
                            {t.t.participants}
                          </button>
                        )}
                      </div>
                    )}
                    {participantsActive ? (
                      <div role="tabpanel" aria-label={t.t.participants}>
                        <div className="panel__head">
                          <h2>{t.t.participants}</h2>
                          <button className="button" onClick={() => setLate(true)}>
                            {t.conduct.lateTitle}
                          </button>
                        </div>
                        {late && <LateEntry base={base} stages={d.stages} run={run} onClose={() => setLate(false)} />}
                        {d.entries
                          .filter((e) => e.status === 'playing')
                          .map((e) => (
                            <div key={e.entryId}>
                              <div className="row row--between">
                                <span>
                                  {e.seed}. {e.name}
                                </span>
                                <span className="row">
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
                              </div>
                              {replacing === e.entryId && (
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
                      </div>
                    ) : (
                      <>
                        {running && <OpenEarly base={base} stages={d.stages} run={run} />}
                        {running && d.tournament.type === 'doubles' && stage?.status === 'running' && (
                          <button type="button" className="button button--sm" aria-pressed={swapPairs} onClick={() => {
                            setSwapPairs(!swapPairs)
                            setPicked(null)
                          }}>{t.pairReg.swapPositions}</button>
                        )}
                        {running && (picked != null || (d.tournament.type === 'doubles' && swapPairs)) && <p className="note small">{d.tournament.type === 'doubles' ? t.pairReg.swapPositionsHint : t.conduct.swapPickHint}</p>}
                        {stage ? (
                          <StageBlock
                            s={stage}
                            stages={d.stages}
                            format={d.format as StructureFormat}
                            heading={!running && d.stages.length === 1}
                            staff={
                              running && stage.status === 'running' && (d.tournament.type !== 'doubles' || swapPairs)
                                ? {
                                    picked,
                                    onPick: async (entryId) => {
                                      if (picked == null) return setPicked(entryId)
                                      setPicked(null)
                                      if (picked !== entryId && (await dialog.confirm(d.tournament.type === 'doubles' ? t.pairReg.swapPositionsConfirm : t.conduct.swapConfirm)))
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
                  </section>
                )}

                {running && tab === 'board' && (
                  <RunningChanges d={d} onDone={state.reload} onError={(text) => setMessage({ ok: false, text })} />
                )}
              </div>
              {side && (
                <HallPanel
                  tournamentId={d.tournament.id}
                  hall={side}
                  reload={hall.reload}
                  open={sideOpen}
                  onToggle={() => setSideOpen(!sideOpen)}
                  onScore={(m) => setScoring({ match: m, mode: 'result', base: `/tournaments/${m.tournamentId}` })}
                  onNoShow={(m) => void noShow(m)}
                  onMessage={setMessage}
                  onChanged={state.reload}
                />
              )}
            </div>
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
          </>
        )
      }}
    </Async>
  )
}
