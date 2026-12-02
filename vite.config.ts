import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base: './'` permet d'héberger l'appli n'importe où (GitHub Pages, sous-dossier, fichier local).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
