import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Where the site is served from:
// - Vercel serves from the domain root, and sets VERCEL=1 during builds.
// - GitHub Pages serves from /<repo-name>/.
// BASE_PATH overrides both (e.g. BASE_PATH=/ for local preview).
const base = process.env.BASE_PATH || (process.env.VERCEL ? '/' : '/MIT-Facilities/');

export default defineConfig({
  base,
  plugins: [react()],
});
