import { useEffect, useRef, useState } from 'react';
import { claimFacultyAccess, setPassword, signOutOrLocal } from '../lib/api.js';
import { authText } from './authText.js';
import Notice from './Notice.jsx';
import { TwoStepGate } from './TwoStep.jsx';

export const MIN_PASSWORD = 10;

/**
 * Full-page step after opening an emailed link, before anything else.
 * For a professor in the directory it also turns their account into a faculty
 * account: the database wants 'begin', then the new password, then 'finish'.
 * onDone(becameFaculty) once the password is saved. onCancel: optional way back.
 */
export default function NewPassword({ email, onDone, onCancel }) {
  // null while checking. 'begin' comes before the code step below, because it clears
  // any authenticator app that someone else may have put on a professor's account.
  const [faculty, setFaculty] = useState(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try { setFaculty((await claimFacultyAccess('check')) === 'password' && (await claimFacultyAccess('begin')) === 'password'); }
      // If the check cannot run, still let them change the password. The Faculty page offers the rest later.
      catch { setFaculty(false); }
    })();
  }, []);
  if (faculty === null) return <p className="loading">Loading</p>;
  return (
    <section className="panel auth-new" aria-labelledby="new-pw-h">
      <h1 id="new-pw-h">Choose a new password</h1>
      <p>For your account {email}.</p>
      {/* With two-step sign-in on, the password can only be changed after the code. */}
      <TwoStepGate codeOnly><PasswordForm email={email} faculty={faculty} onDone={onDone} onCancel={onCancel} /></TwoStepGate>
    </section>
  );
}

const NOT_FINISHED = {
  password: 'Your faculty account needs a password that is different from the one you had. Choose another one below.',
  email_link: 'Your password is saved, but this link no longer counts for setting up your faculty account. Ask for a new set-up link on the Faculty page.',
  none: 'Your password is saved, but this address can no longer be set up as a faculty account. Ask the workshop in-charge to add you.',
};

function PasswordForm({ email, faculty, onDone, onCancel }) {
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Set once the password is saved but the faculty part is not: { text }.
  const [unfinished, setUnfinished] = useState(null);
  const firstRef = useRef(null);
  useEffect(() => { firstRef.current?.focus(); }, []);

  async function finish() {
    let step;
    try { step = await claimFacultyAccess('finish'); }
    catch (e) { setUnfinished({ text: `Your new password is saved, but your faculty account is not set up yet. ${authText(e.message)}`, retry: true }); return; }
    if (step === 'done') { await onDone(true); return; }
    if (step === 'password') { setUnfinished(null); setOne(''); setTwo(''); setError(NOT_FINISHED.password); return; }
    setUnfinished({ text: NOT_FINISHED[step] || NOT_FINISHED.none, retry: false });
  }

  async function run(fn) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); }
    catch (e) { setError(authText(e.message)); }
    finally { setBusy(false); }
  }

  function submit(e) {
    e.preventDefault();
    if (one.length < MIN_PASSWORD) { setError(`Use at least ${MIN_PASSWORD} characters.`); return; }
    if (one !== two) { setError('The two passwords are not the same. Type them again.'); return; }
    run(async () => {
      await setPassword(one);
      if (faculty) await finish();
      else await onDone(false);
    });
  }

  const leave = () => run(async () => { await signOutOrLocal(); });

  if (unfinished) {
    return (
      <>
        <Notice kind="error">{unfinished.text}</Notice>
        <Notice kind="error">{error}</Notice>
        <div className="btn-row">
          {unfinished.retry && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(finish)}>{busy ? 'Trying' : 'Try again'}</button>}
          <button type="button" className="btn" disabled={busy} onClick={() => run(() => onDone(false))}>Go to the portal</button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <Notice kind="error">{error}</Notice>
      {/* Lets password managers save the new password under the right account. */}
      <input type="email" name="email" value={email || ''} autoComplete="username" readOnly hidden />
      <label className="field"><span>New password</span>
        <input ref={firstRef} type={show ? 'text' : 'password'} value={one} onChange={(e) => setOne(e.target.value)} required minLength={MIN_PASSWORD} maxLength={72} autoComplete="new-password" />
        <small>At least {MIN_PASSWORD} characters. Do not reuse one from another site.</small>
      </label>
      <label className="field"><span>Type it again</span>
        <input type={show ? 'text' : 'password'} value={two} onChange={(e) => setTwo(e.target.value)} required maxLength={72} autoComplete="new-password" />
      </label>
      <label className="field-check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /><span>Show the passwords</span></label>
      <div className="btn-row">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving' : 'Save password'}</button>
        {onCancel
          ? <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>Not now</button>
          : <button type="button" className="btn btn-quiet" onClick={leave} disabled={busy}>Sign out instead</button>}
      </div>
    </form>
  );
}
