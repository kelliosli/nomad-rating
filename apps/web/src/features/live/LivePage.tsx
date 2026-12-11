import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import type { StageView, StructureFormat } from '../../api/types.ts'
import { useApi, useRoom } from '../../app/hooks.ts'
import { formatDuration, formatTime } from '../../i18n/format.ts'
import { t } from '../../i18n/index.ts'
import { Async, Seg, StatusChip } from '../../ui/kit.tsx'
import { LangSelect } from '../../ui/Lang.tsx'
import { TournamentPlan } from '../booking/TournamentPlan.tsx'
import { QrImage } from '../conduct/Checkin.tsx'
import { GroupMatrix, StageBlock } from '../tournaments/Structure.tsx'
import './live.css'

type LiveSide = { name: string } | null
type LiveMatch = {
  id: number
  number: number
  label: string | null
  status: string
  home: LiveSide
  away: LiveSide
  setsHome: number | null
  setsAway: number | null
  calledAt?: string | null
  startedAt?: string | null
  waitReason?: string | null
}

type Live = {
  id: number
  slug: string
  title: string
  status: string
  tables: { id: number; number: number; match: LiveMatch | null }[]
  next: LiveMatch[]
  recent: LiveMatch[]
  structure: StageView[] | null
  groupPoints?: StructureFormat['groupPoints']
}

function useMinuteClock() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

function TableList({ tables }: { tables: Live['tables'] }) {
  const now = useMinuteClock()
  return (
    <ul className="live-board__tables" aria-label={t.live.tables} tabIndex={0}>
      {tables.map(({ id, number, match }) => {
        const since = match?.startedAt ?? match?.calledAt
        const minutes = since ? Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000)) : null
        return (
          <li key={id} className={match ? 'is-occupied' : undefined}>
            <strong className="live-board__table-number">{number}</strong>
            {match ? (
              <>
                <div className="live-board__players">
                  <b>{match.home?.name ?? '—'}</b>
                  <b>{match.away?.name ?? '—'}</b>
                </div>
                <span className="live-board__table-status">
                  {t.conduct.matchStatus[match.status]}
                  {minutes != null && <small>{formatDuration(minutes)}</small>}
                </span>
              </>
            ) : (
              <span className="live-board__free">{t.live.free}</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Tables({ data }: { data: Live }) {
  const [view, setView] = useState<'list' | 'plan'>('list')
  const occupied = data.tables.filter((table) => table.match)

  return (
    <section className="live-board__panel live-board__tables-panel">
      <header className="live-board__panel-heading">
        <h2>{t.live.tables}</h2>
        {data.tables.length > 0 && <span>{t.live.occupied(occupied.length, data.tables.length)}</span>}
      </header>
      {data.tables.length > 0 ? (
        <>
          <div className="live-board__table-view">
            <Seg
              value={view}
              options={[["list", t.live.tableView], ["plan", t.c.hallPlan]]}
              onChange={setView}
              label={t.t.view}
            />
          </div>
          {view === 'plan' ? (
            <div className="live-board__plan">
              <TournamentPlan tournamentId={data.id} tables={data.tables} showStatus />
              {occupied.length > 0 && <TableList tables={occupied} />}
            </div>
          ) : <TableList tables={data.tables} />}
        </>
      ) : <p className="live-board__empty">{t.live.noTables}</p>}
    </section>
  )
}

function Queue({ matches }: { matches: LiveMatch[] }) {
  return (
    <section className="live-board__panel">
      <header className="live-board__panel-heading"><h2>{t.live.getReady}</h2></header>
      {matches.length > 0 ? (
        <ul className="live-board__queue" aria-label={t.live.getReady} tabIndex={0}>
          {matches.map((match) => {
            const group = match.label?.startsWith('group:') ? `${t.t.group} ${match.label.slice(6)}` : null
            const wait = match.waitReason ? t.conduct.wait[match.waitReason] : null
            return (
              <li key={match.id}>
                <span>№ {match.number}{group && ` · ${group}`}{wait && ` · ${wait}`}</span>
                <b>{match.home?.name ?? '—'} <i>–</i> {match.away?.name ?? '—'}</b>
              </li>
            )
          })}
        </ul>
      ) : <p className="live-board__empty">{t.live.noQueue}</p>}
    </section>
  )
}

function LocalClock() {
  const now = new Date(useMinuteClock()).toISOString()
  return <time className="live-board__clock" dateTime={now}>{formatTime(now)}</time>
}

function Results({ recent, tournamentPath }: { recent: LiveMatch[]; tournamentPath: string }) {
  const url = new URL(tournamentPath, window.location.origin).href
  return (
    <footer className="live-board__results">
      <section aria-label={t.conduct.recent}>
        <h2>{t.conduct.recent}</h2>
        {recent.length > 0 ? (
          <ul className="live-board__result-list" aria-label={t.conduct.recent} tabIndex={0}>
            {recent.map((match) => (
              <li key={match.id}>
                <span>{match.home?.name ?? '—'}</span>
                <b>{match.setsHome != null && match.setsAway != null ? `${match.setsHome}:${match.setsAway}` : t.t.walkoverShort}</b>
                <span>{match.away?.name ?? '—'}</span>
              </li>
            ))}
          </ul>
        ) : <p className="live-board__empty">{t.live.noResults}</p>}
      </section>
      <div className="live-board__share">
        <LocalClock />
        <a href={url} className="live-board__qr">
          <span>{t.live.phoneTournament}</span>
          <QrImage text={url} size={64} />
        </a>
      </div>
    </footer>
  )
}

function Draw({ stages, points }: { stages: StageView[]; points: Live['groupPoints'] }) {
  const sections = stages.flatMap((stage) => {
    if (!('groups' in stage)) return stage.matches.length ? [<StageBlock key={stage.key} s={stage} stages={stages} />] : []

    const groups = stage.groups.filter((group) => group.members.some(Boolean))
    if (!groups.length) return []
    return [
      <div key={stage.key} className={`live-board__groups${groups.length > 1 ? ' live-board__groups--multiple' : ''}`}>
        {groups.map((group) => (
          <GroupMatrix
            key={group.id ?? group.code}
            g={group}
            title={stage.kind === 'round_robin' && groups.length === 1 ? stage.name : `${t.t.group} ${group.code}`}
            points={points}
            scoreboard
          />
        ))}
      </div>,
    ]
  })

  return (
    <div className="live-board__main">
      {sections.length ? sections : (
        <section className="live-board__panel live-board__no-draw">
          <h2>{t.conduct.noStructure}</h2>
        </section>
      )}
    </div>
  )
}

function Scoreboard({ data }: { data: Live }) {
  const board = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const tournamentPath = `/t/${data.slug}`

  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === board.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  async function toggleFullscreen() {
    const element = board.current
    if (!element) return
    setFullscreenError(false)
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen()
      else await element.requestFullscreen()
    } catch {
      setFullscreenError(true)
    }
  }

  return (
    <div className="live-board__screen" ref={board}>
      <header className="live-board__toolbar">
        <div className="live-board__identity">
          <Link to={tournamentPath} className="button button--sm live-board__back">
            <span aria-hidden="true">←</span> {t.live.backToTournament}
          </Link>
          <Link to="/" className="live-board__brand" aria-label="Nomad">
            <img src="/logo-horizontal.webp" alt="" width="122" height="25" />
          </Link>
          <div className="live-board__event">
            <div className="live-board__live-label">{t.live.title}</div>
            <h1><Link to={tournamentPath}>{data.title}</Link></h1>
          </div>
          <StatusChip status={data.status} />
        </div>
        <div className="live-board__controls">
          {document.fullscreenEnabled && (
            <button type="button" className="button button--sm live-board__fullscreen" onClick={() => void toggleFullscreen()}>
              {fullscreen ? t.live.exitFullscreen : t.live.fullscreen}
            </button>
          )}
          <LangSelect />
        </div>
      </header>
      {fullscreenError && <p className="note note--warn" role="status">{t.live.fullscreenError}</p>}

      <div className="live-board__layout">
        <aside className="live-board__sidebar">
          <Tables data={data} />
          <Queue matches={data.next} />
        </aside>
        <Draw stages={data.structure ?? []} points={data.groupPoints} />
      </div>

      <Results recent={data.recent} tournamentPath={tournamentPath} />
    </div>
  )
}

function TournamentBroadcast({ slug }: { slug: string | undefined }) {
  const state = useApi<Live>(`/tournaments/${slug}/live`)
  const [lastData, setLastData] = useState<Live | null>(null)
  useEffect(() => {
    if (state.data) setLastData(state.data)
  }, [state.data])
  const data = state.data ?? lastData
  useRoom(data ? `tournament:${data.id}` : null, state.reload)

  return (
    <main className="live-board">
      <Async state={{ ...state, data }} skeleton={2}>
        {(tournament) => <Scoreboard data={tournament} />}
      </Async>
    </main>
  )
}

export function LivePage() {
  const { slug } = useParams()
  return <TournamentBroadcast key={slug} slug={slug} />
}
