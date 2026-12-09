import { listMyClassGroups } from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';

/** The student's published project groups and teammates. Hidden when there are none. */
export default function MyGroups({ profileId }) {
  const { data } = useLiveQuery(listMyClassGroups, ['class_groupings', 'class_group_members'], [profileId]);
  if (!data?.length) return null;

  const groupings = new Map();
  for (const row of data) {
    if (!groupings.has(row.grouping_id)) groupings.set(row.grouping_id, { ...row, members: [] });
    groupings.get(row.grouping_id).members.push(row);
  }

  return (
    <section className="panel st-groups" aria-labelledby="st-groups-h">
      <h2 id="st-groups-h">Your project {groupings.size === 1 ? 'group' : 'groups'}</h2>
      {[...groupings.values()].map((g) => (
        <div key={g.grouping_id} className="st-group">
          <p><strong>Group {g.group_no}</strong> in {g.title}{g.faculty_name ? `, set by ${g.faculty_name}` : ''}.</p>
          <ul>
            {g.members.map((m) => (
              <li key={m.member_email || m.member_name}>
                {m.member_name || m.member_email}{m.member_reg_no ? `, ${m.member_reg_no}` : ''}{m.is_me ? ' (you)' : ''}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
