import { useMemo } from 'react';
import { listFacilities, listMachines } from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { hoursText, rulesAt, workshopHours } from '../../lib/availability.js';
import { requestProfile, ROOM } from '../../lib/requestProfiles.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** '9:00 to 17:00, closed on Sunday', with the general hours where the facility has none of its own. */
export function openText(rules, facility) {
  const own = rulesAt(rules, facility);
  const closed = [...workshopHours(own).closedDays].sort((a, b) => (a || 7) - (b || 7)).map((d) => DAYS[d]);
  const list = closed.length > 1 ? `${closed.slice(0, -1).join(', ')} and ${closed.at(-1)}` : closed[0];
  return `${hoursText(own)}${list ? `, closed on ${list}` : ', every day'}`;
}

async function load() {
  const [machines, facilities] = await Promise.all([listMachines(), listFacilities()]);
  return { machines, facilities };
}

/**
 * Machines, rooms and the facilities they belong to, kept live. of(machineId) says what it is:
 * { facility, room, selfService, profile(machine) }. room and selfService (booked without an operator)
 * are false until this has loaded.
 */
export function usePlaces() {
  const { data, loading, error } = useLiveQuery(load, ['machines', 'facilities']);
  return useMemo(() => {
    const facilities = new Map((data?.facilities || []).map((f) => [f.id, f]));
    const machines = new Map((data?.machines || []).map((m) => [m.id, m]));
    const of = (machineId) => {
      const machine = machines.get(machineId);
      const facility = facilities.get(machine?.facility_id) || null;
      const room = facility?.kind === 'room';
      return {
        facility, room, selfService: machine?.needs_operator === false,
        profile: (m) => (room ? ROOM : requestProfile({ ...(m || machine), facility })),
      };
    };
    return { machines: data?.machines || null, facilities: data?.facilities || [], loading, error, of };
  }, [data, loading, error]);
}
