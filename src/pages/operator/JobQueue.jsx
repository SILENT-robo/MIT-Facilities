import { todayISO } from '../../lib/format.js';
import JobCard from './JobCard.jsx';
import { istDay, nextDay } from './time.js';

/** Scheduled jobs grouped Today / Tomorrow / Later, soonest first. */
export default function JobQueue({ jobs, now, busyId, machineOf, onStart, onNoShow }) {
  if (!jobs.length) {
    return (
      <div className="empty">
        <h3>No jobs scheduled for you</h3>
        <p>New jobs appear here as soon as the in-charge assigns them. You do not need to refresh the page.</p>
      </div>
    );
  }

  const today = todayISO();
  const tomorrow = nextDay(today);
  const sorted = [...jobs].sort((a, b) => timeOf(a) - timeOf(b));
  const groups = [
    { key: 'today', label: 'Today', list: [] },
    { key: 'tomorrow', label: 'Tomorrow', list: [] },
    { key: 'later', label: 'Later', list: [] },
  ];
  for (const job of sorted) {
    const day = job.scheduled_start ? istDay(job.scheduled_start) : null;
    // Anything from an earlier day that was never started stays in Today, flagged as late.
    if (day && day <= today) groups[0].list.push(job);
    else if (day === tomorrow) groups[1].list.push(job);
    else groups[2].list.push(job);
  }

  return groups.filter((g) => g.list.length).map((g) => (
    <section key={g.key} className="op-day" aria-labelledby={`op-day-${g.key}`}>
      <h3 className="op-day-head" id={`op-day-${g.key}`}>
        {g.label} <span className="count">{g.list.length}</span>
      </h3>
      {g.list.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          variant="next"
          now={now}
          showDate={g.key === 'later' || (g.key === 'today' && istDay(job.scheduled_start) !== today)}
          machine={machineOf(job)}
          busy={busyId === job.id}
          locked={Boolean(busyId)}
          onStart={onStart}
          onNoShow={onNoShow}
        />
      ))}
    </section>
  ));
}

const timeOf = (j) => (j.scheduled_start ? new Date(j.scheduled_start).getTime() : Infinity);
