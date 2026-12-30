import Notice from './Notice.jsx';
import { slotLabel } from './slots.js';
import { fmtDate, REQUEST_STATUS } from '../lib/format.js';
import { isPaused, machinesInUse, memberName, projectStatus } from '../lib/projects.js';
import './ProjectCard.css';

/**
 * One project with its team, limits and requests. Used by the student and the guide.
 * onRemove(member): shows a Remove or Withdraw button on everyone except the student who started it.
 * isRoom(machineId): whether a request is for a room, which does not count towards the machine limit.
 * notice: anything urgent, above the details. children: buttons at the foot.
 */
export default function ProjectCard({ p, rules, forGuide = false, isRoom = () => false, onRemove, notice, children }) {
  const status = projectStatus(p, forGuide);
  const closed = p.status === 'closed';
  return (
    <article className={`job pj tone-${status.tone}`} id={`project-${p.id}`} tabIndex={-1} aria-labelledby={`pj-h-${p.id}`}>
      <div className="pj-body">
        <div className="pj-top">
          <h3 className="job-title" id={`pj-h-${p.id}`}>{p.title}</h3>
          <span className={`lamp tone-${status.tone}`}>{status.label}</span>
        </div>
        <div className="job-meta">
          {!forGuide && !p.needs_guide && <span>Guide {p.guide_name || p.guide_email || 'not known'}</span>}
          <span>{p.deadline ? `Deadline ${fmtDate(p.deadline)}` : 'No deadline'}</span>
          <span>Started {fmtDate(p.created_at)}</span>
        </div>
        {notice}
        {!closed && isPaused(p.paused_until) && (
          <Notice kind="info">New requests on this project are paused until {fmtDate(p.paused_until)} because of missed slots. Slots that are already booked still stand.</Notice>
        )}
        {p.description && <p className="pj-text">{p.description}</p>}
        {p.guide_note && <p className="job-note"><strong>{p.status === 'pending' ? 'Earlier guide\'s note:' : 'Guide\'s note:'}</strong> {p.guide_note}</p>}

        <dl className="pj-facts">
          {!closed && <div><dt>Machines with open requests</dt><dd>{machinesInUse(p, isRoom)} of {rules.max_open_machines}</dd></div>}
          {!closed && <div><dt>Hours booked this week</dt><dd>{Number(p.hours_this_week)} of {Number(rules.weekly_hours)}</dd></div>}
          <div><dt>Hours booked in total</dt><dd>{Number(p.hours_total)}</dd></div>
          {p.no_shows > 0 && <div><dt>Missed slots</dt><dd>{p.no_shows}</dd></div>}
        </dl>

        <div className="pj-lists">
          <section>
            <h4>Team</h4>
            <ul className="pj-list">
              {p.members.map((m) => (
                <li key={m.id}>
                  <span>{memberName(m)}{m.full_name && m.reg_no ? `, ${m.reg_no}` : ''}{m.status === 'invited' ? <small> Invited, has not answered yet</small> : null}{m.is_me ? ' (you)' : ''}{m.is_creator ? <small> started the project</small> : null}</span>
                  {onRemove && !closed && !m.is_creator && !m.is_me && (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => onRemove(m)} aria-label={m.status === 'invited' ? `Withdraw the invitation for ${memberName(m)}` : `Remove ${memberName(m)}`}>{m.status === 'invited' ? 'Withdraw' : 'Remove'}</button>
                  )}
                </li>
              ))}
            </ul>
          </section>
          {!closed && (
            <section>
              <h4>Open requests</h4>
              {p.open_requests.length === 0 ? <p className="pj-none">None right now.</p> : <OpenRequests list={p.open_requests} />}
            </section>
          )}
        </div>
        {p.rejections.length > 0 && (
          <details className="pj-more">
            <summary>Earlier rejections ({p.rejections.length})</summary>
            <Rejections list={p.rejections} forGuide={forGuide} />
          </details>
        )}
      </div>
      {children && <div className="job-actions pj-actions">{children}</div>}
    </article>
  );
}

export function OpenRequests({ list }) {
  return (
    <ul className="pj-list">
      {list.map((r) => (
        <li key={r.id}>
          <span>
            <span className="job-ref">{r.ref_code}</span> {r.title}, {r.machine_code} {r.machine_name}
            <small> {REQUEST_STATUS[r.status]?.label || r.status}{r.student_name ? `, sent by ${r.student_name}` : ''}
              {r.scheduled_start && ['scheduled', 'in_progress'].includes(r.status) ? `, ${slotLabel(r.scheduled_start, r.scheduled_end)}` : ''}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Rejections({ list, forGuide }) {
  return (
    <ul className="pj-list">
      {list.map((r) => (
        <li key={r.ref_code}>
          <span>
            <span className="job-ref">{r.ref_code}</span> {r.title}
            <small> Rejected by {r.by === 'incharge' ? 'the in-charge' : r.other_project ? 'their guide' : forGuide ? 'you or an earlier guide' : 'the guide'}{r.other_project ? ' on another project' : ''} on {fmtDate(r.at)}{r.note ? `: ${r.note}` : ''}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}
