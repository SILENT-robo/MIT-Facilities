import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase.js';
import { getMyProfile } from '../lib/api.js';
import { forgetGoogle } from '../lib/drive.js';
import { arrival, isLinkAnswer, pendingPasswordFor, setPendingPassword } from './arrivalLink.js';

/**
 * Current auth session plus the matching profiles row (role, name, reg no).
 * While signed in, `profile` is null either because it is still loading
 * (profileLoading) or because loading failed (profileError has the reason).
 * mustChoosePassword: they came through an emailed password link and have not chosen yet.
 * linkFailed: the emailed link could not be used, for example because the connection dropped.
 */
export function useSession() {
  const [session, setSession] = useState(undefined); // undefined = still loading
  const [profile, setProfile] = useState(null);
  const [profileError, setProfileError] = useState(null);
  const [passwordFor, setPasswordFor] = useState(pendingPasswordFor);
  const [linkFailed, setLinkFailed] = useState(false);
  const userIdRef = useRef(null);
  const hasProfileRef = useRef(false);
  const newestLoad = useRef(0);

  /** Fetch the signed-in user's profile again. A profile already on screen stays there if this fails. */
  const refreshProfile = useCallback(async () => {
    const userId = userIdRef.current;
    const n = ++newestLoad.current;
    if (!userId) return;
    setProfileError(null);
    try {
      const p = await getMyProfile(userId);
      if (n !== newestLoad.current) return; // a newer load or another user took over
      hasProfileRef.current = true;
      setProfile(p);
    } catch (e) {
      if (n !== newestLoad.current) return;
      setProfileError(e?.message || 'Your profile could not be loaded');
    }
  }, []);

  useEffect(() => {
    if (!supabase) { setSession(null); return undefined; }
    // Supabase sends INITIAL_SESSION straight after subscribing, so no separate getSession() is needed.
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      const userId = s?.user?.id ?? null;
      const sameUser = userId === userIdRef.current;
      // Other open tabs hear this event too; only the tab that opened the link asks for the password.
      if (event === 'PASSWORD_RECOVERY' && arrival?.type === 'recovery') { setPendingPassword(userId); setPasswordFor(userId); }
      if (event === 'SIGNED_OUT') { setPendingPassword(null); setPasswordFor(null); }
      // Supabase empties the hash when a link works. Tokens still there mean it could not use them.
      if (event === 'INITIAL_SESSION' && arrival?.ok && isLinkAnswer(window.location.hash)) setLinkFailed(true);
      setSession(s ?? null);
      if (!sameUser) {
        userIdRef.current = userId;
        hasProfileRef.current = false;
        forgetGoogle();
        setProfile(null);
        setProfileError(null);
        refreshProfile();
      } else if (userId && !(event === 'TOKEN_REFRESHED' && hasProfileRef.current)) {
        // Coming back to the tab also lands here: pick up role changes without blanking the page.
        refreshProfile();
      }
    });
    return () => {
      sub.subscription.unsubscribe();
      newestLoad.current += 1; // ignore a profile still on its way
      userIdRef.current = null;
    };
  }, [refreshProfile]);

  const passwordChosen = useCallback(() => { setPendingPassword(null); setPasswordFor(null); }, []);
  /** Show the "Choose a new password" step because they asked for it, so they may also leave it. */
  const askForPassword = useCallback(() => { setPasswordFor(userIdRef.current); }, []);

  return {
    mustChoosePassword: Boolean(session && passwordFor === session.user.id),
    askForPassword,
    passwordChosen,
    linkFailed,
    session,
    profile,
    profileError,
    profileLoading: Boolean(session) && !profile && !profileError,
    loading: session === undefined,
    refreshProfile,
  };
}
