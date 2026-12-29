import { OpenRequests, Rejections } from '../../components/ProjectCard.jsx';
import { projectStatus } from '../../lib/projects.js';
import '../../components/ProjectCard.css';

/** What else is going on in the request's project, so the guide can decide without looking it up. */
export default function ProjectContext({ r, project: p, rules }) {
  if (!r.project_id) return null;
  if (!p) return r.project ? <p className="fa-sub">Project: {r.project.title}</p> : null;
  const others = p.open_requests.filter((x) => x.id !== r.id);
  return (
    <section className="fa-project" aria-label={`Project ${p.title}`}>
      <p className="fa-project-top">
        <strong>Project: {p.title}</strong>
        <span className={`lamp tone-${projectStatus(p, true).tone}`}>{projectStatus(p, true).label}</span>
      </p>
      <p className="fa-sub">{Number(p.hours_this_week)} of {Number(rules.weekly_hours)} hours booked this week.</p>
      <h4>Other open requests</h4>
      {others.length ? <OpenRequests list={others} /> : <p className="pj-none">None.</p>}
      {p.rejections.length > 0 && (
        <>
          <h4>Earlier rejections</h4>
          <Rejections list={p.rejections} forGuide />
        </>
      )}
    </section>
  );
}
