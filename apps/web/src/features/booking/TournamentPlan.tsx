import type { HallPlanData } from '../../api/types.ts'
import { useApi } from '../../app/hooks.ts'
import { t } from '../../i18n/index.ts'
import { Async } from '../../ui/kit.tsx'
import { HallPlan } from './HallPlan.tsx'
import type { PlanTable, TableState } from './HallPlan.tsx'

type TableMatch = { id: number; match: { status: string; home?: { name: string } | null; away?: { name: string } | null } | null }
type PlanData = { plan: HallPlanData; tables: PlanTable[] }

const short = (name?: string) => name?.split(' ')[0] ?? '—'

/** Hall plan in `tournament` mode: who plays where, coloured by match state (tables screen, live page). */
export function TournamentPlan({ tournamentId, tables, showStatus = false }: { tournamentId: number; tables: TableMatch[]; showStatus?: boolean }) {
  const state = useApi<PlanData>(`/tournaments/${tournamentId}/plan`)
  const byId = new Map(tables.map((x) => [x.id, x.match]))
  const tableState = (id: number): TableState => {
    const m = byId.get(id)
    if (!m) return 'free'
    return m.status === 'playing' ? 'playing' : m.status === 'called' ? 'called' : 'partly'
  }
  const caption = (id: number) => {
    const m = byId.get(id)
    return m ? `${short(m.home?.name)} – ${short(m.away?.name)}` : undefined
  }
  const render = (data: PlanData) => data.tables.length > 0
    ? <HallPlan plan={data.plan} tables={data.tables} mode="tournament" state={tableState} caption={caption} />
    : showStatus ? <p className="empty">{t.live.noPlan}</p> : null

  return showStatus ? <Async state={state}>{render}</Async> : state.data && render(state.data)
}
