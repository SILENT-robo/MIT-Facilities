import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { isConfigured } from './lib/supabase.js';
import { arrival, clearLinkAnswer, linkProblem, pendingPasswordFor } from './hooks/arrivalLink.js';
import { useSession } from './hooks/useSession.js';
import { go, useHashRoute } from './hooks/useHashRoute.js';
import SiteHeader from './components/SiteHeader.jsx';
import SiteFooter from './components/SiteFooter.jsx';
import ConfigMissing from './components/ConfigMissing.jsx';
import AuthPanel from './components/AuthPanel.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import NewPassword from './components/NewPassword.jsx';
import Notice from './components/Notice.jsx';
import { FacultySetupBanner, FacultySetupContext, useFacultySetup } from './components/FacultySetup.jsx';
import { ProfileFailed } from './components/RoleGate.jsx';
import HomePage from './pages/HomePage.jsx';

// Each role page loads only when opened.
const StudentPage = lazy(() => import('./pages/student/StudentPage.jsx'));
const InchargePage = lazy(() => import('./pages/incharge/InchargePage.jsx'));
const OperatorPage = lazy(() => import('./pages/operator/OperatorPage.jsx'));
const FacultyPage = lazy(() => import('./pages/faculty/FacultyPage.jsx'));
// The campus landing page (#/) carries the 3D scene, so it loads on its own.
const LandingPage = lazy(() => import('./pages/landing/LandingPage.jsx'));

const PAGES = { student: StudentPage, faculty: FacultyPage, incharge: InchargePage, operator: OperatorPage };
const homeOf = (role) => (role === 'admin' ? 'incharge' : PAGES[role] ? role : 'student');

export default function App() {
  return <ErrorBoundary><Portal /></ErrorBoundary>;
}

function Portal() {
  const route = useHashRoute();
  const {
    session, profile, profileError, refreshProfile, mustChoosePassword, askForPassword, passwordChosen, linkFailed,
  } = useSession();
  const { step, check } = useFacultySetup(profile);
  const facultySetup = useMemo(
    () => ({ step, email: profile?.email, choosePassword: askForPassword }), [step, profile?.email, askForPassword]);
  // Someone who opened an emailed link still has to be taken to their page, or told why it did not work.
  const [arriving, setArriving] = useState(Boolean(arrival && isConfigured));
  const [passwordSaved, setPasswordSaved] = useState(null);
  const problem = arriving && session !== undefined && (!arrival.ok ? linkProblem(arrival) : linkFailed ? linkProblem() : null);

  // Someone still signed in from before reads the message first; a fresh sign-in goes straight on.
  const signedInBefore = useRef(null);
  if (signedInBefore.current === null && session !== undefined) signedInBefore.current = Boolean(session);

  useEffect(() => { if (problem) clearLinkAnswer(); }, [problem]);
  useEffect(() => {
    if (!arriving) return;
    // Links always open on an empty page name, so a page name means they have moved on.
    if (route || mustChoosePassword) { setArriving(false); return; }
    if (!profile || (problem ? signedInBefore.current : arrival.type === 'recovery')) return;
    setArriving(false);
    go(homeOf(profile.role));
  }, [arriving, route, mustChoosePassword, profile, problem]);

  async function onPasswordDone(becameFaculty) {
    await refreshProfile();
    await check();
    passwordChosen();
    setPasswordSaved(becameFaculty
      ? 'Your password is saved and your faculty account is ready. Anyone signed in to it on another device has been signed out.'
      : 'Your new password is saved.');
    go(becameFaculty ? 'faculty' : homeOf(profile?.role));
  }

  if (mustChoosePassword) {
    return (
      <main className="page" id="main">
        <NewPassword email={session.user.email} onDone={onPasswordDone} onCancel={pendingPasswordFor() ? null : passwordChosen} />
      </main>
    );
  }

  if (problem) {
    return (
      <Shell route={route} profile={profile}>
        <Notice kind="error">{problem}</Notice>
        {session ? (
          <>
            <p>You are still signed in as {session.user.email}.</p>
            <button type="button" className="btn btn-primary" onClick={() => go(homeOf(profile?.role))}>Go to your page</button>
          </>
        ) : (
          <>
            <AuthPanel startWith="forgot" allowSignUp heading="That link did not work"
              intro="If it was to choose a new password, ask for another one here. If it was to confirm your email address, go back and sign in: the address may be confirmed already." />
            <p><a href="#/student">Go to the sign-in page</a></p>
          </>
        )}
      </Shell>
    );
  }

  // The link worked and its account is still loading.
  if (arriving && arrival.ok && session !== null && !profileError) {
    return <Shell route={route} profile={null}><p className="loading" role="status">Opening your account</p></Shell>;
  }

  if (route === '') {
    return (
      <Suspense fallback={<p className="loading">Loading</p>}>
        <LandingPage />
      </Suspense>
    );
  }

  const Page = PAGES[route] || HomePage;
  // Role pages need a profile; the public status board does not.
  const profileFailed = Boolean(PAGES[route] && session && !profile && profileError);

  return (
    <Shell route={route} profile={profile}>
      {!isConfigured ? <ConfigMissing /> : profileFailed ? (
        <ProfileFailed message={profileError} onRetry={refreshProfile} />
      ) : (
        <FacultySetupContext.Provider value={facultySetup}>
          <Notice onDismiss={() => setPasswordSaved(null)}>{session && passwordSaved}</Notice>
          {/* The faculty page shows its own panel instead. */}
          {PAGES[route] && route !== 'faculty' && <FacultySetupBanner />}
          <ErrorBoundary key={route}>
            <Suspense fallback={<p className="loading">Loading</p>}>
              <Page session={session} profile={profile} refreshProfile={refreshProfile} />
            </Suspense>
          </ErrorBoundary>
        </FacultySetupContext.Provider>
      )}
    </Shell>
  );
}

function Shell({ route, profile, children }) {
  return (
    <>
      <SiteHeader route={route} profile={profile} />
      <main className="page" id="main">{children}</main>
      <SiteFooter />
    </>
  );
}
