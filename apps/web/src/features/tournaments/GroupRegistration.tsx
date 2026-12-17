import { useState } from 'react'
import { api } from '../../api/client.ts'
import type { TournamentDetail } from '../../api/types.ts'
import { useSession } from '../../app/auth.tsx'
import { useApi, useRoom } from '../../app/hooks.ts'
import { errorText, t } from '../../i18n/index.ts'
import { formatDateTime } from '../../i18n/format.ts'
import { Async, Field } from '../../ui/kit.tsx'
import { InvitationPlayerSearch, InviteSearch } from '../teams/Teams.tsx'
import type { Mine, Team } from '../teams/Teams.tsx'

type Invitation = { id: number; outgoing: boolean; name: string; status: string; expiresAt: string; entryStatus: string | null }

export function registrationIsOpen(category: { status: string; registrationClosesAt: string | null }) {
  return category.status === 'published' && (!category.registrationClosesAt || Date.parse(category.registrationClosesAt) > Date.now())
}

function useRegistrationAction(reload: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await action()
      reload()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

export function PairRegistration({ d, reload }: { d: TournamentDetail; reload: () => void }) {
  const { me } = useSession()
  const path = `/tournaments/${d.id}/pair-invitations`
  const invitations = useApi<Invitation[]>(path)
  useRoom(me.user ? `user:${me.user.id}` : null, (type) => {
    if (type === 'pair.invitation_changed') invitations.reload()
  })
  useRoom(`tournament:${d.id}`, invitations.reload)
  const { busy, error, run } = useRegistrationAction(() => { invitations.reload(); reload() })
  const open = registrationIsOpen(d)
  const canRegister = open && (d.free > 0 || d.settings?.waitlist !== false)
  const respond = (id: number, action: string) => void run(() => api(`${path}/${id}/${action}`, { method: 'POST' }))
  return (
    <Async state={invitations}>
      {(items) => (
        <div className="stack">
          {items.map((inv) => (
            <div className="row row--between" key={inv.id}>
              <span>
                {inv.outgoing ? t.pairReg.invite : t.pairReg.incoming} · <b>{inv.name}</b>
                {' · '}{inv.entryStatus ? t.t.entryStatus[inv.entryStatus] ?? inv.entryStatus : t.teams.status[inv.status]}
                {inv.status === 'sent' && <> · {t.teams.expires} {formatDateTime(inv.expiresAt)}</>}
              </span>
              {inv.status === 'sent' && (
                <div className="row">
                  {inv.outgoing ? (
                    <button type="button" className="button button--sm" disabled={busy} onClick={() => respond(inv.id, 'revoke')}>{t.teams.revoke}</button>
                  ) : (
                    <>
                      <button type="button" className="button button--primary button--sm" disabled={busy || !canRegister || Boolean(d.myEntry)} onClick={() => respond(inv.id, 'accept')}>{t.teams.accept}</button>
                      <button type="button" className="button button--sm" disabled={busy} onClick={() => respond(inv.id, 'decline')}>{t.teams.decline}</button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          {canRegister && !d.myEntry && (
            <>
              <h3>{t.pairReg.registerWithPartner}</h3>
              <p className="small muted">{t.pairReg.consentHint}</p>
              <InvitationPlayerSearch actionLabel={(hasAccount) => (hasAccount ? t.teams.invite : t.teams.register)}
                excluded={me.player ? [me.player.id] : []} disabled={busy}
                onPick={(partnerId, hasAccount) => void run(() => api(hasAccount ? path : `/tournaments/${d.id}/pair-entries`, { method: 'POST', json: { partnerId } }))} />
            </>
          )}
          {d.myEntry && <p className="note note--ok">{d.myEntry.name} · {t.t.entryStatus[d.myEntry.status] ?? d.myEntry.status}</p>}
          {!canRegister && <p className="note">{open ? t.t.noWaitlist : t.t.closed}</p>}
          {error && <p className="note note--error" role="alert">{error}</p>}
        </div>
      )}
    </Async>
  )
}

export function TeamRegistration({ d, reload }: { d: TournamentDetail; reload: () => void }) {
  const { me } = useSession()
  const mine = useApi<Mine>('/teams/my')
  const [selected, setSelected] = useState<number | ''>('')
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  useRoom(me.user ? `user:${me.user.id}` : null, (type) => { if (type === 'team.roster_changed') mine.reload() })
  const { busy, error, run } = useRegistrationAction(() => { mine.reload(); reload() })
  const teams = mine.data?.teams.filter((team) => team.kind === 'team' && team.isCaptain) ?? []
  const team = teams.find((candidate) => candidate.id === selected)
  const tournamentMin = Math.max(2, d.lineupSlots ?? 3)
  const needed = Math.max(tournamentMin, team?.minSize ?? 0)
  const genders = d.lineupGenders ?? []
  const meetsLineup = team && (['m', 'f'] as const).every((gender) => (
    team.members.filter((member) => member.gender === gender).length >= genders.filter((slot) => slot === gender).length
  ))
  const canRegister = registrationIsOpen(d) && (d.free > 0 || d.settings?.waitlist !== false)
  return (
    <Async state={mine}>
      {() => (
        <div className="stack">
          {teams.length > 0 && (
            <Field label={t.pairReg.selectTeam}>
              <select value={selected} onChange={(e) => { setSelected(e.target.value ? Number(e.target.value) : ''); setCreating(false) }}>
                <option value="">{t.pairReg.selectTeam}</option>
                {teams.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </Field>
          )}
          {canRegister && !d.myEntry && (
            <button type="button" className="button" onClick={() => { setCreating(!creating); setSelected('') }}>{t.pairReg.createTeam}</button>
          )}
          {creating && canRegister && (
            <form className="stack" onSubmit={(e) => {
              e.preventDefault()
              void run(async () => {
                const created = await api<Team>('/teams', { method: 'POST', json: { kind: 'team', name, minSize: tournamentMin } })
                setSelected(created.id)
                setCreating(false)
                setName('')
              })
            }}>
              <Field label={t.teams.name}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
              <button className="button button--primary" disabled={busy || name.trim().length < 2}>{t.teams.create}</button>
            </form>
          )}
          {team && (
            <>
              <h3>{t.teams.members} · {t.teams.incomplete(team.members.length, needed)}</h3>
              <ul className="stack">
                {team.members.map((member) => <li key={member.id}>{member.name} · {t.teams.status.accepted}</li>)}
                {team.invitations.filter((inv) => inv.status !== 'accepted').map((inv) => (
                  <li key={inv.id}>{inv.name} · {t.teams.status[inv.status === 'sent' && Date.parse(inv.expiresAt) <= Date.now() ? 'expired' : inv.status]}</li>
                ))}
              </ul>
              {canRegister && !d.myEntry && team.members.length < team.maxSize && <InviteSearch team={team} onDone={mine.reload} accountOnly />}
              {team.members.length >= needed && !meetsLineup && <p className="note">{t.errors['entry.team_lineup_gender']}</p>}
              <button type="button" className="button button--primary" disabled={busy || !canRegister || Boolean(d.myEntry) || team.members.length < needed || !meetsLineup}
                onClick={() => void run(() => api(`/tournaments/${d.id}/team-entries`, { method: 'POST', json: { teamId: team.id } }))}>{t.teams.register}</button>
            </>
          )}
          {error && <p className="note note--error" role="alert">{error}</p>}
        </div>
      )}
    </Async>
  )
}
