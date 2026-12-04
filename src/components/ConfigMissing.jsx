export default function ConfigMissing() {
  return (
    <div className="empty">
      <h3>The database is not connected</h3>
      <p>This build has no Supabase settings. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env.local for local work, or as repository variables for GitHub Pages, then rebuild.</p>
    </div>
  );
}
