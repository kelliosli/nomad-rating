import { t } from '../../i18n/index.ts'

export type NotificationItem = { id: number; type: string; data: Record<string, unknown>; urgent: boolean; read: boolean; createdAt: string }

export type NotifySettings = {
  types: { type: string; defaults: string[]; mandatoryInTournament: boolean }[]
  channels: string[]
  prefs: { type: string; channel: string; enabled: boolean }[]
  push: { enabled: boolean; publicKey: string | null; devices: number }
  telegram: { enabled: boolean; bot: string | null; max: number; accounts: { chatId: string; username: string | null; stopped: boolean; blocked: boolean }[] }
  subscriptions: { id: number; kind: 'club' | 'rating'; clubId: number | null; club: string | null }[]
}

const s = (v: unknown) => (v == null ? '' : String(v))

/** Short line for the inbox: the type plus the most useful detail. */
export function describe(n: NotificationItem): { title: string; text: string; link: string | null } {
  const d = n.data
  const title = s(d.tournamentTitle || d.title)
  const link = d.slug ? `/t/${s(d.slug)}` : null
  switch (n.type) {
    case 'match_call':
      return { title: `${t.notif.types.match_call}${d.table ? ` · ${t.rating2.table.toLowerCase()} ${s(d.table)}` : ''}`, text: [title, d.opponent && `${t.rating2.opponent}: ${s(d.opponent)}`].filter(Boolean).join(' · '), link }
    case 'tournament_results':
      return { title: `${t.notif.types.tournament_results}: ${title}`, text: `${t.t.place}: ${s(d.place) || '—'}${d.delta != null ? ` · ${Number(d.delta) > 0 ? '+' : ''}${s(d.delta)}` : ''}`, link }
    case 'tournament_reminder':
      return { title: `${title}`, text: `${s(d.hours)} ${t.common.hoursShort} · ${s(d.startsAtText)}`, link }
    case 'match_table_changed':
      return { title: `${t.notif.types.match_table_changed}: ${t.rating2.table.toLowerCase()} ${s(d.table)}`, text: title, link }
    case 'team_invitation':
    case 'team_invitation_answer': {
      if (!d.pairInvitationId) return { title: t.notif.types[n.type] ?? n.type, text: title, link: '/me/teams' }
      return {
        title: n.type === 'team_invitation' ? t.pairReg.incoming : (t.notif.types.team_invitation_answer ?? n.type),
        text: [title, d.categoryName !== title && s(d.categoryName), s(d.sender),
          d.entryStatus ? t.t.entryStatus[s(d.entryStatus)] : t.teams.status[s(d.status)]].filter(Boolean).join(' · '),
        link: link ? link + '?cat=main&view=public&register=1' : null,
      }
    }
    case 'registration_confirmed':
      if (d.pairName) return {
        title: d.entryStatus === 'waitlist' ? t.pairReg.waitlistedByPartner : t.pairReg.registeredByPartner,
        text: [title, s(d.pairName)].filter(Boolean).join(' · '),
        link: link ? link + '?cat=main&view=public' : null,
      }
      return { title: `${t.notif.types.registration_confirmed}: ${title}`, text: s(d.address), link }
    case 'telegram_linked':
    case 'telegram_moved':
      return { title: t.notif.types[n.type] ?? n.type, text: [d.username && `@${s(d.username)}`, s(d.to)].filter(Boolean).join(' → '), link: '/notifications' }
    case 'dispute_update':
      return { title: t.notif.types.dispute_update ?? '', text: s(d.resolution) || s(d.status), link: null }
    default:
      return { title: t.notif.types[n.type] ?? n.type, text: [title, s(d.division), s(d.club), s(d.startsAtText)].filter(Boolean).join(' · '), link }
  }
}
