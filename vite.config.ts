import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

// `base: './'` permet d'héberger l'appli n'importe où (GitHub Pages, sous-dossier, fichier local).
export default defineConfig({
  base: './',
  plugins: [react()],
  // Change à chaque compilation : le mode hors ligne sait qu'il doit se mettre à jour.
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_ID__: JSON.stringify(`${version}-${Date.now().toString(36)}`) },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
