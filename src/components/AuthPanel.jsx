import { useState } from 'react';
import { resendConfirmation, sendPasswordLink, signIn, signUp, signupEmailAllowed } from '../lib/api.js';
import { useCooldown } from '../hooks/useCooldown.js';
import { authText, isEmailLimit, isUnconfirmed } from './authText.js';
import Notice from './Notice.jsx';

const COLLEGE_EMAIL = 'Use your Manipal college email address (learner.manipal.edu or manipal.edu).';
const WAIT_SECONDS = 60; // the service emails one address at most once a minute
const waitText = (left) => (left ? ` (wait ${left} s)` : '');

/**
 * Sign-in / sign-up form. allowSignUp is true on the student and faculty pages;
 * staff accounts are created by the in-charge. startWith: 'signin' | 'forgot'.
 */
export default function AuthPanel({ heading, intro, allowSignUp = false, emailPlaceholder = 'you@learner.manipal.edu', startWith = 'signin' }) {
  const [mode, setMode] = useState(startWith); // signin | signup | forgot
  const [email, setEmail] = useState(''); // kept when switching between the forms
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [unconfirmed, setUnconfirmed] = useState(null); // the address still waiting to be confirmed
  const [wait, startWait] = useCooldown();

  function changeMode(next) { setMode(next); setMsg(null); setUnconfirmed(null); }

  async function run(fn) {
    if (busy) return;
    setBusy(true); setMsg(null);
    try { await fn(); }
    catch (err) { setMsg({ kind: 'error', text: authText(err.message) }); }
    finally { setBusy(false); }
  }

  function onSubmit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const address = email.trim();
    run(async () => {
      if (mode === 'forgot') return sendLink(address);
      if (mode === 'signin') {
        setUnconfirmed(null);
        try { await signIn(address, f.get('password')); }
        catch (err) { if (isUnconfirmed(err.message)) setUnconfirmed(address); throw err; }
        return undefined;
      }
      const fullName = String(f.get('fullName')).trim();
      if (!fullName) { setMsg({ kind: 'error', text: 'Type your full name.' }); return undefined; }
      // If this check cannot run, carry on: the database checks again.
      const allowed = await signupEmailAllowed(address).catch(() => true);
      if (allowed === false) { setMsg({ kind: 'error', text: COLLEGE_EMAIL }); return undefined; }
      try {
        const res = await signUp({ email: address, password: f.get('password'), fullName });
        if (!res.session) {
          setUnconfirmed(address); startWait(WAIT_SECONDS);
          setMsg({ kind: 'info', text: `We have emailed a confirmation link to ${address}. Open it, then sign in. If you already had an account, sign in with your old password instead.` });
        }
      } catch (err) {
        // Supabase hides the database's own reason for refusing a new account behind this message.
        if (/database error/i.test(err.message)) throw new Error(`Your account could not be created. ${COLLEGE_EMAIL}`);
        throw err;
      }
      return undefined;
    });
  }

  async function sendLink(address) {
    // The answer is the same whether or not the account exists, so nobody can use this to find out.
    try { await sendPasswordLink(address); }
    catch (err) { if (!isEmailLimit(err.message)) throw err; }
    startWait(WAIT_SECONDS);
    setMsg({ kind: 'info', text: `If ${address} has an account, a link to choose a new password is on its way. Look in your spam folder too. If nothing arrives, you can ask again after a minute.` });
  }

  const resend = () => run(async () => {
    try { await resendConfirmation(unconfirmed); }
    catch (err) { if (!isEmailLimit(err.message)) throw err; }
    startWait(WAIT_SECONDS);
    setMsg({ kind: 'info', text: `If ${unconfirmed} is still waiting to be confirmed, a new link is on its way. Look in your spam folder too, and use the newest one.` });
  });

  const submitLabel = mode === 'forgot' ? `Email me a link${waitText(wait)}` : mode === 'signin' ? 'Sign in' : 'Create account';

  return (
    <div className="auth">
      <div className="auth-copy">
        <h1>{heading}</h1>
        {intro && <p>{intro}</p>}
      </div>
      <form className="panel auth-form" onSubmit={onSubmit}>
        {mode === 'forgot' ? (
          <>
            <h2 className="auth-h">Forgot your password?</h2>
            <p>Type your email address and we will send you a link to choose a new one.</p>
          </>
        ) : allowSignUp && (
          <div className="tabs" role="tablist" aria-label="Sign in or create an account">
            <button type="button" role="tab" aria-selected={mode === 'signin'} disabled={busy} onClick={() => changeMode('signin')}>Sign in</button>
            <button type="button" role="tab" aria-selected={mode === 'signup'} disabled={busy} onClick={() => changeMode('signup')}>Create account</button>
          </div>
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        {unconfirmed && mode !== 'forgot' && (
          <p>
            <button type="button" className="btn btn-sm" onClick={resend} disabled={busy || wait > 0}>
              Send the confirmation email again{waitText(wait)}
            </button>
          </p>
        )}
        {mode === 'signup' && (
          <label className="field"><span>Full name</span><input name="fullName" required maxLength={120} autoComplete="name" /></label>
        )}
        <label className="field"><span>Email</span>
          <input name="email" type="email" required maxLength={254} autoComplete="email" placeholder={emailPlaceholder}
            value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'forgot' && (
          <label className="field" key={mode}><span>Password</span>
            <input name="password" type="password" required minLength={mode === 'signup' ? 10 : undefined} maxLength={72}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} />
            {mode === 'signup' && <small>At least 10 characters.</small>}
          </label>
        )}
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy || (mode === 'forgot' && wait > 0)}>{busy ? 'Please wait' : submitLabel}</button>
          {mode === 'signin' && <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => changeMode('forgot')}>Forgot your password?</button>}
          {mode === 'forgot' && <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => changeMode('signin')}>Back to sign in</button>}
        </div>
      </form>
    </div>
  );
}
