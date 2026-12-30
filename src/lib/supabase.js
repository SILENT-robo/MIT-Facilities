import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

/** True when the build was given Supabase settings. */
export const isConfigured = Boolean(url && key);

/**
 * When two people's changes block each other, Postgres cancels one of them
 * whole and answers 40P01 (or 40001). Nothing was saved, so try it again.
 */
async function fetchWithRetry(input, init) {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(input, init);
    if (res.status < 400 || attempt === 2 || !String(input?.url || input).includes('/rest/v1/')) return res;
    const { code } = await res.clone().json().catch(() => ({}));
    if (code !== '40P01' && code !== '40001') return res;
    await new Promise((done) => { setTimeout(done, 100 + Math.random() * 300); });
  }
}

export const supabase = isConfigured
  ? createClient(url, key, {
    auth: { persistSession: true, detectSessionInUrl: true },
    global: { fetch: fetchWithRetry },
  })
  : null;
