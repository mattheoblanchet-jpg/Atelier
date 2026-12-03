import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import * as store from './state/store';
import * as actions from './state/actions';
import * as session from './persist/session';
import * as exporter from './export/exporter';
import { player } from './engine/player';
import * as effects from './engine/effects';
import * as gltransitions from './engine/gltransitions';
import * as compositor from './engine/compositor';
import * as aiTools from './ai/tools';
import * as assistant from './ai/assistant';
import * as projectFile from './persist/projectFile';
import * as motion from './ai/motion';
import * as templates from './state/templates';
import * as proxy from './media/proxy';
import * as transcribe from './ai/transcribe';
import * as sfx from './media/sfx';
import * as music from './media/music';
import * as drawing from './engine/drawing';
import * as face from './ai/face';
import * as fillTemplates from './state/fillTemplates';
import * as vr360 from './engine/vr360';
import { installPenTracking } from './ui/pen';
import { installDesktop, isDesktop } from './desktop';

installPenTracking();
installDesktop();

createRoot(document.getElementById('root')!).render(<App />);

// Son en AAC à l'export même si le navigateur (Safari, iPad) n'a pas d'encodeur AAC intégré.
import('@mediabunny/aac-encoder')
  .then((m) => m.registerAacEncoder())
  .catch(() => undefined);

// Mode hors ligne (site web et iPad) : l'appli de bureau a déjà tout sur le disque.
if (import.meta.env.PROD && !isDesktop && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker
    .register(`./sw.js?v=${__BUILD_ID__}`)
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      // Ce qui a été chargé avant que le mode hors ligne soit actif (puis encore une fois, une fois tout chargé).
      const precache = () => {
        const urls = performance
          .getEntriesByType('resource')
          .map((r) => r.name)
          .filter((u) => (u.startsWith(location.origin) && !u.includes('/sw.js')) || u.startsWith('https://fonts.'));
        reg.active?.postMessage({ type: 'precache', urls });
      };
      precache();
      setTimeout(precache, 10000);
    })
    .catch(() => undefined);
}

// Demande au navigateur de ne pas effacer les projets (important sur iPad / Safari).
navigator.storage?.persist?.().catch(() => undefined);

// Outils de diagnostic accessibles depuis la console du navigateur avec ?debug dans l'adresse.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  (window as unknown as Record<string, unknown>).atelier = { store, actions, session, exporter, player, effects, gltransitions, compositor, aiTools, assistant, projectFile, motion, templates, proxy, transcribe, sfx, music, drawing, face, fillTemplates, vr360 };
}
