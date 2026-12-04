import { REQUEST_STATUS, MACHINE_STATUS } from '../lib/format.js';

/** Indicator light plus label. kind: 'request' | 'machine'. */
export default function StatusLamp({ status, kind = 'request' }) {
  const map = kind === 'machine' ? MACHINE_STATUS : REQUEST_STATUS;
  const s = map[status] || { label: status, tone: 'muted' };
  return <span className={`lamp tone-${s.tone}`}>{s.label}</span>;
}

/** Tone class for a request status, for coloured job-card edges. */
export const toneOf = (status, kind = 'request') =>
  `tone-${((kind === 'machine' ? MACHINE_STATUS : REQUEST_STATUS)[status] || {}).tone || 'muted'}`;
