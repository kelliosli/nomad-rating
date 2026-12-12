import { sql } from 'kysely'

function shortName(player: string) {
  return sql<string>`concat_ws(' ', ${sql.ref(`${player}.last_name`)},
    upper(nullif(left(btrim(${sql.ref(`${player}.first_name`)}), 1), '')) || '.')`
}

export function tournamentPairMembers() {
  return sql<{ id: number; name: string; label: string }[] | null>`case when tm.kind = 'pair' then (
    select json_agg(json_build_object('id', member.id, 'name', member.last_name || ' ' || member.first_name, 'label', ${shortName('member')}) order by slot.ordinal)
    from unnest(e.roster) with ordinality as slot(player_id, ordinal)
    join players member on member.id = slot.player_id
  ) end`
}

/** Resolve a pair from the category entry snapshot, which can differ from a saved team roster. */
export function tournamentEntryName(entry = 'e', player = 'p', team = 'tm') {
  return sql<string>`case when ${sql.ref(`${team}.kind`)} = 'pair' then coalesce(
    nullif((select string_agg(${shortName('member')}, '/ ' order by slot.ordinal)
      from unnest(${sql.ref(`${entry}.roster`)}) with ordinality as slot(player_id, ordinal)
      join players member on member.id = slot.player_id), ''),
    ${shortName(player)}
  ) else coalesce(${sql.ref(`${team}.name`)}, ${sql.ref(`${player}.last_name`)} || ' ' || ${sql.ref(`${player}.first_name`)}) end`
}
