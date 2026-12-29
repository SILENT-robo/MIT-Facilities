import { listMachines } from '../lib/api.js';
import { useLiveQuery } from '../hooks/useLiveQuery.js';
import { useNow } from '../hooks/useNow.js';
import MachinePlate from '../components/MachinePlate.jsx';
import Notice from '../components/Notice.jsx';
import { isDown } from '../components/slots.js';
import './HomePage.css';

const ENTRIES = [
  { path: 'student', title: 'I need a part made', body: 'Pick a machine, describe the job and follow it from review to pickup.', cta: 'Open the student page' },
  { path: 'incharge', title: 'I run the workshop', body: 'Review requests, schedule machine time and assign operators.', cta: 'Open the in-charge page' },
  { path: 'operator', title: 'I operate a machine', body: 'See your scheduled jobs, start and finish them, and flag machine problems.', cta: 'Open the operator page' },
];

export default function HomePage() {
  const { data: machines, loading, error } = useLiveQuery(listMachines, ['machines']);
  const now = useNow(60_000);
  const live = (machines || []).filter((m) => m.active !== false);
  const groups = groupBy(live, (m) => m.category || 'Other');
  const open = live.filter((m) => m.status === 'available').length;
  const down = live.filter(isDown).length;

  return (
    <>
      <section className="home-hero">
        <h1>Book time on a workshop machine</h1>
        <p>Send a job to the MIT Workshop machine shop, get it reviewed by the in-charge and cut by an operator. Everyone sees the same request as it moves along.</p>
        <div className="home-entries">
          {ENTRIES.map((e) => (
            <a key={e.path} className="home-entry" href={`#/${e.path}`}>
              <h2>{e.title}</h2>
              <p>{e.body}</p>
              <span className="home-entry-cta">{e.cta}</span>
            </a>
          ))}
        </div>
      </section>

      <section aria-labelledby="floor">
        <div className="section-head">
          <div>
            <h2 id="floor">On the shop floor now</h2>
            <p>{loading ? 'Checking machines' : machines ? `${open} of ${live.length} machines are free${down ? ` and ${down} ${down === 1 ? 'is' : 'are'} down` : ''}. Status updates live.` : 'The machine list could not be loaded.'}</p>
          </div>
        </div>
        {error && (
          <Notice kind="error">
            {machines ? 'Could not refresh the machines just now, so this may be out of date.' : 'Could not load the machines. Check your connection. This page tries again every minute.'}
          </Notice>
        )}
        {machines && !live.length && (
          <div className="empty"><h3>No machines listed yet</h3><p>Machines appear here once the workshop in-charge adds them.</p></div>
        )}
        {Object.entries(groups).map(([cat, list]) => (
          <div key={cat} className="home-group">
            <h3>{cat}</h3>
            <div className="plate-grid">
              {list.map((m) => <MachinePlate key={m.id} machine={m} now={now} />)}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

function groupBy(list, fn) {
  return list.reduce((acc, x) => { (acc[fn(x)] ||= []).push(x); return acc; }, {});
}
