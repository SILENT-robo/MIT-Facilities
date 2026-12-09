import { useMemo, useState } from 'react';
import Notice from '../../components/Notice.jsx';
import Dialog from '../../components/Dialog.jsx';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { listStudents, listMyGroupings, saveGrouping, publishGrouping, deleteGrouping } from '../../lib/api.js';
import { fmtDate, fmtDateTime } from '../../lib/format.js';
import { downloadWorkbook } from '../../lib/excel.js';
import {
  ALL_STUDENTS, classesOf, studentsInClass, groupCount, splitRandomly,
  groupsFromMembers, membersFromGroups,
} from './grouping.js';

async function loadGroupsData(facultyId) {
  const [students, groupings] = await Promise.all([listStudents(), listMyGroupings(facultyId)]);
  return { students, groupings };
}

const classLabel = (c) => (c === ALL_STUDENTS ? 'All students' : c);

export default function ClassGroups({ me }) {
  const { data, error, loading, reload } = useLiveQuery(
    () => loadGroupsData(me.id), ['class_groupings', 'class_group_members'], [me.id],
  );
  const students = data?.students || [];
  const groupings = data?.groupings || [];
  const byId = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const classes = classesOf(students);
  const noClass = students.filter((s) => !(s.class_name || '').trim()).length;

  const [className, setClassName] = useState('');
  const [mode, setMode] = useState('size');
  const [value, setValue] = useState(4);
  const [draft, setDraft] = useState(null); // { id, className, title, status, groups: [[id]] }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [confirmPublish, setConfirmPublish] = useState(false);

  const chosenClass = className || classes[0]?.name || (students.length ? ALL_STUDENTS : '');
  const pool = studentsInClass(students, chosenClass);
  const n = groupCount(pool.length, mode, value);

  function makeGroups() {
    setErr(null); setMsg(null);
    if (!pool.length) { setErr('There are no students in that class yet.'); return; }
    setDraft({
      id: draft && draft.className === chosenClass && draft.status !== 'published' ? draft.id : null,
      className: chosenClass,
      title: `${classLabel(chosenClass)} project groups`,
      status: 'draft',
      groups: splitRandomly(pool.map((s) => s.id), n),
    });
  }

  function open(g) {
    setErr(null); setMsg(null);
    const groups = groupsFromMembers(g.members || []);
    setDraft({ id: g.id, className: g.class_name, title: g.title, status: g.status, publishedAt: g.published_at, groups });
  }

  function moveStudent(studentId, to) {
    setDraft((d) => {
      const groups = d.groups.map((g) => g.filter((id) => id !== studentId));
      if (to === 'new') groups.push([studentId]);
      else groups[Number(to)].push(studentId);
      return { ...d, groups };
    });
  }

  // Class students who are not in any group of the open draft (e.g. joined later).
  const ungrouped = draft && draft.status !== 'published'
    ? studentsInClass(students, draft.className).filter((s) => !draft.groups.some((g) => g.includes(s.id)))
    : [];

  async function save(thenPublish = false) {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const saved = await saveGrouping({
        id: draft.id, className: draft.className, title: draft.title, members: membersFromGroups(draft.groups),
      });
      if (thenPublish) {
        const pub = await publishGrouping(saved.id);
        setDraft((d) => ({ ...d, id: pub.id, status: 'published', publishedAt: pub.published_at, groups: d.groups.filter((g) => g.length) }));
        setMsg('Groups published and locked. Each student has been notified of their group.');
      } else {
        setDraft((d) => ({ ...d, id: saved.id }));
        setMsg('Draft saved. You can keep editing until you publish.');
      }
      reload();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); setConfirmPublish(false); }
  }

  async function remove(g) {
    setBusy(true); setErr(null);
    try {
      await deleteGrouping(g.id);
      if (draft?.id === g.id) setDraft(null);
      setMsg('Draft deleted.');
      reload();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  async function download(d) {
    setErr(null);
    try {
      await downloadGroups(d, byId, me);
    } catch (e) { setErr(`The Excel file could not be made: ${e.message}`); }
  }

  const locked = draft?.status === 'published';
  const shown = draft ? draft.groups.filter((g) => g.length || !locked) : [];

  return (
    <div className="fa-groups">
      {(error || err) && <Notice kind="error">{error || err}</Notice>}
      {msg && <Notice onDismiss={() => setMsg(null)}>{msg}</Notice>}

      <section className="panel fa-maker" aria-labelledby="fa-maker-h">
        <h2 id="fa-maker-h">Split a class into groups</h2>
        {loading && !data ? <p className="loading">Loading students</p> : (
          <>
            <div className="field-row">
              <label className="field"><span>Class</span>
                <select value={chosenClass} onChange={(e) => setClassName(e.target.value)}>
                  {classes.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
                  {students.length > 0 && <option value={ALL_STUDENTS}>All students ({students.length})</option>}
                </select>
              </label>
              <fieldset className="field fa-mode">
                <span>Split by</span>
                <div className="fa-mode-row">
                  <label><input type="radio" name="mode" checked={mode === 'size'} onChange={() => setMode('size')} /> Students per group</label>
                  <label><input type="radio" name="mode" checked={mode === 'count'} onChange={() => setMode('count')} /> Number of groups</label>
                </div>
              </fieldset>
              <label className="field"><span>{mode === 'size' ? 'Students per group' : 'Number of groups'}</span>
                <input type="number" min="1" max={Math.max(1, pool.length)} value={value}
                  onChange={(e) => setValue(e.target.value)} />
              </label>
            </div>
            <p className="fa-sub">
              {pool.length
                ? `${pool.length} ${pool.length === 1 ? 'student' : 'students'} will be shuffled into ${n} ${n === 1 ? 'group' : 'groups'}`
                  + (pool.length % n ? `, of ${Math.floor(pool.length / n)} or ${Math.ceil(pool.length / n)} each.` : ` of ${pool.length / n} each.`)
                : 'No students to group yet.'}
              {noClass > 0 && ` ${noClass} ${noClass === 1 ? 'student has' : 'students have'} not set a class yet. They set it in their details on the student page.`}
            </p>
            <div className="btn-row">
              <button type="button" className="btn btn-primary" onClick={makeGroups} disabled={!pool.length}>
                {draft && !locked ? 'Shuffle again' : 'Make groups'}
              </button>
            </div>
          </>
        )}
      </section>

      {draft && (
        <section className="panel fa-draft" aria-labelledby="fa-draft-h">
          <div className="fa-draft-top">
            <div>
              <h2 id="fa-draft-h">{locked ? draft.title : 'Edit the groups'}</h2>
              <p className="fa-sub">
                {classLabel(draft.className)}, {draft.groups.filter((g) => g.length).length} groups.{' '}
                {locked ? `Published ${fmtDate(draft.publishedAt)}. Published groups are locked.`
                  : 'Move any student with the menu beside their name. Nothing is final until you publish.'}
              </p>
            </div>
            {!locked && (
              <label className="field fa-title"><span>Title</span>
                <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              </label>
            )}
          </div>

          <div className="fa-group-grid">
            {shown.map((g, i) => (
              <article key={i} className="fa-group">
                <h3>Group {i + 1} <span className="fa-sub">{g.length} {g.length === 1 ? 'student' : 'students'}</span></h3>
                {!g.length && <p className="fa-sub">Empty. Empty groups are dropped when you save.</p>}
                <ul>
                  {g.map((id) => (
                    <StudentRow key={id} s={byId.get(id)} locked={locked} groupIndex={i}
                      groupCount={shown.length} onMove={(to) => moveStudent(id, to)} />
                  ))}
                </ul>
              </article>
            ))}
          </div>

          {ungrouped.length > 0 && (
            <div className="fa-ungrouped">
              <h3>Not in a group ({ungrouped.length})</h3>
              <ul>
                {ungrouped.map((s) => (
                  <StudentRow key={s.id} s={s} groupIndex={-1} groupCount={shown.length} onMove={(to) => moveStudent(s.id, to)} />
                ))}
              </ul>
            </div>
          )}

          <div className="btn-row fa-draft-actions">
            {!locked && (
              <>
                <button type="button" className="btn" onClick={() => setDraft({ ...draft, groups: [...draft.groups, []] })}>Add a group</button>
                <button type="button" className="btn" disabled={busy} onClick={() => save(false)}>{busy ? 'Saving' : 'Save draft'}</button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setConfirmPublish(true)}>Publish and lock</button>
              </>
            )}
            <button type="button" className="btn" onClick={() => download(draft)}>Download Excel</button>
            <button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>Close</button>
          </div>
        </section>
      )}

      <section className="fa-saved" aria-labelledby="fa-saved-h">
        <h2 id="fa-saved-h">Your groups</h2>
        {!groupings.length ? (
          <div className="empty"><h3>No groups saved yet</h3><p>Make groups above, then save a draft or publish them.</p></div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Title</th><th scope="col">Class</th><th scope="col">Groups</th><th scope="col">Status</th><th scope="col">Updated</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {groupings.map((g) => {
                  const groups = groupsFromMembers(g.members || []);
                  return (
                    <tr key={g.id}>
                      <td>{g.title}</td>
                      <td>{classLabel(g.class_name)}</td>
                      <td>{groups.length} groups, {(g.members || []).length} students</td>
                      <td><span className={`lamp tone-${g.status === 'published' ? 'done' : 'wait'}`}>{g.status === 'published' ? 'Published' : 'Draft'}</span></td>
                      <td>{fmtDateTime(g.published_at || g.updated_at)}</td>
                      <td className="btn-row">
                        <button type="button" className="btn btn-sm" onClick={() => open(g)}>{g.status === 'published' ? 'View' : 'Edit'}</button>
                        <button type="button" className="btn btn-sm" onClick={() => download({ className: g.class_name, title: g.title, groups })}>Excel</button>
                        {g.status === 'draft' && <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(g)}>Delete</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {confirmPublish && (
        <Dialog title="Publish and lock these groups?" onClose={() => setConfirmPublish(false)}>
          <p>Each student is told which group they are in. After publishing, the groups cannot be edited or deleted. To change them later, make a new set of groups.</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(true)}>{busy ? 'Publishing' : 'Publish and lock'}</button>
            <button type="button" className="btn btn-quiet" onClick={() => setConfirmPublish(false)}>Keep editing</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function StudentRow({ s, locked, groupIndex, groupCount: count, onMove }) {
  if (!s) return <li className="fa-member fa-sub">A student who no longer has an account</li>;
  return (
    <li className="fa-member">
      <span className="fa-member-name">
        {s.full_name || s.email}
        <small>{[s.reg_no, s.email].filter(Boolean).join(', ')}</small>
      </span>
      {!locked && (
        <select aria-label={`Move ${s.full_name || s.email} to`} value={groupIndex} onChange={(e) => onMove(e.target.value)}>
          {groupIndex < 0 && <option value={-1}>Choose a group</option>}
          {Array.from({ length: count }, (_, i) => <option key={i} value={i}>Group {i + 1}</option>)}
          <option value="new">New group</option>
        </select>
      )}
    </li>
  );
}

async function downloadGroups(d, byId, me) {
  const groups = d.groups.filter((g) => g.length);
  const rows = [];
  groups.forEach((g, i) => {
    g.map((id) => byId.get(id)).filter(Boolean)
      .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''))
      .forEach((s, j) => rows.push([
        i + 1, j + 1, s.full_name || '', s.reg_no || '', s.email || '',
        s.class_name || '', s.department || '',
      ]));
  });
  const summary = groups.map((g, i) => [
    i + 1, g.length,
    g.map((id) => byId.get(id)?.full_name || byId.get(id)?.email || '').filter(Boolean).sort().join(', '),
  ]);
  const title = `${d.title} | ${classLabel(d.className)} | ${me.full_name || me.email} | ${fmtDate(new Date())}`;
  await downloadWorkbook(`${classLabel(d.className)} groups`, [
    { name: 'Groups', title, header: ['Group', 'No.', 'Name', 'Registration no.', 'Email', 'Class / division', 'Department'],
      rows, widths: [8, 6, 28, 18, 32, 18, 28] },
    { name: 'Summary', title, header: ['Group', 'Students', 'Members'], rows: summary, widths: [8, 10, 90] },
  ]);
}
