// Pure helpers for splitting a class into groups.

/** Fisher-Yates shuffle using the browser's crypto random numbers. */
export function shuffle(list) {
  const a = [...list];
  const rand = new Uint32Array(1);
  for (let i = a.length - 1; i > 0; i -= 1) {
    crypto.getRandomValues(rand);
    const j = rand[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * How many groups to make.
 * mode 'size': groups of `value` students; leftovers join existing groups,
 *   so some groups get one extra rather than leaving a tiny group.
 * mode 'count': exactly `value` groups (never more than there are students).
 */
export function groupCount(total, mode, value) {
  const v = Math.max(1, Math.floor(Number(value) || 1));
  if (!total) return 0;
  if (mode === 'count') return Math.min(v, total);
  return Math.max(1, Math.floor(total / v));
}

/** Randomly split ids into `count` groups whose sizes differ by at most one. */
export function splitRandomly(ids, count) {
  const groups = Array.from({ length: count }, () => []);
  shuffle(ids).forEach((id, i) => groups[i % count].push(id));
  return groups;
}

/** Saved members [{student_id, group_no}] -> [[id, ...], ...] in group order. */
export function groupsFromMembers(members) {
  const max = members.reduce((m, x) => Math.max(m, x.group_no), 0);
  const groups = Array.from({ length: max }, () => []);
  members.forEach((m) => groups[m.group_no - 1].push(m.student_id));
  return groups.filter((g) => g.length);
}

/** [[id, ...], ...] -> [{student_id, group_no}], dropping empty groups and renumbering. */
export function membersFromGroups(groups) {
  return groups.filter((g) => g.length)
    .flatMap((g, i) => g.map((student_id) => ({ student_id, group_no: i + 1 })));
}

export const NO_CLASS = '';
export const ALL_STUDENTS = '__all__';

/** Distinct classes with student counts, sorted by name. */
export function classesOf(students) {
  const counts = new Map();
  for (const s of students) {
    const c = (s.class_name || '').trim();
    if (c) counts.set(c, (counts.get(c) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))
    .map(([name, count]) => ({ name, count }));
}

export function studentsInClass(students, className) {
  if (className === ALL_STUDENTS) return students;
  return students.filter((s) => (s.class_name || '').trim() === className);
}
