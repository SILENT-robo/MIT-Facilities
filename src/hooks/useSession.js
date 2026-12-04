import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../lib/supabase.js';
import { getMyProfile } from '../lib/api.js';

/** Current auth session plus the matching profiles row (role, name, reg no). */
export function useSession() {
  const [session, setSession] = useState(undefined); // undefined = still loading
  const [profile, setProfile] = useState(null);

  const loadProfile = useCallback(async (s) => {
    if (!s?.user) { setProfile(null); return; }
    try { setProfile(await getMyProfile(s.user.id)); } catch { setProfile(null); }
  }, []);

  useEffect(() => {
    if (!supabase) { setSession(null); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); loadProfile(data.session); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); loadProfile(s); });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  return { session, profile, loading: session === undefined, refreshProfile: () => loadProfile(session) };
}
