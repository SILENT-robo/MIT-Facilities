import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves the site from /<repo-name>/. Override with BASE_PATH
// (e.g. BASE_PATH=/ for a custom domain or local preview).
export default defineConfig({
  base: process.env.BASE_PATH || '/MIT-Facilities/',
  plugins: [react()],
});
