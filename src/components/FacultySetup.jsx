import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { claimFacultyAccess, sendPasswordLink } from '../lib/api.js';
import { useCooldown } from '../hooks/useCooldown.js';
import { authText } from './authText.js';
import Notice from './Notice.jsx';

/**
 * { step: 'none' | 'email_link' | 'password', email, choosePassword() }.
 * RoleGate reads it to show the panel on the faculty page.
 */
export const FacultySetupContext = createContext({ step: 'none' });

/**
 * Whether this account belongs to a professor in the directory who has not
 * turned it into a faculty account yet. Asks once per signed-in student account.
 */
export function useFacultySetup(profile) {
  const [state, setState] = useState({ userId: null, step: 'none' });
  const newest = useRef(0);
  const userId = profile?.role === 'student' ? profile.id : null;

  const check = useCallback(async () => {
    const n = ++newest.current;
    if (!userId) return;
    // If this cannot be checked, the account simply works as a student account.
    const step = await claimFacultyAccess('check').catch(() => 'none');
    if (n === newest.current) setState({ userId, step });
  }, [userId]);
  useEffect(() => { check(); return () => { newest.current += 1; }; }, [check]);

  return { step: userId && state.userId === userId ? state.step : 'none', check };
}

function SetupAction() {
  const { step, email, choosePassword } = useContext(FacultySetupContext);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [wait, startWait] = useCooldown();

  async function send() {
    setBusy(true); setMsg(null);
    try {
      await sendPasswordLink(email);
      startWait(60);
      setMsg({ kind: 'success', text: `A set-up link is on its way to ${email}. Open it on this device and choose a new password to finish. Look in your spam folder too.` });
    } catch (e) { setMsg({ kind: 'error', text: `The link could not be sent. ${authText(e.message)}` }); }
    finally { setBusy(false); }
  }

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {step === 'password'
        ? <button type="button" className="btn btn-primary btn-sm" onClick={choosePassword}>Choose a password to finish</button>
        : (
          <button type="button" className="btn btn-primary btn-sm" onClick={send} disabled={busy || wait > 0}>
            {busy ? 'Sending' : wait ? `Send another link (wait ${wait} s)` : 'Email me a set-up link'}
          </button>
        )}
    </>
  );
}

const why = (step) => (step === 'password'
  ? 'You opened the link we emailed you, so only one step is left: choose a new password.'
  : 'We email you a link and you choose a new password. This makes sure the account belongs to you.');

/** On every page for signed-in people, until the account is set up. */
export function FacultySetupBanner() {
  const { step } = useContext(FacultySetupContext);
  if (step === 'none') return null;
  return (
    <section className="setup-banner" aria-label="Faculty account">
      <p><strong>You are in the faculty directory, but this is still a student account.</strong> {why(step)}</p>
      <SetupAction />
    </section>
  );
}

/** On the faculty page, in place of "This page is for faculty accounts". */
export function FacultySetupPanel() {
  const { step, email } = useContext(FacultySetupContext);
  return (
    <section className="panel auth-new" aria-labelledby="fac-setup-h">
      <h1 id="fac-setup-h">Set up your faculty account</h1>
      <p>Your address {email} is in the faculty directory. Set up your account to approve requests from the students you guide.</p>
      <p>{why(step)}</p>
      <SetupAction />
    </section>
  );
}
