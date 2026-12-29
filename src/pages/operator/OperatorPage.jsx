import { useCallback, useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import { TwoStepGate, TwoStepSettings } from '../../components/TwoStep.jsx';
import Notice from '../../components/Notice.jsx';
import { useNow } from '../../hooks/useNow.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { listRecentlyFinished, listRequests, listMachines, listMachineOperators, operatorUpdateJob, setMachineStatus, markNoShow } from '../../lib/api.js';
import { MACHINE_STATUS } from '../../lib/format.js';
import JobCard from './JobCard.jsx';
import JobQueue from './JobQueue.jsx';
import MyMachines from './MyMachines.jsx';
import DoneList from './DoneList.jsx';
import CompleteDialog from './CompleteDialog.jsx';
import MachineStatusDialog from './MachineStatusDialog.jsx';
import StopDialog from './StopDialog.jsx';
import NoShowDialog from './NoShowDialog.jsx';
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
      {(p) => <TwoStepGate key={p.id}><OperatorDesk profile={p} /></TwoStepGate>}
    </RoleGate>
  );
}

const DONE_SHOWN = 10;
async function loadJobs(operatorId) {
  const [active, finished] = await Promise.all([
    listRequests({ operatorId, statuses: ['scheduled', 'in_progress'] }),
    listRecentlyFinished({ operatorId, statuses: ['completed'], limit: DONE_SHOWN }),
  ]);
  return [...active, ...finished];
}

function OperatorDesk({ profile }) {
  const now = useNow(30000);
  const [msg, setMsg] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [reporting, setReporting] = useState(null);
  const [stopping, setStopping] = useState(null);
  const [noShowing, setNoShowing] = useState(null);

  const jobsQ = useLiveQuery(
    () => loadJobs(profile.id),
    [{ table: 'requests', filter: `operator_id=eq.${profile.id}` }],
    [profile.id],
  );
  const machinesQ = useLiveQuery(
    async () => {
      const [machines, links] = await Promise.all([listMachines(), listMachineOperators()]);
      const mine = new Set(links.filter((l) => l.operator_id === profile.id).map((l) => l.machine_id));
      return { all: machines, mine: machines.filter((m) => mine.has(m.id)) };
    },
    ['machines', 'machine_operators'],
    [profile.id],
  );

  const jobs = jobsQ.data || [];
  // A job can be on a machine this operator is not assigned to, so look in the full list.
  const machineOf = (job) => machinesQ.data?.all.find((m) => m.id === job.machine_id);
  const running = jobs
    .filter((j) => j.status === 'in_progress')
    .sort((a, b) => new Date(a.started_at || 0) - new Date(b.started_at || 0));
  const upNext = jobs.filter((j) => j.status === 'scheduled');
  const done = jobs
    .filter((j) => j.status === 'completed')
    .sort((a, b) => new Date(b.completed_at || 0) - new Date(a.completed_at || 0))
    .slice(0, DONE_SHOWN);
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

  // The dialogs below show the error themselves if one of these fails.
  async function noShow(job, note) {
    await markNoShow(job.id, note || 'Student did not come for the slot.');
    setNoShowing(null);
    setMsg({ kind: 'success', text: `${job.ref_code} marked as a no-show. The student and their faculty guide have been told.` });
    await jobsQ.reload();
  }

  async function stopJob(job, note) {
    await operatorUpdateJob(job.id, 'stop', note);
    setStopping(null);
    setMsg({ kind: 'success', text: `${job.ref_code} stopped. It went back to the in-charge for a new slot, and the student can see your note.` });
    await Promise.all([jobsQ.reload(), machinesQ.reload()]);
  }

  async function completeJob(job, note) {
    await operatorUpdateJob(job.id, 'complete', note);
    setCompleting(null);
    setMsg({ kind: 'success', text: `${job.ref_code} marked complete. The student can see it is ready.` });
    await Promise.all([jobsQ.reload(), machinesQ.reload()]);
  }

  async function reportStatus(machine, status, note, until) {
    const row = await setMachineStatus(machine.id, status, note, until);
    setReporting(null);
    setMsg({ kind: 'success', text: `${machine.code} is now shown as ${MACHINE_STATUS[row?.status || status].label.toLowerCase()}.` });
    await Promise.all([jobsQ.reload(), machinesQ.reload()]);
  }

  const closeComplete = useCallback(() => setCompleting(null), []);
  const closeReport = useCallback(() => setReporting(null), []);
  const closeStop = useCallback(() => setStopping(null), []);
  const closeNoShow = useCallback(() => setNoShowing(null), []);

  const firstName = (profile.full_name || '').split(' ')[0];

  return (
    <div className="op-page">
      <div className="page-intro op-intro">
        <h1>{firstName ? `Your jobs, ${firstName}` : 'Your jobs'}</h1>
        <p>{!jobsQ.data && jobsQ.error ? 'Your jobs could not be loaded.' : summary(jobsQ.loading, running.length, upNext.length, lateCount)}</p>
      </div>

      {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}
      {jobsQ.error && <Notice kind="error">{jobsQ.data ? `Could not refresh your jobs just now, so this may be out of date: ${jobsQ.error}` : `Could not load your jobs: ${jobsQ.error}`}</Notice>}

      {(running.length > 0 || jobsQ.loading) && (
        <section className="op-section op-running" aria-labelledby="op-running">
          <div className="section-head">
            <div>
              <h2 id="op-running">Running now</h2>
              <p>Mark a job complete once the part is finished and off the machine. If it cannot be finished, stop it.</p>
            </div>
          </div>
          {jobsQ.loading
            ? <p className="loading">Loading your jobs</p>
            : running.map((job) => (
              <JobCard key={job.id} job={job} variant="running" now={now} locked={Boolean(busyId)} onComplete={setCompleting} onStop={setStopping} />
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
        {jobsQ.data && (
          <JobQueue jobs={upNext} now={now} busyId={busyId} machineOf={machineOf} onStart={startJob} onNoShow={setNoShowing} />
        )}
      </section>

      <section className="op-section" aria-labelledby="op-machines">
        <div className="section-head">
          <div>
            <h2 id="op-machines">My machines</h2>
            <p>Report a machine as under maintenance or out of service so no one is scheduled on it.</p>
          </div>
        </div>
        {machinesQ.error && <Notice kind="error">{machinesQ.data ? `Could not refresh your machines just now: ${machinesQ.error}` : `Could not load your machines: ${machinesQ.error}`}</Notice>}
        {machinesQ.loading
          ? <p className="loading">Loading your machines</p>
          : machinesQ.data && <MyMachines machines={machinesQ.data.mine} onReport={setReporting} />}
      </section>

      <section className="op-section" aria-labelledby="op-done">
        <div className="section-head">
          <div>
            <h2 id="op-done">Done recently</h2>
            <p>The last 10 jobs you marked complete.</p>
          </div>
        </div>
        {jobsQ.data && <DoneList jobs={done} />}
      </section>

      <TwoStepSettings heading="Your sign-in" />

      {stopping && <StopDialog job={stopping} onClose={closeStop} onConfirm={stopJob} />}
      {noShowing && <NoShowDialog job={noShowing} onClose={closeNoShow} onConfirm={noShow} />}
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
