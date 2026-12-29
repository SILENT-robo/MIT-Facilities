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

let current = USUAL;
let loading = null;
const listeners = new Set();

function publish(rules) {
  current = { ...USUAL, ...rules };
  listeners.forEach((fn) => fn(current));
}

/** Share the new rules with every open component after the in-charge changes them. */
export const setBookingRules = publish;

export function useBookingRules() {
  const [rules, setRules] = useState(current);
  useEffect(() => {
    listeners.add(setRules);
    setRules(current);
    if (!loading) {
      loading = getBookingRules().then(publish).catch(() => { loading = null; });
    }
    return () => { listeners.delete(setRules); };
  }, []);
  return rules;
}
