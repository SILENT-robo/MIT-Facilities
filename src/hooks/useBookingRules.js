import { useEffect, useState } from 'react';
import { getBookingRules } from '../lib/api.js';

// The database enforces these. The screens only need them for hints, so the
// usual values stand in until the real ones arrive or if they cannot be loaded.
const USUAL = {
  max_open_per_student: 3, max_requests_per_day: 10, booking_horizon_days: 30, late_cancel_hours: 24,
  no_show_grace_minutes: 15, early_start_minutes: 30, max_open_machines: 2, weekly_hours: 8,
  max_projects_per_student: 3, max_project_members: 8, no_show_limit: 2, no_show_window_days: 30,
  no_show_pause_days: 14, offer_hours: 12, stale_days: 14,
  open_time: '09:00:00', close_time: '17:00:00', closed_weekdays: [0],
};

const STALE_MS = 5 * 60_000; // A tab opened again after this long asks for the limits once more.

let current = USUAL;
let loading = null;
let loadedAt = 0; // 0 until the real rules have arrived
const listeners = new Set();

function publish(rules) {
  loadedAt = Date.now();
  current = { ...USUAL, ...rules };
  listeners.forEach((fn) => fn(current));
}

function load() {
  if (loading) return;
  const before = loadedAt;
  loading = getBookingRules()
    // If the in-charge saved new rules meanwhile, those are newer than this answer.
    .then((rules) => { if (loadedAt === before) publish(rules); })
    .catch(() => { /* the numbers already shown stay */ })
    .finally(() => { loading = null; });
}
const onVisible = () => {
  if (document.visibilityState === 'visible' && Date.now() - loadedAt > STALE_MS) load();
};

/** Share the new rules with every open component after the in-charge changes them. */
export const setBookingRules = publish;

export function useBookingRules() {
  const [rules, setRules] = useState(current);
  useEffect(() => {
    if (!listeners.size) document.addEventListener('visibilitychange', onVisible);
    listeners.add(setRules);
    setRules(current);
    if (!loadedAt || Date.now() - loadedAt > STALE_MS) load();
    return () => {
      listeners.delete(setRules);
      if (!listeners.size) document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return rules;
}
