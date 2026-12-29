import { isConfigured } from './lib/supabase.js';
import { useSession } from './hooks/useSession.js';
import { useHashRoute } from './hooks/useHashRoute.js';
import SiteHeader from './components/SiteHeader.jsx';
import SiteFooter from './components/SiteFooter.jsx';
import ConfigMissing from './components/ConfigMissing.jsx';
import { ProfileFailed } from './components/RoleGate.jsx';
import HomePage from './pages/HomePage.jsx';
import { lazy, Suspense } from 'react';

// Each role page loads only when opened.
const StudentPage = lazy(() => import('./pages/student/StudentPage.jsx'));
const InchargePage = lazy(() => import('./pages/incharge/InchargePage.jsx'));
const OperatorPage = lazy(() => import('./pages/operator/OperatorPage.jsx'));
const FacultyPage = lazy(() => import('./pages/faculty/FacultyPage.jsx'));
// The campus landing page (#/) carries the 3D scene, so it loads on its own.
const LandingPage = lazy(() => import('./pages/landing/LandingPage.jsx'));

const PAGES = { student: StudentPage, faculty: FacultyPage, incharge: InchargePage, operator: OperatorPage };

export default function App() {
  const route = useHashRoute();
  const { session, profile, profileError, refreshProfile } = useSession();
  const Page = PAGES[route] || HomePage;
  // Role pages need a profile; the public status board does not.
  const profileFailed = Boolean(PAGES[route] && session && !profile && profileError);

  if (route === '') {
    return (
      <Suspense fallback={<p className="loading">Loading</p>}>
        <LandingPage />
      </Suspense>
    );
  }

  return (
    <>
      <SiteHeader route={route} profile={profile} />
      <main className="page" id="main">
        {!isConfigured ? <ConfigMissing /> : profileFailed ? (
          <ProfileFailed message={profileError} onRetry={refreshProfile} />
        ) : (
          <Suspense fallback={<p className="loading">Loading</p>}>
            <Page session={session} profile={profile} refreshProfile={refreshProfile} />
          </Suspense>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
