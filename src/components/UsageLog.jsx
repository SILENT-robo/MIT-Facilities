import { useEffect, useMemo, useRef, useState } from 'react';
import StatusLamp from './StatusLamp.jsx';
import Notice from './Notice.jsx';
import { fmtDate, fmtTime, REQUEST_STATUS, todayISO } from '../lib/format.js';
import { downloadWorkbook } from '../lib/excel.js';

// A booking is any request that was given a machine slot.
const BOOKED = ['scheduled', 'in_progress', 'completed', 'no_show'];
const tz = 'Asia/Kolkata';
const istDate = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: tz });
const hoursBetween = (a, b) => (a && b ? Math.max(0, (new Date(b) - new Date(a)) / 3.6e6) : 0);
const round1 = (n) => Math.round(n * 10) / 10;
function shift(date, days) {
  const d = new Date(`${date}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + days);
  return istDate(d);
}

/** Both dates are complete and in order. Half-typed years such as 0002 do not count. */
function rangeProblem(from, to) {
  if (!from || !to || from < '2020' || to < '2020') return 'Choose both a From and a To date.';
  if (from > to) return 'The From date is after the To date.';
  return null;
}

/**
 * Bookings per machine, student and project, with Excel export.
 * onRangeChange({ from, to }): the dates to load (yyyy-mm-dd, both included),
 * sent on mount and on every change to a usable pair. loading: rows are on their way.
 */
export default function UsageLog({ requests, scopeLabel, onRangeChange, loading = false }) {
  const today = todayISO();
  const [from, setFrom] = useState(shift(today, -90));
  const [to, setTo] = useState(shift(today, 30));
  const [machine, setMachine] = useState('');
  const [q, setQ] = useState('');
  const [err, setErr] = useState(null);
  const [exporting, setExporting] = useState(false);
  const problem = rangeProblem(from, to);

  const tell = useRef(onRangeChange);
  tell.current = onRangeChange;
  useEffect(() => { if (!rangeProblem(from, to)) tell.current?.({ from, to }); }, [from, to]);

  const booked = useMemo(() => requests.filter((r) => BOOKED.includes(r.status) && r.scheduled_start), [requests]);
  const machines = useMemo(() => {
    const m = new Map();
    booked.forEach((r) => r.machine && m.set(r.machine.id, r.machine));
    return [...m.values()].sort((a, b) => (a.code || '').localeCompare(b.code || ''));
  }, [booked]);

  // A machine with no bookings in new dates is no longer in the list.
  const machineId = machines.some((m) => m.id === machine) ? machine : '';
  const needle = q.trim().toLowerCase();
  const rows = booked
    .filter((r) => {
      const d = istDate(r.scheduled_start);
      if (problem || d < from || d > to) return false;
      if (machineId && r.machine?.id !== machineId) return false;
      if (needle) {
        const hay = [r.title, r.ref_code, r.student?.full_name, r.student?.email, r.student?.reg_no, r.student?.class_name]
          .filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.scheduled_start) - new Date(a.scheduled_start));

  const byMachine = summarise(rows, (r) => r.machine ? `${r.machine.code} ${r.machine.name}` : 'Unknown machine');
  const byStudent = summarise(rows, (r) => r.student?.full_name || r.student?.email || 'Unknown student', (r) => r.student?.reg_no || '');
  const byProject = summarise(rows, (r) => r.title || 'Untitled', (r) => r.student?.full_name || '');

  async function exportXlsx() {
    setErr(null); setExporting(true);
    const range = `${fmtDate(from)} to ${fmtDate(to)}`;
    const title = `Machine shop usage${scopeLabel ? `, ${scopeLabel}` : ''}, ${range}`;
    const sumHeader = (first, second) => [first, ...(second ? [second] : []), 'Bookings', 'Booked hours', 'Hours on machine', 'Completed', 'No-shows'];
    const sumRows = (list, withSecond) => list.map((s) => [s.key, ...(withSecond ? [s.second] : []), s.count, round1(s.booked), round1(s.actual), s.completed, s.noShows]);
    try {
      await downloadWorkbook(`Machine shop usage ${from} to ${to}`, [
        { name: 'Bookings', title,
          header: ['Ref', 'Date', 'Start', 'End', 'Booked hours', 'Hours on machine', 'Machine', 'Student', 'Registration no.', 'Class / division', 'Project', 'Faculty guide', 'Operator', 'Status'],
          widths: [10, 12, 9, 9, 8, 8, 26, 24, 16, 16, 30, 22, 20, 14],
          rows: rows.map((r) => [
            r.ref_code, fmtDate(r.scheduled_start), fmtTime(r.scheduled_start), fmtTime(r.scheduled_end),
            round1(hoursBetween(r.scheduled_start, r.scheduled_end)), round1(hoursBetween(r.started_at, r.completed_at)),
            r.machine ? `${r.machine.code} ${r.machine.name}` : '', r.student?.full_name || r.student?.email || '',
            r.student?.reg_no || '', r.student?.class_name || '', r.title || '',
            r.guide?.full_name || r.faculty_guide || '', r.operator?.full_name || '',
            REQUEST_STATUS[r.status]?.label || r.status,
          ]) },
        { name: 'By machine', title, header: sumHeader('Machine'), widths: [30, 10, 12, 14, 10, 10], rows: sumRows(byMachine) },
        { name: 'By student', title, header: sumHeader('Student', 'Registration no.'), widths: [26, 16, 10, 12, 14, 10, 10], rows: sumRows(byStudent, true) },
        { name: 'By project', title, header: sumHeader('Project', 'Student'), widths: [32, 24, 10, 12, 14, 10, 10], rows: sumRows(byProject, true) },
      ]);
    } catch (e) { setErr(`The Excel file could not be made: ${e.message}`); }
    finally { setExporting(false); }
  }

  const totalBooked = rows.reduce((t, r) => t + hoursBetween(r.scheduled_start, r.scheduled_end), 0);
  const noShows = rows.filter((r) => r.status === 'no_show').length;

  return (
    <div className="usage">
      {err && <Notice kind="error">{err}</Notice>}
      <div className="field-row usage-filters">
        <label className="field"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field"><span>Machine</span>
          <select value={machineId} onChange={(e) => setMachine(e.target.value)}>
            <option value="">All machines</option>
            {machines.map((m) => <option key={m.id} value={m.id}>{m.code} {m.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Student or project</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, reg no, class or title" />
        </label>
      </div>
      <div className="usage-head">
        <p aria-live="polite">
          {problem || (loading ? 'Loading the bookings' : <><strong>{rows.length}</strong> {rows.length === 1 ? 'booking' : 'bookings'}, <strong>{round1(totalBooked)}</strong> machine hours booked, <strong>{noShows}</strong> {noShows === 1 ? 'no-show' : 'no-shows'}.</>)}
        </p>
        <button type="button" className="btn btn-primary btn-sm" onClick={exportXlsx} disabled={!rows.length || loading || exporting}>{exporting ? 'Preparing' : 'Download Excel'}</button>
      </div>

      {loading || problem ? null : !rows.length ? (
        <div className="empty"><h3>No bookings in this range</h3><p>Bookings appear here once the in-charge gives a request a machine slot.</p></div>
      ) : (
        <>
          <div className="usage-summaries">
            <Summary title="By machine" list={byMachine} />
            <Summary title="By student" list={byStudent} />
          </div>
          <details className="usage-detail" open>
            <summary>Every booking ({rows.length})</summary>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th scope="col">Date</th><th scope="col">Slot</th><th scope="col">Machine</th><th scope="col">Student</th><th scope="col">Project</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{fmtDate(r.scheduled_start)}</td>
                      <td>{fmtTime(r.scheduled_start)} to {fmtTime(r.scheduled_end)}</td>
                      <td>{r.machine?.code} {r.machine?.name}</td>
                      <td>{r.student?.full_name || r.student?.email}{r.student?.class_name ? `, ${r.student.class_name}` : ''}</td>
                      <td><span className="job-ref">{r.ref_code}</span> {r.title}</td>
                      <td><StatusLamp status={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

function Summary({ title, list }) {
  return (
    <section className="usage-summary">
      <h3>{title}</h3>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th scope="col">{title.replace('By ', '').replace(/^./, (c) => c.toUpperCase())}</th><th scope="col">Bookings</th><th scope="col">Hours</th><th scope="col">No-shows</th></tr></thead>
          <tbody>
            {list.slice(0, 12).map((s) => (
              <tr key={s.key + s.second}>
                <td>{s.key}{s.second ? <small className="usage-second"> {s.second}</small> : null}</td>
                <td>{s.count}</td><td>{round1(s.booked)}</td><td>{s.noShows}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > 12 && <p className="usage-more">{list.length - 12} more in the Excel download.</p>}
    </section>
  );
}

function summarise(rows, keyOf, secondOf = () => '') {
  const m = new Map();
  for (const r of rows) {
    const key = keyOf(r);
    const second = secondOf(r);
    const id = `${key}\u0000${second}`;
    if (!m.has(id)) m.set(id, { key, second, count: 0, booked: 0, actual: 0, completed: 0, noShows: 0 });
    const s = m.get(id);
    s.count += 1;
    s.booked += hoursBetween(r.scheduled_start, r.scheduled_end);
    s.actual += hoursBetween(r.started_at, r.completed_at);
    if (r.status === 'completed') s.completed += 1;
    if (r.status === 'no_show') s.noShows += 1;
  }
  return [...m.values()].sort((a, b) => b.booked - a.booked || b.count - a.count);
}
