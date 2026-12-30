import FileLink from '../../components/FileLink.jsx';
import { requestProfile } from '../../lib/requestProfiles.js';

/** The facts an operator needs at the machine, as a label and value list. */
export default function JobDetails({ job }) {
  const s = job.student;
  const prof = requestProfile(job.machine);
  const rows = [
    ['Student', s ? [s.full_name || s.email, s.reg_no && `reg. no. ${s.reg_no}`].filter(Boolean).join(', ') : null],
    [prof.purposeLabel, job.purpose],
    ...(prof.detail ? [[prof.detail.label, job.material]] : []),
    [prof.quantity.label, job.quantity],
    ['File', job.file_url ? <FileLink r={job} /> : null],
    ['Faculty guide', job.guide?.full_name || job.faculty_guide],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  return (
    <>
      <dl className="op-details">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {job.incharge_note && (
        <p className="job-note"><strong>Note from the in-charge:</strong> {job.incharge_note}</p>
      )}
    </>
  );
}
