import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { api } from '../../api/client.ts'
import { useApi } from '../../app/hooks.ts'
import { formatDate, formatDateTime, formatTenge, formatTime, localDate } from '../../i18n/format.ts'
import { t } from '../../i18n/index.ts'
import { ask } from '../../ui/dialogs.tsx'
import { Async, Field, StatusChip } from '../../ui/kit.tsx'
import { useAction } from '../account/AccountFlows.tsx'
import { useClub } from './ManageLayout.tsx'

type Today = {
  date: string
  todayCounts?: { tournaments: number; bookings: number }
  tournaments: { id: number; title: string; slug: string; startsAt: string; status: string; entries: number; checkedIn: number; maxParticipants?: number }[]
  bookings: { id: number; startsAt: string; endsAt: string; status: string; table: number; name: string | null }[]
  week: { from: string; expected: number; collected: number } | null
  tasks: { scores: number; checkin: number; disputes: number; invitations: number }
}

export function ClubToday() {
  const { club, can } = useClub()
  const state = useApi<Today>(`/clubs/${club.id}/today`)
  return (
    <Async state={state}>
      {(d) => {
        const managesTournaments = can('tournaments')
        const tasks = [
          { n: d.tasks.scores, label: t.m.taskScores, to: '../tournaments', show: managesTournaments },
          {
            n: d.tasks.checkin,
            label: t.m.taskCheckin,
            to: managesTournaments ? '../tournaments' : null,
            show: can('conduct'),
          },
          { n: d.tasks.disputes, label: t.m.taskDisputes, to: '../tournaments', show: managesTournaments },
          { n: d.tasks.invitations, label: t.m.taskInvitations, to: '../settings/helpers', show: can('organizer') },
        ].filter((x) => x.show && x.n > 0)
        const upcoming = d.tournaments.filter((x) => {
          const date = localDate(new Date(x.startsAt))
          return x.status === 'running' || (date >= d.date && ['published', 'registration_closed'].includes(x.status))
        })
        const now = Date.now()
        const upcomingBookings = d.bookings.filter((b) => b.status !== 'no_show' && new Date(b.endsAt).getTime() > now)
        const expected = d.week ? Math.max(0, d.week.expected - d.week.collected) : null
        const metrics = [
          {
            label: t.workspace.todayTournaments,
            value:
              d.todayCounts?.tournaments ??
              d.tournaments.filter((x) => localDate(new Date(x.startsAt)) === d.date).length,
          },
          {
            label: t.workspace.todayBookings,
            value:
              d.todayCounts?.bookings ?? d.bookings.filter((b) => localDate(new Date(b.startsAt)) === d.date).length,
          },
          { label: t.m.tasks, value: tasks.reduce((total, x) => total + x.n, 0) },
          ...(expected == null ? [] : [{ label: t.workspace.expectedWeek, value: formatTenge(expected) }]),
        ]
        return (
          <div className="club-workspace__screen">
            <header className="club-overview__heading">
              <h1>{t.workspace.home}</h1>
              <time dateTime={d.date}>{formatDate(`${d.date}T12:00:00+05:00`)}</time>
            </header>
            <dl className="panel club-overview__metrics">
              {metrics.map(({ label, value }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="club-overview__panels">
              <section className="panel">
                <div className="panel__head">
                  <h2>
                    {managesTournaments ? (
                      <Link to="../tournaments">{t.workspace.nextTournaments}</Link>
                    ) : (
                      t.workspace.nextTournaments
                    )}
                  </h2>
                  {managesTournaments && club.status !== 'blocked' && (
                    <Link className="button button--primary button--sm" to="../tournaments/new">
                      + {t.m.newTournament}
                    </Link>
                  )}
                </div>
                {upcoming.length ? (
                  <div className="club-overview__list">
                    {upcoming.slice(0, 5).map((x) => (
                      <Link
                        key={x.id}
                        className="club-overview__item"
                        to={managesTournaments ? `../tournaments/${x.id}` : `/t/${x.slug}`}
                      >
                        <time dateTime={x.startsAt} className="muted">
                          {formatDateTime(x.startsAt)}
                        </time>
                        <strong>{x.title}</strong>
                        <span className="club-overview__item-meta">
                          {x.maxParticipants == null
                            ? `${x.checkedIn}/${x.entries}`
                            : `${x.entries}/${x.maxParticipants}`}
                          <StatusChip status={x.status} />
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="empty">{t.m.noneSoon}</p>
                )}
              </section>
              <section className="panel">
                <h2>{t.m.tasks}</h2>
                {tasks.length ? (
                  <div className="club-overview__list">
                    {tasks.map((x) =>
                      x.to ? (
                        <Link to={x.to} key={x.label} className="club-overview__task">
                          {x.label}
                          <b>{x.n}</b>
                          <ChevronRight size={16} aria-hidden="true" />
                        </Link>
                      ) : (
                        <div key={x.label} className="club-overview__task">
                          {x.label}
                          <b>{x.n}</b>
                        </div>
                      ),
                    )}
                  </div>
                ) : (
                  <p className="empty">{t.m.noTasks}</p>
                )}
              </section>
              <section className="panel">
                <div className="panel__head">
                  <h2>
                    {can('bookings') ? (
                      <Link to="../bookings">{t.workspace.nextBookings}</Link>
                    ) : (
                      t.workspace.nextBookings
                    )}
                  </h2>
                  {can('bookings') && club.status === 'active' && club.halls.length > 0 && (
                    <Link className="button button--primary button--sm" to="../bookings?add=1">
                      + {t.workspace.addBooking}
                    </Link>
                  )}
                </div>
                {upcomingBookings.length ? (
                  <div className="club-overview__list">
                    {upcomingBookings.slice(0, 5).map((b) => {
                      const date = localDate(new Date(b.startsAt))
                      const info = (
                        <>
                          <strong>
                            {t.t.table} {b.table}
                          </strong>
                          <span className="muted">
                            {date !== d.date && `${formatDate(b.startsAt)}, `}
                            {formatTime(b.startsAt)}–{formatTime(b.endsAt)}
                            {b.name && ` · ${b.name}`}
                          </span>
                          <span
                            className={`chip${b.status === 'confirmed' || b.status === 'arrived' ? ' chip--ok' : ''}`}
                          >
                            {t.b.status[b.status] ?? b.status}
                          </span>
                        </>
                      )
                      return can('bookings') ? (
                        <Link
                          key={b.id}
                          className="club-overview__item club-overview__booking"
                          to={`../bookings?date=${date}`}
                        >
                          {info}
                          <ChevronRight size={16} aria-hidden="true" />
                        </Link>
                      ) : (
                        <div key={b.id} className="club-overview__item club-overview__booking">
                          {info}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="empty">{t.m.noneSoon}</p>
                )}
              </section>
              {d.week && expected != null && (
                <section className="panel">
                  <h2>{t.m.week}</h2>
                  <dl className="club-overview__money">
                    <div>
                      <dt>{t.finance.collected}</dt>
                      <dd>{formatTenge(d.week.collected)}</dd>
                    </div>
                    <div>
                      <dt>{t.m.expected}</dt>
                      <dd>{formatTenge(expected)}</dd>
                    </div>
                  </dl>
                  <Link to="../finance" className="club-overview__finance">
                    {t.finance.title} <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                </section>
              )}
            </div>
          </div>
        )
      }}
    </Async>
  )
}

type Doc = { id: number; name: string; url: string; size: number; createdAt: string }

export function ClubDocuments({ clubId }: { clubId: number }) {
  const state = useApi<Doc[]>(`/clubs/${clubId}/documents`)
  const act = useAction()
  return (
    <section className="panel stack">
      <h2>{t.clubreg.documents}</h2>
      <p className="small muted">{t.clubreg.documentsHint}</p>
      <Async state={state}>
        {(list) => (
          <>
            {list.map((d) => (
              <p key={d.id} className="row row--between small">
                <a href={d.url} target="_blank" rel="noreferrer">
                  {d.name}
                </a>
                <button
                  className="button button--sm"
                  disabled={act.busy}
                  onClick={async () => {
                    if (!(await ask.confirm(t.clubreg.documentRemove))) return
                    void act.run(async () => {
                      await api(`/clubs/${clubId}/documents/${d.id}`, { method: 'DELETE' })
                      state.reload()
                    })
                  }}
                >
                  ×
                </button>
              </p>
            ))}
          </>
        )}
      </Async>
      <input
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        aria-label={t.clubreg.documents}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file)
            void act.run(async () => {
              await api(`/clubs/${clubId}/documents`, { method: 'POST', body: file, headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) } })
              state.reload()
            })
        }}
      />
      {act.notes}
    </section>
  )
}

const SUBJECTS = ['payment', 'booking', 'tournament', 'player', 'other'] as const

export function ClubDisputeForm({ clubId }: { clubId: number }) {
  const [subject, setSubject] = useState<(typeof SUBJECTS)[number]>('payment')
  const [ref, setRef] = useState('')
  const [reason, setReason] = useState('')
  const act = useAction()
  const list = useApi<
    {
      id: number
      entity: string
      entityId: string
      reason: string
      status: string
      resolution: string | null
      createdAt: string
    }[]
  >(`/rating/clubs/${clubId}/disputes`)
  return (
    <div className="grid grid--half">
      <section className="panel stack">
        <h2>{t.workspace.appealNew}</h2>
        <p className="small muted">{t.clubreg.disputeHint}</p>
        <Field label={t.clubreg.disputeSubject}>
          <select value={subject} onChange={(e) => setSubject(e.target.value as typeof subject)}>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {t.clubreg.disputeSubjects[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t.clubreg.disputeRef}>
          <input value={ref} maxLength={60} onChange={(e) => setRef(e.target.value)} />
        </Field>
        <Field label={t.clubreg.disputeReason}>
          <textarea rows={4} value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {act.notes}
        <div>
          <button
            type="button"
            className="button button--primary"
            disabled={act.busy || reason.trim().length < 3}
            onClick={() =>
              void act.run(async () => {
                await api(`/clubs/${clubId}/disputes`, { method: 'POST', json: { subject, ref, reason } })
                setReason('')
                setRef('')
                list.reload()
                return t.clubreg.disputeSent
              })
            }
          >
            {t.clubreg.disputeSend}
          </button>
        </div>
      </section>
      <section className="panel stack">
        <h2>{t.workspace.appealHistory}</h2>
        <Async state={list}>
          {(items) => {
            const appeals = items.filter((d) => d.entity.startsWith('club_'))
            return appeals.length ? (
              <div className="club-overview__list">
                {appeals.map((d) => (
                  <article className="club-appeal" key={d.id}>
                    <div className="row row--between">
                      <h3>{t.clubreg.disputeSubjects[d.entity.slice(5) as (typeof SUBJECTS)[number]] ?? d.entity}</h3>
                      <StatusChip status={d.status} />
                    </div>
                    <time dateTime={d.createdAt} className="small muted">
                      {formatDateTime(d.createdAt)}
                    </time>
                    <p>{d.reason}</p>
                    {d.resolution && <p className="muted">{d.resolution}</p>}
                  </article>
                ))}
              </div>
            ) : (
              <p className="empty">{t.workspace.noAppeals}</p>
            )
          }}
        </Async>
      </section>
    </div>
  )
}
