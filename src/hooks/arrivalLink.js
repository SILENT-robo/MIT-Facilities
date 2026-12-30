// What the address held when the page opened. Links in our emails come back with
// their answer after the '#', the same place this app keeps its page name:
//   #access_token=...&refresh_token=...&type=recovery   the link worked
//   #error=access_denied&error_code=otp_expired&...      it did not
// Supabase reads the first kind and then empties the hash, so note it here, as
// the script loads and before that can happen. Tokens are not kept.

/** True for a hash written by Supabase, which must not be read as a page name. */
export const isLinkAnswer = (hash) => /^#?\/?(.*&)?(access_token|error|error_code|error_description)=/.test(hash);

function readArrival() {
  if (typeof window === 'undefined' || !isLinkAnswer(window.location.hash)) return null;
  const p = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''));
  if (p.get('access_token')) return { ok: true, type: p.get('type') || '' };
  return { ok: false, code: p.get('error_code') || p.get('error') || '', detail: p.get('error_description') || '' };
}

/** { ok: true, type: 'recovery' | 'signup' | ... } | { ok: false, code, detail } | null */
export const arrival = readArrival();

/** Empty the hash after a link that did not work, so a reload does not show the message again. */
export function clearLinkAnswer() {
  if (!isLinkAnswer(window.location.hash)) return;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
}

/** Why the link did not work, in plain words. */
export function linkProblem({ code, detail } = {}) {
  if (/expired|otp|access_denied|invalid/i.test(`${code} ${detail}`)) {
    return 'The link has expired or was already used. Each link works once, for a limited time, and only the newest one you asked for works.';
  }
  return 'The link did not work. Check your connection, then open it again or ask for a new one.';
}

// Which account still has to choose a password in this tab. Kept for the tab, so
// a reload does not skip the step.
const KEY = 'mit-choose-password';
export function pendingPasswordFor() {
  try { return window.sessionStorage.getItem(KEY); } catch { return null; }
}
export function setPendingPassword(userId) {
  try {
    if (userId) window.sessionStorage.setItem(KEY, userId);
    else window.sessionStorage.removeItem(KEY);
  } catch { /* storage is off: only the reload protection is lost */ }
}
