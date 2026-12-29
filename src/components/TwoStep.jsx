import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkTwoStepCode, getTwoStepStatus, onAuthChange, refreshSession, removeTwoStep, signOutOrLocal, startTwoStep,
} from '../lib/api.js';
import Dialog from './Dialog.jsx';
import Notice from './Notice.jsx';
import './TwoStep.css';

const codeError = (e) => (/invalid.*(code|totp)/i.test(e.message)
  ? 'That code did not work. Codes change every 30 seconds, so type the one showing now. If it keeps failing, check that the time on your phone is set automatically.'
  : e.message);

/** An account can hold more than one app (added outside this page), so try each. */
async function checkAgainstAny(factors, code) {
  let last = new Error('No authenticator app is set up on this account');
  for (const f of factors) {
    try { return await checkTwoStepCode(f.id, code); } catch (e) { last = e; }
  }
  throw last;
}

/** Form for a 6-digit code. onCode(code) should throw if the code is refused. */
function CodeForm({ label = '6-digit code', submitLabel, busyLabel = 'Checking', danger = false, onCode, children }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (code.length !== 6) { setError('Type all 6 digits of the code.'); return; }
    setBusy(true); setError(null);
    try { await onCode(code); }
    catch (err) { if (mounted.current) { setError(codeError(err)); setCode(''); } }
    finally { if (mounted.current) setBusy(false); }
  }

  return (
    <form onSubmit={submit} noValidate>
      <Notice kind="error">{error}</Notice>
      <label className="field ts-code"><span>{label}</span>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric" autoComplete="one-time-code" required />
      </label>
      <div className="btn-row">
        <button className={`btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>{busy ? busyLabel : submitLabel}</button>
        {children?.(busy)}
      </div>
    </form>
  );
}

/**
 * Holds back a staff page until the session has passed two-step sign-in, for
 * people who have it turned on. Put it outside anything that loads data: until
 * then the database treats them as having no staff access.
 * codeOnly: ask for the code if they use one, but do not make anyone set it up.
 */
export function TwoStepGate({ children, codeOnly = false }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState(null);
  const newest = useRef(0);

  const check = useCallback(async () => {
    const n = ++newest.current;
    try {
      const s = await getTwoStepStatus();
      if (n === newest.current) { setStatus(s); setError(null); }
    } catch (e) {
      if (n === newest.current) setError(e.message);
    }
  }, []);

  useEffect(() => {
    check();
    // Also picks up two-step sign-in being turned on from another device.
    const stop = onAuthChange(check);
    return () => { stop(); newest.current += 1; };
  }, [check]);

  async function leave() {
    setLeaving(true); setLeaveError(null);
    try { await signOutOrLocal(); }
    catch (e) { setLeaveError(`Could not sign you out: ${e.message}`); setLeaving(false); }
  }
  const signOutButton = (busy) => (
    <button type="button" className="btn btn-quiet btn-sm" onClick={leave} disabled={busy || leaving}>
      {leaving ? 'Signing out' : 'Sign out'}
    </button>
  );

  if (!status) {
    if (!error) return <p className="loading">Checking your sign-in</p>;
    return (
      <div className="empty" role="alert">
        <h3>We could not check your sign-in</h3>
        <p>{error}. Check your connection and try again.</p>
        <Notice kind="error">{leaveError}</Notice>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => { setError(null); check(); }} disabled={leaving}>Try again</button>{' '}
        {signOutButton(false)}
      </div>
    );
  }

  if (status.nextLevel === 'aal2' && status.currentLevel !== 'aal2') {
    return (
      <section className="panel ts-gate" aria-labelledby="ts-gate-h">
        <h1 id="ts-gate-h">Enter your sign-in code</h1>
        <p>Open the authenticator app on your phone and type the 6-digit code for MIT Facilities.</p>
        <Notice kind="error">{leaveError}</Notice>
        <CodeForm submitLabel="Continue" onCode={async (code) => { await checkAgainstAny(status.verified, code); await check(); }}>
          {signOutButton}
        </CodeForm>
        <p className="ts-hint">Lost your phone? Ask the person who runs the portal to reset two-step sign-in for you.</p>
      </section>
    );
  }

  // The workshop can require two-step sign-in for all staff.
  if (!status.allowed && !codeOnly) {
    return (
      <div className="ts-gate">
        <Notice kind="info">Staff accounts need two-step sign-in. Set it up here to carry on.</Notice>
        <TwoStepSettings onChange={check} />
        <Notice kind="error">{leaveError}</Notice>
        {signOutButton(false)}
      </div>
    );
  }

  return children;
}

/** Small panel to turn two-step sign-in on or off for the signed-in person. */
export function TwoStepSettings({ heading = 'Two-step sign-in', onChange }) {
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [setup, setSetup] = useState(null); // { id, qrCode, secret } while turning it on
  const [qrFailed, setQrFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [turningOff, setTurningOff] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try { setStatus(await getTwoStepStatus()); }
    catch (e) { setLoadError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function begin() {
    setBusy(true); setMsg(null); setQrFailed(false);
    try { setSetup(await startTwoStep()); }
    catch (e) { setMsg({ kind: 'error', text: `Could not start: ${e.message}` }); }
    finally { setBusy(false); }
  }

  async function cancelSetup() {
    const { id } = setup;
    setSetup(null);
    // If this fails, the unfinished app is cleared the next time someone starts.
    try { await removeTwoStep(id); } catch { /* harmless: it was never confirmed */ }
  }

  async function confirmSetup(code) {
    await checkTwoStepCode(setup.id, code);
    setSetup(null);
    setMsg({ kind: 'success', text: 'Two-step sign-in is on. You will be asked for a code each time you sign in.' });
    await load();
    onChange?.();
  }

  async function turnOff(code) {
    // A fresh code raises this session to two-step, and shows it is really them.
    await checkAgainstAny(status.verified, code);
    for (const f of status.verified) await removeTwoStep(f.id);
    setTurningOff(false);
    setMsg({ kind: 'success', text: 'Two-step sign-in is off. You now sign in with your password only.' });
    // The old session still says "two-step passed"; it corrects itself within the hour if this fails.
    try { await refreshSession(); } catch { /* nothing to undo */ }
    await load();
    onChange?.();
  }

  const on = status?.verified.length > 0;

  return (
    <section className="panel ts-settings" aria-labelledby="ts-h">
      <h2 id="ts-h">{heading}</h2>
      {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}
      {loadError && (
        <>
          <Notice kind="error">{`Could not check your two-step sign-in: ${loadError}`}</Notice>
          <button type="button" className="btn btn-sm" onClick={load}>Try again</button>
        </>
      )}
      {!status && !loadError && <p className="ts-hint">Checking your sign-in</p>}

      {status && !setup && (
        <>
          <p>
            {on
              ? 'Two-step sign-in is on. After your password, you type a code from the authenticator app on your phone.'
              : 'Add a second step so that a stolen password is not enough to get into your account. You need an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.'}
          </p>
          {on
            ? <button type="button" className="btn btn-danger btn-sm" onClick={() => { setMsg(null); setTurningOff(true); }}>Turn off two-step sign-in</button>
            : <button type="button" className="btn btn-primary btn-sm" onClick={begin} disabled={busy}>{busy ? 'Preparing' : 'Turn on two-step sign-in'}</button>}
        </>
      )}

      {setup && (
        <div className="ts-setup">
          <p>1. Scan this with your authenticator app{qrFailed ? '. The picture could not be shown, so type the key in instead' : ''}.</p>
          {!qrFailed && <img className="ts-qr" src={setup.qrCode} alt="QR code for your authenticator app" width="180" height="180" onError={() => setQrFailed(true)} />}
          <p className="ts-hint">Cannot scan it? Add an account by hand in the app and type this key:</p>
          <p><code className="ts-secret">{setup.secret}</code></p>
          <p>2. Type the 6-digit code the app shows.</p>
          <CodeForm submitLabel="Turn on" onCode={confirmSetup}>
            {(checking) => <button type="button" className="btn btn-quiet btn-sm" onClick={cancelSetup} disabled={checking}>Cancel</button>}
          </CodeForm>
        </div>
      )}

      {turningOff && (
        <Dialog title="Turn off two-step sign-in?" onClose={() => setTurningOff(false)}>
          <p>Your account will be protected by your password only. Type a code from your authenticator app to confirm.</p>
          <CodeForm submitLabel="Turn off" danger onCode={turnOff}>
            {(checking) => <button type="button" className="btn btn-quiet btn-sm" onClick={() => setTurningOff(false)} disabled={checking}>Keep it on</button>}
          </CodeForm>
        </Dialog>
      )}
    </section>
  );
}
