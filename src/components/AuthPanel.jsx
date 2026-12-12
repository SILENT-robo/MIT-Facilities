import { useState } from 'react';
import { signIn, signUp } from '../lib/api.js';
import Notice from './Notice.jsx';

/**
 * Sign-in / sign-up form. allowSignUp is true on the student and faculty pages;
 * staff accounts are created by the in-charge.
 */
export default function AuthPanel({ heading, intro, allowSignUp = false, emailPlaceholder = 'you@learner.manipal.edu' }) {
  const [mode, setMode] = useState('signin');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function onSubmit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg(null);
    try {
      if (mode === 'signin') {
        await signIn(f.get('email'), f.get('password'));
      } else {
        const res = await signUp({ email: f.get('email'), password: f.get('password'), fullName: f.get('fullName') });
        if (!res.session) setMsg({ kind: 'info', text: 'Account created. Check your email for a confirmation link, then sign in.' });
      }
    } catch (err) {
      setMsg({ kind: 'error', text: err.message });
    } finally { setBusy(false); }
  }

  return (
    <div className="auth">
      <div className="auth-copy">
        <h1>{heading}</h1>
        {intro && <p>{intro}</p>}
      </div>
      <form className="panel auth-form" onSubmit={onSubmit}>
        {allowSignUp && (
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => setMode('signin')}>Sign in</button>
            <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => setMode('signup')}>Create account</button>
          </div>
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        {mode === 'signup' && (
          <label className="field"><span>Full name</span><input name="fullName" required autoComplete="name" /></label>
        )}
        <label className="field"><span>Email</span><input name="email" type="email" required autoComplete="email" placeholder={emailPlaceholder} /></label>
        <label className="field"><span>Password</span><input name="password" type="password" required minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} /></label>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Please wait' : mode === 'signin' ? 'Sign in' : 'Create account'}</button>
      </form>
    </div>
  );
}
