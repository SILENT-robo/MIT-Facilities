import { useCallback, useEffect, useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import Notice from '../../components/Notice.jsx';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { listRequests, listMachines, listMachineOperators, operatorUpdateJob, setMachineStatus, markNoShow } from '../../lib/api.js';
import { MACHINE_STATUS } from '../../lib/format.js';
import JobCard from './JobCard.jsx';
import JobQueue from './JobQueue.jsx';
import MyMachines from './MyMachines.jsx';
import DoneList from './DoneList.jsx';
import CompleteDialog from './CompleteDialog.jsx';
import MachineStatusDialog from './MachineStatusDialog.jsx';
import './OperatorPage.css';

export default function OperatorPage({ session, profile }) {
  return (
    <RoleGate
      session={session}
      profile={profile}
      roles={['operator']}
      heading="Machine operator sign in"
      intro="See the jobs the workshop in-charge has scheduled on your machines, start and finish them, and report machine problems. Operator accounts are set up by the in-charge."
    >
      {(p) => <OperatorDesk profile={p} />}
    </RoleGate>
  );
}

const JOB_STATUSES = ['scheduled', 'in_progress', 'completed'];

function OperatorDesk({ profile }) {
  const now = useNow(30000);
  const [msg, setMsg] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [reporting, setReporting] = useState(null);

  const jobsQ = useLiveQuery(
    () => listRequests({ operatorId: profile.id, statuses: JOB_STATUSES }),
    ['requests'],
    [profile.id],
  );
  const machinesQ = useLiveQuery(
    async () => {
      const [machines, links] = await Promise.all([listMachines(), listMachineOperators()]);
      const mine = new Set(links.filter((l) => l.operator_id === profile.id).map((l) => l.machine_id));
      return machines.filter((m) => mine.has(m.id));
    },
    ['machines', 'machine_operators'],
    [profile.id],
  );

  const jobs = jobsQ.data || [];
  const running = jobs
    .filter((j) => j.status === 'in_progress')
    .sort((a, b) => new Date(a.started_at || 0) - new Date(b.started_at || 0));
  const upNext = jobs.filter((j) => j.status === 'scheduled');
  const done = jobs
    .filter((j) => j.status === 'completed')
    .sort((a, b) => new Date(b.completed_at || 0) - new Date(a.completed_at || 0))
    .slice(0, 10);
  const lateCount = upNext.filter((j) => j.scheduled_start && new Date(j.scheduled_start) <= now).length;

  async function startJob(job) {
    setBusyId(job.id); setMsg(null);
    try {
      await operatorUpdateJob(job.id, 'start');
      setMsg({ kind: 'success', text: `${job.ref_code} started. It is now under Running now.` });
      await Promise.all([jobsQ.reload(), machinesQ.reload()]);
    } catch (e) {
      setMsg({ kind: 'error', text: `Could not start ${job.ref_code}: ${e.message}` });
    } finally { setBusyId(null); }
  }

  async function noShow(job) {
    setBusyId(job.id); setMsg(null);
    try {
      await markNoShow(job.id, 'Student did not come for the slot.');
      setMsg({ kind: 'success', text: `${job.ref_code} marked as a no-show. The student and their faculty guide have been told.` });
      await jobsQ.reload();
    } catch (e) {
      setMsg({ kind: 'error', text: `Could not mark ${job.ref_code} as a no-show: ${e.message}` });
    } finally { setBusyId(null); }
  }

  async function completeJob(job, note) {
    await operatorUpdateJob(job.id, 'complete', note);
    setCompleting(null);
    setMsg({ kind: 'success', text: `${job.ref_code} marked complete. The student can see it is ready.` });
    await Promise.all([jobsQ.reload(), machinesQ.reload()]);
  }

  async function reportStatus(machine, status, note) {
    await setMachineStatus(machine.id, status, note);
    setReporting(null);
    setMsg({ kind: 'success', text: `${machine.code} is now shown as ${MACHINE_STATUS[status].label.toLowerCase()}.` });
    await machinesQ.reload();
  }

  const closeComplete = useCallback(() => setCompleting(null), []);
  const closeReport = useCallback(() => setReporting(null), []);

  const firstName = (profile.full_name || '').split(' ')[0];

  return (
    <div className="op-page">
      <div className="page-intro op-intro">
        <h1>{firstName ? `Your jobs, ${firstName}` : 'Your jobs'}</h1>
        <p>{summary(jobsQ.loading, running.length, upNext.length, lateCount)}</p>
      </div>

      {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}
      {jobsQ.error && <Notice kind="error">Could not load your jobs: {jobsQ.error}</Notice>}

      {(running.length > 0 || jobsQ.loading) && (
        <section className="op-section op-running" aria-labelledby="op-running">
          <div className="section-head">
            <div>
              <h2 id="op-running">Running now</h2>
              <p>Mark a job complete once the part is finished and off the machine.</p>
            </div>
          </div>
          {jobsQ.loading
            ? <p className="loading">Loading your jobs</p>
            : running.map((job) => (
              <JobCard key={job.id} job={job} variant="running" now={now} onComplete={setCompleting} />
            ))}
        </section>
      )}

      <section className="op-section" aria-labelledby="op-next">
        <div className="section-head">
          <div>
            <h2 id="op-next">Up next</h2>
            <p>Jobs the in-charge has scheduled for you, soonest first. This list updates on its own.</p>
          </div>
        </div>
        {!jobsQ.loading && (
          <JobQueue jobs={upNext} now={now} busyId={busyId} onStart={startJob} onNoShow={noShow} />
        )}
      </section>

      <section className="op-section" aria-labelledby="op-machines">
        <div className="section-head">
          <div>
            <h2 id="op-machines">My machines</h2>
            <p>Report a machine as under maintenance or out of service so no one is scheduled on it.</p>
          </div>
        </div>
        {machinesQ.error && <Notice kind="error">Could not load your machines: {machinesQ.error}</Notice>}
        {machinesQ.loading
          ? <p className="loading">Loading your machines</p>
          : <MyMachines machines={machinesQ.data || []} onReport={setReporting} />}
      </section>

      <section className="op-section" aria-labelledby="op-done">
        <div className="section-head">
          <div>
            <h2 id="op-done">Done recently</h2>
            <p>The last 10 jobs you marked complete.</p>
          </div>
        </div>
        {!jobsQ.loading && <DoneList jobs={done} />}
      </section>

      {completing && <CompleteDialog job={completing} onClose={closeComplete} onConfirm={completeJob} />}
      {reporting && <MachineStatusDialog machine={reporting} onClose={closeReport} onConfirm={reportStatus} />}
    </div>
  );
}

function summary(loading, running, next, late) {
  if (loading) return 'Loading your jobs.';
  const parts = [];
  parts.push(running ? `${running} ${running === 1 ? 'job is' : 'jobs are'} running` : 'Nothing is running');
  parts.push(next ? `${next} ${next === 1 ? 'job is' : 'jobs are'} waiting to start` : 'no jobs are waiting');
  let s = `${parts.join(' and ')}.`;
  if (late) s += ` ${late} ${late === 1 ? 'is' : 'are'} past the start time.`;
  return s;
}

/** Current time, refreshed on an interval so late flags and run times stay current. */
function useNow(ms) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
